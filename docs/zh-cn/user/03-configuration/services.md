# 命名 Service 与配置分层

本文介绍站点配置中的 `services` / `transports`，以及一个能力应该写在路由、中间件还是 Service 里。最后一节是从旧版本升级的注意事项。

---

## 1. 四个问题，四个位置

一条请求经过网关时，配置要回答四个问题。每个问题在配置里有一个固定的位置：

| 问题 | 写在哪里 | 典型内容 |
|---|---|---|
| **去哪里？** | V2 路径键或 `match`、`priority` | Host、路径、方法、请求头匹配 |
| **进出时做什么？** | 命名中间件 `middlewares` + `use`，或路由治理字段 | CORS、鉴权、限流、WAF、改写、压缩、缓存 |
| **怎么到达后端？** | **Service** `services` | 服务发现、负载均衡、超时、重试、熔断、健康检查、上游 TLS |
| **谁来生成响应？** | action `type` | proxy、serve、template、respond、redirect …… |

判断一个配置项属于哪里，看它需不需要知道后端：

*   **不需要知道后端**，放在 serve、template 前面也成立的，是中间件。例如 CORS、限流、压缩。
*   **需要在“选实例、发请求、看结果”过程中起作用**的，是 Service。例如重试要换一个实例再试，熔断要记录某个实例的失败。

---

## 2. 最小例子

以前写法：每条路由各自写一遍上游配置。

```yaml
site: example.com
routes:
  - match: {path_prefix: /orders}
    action:
      type: proxy
      service_name: orders
      lb_policy: least_conn
      timeout: 5
      retry: 2
  - match: {path_prefix: /v2/orders}
    action:
      type: proxy
      service_name: orders
      lb_policy: least_conn
      timeout: 5
      retry: 2
```

新写法：把“怎么到达后端”定义一次，路由按名字引用。

```yaml
site: api.example.com
services:
  orders:
    discovery: {name: orders}
    timeout: 5s
    lb: least_conn
    retry: {attempts: 2}
    circuit_breaker: {enabled: true, timeout: 60, max_requests: 1, trip_threshold: 3}
/orders:
  service: orders
/v2/orders:
  service: orders
```

两种写法效果相同，旧写法继续有效。引用同一个 Service 的路由共享健康状态与熔断状态；通过服务发现的 Service 还共享负载均衡器，静态 `to` 由每条路由各自维护轮询计数。

---

## 3. `services` 字段

除 YAML 专用的静态地址与 DNS 解析器引用外，每个字段都与服务发现标签 `litegate.http.services.<name>.*` 一一对应，校验规则也相同。同一个服务无论写在站点 YAML 还是服务标签里，含义都一样；只是拼写不同：YAML 使用标准名（`lb`、`health`、`circuit_breaker`、`max_requests` 等），标签沿用紧凑拼写（`loadbalancer`、`healthcheck`、`circuitbreaker`、`maxrequests` 等）。对照关系见下表。

```yaml
services:
  orders:
    discovery:
      name: orders
      selector:
        match: { version: v2 }
        meta: { zone: a }
    timeout: 5s
    lb:
      strategy: least_conn
      server: { port: 8080, scheme: https }
      servers_transport: mesh
    health: { path: /health, interval: 10s }
    retry: { attempts: 2 }
    circuit_breaker: { enabled: true, timeout: 60, max_requests: 1, trip_threshold: 3 }

  legacy:
    to: ["http://10.0.0.1:8080", "http://10.0.0.2:8080"]
```

