# Plugin Usage and Configuration Reference

Plugins compiled into LiteGate are used **exactly like built-in features**. Declare the plugin name in the global `config.yaml` or in `sites/*.yaml`, and the configuration loader recognizes it, parses it and runs pure configuration validation.

---

## Quick reference

| Extension point | Where it is configured | Key fields |
| :--- | :--- | :--- |
| **Action** | Route definitions in `sites/*.yaml` | `action.type: "<plugin_name>"`, with private parameters inline |
| **Middleware** | Site or route in `sites/*.yaml` | `middlewares: { <instance>: { type: "<plugin_name>", config: {...} } }`, referenced from the site or a route with `use: [<instance>]` |
| **LoadBalancer** | Route definitions in `sites/*.yaml` | `action.lb_policy: "<plugin_name>"` |
| **KV Provider** | Route definitions in `sites/*.yaml` | `action.kv_provider: "<plugin_name>"`, `action.kv_key: "..."` |
| **Ingress** | Global `config.yaml` | `ingress_plugins: [{ name: "...", type: "<plugin_name>", ... }]` |
| **Discovery** | Global `config.yaml` | `service_discovery.catalogs: [{ provider: "<plugin_name>", ... }]` |
| **DNS Provider** | Global `config.yaml` | `auto_cert.dns_providers: [{ name, type: "<plugin_name>", domains, config, ddns }]` |
| **IDS Provider** | Site or route in `sites/*.yaml` | `ids: { provider: "<plugin_name>", options: {...} }` |
| **Template Func** | HTML template sources | Call the registered function by name, such as `{{ maskPhone .User.Phone }}` |
| **Extension plugins** (Stream, Response Filter, exporters, cert issuer, upstream transport, config source) | Global `config.yaml` | `extension_plugins: [{ kind, name, type, config }]`, see section 8 |

---

## 1. Action plugins

Action plugins terminate the request and produce the response. Reference the plugin name with `action.type` in a route; other non-core fields are passed to the plugin's `ActionConfig` as private parameters:

```yaml
# sites/api-site.yaml
site: api.example.com

routes:
  # Case A: the NATS Action plugin compiled in by default
  - name: publish-order-event
    match:
      path: /v1/events/order
      method: [POST]
    action:
      type: nats                     # registered plugin name
      mode: jetstream_publish        # plugin-private parameters
      connection: default            # connections are defined in the plugin config file under plugins.nats.connections
      subject: orders.created

  # Case B: a custom AI gateway proxy plugin
  - name: llm-chat-proxy
    match:
      path_prefix: /v1/chat/completions
    action:
      type: llm_proxy                # custom Action plugin name
      model: "gpt-4o"
      token_budget_per_min: 100000
      upstream_endpoint: "https://api.openai.com"
```

For all NATS Action fields see the [NATS capability matrix](../../nats_capability_matrix.md).

> [!TIP]
> Action plugins should provide a `Validate` function. A missing required field or a wrong type in YAML is then rejected by `litegate -t` or at hot reload, instead of surfacing only when a request arrives.

---

## 2. Middleware plugins

Middleware plugins process the HTTP request chain. Define named middleware at site level, then reference them from the site or individual routes with `use`; a definition alone is not applied to every route:

```yaml
# sites/app.yaml
site: app.example.com

# 1. Site-level middleware definitions (for routes to reference)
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
    # 2. Route-level middleware (only for this route)
    use: [enterprise_trace, finance_auth]
    proxy: ["10.0.10.50:8080"]
```

Middleware are inserted into the pipeline by the Descriptor the plugin declared at registration (Phase such as `Security`, `TrafficControl`, `RequestTransform`, plus Order); their order in YAML doesn't decide runtime order. See [Middleware pipeline](../05-middleware/pipeline.md).

---

## 3. Ingress plugins

Ingress plugins work at the shared-port entrypoint layer and can take over connections and requests **before site domain routing and URL normalization**. Typical uses are HTTP CONNECT forward proxies and special protocol multiplexing.

