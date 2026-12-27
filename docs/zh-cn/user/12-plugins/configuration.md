# 插件使用与配置参考

编译入 LiteGate 二进制的插件，在使用体验上与官方内置功能**完全一致**。
你可以直接在 `config.yaml` 全局配置或 `sites/*.yaml` 站点配置中声明插件名称，网关的配置加载器会自动识别、解析并执行纯配置校验。

---

## 插件配置分类速查

| 插件扩展点 | 配置位置 | 关键声明字段 |
| :--- | :--- | :--- |
| **Action** | `sites/*.yaml` 路由定义 | `action.type: "<plugin_name>"`，其余私有参数内联声明 |
| **Middleware** | `sites/*.yaml` 站点或路由 | `middlewares: { <instance>: { type: "<plugin_name>", config: {...} } }`，站点或路由通过 `use: [<instance>]` 引用 |
| **LoadBalancer** | `sites/*.yaml` 路由定义 | `action.lb_policy: "<plugin_name>"` |
| **KV Provider** | `sites/*.yaml` 路由定义 | `action.kv_provider: "<plugin_name>"`, `action.kv_key: "..."` |
| **Ingress** | `config.yaml` 全局配置 | `ingress_plugins: [{ name: "...", type: "<plugin_name>", ... }]` |
| **Discovery** | `config.yaml` 全局配置 | `service_discovery.catalogs: [{ provider: "<plugin_name>", ... }]` |
| **DNS Provider** | `config.yaml` 全局配置 | `auto_cert.dns_providers: [{ name, type: "<plugin_name>", domains, config, ddns }]` |
| **IDS Provider** | `sites/*.yaml` 站点或路由 | `ids: { provider: "<plugin_name>", options: {...} }` |
| **Template Func** | HTML 模板源码文件 | 模板中直接调用注册的函数名，如 `{{ maskPhone .User.Phone }}` |
| **扩展插件**（Stream、Response Filter、导出器、证书签发、上游传输、配置源） | `config.yaml` 全局配置 | `extension_plugins: [{ kind, name, type, config }]`，见第 8 节 |

---

## 1. Action 插件配置

Action 插件用于终结请求并产出响应。在路由项中通过 `action.type` 引用插件名，其余非核心字段会自动作为该插件的私有参数传递给插件的 `ActionConfig`：

```yaml
# sites/api-site.yaml
site: api.example.com

routes:
  # 场景 A: 使用默认编入的 NATS Action 插件
  - name: publish-order-event
    match:
      path: /v1/events/order
      method: [POST]
    action:
      type: nats                     # 插件注册的名称
      mode: jetstream_publish        # 插件私有参数
      connection: default            # 连接在插件配置文件 plugins.nats.connections 中定义
      subject: orders.created

  # 场景 B: 使用自定义的 AI 网关代理插件
  - name: llm-chat-proxy
    match:
      path_prefix: /v1/chat/completions
    action:
      type: llm_proxy                # 自定义 Action 插件名
      model: "gpt-4o"
      token_budget_per_min: 100000
      upstream_endpoint: "https://api.openai.com"
```

NATS Action 的完整字段见 [NATS 能力矩阵](../../nats_capability_matrix.md)。

> [!TIP]
> Action 插件推荐提供 `Validate` 函数。若你在 YAML 中少填了必填项或类型写错，在启动执行 `litegate -t` 或热加载时就会被直接拦截并报错，绝不会拖延到请求到达时才报错。

---

## 2. Middleware 插件配置

Middleware 插件穿透加工 HTTP 请求链。在 Site 级别定义具名中间件，再通过站点或各条 Route 的 `use` 列表引用；定义本身不会自动应用到所有路由：

```yaml
# sites/app.yaml
site: app.example.com

# 1. 站点级中间件定义（供路由引用）
middlewares:
  enterprise_trace:
    type: custom_trace_id
    config:
      header_name: "X-Enterprise-Trace-ID"
      generate_uuid: true
  finance_auth:
    type: custom_jwt_validator
    config:
      issuer: "https://auth.company.internal"
      audience: "finance-api"

routes:
  - name: sensitive-data
    match:
      path_prefix: /api/finance/
    # 2. 路由级中间件（仅对当前路由生效）
    use: [enterprise_trace, finance_auth]
    proxy: ["10.0.10.50:8080"]
```

中间件按插件注册时声明的 Descriptor（Phase，如 `Security`、`TrafficControl`、`RequestTransform`，以及 Order）插入执行流水线，YAML 中的书写顺序不决定运行顺序，见 [Middleware Pipeline](../05-middleware/pipeline.md)。

