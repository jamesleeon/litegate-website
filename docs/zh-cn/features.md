# LiteGate 能做什么：场景与功能清单

LiteGate 是把网站、API 和内网服务接到用户面前的应用网关。一个 Go 二进制可以承担网站托管、HTTP/TCP/UDP 代理、自动 HTTPS、服务发现和访问治理；需要时再接入业务身份插件、内网隧道和事件服务。

本文整理当前仓库已实现的功能，核对日期：2026-10-30。先按场景找用途，再查下面的完整功能表。具体字段与限制以专题文档为准；下载版本和自定义构建的模块可能不同。

相关入口：[关键字索引](keywords.md) · [文档中心](README.md) · [用户手册](user/README.md)。

## 先看你要做什么

| 我想做的事 | LiteGate 可以怎样解决 | 使用条件与入口 |
| --- | --- | --- |
| 上线官网、前端或文档站 | 托管静态文件、SPA、Markdown；同站点把 `/api` 转给应用 | 内置托管与代理；[第一个站点](user/01-getting-started/first-site.md)、[网站托管](user/04-actions/serve.md) |
| 给现有应用加统一入口 | 按域名、路径、方法和 Header 路由，代理 WebSocket、SSE、gRPC | 配置上游和对应协议；[反向代理](user/04-actions/proxy.md) |
| 给多个后端做流量治理 | 负载均衡、健康检查、会话保持、重试、熔断、限流和流量镜像 | 按路由或 Service 配置；[治理指南](user/05-middleware/traffic-and-upstream.md) |
| 自动管理 HTTPS 和泛域名证书 | 自动申请、续期证书；支持 HTTP-01、TLS-ALPN-01、DNS-01 | DNS-01 需 DNS API 权限；[证书申请](user/06-certificates/certificate-application-guide.md) |
| 接入 SaaS 客户的自定义域名 | 对获准域名按需签发证书，减少逐个配置证书的工作 | 需域名准入策略；[On-Demand TLS](on_demand_tls.md) |
| 服务或容器上线后自动发布路由 | 从 Docker/Swarm、Kubernetes、Consul、Litemesh 获取实例，通过标签或平台资源生成路由 | 需对应平台、权限与 Provider；[服务发现](user/07-discovery/overview.md) |
| 为内部应用增加登录或访问限制 | Basic、API Key、JWT、OIDC，或把认证委托给现有身份服务 | OIDC/外部认证需身份服务；[认证总览](user/05-middleware/authentication.md) |
| 让不同租户进入不同集群 | IDS 根据可信业务身份限制候选实例、选择版本偏好并设置主体限额 | 需编写/编入业务 Provider 和租户映射；[IDS 概览](ids-overview.md) |
| 弄清插件为什么放行、请求去了哪里 | 按 Trace ID 展开路由、IDS 原因、筛选、回退、限流、上游尝试和最终响应 | 使用真实请求和 Dashboard Logs；[IDS 决策链路](ids-observability.md) |
| 把办公室、家庭或隔离网络中的服务发布到公网 | Connect 节点主动连接公网网关，可保留内网 TLS 私钥 | 需公网网关和内网 Connect 节点；[Connect](user/09-advanced/connect.md) |
| 从本机连接远程私有数据库、Redis 或 SSH | Forward 把获准的远程 TCP 服务映射为本机端口 | 本机运行客户端，服务端配置目标和 Token；[数据库访问](database-proxy-solution.md) |
| 给指定的用户或租户发通知 | 一条 HTTP POST；在线实时推送（SSE），离线补收，应用确认与重投 | 需编入 NATS 插件及外部 NATS Server；[NATS 能力表](nats_capability_matrix.md) |

## 从熟悉的产品场景理解 LiteGate

从 NGINX、Caddy、Traefik 的常见使用场景出发，可以把 LiteGate 的基础用途分成以下三类。这是场景对应，不代表指令、插件或运行行为兼容。

