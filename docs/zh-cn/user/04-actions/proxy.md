# Proxy Action (反向代理)

`proxy` 是 LiteGate 最核心的 Action 类型，负责将入站请求转发到后端 upstream 服务。它支持多种发现协议、负载均衡策略和高可靠性配置。

---

## 1. 基础配置 (Static Upstream)

适用于后端 IP 固定或在配置文件中指定的场景。

```yaml
site: example.com
action:
  type: proxy
  upstream:
    - "10.0.0.5:8080"
    - "10.0.0.6:8080"
  lb_policy: round_robin # 负载均衡：round_robin, ip_hash, weighted, weighted_round_robin, p2c, least_conn, cookie
```

### 负载均衡行为

- `ip_hash` 对客户端 IP 和端点的服务名、ID、地址、端口使用 rendezvous hash，映射不受实例返回顺序影响。节点不健康或从发现结果消失时，只迁移原本分配给该节点的客户端；恢复后回到原映射。多台网关要得到一致结果，需要相同的端点标识和健康状态。
- `p2c` 先比较两个候选的活跃请求数，相同时比较 EWMA 响应头延迟。HTTP 每次上游尝试在收到响应头时采样一次，早于响应过滤、响应体传输和下游写入；下载时间及 SSE 持续时间不计入该延迟，活跃计数仍覆盖整个响应或隧道生命周期。
- `least_conn` 比较原始活跃数，同负载时均匀随机选择，不按 `weight` 除权。需要按权重分流时使用 `weighted` / `weighted_round_robin`。
- 快速失败会使节点的活跃数偏低，`p2c` 和 `least_conn` 均不能代替健康检查。连接错误已有默认阈值的被动健康检查；若指定的 5xx 也应计为失败，在路由（`site:` 格式，与 `service` / `proxy` 同级）或 proxy action（旧格式）中配置 `passive_failure_status: [500, 502, 503, 504]`，并按需调整全局 [`passive_health`](../03-configuration/global-config.md)。达到剔除阈值前，失败节点仍可能收到流量。

### Unix socket HTTP upstream

普通 HTTP 后端也可以只监听 Unix socket。客户端到 LiteGate 仍可使用
HTTPS、HTTP/2 或 HTTP/3，LiteGate 到后端使用 HTTP/1.1：

```yaml
site: app.localhost
routes:
  - match: {path_prefix: /}
    proxy: ["unix:///run/apps/app.sock"]
```

通配站点可以把请求 Host 安全映射到同一目录中的 socket：

```yaml
site: "*.localhost"
routes:
  - match: {path_prefix: /}
    proxy: ["unix:///run/apps/{host}.sock"]
```

例如 `foo.localhost` 对应 `/run/apps/foo.localhost.sock`。`{host}` 只能出现一次
且必须位于文件名部分；请求 Host 必须是合法 ASCII DNS 名称，不能是 IP、路径或
包含转义字符，展开后也必须留在配置目录内且不超过 107 字节。Unix HTTP upstream
支持普通请求和 Upgrade/WebSocket，但目前不支持 upstream TLS、HTTP/2 或主动健康
检查。动态模板不能配置在 `*`、`0.0.0.0` 等全局兜底站点上；应使用明确的域名或
通配域名限制可选择的 Host。socket 目录中也应只放允许该站点访问的服务 socket，
文件及其父目录权限是最后一道安全边界。`action.host` 仅改写发给后端的 HTTP Host
头，socket 路径始终使用客户端原始请求 Host 选择。

### Connect 进程内 HTTP 上游（`connect://`）

Cloud 站点也可把静态 upstream 指向由 Connect Peer 发布的 HTTP 隧道，请求在进程内直达 Connect 会话，不经本地 443 回环：

```yaml
site: a.example.com
services:
  cloud_primary:
    to: ["http://10.0.0.10:8080"]
    circuit_breaker: { enabled: true, trip_threshold: 3, timeout: 30 }
  private_backup:
    to: ["connect://a-backup.home.internal"]
  ha:
    failover: { service: cloud_primary, fallback: private_backup }
    retry: { attempts: 1, on_status: [502, 503, 504] }
/:
  service: ha
```

约束与行为说明：