Declare them in the global `config.yaml`:

```yaml
# config.yaml
entrypoints:
  web:
    address: ":80"
  websecure:
    address: ":443"

ingress_plugins:
  - name: enterprise-forward-proxy
    type: forward_proxy            # plugin type (e.g. LiteGate's built-in forward proxy)
    entrypoints: [websecure]       # bound to these entrypoints
    config:
      probe_resistance: true       # anti-probing protection
      allowed_ports: [80, 443, 8443]
      allowed_destinations:
        - "*.internal.corp"
        - "api.github.com"
      username: ops_user
      password_env: LITEGATE_PROXY_PASSWORD  # proxy password from an environment variable
```

---

## 4. Discovery providers

If your services are registered in Nacos, Eureka, Zookeeper or an in-house CMDB, write a Discovery plugin and mount it under `service_discovery.catalogs` in `config.yaml`:

```yaml
# config.yaml
service_discovery:
  catalogs:
    - name: nacos-prod
      enabled: true
      provider: custom_nacos       # registered Discovery name
      config:
        sync_interval: "15s"       # polling interval implemented and parsed by the plugin
        server_addr: "10.0.1.10:8848"
        namespace_id: "production"
        group: "DEFAULT_GROUP"
```

Once mounted, LiteGate's dynamic routing and upstream health pools consume the discovered services and endpoints just as with the native Consul/Litemesh support.

---

## 5. DNS provider plugins (certificate DNS-01 and DDNS)

DNS provider plugins are referenced by `type` in `auto_cert.dns_providers`; `domains` decides which domains they handle. With `ddns` enabled on the same entry, the same plugin also handles DDNS synchronization (the plugin must declare the matching capability):

```yaml
# config.yaml
auto_cert:
  enabled: true
  email: "admin@example.com"
  dns_providers:
    - name: internal-dns
      type: my_internal_dns        # registered DNS provider name
      enabled: true
      domains: ["*.office.corp", "office.corp"]
      config:
        api_key: "env://INTERNAL_DNS_API_KEY"
        nameserver: "192.168.1.1"
      ddns:
        enabled: true
        sync_a: true
```

For developing and building DNS plugins see the [DNS provider plugin development guide](../../dns-provider-plugin-guide.md); for DDNS fields see [DDNS](../06-certificates/ddns.md).

---

## 6. IDS provider plugins

IDS plugins run a unified security decision after route matching and before the Action (enterprise signature checks, risk scoring, canary routing labels, ...):

```yaml
# sites/payment.yaml
site: payment.example.com

routes:
  - name: charge
    match:
      path: /v1/charge
    proxy: ["payment-backend:8080"]
    ids:
      provider: openapi-md5      # registered IDS name
      fail_policy: deny          # failure policy: deny (block) or allow (degrade and pass)
      options:
        secret_ref: orders       # the secret lives in plugin config providers.openapi-md5.secrets
        max_clock_skew: 5m
```

---

## 7. LoadBalancer and KV provider plugins

### A. LoadBalancer algorithms
```yaml
site: api.example.com
routes:
  - name: dynamic-lb-route
    match:
      path_prefix: /api
    action:
      type: proxy
      service_name: order-service
      lb_policy: least_latency   # registered custom LoadBalancer plugin name
```

### B. KV provider dynamic content
```yaml
site: www.example.com
routes:
  - name: dynamic-template-page
    match:
      path: /dashboard
    action:
      type: template
      kv_provider: redis_kv        # registered KV provider plugin name
      kv_key: "cms:pages:dashboard.html"
```

---

## 8. Global extension plugin bindings (extension_plugins)

LiteGate binds extension instances through one `extension_plugins` array in the global `config.yaml`. There are 8 `kind`s: `stream` (including Stream Filter and UDP Datagram), `response_filter`, `access_log_exporter`, `trace_exporter`, `metrics_exporter`, `cert_issuer`, `upstream_transport` and `config_source`. Adding, removing or changing a `config_source` requires a process restart; the others follow configuration reloads. The example shows several of them:

