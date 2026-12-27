<!-- GENERATED FILE — DO NOT EDIT.
     Source: internal/configdocs/docs/zh/global-config.md (package internal/configdocs)
     Regenerate: go generate ./internal/configdocs/...
     Edit the source instead; a drift test fails if this copy is edited directly. -->

# 全局配置参考 (`config.yaml`)

`config.yaml` 定义 LiteGate 的监听、证书、注册发现、观测、缓存、认证以及 MCP 暴露方式。

> [!TIP]
> MCP 的 `get_gateway_config_schema` 直接返回本文件内容。这里的字段应与当前代码中的 `internal/config/types.go` 保持一致。

---

## 0. 全局模式 (Mode)

```yaml
# performance: 高性能模式（默认）。指标、访问日志、链路追踪、Dashboard 开启后照常工作
# observability: 每个请求都记录路由明细，并始终推送 Dashboard 实时请求流
mode: "performance"
```

`performance` 只跳过"没有开启任何消费者时"的逐请求统计，开启 `metrics`、`dashboard`、`log.access_log` 或 `tracing` 后对应功能不受影响；开启 Dashboard 或 MCP SSE 时，实时请求流（MCP 的 `get_recent_requests` 读取它）也照常推送。需要始终记录路由明细时写 `mode: observability`。

---

## 1. 监听器与 Entrypoints (多端口/网卡绑定)

LiteGate 支持类似 Traefik 的多入口监听器机制，允许不同站点或内部管理接口绑定在不同端口或特定物理网卡（SO_BINDTODEVICE）上。

```yaml
entrypoints:
  web:
    address: ":80"
  websecure:
    address: ":443"
    tls: true
  # internal:
  #   address: ":8080"
  #   interface_name: "eth0"         # 可选。绑定特定 Linux 网络设备名，跟随 DHCP IP 变化

# 传统兼容端口配置（若已配置 entrypoints，则 entrypoints 拥有最高权威）
http:
  port: 80
  https_port: 443
  # https_redirect_port: 443  # HTTPS 跳转的对外端口。省略时使用实际监听端口。
  response_header_timeout: 60    # 可选。默认 HTTP 响应头超时（秒）
  # upstream_transport_shards: 1  # 可选。每个上游实例分摊到几个连接池，降低高并发下的连接池锁竞争；默认 1 = 不分片
  # upstream_buffer_size: 32768   # 可选。上游 HTTP/1 连接读写缓冲（字节，4096～65536，默认 32768）；大响应体会绕过缓冲直接读写
  # upstream_client: fast         # 可选。默认 fast：明文 HTTP/1.1 后端用同步连接池（开销更低），TLS/mTLS/HTTP2/gRPC/WebSocket 自动走标准客户端；写 standard 则全部使用 Go 标准 Transport
  # server_engine: standard      # 可选。明文 HTTP/1.1 入口的服务循环：standard（默认，Go net/http）| native（自研循环，见 1.3）；修改需重启
  # tls_h1_engine: standard      # 可选。TLS 握手后 HTTP/1.1 的服务循环：standard（默认，Go net/http）| native（自研循环，见 1.4）；修改需重启
  # listen_backlog: 65535        # 可选。仅 Windows：TCP 等待接受队列长度（1～65535，默认 65535）。需用 make windows 构建才生效；Go 默认只有约 200，突发大量新连接时会被拒绝
  # drain_delay: 5               # 摘流等待秒数；不写 = 自动，0 = 关闭，N = 固定 N 秒
  # drain_delay_ms: 250          # 可选毫秒覆盖值，优先于 drain_delay
  # read_header_timeout: 15      # 可选。读取请求头的超时（秒，含等待首字节）。默认 web 入口 30，其他入口 15
  # read_timeout: 0              # 可选。读取完整请求（含请求体）的超时（秒）。默认 0 = 不限，避免截断大文件上传
  # write_timeout: 0             # 可选。写完整响应的超时（秒）。默认 0 = 不限；非 0 会同时截断 SSE 和流式响应
  # idle_timeout: 120            # 可选。Keep-Alive 空闲连接超时（秒），HTTP/1.1 与 HTTP/2 共用
  # max_header_bytes: 1048576    # 可选。请求行加请求头的上限（字节，4096～16777216），同时作为 HTTP/2 头部列表上限
  # h2_max_concurrent_streams: 128 # 可选。每个 HTTP/2 连接的并发流上限（1～10000）
  # favicon_fallback: true       # 可选。后端对 GET/HEAD /favicon.ico 返回 4xx/5xx 时，网关改为返回 204；默认 true，写 false 原样透传
```

**入站超时与头部上限**：`read_header_timeout`、`read_timeout`、`write_timeout`、`idle_timeout`、`max_header_bytes` 和 `h2_max_concurrent_streams` 作用于所有网关入口（`web`、`websecure` 和额外入口）的 HTTP/1.1 与 HTTP/2。不写或写 0 时沿用内置默认值，与旧版本行为一致。HTTP/3、metrics、pprof 和 Dashboard 不受影响。这些字段修改后需要重启，热重载会拒绝包含这些改动的配置。`server_engine: native` 与 `tls_h1_engine: native` 在设置了 `read_timeout`、`write_timeout` 或较小的 `max_header_bytes` 时自动交给 Go net/http 处理。

**Favicon 兜底（`favicon_fallback`）**：浏览器访问任何站点都会请求 `/favicon.ico`。后端没有这个文件时常返回 404，甚至 500，导致监控和 Dashboard 把它计为错误。默认开启兜底：代理路由收到后端对 `GET`/`HEAD /favicon.ico` 的 4xx/5xx 时，网关改为返回 `204 No Content`（缓存一天），不重试，不计入熔断和被动健康失败。后端正常返回图标时原样透传。写 `favicon_fallback: false` 可关闭，修改支持热重载。

**停机摘流（`drain_delay`）**：收到停止信号后，`/readyz` 先返回 503，并主动从 Consul / litemesh 注销，然后等待一段时间再关闭监听端口，让前面的负载均衡停止把新请求发过来。

- **不写（默认，自动）**：只在确实有人观察时才等待——已注册到 Consul / litemesh 时，先注销再等 1 秒；最近 2 分钟内 `/readyz` 被探测过（K8s readinessProbe、云负载均衡）时等 5 秒；单机、无人探测时立即停止。
- `drain_delay: 0` 关闭等待；`drain_delay: N` 固定等待 N 秒（例如负载均衡只做 TCP 探测、自动检测不到时）。
- 等待期间再按一次 Ctrl-C（或再发一次 SIGTERM）可立即跳过。
- 从旧版本升级：旧版生成的配置里写着 `drain_delay: 5`，会被视为显式设置而继续等待 5 秒；想用自动模式请删掉这一行。

---

### 1.1 入口插件（Ingress）

编译期插件可在 Site 匹配和路径清理之前接管指定入口上的 HTTP 请求。数组顺序是
执行顺序，返回未处理时继续后续插件与 Site 路由。默认无插件；每个绑定必须有唯一
名称和显式入口列表。缺失插件、未知入口或插件配置错误使配置校验失败。

```yaml
# 标准二进制已编入 forward_proxy；请在 entrypoints 中声明 websecure TLS 入口。
ingress_plugins:
  - name: developer-egress
    type: forward_proxy
    entrypoints: [websecure]
    config:
      username: developer
      hosts: [proxy.example.com]
      password: '$2a$10$REPLACE_WITH_COMPLETE_BCRYPT_HASH'
      probe_resistance: true
      hide_ip: true
      hide_via: true
      allowed_destinations: [example.org, "*.example.org"]
      allowed_ports: [80, 443]
```

先执行 `litegate -hash '你的密码'`，将完整 bcrypt 哈希填入 `password`。
客户端仍使用原始密码。`password_env` 是从环境变量读取原始密码的替代方案，
必须与 `password` 二选一；不接受明文 `password`。`hosts` 匹配 TLS SNI，
不是 CONNECT 的目标 Host；不匹配或没有 TLS/SNI 时回落到正常路由。
省略 `hosts` 不限制入口域名。防探测开启后认证失败回落，需要普通 Site 或兜底站点。
`hide_ip`、`hide_via` 默认开启：普通 HTTP 请求转发时移除已有来源 IP 头与 Via。
显式关闭时分别追加来源 IP 到 Forwarded、追加 LiteGate 的 Via；不改写 CONNECT 数据。

全局来源检查仍先执行；被插件处理的请求不进入 Site 中间件，宿主按 `ingress:<binding name>` 统一记录访问日志、指标和 Dashboard。
LiteGate Forward/Connect 注入的内部流量不执行入口插件。候选实例初始化失败保留
旧实例，成功提交后旧请求在 `http.shutdown_grace` 内排空（未设置时 30 秒），到期取消实例 Context 并带截止时间关闭；关闭进程则立即关闭实例。
共用网站入口时必须配置 `hosts` 或开启 `probe_resistance`，避免本站 absolute-form 请求收到 407。仅改变 `password_env` 所指环境变量值不会重建未变化的绑定，需改变绑定配置或重启。
成功 bcrypt 认证缓存头部 SHA-256 摘要 5 分钟，命中续期并做常量时间比较；每实例最多同时执行两次 bcrypt，等待槽位受请求 Context 约束且最多 100ms。通配规则默认拒绝本机网卡地址、`64:ff9b::/96`、`240.0.0.0/4` 和 `198.18.0.0/15`，有意访问需显式 IP/CIDR。每个解析地址单独使用拨号超时。网卡地址缓存 30 秒后按需刷新；云主机 1:1 NAT 的弹性公网 IP 可能不在网卡上，应显式加入 `denied_destinations`。绑定不变时，仅修改 `shutdown_grace` 不更新复用实例的宽限期，需改变绑定或重启。HTTP/2/3 下载结束即停止上传并结束响应，半关闭只在 HTTP/1 劫持连接上保留。
完整公共契约与运行示例见 [入口插件指南](../../ingress-plugin-guide.md)。

### 1.2 共享 443 的 SNI / L4 分流

`entrypoints.websecure.routes` 在 HTTPS 解密之前检查 TLS ClientHello，根据 SNI
将连接交给 L4 上游或命名 Stream。未匹配的域名继续进入普通 HTTPS 站点。
当前显式传输路由只支持 `websecure`，并要求 `tls: true`。

#### 直接透传到 TLS 后端

下面配置写在 `config.yaml` 中。`tcp.example.com` 的连接原样转发到 TLS 后端，
其他域名继续由 LiteGate 处理 HTTPS：