| 你熟悉的场景 | LiteGate 对应能力 | 选型时要核对 |
| --- | --- | --- |
| NGINX 常见的网站与应用入口 | 静态文件、反向代理、FastCGI、TCP/UDP、缓存与流量控制 | 现有复杂 rewrite、缓存策略、专用协议模块不能直接照搬 |
| Caddy 常见的简洁配置与自动 HTTPS | `site:` 简写、自动证书、按需 TLS、本地 CA、网站和模板托管 | 证书准入、DNS Provider、存储和自定义模块需要重新配置 |
| Traefik 常见的动态服务入口 | Provider、标签 DSL、Router/Service/Middleware、容器与 Kubernetes 接入 | Provider 范围、资源字段及注解语义需要逐项核对 |

在这些基础用途上，LiteGate 还把 **IDS 业务身份选路及诊断、Connect/Forward、前端包发布、NATS 业务联动、Dashboard 与 MCP** 放在同一项目中。它们的价值是减少组合与接入工作，不意味着其他网关无法通过扩展实现类似效果。

## 功能的使用方式

| 标记口径 | 意味着什么 | 例子 |
| --- | --- | --- |
| 内置 / 按配置启用 | 项目已有实现，配置后使用；不表示默认开启 | 静态站、反向代理、ACME、JWT、限流、Dashboard |
| 需要外部服务 | 网关提供接入能力，相关服务需要另行部署或授权 | OIDC 身份服务、Redis 共享缓存、服务注册中心、NATS |
| 插件 / 定制 | 需要确认已编入模块，或为自己的业务实现 Provider | 额外 DNS 服务商、Nomad、自定义 IDS、存储或导出器 |

可用 `litegate plugins list` 和 `litegate plugins doctor` 检查当前二进制的模块。插件已存在不等于路由已绑定，也不等于外部服务已配置完成。

## 多租户 SaaS：IDS 到底做什么

例如所有客户都访问 `api.example.com/orders`。业务 Provider 验证身份并查询租户映射后，返回“仅允许 cluster=a、优先 v2、20 QPS”。网关在已选 Service 的健康实例中执行这些条件，并记录真实选路过程。

- **硬边界**：找不到 cluster=a 的合格实例就失败，不自动跨到 cluster=b。
- **软偏好**：v2 未命中时回到 cluster=a 的完整合格池，可能包含其他版本；必须隔离的版本应放入硬条件。
- **主体限流**：插件返回业务主体和 QPS；这不是月度计费或扣费系统。
- **业务上下文**：按 Header 投影规则传递租户/数据库引用；数据库连接、行级权限和用户登录逻辑仍由应用负责。
- **可解释执行**：Logs 展示插件原因、实际合并条件、候选数量、回退、每次上游尝试及最终响应。

IDS 不能替换 Router 已选中的 Service，也不能返回任意目标 URL。Go Provider 是可信并发插件；可选响应回调可用于登录/刷新/退出联动，但业务会话和存储由插件管理。参考 SaaS 示例 (`examples/ids-saas-session/README.md`)。

## 选择前需要知道的边界

- 当前为 pre-1.0 项目；功能存在不等于已经完成所有规模、协议兼容或生产场景的验收。
- Kubernetes Gateway API 按资源与字段实现，不宣称完整标准认证，也不兼容全部 ingress-nginx 注解。
- 内置 WAF 为轻量规则，当前不检查请求体；IDS 也不是通用网络入侵检测系统。
- 多副本不会自动共享全部状态；Redis 缓存、分布式限流、会话、证书需要分别配置，熔断和部分封禁状态仍独立。
- 共享 443 的 SNI 分流适合直接以 TLS 握手开头的服务；MySQL/PostgreSQL 的先明文握手协议和 SSH 应按 Forward 等方案接入。

下面是完整功能索引，包含配置入口和各项适用条件。

## 1. 网关入口与协议

