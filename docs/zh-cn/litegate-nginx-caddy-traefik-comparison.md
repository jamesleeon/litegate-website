# LiteGate 与 Nginx Caddy Traefik 源码能力比较

LiteGate 当前更适合定位为**集成网站托管、服务发现、身份决策和运维控制面的 Go 网关**。它已经实现了许多通常需要组合多个组件才能获得的能力；选择它的主要理由是这些能力的整合，以及与 LiteMesh、LiteDeploy、NATS 的连接方式。对于传统网站和缓存代理，Nginx 仍是重要参照；对于低配置成本的 HTTPS 网站，Caddy 是重要参照；对于以容器和 Kubernetes 为中心的入口，Traefik 是重要参照。

功能数量不能说明性能、协议正确性或生产稳定性。首次审阅确认了四类可复现问题，随后已按请求修复并加入回归测试，详见配套的 [源码问题、复现与修复记录](litegate-comparison-bug-review.md)。下文已同步这些修复带来的行为变化。

## 比较基线与阅读范围

| 项目 | 本次基线 |
| --- | --- |
| 审阅日期 | 2026-10-25 |
| LiteGate | 当前工作区，HEAD 为 `38e2ce5a8b7a536180489bd7d6880417238f4e31`；**包含原有未提交修改和未跟踪源码**，不能视为该提交或某个已发布版本的能力清单 |
| 构建环境 | `go1.27.3 windows/amd64`，与当前 `go.mod` 一致 |
| Nginx | 官方开源主线文档；涉及新增功能时注明版本门槛，Plus 和独立模块另行说明 |
| Caddy | Caddy 2 官方文档；标准发行版与非标准模块分开比较 |
| Traefik | Traefik Proxy 3 官方文档；Hub 商业能力不计入 Proxy 开源内置能力 |
| 证据方式 | LiteGate 以实现、调用链和测试为依据；三个外部产品以当日检索的官方资料为依据，未对它们的完整源码进行审计 |
| 验证范围 | 初次审阅的 13 个核心包测试通过；修复后 action/middleware/router/loader 的完整 race 测试及原始五个 overlay 用例通过；未执行四产品同机压测、完整 Kubernetes conformance 或生产多节点验收 |

旧文档不作为 LiteGate 功能已实现的依据。下文的“内置”表示当前实现或标准命令构建包含该能力，仍可能需要启用配置、外部存储或特定构建标签；“扩展”表示必须增加模块、插件或配套服务。“未见内置实现”只限定本次检查的代码路径，不表示技术上无法实现。

官方文档是滚动更新页面。部署时还需核对实际二进制版本和编译模块，不能把表中较新主线能力直接套用到旧发行包。

## 架构与请求执行

LiteGate 的主要入口是 [`cmd/litegate/main.go`](../../cmd/litegate/main.go)、[`pkg/litegate/run.go`](../../pkg/litegate/run.go) 和 [`internal/app/app.go`](../../internal/app/app.go)。应用层组装配置加载、发现、证书、路由、代理池、Stream、Connect、Dashboard、MCP 和后台任务。

```mermaid
flowchart TD
    C[文件 KV Catalog 插件配置源] --> L[Loader 校验与编译]
    L --> R[站点 路由 服务图 中间件计划]
    E[HTTP HTTPS HTTP3 入口] --> I[入口限制与可信身份处理]
    I --> M[站点选择与规则匹配]
    R --> M
    M --> P[分阶段中间件]
    P --> A[Action]
    A --> S[文件 模板 WebDAV PHP 通知等]
    A --> D[发现 选择器 灰度 服务组合]
    D --> B[负载均衡 重试 熔断 Transport]
    B --> U[上游]
    T[TCP UDP SNI 入口] --> ST[Stream 或 Connect 转发]
    ST --> U
```

这是概念流程。HTTP/3、Stream 和 HTTP 入口有各自的生命周期与策略，不能认为一条 HTTP 中间件会自动作用于全部协议。

| 维度 | LiteGate | Nginx | Caddy | Traefik Proxy |
| --- | --- | --- | --- | --- |
| 运行模型 | Go 单进程，HTTP handler、goroutine、共享管理器 | C，master/worker 与事件循环 | Go 单进程、模块化应用 | Go 单进程、Provider 驱动 |
| 核心抽象 | Site、Route、Action、Middleware、Service、Stream | server、location、upstream、模块阶段 | App、Module、Route、Handler | EntryPoint、Router、Middleware、Service、Provider |
| 配置变更 | 候选配置校验后发布；部分全局项要求重启 | reload 更换 worker，旧 worker 排空 | Admin API 加载配置 | Provider 更新动态配置 |
| 扩展故障边界 | 原生 Go 插件与网关共享进程；有多处 panic 保护 | 模块在 worker 内运行 | 原生模块共享进程 | 插件运行方式由插件机制决定 |
| 集成范围 | 数据面之外还包含发布、诊断、消息和隧道能力 | Web/代理核心及模块生态 | 通用模块服务器，以 HTTPS 网站为中心 | 服务发现和应用流量入口 |