```yaml
# config.yaml
extension_plugins:
  # 1. L4 TCP/UDP transport plugin
  - kind: stream
    name: redis_guard
    type: redis_readonly          # registered plugin name (RegisterStream)
    config:
      allowed_commands: [GET, MGET, PING]

  # 2. Response stream / body transform (masking, injection)
  - kind: response_filter
    name: pii_masker
    type: pii_filter              # registered plugin name (RegisterResponseFilter)
    config:
      mask_idcard: true

  # 3. Asynchronous log/trace export (to Kafka/Loki/OTLP)
  - kind: access_log_exporter
    name: kafka_audit
    type: kafka_producer          # registered plugin name (RegisterAccessLogExporter)
    config:
      brokers: ["10.0.0.1:9092"]
      topic: "gateway-access-log"

  # 4. Private CA issuance (Vault / private PKI)
  - kind: cert_issuer
    name: internal_vault
    type: vault_ca                # registered plugin name (RegisterCertIssuer)
    config:
      vault_addr: "https://vault.internal:8200"

  # 5. Custom upstream transport (mutual TLS / connection pools)
  - kind: upstream_transport
    name: enterprise_mtls
    type: mtls_transport          # registered plugin name (RegisterUpstreamTransport)
    config:
      client_cert: "/certs/client.pem"
      client_key: "/certs/client.key"
```

### Referencing extensions from routes and Streams

```yaml
# sites/secure-api.yaml
# 1. A site route referencing a Response Filter and an Upstream Transport:
site: api.example.com
routes:
  - name: secure-api
    match: { path_prefix: /api/ }
    action:
      type: proxy
      upstream: ["internal-service:8080"]
      upstream_transport: enterprise_mtls  # name from extension_plugins
      response_filters: [pii_masker]       # name from extension_plugins
```

**L4 Stream configuration**:

```yaml
# streams/redis-proxy.yaml
# 2. An L4 Stream referencing a Stream plugin:
name: redis-proxy
port: 6379
protocol: tcp
plugin_handler: redis_guard                # name from extension_plugins
# plugin_filters: [conn_audit]             # optional: Stream Filters, run before the handler
```

**Global certificate configuration**:

```yaml
# config.yaml
# 3. Auto cert issued through a private CA:
auto_cert:
  issuer: internal_vault                   # name from extension_plugins
```

---

## JavaScript plugins

To write your first DNS-01 script, see the [JavaScript plugin development guide](js-development.md).

Scripts declare their interface with `definePlugin({name, apiVersion: 1, capabilities})`; `name` matches the filename. The directories below live under the plugin root: `plugins` in LiteGate's process working directory by default, or the absolute path in the global `js_plugins.dir` (recommended when the working directory is not fixed, for example under systemd). Run `litegate plugins validate-js --capability <capability> <file.js>` before deploying; it checks the declaration and that the functions exist, while the owning module performs the real calls.

**Directory rule**: `plugins/<capability>`, with underscores in the capability name written as hyphens. `dns-01`, `ddns` and `https_records` share `plugins/dns`, so one script can implement all three. The earlier directory names `actions`, `metrics`, `access-log` and `trace` still work and log a hint to move; when both directories hold a script of the same name, the current directory wins.

**Installing**: copy the `.js` file into its directory; no command is required. `litegate plugins add --capability <capability> <file.js>` validates first, copies atomically and prints the sha256. `litegate plugins list-js` lists the scripts in every directory with version, validation result and what is running; the Dashboard plugin page shows the same under each JavaScript card.

**When changes take effect (the same for every capability)**:

- A changed script is noticed within about a second and validated in the background (syntax, `definePlugin`, required functions, sha256 pin); once it passes, it replaces the running version. Until then requests keep the previous version, and validation never spends a request's time budget.
- A change that fails validation is not used: the previous version keeps running, and the error is logged and shown by `list-js` and the Dashboard. A script that never loaded successfully returns the error.
- Binding settings (which script, `sha256`, `allowed_hosts`, `values` and so on) follow configuration reloads. The global `js_plugins` limits and adding or removing a `config_source` binding require a restart.