- 地址必须使用精确 DNS 域名（`connect://<hostname>`），不允许通配符、IP、端口、路径、query 或凭证；仅限静态配置，不支持服务发现动态来源（Docker/K8s/Consul）。
- 需满足全局启用 `connect.server.enabled`，且站点域名位于目标 Peer 的 `allowed_domains` 或 `referenced_by` 授权列表中。
- 不支持 `host`、`resolver`、`proto`、上游 TLS/HTTP2 选项及主动 `health` 探活，仅支持 `servers_transport.response_header_timeout`；当前支持普通 HTTP、上传下载与 SSE，不支持 WebSocket/HTTP Upgrade。
- 在 `ServiceGraph`（`failover` / `weighted`）与代理选路阶段会实时检查隧道在线与授权状态：未就绪或未授权时不参与选择或快速返回 `503`。配合 Home 侧 `litegate connect http --internal --host-header original` 的完整用法见 [使用 CLI 发布内网 HTTP 服务](../09-advanced/connect-cli-http.md#5-内部模式与云边容灾)。

---

## 2. 动态发现集成 (Service Discovery)

无需手动列出 IP，LiteGate 自动从发现中心获取实例。动态发现源支持 `litemesh`、`litedeploy`、`docker`、`consul` 和 `discovery`。其中 `discovery` 是连接 `camodns_discovery` 这类 blocking-query 外部聚合层的配置口径。

### Consul 集成
```yaml
site: example.com
action:
  type: proxy
  upstream_type: consul
  service_name: order-service
```

### Litemesh 集成
```yaml
site: example.com
action:
  type: proxy
  upstream_type: litemesh
  service_name: user-api
  mtls: true # 开启内部 mTLS 双向认证
```

### LiteDeploy / Docker / Discovery 集成
```yaml
site: example.com
action:
  type: proxy
  upstream_type: litedeploy # 也可以是 docker、external
  service_name: payment-api
```

> [!NOTE]
> 全局 `service_discovery.catalogs[].provider: discovery` 对应路由运行时的 `upstream_type: external`。如果服务通过标签自动生成路由，LiteGate 会在内部记录正确的发现源，通常不需要手写 `upstream_type`。

---

## 3. 高级转发参数

### 路径处理 (Strip Prefix)
如果路由匹配 `/api/v1`，但后端服务不带此路径，请启用剥离功能：
```yaml
  strip_prefix: true # 转发给后端时移除 match 中定义的匹配前缀
```

### 流式输出 (SSE / MCP)
`flush_interval` 的单位是毫秒。`0` 自动对 SSE、gRPC 和带有 `X-Accel-Buffering: no` 的响应即时刷新；负数在每次写入后刷新；正数最多合并指定毫秒数的写入，上游暂停发送时也会按时刷新。响应结束时会刷新剩余数据。
```yaml
  flush_interval: -1 # 每次响应写入后即时刷新
  # flush_interval: 100 # 最多合并 100 毫秒的写入
```

WebSocket 帧通过升级后的隧道传输，不受此选项控制。gRPC-Web 文本响应可能包含独立补齐的 Base64 块，客户端应按流解码，不能将整个响应当作单个 Base64 字符串。

### 超时控制
```yaml
  timeout: 30   # 普通请求的整体超时；Upgrade 请求仅用于握手阶段
  retry: 1      # 不能为负数；非幂等请求只在确认尚未发送时重试
```

### 兼容不支持 chunked 的后端

`disable_chunked: true` 会先缓冲请求体并计算 `Content-Length`。当前单请求缓冲上限为 2 MiB；超过上限会返回 `413`，不会再静默退回 chunked。流量镜像只复制可安全重放的小请求体，未知长度或较大的流式请求会跳过镜像，主请求不受影响。

携带请求 trailer 时，`disable_chunked: true` 会在转发前返回 HTTP `400`。需要传递 trailer 时，请关闭 `disable_chunked`。

---

## 4. 健康检查 (Health Check)

LiteGate 会自动探测后端实例。

```yaml
  health_check:
    enabled: true
    path: "/health"      # 探测路径
    interval: 10s       # 探测周期
    timeout: 3s         # 超时时间
```

---

## 5. WebSocket 支持
LiteGate 默认支持 WebSocket 协议，只需确保后端服务正常开启 WS 即可。`timeout` 限制 Upgrade 建连和握手，不限制已建立隧道的存活时间；HTTPS/WSS upstream 同样支持 `root_ca`、SNI 和 mTLS 校验。

---

## 6. gRPC (`proto: grpc`)

设置 `proto: grpc` 即可把 gRPC 后端作为一等公民反代。网关会强制走 HTTP/2，并透传 gRPC trailer（`grpc-status`、`grpc-message`、`grpc-status-details-bin`）。

```yaml
site: example.com
action:
  type: proxy
  proto: grpc # gRPC over 明文 HTTP/2 (h2c)
  upstream:
    - "127.0.0.1:50051"
```

- **明文 (h2c)**：`proto: grpc` 默认以明文 HTTP/2 连后端，内网服务最常见。
- **普通 h2c**：`proto: h2c` 以 HTTP/2 Prior Knowledge 连接非 gRPC 的明文 HTTP/2 后端（services 中对应 `loadbalancer.server.scheme: h2c`）。
- **TLS / mTLS**：开启 `mtls: true` 会自动升级为基于 TLS 的 HTTP/2（`grpcs`），无需额外开关。

```yaml
site: example.com
action:
  type: proxy
  proto: grpc
  upstream_type: litemesh
  service_name: order-grpc
  mtls: true # gRPC over mTLS（自动升级为 grpcs）
```

> gRPC 服务反射自动路由计划在后续阶段支持。

> [!NOTE]
> **gRPC status 14 重试限制**：网关仅在初始 Header 中返回错误状态时（Header-only 响应）才会触发重试。如果异常状态码（如 `grpc-status=14`）是在数据开始回写给客户端后才在 Trailer 中返回，由于响应体已开始传输，重试将无法进行。

---

## 7. Cookie 会话保持 (`lb_policy: cookie`)

`lb_policy: cookie` 让同一客户端在多次请求间固定命中同一后端，适合有状态会话与长连接。网关会下发一个标识后端的加密 Cookie，后续请求据此路由。

```yaml
site: example.com
action:
  type: proxy
  upstream:
    - "10.0.0.5:8080"
    - "10.0.0.6:8080"
  lb_policy: cookie
  sticky_cookie_name: "LG_STICKY_BACKEND" # 可选，默认值即此
  sticky_cookie_ttl: 1800 # 可选，秒（默认 1800 = 30 分钟）
```

- Cookie 值经 **AES-GCM 加密**（后端地址既不泄露也无法伪造），带 `HttpOnly`、`SameSite=Lax`，HTTPS 下带 `Secure`。
- 若粘连的后端不健康，网关回退到轮询并重新粘连。
- 即使只有 1 个后端也会种植 Cookie，确保后续扩容时已连客户端不漂移。

### 多节点一致性 (`sticky_key`)

默认每个进程用随机密钥，因此 A 节点下发的 Cookie 到 B 节点无法解密。多节点部署时，在 `config.yaml` 配一个共享的 32 字节 hex 密钥：

```yaml
sticky_key: "0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20"
```

---

## 8. URL Rewrite (`rewrite`)

`rewrite` 可以改写请求路径和查询参数。它在 **WAF、IP 策略、鉴权、限流等中间件之前**执行，因此安全控制审查的是改写后的最终 URI；LiteGate 同时在请求上下文中保留客户端原始 URI，供内部审计组件使用。

### 路径改写

```yaml
site: example.com
rewrite:
  path:
    pattern: "^/old/(.*)$" # Go 正则
    target: "/new/$1" # $1、$2… 为捕获组
proxy: ["127.0.0.1:8080"]
```

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `path.pattern` | string | 作用于解码后的 `URL.Path`；非法正则在加载期报错 |
| `path.target` | string | 必须是以 `/` 开头的路径，支持 `$1`/`$2` 捕获引用；不能包含 query 或 fragment |

旧版 `pattern` + `target` 写法继续兼容，但不能和 `path` 同时配置。

当配置了 `path` 时，rewrite 是一个原子操作：只有 `path.pattern` 匹配成功，才会同时执行路径和 query 改写。正则未命中时请求保持不变。纯 query 改写可以省略 `path`。

### 查询参数改写

```yaml
rewrite:
  path:
    pattern: "^/legacy/users/([^/]+)$"
    target: "/api/users/$1"
  query:
    remove: [legacy_debug]
    rename:
      old_appid: client_id
    set:
      source: litegate
      user_id: "$1"
      original: "{query.old_param}"
    add:
      tag: migrated
```

query 操作顺序固定为 `remove → rename → set → add`：

- `remove`：删除参数及其所有值；
- `rename`：保留源参数的所有值并覆盖同名目标；多个源不能重命名到同一目标；
- `set`：覆盖参数为一个值；
- `add`：追加一个值；
- `set/add` 的值支持路径捕获组和 `{host}`、`{path}`、`{header.X}`、`{query.x}` 等变量。请求提供的值只展开一次，不会被当作新的模板继续解释。

修改 query 后会按标准 URL 编码重新生成查询串，参数顺序和等价编码形式可能变化。如果第三方协议按原始 query 字节验签，应只改写 path，或让验签组件读取 `{original_uri}` / `{original_path}`。例如可以通过 action 的 `headers` 显式注入一个仅供可信后端使用的原始 URI 请求头。畸形 query 返回 `400`，改写后的 URI 超过 16 KiB 返回 `414`。

```yaml
headers:
  X-LiteGate-Original-URI: "{original_uri}"
```

### 单回调地址分流

下面的配置可以把第三方平台的一个回调地址分成主账号和子账号两个内部处理路径：

```yaml
site: example.com
routes:
  - name: taobao-sub-account-callback
    priority: 200
    match:
      rule: 'Path("/taobao/callback") && QueryPrefix("state", "sub.")'
    rewrite:
      path:
        pattern: "^/taobao/callback$"
        target: "/oauth/taobao/sub-account/callback"
    proxy: ["127.0.0.1:8080"]
  - name: taobao-main-account-callback
    priority: 100
    match:
      rule: 'Path("/taobao/callback") && QueryPrefix("state", "main.")'
    rewrite:
      path:
        pattern: "^/taobao/callback$"
        target: "/oauth/taobao/main-account/callback"
    proxy: ["127.0.0.1:8080"]
```

参与值匹配的 query 参数必须只有一个值；例如 `state=sub.x&state=main.x` 不会命中上述路由，避免网关与后端采用不同值。`state` 仍必须是随机、一次性、短期有效并与发起授权的会话绑定；前缀只负责分流，不能代替后端的 state 校验。推荐使用带签名的 `sub.<nonce>.<signature>`，或在服务端保存 `state → 授权类型` 映射。

> `rewrite` 只改当前路由内的路径，**不会重新触发路由匹配**（不同于 Nginx `rewrite ... last`）。需要"干净 URL 全部回退到入口脚本"（WordPress/Laravel、SPA）请用 [`try_files`](./serve.md#5-try_files)。


## 上游响应处理

以下路由级选项适用于 `proxy` 和 `service` 动作，也可放在显式的 `action: {type: proxy, ...}` 中。

### 响应头局部替换

```yaml
site: legacy.example.com
proxy: 127.0.0.1:8080
response_header_replacements:
  - header: Set-Cookie
    search: '(?i)(;\s*Domain=)old\.example\.com(;|$)'
    replace: '${1}legacy.example.com${2}'
```

规则按列表顺序执行，使用 Go 正则表达式及捕获组替换（`$1`、`${1}`）。`search` 必须是非空合法正则，加载配置时编译；空值或非法表达式会导致配置校验失败。每个头值独立替换，多个 `Set-Cookie` 不会合并；不存在的头不会被创建。替换发生在响应过滤器和逐跳头清理之后、`res_headers`、中间件响应头和网关会话 Cookie 写入之前，后续操作仍可覆盖替换结果。

### 根据上游响应转入内部路由

```yaml
site: downloads.example.com
routes:
  - name: private-files
    internal: true
    serve: {root: /srv/private}
  - match: /download
    proxy: 127.0.0.1:8080
    handle_response:
      - status: [200]
        headers: {X-Accel-Redirect: '*'}
        route: '@private-files'
        rewrite: '{resp.header.X-Accel-Redirect}'
        method: GET
```

应用完成鉴权后返回 `X-Accel-Redirect: /report.zip`，LiteGate 发送 `/srv/private/report.zip`。内部路由不能被外部直接访问，也不能配置匹配条件；目标路由的中间件和错误页策略仍会执行。目标可使用 `serve`、`respond`、`proxy` 或其他 Action。私有文件应放在所有公开文件根目录之外。

按列表顺序取首条命中的规则。`status` 内多个状态码为“或”，`headers` 中各条件为“且”。头值 `*` 表示存在（包括空值），其他值按大小写敏感的完整值匹配，多值头中任一值匹配即可；头名称不区分大小写。省略条件表示全部匹配；没有命中时正常透传原响应。匹配发生在 IDS 响应检查之后、响应过滤器和头替换之前；协议升级不参与接管。

命中时丢弃原上游响应体和响应头，跳过源动作的响应过滤器、头替换及 `on_success`，执行目标路由。原响应体直接关闭，不做无界排空，可能影响上游连接复用。源路由中间件仍包裹最终响应，并中止源路由的代理缓存填充，避免目标的私有响应被源路由缓存。源路由已经命中的缓存仍可能绕过上游鉴权；鉴权下载路由应关闭代理缓存，或使用正确的身份隔离 Key，并清理此前产生的缓存。

`rewrite` 支持 `{resp.status_code}` 和 `{resp.header.Name}`，展开一次，不递归解释头值。结果必须是本地绝对路径，可带 query，最长 16 KiB；文件路径相对于目标根目录解析，沿用文件服务的路径保护。省略 `rewrite` 保留当前 URI。`method` 只接受 `GET`、`HEAD`，同时清除请求体；原 HEAD 请求配置 GET 时仍保持 HEAD。不指定 `method` 时保留原方法，但带请求体的请求必须可重放，否则返回 502。网关会尝试缓冲长度已知且小于 1 MiB 的请求体，受现有共享内存预算限制；不要依赖它重放大文件上传或未知长度的流式请求。单请求最多进行八次响应路由转发，超过返回 502。此能力不会缓冲上游响应体。

这些选项写在 `sites/*.yaml`，不属于全局 `config.yaml`。运行 `litegate -example` 可生成 `05_response_processing.yaml`；通过 MCP 使用 `validate_site_config`、`save_site_config` 校验和保存完整 YAML。另见[站点配置手册](../03-configuration/site-config.md)。