```yaml
entrypoints:
  web:
    address: ":80"
  websecure:
    address: ":443"
    tls: true
    default: http
    on_non_tls: reject
    on_no_sni: reject
    inspect:
      timeout: 5s
      max_pending: 2048
      per_ip_pending: 16
    routes:
      - name: private-tls
        match:
          sni: tcp.example.com
        handle:
          proxy: tcp://127.0.0.1:444
```

`handle.proxy` 不终止 TLS，后端必须从第一个字节执行 TLS 握手并持有对应证书。
它也支持 `unix:///run/service/tls.sock` 形式的 TCP Unix socket。

#### 推荐：用 Stream 的 site 简写自动生成路由

简单场景不必手写上面的 `routes`。全局保留 `websecure` 监听，在
`streams/database.yaml` 中定义：

```yaml
site: tcp://db.example.com
name: database
proxy: 127.0.0.1:3306
```

它自动挂载 `websecure` 并生成 SNI 路由；无需再在 `config.yaml` 重复配置同一域名。
默认透传 TLS。如需 LiteGate 解密 TLS，再在 Stream 中配置 `tls.enabled: true`
及证书来源；`proxy` 指向的后端此时接收明文 TCP。

需要显式选路到已有 Stream 时，路由写作下面形式，并合并到
`entrypoints.websecure.routes`；名为 `database` 的 Stream 必须已存在且使用
`listen: false`。每条路由的 `handle.proxy` 与 `handle.stream` 二选一：

```yaml
entrypoints:
  websecure:
    address: ":443"
    tls: true
    routes:
      - name: database
        match:
          sni: db.example.com
        handle:
          stream: database
```

| 字段 | 含义 |
| --- | --- |
| `match.sni` | 一个域名或域名列表，支持 `*.example.com`。 |
| `match.sni_regex` | 正则匹配 SNI；简单域名优先用 `sni`。 |
| `match.alpn` | 可选，限制 ClientHello 提供的协议，如 `[h2]`；匹配协议区分大小写。 |
| `handle.proxy` | 原样转发 TLS 的 TCP / Unix socket 后端。 |
| `handle.stream` | 已存在的命名 Stream，执行其 TLS、ACL 和 L4 转发策略。 |
| `default` | 不匹配路由时回落到 HTTP/HTTPS 处理，当前只支持 `http`。 |
| `on_non_tls`, `on_no_sni` | 非 TLS / 无 SNI 时可配置 `http` 或 `reject`。 |
| `inspect` | ClientHello 检查超时与并发上限。 |

显式路由在声明相同 SNI 且未限定 ALPN 时优先于自动 Stream 路由；限定 ALPN
的显式路由只接管对应协议，其余协议仍可使用自动路由。普通明文 TCP 和 UDP
没有 TLS SNI，不能靠此方式按域名分流。UDP/QUIC 也不走这里的 TCP 443 路由。
不要无意间让 L4 Stream 与 HTTP 站点使用相同域名：SNI 分流发生在 HTTP 路由之前。
完整 Stream 场景见 [L4 指南](l4-guide.md)。

### 1.3 明文 HTTP/1.1 服务引擎（`http.server_engine`）

```yaml
http:
  server_engine: native   # 默认 standard
```

`native` 让明文 HTTP/1.1 入口（`web` 和非 TLS 的额外入口、unix socket）改用 LiteGate 自己的连接循环，路由、中间件、插件和反代逻辑完全不变。网关 CPU 吃紧时收益最明显，具体效果应以自己的业务负载实测为准。这是全局配置，默认 `standard`，修改后需要重启。

- 只处理最常见的请求形态：标准 HTTP/1.1 请求行、唯一的 Host、可选的单个 Content-Length 正文、头部不超过 8KB / 100 行。
- 其余请求（chunked 正文、WebSocket/Upgrade、`Expect: 100-continue`、HTTP/1.0、h2c、格式异常等）会把已读字节原样交给 Go net/http 处理，该连接之后一直由 net/http 服务，行为与 `standard` 完全一致。交还次数按原因计入指标 `litegate_http1_native_handoffs_total{reason}`。
- 处理超过 1 秒的请求才开始检测客户端断开（net/http 对每个请求都检测），检测到断开后照常取消上游请求；更短的请求本来就会很快结束，省掉这笔开销。
- HTTPS、HTTP/2、HTTP/3 继续使用原有协议栈。
- 响应头的字段顺序可能与 `standard` 不同。

### 1.4 TLS HTTP/1.1 服务引擎（`http.tls_h1_engine`）

```yaml
http:
  tls_h1_engine: native   # 默认 standard；修改后重启
```

该开关独立于明文的 `server_engine`。TLS 握手、证书验证、mTLS 和加密仍由 Go `crypto/tls` 处理；握手后仅 HTTP/1.1 使用原生请求循环，协商到 H2 或其他 ALPN 的连接交回原来的 net/http 协议栈，保留构建时的 H2 patch。HTTP/3 不受影响。

原生请求范围、特殊请求回退和客户端断开检测行为同 1.3：取消通知可能延迟约一秒。配置了整个请求的 `read_timeout`、`write_timeout` 或较小头部上限时，自动保留 net/http 路径以执行这些限制。默认 `standard`。如需回退，改为 `standard` 并重启。

## 2. 静态 TLS

```yaml
tls:
  enabled: false
  certs_dir: "./certs"

  # 本地 CA（自签自信任，对标 Caddy tls internal）
  local_ca: false                       # 启用本地 CA 按需为本地域名签发叶子证书
  local_ca_domains: [".localhost", ".test"]   # 允许签发的域名白名单（.开头=后缀匹配）
  local_ca_trust: false                 # 仅首次生成时自动装入系统信任库（建议仅本机开发开启）
```

`tls.enabled` 省略且 `auto_cert.enabled: false` 时，即使站点配置了证书，HTTPS 也不监听，启动和热重载会输出一次告警。要使用站点自带证书，请设置 `tls.enabled: true`。显式写 `enabled: false` 表示有意关闭，不告警。

本地 CA 等同 Caddy 的 `tls internal`，按需为本地域名自签叶子证书。`local_ca_trust` 仅在首次生成时把根证书装入系统信任库，建议只在本机开发时开启。也可以手动执行 `litegate trust` 安装根证书（读取 `--certs-dir`，或配置中的 `tls.certs_dir`，默认 `./certs`），执行 `litegate untrust` 移除系统中所有 LiteGate 根证书。Windows 写入当前用户的信任库；macOS 写入系统钥匙串，Debian/Ubuntu 与 Fedora/RHEL 写入各自的 CA 目录，这两类系统需要管理员权限。

---

## 3. Auto-Cert

显式关闭 `auto_cert.enabled` 后，不会自动申请或续期，包括 TLS 握手和热更新触发的路径。已启用的 `dns_providers` 域名组先于站点证书准备；组内泛域名覆盖的站点等待该证书，申请失败也不会另发 HTTP-01 单域名订单。泛域名申请使用 DNS-01。

Auto-Cert 默认开启；显式设置 `enabled: false` 可关闭自动签发。具体域名或 IP 的 HTTPS 站点在 TCP 443 成功监听后，先复用有效的匹配证书，缺少时默认通过 HTTP-01 申请。仅绑定 `web` 的站点、通配匹配及 `0.0.0.0` / `::` 这类未指定地址不会触发这条申请路径。

`https: true` 仅控制 HTTP 到 HTTPS 的重定向，与申请证书无关。HTTP-01 要求域名解析到网关，公网 TCP 80 可达。`on_demand.enabled` 用于未预先配置域名的 SaaS 授权流程；普通域名站点无需开启它。

```yaml
auto_cert:
  enabled: true
  email: ""                      # 填写你自己的邮箱；example.com 等示例域名会在启动时被拒绝，留空则不带联系方式注册
  domains: []                    # 显式申请的域名或 IP 证书组
  certs_dir: "./certs"
  default_challenge: "http"      # 默认挑战模式: "http" (80 端口) 或 "tls-alpn" (443 端口)
  storage_secret: ""             # 可选：ACME 账号私钥对称加密密钥 (长度需 >= 32 字节)

  # 多 CA 配置
  ca_provider: "letsencrypt"     # letsencrypt, zerossl, google, custom
  acme_url: ""                   # 自定义 ACME 目录服务 URL (在 custom 模式下必填)
  acme_ca_cert: ""               # 私有 ACME HTTPS 根证书路径或内联 PEM
  acme_headers: {}                # 私有 ACME 请求附加头
  proxy: ""                      # ACME 出站代理；留空使用环境变量
  eab_kid: ""                    # 外部账户绑定 Key ID (针对 ZeroSSL 或 GTS)
  eab_hmac: ""                   # 外部账户绑定 HMAC Key (针对 ZeroSSL 或 GTS)
  acme_engine: native            # 只支持 native（lego 已移除），可省略
  acme_profile: ""               # 两种引擎均支持；留空时按 CA / 标识符选择

  provider: ""                   # 旧单 Provider 模式
  provider_config: {}

  dns_providers:
    - name: "aliyun-main"
      type: "aliyun"
      enabled: true
      domains: ["*.example.com", "example.com"]
      ddns:
        enabled: true
        ipv4: ""
        ipv6: ""
        sync_a: true
        sync_aaaa: true
        domains: ["*.example.com"]
      config:
        access_key_id: "..."
        access_key_secret: "..."

  renew_days: 10
  check_interval: 24
  use_staging: false
  propagation_dns: []            # 留空 = 自动：探测 1.1.1.1/8.8.8.8 与 223.5.5.5/119.29.29.29，选用全部可达且更快的一组
  dns_transport: udp             # DNS-01 查询方式：udp（默认）或 tcp
  bootstrap_dns: ""

  dns_update:
    enabled: false
    auto_service_host_sync: false
    ip: ""
    key_prefix: "litedns/v1/records/"
    node_id: ""
    record_ttl: 30
    heartbeat_interval: 30s

  on_demand:
    enabled: false
    ask: "http://your-api/check-domain"
    kv_prefix: ""
    saas_template_site: ""

  webhook_url: ""
  webhook_token: ""
  # 默认不发送私钥；HTTP 发送需要同时显式开启下面两个选项。
  # HTTP 下私钥和 Token 均可能被窃听，请自行评估传输环境。
  webhook_include_key: false
  webhook_allow_insecure_key: false
```

说明：

证书 Webhook 会推送首次签发和续期事件。`webhook_include_key` 默认为 `false`，开启后 HTTPS 可携带私钥；HTTP 还需显式开启 `webhook_allow_insecure_key: true`（默认 `false`），否则会剥离私钥。允许 HTTP 发送私钥时，每个证书管理实例警告一次，因为私钥和 Token 均可能被窃听。`webhook_token` 通过 `X-LiteGate-Token` 请求头发送。修改 Webhook 配置后需重启网关。