**Content pin (optional)**: set `sha256: <64 hex digits>` in a binding and content with any other hash never runs; a running pinned version keeps running. Recommended in production, so an accidental or malicious edit of the plugin directory cannot change traffic immediately. `sha256` sits next to `script`: under `config` for DNS, discovery and extension bindings, under `action` for HTTP actions, under the middleware's `config`, and in `ids.options` for IDS.

**Self-description (optional)**: `definePlugin` may also declare `version` (up to 64 bytes) and `description` (up to 512 bytes), both single-line strings, shown by `list-js` and the Dashboard so you can tell which version is running.

| Capability | Script directory and configuration entry | Functions and results |
| --- | --- | --- |
| `dns-01` | `plugins/dns`, `auto_cert.dns_providers[].type: js` | `present(record, ctx)` and `cleanup(record, ctx)`, no result |
| `ddns` | `plugins/dns`, `auto_cert.dns_providers[].type: js` or `js-ddns` | `sync(record, ctx)` and `remove(record, ctx)`, no result |
| `https_records` | `plugins/dns`, `auto_cert.dns_providers[].type: js` or `js-https` | `publish(record, ctx)`, no result |
| `cert_issuer` | `plugins/cert-issuer`, `extension_plugins[]` with `kind: cert_issuer`, `type: js` | `issue({csrPEM, domains}, ctx)` returns a leaf-first PEM chain, at most 256 KiB |
| `discovery` | `plugins/discovery`, `service_discovery.catalogs[].provider: js` | `listServices(input, ctx)` and `resolve(query, ctx)` each return a JSON array string, at most 1 MiB |
| `config_source` | `plugins/config-source`, `extension_plugins[]` with `kind: config_source`, `type: js` | `snapshot(input, ctx)` returns a JSON object string, at most 1 MiB |
| `action` | `plugins/action`, route `action.type: js` | `handle(request, ctx)` returns a JSON string `{status, contentType, body}`, at most 256 KiB |
| `middleware` | `plugins/middleware`, named middleware `type: js` | `handle(request, ctx)` returns `"next"` or the same response JSON as an action |
| `ids` | `plugins/ids`, proxy route `ids.provider: js` | `evaluate({request, options}, ctx)` returns an IDS decision JSON string, at most 64 KiB |
| `metrics_exporter` | `plugins/metrics-exporter`, `extension_plugins[]` with `kind: metrics_exporter`, `type: js` | `export(snapshot, ctx)`, no result |
| `access_log_exporter` | `plugins/access-log-exporter`, `extension_plugins[]` with `kind: access_log_exporter`, `type: js` | `exportBatch({records}, ctx)`, no result |
| `trace_exporter` | `plugins/trace-exporter`, `extension_plugins[]` with `kind: trace_exporter`, `type: js` | `exportBatch({records}, ctx)`, no result |

