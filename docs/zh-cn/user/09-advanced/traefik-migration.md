# 从 Traefik 迁移

已经用 Docker Compose 或 Swarm 标签驱动 Traefik 的部署，有两种方式切到 LiteGate，两者共用同一套翻译规则：

| 方式 | 做法 | 适合 |
| :--- | :--- | :--- |
| 运行时读取 | Docker catalog 设置 `traefik_labels: true`，网关直接读取 `traefik.*` 标签 | 先把网关换掉，Compose 文件暂时不改 |
| 一次性转换 | `litegate migrate traefik docker-compose.yml --output docker-compose.litegate.yml` | 转成原生 `litegate.*` 标签长期维护 |

## 运行时读取

```yaml
service_discovery:
  catalogs:
    - name: local-docker
      enabled: true
      provider: docker
      traefik_labels: true
```

- 默认关闭。与 Traefik 并行运行时，只在要接管的 catalog 上打开，避免两个网关抢同一批路由。
- 已经有 `litegate.*` 标签的工作负载保持原样，它的 `traefik.*` 标签被忽略，并显示一条 warn 诊断。
- 翻译结果出现在 dashboard 和 MCP `preview_service_tags` 的诊断里：`litegate.compat.source=traefik` 表示标签来自翻译，`litegate.compat.warn.*` 是提示，`litegate.compat.error.*` 会拒绝整个工作负载。

## 一次性转换

```bash
litegate migrate traefik docker-compose.yml --output docker-compose.litegate.yml
```

- 转换 `labels` 和 `deploy.labels`，保留其他内容、注释和非 Traefik 标签。
- 无法等价翻译的标签块原样保留并列出原因，命令以非零状态退出；修改后重新运行即可。
- 使用 YAML 锚点或合并键（`<<:`）的标签块需要先展开。
- 转换结果会用 LiteGate 的标签解析器和中间件校验器再检查一遍；加载不了的标签块（例如非 bcrypt 的 basicAuth 哈希）同样原样保留。
- `--config config.yaml` 按网关主配置检查入口名；不传时，自定义入口只给 warn。
- `--report-json` 以 JSON 输出诊断，便于脚本处理。
- 参数可以放在输入文件名前或后；文件名以 `-` 开头时，在它前面加 `--`。
- 转换文件保留 `litegate.compat.source=traefik`，网关加载时会再次检查中间件顺序。

## 翻译规则

两种方式都 **fail closed**：LiteGate 不能等价实现的行为不会被悄悄丢掉，而是拒绝整个工作负载。诊断只写原标签键和原因，不写标签值（值里可能有密码哈希或令牌）。

### Router

| Traefik | LiteGate |
| :--- | :--- |
| `rule` | `rule`。v3 写法原样保留；v2 写法（如 ``Host(`a`,`b`)``、`Headers`、`HostHeader`、``Query(`k=v`)``）改写为 v3 匹配器，并给出 warn。v2 占位符（``Path(`/u/{id}`)``、``HostRegexp(`{sub:[a-z]+}.a.com`)``）会被拒绝。`ClientIP` 给出 warn：LiteGate 按可信代理解析客户端 IP，Traefik 不看 X-Forwarded-For |
| `ruleSyntax=v2` | 强制按 v2 改写 |
| `entrypoints`、`priority`、`service`、`middlewares` | 同名属性。HTTP 中间件的 `name@docker` / `name@swarm` 引用同一 Docker/Swarm catalog 中的定义；当前工作负载未声明的普通名称也会回退到同一 catalog 解析，本地声明仍优先。`name@file` 引用操作方资源。 |
| 未写 `priority` 或 `priority=0` | 按原始规则的字节长度生成显式优先级，使用 v2 改写前的长度 |
| `tls`、`tls.certresolver`、`tls.domains` | `tls.enabled=true`；没写 `entrypoints` 时挂到 `websecure`。证书由 LiteGate 的 auto_cert 或站点证书配置签发，resolver 与 domains 只给 warn |
| `tls.options=name@file` | `tls.options=name@file` |

### Service

| Traefik | LiteGate |
| :--- | :--- |
| `loadbalancer.server.port` / `scheme` | 同名属性 |
| `loadbalancer.healthcheck.*` | `healthcheck.*`，自动 `healthcheck.enabled=true`；`hostname` 变为 `healthcheck.headers.Host` |
| `loadbalancer.sticky.cookie.*` | `loadbalancer.sticky.cookie.*`，`maxAge` 变为 `ttl` |
| `loadbalancer.strategy=wrr/p2c` | `weighted_round_robin` / `p2c` |
| `loadbalancer.serverstransport=name@file` | 同名属性 |

### Middleware