`auto_cert.proxy` 为所有 CA 设置 ACME 出站代理，支持 `http`、`https`、`socks5`、`socks5h` URL，可包含代理账号密码。留空使用 `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`；显式代理优先于环境变量，且不受 `NO_PROXY` 影响。地址无效会导致配置校验失败。DNS 服务商 API 和站点反向代理不受影响。HTTP-01 验证仍访问域名的公网 80 端口，必须将请求路由到 LiteGate；此设置不提供公网入站能力。修改后需重启网关。MCP 会隐藏包含凭据的代理 URL，保存脱敏占位符时保留原值。


| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `enabled` | bool | 是否启用自动证书；默认 `true`，可显式关闭 |
| `email` | string | ACME 账号联系邮箱，默认为空。请填写你自己能收信的地址；`example.com`、`.test` 等示例/保留域名会被公共 CA 拒绝，因此在启动检查阶段直接报错（`ca_provider: custom` 除外）。留空时不带联系方式注册，并在启动时给出提示 |
| `ca_provider` | string | 证书颁发机构提供商，默认值为 `letsencrypt` |
| `ca_providers` | array | 可选的有序 CA 回退列表，成功即停止；非空时替代旧的顶层 CA、EAB、URL、信任根和请求头设置。条目字段：`provider`、`eab_kid`、`eab_hmac`、`acme_profile`；自定义 CA 另可设置 `acme_url`、`acme_ca_cert`、`acme_headers`。Google/ZeroSSL 的 EAB 必须在自己的条目中填写；不能与插件 `issuer` 同用，也不能重复配置同一 CA。已有存储的 CA 顺序变更需要按 CA 迁移流程重置 `_cluster_ca_provider` 元数据，保留证书和账户密钥 |
| `key_algorithm` | string | 本机生成的证书密钥算法：`rsa` 或 `ecdsa`。未配置时使用 ECDSA P-384（只写 `key_size` 时仍视为 RSA）。不会立即重签有效证书，在续期或手动重签时应用；外部 CSR 的公钥由调用方决定 |
| `key_size` | int | 仅 RSA：`2048`（默认）、`3072`、`4096`；不能与 ECDSA 同用 |
| `key_curve` | string | 仅 ECDSA：`P384`（默认）、`P256`，也接受 `P-256`、`P-384`；不能与 RSA 同用 |
| `reject_p256_ca` | bool | 对跨过 2027-03-15 的受影响托管证书提前续期。优先选用同一订单中可验证且无需 P-256 CA 的链，仍依赖 P-256 CA 或内置公共生产 CA 的链无法验证时尝试下一家 CA。未配置时，对内置公共 CA（Let's Encrypt、ZeroSSL、Google）的生产地址启用，对自定义与测试环境地址不启用；显式 `true`/`false` 对所有 ACME CA 生效。不影响插件 `issuer` |
| `acme_url` | string | 自定义 ACME 目录接口 URL，仅当 `ca_provider=custom` 时必填 |
| `acme_ca_cert` | string | 自定义 ACME 使用的 PEM 文件路径或内联 PEM bundle；在系统根基础上追加信任根，用于 ACME 服务 HTTPS 和签出证书链验证。如果服务 TLS 根与签发 CA 根不同，应将两者放入同一 bundle；不关闭校验、不修改系统信任库 |
| `eab_kid` | string | 外部账户绑定的 Key ID (ZeroSSL/GTS 强制需要) |
| `eab_hmac` | string | 外部账户绑定的 HMAC Key (ZeroSSL/GTS 强制需要) |
| `dns_transport` | string | DNS-01 的 DNS 查询方式：`udp`（默认，响应被截断时改用 TCP）或 `tcp`（只用 TCP）。作用于 CNAME 跟随、zone 查找以及传播检查（默认查权威 DNS，`disable_complete_propagation` 时查递归 DNS）。适用于 UDP 被拦截或返回过期应答的网络。DNS Provider 的 `config.dns_transport` 可单独覆盖 |
| `acme_engine` | string | ACME 协议引擎，只支持 `native`（默认，内置 `pkg/acme`），可省略。lego 引擎已移除：设为 `lego` 时配置检查和启动会报错，并提示删除该项或改为 `native`。旧版本 lego 签出的证书与账号钥继续使用同一存储加载和续期。环境变量 `LITEGATE_ACME_ENGINE` 优先于此配置 |
| `acme_profile` | string | CA 在 directory 中公布的证书 profile。显式设置优先；留空时，仅对 Let's Encrypt 正式或 staging 目录中的 IP 订单自动选择 `shortlived`，普通域名及其他 CA 保留 CA 默认行为 |
| `domains` | array | 显式申请并续期的域名或 IP 证书组，表示 ACME 签发意图；符合下述 CA 与 Local CA 策略的 HTTPS 站点及启用自动证书的 Stream 也可触发申请，不必重复列出 |
| `renew_days` | int | 续期提前天数，默认 `10`；实际窗口最多为证书完整有效期的三分之一，避免短期证书刚签出就立即续期 |
| `check_interval` | int | 定期检查间隔，单位为小时，默认 `24`；短期证书建议设为 `1`，每小时检查 |
| `storage_secret` | string | 可选，对持久层存储中的 ACME 账号私钥进行 AES-256-GCM 加密的对称密钥，长度需 >= 32 字节；已有账户密钥加密时必须提供，缺少则启动报错并保留原密文 |
| `dns_providers` | array | 多 DNS Provider 配置 |
| `ddns.ipv4` / `ddns.ipv6` | string | 手动指定 IP |
| `dns_update` | object | 将本网关内网 IP 按域名发布到 LiteMesh KV，供 LiteDNS 做内网解析（需启用 litemesh） |
| `on_demand.ask` | string | 按需签发授权检查 URL |
| `on_demand.kv_prefix` | string | 按需域名授权 KV 前缀 |
| `on_demand.saas_template_site` | string | SaaS 域名绑定模板站点 |

多 CA 按配置顺序尝试并跳过冷却条目：限流遵守固定的 `Retry-After` 截止时间，没有有效时间时冷却 1 小时；账户配置错误冷却 24 小时。冷却仅在当前进程内保存，重启后重置。明确的域名验证或 DNS 写记录失败会停止回退，CA 网络故障、超时等仍可尝试下一家。等价的单元素列表沿用旧单 CA 标识，无需重置集群元数据。修改全局 CA 和密钥策略后需要重启；示例、错误分类和存储迁移步骤见[自动证书](../06-certificates/auto-cert.md)。

**IP 地址证书**：可通过具体 IP 的 HTTPS 站点、启用自动证书并列出 IP 的 Stream，或 `auto_cert.domains` 显式证书组触发申请；DNS 通配授权不覆盖 IP。默认或命名公网 CA 的站点/Stream 自动收集仅纳入公网 IP，排除回环、私网、链路本地、CGNAT、多播和未指定地址；显式自定义 `acme_url` 或 issuer 插件可使用内部 IP。显式证书组仍代表用户的签发意图，最终须满足所选 CA 的策略。使用 HTTP-01（TCP 80）或 TLS-ALPN-01（TCP 443），不能使用 DNS-01。下面展示 `auto_cert.domains` 方式，其中 IPv6 填裸地址，不带 `[]`、端口或 `%eth0` 一类 zone 标识。以下保留地址仅作格式示例，申请 Let's Encrypt 时替换成由你控制、CA 可达的真实公网 IPv4 / IPv6；私网地址需要使用支持 IP 签发的私有 ACME CA。

**Local CA 优先级**：启用 `tls.local_ca` 且名称/IP 命中其允许范围时，没有显式 ACME 组的站点/Stream 使用 Local CA，不会隐式提交 ACME。`auto_cert.domains` 或已启用的受管 DNS 组属于显式 ACME 意图，仍按组申请；若希望由 Local CA 签发，应移除对应 ACME 组。Local CA 关闭不会阻止公网 IP 自动申请。生产切换、旧证书复用及续期验收见 [从 lego 切换到 native](../06-certificates/native-acme-migration.md)。

```yaml
auto_cert:
  enabled: true
  ca_provider: letsencrypt
  acme_engine: native
  domains: ["203.0.113.10", "2001:db8::10"]
  default_challenge: tls-alpn
  check_interval: 1
  # acme_profile: shortlived  # LE IP 订单未指定时也会自动选择
```