- DNS, discovery and extension bindings name the `script` in `config`. Grant HTTPS access with `allowed_hosts`, or Go host functions compiled into the gateway with `allowed_extensions`; optional `proxy`, `ca_cert`, and `timeout` (e.g. `45s`) configure outbound transport and override the background call deadline. Extension plugins put custom settings in `config.values`; DNS and discovery put them directly under `config`. Scripts read the instance settings from `ctx.config`. A single `type: js` DNS binding can serve `dns-01`, `ddns`, and `https_records` together when the script declares them, avoiding duplicate credential blocks; use `type: js-https` when you only want HTTPS record publication without certificate issuance.
- HTTP actions put `script` and `values` directly under `action`. The script receives `{method, host, path, site}` and can use the pure-computation host functions; Go validates and writes the response. Queueing and execution share a 250 ms request budget. A changed script file is picked up within about a second; `values` accept secret references.
- Actions and middleware can pass chosen request headers and query parameters to the script with `request_headers` and `request_query` (comma-separated, up to 32 names each). The script reads them from `request.headers` and `request.query`; values are string arrays, 32 KiB in total. Fields not listed (such as Cookie) never enter the VM.
- HTTP middleware puts `script`, `values`, `request_headers` and `request_query` under the named middleware's `config` and is referenced with `use`. It runs after authentication with the same request view and budget. A failure returns 503 and an invalid response 500.
- IDS names the script and the request header and query allowlists in `ids.options`. The script can forward, respond directly, or return projected headers, endpoint selection and rate-limit parameters. Queueing and execution share a 100 ms budget. IDS has its own run slots, so slow actions or middleware cannot crowd it out. A call that gets no slot within its budget (before any script code ran) follows `fail_policy`; a timeout or memory-guard cancellation after the script started always rejects the request. See the [JS IDS example](../../../../examples/ids-js/README.md).
- DDNS lists the synchronized names in `ddns.domains`, enables `ddns.enabled` and picks `sync_a` or `sync_aaaa`. The script receives `{fqdn, zone, type, value}` and adds or withdraws only that address, keeping other values of the same name.
- ECH references a `js-https` binding with `ech.dns_provider`. The script receives `{fqdn, zone, value, owned, ttl}`; an empty `value` withdraws only the values in `owned`. If publishing finds HTTPS values LiteGate does not manage, return `ctx.fail("record_conflict")`. Certificates come from a separate DNS-01 binding or existing certificates.
- Issuers are referenced by binding name from `auto_cert.issuer`. Go generates and keeps the private key and checks that the returned certificate matches the CSR's public key and names.
- `listServices` array elements carry `name`, `namespace` and `tags`. `resolve` receives `serviceName`, `namespace`, `servicePort`, `portName`, `serviceTag` and `metadata`, and returns an endpoint array with `id`, `address`, `port`, `healthy` and similar fields. This adapter never starts a long-running watch.
- Configuration sources return `{version, global, documents}` with at least `global` or an explicit `documents` array. `global` and each document's `content` are YAML text; documents have `kind`, `name`, `content` and optional `deleted`. LiteGate polls every 30 seconds; change `version` whenever the configuration changes.
- Log and trace exporters receive batches of up to 32 records; `records` is an array of JSON strings, parse them with `records.map(JSON.parse)`. Undelivered records may be dropped when the queue is full, an export fails or the instance shuts down.

### Process-wide limits: `js_plugins`

```yaml
js_plugins:
  dir: /etc/litegate/plugins     # plugin root; default: plugins under the working directory
  heap_growth_limit_mb: 128      # memory guard threshold; default 128, minimum 16
  background_timeout_seconds: 30 # background call timeout in seconds; default 30, range 5–120
  request_slots: 8               # concurrent action/middleware VMs; default min(8, max(2, GOMAXPROCS))
  ids_slots: 8                   # concurrent IDS VMs; same default
```

These values apply at startup; restart after changing them.

## Common configuration errors

1. **`has unknown action type: xxx`** (for Ingress plugins `ingress plugin "xxx" is not compiled into this binary`, for IDS `ids.provider "xxx" is not registered`)
   - **Cause**: the plugin name referenced in YAML isn't compiled into this binary, or the spelling/case differs.
   - **Check**: run `litegate plugins list` to see supported names; check `cmd/litegate/plugins.go` or your `litegate build` options.
2. **`unsupported plugin manifest kind "xxx"`**
   - **Cause**: the Kind in the plugin's Manifest is invalid. Valid kinds: `action`, `middleware`, `load_balancer`, `kv`, `dns`, `ids`, `discovery`, `ingress`, `template_func`, `stream`, `response_filter`, `access_log_exporter`, `trace_exporter`, `metrics_exporter`, `cert_issuer`, `upstream_transport`, `config_source`.
3. **Load-time validation error: `config validation failed`**
   - **Cause**: the plugin's `Validate` found a missing required field, an out-of-range value or invalid configuration. Fix the YAML from the specific error printed in the terminal.