---

## 3. Ingress 入口拦截插件配置

Ingress 插件工作在 EntryPoint 共享端口入口层，能够在**站点域名路由与 URL 规范化之前**接管连接与请求。常用于 HTTP CONNECT 正向代理、特殊协议多路复用等场景。

在全局主配置文件 `config.yaml` 中声明：

```yaml
# config.yaml
entrypoints:
  web:
    address: ":80"
  websecure:
    address: ":443"

ingress_plugins:
  - name: enterprise-forward-proxy
    type: forward_proxy            # 插件类型名 (如 LiteGate 内置的正向代理)
    entrypoints: [websecure]       # 绑定到指定的入口点
    config:
      probe_resistance: true       # 防主动嗅探保护
      allowed_ports: [80, 443, 8443]
      allowed_destinations:
        - "*.internal.corp"
        - "api.github.com"
      username: ops_user
      password_env: LITEGATE_PROXY_PASSWORD  # 环境变量中存放代理密码
```

---

## 4. Discovery Provider 服务发现源配置

若你的服务注册在 Nacos、Eureka、Zookeeper 或企业自研 CMDB 中，编写 Discovery 插件后，在 `config.yaml` 的 `service_discovery.catalogs` 下挂载该源：

```yaml
# config.yaml
service_discovery:
  catalogs:
    - name: nacos-prod
      enabled: true
      provider: custom_nacos       # 插件注册的 Discovery 名称
      config:
        sync_interval: "15s"       # 自定义插件实现并解析的轮询间隔
        server_addr: "10.0.1.10:8848"
        namespace_id: "production"
        group: "DEFAULT_GROUP"
```

挂载完成后，LiteGate 的动态路由与上游健康池就可以像原生支持 Consul/Litemesh 一样直接消费发现出的服务列表和 Endpoint。

---

## 5. DNS Provider 插件配置 (证书 DNS-01 与 DDNS)

DNS Provider 插件在 `auto_cert.dns_providers` 中按 `type` 引用，`domains` 决定哪些域名由它负责；同一条目下的 `ddns` 开启后，同一个插件还负责 DDNS 同步（插件需声明对应能力）：

```yaml
# config.yaml
auto_cert:
  enabled: true
  email: "admin@example.com"
  dns_providers:
    - name: internal-dns
      type: my_internal_dns        # 插件注册的 DNS Provider 名称
      enabled: true
      domains: ["*.office.corp", "office.corp"]
      config:
        api_key: "env://INTERNAL_DNS_API_KEY"
        nameserver: "192.168.1.1"
      ddns:
        enabled: true
        sync_a: true
```

DNS 插件的开发与编译见 [DNS Provider 插件开发指南](../../dns-provider-plugin-guide.md)，DDNS 字段见 [DDNS](../06-certificates/ddns.md)。

---

## 6. IDS Provider 安全治理插件配置

IDS 插件在路由匹配后、Action 执行前执行统一安全判定（如企业签名校验、风控评分、金丝雀分流标签下发等）：

```yaml
# sites/payment.yaml
site: payment.example.com

routes:
  - name: charge
    match:
      path: /v1/charge
    proxy: ["payment-backend:8080"]
    ids:
      provider: openapi-md5      # 插件注册的 IDS 名称
      fail_policy: deny          # 判定失败策略: deny (直接阻断) 或 allow (降级放行)
      options:
        secret_ref: orders       # 密钥在插件配置 providers.openapi-md5.secrets 中
        max_clock_skew: 5m
```

---

## 7. LoadBalancer 与 KV Provider 插件配置

### A. LoadBalancer 负载均衡算法
```yaml
site: api.example.com
routes:
  - name: dynamic-lb-route
    match:
      path_prefix: /api
    action:
      type: proxy
      service_name: order-service
      lb_policy: least_latency   # 注册的自定义 LoadBalancer 插件名
```

### B. KV Provider 动态热内容
```yaml
site: www.example.com
routes:
  - name: dynamic-template-page
    match:
      path: /dashboard
    action:
      type: template
      kv_provider: redis_kv        # 注册的 KV Provider 插件名
      kv_key: "cms:pages:dashboard.html"
```

---

## 8. 全局扩展插件绑定配置 (extension_plugins)

