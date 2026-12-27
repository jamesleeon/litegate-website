# Named Services and Configuration Layers

This page covers `services` / `transports` in site configuration, and where a capability belongs: a route, a middleware or a Service. The last section lists what to check when upgrading from an older version.

---

## 1. Four Questions, Four Places

A request passing through the gateway raises four questions. Each has a fixed place in the configuration:

| Question | Where it is configured | Typical content |
|---|---|---|
| **Where does it go?** | Route `routes[].match`, `priority` | Host, path, method and header matching |
| **What happens on the way in and out?** | Middleware `middlewares` (or inline action fields) | CORS, authentication, rate limiting, WAF, rewrite, compression, caching |
| **How is the backend reached?** | **Service** `services` | Discovery, load balancing, timeouts, retries, circuit breaking, health checks, upstream TLS |
| **Who produces the response?** | Action `type` | proxy, serve, template, respond, redirect … |

To decide where a setting belongs, ask whether it needs to know the backend:

*   **It does not need the backend** and would work in front of serve or template too: it is middleware. Examples: CORS, rate limiting, compression.
*   **It acts while picking an instance, sending the request and judging the result**: it is a Service setting. A retry tries another instance; a circuit breaker records failures of a specific instance.

---

## 2. Minimal Example

Before: each route repeats the upstream settings.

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

Now: define "how to reach the backend" once and reference it by name.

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

Both forms behave the same, and the old form keeps working. Routes referencing the same Service share health and circuit-breaker state; a discovery-based Service also shares one load balancer, while static `to` addresses keep a round-robin position per route.

---

## 3. `services` Fields

Except for YAML-only static addresses and DNS resolver references, every field maps one to one to the service discovery tags `litegate.http.services.<name>.*`, and so do the validation rules. A Service means the same thing whether it is declared in site YAML or in service tags; only the spelling differs. YAML uses the canonical names (`lb`, `health`, `circuit_breaker`, `max_requests`, ...), while tags keep the compact spelling (`loadbalancer`, `healthcheck`, `circuitbreaker`, `maxrequests`, ...). The table below lists both.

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