外部架构参照：[Nginx 控制与 reload](https://nginx.org/en/docs/control.html)、[Caddy 架构](https://caddyserver.com/docs/architecture)、[Traefik 核心概念](https://doc.traefik.io/traefik/)。这些运行模型不构成吞吐或延迟排名。

## 协议与网络入口

| 能力 | LiteGate 当前代码 | Nginx | Caddy | Traefik Proxy |
| --- | --- | --- | --- | --- |
| HTTP/1.1、入口 HTTP/2 | 内置，包含明文 HTTP/2 配置 | 支持 | 支持 | 支持 |
| 入口 HTTP/3 | `quic-go/http3`，独立 UDP listener 与排空逻辑 | `http_v3` 模块；官方仍标实验性，需构建支持 | 支持 | 支持 |
| 上游 HTTP/2、h2c | `http.Transport` 与专用 `http2.Transport` | 普通代理 HTTP/2 从 1.29.4 起可配置；另有 gRPC 模块 | 支持 | 支持 |
| 上游 HTTP/3 | 本次检查的内置代理池未见 H3 transport | 本表不据入口 H3 推断上游 H3 | reverse_proxy 有实验性 H3 transport | 本表不据入口 H3 推断上游 H3 |
| WebSocket、SSE | 专门的 Upgrade/tunnel 与流式响应路径 | 支持，需正确配置 Upgrade、缓冲和超时 | 支持 | 支持 |
| gRPC、gRPC-Web | gRPC 转发、deadline、trailers；内置 gRPC-Web binary/text 转换 | gRPC 模块；gRPC-Web 通常需配套转换 | gRPC/h2c；gRPC-Web 转换需另核对扩展 | gRPC 与 GrpcWeb 中间件 |
| FastCGI | 独立 FastCGI transport | 内置模块 | FastCGI transport / php_fastcgi | 不属于标准网站执行能力 |
| TCP、UDP | Stream 服务器 | stream 模块 | 标准 HTTP 应用之外需 Layer 4 扩展 | TCP/UDP Router 与 Service |
| SNI、ALPN 分流 | TLS 终止前检查，可分发到命名 Stream，与 HTTPS 共享 TCP 入口 | stream ssl_preread 等模块组合 | Layer 4 扩展 | TCP TLS 路由，具体规则受版本约束 |
| PROXY protocol | 入口可信来源配置；SNI 转发可生成 v1/v2 | 对应 HTTP/stream 模块 | 依赖所用 listener/L4 模块 | EntryPoint、TCP 转发配置 |
| 正向代理与隧道 | 捆绑 forwardproxy 插件；另有自有 Forward、Connect 和 SOCKS5 相关实现 | 1.31.0 起官方 tunnel 模块处理 HTTP/1.1 CONNECT | 非标准模块 | 不是通用正向代理产品 |

LiteGate 证据：[`server.go`](../../internal/app/server.go)、[`h3_server.go`](../../internal/app/h3_server.go)、[`sni_mux.go`](../../internal/app/sni_mux.go)、[`stream_server.go`](../../internal/app/stream_server.go)、[`pool.go`](../../internal/proxy/pool.go)、[`proxy.go`](../../internal/action/proxy.go)、[`fastcgi.go`](../../internal/proxy/fastcgi.go)、[`forwardproxy`](../../pkg/plugins/forwardproxy/proxy.go)。

外部边界依据：[Nginx HTTP/3](https://nginx.org/en/docs/http/ngx_http_v3_module.html)、[Nginx proxy_http_version](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_http_version)、[Nginx stream](https://nginx.org/en/docs/stream/ngx_stream_core_module.html)、[Nginx CONNECT tunnel](https://nginx.org/en/docs/http/ngx_http_tunnel_module.html)、[Caddy reverse_proxy transports](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#transports)、[Caddy Layer 4 模块](https://caddyserver.com/docs/modules/layer4)、[Traefik 产品功能矩阵](https://doc.traefik.io/traefik/features/)。

需要保留三个区别：HTTP/3 入口不等于 H3 上游；L4 数据库连接转发不等于 SQL 协议解析、审计或读写分离；LiteGate 的 Connect 功能也不等同于标准 HTTP CONNECT 方法。

## 配置与路由语义

| 能力 | LiteGate | Nginx | Caddy | Traefik Proxy |
| --- | --- | --- | --- | --- |
| 配置表达 | 全局配置、站点 YAML v2、共享定义、标签资源 | 指令式配置与 include | Caddyfile、JSON、适配器 | 文件、CLI/环境配置，Provider 标签及资源 |
| 条件匹配 | 结构化字段和 Rule DSL；路径、方法、头、Query、ClientIP、扩展名、GeoIP 等 | location、变量、map、正则等 | 请求 matcher 与表达式 | Router Rule 与优先级 |
| 可复用资源 | 命名中间件、Service、Transport、共享定义及 snippet | include、变量和配置块 | snippet、import、命名 matcher | Middleware/Service 引用与 Provider 命名空间 |
| 执行顺序 | 编译为分阶段 pipeline，并可输出运行计划 | 模块阶段和指令语义决定 | 指令排序；route 可控制 handler 顺序 | Router 引用的 middleware 链 |
| 热加载 | 文件/KV/Catalog 及配置源；存在明确 restart-only 边界 | reload | Admin API；单次请求有事务保证 | 动态配置热更新；安装配置另有边界 |
| 配置诊断 | YAML 行列定位、未知字段检查、资源与图校验、路由检查 | 配置检查 | adapt/validate/API 错误 | Provider/路由错误与 Dashboard |

LiteGate 的 [`site_v2.go`](../../internal/loader/site_v2.go) 保留 YAML 源位置，拒绝重复键、未知字段以及当前不支持的 alias/merge。[`site_v2_paths.go`](../../internal/loader/site_v2_paths.go)、[`matcher.go`](../../internal/router/matcher.go) 和 [`rule`](../../internal/router/rule/rule.go) 实现路径简写、结构化匹配与 DSL。它们共同说明：**语法相似不代表可以直接加载 Nginx、Caddy 或 Traefik 配置**。

[`route_pipeline.go`](../../internal/router/route_pipeline.go) 将命名中间件和 action 内联字段编译为同一执行计划。主要阶段是 preflight、request_transform、security、traffic_control、authentication、post_auth、response、upstream。部分重试、熔断和 WebDAV 认证实际在 Action 内执行，计划会标明它们，不应按 YAML 书写顺序推断执行顺序。

一个具体迁移差异是结构化 `path_prefix: /api`：[`matcher.go`](../../internal/router/matcher.go#L126) 检查路径段边界，不会直接把 `/apix` 当作 `/api` 的子路径。Nginx location、Caddy matcher 和 Traefik Rule 的对应配置必须按目标语义重新选择；正则也要关注 Go regexp 与 Nginx 正则引擎的差异。

热更新方面，[`PrepareConfigReload`](../../internal/loader/config_reload.go) 会准备候选站点、Stream、中央资源和主机 TLS 策略，并在校验后 Commit。它不构成“所有全局配置都可热改”的承诺。当前 [`restartRequiredChange`](../../internal/app/app.go#L2874) 明确限制 `auto_cert`、`ech`、`service_discovery`、`dashboard`、`metrics`、`runtime`、部分 Connect 设置、sticky key 和部分传输参数等。

外部参照：[Caddy 配置 API](https://caddyserver.com/docs/api)、[Caddy 请求匹配器](https://caddyserver.com/docs/caddyfile/matchers)、[Traefik 规则与优先级](https://doc.traefik.io/traefik/reference/routing-configuration/http/routing/rules-and-priority/)、[Nginx location](https://nginx.org/en/docs/http/ngx_http_core_module.html#location)。

## 上游发现与流量治理

| 能力 | LiteGate | Nginx OSS | Caddy 标准版 | Traefik Proxy |
| --- | --- | --- | --- | --- |
| 基础负载均衡 | RR、平滑加权、IP hash、least_conn、P2C、插件 | RR、加权、hash、least_conn、random 等 | 多种选择策略 | 当前文档列出 WRR、P2C、HRW、leasttime |
| 会话保持 | 加密 sticky cookie；另有带作用域和期限的 session persistence | sticky 自 1.29.6 起不再整体限于 Plus，部分参数仍有商业边界 | cookie 等策略 | sticky cookie，支持多层服务 |
| 主动健康检查 | HTTP、TCP、gRPC；阈值、初始 ready、状态和 body 断言 | 官方主动健康检查模块为 Plus | 静态上游支持；dynamic upstream 不执行主动检查 | Service health check |
| 被动健康 | 端点失败记录与驱逐；与熔断分开 | max_fails/fail_timeout | 支持 | 当前文档包含 passiveHealthCheck |
| 重试 | 方法/状态码条件、请求体可重放判断、退避、路由预算 | next_upstream 系列 | retry matcher、次数/时间预算 | Retry 中间件；不能假定与 LiteGate 状态码重试同义 |
| 熔断 | 实例相关 breaker、半开、窗口/失败率/慢请求策略 | 失败摘除不等于同样的 breaker 状态机；复杂策略需扩展 | 健康/重试不等于同样的 breaker | CircuitBreaker 中间件 |
| 服务组合 | weighted/failover 图、组合层 sticky、命名镜像服务 | 通过 upstream、backup、split_clients、mirror 等组合 | 通过路由/代理配置或扩展组合 | weighted、mirroring、failover 服务 |
| 实例级策略 | 发现源身份、选择器、标签/metadata、灰度、IDS 决策 | 通常借助变量、模块或控制器生成配置 | matcher、动态上游或插件 | Router/Service/Provider 模型及扩展 |
| 连接池策略 | 独立 Transport、分片、超时、TLS/SNI/CA；存在协议组合限制 | upstream keepalive 及代理参数 | transport 参数 | ServersTransport |

LiteGate 证据：[`loadbalancer.go`](../../internal/discovery/loadbalancer.go)、[`types.go`](../../internal/discovery/types.go)、[`health/manager.go`](../../internal/health/manager.go)、[`proxy.go`](../../internal/action/proxy.go)、[`breaker.go`](../../internal/action/breaker.go)、[`service_graph.go`](../../internal/action/service_graph.go)、[`session_persistence.go`](../../internal/action/session_persistence.go)。外部参照：[Nginx upstream](https://nginx.org/en/docs/http/ngx_http_upstream_module.html)、[Nginx 主动检查商业边界](https://nginx.org/en/docs/http/ngx_http_upstream_hc_module.html)、[Caddy 上游与健康检查](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy)、[Traefik Service](https://doc.traefik.io/traefik/reference/routing-configuration/http/load-balancing/service/)、[Traefik Retry](https://doc.traefik.io/traefik/reference/routing-configuration/http/middlewares/retry/)。

### LiteGate 需要单独理解的治理行为

- **组权重与端点权重不同。** 服务图按可用子服务权重进行随机选择；端点 `weighted` 使用平滑加权轮询。不能把组权重解释为每一小段请求都严格按比例分配。
- **服务图有主动约束。** 编译器检查循环、深度和展开节点数；请求级 timeout/retry 属于图根；组合支持的协议及 sticky 放置位置有限制。参见 [`loader/service_graph.go`](../../internal/loader/service_graph.go)，不能将 Traefik Service 树无条件照搬。
- **健康失败不是统一的一种行为。** 普通负载均衡器有全不健康时继续选择的兜底，单端点也有直接返回路径；服务图则会过滤不可用叶子并在无可用服务时失败。该策略差异需要结合主动检查、发现源与熔断实际配置验收，不能统一声称“全部 unhealthy 一定返回 503”。
- **灰度是偏好，未必是隔离。** [`filterGrayInstances`](../../internal/action/proxy.go) 在目标灰度/稳定池不存在时会回退原始实例集。租户隔离或版本硬约束应使用经过验证的硬选择器，不应只依赖灰度权重。
- **连接限制不能跨协议照搬。** [`validateTransportCombination`](../../internal/loader/transport_policy.go) 当前拒绝部分 h2c/gRPC 与显式 per-host pool limit 的组合。
- **gRPC 业务状态不能代替幂等保证。** 通常会检查幂等性、请求体、取消和预算；审阅发现的 `grpc-status: 14` 自动重试例外已删除，当前会保留该上游响应。确定未发送的拨号失败仍可重试；未新增 RPC 级业务重试策略，见 B01 修复记录。

## 服务发现与 Kubernetes

| 能力 | LiteGate | Nginx | Caddy | Traefik Proxy |
| --- | --- | --- | --- | --- |
| 静态地址、DNS | 静态上游及命名 resolver | 支持；动态 resolve/SRV 的 OSS 边界已有变化 | 静态、A/AAAA、SRV dynamic upstream | 静态服务及各 Provider |
| Docker / Swarm | 内置 Provider，事件与周期校准、Task/VIP、网络/端口模式、多源身份 | 核心通常配外部配置生成/控制器 | 通常通过扩展或外部生成配置 | 官方 Provider |
| Consul | KV 配置、Catalog/实例发现 | 配套控制器/生成器，或 DNS | 扩展/外部集成 | Consul、Consul Catalog Provider |
| Kubernetes | EndpointSlice、Ingress、Gateway API 和策略处理 | 需区分 Nginx 核心、Ingress Controller、Gateway Fabric 等独立项目 | 扩展或独立控制器 | 官方 Ingress、CRD、Gateway API Provider |
| 其他发现源 | LiteMesh、LiteDeploy、HTTP/外部发现、插件；标准命令还注册 Nomad 插件 | 依集成方案 | 依模块 | Nomad、ECS、KV、HTTP 等官方 Provider |
| 来源冲突处理 | provider/namespace/instance/service 身份，歧义检查、端口与 endpoint mode 校验 | 取决于生成器 | 取决于模块 | Provider 命名空间与资源引用 |

证据：[`discovery/client.go`](../../internal/discovery/client.go)、[`source_lookup.go`](../../internal/discovery/source_lookup.go)、[`docker/provider.go`](../../internal/provider/docker/provider.go)、[`docker/multi.go`](../../internal/provider/docker/multi.go)、[`k8s/provider.go`](../../internal/provider/k8s/provider.go)、[`gateway_translator.go`](../../internal/loader/gateway_translator.go)、[`cmd/litegate/plugins.go`](../../cmd/litegate/plugins.go)。外部参照：[Traefik Providers](https://doc.traefik.io/traefik/reference/install-configuration/providers/overview/)、[Nginx upstream DNS](https://nginx.org/en/docs/http/ngx_http_upstream_module.html#resolve)。

LiteGate 的 Kubernetes 实现明显超出“读取 Service 地址”：代码有 list/watch 恢复、初始同步、Leader 相关处理、引用检查、listener/route/policy 状态回写、后端 TLS 与认证策略。但实现能力、声明能力、官方一致性报告是三个不同层面。

[`supported_features.go`](../../internal/provider/k8s/supported_features.go) 按 Gateway API v1.4.1 特性名声明 Gateway、HTTPRoute、GRPCRoute、TLSRoute、ReferenceGrant 及部分 HTTP 扩展，并明确把官方逐用例报告作为另一类证据。不能仅凭这些声明标注“完整 Gateway API 一致性认证”。Traefik 官方 Gateway 页面提供支持范围和 conformance 报告入口，比较时应核对同一 API 版本、同一 profile 和同一资源类型。[Traefik Gateway API](https://doc.traefik.io/traefik/reference/install-configuration/providers/kubernetes/kubernetes-gateway/)

对 Kubernetes 为主的项目，应优先比较控制器升级、RBAC、状态条件、跨命名空间引用、EndpointSlice 变更、证书轮换和故障收敛；不能仅比较路由 YAML 是否能被解析。

## TLS 与证书生命周期

| 能力 | LiteGate | Nginx | Caddy | Traefik Proxy |
| --- | --- | --- | --- | --- |
| 自动 ACME | 默认配置启用，实际签发受域名、入口、联系信息等条件约束 | 官方 ACME 独立模块可安装；不是所有包默认包含 | 自动 HTTPS 是默认工作方式 | 通过 certificate resolver 启用 |
| Challenge | HTTP-01、TLS-ALPN-01、DNS-01 相关实现 | 当前官方模块列 HTTP-01、TLS-ALPN-01 | HTTP/TLS-ALPN；DNS 依 provider 模块 | HTTP/TLS/DNS challenge |
| 按需签发 | On-demand 与授权询问、任务/失败管理 | 不按 Caddy 式默认体验评价 | On-demand 权限检查机制 | resolver 驱动，按其域名配置模型管理 |
| 多节点证书 | Storage、Consul/LiteMesh 集成、锁及 fencing 接口 | 需组合证书分发/管理 | 共享合适存储可协调管理 | 不将 OSS ACME 文件视为分布式签发协调方案 |
| 双向 TLS | 入口及后端 TLS 策略；LiteMesh/SPIFFE 身份路径 | SSL/stream 配置 | 支持 | TLS/ServersTransport 配置 |
| ECH 与 DNS | ECH 分组、配置发布、DDNS 相关实现 | 依实际版本/构建另核验 | 官方已有 ECH 支持，需 DNS 发布能力 | 本表不主张标准配置已覆盖相同工作流 |
| 本地证书体验 | 存在证书生成/兜底路径；不等同于完整本地 CA 产品 | 通常自行配证书 | 内部 CA 与本地 HTTPS | 通常配证书或外部管理器 |

LiteGate 证据：[`NewDefaultConfig`](../../internal/config/config.go#L34)、[`certmanager.go`](../../internal/certmanager/certmanager.go)、[`certificate_jobs.go`](../../internal/certmanager/certificate_jobs.go)、[`storage.go`](../../internal/certmanager/storage.go)、[`ech/groups.go`](../../internal/ech/groups.go)、[`dns_update.go`](../../internal/certmanager/dns_update.go)。外部参照：[Nginx ACME](https://nginx.org/en/docs/http/ngx_http_acme_module.html)、[Caddy 自动 HTTPS](https://caddyserver.com/docs/automatic-https)、[Traefik ACME](https://doc.traefik.io/traefik/reference/install-configuration/tls/certificate-resolvers/acme/)、[Traefik 分布式能力边界](https://doc.traefik.io/traefik/features/)。

LiteGate 的价值在于证书、DNS、发现和 Connect 可以协同；相应地，生产检查也必须包括这些依赖。`FencedStorage` 只是合同，具体后端必须原子地拒绝旧 fencing token，不能仅凭接口存在推断所有存储具有相同一致性。

## 文件服务与 HTTP 缓存

| 能力 | LiteGate | Nginx | Caddy | Traefik Proxy |
| --- | --- | --- | --- | --- |
| 本地静态文件 | serve、目录浏览、索引/fallback、隐藏路径防护 | 核心用途之一 | file_server | 通常交给上游文件服务器 |
| 条件与 Range | 本地及 storage 路径有实现 | 支持 | 支持 | 作为代理传递；不等同于本地文件服务器 |
| 预压缩/动态压缩 | gzip、Brotli、zstd 等路径与协商代码 | gzip 原生；其他编码核对模块 | 标准 encode 为 gzip/zstd；预压缩另有配置 | Compress 中间件 |
| 对象存储 | FileStorage 接口，标准命令默认捆绑 MinIO/S3 | 通常代理对象服务或扩展 | filesystem 模块扩展 | 通常代理对象服务 |
| 模板与 Markdown | 内置 action | SSI/njs/扩展或上游 | templates，含相应模板函数 | 通常交给上游 |
| WebDAV | 独立实现，文件操作、浏览及认证分支 | DAV 模块覆盖范围不同，不能等同完整 WebDAV | 需非标准模块 | 通常交给上游 |
| PHP | FastCGI / PHP-FPM | FastCGI | php_fastcgi；FrankenPHP 属于另一发行/集成方式 | 通常交给上游 |
| 代理响应缓存 | 内存/磁盘与 Redis 后端、填充合并、变体、后台再验证 | 原生 proxy_cache，参数丰富 | 标准 reverse_proxy 不自带通用响应缓存，需扩展 | OSS 不内置 Hub 的 HTTP caching |

LiteGate 证据：[`serve.go`](../../internal/action/serve.go)、[`serve_storage.go`](../../internal/action/serve_storage.go)、[`webdav_fs.go`](../../internal/action/webdav_fs.go)、[`compression.go`](../../internal/middleware/compression.go)、[`proxy_cache.go`](../../internal/middleware/proxy_cache.go)、[`proxy_cache_backend.go`](../../internal/middleware/proxy_cache_backend.go)、[`php.go`](../../internal/action/php.go)。外部参照：[Nginx proxy cache](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_cache)、[Nginx DAV](https://nginx.org/en/docs/http/ngx_http_dav_module.html)、[Caddy file_server](https://caddyserver.com/docs/caddyfile/directives/file_server)、[Caddy encode](https://caddyserver.com/docs/caddyfile/directives/encode)、[Traefik HTTP caching 边界](https://doc.traefik.io/traefik/features/)。

### LiteGate 缓存的实际边界

[`ProxyCacheHandler`](../../internal/middleware/proxy_cache.go#L410) 只缓存 GET/HEAD 的适用响应，HEAD miss 不填充空对象；Upgrade、gRPC、SSE 等路径会旁路。认证或凭据请求需要可信身份维度，不能仅凭自定义 key 就认为用户数据已隔离。

响应策略会检查 no-store/private/no-cache、Set-Cookie、Date/Age、Content-Length 完整性等。当前 `Vary` 白名单主要是 `Accept-Encoding`、`Origin`，其他变体会安全地放弃缓存；并非任意 Vary 都已实现。后台再验证、并发填充、磁盘/内存预算和 Redis lease 都有专门代码，复杂度明显高于一个简单 map 缓存。

审阅发现的 B03 已修复：`must-revalidate`、`proxy-revalidate` 和适用的 `s-maxage` 会禁止 STALE 复用，过期后同步回源。读取旧缓存条目时也执行这一限制，新鲜响应仍可命中缓存。这项修复不代表全部 HTTP 缓存语义已完成一致性验证。

## 认证与安全策略

| 能力 | LiteGate | Nginx OSS | Caddy 标准版 | Traefik Proxy |
| --- | --- | --- | --- | --- |
| Basic / 外部认证 | 内置 Basic、remote auth、ForwardAuth 相关实现 | Basic、auth_request | basic_auth、forward_auth | BasicAuth、ForwardAuth |
| JWT / OIDC | 内置 JWT/JWKS、OIDC、身份投影及共享状态路径 | 官方 auth_jwt/oidc 属商业模块；OSS 可外部认证或扩展 | 通常扩展或外部认证 | 原生高级 JWT/OIDC 属 Hub；OSS 可插件或外部认证 |
| API Key 与配额 | 内置，支持多种提取方式、单 key 配额 | 可变量/map 或外部服务组合，非同一管理模型 | 扩展或外部认证 | 原生 APIKey 属 Hub |
| 限速/并发/带宽 | 多种限速算法、自适应、Redis、limit_conn、bandwidth | limit_req、limit_conn、速率相关指令 | 通用限流通常需模块 | RateLimit、InFlightReq 等；分布式版本区别处理 |
| CORS / CSRF / 头策略 | 内置，有阶段顺序和头清理策略 | 指令组合或应用处理 | header/matcher/应用或模块 | Headers 等中间件；CSRF 按具体方案 |
| IP / GeoIP | 可信代理、ClientIP、IP/CIDR、GeoIP 策略 | realip/access/geo 等模块 | matcher、可信代理、扩展 | IPAllowList、可信代理及扩展 |
| WAF | 内置有限正则规则，可记录或阻断 | 外部/第三方或商业方案 | 外部/非标准模块 | 原生 Coraza WAF 属 Hub；OSS 可扩展 |
| IDS | 自有身份/策略插件合同、请求及受限响应 hook | 无相同内置合同 | 可通过模块实现 | 可通过插件/外部认证实现 |

证据：[`jwt_verify.go`](../../internal/middleware/jwt_verify.go)、[`oidc.go`](../../internal/middleware/oidc.go)、[`api_key.go`](../../internal/middleware/api_key.go)、[`ratelimit.go`](../../internal/middleware/ratelimit.go)、[`window_limiters.go`](../../internal/middleware/window_limiters.go)、[`csrf.go`](../../internal/middleware/csrf.go)、[`waf.go`](../../internal/middleware/waf.go)、[`ids_request.go`](../../internal/middleware/ids_request.go)、[`ids_response.go`](../../internal/middleware/ids_response.go)。外部商业边界：[Nginx JWT](https://nginx.org/en/docs/http/ngx_http_auth_jwt_module.html)、[Nginx OIDC](https://nginx.org/en/docs/http/ngx_http_oidc_module.html)、[Traefik 功能矩阵](https://doc.traefik.io/traefik/features/)。

LiteGate 的 **IDS 是项目自定义决策接口**，不能仅凭缩写推断它具有网络入侵检测产品的完整能力。其优势是可以将身份、租户、注入头、后端筛选和响应决策接入网关执行路径。

内置 WAF 检查 RawQuery、Path、User-Agent、Referer，使用若干 SQLi/XSS/路径穿越/命令注入正则；该路径没有通用请求体解析、CRS 规则集或完整业务语义理解。POST JSON/multipart 等内容不能因开启这个开关就认为已被全面检测。这属于能力边界，不作为此次新增 bug 计数。

Redis 故障时限流存在本地回退；多个网关各自获得本地预算后，不再是严格统一的全局配额。B02 的 API Key 日志泄露与 B04 的 Bearer 大小写问题已修复：相关日志不再输出凭据或 Redis key，认证方案名按大小写无关比较，token 保持原始大小写。

## 插件与集成功能

[`pkg/plugin`](../../pkg/plugin/categories.go) 将扩展划分为 action、middleware、load_balancer、discovery、dns、ids、kv、file_storage、ingress、stream、response_filter、upstream_transport、cert_issuer、config_source、template_func 及日志/指标/追踪 exporter 等。原生插件通过注册和自定义构建链接，具有 Provision/Validate/Cleanup 等生命周期；它们不是可任意替换、完全隔离的运行时 `.so` 插件。

| 扩展维度 | LiteGate | Nginx | Caddy | Traefik Proxy |
| --- | --- | --- | --- | --- |
| 常规扩展方式 | Go 注册、`litegate build --with` | 编译/动态模块、njs 等 | Go 模块、xcaddy | 插件机制及 Provider 扩展 |
| 标准命令捆绑组件 | NATS、MinIO/S3、Nomad、forwardproxy、forwardauth（OpenAPI MD5 IDS 需显式编译启用） | 取决于发行包 | 标准模块集合明确，非标准模块另构建 | 官方组件与插件分开 |
| 应用侧集成 | NATS request/reply、SSE/可靠通知、模板、文件版本、Connect | 通常配应用/外部组件 | 模块可扩展 | 通常配应用/插件 |

构建依据：[`build.go`](../../pkg/litegate/build.go)、[`cmd/litegate/plugins.go`](../../cmd/litegate/plugins.go)、[`plugins_nats.go`](../../cmd/litegate/plugins_nats.go)、[`plugins_minio.go`](../../cmd/litegate/plugins_minio.go)。NATS/MinIO 可用 `nonats`/`nominio` 标签省略。

NATS 通知逻辑包含订阅、SSE 配额/背压、可靠消费和 ACK 相关实现。[`nats/action.go`](../../internal/plugins/nats/action.go) 明确提示多节点应配置共享 ACK 签名秘密，否则跨节点 ACK 可能返回 403。这类集成功能是 LiteGate 的差异化，也会把消息系统状态纳入网关运维范围。

Caddy 的模块生态与 LiteGate 的 Go 构建扩展方式具有可比较性，但模块接口和生命周期并不兼容。[Caddy 扩展说明](https://caddyserver.com/docs/extending-caddy)、[Caddy 非标准模块说明](https://caddyserver.com/docs/modules)

## 可观测性与控制面

| 能力 | LiteGate | Nginx | Caddy | Traefik Proxy |
| --- | --- | --- | --- | --- |
| 访问日志 | 模板、结构化日志、异步 sink、插件 exporter | 原生可配置日志 | 结构化日志及配置 | 普通/访问日志 |
| 指标 | Prometheus；代理、发现、健康、缓存、治理等 | stub_status；更丰富状态依模块/Plus/exporter | Prometheus 指标 | Prometheus 等指标集成 |
| 分布式追踪 | 自实现 OTLP/HTTP JSON exporter 和请求 trace 处理 | 官方 OTel 模块可选 | tracing/OpenTelemetry | OpenTelemetry |
| 状态界面 | Dashboard，路由/服务/证书/缓存/运行时视图 | 需区别 OSS 与 Plus/外部界面 | 标准版 Admin API，无相同内置 Dashboard | API 与 Dashboard |
| 配置发布 | Draft、Validate、Diff、Publish、历史、Rollback | 通常由外部发布系统管理 | API 更新，版本治理通常外置 | Provider/编排系统管理 |
| MCP | 内置工具/资源、路由计划和控制面集成 | 外接集成 | 外接集成/模块 | 不把独立 MCP Gateway 产品计入 OSS Proxy |

证据：[`status/status.go`](../../internal/status/status.go)、[`routing_data.go`](../../internal/status/routing_data.go)、[`otlp_exporter.go`](../../internal/middleware/otlp_exporter.go)、[`release/manager.go`](../../internal/release/manager.go)、[`release/types.go`](../../internal/release/types.go)、[`mcp/server.go`](../../internal/mcp/server.go)、[`mcp/tools.go`](../../internal/mcp/tools.go)。外部参照：[Caddy Metrics](https://caddyserver.com/docs/metrics)、[Caddy Tracing](https://caddyserver.com/docs/caddyfile/directives/tracing)、[Traefik Tracing](https://doc.traefik.io/traefik/reference/install-configuration/observability/tracing/)、[Nginx OTel](https://nginx.org/en/docs/ngx_otel_module.html)。

LiteGate 的 OTLP exporter 没有直接使用完整 OpenTelemetry SDK；它用有界队列批量输出 JSON，并在队列满时丢弃记录以保护请求路径。应按实际输出字段、传播格式、丢弃指标和 collector 兼容性验收，不能假定自动具备 SDK 的全部采样、处理器及 exporter 生态。

发布管理器用 `BeginPublish`、同步 `Reload`、状态/历史协调本地发布；这比只有文件监控提供了更多操作能力，但其进程内互斥不是多节点发布共识协议。多个网关的一致激活和全局回滚需要额外验收。

## 高可用与部署边界

“多副本运行”与“所有状态都跨副本一致”需要分别判断。LiteGate 当前状态分布如下：

| 状态 | 当前代码路径与部署影响 |
| --- | --- |
| 路由和资源配置 | 文件、KV、Catalog、插件源；各实例编译并维护自己的运行态，更新存在传播过程 |
| 证书与密钥 | 本地或配置的共享存储；协调语义取决于具体后端、锁与 fencing 实现 |
| sticky/session token | 使用进程初始化或配置的加密 key；多节点须统一 `sticky_key` 才能保持 token 解释一致 |
| 限流 | 本地或 Redis；Redis 失败回退会改变全局限制语义 |
| 代理缓存 | 本地内存/磁盘或 Redis；不能将本地磁盘目录当作分布式缓存协调机制 |
| 被动健康、熔断、重试预算 | 主要是本进程观察与计数；不同网关看到的后端状态可能不同 |
| OIDC/身份相关状态 | 需按具体存储与密钥配置核对，不能只复制配置文件就认定会话可迁移 |
| NATS 通知 ACK | 共享签名秘密与消费状态需协调 |
| 长连接和隧道 | 生命周期属于具体网关；配置热更、节点排空、强制终止的语义分别验证 |
| 发布历史 | 由 ReleaseStore/ConfigSource 决定；本地管理锁不等于分布式串行发布 |

[`shutdown.go`](../../internal/app/shutdown.go) 已有 readiness 变化、注销服务、drain delay、取消后台任务和生命周期关闭；[`h3_server.go`](../../internal/app/h3_server.go) 另有 H3 in-flight 排空。迁移长连接服务时，应测量真实 SSE、WebSocket、gRPC、TCP 流在 reload/退出时的行为，而不是把“优雅关闭”理解为无限保留连接。

默认配置中 metrics、pprof、Dashboard、MCP 均未启用；metrics/pprof 默认地址为 loopback。启用管理能力后，需按实际监听与认证设置部署。普通 Go 构建、带 PHP 构建，以及 Windows `winbacklog` 构建的依赖和行为也不同。参见 [`runtime_tuning.go`](../../internal/app/runtime_tuning.go)。

## 许可、交付与工程验证

| 项目 | 主仓库许可证 | 构建与选型含义 |
| --- | --- | --- |
| LiteGate | [MIT](../../LICENSE) | 标准构建、自定义插件、PHP 等变体需分别确认依赖与产物 |
| Nginx OSS | [BSD 2-Clause](https://raw.githubusercontent.com/nginx/nginx/master/LICENSE) | 核对实际编译模块；Plus 与附加模块需分别核对 |
| Caddy | [Apache-2.0](https://raw.githubusercontent.com/caddyserver/caddy/master/LICENSE) | 标准二进制与 xcaddy 自定义模块构建应分别记录 |
| Traefik Proxy | [MIT](https://raw.githubusercontent.com/traefik/traefik/master/LICENSE.md) | Proxy、插件和 Hub 是不同的交付范围 |

上表只列主仓库许可标识，不代表全部捆绑依赖、插件或商业产品使用同一许可证。

LiteGate 的 [Dockerfile](../../Dockerfile) 默认采用 `CGO_ENABLED=0` 编译整个 `./cmd/litegate` 包，确保同包插件注册文件进入产物。[Makefile](../../Makefile) 还有 Windows backlog 和可选 HTTP/2 标准库 overlay 补丁路径。因此压测报告应记录完整构建参数，不能混用普通二进制与补丁二进制的数据。

[CI 配置](../../.github/workflows/ci.yml) 已包含 `go vet`、race detector、文档 YAML 严格解析、双语/网站镜像检查，以及基于本地 Pebble CA 的 ACME 集成任务。这说明仓库已有对应验证机制；**本次只执行下方明确列出的检查，未宣称整条 CI 已通过**。同样，本次未比较四个项目的维护响应时间、漏洞修复速度、支持 SLA 或生态规模，不据代码量和功能表推断这些指标。

## 性能与资源开销的合理比较方式

这次没有四产品统一环境压测，因此不提供 RPS、延迟、内存占用或“快多少倍”的排名。代码可以证明优化路径存在，不能证明它胜过其他实现。

LiteGate 中可确认的优化包括上游连接池分片、受条件限制的 FastH1 transport、预构建路由处理链、请求内 matcher 数据复用、静态文件/压缩缓存及有界请求体预算。相应成本包括 Go GC、发现与治理状态、多个后台循环，以及启用控制面或插件后的资源占用。证据：[`fast_h1.go`](../../internal/proxy/fast_h1.go)、[`pool.go`](../../internal/proxy/pool.go)、[`router.go`](../../internal/router/router.go)、[`body_limit.go`](../../internal/middleware/body_limit.go)。

| 建议测试场景 | 统一条件 | 重点观测 |
| --- | --- | --- |
| HTTP/1.1 小响应代理 | 同一上游、keepalive、连接数、日志和压缩设置 | 吞吐、p50/p95/p99、错误率、CPU、RSS |
| HTTP/2 与 gRPC | 同一流并发、报文和 TLS 配置 | 连接复用、取消、超时、trailers 完整性 |
| HTTP/3 | 同机型及网络条件，确认均启用 H3 | QUIC 握手、丢包下延迟、连接迁移相关行为 |
| 静态大文件与 Range | 冷/热文件缓存分开，固定磁盘和编码 | 首字节、带宽、CPU、文件句柄 |
| 代理缓存 | hit/miss/stale、Vary、认证、Redis 故障分别测 | 正确性、缓存命中、并发回源、存储开销 |
| TLS 新连接与续期 | 相同证书/算法；握手与复用分开 | 握手成本、续期期间可用性 |
| SSE/WebSocket | 固定连接数、消息速率、慢客户端 | RSS、goroutine/连接数、背压、排空 |
| 大路由集与频繁变更 | 相同匹配语义与规则分布 | 匹配成本、配置切换窗口、长期状态增长 |
| 故障注入 | refused/reset/超时/503/全部 unhealthy | 重试放大、摘除/恢复时间、非幂等副作用 |

仓库的 [`proxy_gateway_bench_test.go`](../../internal/action/proxy_gateway_bench_test.go)、[`router_benchmark_test.go`](../../internal/router/router_benchmark_test.go)、[`serve_bench_test.go`](../../internal/action/serve_bench_test.go) 可用于代码内部回归；mock transport 的结果不能当作跨产品端到端性能。

## 选型与迁移建议

| 场景 | 取舍建议 |
| --- | --- |
| 传统网站、静态资源与复杂缓存运维 | 以 Nginx 为参照验收缓存/文件/代理行为；LiteGate 的集成控制面是额外收益，已发现的过期复用问题已修复，仍需按具体场景验收 |
| 少量网站，希望自动 HTTPS 和配置简洁 | Caddy 是直接参照；只有确实需要 LiteGate 的发现、IDS、发布等组合能力时，额外复杂度才更有价值 |
| Kubernetes/多编排平台入口 | 以 Traefik 的 Provider、控制器和 conformance 资料作为参照；LiteGate 应提供对应版本的集群验收结果 |
| LiteMesh/LiteDeploy 及实例 metadata 驱动的治理 | LiteGate 有直接代码集成，值得优先评估；重点验收硬隔离、灰度回退、故障发现和多节点状态 |
| 一个进程承载站点、文件、通知与内网服务发布 | LiteGate 的整合度有实际价值；同时接受更宽的故障影响面与更多依赖状态 |
| 强安全合规、完整 WAF 或成熟商业支持为前提 | 按实际规则引擎、认证能力、支持合同和审计证据选择方案；功能名称不能替代这些材料 |

### 迁移时应逐项映射的语义

1. **Host 与路径**：精确/通配站点、端口、路径段、大小写、编码路径、末尾斜杠、Query 保留。
2. **匹配与重写顺序**：路由前后的重写，以及命名/内联中间件阶段。
3. **上游 URI 和 Host**：路径拼接、strip prefix、SNI、证书名称和 Host 头分别验证。
4. **发现与选择**：Docker Task/VIP、namespace、provider instance、端口、灰度及硬选择器。
5. **超时与重试**：建立连接、响应头、整请求、流空闲分别映射；写请求必须明确幂等性。
6. **缓存**：key、用户隔离、Vary、Set-Cookie、Range、HEAD、304、stale、purge 和跨节点共享。
7. **可信代理**：客户端 IP、Forwarded/X-Forwarded-*、PROXY protocol 与身份注入头的信任范围。
8. **会话和证书**：共享密钥、cookie scope、OIDC callback、证书存储与多节点签发协调。
9. **长连接和控制面**：reload、滚动退出、故障重启、配置拒绝与回滚。
10. **构建组件**：确认实际二进制包含所需插件/标签，不能只看仓库里存在实现。

这些建议是基于实现范围和依赖结构作出的工程判断，不是市场份额、生产故障率或性能测量结论。

## 已修复的问题与后续验证

| 编号 | 原始问题 | 审阅时优先级 | 当前状态 |
| --- | --- | --- | --- |
| B01 | gRPC `UNAVAILABLE` 被视为可安全重放非幂等 POST | P1 | 已修复；gRPC/gRPC-Web 及真实 h2c 回归通过 |
| B02 | Redis API Key 限流失败日志包含完整有效凭据 | P1 | 已修复；长/短 key、错误回显和配额拒绝回归通过 |
| B03 | 缓存禁止过期复用指令未约束 STALE 分支 | P1/P2，取决于数据新鲜度要求 | 已修复；本地/Redis、GET/HEAD、旧条目回归通过 |
| B04 | Bearer 认证方案名错误区分大小写 | P2 | 已修复；JWT/API Key 方案名及非法格式回归通过 |

详细条件、源码位置、实际/期望结果、修复建议和可复制的测试源码位于 [源码问题与复现记录](litegate-comparison-bug-review.md)。这里的 P1/P2 是修复排序，不是 CVSS 评级。

这四类问题修复后，建议继续完善多节点故障演练与同版本 Gateway API conformance，建立公平的跨产品压测，并明确记录构建变体、热更边界、WAF/IDS 覆盖范围，以及普通池和服务图的健康失败策略。

## 验证记录

首次源码审阅时，以下现有包测试全部通过；这些耗时是修复前的基线记录：

```text
internal/action          16.709s
internal/middleware      38.666s
internal/router           6.797s
internal/loader           9.481s
internal/discovery        6.189s
internal/health           2.610s
internal/app             32.896s
internal/certmanager     19.325s
internal/provider/docker  5.036s
internal/provider/k8s    39.360s
internal/release          5.728s
internal/mcp              6.219s
internal/config           5.141s
```

执行命令：

```powershell
go test ./internal/action ./internal/middleware ./internal/router ./internal/loader ./internal/discovery ./internal/health -count=1 -timeout=180s
go test ./internal/app ./internal/certmanager ./internal/provider/... ./internal/release ./internal/mcp ./internal/config -count=1 -timeout=180s
```

上述是包级测试通过记录，包括测试自身的 mock 或环境跳过逻辑；不能解释为已连接真实 Docker/Kubernetes、ACME CA、Redis 集群完成所有集成验证。初次 overlay 测试暴露了 B01—B04；修复后原始五个复现测试已全部通过，另外加入了正式回归测试。

修复后执行的完整包回归：

```powershell
go test -race ./internal/action ./internal/middleware ./internal/router ./internal/loader -count=1 -timeout=180s
```

全部通过：action `46.420s`、middleware `54.552s`、router `29.572s`、loader `18.227s`。随后收紧认证分隔符校验，又单独执行了 `TestBearerAuthenticationSchemeCase` 的 race 测试并通过。原始 overlay 结果为：gRPC 上游执行一次、日志不含完整 key、三种 Bearer 写法认证成功、受限 stale 窗口为零、过期请求同步 MISS 回源。

静态与文档检查结果：

- 修复后 `go vet ./...` 全仓检查通过；变更文件的 gofmt 和空白检查通过。
- `go run ./tools/doccheck` 通过：739 个站点配置示例、331 个全局配置示例解析通过，259 个片段按工具分类跳过。
- 两篇新增文档的本地文件链接、源码行号范围、代码围栏和 UTF-8 文本检查通过；这些检查不等于所有外部网页永久可用。
- `python scripts/check_docs.py` **未通过**，仅报告这两篇新增中文文档各自缺少英文对应文件和网站镜像，共 4 项。本次按请求保存到 `docs/zh-cn`，未生成英文版或网站副本，也未修改检查规则。若将文档纳入要求双语发布的 CI，需要补齐对应版本。