LiteGate 通过统一的 `extension_plugins` 数组在全局 `config.yaml` 中绑定扩展实例。`kind` 共 8 种：`stream`（含 Stream Filter 与 UDP Datagram）、`response_filter`、`access_log_exporter`、`trace_exporter`、`metrics_exporter`、`cert_issuer`、`upstream_transport`、`config_source`。`config_source` 的增删改需要重启进程才生效，其余随配置重载。下面示例展示其中几种：

```yaml
# config.yaml
extension_plugins:
  # 1. L4 TCP/UDP 传输层插件
  - kind: stream
    name: redis_guard
    type: redis_readonly          # 插件注册名 (RegisterStream)
    config:
      allowed_commands: [GET, MGET, PING]

  # 2. 响应流 / Body 变换插件 (脱敏、注入)
  - kind: response_filter
    name: pii_masker
    type: pii_filter              # 插件注册名 (RegisterResponseFilter)
    config:
      mask_idcard: true

  # 3. 异步日志/链路导出 (推送到 Kafka/Loki/OTLP)
  - kind: access_log_exporter
    name: kafka_audit
    type: kafka_producer          # 插件注册名 (RegisterAccessLogExporter)
    config:
      brokers: ["10.0.0.1:9092"]
      topic: "gateway-access-log"

  # 4. 企业私有 CA 证书签发 (对接 Vault / 私有 PKI)
  - kind: cert_issuer
    name: internal_vault
    type: vault_ca                # 插件注册名 (RegisterCertIssuer)
    config:
      vault_addr: "https://vault.internal:8200"

  # 5. 上游传输定制 (自定义双向 mTLS / 连接池)
  - kind: upstream_transport
    name: enterprise_mtls
    type: mtls_transport          # 插件注册名 (RegisterUpstreamTransport)
    config:
      client_cert: "/certs/client.pem"
      client_key: "/certs/client.key"
```

### 如何在路由和 Stream 中引用这些扩展：

```yaml
# sites/secure-api.yaml
# 1. 站点路由引用 Response Filter 和 Upstream Transport:
site: api.example.com
routes:
  - name: secure-api
    match: { path_prefix: /api/ }
    action:
      type: proxy
      upstream: ["internal-service:8080"]
      upstream_transport: enterprise_mtls  # 引用 extension_plugins 中的 name
      response_filters: [pii_masker]       # 引用 extension_plugins 中的 name
```

**L4 Stream 配置**：

```yaml
# streams/redis-proxy.yaml
# 2. L4 Stream 引用 Stream 插件:
name: redis-proxy
port: 6379
protocol: tcp
plugin_handler: redis_guard                # 引用 extension_plugins 中的 name
# plugin_filters: [conn_audit]             # 可选：Stream Filter，先于 handler 执行
```

**全局证书配置**：

```yaml
# config.yaml
# 3. 自动证书申请引用私有 CA:
auto_cert:
  issuer: internal_vault                   # 引用 extension_plugins 中的 name
```

---

## JavaScript 插件

从第一个 DNS-01 脚本开始学习，见 [JavaScript 插件开发指南](js-development.md)。

脚本使用 `definePlugin({name, apiVersion: 1, capabilities})` 声明接口，
`name` 与文件名一致。下表目录均位于插件根目录下：默认是 LiteGate 进程工作目录中的 `plugins`，可用全局 `js_plugins.dir` 改为绝对路径（systemd 等工作目录不固定的部署建议配置）。
部署前运行 `litegate plugins validate-js --capability <能力> <文件.js>`。

**目录规则**：`plugins/<能力名>`，能力名中的下划线写成短横线；`dns-01`、`ddns`、`https_records` 共用 `plugins/dns`，同一个脚本可以同时实现这三种能力。旧目录名 `actions`、`metrics`、`access-log`、`trace` 仍然可用，加载时日志会提示迁移到新目录；新旧目录有同名脚本时以新目录为准。

**安装**：把 `.js` 文件复制到对应目录即可，不需要额外命令。`litegate plugins add --capability <能力> <文件.js>` 会先校验再原子复制，并打印 sha256；`litegate plugins list-js` 列出所有目录里的脚本、版本、校验结果和当前运行状态，Dashboard 的插件页也会在每个 JS 卡片下显示同样的信息。

**生效方式（所有能力一致）**：

- 脚本文件修改后，最迟约 1 秒内被发现，并在后台校验（语法、`definePlugin`、所需函数、sha256 锁定），通过后替换正在运行的版本。校验期间请求继续使用旧版本，不占用请求的时间预算。
- 校验不通过的修改不会生效：继续运行上一个版本，错误写入日志，并显示在 `list-js` 和 Dashboard 上。从未成功加载过的脚本直接返回错误。
- 绑定配置（引用哪个脚本、`sha256`、`allowed_hosts`、`values` 等）随配置重载生效。`js_plugins` 全局限额和 `config_source` 绑定的增删需要重启。