| YAML 键（标准名） | 对应的服务标签 | 说明 |
|---|---|---|
| `discovery.name` | `discovery.name` | 服务发现中的服务名。与 `to` 二选一 |
| `discovery.selector.match.<key>` | 同名 | 硬边界：只选 metadata 中该键等于该值的实例 |
| `discovery.selector.meta.<key>` | 同名 | 软偏好：优先命中，无命中时回退到硬边界内的全部实例 |
| `to` | —（仅 YAML） | 静态后端地址列表（支持 `http://`、`https://`、`unix://` 及进程内 Connect HTTP 上游 `connect://<hostname>`，见 [Connect CLI HTTP §5](../09-advanced/connect-cli-http.md#5-内部模式与云边容灾)）。与 `discovery.name` 二选一，不能配合 `selector` |
| `host` | `host` | 覆盖叶子 Service 发往后端的 HTTP `Host` 请求头（支持 `{upstream.host}` 等占位符）；`weighted`/`failover` 组节点与 `connect://` 叶子不允许设置，若路由同时设置了 `request_headers.Host` 则路由级优先并输出告警 |
| `resolver` | —（仅 YAML） | 引用全局命名 DNS 解析器，见 [上游自定义 DNS](upstream-dns.md) |
| `timeout` | `timeout` | 单个请求的端到端超时，如 `30s`、`500ms` |
| `lb.strategy`（可简写 `lb: least_conn`） | `loadbalancer.strategy` | `round_robin`、`weighted`、`weighted_round_robin`、`least_conn`、`p2c`、`ip_hash`、`cookie` 或插件策略 |
| `lb.server.port` | `loadbalancer.server.port` | 覆盖实例端口 |
| `lb.server.scheme` | `loadbalancer.server.scheme` | `http`、`https`、`h2c`、`grpc`、`grpcs` |
| `lb.servers_transport` | `loadbalancer.serverstransport` | 引用的 ServersTransport |
| `health.path` / `health.interval`（可简写 `health: /health`） | `healthcheck.path` / `healthcheck.interval` | 主动健康检查 |
| `retry.attempts` | `retry.attempts` | 失败重试次数 |
| `circuit_breaker.enabled` / `timeout` / `max_requests` / `trip_threshold` | `circuitbreaker.enabled` / `timeout` / `maxrequests` / `tripthreshold` | 熔断：开启、打开持续秒数、半开请求数、触发的连续失败数 |
| `circuit_breaker.strategy` / `window_seconds` / `minimum_requests` / `failure_ratio` | `circuitbreaker.strategy` / `window` / `minimumrequests` / `failureratio` | 滑动窗口失败率策略，详见[熔断](../09-advanced/circuit-breaker.md) |
| `circuit_breaker.slow_threshold_ms` | `circuitbreaker.slowthresholdms` | 慢调用阈值（毫秒），默认 0 禁用，范围 0–3600000；严格超过阈值也计为熔断失败 |

叶子服务的 `lb.sticky.cookie`（标签为 `loadbalancer.sticky.cookie`） 可以与 `least_conn`、`p2c` 或 `weighted_round_robin` 等显式策略组合：策略负责首次分配，有效 Cookie 负责后续保持，命中时不会每次重新下发。多个网关副本需配置相同的 32 字节十六进制 `sticky_key`，才能相互读取 Cookie。

YAML 中继续写标签的紧凑拼写（如 `loadbalancer`、`maxrequests`）仍然有效，但校验时会提示标准名；`litegate fmt --write site.yaml` 可以一次改写，不影响排版和注释。服务标签不受影响，继续使用紧凑拼写。

### 静态上游与滑动窗口熔断（无需注册中心）

YAML 中的 `services` 是本地上游定义，不代表必须注册服务。直接使用 `to` 即可启用滑动窗口策略：

```yaml
site: api.example.com
services:
  payment:
    to: ["http://127.0.0.1:8080", "http://127.0.0.1:8081"]
    timeout: 5s
    circuit_breaker:
      enabled: true
      strategy: failure_rate
      window_seconds: 30
      minimum_requests: 20
      failure_ratio: 0.5
      timeout: 30
      max_requests: 1
/api/payment:
  service: payment
```

按地址分别统计；`to` 与 `discovery` 二选一。请求超时 `timeout: 5s` 与熔断打开时长 `circuit_breaker.timeout: 30` 是不同参数。完整说明见[熔断配置](../09-advanced/circuit-breaker.md)。

### 按延迟隔离慢后端

在上面的 `circuit_breaker` 中添加 `slow_threshold_ms: 500`，即可将耗时超过 500ms 的调用计为熔断失败，即使响应为 HTTP 200。每个实例最近 30 秒至少完成 20 次有效调用，其中失败或慢调用的合并比例达到 50% 时，暂停访问该实例 30 秒。同一次调用只计一次，触发熔断的响应仍返回客户端。

冷却结束后允许半开探测，只有成功且不超过延迟阈值才恢复；慢探测会再次打开熔断器。可以在 Service 中添加 `retry: {attempts: 1}`，在遇到熔断快速拒绝时尝试其他后端。全部后端不可用且最终为熔断拒绝时返回 503。

该阈值衡量 HTTP RoundTrip 到响应头返回的耗时，不包含响应体读取，也不会中途终止请求；单次请求超时仍由 Service `timeout` 控制。静态 `to` 和 `discovery` 均支持；`consecutive` 策略也会将慢调用计入连续失败。完整示例及取消请求的处理见[按延迟熔断](../09-advanced/circuit-breaker.md#按延迟熔断)。

## 4. `transports` 字段

```yaml
site: example.com
transports:
  mesh:
    tls:
      enabled: true # 上游使用 TLS；Service 未写 scheme 时默认 https
      client_certificate: litemesh # 使用 Litemesh 身份做双向 TLS
      insecure_skip_verify: false # 跳过上游证书校验，不能与 client_certificate 同用
respond: Hello, LiteGate!
```

---

## 5. 引用规则

*   V2 路由 `service`（兼容写法为 `action.service`）引用的 Service 必须在同一站点的 `services` 中定义，否则加载失败。
*   v2 直接用 service: 名称 引用后端；高级 action 必须显式写 type。
*   **一条路由的后端只有一个配置来源。** 引用了 `service` 的路由不能再内联上游字段：`host`、`resolver`、`service_name`、`upstream`、`lb_policy`、`timeout`、`retry`、`circuit_breaker`、`health_check`、`route_selector`、`route_meta`、`service_port`、`proto`、`insecure_skip_verify`、`mtls`，否则加载失败。
*   `strip_prefix`、`request_headers` 等治理字段在 V2 中直接写在路径路由上；命名中间件使用 `use` 引用：

```yaml
site: api.example.com
services:
  orders:
    to: ["http://127.0.0.1:8080"]
middlewares:
  web-cors:
    type: cors
    config: {allowed_origins: "https://app.example.com"}
/api/orders:
  use: web-cors
  service: orders
  strip_prefix: /api
```

---

## 6. 什么时候用哪种写法

| 场景 | 建议 |
|---|---|
| 一个后端只被一条路由使用 | 内联写法或 Service 都可以 |
| 多条路由指向同一个后端 | 用 Service，只定义一次，状态共享 |
| 需要重试、熔断、健康检查、上游 TLS | 用 Service，这些都是“怎么到达后端”的问题 |
| 服务通过标签注册到 Consul / LiteMesh | 继续用标签；标签里的 service 与 YAML 的 service 是同一个模型 |

### 命名中间件与内联字段

以下命名中间件与对应的 action 内联字段完全等价，在执行链中的位置也相同，可以按复用需要任选一种：

| 命名中间件类型 | 等价的内联字段 |
|---|---|
| `rewrite` | `action.rewrite` |
| `compress` | `action.compress` |
| `remote_auth` | `action.remote_auth` |

以下两个中间件类型**已弃用**，仍可使用，加载时会提示一次。请改用 Service：

| 已弃用 | 改用 |
|---|---|
| `retry` 中间件 | `services.<name>.retry.attempts` |
| `circuit_breaker` 中间件 | `services.<name>.circuit_breaker.*` |

同一能力不能同时用命名中间件和内联字段配置两次，否则加载失败。

---

## 7. 查看最终执行链

路由最终按什么顺序执行哪些处理，可以直接查看，不需要推断：

*   **Dashboard 接口**：`GET /api/routing/pipeline?site=<域名>&route=<路由名>`，返回按从外到内排列的步骤，包括来源（内联 / 命名）和阶段。
*   **MCP**：`lookup_route` 工具输出中的 `Effective Pipeline`。

执行链与实际运行来自同一份编译结果，两者一定一致。

---

## 8. 从旧版本升级

**替换二进制即可，现有站点配置、服务标签和 Kubernetes 资源都不需要修改。** 升级前请检查下面几项。

### 8.1 需要检查配置的变化

**CORS 安全修复**（详见 [CORS](../05-middleware/cors.md)）：

*   `cors.enabled: true` 不再自动开启凭证（Cookie）。如果依赖它携带 Cookie，请明确列出来源并设置 `allow_credentials: true`。
*   `allowed_origins: "*"`（或 `enabled: true` 未填来源）与 `allow_credentials: true` 同时出现时**加载失败**。请改为列出可信来源。
*   只有带 `Access-Control-Request-Method` 的 `OPTIONS` 才被当作预检直接应答；其他 `OPTIONS`（如 WebDAV）交给 action 处理。
*   路由配置了 CORS 后，后端返回的 `Access-Control-*` 响应头会被网关策略替换。

**proxy action 中的 `service:` 键**：以前在 proxy action 中误写的 `service:` 会被忽略，现在它表示引用 Service，找不到时加载失败。其他类型 action（包括插件）中的 `service:` 仍作为插件参数原样传递。

### 8.2 只影响显示、不影响行为的变化

*   **执行链显示位置更准确。** 命名的 `rewrite`、`compress`、`remote_auth`、`retry`、`circuit_breaker` 现在显示在实际生效的位置。以前的显示与实际执行顺序不一致，执行顺序本身没有变化。
*   **中间件列表中的 chain 可能展开。** 如果路由引用了上一条中的中间件（包括通过 chain 引用），Dashboard 中该路由的中间件列表会显示 chain 展开后的中间件名。
*   **MCP 生成的站点 YAML 键顺序变化**，内容不变。

### 8.3 升级检查清单

1.  搜索站点配置中的 `allow_credentials: true`，确认对应的 `allowed_origins` 是明确的来源列表。
2.  搜索依赖 `cors.enabled: true` 携带 Cookie 的路由，补上来源与 `allow_credentials: true`。
3.  确认 proxy action 中没有遗留的 `service:` 键。
4.  （可选）把重复的上游配置整理为 `services`，把 `retry` / `circuit_breaker` 中间件改为 Service 配置。
5.  启动后查看日志中的弃用提示，并用 `/api/routing/pipeline` 抽查关键路由的执行链。

---

## 延伸阅读

- [站点配置参考](site-config.md)
- [服务标签参考](tag-reference.md)
- [Middleware Pipeline、Chain 与命名能力](../05-middleware/pipeline.md)
- [流量控制与上游治理](../05-middleware/traffic-and-upstream.md)

## 默认请求头与响应头

`request_headers` 和 `response_headers` 支持 `"?Header-Name": value`，仅在字段不存在时设置默认值；已有空值也算存在，字段名不区分大小写。响应默认值在最终响应头提交时判断，因而保留上游自己的值，不在 100/103 等临时响应上提前生效。

```yaml
site: example.com
request_headers:
  "?X-Environment": production
response_headers:
  "?Cache-Control": public, max-age=300
  "?X-Frame-Options": SAMEORIGIN
proxy: localhost:8080
```

同一映射内的 `Name`、`?Name`、`-Name` 冲突会报错。路由按底层字段名覆盖站点设置（含删除和默认操作）；本地片段覆盖遵循相同规则。命名 headers 中间件也支持 `request.?Name`、`response.?Name`。响应头通过既有中间件链从内向外提交；跨独立中间件的操作仍按该顺序执行。

## HTTP 健康检查断言

服务 `health.status` 是期望的精确 HTTP 状态码；`health.body` 是响应体必须包含的字面子串，不是正则。两者同时配置时必须同时满足。省略 status 继续接受 200–399；body 省略或空字符串时不检查响应体。

```yaml
site: example.com
services:
  app:
    to: localhost:8080
    health:
      path: /healthz
      interval: 10s
      timeout: 2s
      status: 200
      body: '"status":"UP"'
service: app
```

断言只适用于 HTTP/HTTPS 探针，TCP/gRPC 配置会报错。配置断言并不隐式启用未启用的探针，继续使用现有 path/enabled 规则。响应体最多读取 64 KiB；读取失败、超限或超时均视为不健康，timeout 覆盖响应头及响应体读取。重定向继续沿用现有客户端行为，断言判断最终收到的响应。不同断言使用独立健康状态，并继续遵守原有成功/失败次数阈值。服务标签同样支持 `healthcheck.status` 和 `healthcheck.body`；通用 proxy 动作用 `health_check.status/body`。

## V2 灰度分流、主备切换与影子流量

命名服务必须选择一种后端类型：`to`、`discovery`、`weighted` 或 `failover`。组合服务保留各个子服务独立的后端池和健康策略。

```yaml
site: api.example.test
services:
  api_v1:
    to: [http://127.0.0.1:8081, http://127.0.0.1:8082]
    health: /health
  api_v2:
    to: http://127.0.0.1:8083
    health: /health
  shadow:
    to: http://127.0.0.1:9090
    timeout: 2s
  api_canary:
    weighted:
      services:
        - {name: api_v1, weight: 90}
        - {name: api_v2, weight: 10}
      sticky:
        cookie: {name: lg_canary, http_only: true}
    timeout: 5s
    retry: {attempts: 1, initial_interval: 100ms, on_status: [502, 503, 504]}
  api_ha:
    failover: {service: api_v1, fallback: api_v2}
    timeout: 5s
    retry: {attempts: 1, initial_interval: 100ms, on_status: [502, 503, 504]}
/api:
  service: api_canary
  mirror: {service: shadow, percent: 10}
  limit_conn: {limit: 20, key: ip}
/ha:
  service: api_ha
```

- `weighted` 按权重选择健康子服务，比例与子服务实例数量无关。权重必须为正整数，比例表示长期分布，不保证每一批请求精确匹配。加密 Cookie 将后续请求保持在选中的子服务；子服务不可用时重新选择。Cookie 还支持 `ttl`（秒）、`secure`、`samesite`、`path` 和 `domain`。V2 接受 `http_only`/`httponly` 和 `same_site`/`samesite`。
- `failover` 在主服务没有健康实例时直接选择备用服务。实际发出请求之后的失败切换需要根服务的重试配置，并继续受方法与请求体重放安全、重试预算和超时约束。应为叶子服务开启健康检查，以便主动发现故障。
- 超时和重试只配置在组合根服务。子服务引用必须存在，不能形成循环。组合目前支持 HTTP/HTTPS，仍不支持叶子实例级粘性 Cookie。服务发现叶子必须显式指定 provider。
- `retry.initial_interval` 设置第一次重试等待，后续等待上限为该值两倍。显式 `0s` 不等待；省略时保留现有的抖动退避。V2 也接受 `initialInterval` 和 `initialinterval`；服务标签使用 `retry.initialinterval`。取消请求会中断等待。

`mirror.service` 引用同一站点 `services` 中的服务，支持服务发现和组合服务，并使用影子服务自己的负载均衡、健康及传输策略。也可以使用 `mirror.target` 填写 URL，两者必须二选一。`percent` 范围为 0–100，默认 100，显式 0 禁用分发。原有动作中的服务发现配置 `mirror.service_name` 保留。

镜像在鉴权之后执行，忽略影子响应和错误，独立截止时间最多五秒。请求体缓存上限为 4 MiB，并受共享请求体预算约束；请求体超限、无法缓存或工作池已满时跳过镜像，主请求正常继续。命名中间件使用相同能力：

```yaml
middlewares:
  shadow_copy:
    type: mirror
    config: {service: shadow, percent: 10}
use: shadow_copy
```

该服务引用限定在站点内；catalog 和中心资源中的中间件使用 `target`。完整配置见 `examples/traefik-services/site.yaml`，使用前启动或替换示例中的后端地址。