| 功能 | 支持内容 | 参考 |
| --- | --- | --- |
| HTTP 网关 | HTTP/1.1、HTTP/2、HTTP/3 客户端入口，HTTPS 站点，多个域名与通配域名 | [入口配置](user/03-configuration/entrypoints.md) |
| 长连接与实时协议 | WebSocket、SSE、gRPC 代理；具体上游协议需按传输配置选择 | [反向代理](user/04-actions/proxy.md)、[WebSocket](user/09-advanced/websocket.md) |
| 四层转发 | TCP、UDP Stream，独立监听端口，TLS SNI 分流 | [L4 指南](user/03-configuration/l4-guide.md)、[Stream](user/03-configuration/stream-config.md) |
| L4 / L7 共用 443 | 按 ClientHello 中的 SNI 分流 HTTPS 与直接使用 TLS 的 TCP 服务，支持 TLS 透传 | [共享 443](user/09-advanced/shared-443-l4-stream.md) |

边界：MySQL、PostgreSQL 等先明文握手再升级 TLS 的协议，以及 SSH，不能直接依靠 TLS SNI 共用 443；访问这些资产可使用 Forward 隧道。

## 2. 站点、路由与配置

| 功能 | 支持内容 | 参考 |
| --- | --- | --- |
| 统一站点 YAML | `site:` 简写、显式 routes/action、多文档配置；兼容旧 `domain:` 与 `.lite.yaml` | [站点配置](user/03-configuration/site-config.md) |
| 路由匹配 | 域名、路径、路径前缀、方法、请求头等条件及优先级规则 | [路由优先级](user/02-concepts/routing-priority.md)、[匹配案例](user/cookbook/06-matchers.md) |
| 路径与响应处理 | Rewrite、剥离路径前缀、重定向、请求/响应头处理、自定义响应 | [Rewrite](user/03-configuration/rewrite.md)、[Respond](user/04-actions/respond.md) |
| 可复用服务与两层路由 | 命名 Service、服务发现实例选择、服务侧策略与网关路由组合 | [Services](user/03-configuration/services.md)、[两层路由](user/09-advanced/two-layer-routing.md) |
| 配置运维 | 文件热加载、配置校验、控制 API、配置发布控制面 | [CLI](user/01-getting-started/cli-reference.md)、[控制 API](user/03-configuration/api.md)、[发布控制](release_control_guide.md) |
| 服务标签 DSL | 快捷标签、命名 Router / Service / Middleware / Transport / EntryPoint，标签预览与诊断 | [标签 DSL](user/03-configuration/tag-dsl.md)、[全部标签](user/03-configuration/tag-reference.md) |

## 3. 反向代理与流量治理

| 功能 | 支持内容 | 参考 |
| --- | --- | --- |
| 多种上游 | 静态地址、动态发现、HTTP Unix socket；Unix socket 支持受约束的 `{host}` 文件名模板 | [Proxy](user/04-actions/proxy.md) |
| 负载均衡 | `round_robin`、`ip_hash`、`weighted`、`weighted_round_robin`、`p2c`、`least_conn`、`cookie` | [Proxy](user/04-actions/proxy.md) |
| 会话保持与组合服务 | Cookie/Header 会话保持、命名服务加权组合与故障切换；来源与协议有约束 | [流量治理](user/05-middleware/traffic-and-upstream.md)、[Docker/Swarm 能力](docker_swarm_capability_matrix.md) |
| 上游可靠性 | 主动健康检查、超时、受条件约束的重试与退避、并发限制、熔断 | [流量治理](user/05-middleware/traffic-and-upstream.md)、[熔断](user/09-advanced/circuit-breaker.md) |
| 缓存与传输优化 | 代理缓存、缓存再验证、压缩、带宽限制 | [代理缓存](user/05-middleware/proxy-cache.md)、[压缩](user/05-middleware/compression.md)、[带宽](user/05-middleware/bandwidth.md) |
| 上游解析与安全 | 上游 DNS 配置、TLS 校验、SNI、mTLS | [上游 DNS](user/03-configuration/upstream-dns.md)、[Litemesh mTLS](user/07-discovery/litemesh-mtls.md) |

边界：Unix socket HTTP 上游目前不支持上游 TLS、HTTP/2 或主动健康检查。重试取决于方法、错误、状态码及请求体可重放条件，不能理解为任意请求都会自动重试。

