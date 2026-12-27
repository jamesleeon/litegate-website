# Proxy Action (Reverse Proxy)

The `proxy` action is the most critical component of LiteGate, responsible for forwarding inbound traffic downstream to backend upstream instances. It integrates seamlessly with static declarations and dynamic discovery providers, offering robust load balancing, streaming, and high-availability operations.

---

## 1. Basic Configuration (Static Upstreams)

Designed for scenarios where backend server IPs are fixed and declared directly inside the site configuration.

```yaml
site: example.com
action:
  type: proxy
  upstream:
    - "10.0.0.5:8080"
    - "10.0.0.6:8080"
  lb_policy: round_robin # Balancing policies: round_robin, ip_hash, weighted_round_robin, p2c (Power of Two Choices)
```

### Load-balancing behavior

- `ip_hash` uses rendezvous hashing over the client IP and each endpoint's service name, ID, address and port. Endpoint order does not affect affinity. If a node becomes unhealthy or disappears from discovery, only clients assigned to that node move; recovery restores their original mapping. Gateways need the same endpoint identities and health view for matching results.
- `p2c` compares two candidates by in-flight requests, then EWMA response-header latency. HTTP samples are recorded once per upstream attempt when response headers arrive, before response filters, body transfer or downstream writes. Downloads and SSE lifetime do not inflate this latency; active counts still cover the full response/tunnel lifetime.
- `least_conn` compares raw in-flight counts and chooses uniformly among ties. It does not divide by `weight`; use `weighted` / `weighted_round_robin` for weighted traffic distribution.
- Fast failures can leave an endpoint with a low active count. Neither `p2c` nor `least_conn` replaces health checking. Connection failures already feed passive health checking with default thresholds; configure `passive_failure_status: [500, 502, 503, 504]` on the route (`site:` format, next to `service` / `proxy`) or on the proxy action (legacy format) if those responses should also count as failures, and tune global [`passive_health`](../03-configuration/global-config.md). Before ejection, a failing node can still receive traffic.

### HTTP upstreams over Unix sockets

An ordinary HTTP backend may listen only on a Unix socket. Clients can still
use HTTPS, HTTP/2, or HTTP/3 to LiteGate; the backend hop uses HTTP/1.1:

```yaml
site: app.localhost
routes:
  - match: {path_prefix: /}
    proxy: ["unix:///run/apps/app.sock"]
```

A wildcard site can safely map the request Host to a socket in one directory:

```yaml
site: "*.localhost"
routes:
  - match: {path_prefix: /}
    proxy: ["unix:///run/apps/{host}.sock"]
```

For example, `foo.localhost` selects `/run/apps/foo.localhost.sock`. `{host}`
may occur once and only in the filename. Request hosts must be valid ASCII DNS
names—not IP addresses or paths—and the expanded path must remain in the
configured directory and fit the 107-byte socket-path limit. Unix HTTP
upstreams support ordinary requests and Upgrade/WebSocket traffic, but not
upstream TLS, HTTP/2, or active health checks yet. Dynamic templates are
rejected on catch-all sites such as `*` and `0.0.0.0`; use an explicit or
wildcard site domain to bound the selectable Hosts. Keep only sockets exposed
by that site in the directory; socket and parent-directory permissions remain
the final security boundary. `action.host` changes only the HTTP Host header
sent upstream—the socket path is always selected from the original request Host.

### In-process Connect HTTP upstreams (`connect://`)

A Cloud site can also route static upstreams directly in-process to an HTTP tunnel published by a Connect peer, avoiding local port-443 hairpinning:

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

Constraints and behavior:

