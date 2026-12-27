# 服务发现源总览

LiteGate 的后端发现源包括 `litemesh`、`litedeploy`、`docker`、`consul`、`discovery`，也可通过 Discovery Provider 插件扩展，例如 `nomad`。它们进入 LiteGate 以后都会变成同一种 `ServiceEndpoint`，再由同一套 `litegate.*` 标签驱动路由、上游池、鉴权、IDS、mTLS 和观测。

这意味着文档里看到的“标签系统”不是某一个 provider 的专有语法。标签可以来自 Docker Labels、Litemesh/LiteDeploy/Consul 的 Tags 或 Meta，也可以来自外部 discovery agent 返回的元数据。LiteGate 只关心最终得到的服务名、实例地址、健康状态、标签和元数据。

## 1. 发现源矩阵

| 发现源 | 配置值 | 连接对象 | 更新方式 | 适合场景 |
| :--- | :--- | :--- | :--- | :--- |
| Litemesh | `provider: litemesh` / `upstream_type: litemesh` | Litemesh Agent | SSE 推送 | 已接入 Litemesh、需要 mTLS、服务状态变化频繁 |
| LiteDeploy | `provider: litedeploy` / `upstream_type: litedeploy` | LiteDeploy Agent 或集群地址 | SSE 推送 | 由 LiteDeploy 管理发布、实例和服务元数据 |
| Docker | `provider: docker` / `upstream_type: docker` | Docker Daemon Socket | Docker event stream | 单机 Docker 或 Swarm，直接用容器 labels 自动接入 |
| Consul | `provider: consul` / `upstream_type: consul` | Consul Agent / Catalog | Catalog 同步 | 已有 Consul 注册中心和健康检查体系 |
| [Nomad](nomad.md) | `provider: nomad` | Nomad HTTP API | 启动扫描 + 30 秒轮询 | 使用 Nomad 原生注册，直接通过插件接入 |
| Discovery | `provider: discovery` / `upstream_type: external` | `camodns_discovery` 或兼容 agent | Blocking query | 异构注册中心聚合，如 Docker、K8s、Nacos、Etcd、Litemesh 并存 |

> [!NOTE]
> 配置里的 `provider: discovery` 对应后端运行时的 external discovery client，是 LiteGate 通过 HTTP blocking query 接入 `camodns_discovery` 这类外部发现聚合层的名称。Nomad 插件则直接访问 Nomad API，不经过该聚合层。

## 同步、降级和就绪

Catalog 同步将远端目录查询与实例查询分为两个阶段，各自最多等待 10 秒；不同来源独立查询，每个来源的实例查询最多并发 32 个。慢源不会占用其他来源的查询名额。整轮扫描仍受 30 秒总期限约束，Discovery Provider 插件必须遵守传入的 context 取消信号。

查询失败或超时会保留该来源最后一次成功的快照；成功返回的目录或实例列表用于更新成员。LiteDeploy 校验 HTTP 状态、业务 `code: 200` 和显式 `data` 数组，拒绝损坏或超过 16 MiB 的全量响应。全量和增量使用相同的逐实例校验：网关无法路由的名称（如包含冒号）或协议（如 `websocket`）、非法地址或端口，仅导致该实例被跳过，并记录所属服务的错误，不会阻止其他实例更新；全量列表中被跳过的实例不会保留，增量更新使实例变得不受支持时也会摘除该实例。即使所有实例均被跳过，有效的全量响应仍会完成同步。插件目录和实例更新拒绝晚到的旧结果，已从新目录移除的服务也不会被旧查询重新加入。

启用 Catalog 时，首次同步最多等待 60 秒。各来源在此之前同步完成时即可发布；超时后会中止仍在等待的初始查询，使用已取得的快照及本地静态配置完成发布，未完成的来源继续重试。未完成首次同步的 Kubernetes 缓存不会用于生成路由，恢复后再加入。成功的空快照可以完成同步，连接已建立或收到一条增量事件不能代替全量同步。超时只放宽发现数据的完整性要求，配置提交、路由和监听器发布仍须成功；所有独立就绪检查均须通过，尤其是 Litemesh mTLS 的证书与策略检查。首次发布成功后的短暂发现故障不会撤销这一初始化门槛。

Dashboard 的发现源卡片区分 `Initializing`、`Active`、`Degraded` 和 `Stopped`，显示最后接受数据的时间、距今秒数和降级开始时间。这里的最后成功时间是该来源最近一次接受目录或实例数据的时间，并不代表每个服务都已刷新；某个服务查询成功不会清除其他服务或监听流的失败。LiteDeploy 的单实例校验错误通过 `service_errors` 按服务显示，不会把正常同步的整个来源标为失败。超时放行就绪不代表所有来源都已同步，可通过这些状态识别仍未恢复的来源。快照年龄本身不等于故障。停止外部发现客户端会取消目录和实例的在途请求及重试等待。

## 2. 同一套标签怎么流动

```mermaid
flowchart LR
    L["litemesh / litedeploy / docker / consul / discovery / nomad"] --> M["服务名 + 实例 + 健康状态 + 标签/元数据"]
    M --> C["CatalogLoader / DiscoveryClient"]
    C --> T["litegate.* 标签解析"]
    T --> R["动态路由、上游池、IDS、mTLS、治理策略"]
    R --> P["proxy / stream 转发"]
```