## 4. 网站、文件与应用托管

| 功能 | 支持内容 | 参考 |
| --- | --- | --- |
| 静态文件与 SPA | 静态站点、SPA 路由回退、文件缓存与预压缩文件 | [Serve](user/04-actions/serve.md) |
| Markdown 文档站 | Markdown 渲染与文档浏览 | [Markdown](user/04-actions/markdown.md) |
| 文件访问 | 目录浏览、WebDAV | [List](user/04-actions/list.md)、[WebDAV](user/04-actions/webdav.md) |
| 服务端页面 | 服务端模板、模板函数扩展 | [Template](user/04-actions/template.md) |
| PHP 应用 | FastCGI / PHP-FPM | [PHP / FastCGI](fastcgi_config.md) |
| 前端包发布 | 前端包 KV 托管模式与版本发布 | [KV 发布](serve_kv_mode.md) |
| 文件存储后端 | 可扩展 File Storage，MinIO 多实例、独立 bucket / prefix / 凭据 | [文件存储](file-storage.md) |
| 状态页面 | 内置 Status 看板、自定义响应与跳转 | [Status](user/04-actions/status.md)、[Redirect](user/04-actions/redirect.md) |

## 5. HTTPS、证书与 DNS

| 功能 | 支持内容 | 参考 |
| --- | --- | --- |
| 自动 HTTPS | 原生 ACME 引擎、自动申请与续期、HTTP-01 / TLS-ALPN-01 / DNS-01、通配符证书 | [自动证书](user/06-certificates/auto-cert.md)、[申请指南](user/06-certificates/certificate-application-guide.md) |
| 按需签发 | On-Demand TLS，适用于经授权接入的自定义域名 | [按需证书](user/06-certificates/on-demand-cert.md)、[SaaS TLS](on_demand_tls.md) |
| 私有证书体系 | 本地 CA、局域网 CA、mTLS、Connect CSR 委托 | [本地 CA](user/06-certificates/local-ca.md)、[局域网 CA / mTLS](user/06-certificates/lan-ca-and-mtls.md)、[CSR 委托](user/06-certificates/connect-csr-delegation.md) |
| DNS 服务商 | 默认阿里云、腾讯云、Cloudflare；可通过 libdns 或 DNS Provider 插件扩展 | [DNS 服务商](user/06-certificates/dns-providers.md) |
| 动态 DNS | A / AAAA 同步、多节点地址发布 | [DDNS](user/06-certificates/ddns.md)、[多节点 DNS](dynamic-dns-multi-node.md) |
| TLS 1.3 ECH | Encrypted ClientHello、相关 DNS HTTPS 记录发布与密钥管理 | [ECH](user/06-certificates/ech.md) |
| 凭据与密文配置 | CredKeeper、Sealed Secrets、凭据引用 | [CredKeeper](user/06-certificates/credkeeper.md)、[Sealed Secrets](user/06-certificates/sealed-secrets.md) |

边界：DNS-01、DDNS、ECH 对服务商接口和记录类型的要求不同；可写 TXT 不代表可管理 A/AAAA 或 HTTPS 记录。ECH 还取决于客户端及 DNS 解析链路。

## 6. 认证、安全与多租户