**内容锁定（可选）**：在绑定里写 `sha256: <64 位十六进制>`，文件内容的哈希不一致时一律不执行，已在运行的锁定版本继续运行。生产环境建议开启，防止插件目录被误改或篡改后立即影响流量。`sha256` 与 `script` 写在同一层：DNS、服务发现和扩展插件写在 `config` 下，HTTP Action 写在 `action` 下，中间件写在中间件的 `config` 下，IDS 写在 `ids.options` 下。

**脚本自我描述（可选）**：`definePlugin` 可额外声明 `version`（最多 64 字节）和 `description`（最多 512 字节），均为单行字符串，会显示在 `list-js` 和 Dashboard 上，便于排查当前运行的是哪个版本。
该命令检查声明和函数是否存在，实际调用由对应模块完成。

| 能力 | 脚本目录与配置入口 | 函数及返回值 |
| --- | --- | --- |
| `dns-01` | `plugins/dns`，`auto_cert.dns_providers[].type: js` | `present(record, ctx)` 与 `cleanup(record, ctx)`，无返回值 |
| `ddns` | `plugins/dns`，`auto_cert.dns_providers[].type: js` 或 `js-ddns` | `sync(record, ctx)` 与 `remove(record, ctx)`，无返回值 |
| `https_records` | `plugins/dns`，`auto_cert.dns_providers[].type: js` 或 `js-https` | `publish(record, ctx)`，无返回值 |
| `cert_issuer` | `plugins/cert-issuer`，`extension_plugins[]` 的 `kind: cert_issuer`、`type: js` | `issue({csrPEM, domains}, ctx)`，返回叶证书在前的 PEM 链，最多 256 KiB |
| `discovery` | `plugins/discovery`，`service_discovery.catalogs[].provider: js` | `listServices(input, ctx)`、`resolve(query, ctx)`，各返回 JSON 数组字符串，最多 1 MiB |
| `config_source` | `plugins/config-source`，`extension_plugins[]` 的 `kind: config_source`、`type: js` | `snapshot(input, ctx)` 返回 JSON 对象字符串，最多 1 MiB |
| `action` | `plugins/action`，路由的 `action.type: js` | `handle(request, ctx)` 返回 `{status, contentType, body}` 的 JSON 字符串，最多 256 KiB |
| `middleware` | `plugins/middleware`，命名中间件 `type: js` | `handle(request, ctx)` 返回 `"next"` 或与 Action 相同的响应 JSON 字符串 |
| `ids` | `plugins/ids`，代理路由的 `ids.provider: js` | `evaluate({request, options}, ctx)` 返回 IDS 决策的 JSON 字符串，最多 64 KiB |
| `metrics_exporter` | `plugins/metrics-exporter`，`extension_plugins[]` 的 `kind: metrics_exporter`、`type: js` | `export(snapshot, ctx)`，无返回值 |
| `access_log_exporter` | `plugins/access-log-exporter`，`extension_plugins[]` 的 `kind: access_log_exporter`、`type: js` | `exportBatch({records}, ctx)`，无返回值 |
| `trace_exporter` | `plugins/trace-exporter`，`extension_plugins[]` 的 `kind: trace_exporter`、`type: js` | `exportBatch({records}, ctx)`，无返回值 |