Let's Encrypt 的 `shortlived` profile 当前有效期为 **160 小时**；profile 的可用性以 CA directory 为准，参见 [Let's Encrypt profiles](https://letsencrypt.org/docs/profiles/)。默认 24 小时检查仍可用于该有效期，建议设为 1 小时以便更早重试失败的续期。`renew_days: 10` 会受三分之一窗口限制，对 160 小时证书约为到期前 53 小时 20 分钟。私有 CA 若要求 profile，可显式配置 `acme_profile`；未配置时不会被强制使用 `shortlived`。

**国内网络的 DNS-01 配置**：默认使用 UDP 和自动选出的公共解析器（`1.1.1.1` / `8.8.8.8` 或 `223.5.5.5` / `119.29.29.29`，取全部可达且更快的一组；都不可达时退回 `223.5.5.5` / `114.114.114.114`），用于 CNAME 跟随和 zone 查找；默认传播检查直接查询权威 DNS，不受递归缓存影响。以下内容主要适用于设置了 `disable_complete_propagation`、改查递归 DNS 的情况。DNS 托管在阿里云不代表递归服务器会立即更新 TXT。先在部署机器验证传播；若日志出现旧 TXT、`expected_present=false` 或权威响应缺少 AA，可尝试以下配置，并确认机器能访问这些服务器的 TCP 53 端口：

```yaml
auto_cert:
  dns_transport: tcp
  propagation_dns: ["1.1.1.1:53", "8.8.8.8:53"]
```

切换 TCP 不会清除递归缓存。阿里云同名重复申请实测中，600 秒 TTL 尚未到期时，国内递归服务器的 UDP/TCP 均返回旧值，而公共递归 TCP 已返回新值；这是测试网络的结果，不保证其他国内网络相同。需要继续使用原递归服务器时，应等待旧缓存过期再试，或将 Provider 的 `config.timeout` 增大到覆盖剩余 TTL 并留出轮询余量。若权威响应持续缺少 AA，须排查 DNS 路径，仅增加超时不能解决。不要用跳过传播检查掩盖此问题。

原生引擎按每个 DNS 订单计算整单预算：至少 10 分钟，并覆盖 Provider 的传播 `timeout`、已配置的正数 `propagation_wait` 及额外 2 分钟；不再用固定 10 分钟截断较长传播配置。只等待并跳过检查时，预算不包含传播检查的 `timeout`。调用方更短的截止时间仍优先。`propagation_wait` 在一组 DNS 挑战中只等待一次；显式 `propagation_wait: "0s"` 配合 `skip_propagation_check: "true"` 表示立即跳过传播检查，与 lego 一致。没有配置 `propagation_wait` 时，单独设置 `skip_propagation_check` 不生效。

按需签发的授权、加锁与读取已有证书仍使用 2 分钟准备预算；实际 native 签发另用上述订单预算，长 DNS 传播不受准备阶段固定 2 分钟限制。关闭、父截止时间或分布式锁丢失仍会取消操作。生产应提前准备传播耗时较长的证书，不要依赖首个浏览器握手等待完整签发。

---

### 3.1 ECH（Encrypted ClientHello）

在主配置中开启浏览器到网关的 ECH，复用已启用的 DNS 提供商：

```yaml
ech:
  enabled: true
  groups:
    - public_name: ech.example.com
      dns_provider: aliyun-main
    - public_name: ech.example.net
      dns_provider: cloudflare-main
  storage: file
  # KV 集群可改为：
  # storage: kv
  # kv:
  #   provider: litemesh  # 或 consul，复用对应连接和 namespace
  #   key_prefix: litegate/ech/mycluster/
  # key_prefix: litegate/ech/mycluster/
```

默认关闭。需要 `auto_cert.enabled: true`、TCP 443 的 `websecure`、允许 TLS 1.3 的站点，以及内置阿里云或 Cloudflare 提供商。域名必须是具体 ASCII 名称；网站需要直接 A/AAAA，不能使用 CNAME；Cloudflare 必须 DNS only。

自动保障公共名称的证书申请、持久化 ECH 密钥并发布 HTTPS DNS 记录（TTL 600 秒）。每 7 天轮换；每个域名独立发布与重试，旧密钥不再被潜在 DNS 记录引用后保留 14 天，失败每分钟重试；不会覆盖非本实例管理的 HTTPS 记录。配置修改需要重启。各组密钥位于 `auto_cert.certs_dir/ech/<public_name>/state.json`（回退到 `tls.certs_dir`；匹配的旧单组状态目录继续复用），需要持久化备份；兼容的 auto 模式仅在启用 Consul/LiteMesh config_watch 时将加密状态共享到 KV；推荐显式 storage: kv，并填写 kv.provider 和 kv.key_prefix，由发布租约保证单个 DNS 写入者；各节点必须使用相同 storage_secret、public_name、提供商、站点配置及 key_prefix。显式 storage: file 使用单节点本地模式。关闭前先撤回 HTTPS 记录并等待 DNS 缓存过期。完整配置与测试步骤见 [ECH](../06-certificates/ech.md)。

## 4. Consul

```yaml
consul:
  enabled: false
  address: "127.0.0.1:8500"
  datacenter: "dc1"
  token: ""
  roles:
    config_watch: false
    cert_storage: false
    service_register: false
  keys:
    config_prefix: "litegate/config/sites/"
    cert_prefix: "litegate/certs/"
    stream_prefix: "litegate/streams/"
  service:
    id: ""
    name: "litegate"
    address: ""   # 注册地址；留空时自动探测本机出口 IP
    tags: ["gateway", "edge"]
    meta:
      version: "1.0"
```

---

## 5. Litemesh

```yaml
litemesh:
  enabled: false
  address: "127.0.0.1:8080"
  token: ""
  namespace: ""
  mtls: false
  spiffe_id: ""
  workload_service_id: ""
  workload_token: ""
  mtls_port: 8443
  roles:
    config_watch: false
    cert_storage: false
    service_register: true
  keys:
    config_prefix: "litegate/config/sites/"
    stream_prefix: "litegate/config/streams/"
    cert_prefix: "litegate/certs/"
  service:
    id: ""
    name: "litegate"
    address: ""   # 注册地址；留空时自动探测本机出口 IP
    tags: ["gateway", "edge"]
    meta:
      version: "1.0"
```


同步和远程启动使用相同的 `-litemesh-namespace prod`，也可设置 `LITEGATE_LITEMESH_NAMESPACE`；未指定时主配置从 `default` 读取。普通 API Token 必须与 Litemesh 的 `auth.token` 匹配。namespace 不提供租户 ACL。

workload 凭据支持证书签发、安全策略读取和 `authz` / `cert` 事件订阅，不授予 KV 或注册变更权限；配置监听和发现连接需要另外配置普通 API 凭据。启用 mTLS 后，证书初始化失败会后台重试；有效证书和策略缓存均就绪后 `/readyz` 才就绪。共享证书的锁和 CAS 不保证网络分区下的全局互斥。

---

## 6. Service Discovery

```yaml
service_discovery:
  catalogs:
    - enabled: false
      provider: "consul"          # consul / discovery
      name: ""                    # 插件发现源实例名（同类型内唯一）
      config: {}                  # 插件发现源专用键值配置
      url: "127.0.0.1:8500"
      service_name: ""
      resolve_via: ""             # consul / litemesh
      default_domain: ""
      auth_mode: "disabled"       # disabled / auto
      token: ""
      namespace: ""
      jwt_auth_url: ""
      md5_auth_url: ""

    - enabled: false
      provider: "docker"
      socket_path: "/var/run/docker.sock"
      network_mode: "internal"     # internal (容器网 IP) 或 external (主端口映射 IP)
      swarm_mode: false            # 显式开启 Swarm 模式
      swarm_auto_detect: false     # 显式允许检测 Manager

  tag_entrypoints:
    allowed_ports: []              # 允许服务标签新开的监听端口(HTTP 入口与 TCP/UDP Stream)，如 [8080, 15432]
  path_ingress: true             # Magic Ingress 路径路由(http://网关/<服务名>/...)，仅对未声明 Router 的服务、且只在未匹配站点或通配兜底站点上生效
```

服务标签(`litegate.entrypoints.<name>.address`、`litegate.tcp.port`、`litegate.udp.port`)只能在 `tag_entrypoints.allowed_ports` 列出的端口上新开监听，且不能与本文件中的入口同名或同端口；为空时标签不能新开端口，只能引用已有入口(默认 `web`、`websecure`)。详见[服务标签使用指南](tag-dsl.md)。

> [!NOTE]
> `catalogs` 是数组。当前代码已经不是旧的 `catalog` 单对象模式。
> 外部 Discovery Provider 使用其注册名作为 `provider`，专用配置放在 `config`，并可用 `name` 区分同类型多实例。

```yaml
socket_path: "ssh://root@192.168.50.44:22"
ssh:
  password_env: "LITEGATE_DOCKER_SSH_PASSWORD"
  known_hosts_file: "/etc/litegate/known_hosts"
  connect_timeout: "10s"
  # private_key_file: "/etc/litegate/docker_ed25519"
  # agent_socket: "/run/ssh-agent.sock"
```

---

## 7. Cache 与 Redis



```yaml
cache:
  local_ttl: "60s"
  proxy_cache_max_entries: 10000  # 本地代理缓存 LRU 条目上限
  proxy_cache:
    backend: local              # local | redis；选 Redis 时也需启用下方连接
    namespace: default          # 不同环境使用不同命名空间
    max_object_bytes: 262144    # 256KB
    redis_timeout: 200ms
    # stale_while_revalidate: 0s # Redis 默认关闭；本地未配置时尊重上游窗口
  redis:
    enabled: false
    mode: "standalone"              # standalone 或 cluster
    address: "localhost:6379"
    addr: ""                      # address 的别名
    addrs: []                     # Redis Cluster 节点，如 ["redis-1:6379", "redis-2:6379"]
    username: ""
    password: ""
    db: 1
    tls: false
    pool_size: 20
    min_idle_conns: 5  # 兼容旧配置；Redigo 按需创建连接，不主动预热
    dial_timeout: "3s"
    read_timeout: "2s"
    write_timeout: "2s"
    max_retries: 2

redis:
  enabled: false
  mode: "standalone"
  address: "localhost:6379"
  addr: ""
  addrs: []
  username: ""
  password: ""
  db: 0
  tls: false
  pool_size: 20
  min_idle_conns: 5  # 兼容旧配置；Redigo 按需创建连接，不主动预热
  dial_timeout: "3s"
  read_timeout: "2s"
  write_timeout: "2s"
  max_retries: 2
```

---

代理缓存多节点共享必须显式选择 `cache.proxy_cache.backend: redis`，仅启用 Redis 不会切换后端。连接优先使用已启用的 cache.redis，其次全局 redis。proxy_cache_max_entries 仅限制本地条目，Redis 容量需单独配置。Redis 故障时绕过缓存，默认关闭旧内容返回。写成功后可用 `on_success.invalidate_proxy_cache` 清理命名读取路由；dashboard `POST /api/proxy-cache/purge` 支持 all/site/route/key 范围，沿用现有鉴权。

## 9. Dashboard / Metrics / Pprof

```yaml
dashboard:
  enabled: true
  port: 9999
  address: 127.0.0.1             # 监听 IP；留空表示监听所有网卡（兼容旧行为，启动时会告警）
  username: "admin"
  password: "$2a$..."
  token: ""                      # 管理 API Token (X-API-Key 头校验)
  cookie_secret: ""              # Cookie 加密密钥 (AES-256 格式密钥)
  allowed_origins: []            # 允许跨域及 WebSocket 访问的来源列表 (留空表示仅限 Same Origin)
  require_secure_cookie: false   # 是否强制只能通过 HTTPS 传输控制台会话 Cookie
  theme: light                   # 控制台所有页面的默认外观：light（默认）| dark | auto

metrics:
  enabled: false
  port: 9090

pprof:
  enabled: false
  port: 6060
```

控制台登录按客户端限制失败次数：5 分钟内失败 5 次后，后续尝试返回 `429`，直到窗口结束。退出登录会吊销当前会话 Cookie。转发到控制台的 `/login` 快捷入口只在 IP 访问和泛匹配（`*`）站点上提供，不会出现在具名域名下。

`theme` 设置控制台所有页面（包括登录页）的默认外观：`light`（不写时的默认值）、`dark`，或 `auto` 跟随每位访问者的操作系统设置。它只是默认值：访问者用太阳/月亮按钮选过主题后，选择保存在各自的浏览器里，并优先于这个配置。控制台不会写入这个配置项。填写未知值时会记录警告并回退为 `light`。与其他 `dashboard` 配置项一样只在启动时读取，修改后需要重启。

### Go 运行时 (runtime)

调整 Go 调度器和垃圾回收（GC）。省略的字段沿用 Go 默认值。

```yaml
runtime:
  gomaxprocs: 4         # 同时执行 Go 代码的线程数上限，省略或填 0 时由 Go 自动选择
  gc_percent: 200        # 等价于 GOGC，范围 25~1000；不写即 Go 默认的 100
  memory_limit: 1GiB     # 等价于 GOMEMLIMIT，单位 B/KiB/MiB/GiB/TiB，最小 64MiB
```

* **`gc_percent`**：存活堆增长到多少百分比时触发下一轮 GC。LiteGate 常驻内存小，默认值下高并发时每秒可能 GC 几十轮；调到 `200` 可明显减少 GC 次数（16 vCPU 上 `respond` 站点实测吞吐约 +13%），代价是内存占用随之增加。
* **`memory_limit`**：内存软上限，接近时 GC 会提前、更频繁地运行。提高 `gc_percent` 时建议同时设置，避免内存无界增长；取值应低于机器或容器内存，并为其他进程留出余量。只提高 `gc_percent` 而不设上限时，启动日志会给出警告。
* `gomaxprocs` 为正整数（最大 1024）时固定进程的调度并行度。选值时请在相同吞吐下对比每请求 CPU 成本和尾延迟。
* 已设置 `GOMAXPROCS`、`GOGC` 或 `GOMEMLIMIT` 环境变量时，该变量覆盖对应配置项，启动日志会给出警告。
* 修改 `runtime` 需要重启进程，热重载会拒绝这一变更。

---

## 10. 日志

```yaml
log:
  level: "info"                  # debug / info / warn / error
  format: "console"              # console / json

  webhook:
    enabled: false
    url: "https://example.com/webhook"
    levels: ["error", "fatal", "panic"]
    headers:
      Content-Type: "application/json"

  access_log:
    enabled: true
    stdout: true
    level: info
    file_enabled: false
    file: "" # defaults to ./logs/access.log when file_enabled is true
    max_size: 100         # 可选。单个日志文件最大大小 (MB)
    max_age: 7            # 可选。旧日志文件最大保留天数
    max_backups: 30       # 可选。最大保留的旧日志文件个数
    compress: true        # 可选。是否压缩旧日志文件 (gzip)
    routing_detail: false
    webhook:
      enabled: false
      url: "http://mq-gateway:8080/access-log"
      batch_size: 100
      interval: "1s"
      headers:
        Authorization: "Bearer token"
```

---

## 11. 全局 IP 限制

```yaml
ip_restriction:
  allow_ips: []
  deny_ips: []

stream_ip_restriction:
  allow_ips: []
  deny_ips: []
```

---

## 12. MCP

```yaml
mcp:
  enabled: false
  port: 8080
  token: ""                      # admin Token：完全权限，自己保留
  diagnose_token: ""             # 诊断 Token：只读，给 AI 排障用
  public_url: ""                 # 可选，仅当反向代理改了路径时填写
```

- `token` 和 `diagnose_token` 都通过请求头 `Authorization: Bearer <token>` 传递，两者不能相同。
- `diagnose_token` 只能调用诊断类工具（站点诊断、近期请求与错误、证书和隧道状态），不能读取完整配置，也不能保存、删除、发布或重载配置。网关报错时，把它交给 AI 即可。
- 至少要配一个 Token；一个都没配时，所有 MCP（SSE）连接都会被拒绝。
- 需要更细的权限（如 `configure`）时，可用 `access_tokens` 列表，每项写 `token` 和 `permission`（`diagnose` / `configure` / `admin`）。
- 不配 `public_url` 也能直连 `http://<网关地址>:<port>/sse`。只有当反向代理改了路径（例如对外是 `/mcp/sse`）时才需要配置。

---

## 13. Auth Providers

```yaml
auth_providers:
  google:
    enabled: true
    type: "oidc"
    issuer: "https://accounts.google.com"
    client_id: "..."
    client_secret: "..."
    scopes: ["openid", "email", "profile"]
    callback_path: "/_auth/callback/google"
    notify_url: ""
    clock_skew: "5m"
    allowed_signing_algs: ["RS256"]
    introspection_url: ""
    introspection_interval: "5m"

  github:
    enabled: true
    type: "oauth2"
    client_id: "..."
    client_secret: "..."
    scopes: ["read:user", "user:email"]
    auth_url: "https://github.com/login/oauth/authorize"
    token_url: "https://github.com/login/oauth/access_token"
    callback_path: "/_auth/callback/github"
```

字段说明：

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `type` | string | 认证协议类型，可选 `oidc` 或 `oauth2` |
| `issuer` | string | OIDC Discovery Issuer 地址（仅 OIDC 必填，网关自动拉取 `.well-known/openid-configuration`） |
| `client_id` | string | OAuth2 / OIDC Client ID |
| `client_secret` | string | OAuth2 / OIDC Client Secret |
| `scopes` | string[] | 申请授权的作用域列表（默认 `["openid", "email", "profile"]`） |
| `callback_path` | string | 授权回调路径（默认 `/_auth/callback/<provider>`） |
| `notify_url` | string | 可选。Token 事件通知 Webhook 回调地址 |
| `auth_url` | string | 非 OIDC 标准 OAuth2 服务的授权发起地址 |
| `token_url` | string | 非 OIDC 标准 OAuth2 服务的 Token 交换接口地址 |
| `user_info_url` | string | 可选 OAuth2 用户信息 JSON 接口，以 Bearer Token 请求。GitHub 默认使用 `/user`；获取失败会拒绝登录。通用 OAuth2 使用身份访问规则时应配置此接口。 |
| `clock_skew` | string | OIDC 过期、签发和生效时间校验的非负容忍偏差，例如 `5m`；默认 `0` 严格校验。 |
| `allowed_signing_algs` | string[] | 允许的 JWT 签名算法列表，例如 `["RS256", "ES256"]` |
| `introspection_url` | string | RFC 7662 Token 内省接口地址 |
| `introspection_interval` | string | Token 内省刷新周期，例如 `5m` |
| `auth_params` | map | 追加或覆盖授权请求参数（如 `prompt: login`），值为空表示去掉默认值。Google 默认 `access_type: offline`、`prompt: consent`，其他 IdP 默认不带 |

---

## 14. OIDC Security

```yaml
oidc_security:
  token_allowed_ips: []
  me_allowed_ips: []
  token_one_shot: false
  cookie_secret: ""
  cookie_same_site: "lax"        # lax / strict / none
  max_concurrent_sessions: 10
  token_endpoint_enabled: false  # 开启 /_litegate/oauth/token
  refresh_allowed_ips: []        # /_litegate/oauth/refresh 调用方，默认仅本机
  allowed_redirect_hosts: []     # 允许 redirect_back 跳转的外部主机
  login_failure_limit: 20        # 同一 IP 15 分钟内登录回调失败上限，负数关闭
```

---

## 15. Real IP

```yaml
real_ip:
  # 受信任的反向代理/SLB IP列表，用于网关信任并解析上一跳传递的 X-Forwarded-For 真实客户端 IP
  trusted_proxies:
    - "127.0.0.1/32"
    - "10.0.0.5/32"
  # 允许通过 X-Selector-Sid 进行东西向服务间物理选路的可信内网微服务客户端 IP/网段列表
  selector_trusted_clients:
    - "127.0.0.1/32"
    - "10.0.0.0/8"
```

说明：

* **`trusted_proxies`**：代理信任网段，规定网关信任哪些上一跳代理。通常只配置几台前置负载均衡/SLB的特定 IP。默认为空：不信任任何上一跳，忽略 `X-Forwarded-For`，客户端 IP 即直连地址。同机前置 nginx 等代理时需显式加入 `127.0.0.1`。
按 IP 限流复用入口解析的客户端地址，不直接读取请求头。只有直连地址属于 `real_ip.trusted_proxies`（或受文件权限保护的 Unix 入口）才解析 XFF；多条同名头作为完整链从右向左解析，使用第一个非受信 IP，并统一 IPv4/IPv6 表示。遇到边界上的非法或空地址时回退到直连地址。前置代理必须覆盖客户端提交的 XFF，或在完整链右侧追加它实际观察到的客户端 IP；若代理原样透传客户端自报地址，网关无法鉴别。不要把公网客户端所在网段或 `0.0.0.0/0`、`::/0` 配置为受信代理。

* **`selector_trusted_clients`**：东西向可信物理选路客户端授权网段。仅在此网段内的真实客户端发起的请求，网关才允许提取并提升 `X-Selector-Sid` 用于实例物理隔离选路；外网非受信客户端携带的 `X-Selector-Sid` 将在网关入口处被物理强力抹除，防范外部伪造。若未配置此项，系统将优雅兜底 Fallback 指向 `trusted_proxies`。


---

## 16. 其他

```yaml
sites_dir: "./sites"
streams_dir: "./streams"
# disable_trace_id: true   # 不写时自动：performance 模式下未开启 tracing / access_log 则不生成 TraceID；显式写 true/false 以写的为准

# Cookie 会话保持加密密钥（32 字节 hex）。多节点部署需所有节点配相同值，
# 否则跨节点的粘连 Cookie 无法解密。配合 action 的 lb_policy: cookie 使用
sticky_key: ""

# OpenTelemetry 分布式链路追踪 (OTLP/HTTP)
# 使用 OTLP/HTTP JSON；接收端须返回 HTTP 200 和 application/json 的响应对象（成功时为 {}）。
# 临时网络错误及 429/502/503/504 在后台退避重试：每批最多发送 3 次，总预算 10 秒。
# 尊重 Retry-After；部分成功只记录拒绝数和告警，不重发整批。永久错误或预算耗尽后丢弃。
# 请求侧有界队列满时丢弃，不阻塞代理。
# 停机最多用 2 秒清空队列；不提供持久化投递保证。
tracing:
  enabled: false
  endpoint: "http://127.0.0.1:4318" # OTLP/HTTP 接收端地址（自动拼接 /v1/traces）
  service_name: "litegate"
  sample_ratio: 1.0                  # 采样率 0.0 - 1.0 (1.0 = 100% 全量采样)
  trust_incoming_sampled: true       # 是否信任客户端发来的 traceparent sampled 标志
  batch_size: 128
  interval: "2s"

# 被动健康检查与异常节点剔除 (Outlier Detection)
passive_health:
  consecutive_failures: 5            # 连续失败次数阈值（超过后自动剔除该节点）
  base_ejection_time: "3s"           # 首次剔除隔离时长
  max_ejection_time: "30s"           # 指数退避的最大隔离封禁时长
  ejection_reset_time: "30s"         # 节点稳定运行时衰减重置回基础隔离时长的等待期

# 外部插件动态加载目录
# plugin_config:
#   path: "./plugins"
#   watch: true
```

---

## 17. 最小示例

```yaml
http:
  port: 80
  https_port: 443

sites_dir: "./sites"
streams_dir: "./streams"

mcp:
  enabled: true
  port: 8080
  diagnose_token: "change-me"   # 只读诊断，给 AI 用

dashboard:
  enabled: true
  port: 9999
  username: "admin"
  password: "$2a$..."
```

---

## 18. 扫描保护 (Scan Protection)

`scan_protection` 提供基于威胁评分机制的动态扫描阻断，能够在黑客探测敏感文件路径（如 `.git`、`.env`）或不存在的 API 时，自动封禁源 IP。

```yaml
scan_protection:
  enabled: false                      # 扫描保护总开关，默认关闭。支持看板/API 运行时动态热切
  block_duration: "1h"                # 自动封禁持续时间，支持 h/m/s
  max_404_attempts: 6                 # 观察期内允许的最大 404 越权探测次数，超过加分并进入阻断
  observation_period: "1m"            # 滑动观察窗口时间范围
  block_direct_ip: false              # 首次上线建议保持 false，无误伤再改 true。开启后直接通过 IP 访问网关（无 Host）的恶意行为将被立即阻断
  forbidden_paths:
    - ".env"
    - ".php"
    - ".jsp"
    - ".asp"
    - ".aspx"
    - "/wp-admin"
    - "/wp-content"
    - "/phpmyadmin"

  global_rules:
    - name: "block_unsupported_ext"
      match:
        path_exact:
          - ".php"
          - ".php3"
          - ".php5"
          - ".php7"
          - ".phtml"
          - ".pht"
          - ".asp"
          - ".aspx"
          - ".ashx"
          - ".asmx"
          - ".jsp"
          - ".jspx"
          - ".cgi"
          - ".cfm"
      action: "deny"
      score: 30
      reason: "unsupported_ext_probe"

    - name: "secrets_and_vcs"
      match:
        path_exact:    ["/.git", "/.svn", "/.env", "/.htpasswd"]
        path_contains: ["/.git/", "/.env.", "/id_rsa", "/.ssh/", "/.aws/credentials", "/.docker/config.json"]
      action: "deny"
      score: 30
      reason: "secret_or_vcs_probe"

    - name: "admin_tool_probe"
      match:
        path_prefix:   ["/phpmyadmin", "/pma", "/adminer", "/manager/html", "/cgi-bin/"]
        path_contains: ["/vendor/phpunit/"]
      action: "deny"
      score: 30
      reason: "admin_tool_probe"
```

字段说明：

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `enabled` | bool | 是否启用扫描保护模块。 |
| `block_duration` | string | 封禁持续时间，例如 `"1h"` 或 `"30m"`。 |
| `max_404_attempts` | int | 允许的探测最大 404 响应数限制。 |
| `observation_period` | string | 探测窗口滑动时间。 |
| `forbidden_paths` | string[] | 敏感路径后缀或前缀后缀定义。 |
| `block_direct_ip` | bool | 是否禁止直接 IP 访问。 |
| `global_rules` | array | 扫描阻断规则，包含匹配规则与执行动作。支持 `deny`, `tarpit`, `rate_limit`, `score`, `observe` 动作类型。 |

---

## 19. LiteGate Connect

Connect 让 Home 节点主动连接 Cloud，并通过 Cloud 的公网 80/443 发布 Home Site：

```yaml
connect:
  server:                         # Cloud 节点
    enabled: true
    hostname: connect.example.com
    path: /_litegate/connect/v1
    state_file: data/connect-registry.json
    health:
      enabled: false              # 可选：对发布域名执行端到端健康检查
      node_name: cloud-node-01    # 节点唯一名称（可选，默认使用主机名，容器环境建议显式指定）
      advertise_addr: 10.0.0.5    # 发布到 LiteDNS / LiteMesh 的 Cloud 地址
      advertise_port: 443
      probe_path: /healthz        # 通过 Connect 反向隧道探测
      probe_interval: 5s
      probe_timeout: 2s
      ttl: 15s                    # 仅 service_registration 开启时使用
      fail_threshold: 2
      max_concurrent_probes: 32
      dns_registration:           # 将 passing 域名写入 LiteDNS KV；默认关闭
        enabled: false
        key_prefix: litedns/v1/records/
        record_ttl: 10
        kv_ttl: 15s
      service_registration:       # 将 passing 域名注册成 LiteMesh 服务；默认关闭
        enabled: false
    peers:
      private:
        token_file: /etc/litegate/secrets/private-connect.token
        allowed_domains: ["*.private.example.com"]  # 节点名是 DNS 标签时可省略；自动拥有 *.private.connect.internal（仅 forward_only 流）
        # referenced_by: ["a.example.com"]  # 可选：允许站点配置通过 connect://<hostname> 跨域名引用该 Peer
        max_sites: 200
        max_connections: 4096
        sessions: 2
        max_registrations_per_minute: 30

  client:                         # Private 节点
    enabled: true
    name: private
    remote: https://connect.example.com/_litegate/connect/v1
    token_file: /etc/litegate/secrets/private-connect.token
    publish_sites: true
    publish_streams: false
    sessions: 2
    max_connections: 4096
    registration_debounce: 500ms
    exclude_domains: [connect.example.com]
```

Cloud 与 Private 通常分别使用各自配置，只启用对应一侧。完整的字段、安全边界、mTLS、多 Cloud、
Token 轮换和上线步骤见 `docs/zh-cn/user/09-advanced/connect.md`。

只开启健康检查不会发布任何数据；必须显式开启某个注册开关。`dns_registration` 会按“域名 + Cloud
节点”写入带 TTL 的 LiteDNS KV，`service_registration` 只提供给仍使用 LiteMesh 服务发现 SDK 的调用方。
两个开关彼此独立，默认均为 `false`。

### 19.1 Forward 直连（P2P）

Forward 客户端访问 Connect Stream（SSH、数据库、SOCKS5 等）时，会先走 Cloud 中继，同时在后台尝试与 Private 节点建立直连 QUIC 通道；打通后新连接改走直连，打不通则一直使用中继，业务无感知。**P2P 默认开启**，Cloud、Peer、Forward 站点、Private 和 Forward 客户端任一侧关闭即只走中继：

```yaml
connect:
  server:
    p2p:
      enabled: true                    # 默认 true；false 关闭整个 Cloud 的 P2P 协调
      reflector_address: ""            # 默认复用 websecure 的 UDP 端口（HTTP/3）；可改为独立端口，如 ":3478"
      public_reflector_address: ""     # 客户端与 Private 实际可达的反射地址，见下文
      grant_ttl: 5m                    # 直连授权有效期，范围 2m–30m，客户端会提前续期
    peers:
      private:
        allow_p2p: true                # 默认 true；false 禁止该 Peer 下所有直连
  client:
    p2p:
      enabled: true                    # 默认 true；Private 侧在收到第一个直连邀请时才绑定 UDP 端口
      listen_udp: ""                   # 默认随机端口；指定后启动时绑定，失败即报错
      advertise_lan: true              # 是否向对端通告局域网地址
      advertise_ipv6: true             # 是否通告公网 IPv6
      reflector_address: ""            # 可选：覆盖 Cloud 下发的反射地址
```

Forward 站点用 `forward.p2p.enabled: false` 关闭；Forward 客户端用 `p2p.enabled: false`、`p2p.mode: relay_only` 或命令行 `--p2p=false` 关闭。

**反射地址**：双方需要通过 Cloud 的 UDP 反射器得知自己的公网映射地址，才能跨 NAT 打洞。未配置 `public_reflector_address` 时，Cloud 按 `reflector_address`（若为 `:3478` 这类通配地址则配合 `connect.server.hostname`），否则按 `connect.server.hostname` + websecure 端口推导，并在 Forward 握手响应头 `X-Litegate-P2P-Reflector` 中告知客户端。以下情况推导出的地址不可达，需要显式设置 `public_reflector_address`：

- `connect.server.hostname` 解析到 CDN 或只转发 TCP 的负载均衡；
- Cloud 运行在容器中，对外映射的 UDP 端口与容器内端口不同；
- 反射器监听在内网地址，公网通过 NAT 访问。

反射地址不可达时不会影响可用性：直连只剩局域网和 IPv6 路径，其余情况回退中继。

**注意事项**：

- 开启后，持有 Forward Token 的客户端会获知 Private 节点的局域网与公网地址，Private 节点也会获知客户端地址。多租户共用 Cloud 时，请为不互信的 Peer 或站点设置 `allow_p2p: false` 或 `forward.p2p.enabled: false`。
- 只有目标为 Connect Stream 时才会协商直连；目标不支持、或任一侧关闭 P2P 时，Cloud 会让客户端 10 分钟后再试，不会频繁探测。
- 桌面系统上，Forward 客户端第一次尝试直连时会监听 UDP 端口，Windows / macOS 可能弹出防火墙提示；拒绝后仍可通过中继正常使用。


## 自定义访问日志模板

```yaml
log:
  format: json
  access_log:
    enabled: true
    stdout: true
    file_enabled: true
    file: ./logs/access.log
    template: '{client_ip} - [{timestamp}] "{method} {uri}" {status} {size_bytes} "{referer}" "{user_agent}" {cost_ms}'
```

`template` 统一控制访问日志的终端、文件和 Webhook 输出；留空沿用现有格式。运行日志继续由 `log.format` 控制，看板保留结构化数据。文件轮转、异步写入和日志级别过滤照常生效。

Webhook 未配置模板时发送内置 JSON 对象数组，`Content-Type: application/json`。JSON 对象模板同样发送 JSON 对象数组，但每条记录使用自定义字段；文本模板发送逐行文本，`Content-Type: text/plain; charset=utf-8`。`batch_size` 和 `interval` 对三种模式均生效。已有文本模板接收端若依赖原有固定 JSON Webhook，升级时请改用 JSON 模板或清空模板。

### 自定义 JSON 对象与批量投递

将 `template` 写为 JSON 对象模板，会在启动时编译 JSON 结构。每条记录只生成配置的字段，程序负责 JSON 转义；Webhook 始终把记录组成标准 JSON 数组（即使只有一条），第三方解析一次 JSON 后遍历即可。

```yaml
log:
  access_log:
    enabled: true
    stdout: false
    file_enabled: false
    template: '{"timestamp":"{timestamp}","client_ip":"{client_ip}","method":"{method}","path":"{path}","status":{status},"size_bytes":{size_bytes},"cost_ms":{cost_ms},"trace_id":"{trace_id}","user_agent":"{user_agent}"}'
    webhook:
      enabled: true
      url: http://log-service/access-log
      batch_size: 100
      interval: 1s
```

`status`、`size_bytes`、`cost_ms` 和 `geo_asn` 作为完整占位值时输出数字（占位符加引号也保留数字类型）；嵌入较长字符串时仍为字符串。其他字段输出字符串，缺失字符串为空，JSON 时间戳使用 RFC3339Nano。支持嵌套对象、数组和常量；字段名必须固定。终端和文件每行输出一个 JSON 对象。文本模板行为保持不变。

例如，一批 100 条访问日志对应一次 POST 和一个包含 100 个对象的数组，不会变成 100 次 POST，也不会将每条 JSON 编码成字符串。低流量时 `interval` 会发送不足 100 条的批次。单个后台发送任务串行投递，有界队列满时丢弃，不会无限增加发送并发。

支持字段：`timestamp`、`client_ip`、`method`、`path`、`uri`（含查询参数）、`host`、`status`、`size_bytes`、`cost_ms`、`upstream`、`route`、`site`、`trace_id`、`referer`、`user_agent`。时间为现有结构化日志时间戳，耗时单位为毫秒，保留小数精度；空的 Referer 和 User-Agent 输出 `-`。缺失字段输出 `-`。字段值中的换行、控制字符、引号和反斜杠会转义，防止请求伪造额外日志行。模板必须为单行，未知字段或不完整占位符会在配置验证时报告错误。这是 LiteGate 的 `{字段}` 模板，不直接解析 Nginx `$变量` 格式。

日志级别、访问日志模板和输出目标在配置成功重载后生效。站点和路由均匹配时写入指定文件，其他路由使用匹配站点的文件，其余请求使用默认输出。

```yaml
log:
  access_log:
    enabled: true
    files:
      - site: example.com
        route: checkout
        file: ./logs/checkout.log
    client_ip: ip_mask
    request_headers: {X-Request-ID: keep}
    response_headers: {ETag: keep}
    cookies: {session: redact}
```

结构化日志可按名称选取请求头、响应头和 Cookie，分别设置 keep、redact 或 hash（SHA-256）。client_ip 还支持 ip_mask，保留 IPv4 /24 或 IPv6 /48 前缀。

### 跨站点共享的匹配条件和配置片段

`matchers` 和 `snippets` 不属于主配置。跨站点共享的定义放在 `sites/_shared.yaml`（KV 模式为站点前缀下的 `_shared.yaml` 键），详见站点配置参考中的“跨站点共享的匹配条件和配置片段”。在 `config.yaml` 顶层写这两项会在加载时报错。

## 上游 DNS 解析器

Consul/LiteMesh `config_watch` 模式下修改 `resolvers` 需要重启；文件模式会重新验证站点并拒绝删除仍被引用的解析器。ECH 发布成功后每 30 分钟全面检查 DNS，失败每分钟重试。关闭前可停止实例并执行 `litegate ech withdraw -config config.yaml` 撤回本实例管理的 HTTPS 记录，等待缓存过期后停用。ECH 公共名称的证书域名仅在运行时派生，不写回 DNS 提供商配置。

```yaml
resolvers:
  corp:
    servers: [192.168.1.53:53, 192.168.1.54:53]
    timeout: 2s
```

站点代理或命名 Service 使用 `resolver: corp` 引用。服务器必须是 IP:port，IPv6 使用 `[地址]:53`；每个服务器查询默认超时 2 秒。UDP 响应截断时使用 TCP；查询失败可尝试同视图备用服务器，NXDOMAIN / NODATA 不切换。不回退系统 DNS / hosts；选定解析器的上游不使用环境 HTTP 代理。未配置时维持原有行为。新连接重新解析，长连接可继续复用。详细配置见 [上游自定义 DNS](upstream-dns.md)。

站点在 `site:` 同级设置 `ech: ech.example.com` 或 `ech: ech.example.net`，分别选择公共域名绑定的 DNS 提供商，无需 `domains`。只有一个组时可使用 `ech: true`，多个组时必须指定公共域名；`ech: false` 关闭。每组密钥、轮换、DNS 发布和 KV 租约独立，默认 KV 前缀为 `litegate/ech/<public_name>/`。根级 key_prefix 是组前缀的父目录，组级 key_prefix 是精确前缀，不能重复。旧单组配置仍兼容，使用原路径与 `litegate/ech/default/` 前缀。站点选组可热加载；主配置的组列表修改需要重启。

第三方 ECH DNS 插件实现 `plugin.HTTPSDNSProvider` 并注册 `https_records` 能力。密钥、轮换、KV 同步、租约及重试由 LiteGate 内部管理；插件仅提交和撤回公开 HTTPS 记录。仅支持 HTTPS 的插件需要另行安排证书覆盖，其域名选择器在运行时不会参与证书 DNS-01 路由。
# Docker SSH 与发现约束

自动检测需显式设置 `swarm_auto_detect: true` 或 `LITEGATE_SWARM_AUTO_DETECT=true`；仅将 `swarm_mode` 设置为 false 不会自动检测。`swarm_mode: true` 直接启用 Swarm。检测失败会拒绝启动，不会静默切换到普通容器发现。

Docker catalog 的 `constraints` 使用严格表达式：`Label("key", "value")`、`LabelRegex("key", "regex")`、`!`、`&&`、`||` 和括号。例如 `constraints: 'Label("team", "payments") && !LabelRegex("environment", "^test$")'`。约束读取原始容器或 Service 标签，覆盖完整快照、事件刷新和零 Task 声明。表达式无效会拒绝启动。

Docker catalog 设置 `traefik_labels: true` 后，网关同时读取容器和 Swarm Service 上的 `traefik.*` 标签，翻译成等价的 `litegate.*` 标签后按原规则校验。已有 `litegate.*` 标签的工作负载保持原样，忽略其 `traefik.*` 标签。LiteGate 无法等价实现的标签（例如 digestAuth 中间件、ipStrategy、TCP TLS 终止）会拒绝整个工作负载，诊断里写明原标签键，不写标签值。默认关闭：与 Traefik 并行迁移时，只在需要接管的 catalog 上打开。逐项对照见《从 Traefik 迁移》。

SSH 地址示例：`socket_path: "ssh://root@192.168.50.44:22"`。catalog 内设置 `ssh: {password_env: LITEGATE_DOCKER_SSH_PASSWORD, known_hosts_file: /etc/litegate/known_hosts, connect_timeout: 10s}`。密码只从指定环境变量读取，禁止 URL 密码。可选 `private_key_file` 或 `agent_socket` 使用密钥或 SSH agent；没有显式认证配置时读取 `SSH_AUTH_SOCK`。

连接使用纯 Go SSH，远端固定执行 `docker system dial-stdio`，因此远端用户必须有 Docker CLI 和访问权限。主机身份使用指定 known_hosts 文件验证，默认 `~/.ssh/known_hosts`，根据已固定的主机密钥协商算法；未知或变更密钥均拒绝。连接、认证和远程执行共享有界的 `connect_timeout`；已建立 HTTP 连接不受初次 DialContext 结束影响，客户端停止或流截止时间到达时关闭。自动检测和后续发现调用共享同一个客户端。
# SSH 主机证书

Docker SSH 支持 known_hosts 中匹配的 `@cert-authority` 条目。主机证书严格验证 CA、主机身份和吊销规则；不可信证书不能绕过固定主机密钥验证。


## GeoIP（本地 MMDB 地域访问控制）

GeoIP 为 HTTP 请求提供国家、省州和 ASN 查询与访问控制。仅使用本地 MMDB，不调用外部服务。支持 GeoIP2/GeoLite2 Country、City 和 ASN，不支持旧 DAT 或自定义 MMDB schema。省州规则要求 City 库。

```yaml
geoip:
  enabled: true
  database: /var/lib/litegate/geoip/GeoLite2-City.mmdb
  asn_database: /var/lib/litegate/geoip/GeoLite2-ASN.mmdb
  reload_interval: 5m
log:
  access_log:
    enabled: true
    geoip: true
```

`database` 与 `asn_database` 至少配置一项。国家规则要求地理库，省州规则要求 City 库，ASN 规则要求 ASN 库。`reload_interval` 默认 `5m`，`0s` 关闭自动检查。地理库与 ASN 库独立更新：失败的数据源保留旧版本，不阻塞另一库；被拒降级的错误会持续显示在状态中，Country 可热升级为 City，City 降级为 Country 需要重启。状态见 `/status/json` 的 `geoip`，指标见 `litegate_geoip_*`。

在 YAML 站点中声明并引用命名中间件：

```yaml
site: admin.example.com
middlewares:
  regional-access:
    type: geo_access
    config:
      allow_countries: CN
      deny_asns: '64500' # 替换成实际需要拒绝的 ASN
      on_unknown: deny
routes:
  - match: {path_prefix: /}
    use: [regional-access]
    action: {type: respond, body: ok}
```

支持 `allow_countries` / `deny_countries`、`allow_subdivisions` / `deny_subdivisions`（如 `CN-BJ`，要求 City 库）、`allow_asns` / `deny_asns`。值使用逗号分隔的标量。同组不同字段为 AND，同字段多值为 OR。deny 优先于 allow；未配置 allow 时，明确不命中 deny 的请求允许通过。ASN 使用非零 uint32 十进制数字。

`on_unknown` 必须显式指定 `allow` 或 `deny`，用于缺失记录或字段、非公网或特殊地址、无效 IP 和查询错误。同一 AND 组内已知 false 优先于未知。deny 未知时继续检查 allow；allow 明确不命中时拒绝，其余仍未知的结果才执行 `on_unknown`。缺少全局服务或必要数据源是配置错误，不能通过 `on_unknown` 绕过。

客户端 IP 复用入口的 Ingress/`real_ip.trusted_proxies` 解析结果，不直接信任任意 XFF。Country/City 与 ASN 独立查询，国家已知不代表 ASN 也已知。

JSON/console 访问日志设置 `log.access_log.geoip: true` 后，在 `request` 内加入 `geo_country`、`geo_subdivision`、`geo_asn` 和 `geo_status`。文本模板支持同名占位符，如 `{geo_country}`；模板使用 GeoIP 字段时触发懒查询，不要求额外设置日志的 `geoip: true`，但需要启用全局 GeoIP。

数据库在启动或更新时读取并校验，每个文件最多 512 MiB。使用不可变内存快照，支持 Windows 文件替换；更新期间需要同时容纳新旧数据库。禁用自动检查不会卸载已加载数据。

GeoIP 描述 IP 出口归属，VPN 和代理会影响结果，不能替代认证。当前支持 HTTP 策略和日志，支持 L7 国家和 ASN 路由 matcher；Stream 与扫描防护配置见下文。

## 9. L4 Stream 与扫描防护

Stream 可直接内联相同的策略字段，复用全局 GeoIP 数据源：

```yaml
name: regional-tcp
protocol: tcp
port: 15432
enabled: true
upstream: 127.0.0.1:5432
geo_access:
  allow_countries: CN
  deny_asns: '64500'
  on_unknown: deny
```

TCP 和 SOCKS5 在 IP ACL 之后、握手或连接后端之前判断一次；UDP 在创建 session 时判断，已有 session 不按包重查。拒绝的 UDP 源 IP 缓存 30 秒，每个监听器最多 4096 项，数据库 Generation 更新会使缓存失效。UDP 插件没有代理 session，按源 IP 缓存准入结果 30 秒，最多 4096 项。策略变更通过原有 Stream 重载生效，不追溯终止已有 TCP/SOCKS5 连接。Stream 当前使用内联策略，不引用 HTTP 命名中间件。

扫描防护可以为指定 ASN 增加少量风险分：

```yaml
scan_protection:
  enabled: true
  geo_asn_scores:
    64500: 5
```

请替换示例 ASN。需要启用全局 GeoIP 并配置 ASN 库；ASN 必须非零，每项分数为 1–10。仅在记录已有可疑行为时查询和加分，每个 IP 在观察窗口内最多加分一次；GeoIP 不设置 StrongSignal，单凭 ASN 不会触发封禁。普通入口检查先查已有 IP 状态，不逐请求查库。记录的探测事件包含可用的 `country` 与 `asn` 字段。

Service 由 app 统一管理，HTTP 策略、日志、scan 与 L4 共用已验证的数据库快照。无消费方的 HTTP 请求不挂载 GeoIP 查询状态；非可信直连连接复用按 Generation 失效的懒查询结果，可信代理按请求解析并缓存。启动完整校验一次，`-t` 使用独立的只读校验快照，普通配置热重载不整读或 Verify 数据库。

数据库热更新不会重新判定已建立的 TCP/SOCKS5 连接或 UDP 会话。SNI 直连保留对端地址；Forward/Connect 分发的 Stream 使用传入连接的 `RemoteAddr`，与 IP ACL 一致。该地址可能是协议层根据已验证的来源元数据构造的逻辑客户端地址；GeoIP 不另行解析隧道 HTTP 转发头。部署前请确认它代表真实客户端；若实际得到私网、回环或未知隧道出口地址，`on_unknown: deny` 会拒绝访问。

## 10. L7 按国家或 ASN 选择上游

在路由的 `match.rule` 中使用 `GeoCountry("CN")` 或 `GeoASN("13335")`。支持多个字符串参数，例如 `GeoCountry("CN", "HK")`；同一函数内多个值为 OR。国家代码不区分大小写，ASN 必须为非零 uint32 十进制字符串，不加 `AS` 前缀。规则可与路径、方法、`ClientIP()` 等条件组合，沿用现有路由优先级。

```yaml
site: regional.example.com
routes:
  - name: mainland
    priority: 200
    match:
      rule: 'GeoCountry("CN")'
    proxy: http://127.0.0.1:9001
  - name: selected-asn
    priority: 100
    match:
      rule: 'GeoASN("13335")'
    proxy: http://127.0.0.1:9002
/:
  proxy: http://127.0.0.1:9003
```

将示例后端替换为实际服务。CN 优先走 9001；其余已知 ASN 为 13335 的请求走 9002；其他及未知请求走 9003。需要全局启用 GeoIP，国家规则要求 `geoip.database`，ASN 规则要求 `geoip.asn_database`；缺失数据源会在配置校验阶段报错。数据库文件仍由启动或 `-t` 完整校验。

路由匹配不拒绝请求，没有 `on_unknown` 设置。私网、无效 IP、缺失记录或字段、查询不可用都属于未知，单独的地域条件不匹配；`!GeoCountry("CN")` 对未知结果仍不匹配，不能把未知当作已知国外。AND 中已知 false 优先于未知，OR 中已知 true 优先于未知。例如 `Path("/health") || GeoCountry("CN")` 可以通过独立的路径条件命中。请配置显式兜底路由，不要用取反表达式代替兜底。

国家与 ASN 条件、不同候选路由复用同次路由判断的首个懒查询结果；热更新不会在一次路由选择中混用不同代际。将便宜条件写在前面（如 `PathPrefix("/api") && GeoCountry("CN")`），短路时无需查库。未使用地域规则、日志或访问策略的请求不会因此挂载 GeoIP lookup。

`ClientIP()` 现在优先使用入口解析的真实客户端 IP，和 GeoIP 保持一致；没有入口元数据时回退到连接地址，不自行信任 XFF。位于 CDN/LB 后应正确配置 `real_ip.trusted_proxies`。Dashboard 路由解释中的 `client_ip` 也可以用于预演地域规则。

`geo_access` 仍是独立的访问控制：拒绝后不会尝试下一路由。如果需要“国内走 A，海外走 B”，不要继续在站点顶层挂载仅允许 CN 的 `geo_access`，否则海外请求仍会被拒绝。此分流能力仅用于 L7；L4 当前仍使用连接准入策略。

同一 URL 按地域返回不同内容时，请关闭该路径的 CDN 缓存，或由后端设置 `Cache-Control: private`。LiteGate 不会自动添加地域相关的 `Vary` 头，共享缓存可能把一个地域的响应返回给另一个地域。MCP `lookup_route` 可传入 `client_ip` 模拟地域路由；未传时，工具会提示结果依赖 GeoIP。


## Remote certificate service

独立 certificate_service 支持单域名 CSR、长轮询和自动续期，无需站点或 auto_cert.domains。管理 TLS 文件自动重载，支持带 If-Match 的 DELETE、域名查询恢复、失败状态通知和默认 720h 的 inactive_ttl。精确授权及主备、换钥、CT 边界见 [远程 DNS 证书服务](../06-certificates/remote-dns.md)。

API: `GET /v1/certificates` lists authorized resources; `POST /v1/certificates` accepts a single-domain CSR. Devices retain private keys and need no public inbound 80/443 ports. DNS-01 requires publicly verifiable DNS records under a controlled domain. Clients must install certificates and enable TLS for each service. See `examples/certificate-service.yaml` and `docs/zh-cn/user/06-certificates/certificate-service-api.md`. Configuration and authorization changes require restart.

Certificate service requires DNS-01 ACME and rejects `auto_cert.issuer` plugins. Startup validates each client domain scope against actual DNS provider routing (wildcard scopes use a representative hostname). Private ACME CAs must support DNS-01 and be trusted by clients. Failed issuance starts with a 5-minute exponential backoff and respects later CA Retry-After deadlines.


## 全局错误页（error_pages）

顶层 `error_pages` 可拦截并替换全网关范围的 4xx/5xx 错误响应，覆盖路由器入口拒绝（`403` / `421` / `429` 等）、未命中站点（`404`）以及站点或路由未单独处理的错误响应。站点配置 `error_pages` 时优先于全局规则；路由显式声明 `error_pages` 时整表替换继承规则（`[]` 可关闭拦截）。

每条规则配置 `status`（`400`–`599`）、可选 `match`（DSL 规则表达式；启用全局 `geoip` 时支持 `GeoCountry` / `GeoASN` 等地域条件）、以及 `template` 或 `body` 二选一，并可指定 `content_type`。注意内部路由分发（`route: '@...'`）仅可用于站点与路由，全局 `config.yaml` 中声明 `route:` 会在加载校验时被拒绝。

配置加载时即读取并预编译 `template`（默认按 HTML 使用 `html/template`，`application/json` 或 `+json` 使用 `text/template` 并在渲染后校验合法 JSON；提供 `json` 编码函数及 `.Status`、`.StatusText`、`.Path`、`.Host`、`.Time`、`.RequestID`、`.TraceID`、`.Route`、`.Error` 字段）。修改模板文件后需重新加载配置生效；未通过加载校验时保留旧配置。

```yaml
# config.yaml：仅用于全局入口拒绝与未处理错误兜底，不支持 route 字段
error_pages:
  - status: [403, 421, 429]
    match: 'GeoCountry("CN")'
    content_type: application/json
    template: ./templates/errors/blocked.json
  - status: [404, 502, 503]
    template: ./templates/errors/site-error.html
```

## 集群 TLS 与加密存储

自定义 TLS HTTP 入口可设置 `http3: true`，并开放与 TCP 同端口的 UDP。该功能需要支持 QUIC 的构建，以及直接监听 IP 的入口。该入口需关闭入站 PROXY 协议并移除 TCP 分流规则。

启用自动证书、各节点共用 Consul 或 LiteMesh 证书存储和 storage_secret 时，可设置 `tls.shared_session_tickets: true` 并重启。密钥每日轮换，会话恢复按入口、SNI 和叶证书隔离，启用客户端身份验证时会重新握手。

节点可读取两种加密格式，默认写入 LG_ENC_001。确认所有读取节点均支持 v2 后，设置进程环境变量 `LITEGATE_STORAGE_WRITE_VERSION=2` 可写入 LG_ENC_002。切回 v1 仅影响后续写入。

HTTP 上游客户端、缓冲区大小、连接池分片数和响应头超时支持热重载，新请求使用新配置。自动证书的 renew_days、check_interval 和静态 domains 列表也可热重载。若使用依赖该列表生成挑战路由的旧式单 DNS Provider，修改列表仍需重启。更换签发方、账户或证书存储也需要重启。

GeoIP 支持在线启用、更换已校验的数据库文件和调整轮询周期。校验失败时继续使用原数据库。移除正在使用的地理位置或 ASN 数据源，以及从 City 降级为 Country，需要重启。

使用 Consul 或 LiteMesh 证书存储时，各节点可共享已签名的 OCSP 响应。节点先验证签发者和叶证书，再复用响应，并在有效期过半后安排刷新。如果响应确认吊销，且存储中的叶证书仍匹配，网关会为已配置的托管证书组请求替换证书。

ECH 发布器在重载后的下一轮同步中应用域名列表变更。更换公开名称、DNS Provider 或密钥存储需要重启。