| 功能 | 支持内容 | 参考 |
| --- | --- | --- |
| 接入认证 | Basic Auth、API Key、JWT、OIDC / OAuth2 | [认证总览](user/05-middleware/authentication.md)、[OIDC](user/05-middleware/oidc.md) |
| 外部认证 | Forward Auth、Remote Auth，Authelia / Authentik 对接，OAuth 单回调入口 | [Forward Auth](user/05-middleware/forward-auth.md)、[Remote Auth](user/05-middleware/remote-auth.md)、[OAuth 单回调](user/09-advanced/oauth-single-callback.md) |
| 访问限制 | IP 限制、GeoIP 相关路由/访问控制、限流、请求体与并发等资源限制 | [IP 限制](user/05-middleware/ip-restriction.md)、[限流](user/05-middleware/rate-limit.md)、[流量治理](user/05-middleware/traffic-and-upstream.md) |
| HTTP 防护 | WAF、扫描防护、CSRF、CORS | [WAF](user/05-middleware/waf.md)、[扫描防护](user/05-middleware/scan-protection.md)、[CSRF](user/05-middleware/csrf.md)、[CORS](user/05-middleware/cors.md) |
| IDS 业务决策 | 通过 Provider 识别租户、决定放行/拒绝、筛选上游实例、按租户治理 | [IDS 概览](ids-overview.md)、[IDS 治理](user/05-middleware/ids-governance.md) |
| IDS 决策链路 | 按 Trace ID 查看路由、插件原因、实例筛选、软偏好回退、动态限流、上游重试和最终响应 | [IDS 决策链路](ids-observability.md) |
| IDS 扩展 | Go Provider、OpenAPI MD5 兼容 Provider | [Provider 开发](ids-provider-plugin-guide.md)、[OpenAPI MD5](openapi-md5-ids-plugin.md) |

这里的 IDS 指项目的业务身份与决策扩展能力，不能直接等同于通用网络入侵检测系统。

## 7. 服务发现与容器平台

| 功能 | 支持内容 | 参考 |
| --- | --- | --- |
| 动态服务发现 | Consul、Litemesh、Docker、Kubernetes，以及可扩展 Discovery Provider | [发现概览](user/07-discovery/overview.md)、[Provider 开发](discovery-provider-plugin-guide.md) |
| 自动挂载路由 | 服务标签生成路由、Magic Ingress、服务注册与目录更新 | [服务注册](service_registration_guide.md)、[Magic Ingress](user/09-advanced/magic-ingress.md) |
| Docker / Swarm | 容器与服务目录、标签资源、网络与端口选择、命名 HTTP / TCP / UDP 资源 | [Docker 部署](litegate_docker_provider_deployment_guide.md)、[Swarm 能力边界](docker_swarm_capability_matrix.md) |
| Kubernetes Ingress | Service / EndpointSlice、Ingress / IngressClass、Secret 与状态回写 | [Kubernetes 能力](litegate_kubernetes_capabilities.md) |
| Kubernetes Gateway API | GatewayClass / Gateway、HTTPRoute / GRPCRoute / TLSRoute / TCPRoute / UDPRoute、ReferenceGrant、BackendTLSPolicy | [Kubernetes 能力](litegate_kubernetes_capabilities.md) |
| Kubernetes 治理与部署 | LiteGateTrafficPolicy、认证资源、Helm、RBAC、Lease 选主、就绪检查 | [Kubernetes 使用](litegate_k8s_usage_guide.md)、[部署](user/10-deployment/kubernetes.md) |
| Nomad | 通过 Discovery 插件接入 | [Nomad](user/07-discovery/nomad.md) |

边界：Gateway API 实现按资源与字段限定范围，不代表完整标准认证；不支持全部 ingress-nginx 注解。多副本内存限流/熔断计数不会因 Lease 选主自动同步。Nomad 等外部插件需确认已编入。

## 8. 内网发布与远程资产访问

| 功能 | 支持内容 | 参考 |
| --- | --- | --- |
| Connect 内网发布 | 内网节点主动连接公网网关，发布内网服务；TLS 私钥可留在内网 | [Connect](user/09-advanced/connect.md)、[典型场景](user/09-advanced/connect-scenarios.md) |
| Forward 隧道 | Token 鉴权、远程 TCP 资产映射、本地多映射与连接恢复相关能力 | [Forward / Connect](user/09-advanced/forward-and-connect.md)、[数据库访问](database-proxy-solution.md) |
| HTTP 正向代理 | HTTP CONNECT、目标 ACL，通过 Forward Proxy 入口插件提供 | [Forward 与正向代理](forward-vs-forward-proxy.md)、[Ingress 插件](ingress-plugin-guide.md) |
| 命令与 API 管理 | Connect CLI 与 HTTP 接口、资产接入流程 | [Connect CLI / HTTP](user/09-advanced/connect-cli-http.md) |

