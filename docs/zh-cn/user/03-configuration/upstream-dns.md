# 上游自定义 DNS

默认情况下，代理域名使用 Go 的默认解析机制。需要访问企业内网、VPN 或内外网返回不同地址的域名时，可以为上游指定独立 DNS，不必修改宿主机的 DNS。

在全局 `config.yaml` 中定义命名解析器：

```yaml
resolvers:
  corp:
    servers: [192.168.1.53:53, 192.168.1.54:53]
    timeout: 2s
    min_ttl: 0s
    max_ttl: 60s
```

`servers` 必须是带端口的 IP 地址，IPv6 使用 `[地址]:53`。多个服务器应属于同一个 DNS 视图；查询超时、连接失败或 SERVFAIL 等错误时按列表尝试备用服务器。NXDOMAIN 和无对应地址记录不会触发切换。`timeout` 是每次服务器查询的超时，省略或为零时使用 2 秒；整个连接过程仍受上游连接超时和请求截止时间约束。

V2 内联代理引用解析器：

```yaml
site: app.example.com
proxy:
  to: https://a.b.com
  resolver: corp
```

也可以在命名 Service 中配置，供多条路由复用：

```yaml
site: app.example.com
services:
  backend:
    to: https://a.b.com
    resolver: corp
    timeout: 5s
    health: {path: /health, interval: 10s}
/api:
  service: backend
```

旧标准 YAML / 高级 `action` 的代理使用 `resolver: corp`，与 `upstream` 或 `service_name` 同层。引用命名 Service 的路由不能另行覆盖 `resolver`。未知解析器在配置加载时被拒绝，包括未被路由引用的 Service。

解析器只改变连接目标 IP；请求 Host、HTTPS SNI 和证书域名验证沿用已有上游策略。HTTP、HTTPS、gRPC、快速 HTTP/1、WebSocket/协议升级、FastCGI TCP 连接和相关主动健康检查使用选定解析器。服务发现返回域名时也适用，返回 IP 则直接连接；Unix Socket 不需要 DNS。

显式选择解析器后，不读取系统 hosts，也不回退系统 DNS。为保证 DNS 视图生效，该上游直接连接，不使用 `HTTP_PROXY` / `HTTPS_PROXY` 等环境代理；未指定解析器的上游保持原有行为。不同 DNS 配置的连接池与主动健康检查状态独立。

当前支持 UDP DNS，响应截断时改用 TCP；支持 A、AAAA 和 CNAME。查询按解析器配置和记录类型隔离，使用有容量上限的 TTL 缓存，并合并同时进行的相同查询。正向结果使用包含 CNAME 依赖的最小 TTL；负向结果在响应提供 SOA 时使用其有效期。`min_ttl` 默认零，TTL 为零的结果不缓存；`max_ttl` 默认 60 秒。调高 `min_ttl` 会有意延长权威 DNS 给出的较短有效期。单个请求取消不会取消其他调用者共享的查询。

默认 `static` 模式仍只在拨号时选择 DNS 地址，不展开为独立负载均衡实例。已建立连接可以继续复用，DNS 地址变化不会立即迁移长连接。修改解析器配置并成功重新编译站点后，新请求使用新配置对应的连接池；进行中的请求保留旧配置。

## DNS 实例发现

需要按请求在多个 A/AAAA 地址之间负载均衡时，在标准 YAML 或高级 `action` 中显式使用 `upstream_type: dns`：

```yaml
site: app.example.com
action:
  type: proxy
  upstream_type: dns
  resolver: corp
  upstream: ["https://backend.internal:8443"]
  lb_policy: p2c
  health_check:
    enabled: true
    path: /health
    interval: 10s
```

该模式要求显式解析器和 HTTP(S) 目标，也支持裸主机名及端口；不接受 `service_name` 或 Unix Socket。每个 IP 都是独立 Endpoint，HTTP Keep-Alive、HTTP/2 下仍按请求选实例，被动熔断也按实例计数。TLS 默认沿用原域名，显式 TLS 配置优先。HTTP Host 保持现有路由转发规则，主动探活保留上游逻辑域名作为请求 authority。

后台按 DNS 剩余有效期刷新成员，零 TTL 或极短 TTL 的轮询下限为 100ms。请求读取已发布快照，每次重新应用健康及路由筛选。未变化的实例保留连接池、健康状态、延迟和在途计数；移除的实例停止接收新请求并关闭缓存的空闲连接，在途长流自然结束。旧探活目标沿用健康管理器现有的空闲回收机制。发现池十分钟无访问后退出，客户端关闭时取消后台刷新。

DNS 查询失败时拒绝使用旧成员，不回退系统 DNS；重试从一秒逐步退避至三十秒。权威空结果会清空成员。一种地址族失败时，另一种地址族的可用地址仍可使用。仅配置 `resolver` 不会自动开启 DNS 实例展开。

文件站点在全局配置成功重载时重新编译；删除仍被引用的解析器会拒绝重载并保留旧配置。Consul/LiteMesh `config_watch` 模式下修改或删除 `resolvers` 需要重启，热重载会明确拒绝，避免站点继续绑定旧解析器。

## SRV 服务发现

当 DNS 同时提供后端端口、优先级和权重时，使用 `dns_srv`：

```yaml
site: app.example.com
action:
  type: proxy
  upstream_type: dns_srv
  resolver: corp
  upstream: ["https://_https._tcp.backend.internal"]
  lb_policy: p2c
  health_check:
    enabled: true
    path: /health
    interval: 10s
```

填写完整 SRV 查询名，可以使用裸名称或 HTTP(S) URL。不接受显式端口、IP 字面量、Unix Socket 或 `service_name`；端口由 SRV 记录决定。URL scheme 决定 HTTP/HTTPS，不依赖 DNS 服务标签推断协议。URL 路径和查询参数会保留。

每个 SRV Target 展开为 A/AAAA 实例。优先使用 Additional 区域中名称匹配的地址，缺少的地址族继续通过同一解析器查询。刷新周期同时考虑 SRV、CNAME、地址及 Additional 记录的剩余有效期。单个 Target 的地址查询失败时暂时移除该 Target，其他成功解析的 Target 仍可使用；SRV 查询本身失败时拒绝使用旧成员。`Target="."` 表示服务不可用，会发布空成员；同一回答不能混合该标记与正常 Target。

调度先在通过主动及被动健康检查的实例中选择最低 Priority，再按 SRV 权重通过平滑加权轮询选择 Target，最后由 `lb_policy` 选择该 Target 的具体 IP。因此，一个 Target 拥有更多 IP 不会额外增加其流量份额。同一优先级存在健康的正权重 Target 时，零权重 Target 作为备用；全部为零时，各 Target 等权。`ip_hash` 在 Target 层使用加权 rendezvous 哈希，并保持 Target 内的客户端亲和性。主优先级恢复可用后，粘性会话不会继续固定到备用优先级。

TLS SNI 和证书校验默认使用 **SRV Target 主机名**，不会使用 `_service._tcp` 查询名。证书标识逻辑服务域名时，应显式配置传输层 TLS server name。HTTP Host 沿用现有转发规则，主动探活使用 Target 主机名和 SRV 端口。Priority、Weight 更新保留后端运行状态，端口变化创建新实例。DNS 视图隔离、TTL 缓存、并发查询合并和后台任务回收与 `dns` 模式共用。

DoH、DoT 和 ECH 不属于本功能。