| Traefik | LiteGate |
| :--- | :--- |
| stripPrefix | `strip_prefix`，设置 `match_mode=raw`，保留原始前缀匹配及 `X-Forwarded-Prefix` |
| addPrefix、replacePath、replacePathRegex | `replace_path_regex` |
| redirectScheme、redirectRegex | `redirect_scheme`、`redirect_regex` |
| headers | 同时配置 CORS 和响应头或请求头时，原名指向包含两者的 chain。`accessControlAllowOriginList` 启用 CORS。STS、frameDeny 等安全选项生成响应头。 |
| basicAuth | `basic_auth`，只接受 bcrypt 哈希（`htpasswd -B`），MD5/SHA1 哈希加载时报错 |
| forwardAuth | `forward_auth`，默认设置 `forward_response_body=true` 以透传 401/403 及有效登录跳转的响应体与 Content-Type。Traefik 默认把全部请求头发给认证服务，LiteGate 默认只发 Cookie、Authorization、Accept，需要更多时设置 `authRequestHeaders` |
| rateLimit | `ratelimit`，`average/period` 换算为 qps，按客户端 IP 限流 |
| inFlightReq | `limit_conn` |
| ipAllowList / ipWhiteList | `ip_restriction.allow_ips`。`ipStrategy` 会被拒绝：客户端 IP 由 LiteGate 的可信代理配置解析 |
| compress、chain、retry | `compress`、`chain`、`retry` |
| grpcWeb | 不需要，LiteGate 自动转换 gRPC-Web 请求 |

未配置的 CORS methods 和 headers 不会自动获得许可，翻译不会启用 LiteGate 的宽松默认值。`headers.customRequestHeaders.Host` 会修改发给上游的实际 Host；通过 `headers.customRequestHeaders` 设置或清空的转发头（如 `X-Forwarded-Proto`、`X-Real-Ip`、`Forwarded`）也会保留并覆盖网关默认值。

LiteGate 按固定阶段执行中间件。展开 chain、解析 `@file` 引用后，如果声明顺序会在运行时改变，加载器会拒绝整个工作负载。例如 `strip,add` 不能直接兼容，因为原生 AddPrefix 会先于 StripPrefix 执行。这类组合需要手动迁移，不能未经行为核对就交换顺序。运行时标签和转换后的 Compose 文件都会执行此校验；迁移时传入 `--config` 可同时检查操作方资源。

### 跨容器共享中间件

开启 `traefik_labels: true` 后，可以在一个容器上集中声明中间件：

```yaml
labels:
  traefik.http.middlewares.authelia.forwardauth.address: http://authelia:9091/api/authz/forward-auth
  traefik.http.middlewares.secure-headers.headers.frameDeny: "true"
```

各应用的路由可以直接写 `traefik.http.routers.app.middlewares=authelia@docker,secure-headers@docker`（Swarm 部署也可以写 `@swarm`；当前容器未声明该名称时，直接写 `authelia,secure-headers` 也会自动回退到 Docker/Swarm catalog 解析）。按此顺序，认证通过后的应用响应带有安全头。把安全头放在认证前面，认证拒绝和登录跳转的响应也会带上这个头。

发布定义的容器只需要中间件标签。发现刷新后，引用方一起更新。定义缺失或同名定义冲突时，依赖它的工作负载会被拒绝，定义恢复后重新加载。配置相同的副本可以发布同一份定义。本地声明优先于跨容器查找；chain 中未在当前发布者声明的名称也会回退到 catalog 解析，显式 `@docker` / `@swarm` 则强制查 catalog。Compose 迁移按输入文件先校验所有发布方再校验引用方，分别处理 `labels` 与 `deploy.labels`。

### TCP / UDP

| Traefik | LiteGate |
| :--- | :--- |
| ``HostSNI(`a`) \|\| HostSNI(`b`)`` + `tls.passthrough=true` | `match.sni` + TLS 透传 |
| ``HostSNI(`*`)`` | 不限 SNI 的原始 TCP |
| UDP router / service | 同名属性 |
| router 未写 `service` | 工作负载只声明一个同协议 service 时自动补上，否则报错 |

### 会拒绝的写法

digestAuth、errors、buffering、circuitBreaker 表达式、contentType、passTLSClientCert、stripPrefixRegex、Traefik 插件、TCP TLS 终止与 TCP 中间件、在其他容器上声明的服务、`passHostHeader=false`、`server.url`、`healthcheck.port`。这些需要按 LiteGate 的站点配置、`error_pages`、Stream YAML 或操作方资源手动迁移。

### 行为差异

- Traefik 的 `exposedByDefault=true` 会暴露所有容器；LiteGate 只处理带 `traefik.*` 或 `litegate.*` 标签的工作负载。
- 只写 `traefik.enable=true`、没有 router 的容器依赖 Traefik 生成的默认规则（defaultRule），这一点不翻译，会给出 warn，需要补上 router rule。
- 没写 `entrypoints` 的普通 router 挂到 `web` 和 `websecure`，与 Traefik 挂到全部入口的行为一致；TLS router 只挂到 `websecure`。
- 标签里引用的入口名（如 `websecure`、`postgres`）必须在 LiteGate 主配置里存在；TCP/UDP 入口端口还需列在 `allowed_ports` 中。