- Addresses must use an exact DNS hostname (`connect://<hostname>`) with no wildcard, IP literal, port, path, query, or credentials; static site configuration only (not allowed from dynamic discovery sources).
- Requires `connect.server.enabled: true` and authorization via the target peer's `allowed_domains` or `referenced_by`.
- Disallows leaf `host`, `resolver`, `proto`, upstream TLS/HTTP/2 options, and active `health` checks (`servers_transport.response_header_timeout` is supported). Currently supports ordinary HTTP, streaming/SSE, and uploads/downloads, not WebSocket/HTTP Upgrade.
- Readiness and authorization are checked during Service Graph (`failover` / `weighted`) and proxy selection so offline tunnels fail fast (`503`) or are skipped. See [Publish an HTTP Service with the CLI](../09-advanced/connect-cli-http.md#5-internal-only-mode-and-failover) for `--internal --host-header original` usage.

---

## 2. Dynamic Discovery Integrations (Service Discovery)

Automate scaling: LiteGate continuously monitors and synchronizes instances directly from discovery registries without manual configuration changes. Dynamic sources include `litemesh`, `litedeploy`, `docker`, `consul`, and `discovery`. The `discovery` source is the configuration name for a blocking-query external aggregation layer such as `camodns_discovery`.

### Consul Integration
```yaml
site: example.com
action:
  type: proxy
  upstream_type: consul
  service_name: order-service
```

### Litemesh Service Mesh Integration
```yaml
site: example.com
action:
  type: proxy
  upstream_type: litemesh
  service_name: user-api
  mtls: true # Activates high-performance secure mTLS handshakes between edge gateway and backend containers
```

### LiteDeploy / Docker / Discovery Integration
```yaml
site: example.com
action:
  type: proxy
  upstream_type: litedeploy # can also be docker or external
  service_name: payment-api
```

> [!NOTE]
> Global `service_discovery.catalogs[].provider: discovery` maps to runtime `upstream_type: external`. If routes are generated from tags, LiteGate records the correct source internally, so most users do not need to write `upstream_type` by hand.

---

## 3. Advanced Steering & Proxy Settings

### Path Trimming (`strip_prefix`)
If you map ingress routes to `/api/v1` but downstream upstreams are listening on the root path `/`, strip prefix definitions before proxying:
```yaml
  strip_prefix: true # Automatically strips the path prefix match matched in your route definition
```

### Real-Time Streaming & Server-Sent Events (`flush_interval`)
`flush_interval` is measured in milliseconds. `0` automatically flushes SSE, gRPC, and responses with `X-Accel-Buffering: no` immediately. A negative value flushes every response write; a positive value coalesces small writes for at most that interval, including while the upstream is idle. The final buffered data is flushed when the response ends.
```yaml
  flush_interval: -1 # Immediate response writes
  # flush_interval: 100 # Coalesce writes for up to 100 milliseconds
```
WebSocket frames use the upgraded tunnel and are not controlled by this option. gRPC-Web text responses may contain independently padded Base64 chunks; clients must decode them as a stream rather than as one Base64 string.

### Upstream Timeout
```yaml
  timeout: 30   # whole-request timeout; Upgrade requests use it for the handshake only
  retry: 1      # must be non-negative; unsafe requests retry only when not sent
```

### Backends That Do Not Accept Chunked Requests

`disable_chunked: true` buffers the request body to calculate `Content-Length`. The current per-request buffer limit is 2 MiB; larger bodies receive `413` instead of silently falling back to chunked transfer. Traffic mirroring copies only safely replayable small bodies. Unknown-length or large streaming bodies skip mirroring without affecting the primary request.

Requests carrying trailers are incompatible with `disable_chunked: true` and receive HTTP `400` before they are forwarded. Leave `disable_chunked` disabled to preserve request trailers.

---

## 4. Active Telemetry & Health Checks

LiteGate continually inspects backend upstream health, pulling failed instances out of rotation.

```yaml
  health_check:
    enabled: true
    path: "/health"      # Query endpoint evaluated during inspections
    interval: 10s       # Intercept polling interval duration
    timeout: 3s         # Outgoing dial check timeout
```

---

## 5. Built-In WebSocket Upgrades

LiteGate features native out-of-the-box support for WebSocket connections. The gateway automatically detects upgrade headers and transitions connections to full-duplex channels without extra configuration. `timeout` bounds connection establishment and the Upgrade handshake, not the lifetime of an established tunnel. HTTPS/WSS upstreams also honor `root_ca`, SNI, and mTLS verification.

---

## 6. gRPC (`proto: grpc`)

Set `proto: grpc` to proxy gRPC backends as a first-class protocol. The gateway forces HTTP/2 and transparently forwards gRPC trailers (`grpc-status`, `grpc-message`, `grpc-status-details-bin`).

```yaml
site: example.com
action:
  type: proxy
  proto: grpc # gRPC over cleartext HTTP/2 (h2c)
  upstream:
    - "127.0.0.1:50051"
```

- **Cleartext (h2c)**: `proto: grpc` talks to the backend over plaintext HTTP/2 — the common case for internal services.
- **Plain h2c**: `proto: h2c` uses HTTP/2 prior knowledge for any non-gRPC cleartext HTTP/2 backend (services: `loadbalancer.server.scheme: h2c`).
- **TLS / mTLS**: enabling `mtls: true` automatically upgrades the connection to TLS-based HTTP/2 (`grpcs`); no separate flag is needed.

```yaml
site: example.com
action:
  type: proxy
  proto: grpc
  upstream_type: litemesh
  service_name: order-grpc
  mtls: true # gRPC over mTLS (auto-upgraded to grpcs)
```

> gRPC reflection-based routing is planned for a later phase.

> [!NOTE]
> **Retry limitation for gRPC status 14**: The gateway only retries when the failure status is returned in the initial headers (headers-only response). If the error status (such as `grpc-status=14`) is sent in the trailing headers after data has already been written to the client, a retry is impossible as the response body has already started transmitting.

---

## 7. Cookie Session Stickiness (`lb_policy: cookie`)

`lb_policy: cookie` pins a client to the same backend across requests — useful for stateful sessions and long-lived connections. The gateway issues an encrypted cookie identifying the chosen backend and routes subsequent requests accordingly.

```yaml
site: example.com
action:
  type: proxy
  upstream:
    - "10.0.0.5:8080"
    - "10.0.0.6:8080"
  lb_policy: cookie
  sticky_cookie_name: "LG_STICKY_BACKEND" # optional, this is the default
  sticky_cookie_ttl: 1800 # optional, seconds (default 1800 = 30m)
```

- The cookie value is **AES-GCM encrypted** (backend address is neither exposed nor forgeable), `HttpOnly`, `SameSite=Lax`, and `Secure` over HTTPS.
- If the pinned backend is unhealthy, the gateway falls back to round-robin and re-pins.
- A cookie is written even with a single backend, so already-connected clients don't drift when the pool scales out later.

### Multi-node consistency (`sticky_key`)

By default each process uses a random encryption key, so a cookie issued by node A cannot be decrypted by node B. For a multi-node deployment, set a shared 32-byte hex key in `config.yaml`:

```yaml
sticky_key: "0102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f20"
```

---

## 8. URL Rewrite (`rewrite`)

New configurations use `rewrite.path.pattern` and `rewrite.path.target`; the legacy fields below remain compatible but cannot be combined with `path`. Query operations use `query.remove`, `rename`, `set` and `add` in that order. Rewriting does not change the selected Service. For tenant-dependent OAuth callbacks, select a backend from original request conditions or trusted IDS identity before adapting its path. Never treat unverified state/query values as tenant authorization. See [the complete rewrite guide](../03-configuration/rewrite.md) and [single callbacks](../09-advanced/oauth-single-callback.md).

`rewrite` rewrites the request path via a regular expression **before** any WAF, IP policy, auth, or rate-limit middleware runs — so security controls always inspect the final, rewritten path.

```yaml
site: example.com
rewrite:
  pattern: "^/old/(.*)$" # Go regular expression
  target: "/new/$1" # replacement ($1, $2 … capture groups)
proxy: ["127.0.0.1:8080"]
```

| Field | Type | Description |
| :--- | :--- | :--- |
| `pattern` | string | Go regexp matched against `URL.Path`; invalid patterns fail at config load |
| `target` | string | Replacement, supports `$1`/`$2` capture references |

> `rewrite` only changes the path within the matched route — it does not re-run route matching (unlike Nginx `rewrite ... last`). For "clean URL → entry script" fallback (WordPress/Laravel, SPA), see [`try_files`](./serve.md#5-try_files).


## Upstream response handling

These route-level options apply to `proxy` and `service` actions. They also work inside an explicit `action: {type: proxy, ...}` mapping.

### Replace parts of response headers

```yaml
site: legacy.example.com
proxy: 127.0.0.1:8080
response_header_replacements:
  - header: Set-Cookie
    search: '(?i)(;\s*Domain=)old\.example\.com(;|$)'
    replace: '${1}legacy.example.com${2}'
```

Rules run in list order, using Go regular expressions and capture substitutions (`$1`, `${1}`). `search` must be a nonempty valid regular expression, compiled at configuration load; empty or invalid expressions fail validation. Each header value is replaced independently; multiple `Set-Cookie` fields stay separate. Missing fields are not created. Replacement runs after response filters and hop-by-hop header removal, before `res_headers`, middleware response headers, and gateway-generated session cookies; those later operations can override it.

### Dispatch an upstream response to an internal route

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

The application authorizes the request and returns `X-Accel-Redirect: /report.zip`. LiteGate serves `/srv/private/report.zip`. Internal routes cannot be requested directly and cannot have match conditions. Their middleware and error-page policies still execute. The target may use `serve`, `respond`, `proxy`, or another Action. Keep private files outside any publicly served root.

The first matching rule wins. Status codes within `status` are ORed; all `headers` conditions must match. `*` tests header presence (including an empty value); other values are exact and case-sensitive, matching any one value of that field. Header names are case-insensitive. Omitted conditions match everything. With no matching rule, the original response is forwarded normally. Matching occurs after IDS response inspection, before response filters and header replacements. Protocol upgrades bypass these rules.

A matching rule discards the original upstream body and headers, skips the source action's response filters/replacements and `on_success`, and executes the target route. The original body is closed without unbounded draining, which can prevent upstream connection reuse. Source middleware still wraps the final response. The source route's proxy cache fill is aborted, preventing it from caching a private target response. Existing cache hits can still bypass upstream authorization: disable proxy caching for authenticated downloads or configure a suitable identity key, and purge any previously cached responses.

`rewrite` accepts `{resp.status_code}` and `{resp.header.Name}`; expansions are read once and are not recursively evaluated. The result must be a local absolute path (optional query), at most 16 KiB. It is interpreted relative to the target file root and retains the ordinary file server's path protections. Omitting `rewrite` preserves the current URI. `method` can be `GET` or `HEAD` and removes the request body; original HEAD requests remain HEAD when GET is configured. Without `method`, the original method is preserved, but a request body must be replayable or the gateway returns 502. The gateway attempts to buffer bodies with a known length below 1 MiB, subject to the existing shared memory budget; do not rely on this for large uploads or unknown-length streaming requests. At most eight response-route dispatches are allowed per request; exceeding the limit returns 502. This feature does not buffer the upstream response body.

Place these options in `sites/*.yaml`, rather than global `config.yaml`. Run `litegate -example` to generate `05_response_processing.yaml`. Through MCP, validate and save complete YAML with `validate_site_config` and `save_site_config`. See also the [site configuration reference](../03-configuration/site-config.md).