| YAML key (canonical) | Service tag | Meaning |
|---|---|---|
| `discovery.name` | `discovery.name` | Service name in discovery. Mutually exclusive with `to` |
| `discovery.selector.match.<key>` | same | Hard boundary: only instances whose metadata has this value |
| `discovery.selector.meta.<key>` | same | Soft preference: preferred instances, falling back to the whole hard-boundary set |
| `to` | — (YAML only) | Static backend addresses (`http://`, `https://`, `unix://`, and in-process Connect HTTP upstreams `connect://<hostname>`; see [Connect CLI HTTP §5](../09-advanced/connect-cli-http.md#5-internal-only-mode-and-failover)). Mutually exclusive with `discovery.name`; cannot be combined with `selector` |
| `host` | `host` | Overrides the outbound HTTP `Host` header for a leaf Service (supports placeholders such as `{upstream.host}`); disallowed on `weighted`/`failover` group services and `connect://` leaves, and overridden by route-level `request_headers.Host` with a validation warning |
| `resolver` | — (YAML only) | Reference a global named DNS resolver; see [Upstream DNS](upstream-dns.md) |
| `timeout` | `timeout` | End-to-end timeout of one request, e.g. `30s`, `500ms` |
| `lb.strategy` (shorthand `lb: least_conn`) | `loadbalancer.strategy` | `round_robin`, `weighted`, `weighted_round_robin`, `least_conn`, `p2c`, `ip_hash`, `cookie` or a plugin strategy |
| `lb.server.port` | `loadbalancer.server.port` | Overrides the instance port |
| `lb.server.scheme` | `loadbalancer.server.scheme` | `http`, `https`, `h2c`, `grpc`, `grpcs` |
| `lb.servers_transport` | `loadbalancer.serverstransport` | Referenced ServersTransport |
| `health.path` / `health.interval` (shorthand `health: /health`) | `healthcheck.path` / `healthcheck.interval` | Active health check |
| `retry.attempts` | `retry.attempts` | Number of retries after a failure |
| `circuit_breaker.enabled` / `timeout` / `max_requests` / `trip_threshold` | `circuitbreaker.enabled` / `timeout` / `maxrequests` / `tripthreshold` | Circuit breaker: on/off, open duration in seconds, half-open requests, consecutive failures that trip it |
| `circuit_breaker.strategy` / `window_seconds` / `minimum_requests` / `failure_ratio` | `circuitbreaker.strategy` / `window` / `minimumrequests` / `failureratio` | Sliding-window failure-rate policy; see [circuit breaking](../09-advanced/circuit-breaker.md) |
| `circuit_breaker.slow_threshold_ms` | `circuitbreaker.slowthresholdms` | Slow-call threshold in milliseconds, default 0 (disabled), range 0–3600000; calls strictly above it also count as breaker failures |

For a leaf service, `lb.sticky.cookie` (tag `loadbalancer.sticky.cookie`) can be combined with an explicit strategy such as `least_conn`, `p2c`, or `weighted_round_robin`. The strategy assigns new sessions; a valid cookie keeps the selected backend without being reissued on every response. Gateway replicas must share the same 32-byte hex `sticky_key` to read each other's cookies.

The compact tag spellings (such as `loadbalancer` and `maxrequests`) still work in YAML, but validation suggests the canonical name; `litegate fmt --write site.yaml` rewrites them in one pass without touching layout or comments. Service tags are unaffected and keep the compact spelling.

### Static upstreams with sliding-window breaking (no registry required)

YAML `services` defines local upstreams and does not require service registration. Use `to` directly with the sliding-window policy:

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

Statistics are per address; choose either `to` or `discovery`. Request timeout `timeout: 5s` differs from open-state duration `circuit_breaker.timeout: 30`. See [circuit breaking](../09-advanced/circuit-breaker.md) for details.

### Isolating slow upstreams by latency

Add `slow_threshold_ms: 500` to the `circuit_breaker` above to count calls exceeding 500ms as breaker failures, including HTTP 200 responses. Each instance needs at least 20 effective completed calls in the last 30 seconds. When the combined fraction of failed or slow calls reaches 50%, requests to that instance are blocked for 30 seconds. Each call counts once, and the response that triggers opening is still returned to the client.

After cooldown, half-open probes must succeed within the latency threshold to restore traffic; a slow probe reopens the circuit. Add Service `retry: {attempts: 1}` to try another upstream after a fast breaker rejection. When all upstreams are unavailable and the final error is a breaker rejection, the response is 503.

The threshold measures HTTP RoundTrip through response headers, excludes body reads, and does not interrupt a request. Service `timeout` still controls individual request timeouts. Both static `to` and `discovery` support it; `consecutive` also counts slow calls toward the failure streak. See [latency-based circuit breaking](../09-advanced/circuit-breaker.md#latency-based-circuit-breaking) for a full example and cancellation handling.

## 4. `transports` Fields

```yaml
site: example.com
transports:
  mesh:
    tls:
      enabled: true # TLS to the upstream; scheme defaults to https when the Service sets none
      client_certificate: litemesh # mutual TLS with the Litemesh identity
      insecure_skip_verify: false # skip upstream certificate checks; not allowed with client_certificate
respond: Hello, LiteGate!
```

---

## 5. Reference Rules

*   The Service referenced by V2 route `service` (or compatibility `action.service`) must be defined in the same site's `services`; otherwise loading fails.
*   Use `service: name` directly in v2. When using an advanced `action` block, specify `type: proxy` explicitly.
*   **A route's backend has exactly one source of configuration.** A route that references a `service` cannot also set these upstream fields inline: `host`, `resolver`, `service_name`, `upstream`, `lb_policy`, `timeout`, `retry`, `circuit_breaker`, `health_check`, `route_selector`, `route_meta`, `service_port`, `proto`, `insecure_skip_verify`, `mtls`. Loading fails otherwise.
*   In V2, governance fields such as `strip_prefix` and `request_headers` go directly on the path route; reference named middleware with `use`:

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

## 6. Which Form to Use

| Situation | Recommendation |
|---|---|
| One backend used by one route | Inline or Service, either works |
| Several routes point at the same backend | Use a Service: defined once, state shared |
| Retries, circuit breaking, health checks, upstream TLS | Use a Service: these are all about reaching the backend |
| Services registered in Consul / LiteMesh with tags | Keep using tags; a tag Service and a YAML Service are the same model |

### Named middleware and inline fields

These named middleware types are fully equivalent to their inline action fields and run at the same position. Pick either depending on whether you want to reuse them:

| Named middleware type | Equivalent inline field |
|---|---|
| `rewrite` | `action.rewrite` |
| `compress` | `action.compress` |
| `remote_auth` | `action.remote_auth` |

These two middleware types are **deprecated**. They still work and log a warning once at load time. Use a Service instead:

| Deprecated | Use instead |
|---|---|
| `retry` middleware | `services.<name>.retry.attempts` |
| `circuit_breaker` middleware | `services.<name>.circuit_breaker.*` |

A capability cannot be configured twice, once as named middleware and once inline; loading fails.

---

## 7. Inspecting the Effective Pipeline

You can look up which steps a route runs and in what order instead of inferring it:

*   **Dashboard API**: `GET /api/routing/pipeline?site=<domain>&route=<route name>` returns the steps from outer to inner, with their source (inline / named) and phase.
*   **MCP**: the `Effective Pipeline` in the output of the `lookup_route` tool.

The pipeline and the running handler chain come from the same compilation, so they always agree.

---

## 8. Upgrading from an Older Version

**Replacing the binary is enough: existing site configurations, service tags and Kubernetes resources need no changes.** Check the following before upgrading.

### 8.1 Changes that may require configuration updates

**CORS security fixes** (see [CORS](../05-middleware/cors.md)):

*   `cors.enabled: true` no longer turns on credentials (cookies) implicitly. If you relied on it, list the origins explicitly and set `allow_credentials: true`.
*   `allowed_origins: "*"` (or `enabled: true` without origins) together with `allow_credentials: true` now **fails to load**. List the trusted origins instead.
*   Only an `OPTIONS` request carrying `Access-Control-Request-Method` is answered as a preflight; other `OPTIONS` requests (e.g. WebDAV) reach the action.
*   Once CORS is configured on a route, `Access-Control-*` headers returned by the backend are replaced by the gateway's policy.

**A `service:` key on a proxy action**: a stray `service:` key on a proxy action used to be ignored; it now references a Service and fails to load if none is defined. On other action types (including plugins) `service:` is still passed through as a plugin parameter.

### 8.2 Display-only changes

*   **The pipeline shows positions more accurately.** Named `rewrite`, `compress`, `remote_auth`, `retry` and `circuit_breaker` now appear where they actually run. They used to be listed elsewhere; the execution order itself has not changed.
*   **Chains may be expanded in a route's middleware list.** If a route references one of the types above (including through a chain), the Dashboard shows that route's middleware list with the chain expanded to its members.
*   **Key order in site YAML generated by MCP changes**; the content does not.

### 8.3 Upgrade checklist

1.  Search site configurations for `allow_credentials: true` and make sure the matching `allowed_origins` is an explicit list.
2.  Find routes that relied on `cors.enabled: true` to carry cookies and add origins plus `allow_credentials: true`.
3.  Make sure no proxy action carries a leftover `service:` key.
4.  (Optional) Consolidate repeated upstream settings into `services`, and move `retry` / `circuit_breaker` middleware into Service settings.
5.  After starting, check the log for deprecation warnings and spot-check key routes with `/api/routing/pipeline`.

---

## Further Reading

- [Site Configuration Reference](site-config.md)
- [Service Tag Reference](tag-reference.md)
- [CORS](../05-middleware/cors.md)

## Default request and response headers

`request_headers` and `response_headers` accept `"?Header-Name": value`: set the default only when the field is absent. An existing empty value counts as present, and field names ignore case. Response defaults are evaluated when final headers commit, preserving upstream values without applying early to informational responses such as 100/103.

```yaml
site: example.com
request_headers:
  "?X-Environment": production
response_headers:
  "?Cache-Control": public, max-age=300
  "?X-Frame-Options": SAMEORIGIN
proxy: localhost:8080
```

Conflicting `Name`, `?Name` and `-Name` operations within one mapping are rejected. Routes override site settings by the underlying field name, including delete and default operations; local snippet overrides follow the same rule. Named headers middleware also accepts `request.?Name` and `response.?Name`. Response operations commit from inner to outer through the existing middleware chain; operations across separate middleware instances retain that order.

## HTTP health-check assertions

Service `health.status` specifies an exact expected HTTP status. `health.body` specifies a required literal substring, not a regular expression. If both are configured, both must match. An omitted status preserves the existing 200–399 success range. An omitted or empty body disables body checking.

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

Assertions apply only to HTTP/HTTPS probes; TCP/gRPC configurations are rejected. Assertions do not implicitly enable a disabled probe: existing path/enabled rules still apply. Responses are limited to 64 KiB; read errors, oversized bodies and timeouts fail the probe. The timeout covers headers and body reads. Redirects retain existing client behavior; assertions test the final response. Different assertion policies use separate health state and retain existing success/failure thresholds. Service tags also support `healthcheck.status` and `healthcheck.body`; generic proxy actions use `health_check.status/body`.

## V2 canary, failover and shadow traffic

A named service selects exactly one backend kind: `to`, `discovery`, `weighted`, or `failover`. Composite services retain each child's backend pool and health policy.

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

- `weighted` selects among healthy child services by weight, independently of replica counts. Weights are positive integers; the ratio is a long-run proportion, not a guarantee for each batch. An encrypted sticky cookie pins subsequent requests to the chosen child; an unavailable child causes reselection. Cookie options also include `ttl` (seconds), `secure`, `samesite`, `path`, and `domain`. V2 accepts `http_only`/`httponly` and `same_site`/`samesite`.
- `failover` chooses the backup immediately when the primary has no healthy endpoint. Failures after sending a request require the root retry policy and remain subject to method/body replay safety, retry budgets and timeouts. Enable health checks on leaf services for proactive detection.
- Configure timeout and retry only on the composition root. Child references must exist and cannot form cycles. Compositions currently support HTTP/HTTPS; leaf-level sticky cookies remain unsupported. Discovery leaves must specify their provider explicitly.
- `retry.initial_interval` sets the first wait; subsequent waits are capped at twice that interval. Zero disables waiting; omission preserves the existing jitter backoff. V2 also accepts `initialInterval` and `initialinterval`; service tags use `retry.initialinterval`. Cancellation interrupts waits.

`mirror.service` references a service in the same site's `services` map, including discovery and composite services, and uses its own load balancing, health and transport policies. Alternatively use `mirror.target` for a URL; exactly one is required. `percent` is 0–100, defaults to 100, and zero disables dispatch. The existing discovery-specific action `mirror.service_name` remains available separately.

Mirrors run after authentication, ignore shadow responses/errors, and use a separate deadline of at most five seconds. Request-body capture is bounded at 4 MiB and shares the body-buffer budget; oversized/unbufferable requests or a full worker pool skip the shadow copy. The primary request continues normally. Named middleware uses the same capability:

```yaml
middlewares:
  shadow_copy:
    type: mirror
    config: {service: shadow, percent: 10}
use: shadow_copy
```

The reference is site-local; catalog and central middleware definitions use `target`. The full runnable configuration is in `examples/traefik-services/site.yaml` (supply the listed backends).