## 9. 企业通知与 NATS

业务系统发一条 HTTP POST，在线用户实时收到，离线用户上线后补收，收件范围由已验证的租户和用户身份决定。入口见[事件通知指南](user/09-advanced/event-notification.md)。

| 功能 | 支持内容 | 参考 |
| --- | --- | --- |
| HTTP → NATS | Request-Reply、Core Publish、JetStream Publish | [NATS 能力矩阵](nats_capability_matrix.md) |
| 浏览器实时推送 | Core NATS SSE 订阅、JWT 认证、按受约束的 subject 模板分发 | [NATS SSE](user/04-actions/nats-sse.md)、[JWT 接入](user/09-advanced/notify-jwt-integration.md) |
| 可靠事件 | JetStream durable consumer、离线投递、显式 ACK、重投、发布幂等键、定时投递与取消 | [可靠通知](user/04-actions/nats-events.md)、[能力矩阵](nats_capability_matrix.md) |
| 插件事件通知 | 插件订阅声明的 subject、缓存更新与 Resync 联动 | [事件通知](user/09-advanced/event-notification.md) |

边界：需要外部 NATS Server 及编入 NATS 插件。默认 Make 构建包含 NATS，可用 `NATS=0` 排除。不提供通用 NATS Account 管理、KV/Object Store、死信队列或通用 Consumer 管理。Core 发布成功不代表持久化；可靠通知消费者仍需处理重复投递。

## 10. 可观测性、管理与部署

| 功能 | 支持内容 | 参考 |
| --- | --- | --- |
| Dashboard | 站点、路由、上游健康、证书、请求与诊断展示，以及 Dashboard API | [Dashboard](user/08-observability/dashboard.md)、[API](user/08-observability/dashboard-api.md) |
| 指标与日志 | Prometheus 指标、Grafana 面板、访问日志、Trace ID、调试与错误查询 | [指标](user/08-observability/metrics.md)、[访问日志](user/08-observability/access-log.md)、[Trace ID](user/08-observability/trace-id.md) |
| MCP | SSE 接入，站点与配置管理、标签预览、校验、热重载、诊断 | [MCP 能力表](litegate_mcp_capability_matrix.md) |
| 部署方式 | 单二进制、Docker、systemd、Kubernetes / Helm；Windows、Linux、macOS 构建 | [生产部署](user/10-deployment/production.md)、[构建](user/01-getting-started/build.md) |
| 高可用与运维 | 状态共享方案、健康检查、压测与故障排查 | [HA / 状态](user/10-deployment/ha-state.md)、[压测](user/10-deployment/benchmarking.md) |

## 11. 插件扩展

通过 `litegate build --with ...` 编入第三方模块，`litegate build --dns ...` 接入其他 DNS 服务商；通过 `plugins list`、`plugins doctor` 检查实际构建。

扩展点包括 Action、Middleware、Load Balancer、Discovery、DNS、IDS、Ingress、Stream、Response Filter、Upstream Transport、KV、Config Source、File Storage、Cert Issuer、Access Log / Trace / Metrics Exporter、Template Function。接口存在不代表默认二进制内置了每种第三方实现。

参考：[插件总览](user/12-plugins/README.md)、[开发指南](user/12-plugins/authoring-guide.md)、[构建与 CLI](user/12-plugins/build-and-cli.md)、[扩展接口源码](../../pkg/plugin/extensions.go)。

## 维护口径

本清单描述已实现功能，不将 ROADMAP、历史设计稿或演示方案作为已支持的依据。主要核对位置：`internal/action`、`internal/middleware`、`internal/config`、`internal/loader`、`internal/provider`、`internal/connect`、`internal/forward`、`internal/plugins/nats`、`pkg/plugin`、`pkg/litegate`，以及各功能专题中的能力边界。

查找具体配置名称、标签、CLI 和 MCP 工具，请继续查看[关键字索引](keywords.md)。