常见标签职责如下：

| 标签范围 | 作用 |
| :--- | :--- |
| `litegate.http.host/path/path_prefix/strip_path` | 快捷模式：一个域名转发到本服务 |
| `litegate.http.routers.<name>.*` | 声明 Host/路径规则，并引用 IDS、Middleware 和 Service；默认挂到 web 与 websecure |
| `litegate.entrypoints.<name>.*` | 新开 HTTP 监听，端口须在 `service_discovery.tag_entrypoints.allowed_ports` 中 |
| `litegate.http.services.<name>.*` | 声明发现、Selector、负载均衡、健康检查、重试与熔断 |
| `litegate.http.middlewares.<name>.*` | 声明可复用的请求/响应处理 |
| `mtls`、`mtls_port`、`spiffe_id` | 声明 Litemesh mTLS 后端访问方式 |
| `sid`、`env`、`version` 等元数据 | 用于灰度、租户隔离、IDS 决策后的物理选路 |

## 3. Discovery 与 camodns_discovery

`discovery` 源背后连接的是 `camodns_discovery`。LiteGate 把它当成兼容 Consul Catalog 语义的 HTTP agent 使用，重点消费两类 blocking query 接口：

- `GET /v1/catalog/services`
- `GET /v1/health/service/:service_name`

blocking query 的价值是：LiteGate 不需要不停短轮询所有服务；agent 在服务索引变化前可以挂起请求，变化后再返回新索引和实例列表。这样外部聚合层可以把 Docker、K8s、Nacos、Etcd、Litemesh 等来源统一成 LiteGate 能理解的服务目录。

```yaml
service_discovery:
  catalogs:
    - enabled: true
      provider: discovery
      url: "http://127.0.0.1:55500"
      namespace: "default"
```

如果 `camodns_discovery` 本身也注册在 Litemesh 或 Consul 中，可以用服务名先解析 discovery agent，再由 agent 提供 blocking query：

```yaml
service_discovery:
  catalogs:
    - enabled: true
      provider: discovery
      service_name: "camodns-discovery"
      url: "http://127.0.0.1:8787"
      resolve_via: "litemesh"
      namespace: "default"
```

## 4. 如何选择

| 你现在的环境 | 推荐发现源 |
| :--- | :--- |
| 后端已经接入 Litemesh，并且要用 mTLS | `litemesh` |
| 发布系统由 LiteDeploy 管理 | `litedeploy` |
| 服务主要跑在 Docker / Swarm | `docker` |
| 已有 Consul Catalog 和健康检查 | `consul` |
| 多个注册中心并存，需要先聚合再给 LiteGate | `discovery` + `camodns_discovery` |

## 延伸阅读

- [站点 YAML V2：服务发现源、标签与 V2 的整合](../03-configuration/site-yaml-v2-concepts.md#14-服务发现源标签与-v2-的整合)：路由分工、Hybrid 合并、冲突与下线行为
- [Tag DSL](../03-configuration/tag-dsl.md)
- [Proxy Action](../04-actions/proxy.md)
- [Consul 服务发现](./consul.md)
- [Litemesh 服务发现](./litemesh.md)
- [Litemesh mTLS 接入](./litemesh-mtls.md)
- [Docker Provider 部署指南](../../litegate_docker_provider_deployment_guide.md)

## 注册服务的限流与熔断

在 orders 服务的每个实例上注册相同的资源标签。限流按客户端 IP，在一分钟滑动日志窗口内最多放行 100 次请求；熔断按后端地址分别统计最近 30 秒完成的调用，至少 20 个样本且失败率达到 0.5 时打开。限流 window 接受时长（1m）或整数毫秒；熔断 window 使用整数秒（30）。实例注销在发现更新到达网关后才从候选集中移除，传播期间的调用仍可能失败；后端实际失败仍应计入熔断。不要混用命名资源和快捷标签。

```properties
litegate.http.routers.orders.match.hosts=api.example.com
litegate.http.routers.orders.match.path_prefix=/orders
litegate.http.routers.orders.service=orders
litegate.http.routers.orders.middlewares=orders-limit
litegate.http.middlewares.orders-limit.ratelimit.qps=100
litegate.http.middlewares.orders-limit.ratelimit.key=ip
litegate.http.middlewares.orders-limit.ratelimit.algorithm=sliding_window_log
litegate.http.middlewares.orders-limit.ratelimit.window=1m
litegate.http.services.orders.circuitbreaker.enabled=true
litegate.http.services.orders.circuitbreaker.strategy=failure_rate
litegate.http.services.orders.circuitbreaker.window=30
litegate.http.services.orders.circuitbreaker.minimumrequests=20
litegate.http.services.orders.circuitbreaker.failureratio=0.5
```

通过 MCP 生成时，先读取 `get_config_guide(topic="traffic")`，再运行 `preview_service_tags`：修复所有 error，确认 warning 后应用。YAML 配置先运行 `validate_site_config`，再运行 `save_site_config`。