- DNS、服务发现和扩展插件绑定在 `config` 中指定 `script`。用 `allowed_hosts` 授权脚本访问 HTTPS，或用 `allowed_extensions` 授权编入网关的 Go 宿主函数；可选 `proxy`、`ca_cert` 和 `timeout`（如 `45s`）用于出站传输与超时覆盖。扩展插件的自定义配置写在 `config.values`。DNS 与服务发现的自定义配置直接写在 `config` 下。脚本通过 `ctx.config` 读取实例配置。同一份 DNS 脚本若同时声明了 `dns-01`、`ddns`、`https_records`，可直接只配置一条 `type: js` 实例复用凭据；若只需要单独暴露 HTTPS 记录发布（不参与证书签发），仍使用 `type: js-https`。
- HTTP Action 的 `script` 和 `values` 直接写在 `action` 下。脚本收到 `{method, host, path, site}`，可以使用纯计算宿主函数。Go 校验并写出响应。排队和脚本执行共享 250 毫秒请求预算。脚本文件变化后最迟约 1 秒重新加载，`values` 支持密钥引用。
- Action 和中间件可用 `request_headers`、`request_query`（逗号分隔，各最多 32 个名称）把指定的请求头和查询参数交给脚本，脚本从 `request.headers`、`request.query` 读取，值均为字符串数组，合计最多 32 KiB。未列出的字段（如 Cookie）不会进入 VM。
- HTTP 中间件把 `script`、`values`、`request_headers`、`request_query` 写在命名中间件的 `config` 下，并通过 `use` 引用。脚本在认证后执行，使用同样的请求视图和时间预算。执行失败返回 503，非法响应返回 500。
- IDS 在 `ids.options` 指定脚本、请求头和查询参数白名单。脚本可以放行、直接响应，或返回投影 Header、端点筛选和限流参数。排队与执行共用 100 毫秒预算。IDS 使用独立的执行槽，不会被慢的 Action/中间件挤占；如果在预算内一直没有拿到执行槽（脚本尚未开始执行），按 `fail_policy` 处理；脚本已开始执行后超时或触发内存守卫，则始终拒绝请求。见 [JS IDS 示例](../../../../examples/ids-js/README.md)。
- DDNS 用 `ddns.domains` 指定同步域名，开启 `ddns.enabled` 并选择 `sync_a` 或 `sync_aaaa`。脚本收到 `{fqdn, zone, type, value}`，只新增或撤回该 IP，并保留同名记录的其他值。
- ECH 用 `ech.dns_provider` 引用 `js-https` 绑定。脚本收到 `{fqdn, zone, value, owned, ttl}`。`value` 为空时只撤回 `owned` 中的值。发布时发现非 LiteGate 管理的 HTTPS 值，返回 `ctx.fail("record_conflict")`。证书由独立 DNS-01 绑定或现有证书覆盖。
- 签发器用 `auto_cert.issuer` 引用绑定名称。Go 生成并持有私钥，校验返回证书与 CSR 的公钥和域名。
- `listServices` 的数组元素包含 `name`、`namespace`、`tags`。 `resolve` 收到 `serviceName`、`namespace`、`servicePort`、`portName`、`serviceTag`、`metadata`，返回包含 `id`、`address`、`port`、`healthy` 等字段的端点数组。Go 不会通过该适配器启动持续监听。
- 配置源返回 `{version, global, documents}`，至少要提供 `global` 或明确的 `documents` 数组。`global` 和每份文档的 `content` 为 YAML 文本。文档包含 `kind`、`name`、`content` 和可选的 `deleted`。LiteGate 每 30 秒拉取一次，版本应在配置变化时更新。
- 日志和追踪导出每批最多 32 条，`records` 是 JSON 字符串数组，可用 `records.map(JSON.parse)` 解析。队列满、导出失败或实例关闭时，未送达的记录可能丢弃。

### 全局限额 `js_plugins`

```yaml
js_plugins:
  dir: /etc/litegate/plugins     # 插件根目录，默认工作目录下的 plugins
  heap_growth_limit_mb: 128      # 内存守卫阈值，默认 128，最小 16
  background_timeout_seconds: 30 # 后台脚本超时秒数，默认 30，范围 5–120
  request_slots: 8               # Action/中间件并发 VM，默认 min(8, max(2, GOMAXPROCS))
  ids_slots: 8                   # IDS 并发 VM，默认同上
```

这些值在启动时生效，修改后需要重启。

## 常见配置报错与排查

1. **`has unknown action type: xxx`**（Ingress 插件为 `ingress plugin "xxx" is not compiled into this binary`，IDS 为 `ids.provider "xxx" is not registered`）
   - **原因**：YAML 中引用的插件名称未成功编入当前二进制，或者拼写大小写不一致。
   - **排查**：运行 `litegate plugins list` 查看当前二进制支持的插件名称；检查 `cmd/litegate/plugins.go` 或 `litegate build` 参数。
2. **`unsupported plugin manifest kind "xxx"`**
   - **原因**：插件注册 Manifest 时填写的 Kind 类型不合法。合法的 Kind 包括：`action`、`middleware`、`load_balancer`、`kv`、`dns`、`ids`、`discovery`、`ingress`、`template_func`、`stream`、`response_filter`、`access_log_exporter`、`trace_exporter`、`metrics_exporter`、`cert_issuer`、`upstream_transport`、`config_source`。
3. **加载期校验错误：`config validation failed`**
   - **原因**：插件的 `Validate` 函数检测到了必填项缺失、数值越界或不合法配置。请检查终端打印的具体报错定位修正 YAML。
