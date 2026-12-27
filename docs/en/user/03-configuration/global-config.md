<!-- GENERATED FILE — DO NOT EDIT.
     Source: internal/configdocs/docs/en/global-config.md (package internal/configdocs)
     Regenerate: go generate ./internal/configdocs/...
     Edit the source instead; a drift test fails if this copy is edited directly. -->

# Gateway configuration reference (`config.yaml`)

`config.yaml` defines LiteGate's listeners, certificates, service discovery, observability, caching, authentication and MCP exposure.

> [!TIP]
> MCP's `get_gateway_config_schema` returns this file verbatim. The fields here must stay in step with `internal/config/types.go`.

---

## 0. Mode

```yaml
# performance: high-throughput mode (default). Metrics, access logs, tracing and the dashboard still work when enabled
# observability: records routing details for every request and always feeds the dashboard live stream
mode: "performance"
```

`performance` (the default) only skips per-request accounting that nothing consumes: enabling `metrics`, `dashboard`, `log.access_log` or `tracing` keeps that feature fully working, and the live request stream (read by the dashboard and the MCP `get_recent_requests` tool) keeps flowing while the dashboard or MCP SSE is on. Use `mode: observability` to always record routing details.

---

## 1. Listeners and entrypoints (multiple ports / network interfaces)

LiteGate supports Traefik-style multiple ingress listeners, so different sites or an internal management interface can bind to different ports or to a specific physical interface (`SO_BINDTODEVICE`).

```yaml
entrypoints:
  web:
    address: ":80"
  websecure:
    address: ":443"
    tls: true
  # internal:
  #   address: ":8080"
  #   interface_name: "eth0"         # Optional. Bind a Linux network device, following its DHCP address

# Legacy port configuration; when entrypoints is present, entrypoints wins
http:
  port: 80
  https_port: 443
  # https_redirect_port: 443  # Public HTTPS redirect port. Omit to use the bound HTTPS port.
  response_header_timeout: 60    # Optional. Default response-header timeout, in seconds
  # upstream_transport_shards: 1  # Optional. Connection pools per upstream endpoint, to cut pool-lock contention under high concurrency; default 1 = off
  # upstream_buffer_size: 32768   # Optional. Upstream HTTP/1 connection read/write buffer in bytes (4096..65536, default 32768); large bodies bypass it
  # upstream_client: fast         # Optional. Default fast: plaintext HTTP/1.1 upstreams use a synchronous pool (lower overhead) and TLS/mTLS/HTTP2/gRPC/WebSocket automatically use the standard client; standard uses Go's net/http Transport everywhere
  # server_engine: standard      # Optional. Server loop for plaintext HTTP/1.1 entrypoints: standard (default, Go net/http) | native (LiteGate's own loop, see 1.3); restart required
  # tls_h1_engine: standard      # Optional. Server loop for HTTP/1.1 after crypto/tls handshake: standard (default, Go net/http) | native (LiteGate's own loop, see 1.4); restart required
  # listen_backlog: 65535        # Optional. Windows only: TCP accept queue length (1..65535, default 65535). Needs a `make windows` build; Go's default is about 200, so connection bursts get refused
  # drain_delay: 5               # drain wait in seconds; omitted = auto, 0 = off, N = fixed N seconds
  # drain_delay_ms: 250          # optional millisecond override, taking precedence over drain_delay
  # read_header_timeout: 15      # Optional. Seconds to read request headers, including the wait for the first byte. Default 30 on web, 15 elsewhere
  # read_timeout: 0              # Optional. Seconds to read the whole request, body included. Default 0 = no limit, so large uploads are not cut off
  # write_timeout: 0             # Optional. Seconds to write the whole response. Default 0 = no limit; a non-zero value also ends SSE and streaming responses
  # idle_timeout: 120            # Optional. Keep-alive idle connection timeout in seconds, shared by HTTP/1.1 and HTTP/2
  # max_header_bytes: 1048576    # Optional. Request line plus headers in bytes (4096..16777216); also the HTTP/2 header list limit
  # h2_max_concurrent_streams: 128 # Optional. Concurrent streams per HTTP/2 connection (1..10000)
  # favicon_fallback: true       # Optional. When the upstream answers GET/HEAD /favicon.ico with 4xx/5xx, the gateway returns 204; default true, false passes it through
```

**Inbound timeouts and header limits**: `read_header_timeout`, `read_timeout`, `write_timeout`, `idle_timeout`, `max_header_bytes` and `h2_max_concurrent_streams` apply to HTTP/1.1 and HTTP/2 on every gateway entrypoint (`web`, `websecure` and extra entrypoints). Omitted or 0 keeps the built-in defaults, matching earlier releases. HTTP/3, metrics, pprof and the Dashboard are unaffected. Changing any of these fields requires a restart; a hot reload containing such a change is rejected. With `server_engine: native` or `tls_h1_engine: native`, setting `read_timeout`, `write_timeout` or a small `max_header_bytes` hands connections to Go net/http.

**Favicon fallback (`favicon_fallback`)**: browsers request `/favicon.ico` on every site. A backend without the file often returns 404 or even 500, which monitoring and the Dashboard then count as errors. The fallback is on by default: when a proxy route gets a 4xx/5xx for `GET`/`HEAD /favicon.ico`, the gateway returns `204 No Content` (cached for a day) instead, without retrying and without counting it toward the circuit breaker or passive health. A real icon from the backend passes through unchanged. Set `favicon_fallback: false` to turn it off; the change hot-reloads.

**Shutdown drain (`drain_delay`)**: on a stop signal, `/readyz` starts returning 503 and LiteGate actively deregisters from Consul / litemesh, then waits before closing its listeners so load balancers in front stop sending new requests.

- **Omitted (default, auto)**: waits only when something is actually watching — when registered with Consul / litemesh it deregisters first and waits 1 second; when `/readyz` was probed within the last 2 minutes (K8s readinessProbe, a cloud load balancer) it waits 5 seconds; a standalone instance nobody probes stops immediately.
- `drain_delay: 0` disables the wait; `drain_delay: N` always waits N seconds (e.g. when the load balancer only does TCP checks, which auto-detection cannot see).
- Press Ctrl-C again (or send a second SIGTERM) during the wait to skip it.
- Upgrading: configs generated by older versions contain `drain_delay: 5`, which counts as an explicit setting and keeps the 5-second wait; delete that line to use auto mode.

`interface_name` binds a specific Linux network device and follows its DHCP address. The legacy `http` block still works; when `entrypoints` is present, `entrypoints` wins.

---

### 1.1 Ingress plugins

Compiled ingress plugins handle HTTP requests on explicitly selected entrypoints
before site matching and path normalization. Bindings execute in array order;
unhandled requests continue to the next plugin and then the site router. No
plugins are enabled by default. Names must be unique and entrypoints explicit.
Missing plugins, unknown entrypoints and invalid plugin options reject configuration.

```yaml
# The standard binary includes forward_proxy; declare a websecure TLS entrypoint first.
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

Global ingress security runs first. Handled requests do not enter site middleware
; the host records access logs, metrics and dashboard traffic under `ingress:<binding name>`. The plugin owns authentication and destination policies. Internally injected
Forward/Connect traffic skips this chain. Failed candidate initialization keeps
the active instances; successful reloads drain old instances for `http.shutdown_grace` (30 seconds when unset), then cancel their host context and close them with a deadline. Shutdown closes their owned connections immediately.
Generate the full bcrypt hash with `litegate -hash 'your-password'` and place it in
`password`; clients use the original password. Alternatively set `password_env`
to read the original password from an environment variable. Configure exactly one;
plaintext `password` is rejected. Optional `hosts` matches TLS SNI, not CONNECT's
destination Host; unmatched, non-TLS or missing-SNI requests fall through. Configure
a normal or catch-all Site for unauthenticated requests when probe resistance is enabled.
A shared website listener must configure `hosts` or enable `probe_resistance`, otherwise legitimate absolute-form requests may receive 407. Changing only the value of the environment variable named by `password_env` does not rebuild an unchanged binding; change binding configuration or restart to load it.
Successful bcrypt authentication caches the header SHA-256 digest for 5 minutes, renewing the TTL on cache hits with constant-time comparison; each instance admits at most two concurrent bcrypt checks, waiting for admission for at most 100ms subject to the request context. Wildcards do not grant access to local interface addresses, `64:ff9b::/96`, `240.0.0.0/4` or `198.18.0.0/15`; intentional access requires explicit IP/CIDR rules. Each resolved address has its own dial timeout. Interface addresses are cached for 30 seconds and refreshed on demand. A cloud public IP behind 1:1 NAT may not appear on the interfaces; add it to `denied_destinations` to block connections back to the gateway. Changing only `shutdown_grace` keeps the reused instance’s original grace period; change the binding or restart to adopt the new value. HTTP/2/3 end both directions when download ends; half-close is retained only for hijacked HTTP/1 connections.
`hide_ip` and `hide_via` default to true, removing existing client-IP and Via headers
from forwarded HTTP requests. Setting them to false appends the client IP to Forwarded
and LiteGate to Via respectively. CONNECT payloads are never rewritten.
The plugin supports HTTP/1.1 forwarding and HTTP/1.1, HTTP/2 and HTTP/3 CONNECT through the public
`RegisterIngress` API; see `examples/plugins/ingress/forwardproxy/README.md`.

### 1.2 SNI / L4 routing on shared 443

`entrypoints.websecure.routes` inspects the TLS ClientHello before HTTPS
termination and dispatches connections to an L4 backend or a named Stream.
Unmatched hostnames continue to normal HTTPS sites. Explicit transport routes
currently require `websecure` with `tls: true`.

#### Direct passthrough to a TLS backend

Place this configuration in `config.yaml`. Connections for `tcp.example.com`
pass through to the TLS backend; LiteGate handles HTTPS for other hostnames:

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

`handle.proxy` does not terminate TLS. The backend must start a TLS handshake
from the first byte and hold the appropriate certificate. TCP Unix sockets such
as `unix:///run/service/tls.sock` are also supported.

#### Recommended: generate routes from Stream site shorthand

Simple configurations do not need explicit `routes`. Keep the global
`websecure` listener and define `streams/database.yaml`:

```yaml
site: tcp://db.example.com
name: database
proxy: 127.0.0.1:3306
```

This attaches to `websecure` and generates the SNI route automatically. Do not
repeat the hostname in `config.yaml`. TLS passes through by default. To terminate
TLS in LiteGate, configure Stream `tls.enabled: true` and a certificate source;
the backend specified by `proxy` then receives plain TCP.

For explicit routing to an existing Stream, merge the following route into
`entrypoints.websecure.routes`. The Stream named `database` must exist and use
`listen: false`. Choose exactly one of `handle.proxy` and `handle.stream` per route:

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

| Field | Meaning |
| --- | --- |
| `match.sni` | One hostname or a list; supports `*.example.com`. |
| `match.sni_regex` | SNI regular expressions; prefer `sni` for simple names. |
| `match.alpn` | Optional restriction to protocols offered in ClientHello, such as `[h2]`; case-sensitive. |
| `handle.proxy` | TCP / Unix socket backend receiving the original TLS bytes. |
| `handle.stream` | Existing named Stream applying its TLS, ACL and L4 proxy policies. |
| `default` | Unmatched routes fall back to HTTP/HTTPS processing; only `http` is supported. |
| `on_non_tls`, `on_no_sni` | Configure `http` or `reject` for non-TLS / missing SNI. |
| `inspect` | ClientHello inspection timeout and concurrency limits. |

Explicit routes for the same SNI without an ALPN restriction take precedence
over generated Stream routes. ALPN-scoped explicit routes claim only those
protocols; the generated route can still handle the rest. Plain TCP and UDP have
no TLS SNI and cannot use this mechanism for hostname routing. UDP/QUIC does not
use these TCP 443 routes. Avoid unintentionally assigning the same hostname to
an L4 Stream and an HTTP site: SNI dispatch happens before HTTP routing.
See the [L4 guide](l4-guide.md) for complete Stream scenarios.

### 1.3 Plaintext HTTP/1.1 server engine (`http.server_engine`)

```yaml
http:
  server_engine: native   # default: standard
```

`native` serves plaintext HTTP/1.1 entrypoints (`web`, non-TLS extra entrypoints and unix sockets) with LiteGate's own connection loop; routing, middleware, plugins and proxying are unchanged. It helps most when the gateway is CPU-bound; measure the effect with your workload. This is a global setting, defaults to `standard`, and requires a restart when changed.

- Only the common request shape is handled natively: a standard HTTP/1.1 request line, exactly one Host, an optional single Content-Length body, and headers within 8 KB / 100 lines.
- Everything else (chunked bodies, WebSocket/Upgrade, `Expect: 100-continue`, HTTP/1.0, h2c, malformed input) is handed to Go's net/http with the bytes already read, and that connection stays on net/http, so behaviour matches `standard` exactly. Hand-offs are counted by reason in `litegate_http1_native_handoffs_total{reason}`.
- Client disconnects are watched once a request has run for 1 second (net/http watches every request); an abandoned request then still cancels its upstream call, and shorter requests skip the cost.
- HTTPS, HTTP/2 and HTTP/3 keep their existing protocol stacks.
- Response header fields may appear in a different order from `standard`.

### 1.4 TLS HTTP/1.1 server engine (`http.tls_h1_engine`)

```yaml
http:
  tls_h1_engine: native   # default: standard; restart after changing
```

This setting is independent of the plaintext `server_engine`. Go `crypto/tls` still handles handshakes, certificate verification, mTLS and encryption. Only HTTP/1.1 uses the native request loop after the handshake; H2 and other ALPN protocols return to the existing net/http stack, retaining any H2 patch compiled into the binary. HTTP/3 is unaffected.

The native request subset, fallback behavior and disconnect watcher are the same as in 1.3: cancellation can be delayed by about one second. Whole-request `read_timeout`, `write_timeout` or smaller header limits retain the net/http path to enforce those policies. The default is `standard`. To roll back, set it to `standard` and restart.

## 2. Static TLS

```yaml
tls:
  enabled: false
  certs_dir: "./certs"

  # Local CA (self-signed and self-trusted, the equivalent of Caddy's tls internal)
  local_ca: false                       # issue leaf certificates for local domains on demand
  local_ca_domains: [".localhost", ".test"]   # allow-list of issuable domains (a leading dot means suffix match)
  local_ca_trust: false                 # install into the system trust store on first generation (local development only)
```

When `tls.enabled` is omitted and `auto_cert.enabled` is `false`, HTTPS does not listen even if a site has a certificate; startup and hot reload log one warning. Set `tls.enabled: true` to serve site certificates. An explicit `enabled: false` is treated as intentional and stays silent.

The local CA is the equivalent of Caddy's `tls internal`: it self-signs leaf certificates on demand for local domains. In `local_ca_domains`, a leading dot means suffix match. `local_ca_trust` installs the CA into the system trust store on first generation — enable it for local development only. Run `litegate trust` to install the root manually (it reads `--certs-dir`, or `tls.certs_dir` from the config, default `./certs`), and `litegate untrust` to remove every LiteGate root from the system. Windows uses the current user's store; macOS uses the System keychain and Debian/Ubuntu or Fedora/RHEL use their CA directories, which need administrator rights.

---

## 3. Auto-Cert

Setting `auto_cert.enabled: false` disables automatic issuance and renewal, including TLS handshakes and hot reloads. Enabled `dns_providers` groups are prepared before site certificates. Sites covered by a configured wildcard wait for that group; a failed group does not trigger a separate HTTP-01 order. Wildcards use DNS-01.

Auto-Cert is enabled by default; set `enabled: false` to disable issuance. HTTPS sites with a concrete domain or IP automatically prepare certificates after the standard TCP 443 listener binds successfully. Existing valid matching certificates are reused first; missing certificates default to HTTP-01. HTTP-only `web` bindings, wildcard routing patterns, and unspecified addresses such as `0.0.0.0` / `::` are excluded.

Site `https: true` controls HTTP-to-HTTPS redirects independently of issuance. HTTP-01 requires DNS pointing to this gateway and publicly reachable TCP 80. `on_demand.enabled` enables the additional SaaS authorization flow for domains not configured in advance; ordinary configured sites do not need it.

```yaml
auto_cert:
  enabled: true
  email: ""                      # Your own address; example.com and other placeholder domains are rejected at startup, empty registers without a contact
  domains: []                    # Explicit certificate group of DNS names or IP addresses
  certs_dir: "./certs"
  default_challenge: "http"      # default challenge type: "http" (port 80) or "tls-alpn" (port 443)
  storage_secret: ""             # Optional: symmetric key encrypting the ACME account private key (>= 32 bytes)

  # Multiple CA configuration
  ca_provider: "letsencrypt"     # letsencrypt, zerossl, google, custom
  acme_url: ""                   # custom ACME directory URL (required when ca_provider is custom)
  acme_ca_cert: ""               # private ACME root certificate path, or inline PEM
  acme_headers: {}                # extra headers for private ACME requests
  proxy: ""                      # Outbound ACME proxy; empty uses environment proxies
  eab_kid: ""                    # External Account Binding key ID (ZeroSSL / GTS)
  eab_hmac: ""                   # External Account Binding HMAC key (ZeroSSL / GTS)
  acme_engine: native            # Only native is supported (lego was removed); may be omitted
  acme_profile: ""               # Both engines support profiles; empty selects by CA / identifiers

  provider: ""                   # legacy single-provider mode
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
  propagation_dns: []            # empty = auto: probes 1.1.1.1/8.8.8.8 and 223.5.5.5/119.29.29.29, uses the faster fully reachable pair
  dns_transport: udp             # DNS-01 lookups: udp (default) or tcp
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
  # Private keys are excluded by default; HTTP delivery requires both options below.
  # HTTP exposes private keys and tokens to interception; assess your network first.
  webhook_include_key: false
  webhook_allow_insecure_key: false
```

Field reference:

Certificate webhooks deliver initial issuance and renewal events. `webhook_include_key` defaults to `false`; HTTPS can carry private keys when it is enabled. Plain HTTP additionally requires `webhook_allow_insecure_key: true` (default `false`), otherwise the private key is stripped. Explicit HTTP delivery logs one warning per certificate manager instance because private keys and tokens can be intercepted. `webhook_token` is sent in `X-LiteGate-Token`. Webhook configuration changes require a gateway restart.

`auto_cert.proxy` sets the outbound ACME proxy for all configured CAs. Supported URL schemes: `http`, `https`, `socks5`, `socks5h`; optional proxy credentials may be included. Empty uses `HTTP_PROXY`/`HTTPS_PROXY`/`NO_PROXY`; an explicit proxy overrides them, including `NO_PROXY`. Invalid addresses fail configuration validation. DNS provider APIs and site reverse proxies are unaffected. HTTP-01 validation still reaches the domain on public port 80 and must be routed to LiteGate; this setting does not provide inbound connectivity. Changes require a gateway restart. MCP hides proxy URLs containing credentials and preserves the original value when saving the redacted placeholder.


| Field | Type | Description |
| :--- | :--- | :--- |
| `enabled` | bool | Enables automatic certificates; defaults to `true`; set `false` to disable issuance |
| `email` | string | ACME account contact, empty by default. Use an address you read: public CAs reject `example.com`, `.test` and other reserved domains, so these fail the startup check (except with `ca_provider: custom`). Empty registers the account without a contact and is reported at startup |
| `ca_provider` | string | Certificate authority provider. Defaults to `letsencrypt` |
| `ca_providers` | array | Optional ordered CA failover list; stops on success. A nonempty list replaces legacy top-level CA, EAB, URL, trust-root and header settings. Entry fields: `provider`, `eab_kid`, `eab_hmac`, `acme_profile`; custom CAs also accept `acme_url`, `acme_ca_cert`, `acme_headers`. Google/ZeroSSL need EAB in their own entries. Cannot be combined with plugin `issuer` or contain duplicate authorities. Changes to existing storage's CA order require resetting `_cluster_ca_provider` through the CA migration procedure, preserving certificates and account keys |
| `key_algorithm` | string | Locally generated certificate key algorithm: `rsa` or `ecdsa`. When omitted, ECDSA P-384 is used (a bare `key_size` still means RSA). Applied at normal renewal or manual reissue, without immediately replacing valid certificates. External CSR public keys remain caller-selected |
| `key_size` | int | RSA only: `2048` (default), `3072`, `4096`; incompatible with ECDSA |
| `key_curve` | string | ECDSA only: `P384` (default), `P256`, also `P-256`, `P-384`; incompatible with RSA |
| `reject_p256_ca` | bool | Renews affected managed certificates valid beyond 2027-03-15 early. Prefers verified alternatives on the same order. Tries the next CA if the chain requires a P-256 CA or a built-in production CA path cannot be verified. When omitted, it applies to the production endpoints of the built-in public CAs (Let's Encrypt, ZeroSSL, Google), not to custom or staging endpoints; an explicit `true`/`false` applies to every ACME CA. Plugin `issuer` is unaffected |
| `acme_url` | string | Custom ACME directory URL. Required when `ca_provider=custom` |
| `acme_ca_cert` | string | PEM file path or inline PEM bundle for custom ACME. Adds trust roots to the system-root-based pool for ACME HTTPS and issued certificate chain verification. If the service TLS root and issuing CA root differ, include both in the bundle. Verification stays enabled; the OS trust store is unchanged |
| `eab_kid` | string | External Account Binding key ID (mandatory for ZeroSSL/GTS) |
| `eab_hmac` | string | External Account Binding HMAC key (mandatory for ZeroSSL/GTS) |
| `dns_transport` | string | How DNS-01 lookups reach DNS servers: `udp` (default; TCP when an answer is truncated) or `tcp` (TCP only). Applies to CNAME following, zone discovery and the propagation check (authoritative by default, recursive with `disable_complete_propagation`); for networks where UDP is intercepted or answers are stale. A DNS provider's `config.dns_transport` overrides it |
| `acme_engine` | string | ACME engine. Only `native` (the default, built-in `pkg/acme`) is supported, and the field may be omitted. The lego engine has been removed: `lego` fails the config check and startup with a hint to remove the field or set `native`. Certificates and account keys issued by lego in earlier releases keep loading and renewing from the same storage. The `LITEGATE_ACME_ENGINE` environment variable takes precedence |
| `acme_profile` | string | Certificate profile advertised by the CA directory. An explicit value takes precedence. When empty, only IP orders against Let's Encrypt production or staging automatically select `shortlived`; DNS-only orders and other CAs retain the CA default |
| `domains` | array | Explicit certificate group of DNS names or IPs to issue and renew, expressing ACME intent. HTTPS sites and auto-cert-enabled Streams satisfying the CA and Local CA policies below can also trigger issuance without duplicate entries here |
| `renew_days` | int | Days before expiry to renew, default `10`. The effective window is capped at one third of the certificate's full validity so a new short-lived certificate is not immediately due again |
| `check_interval` | int | Periodic check interval in hours, default `24`. For short-lived certificates, use `1` to check hourly |
| `storage_secret` | string | Optional AES-256-GCM key encrypting the ACME account private key at rest. Must be at least 32 bytes. Required when an existing account key is encrypted; omission fails startup and preserves the ciphertext |
| `dns_providers` | array | Multiple DNS provider configurations |
| `ddns.ipv4` / `ddns.ipv6` | string | Pin the IP manually |
| `dns_update` | object | Publishes this gateway's internal IP per domain into LiteMesh KV for LiteDNS internal resolution (requires litemesh) |
| `on_demand.ask` | string | Authorization check URL for on-demand issuance |
| `on_demand.kv_prefix` | string | KV prefix holding on-demand domain authorizations |
| `on_demand.saas_template_site` | string | Template site SaaS domains bind to |

Multi-CA issuance tries entries in configured order and skips cooling authorities. Rate limits use a fixed `Retry-After` deadline, or a one-hour cooldown without a valid deadline; account configuration errors cool down for 24 hours. Cooldowns are local to the process and reset on restart. Explicit identifier validation or DNS record write failures stop failover; CA network failures and timeouts can continue to the next authority. An equivalent one-entry list preserves the legacy single-CA identity and requires no metadata reset. Global CA and key-policy changes require a restart. See [automatic certificates](../06-certificates/auto-cert.md) for examples, failure handling and storage migration.

**IP address certificates**: issuance can be triggered by an HTTPS site with a concrete IP, a Stream listing an IP with automatic certificates enabled, or an explicit `auto_cert.domains` group. DNS wildcard authorization does not cover IPs. For the default or a named public CA, automatic site/Stream collection includes only public IPs, excluding loopback, private, link-local, CGNAT, multicast and unspecified addresses; an explicit custom `acme_url` or issuer plugin can use internal IPs. Explicit groups retain the user's issuance intent and must satisfy the selected CA's policy. Use HTTP-01 (TCP 80) or TLS-ALPN-01 (TCP 443); DNS-01 cannot validate an IP. The example below uses `auto_cert.domains`, where IPv6 must be a bare address without `[]`, a port, or a zone such as `%eth0`. Replace these reserved examples with real public IPv4 / IPv6 addresses you control and the CA can reach when using Let's Encrypt. Private addresses require a private ACME CA that supports IP certificates.

**Local CA precedence**: when `tls.local_ca` is enabled and allows a name/IP, sites/Streams without an explicit ACME group use Local CA rather than implicitly submitting it to ACME. `auto_cert.domains` or an enabled managed DNS group expresses explicit ACME intent and continues through that group; remove the matching ACME group to use Local CA. Disabling Local CA does not prevent public-IP issuance. For production switching, certificate reuse and renewal acceptance, see [Moving from lego to native](../06-certificates/native-acme-migration.md).

```yaml
auto_cert:
  enabled: true
  ca_provider: letsencrypt
  acme_engine: native
  domains: ["203.0.113.10", "2001:db8::10"]
  default_challenge: tls-alpn
  check_interval: 1
  # acme_profile: shortlived  # Also selected automatically for LE IP orders
```

Let's Encrypt's `shortlived` profile currently issues certificates valid for **160 hours**. The CA directory determines profile availability; see [Let's Encrypt profiles](https://letsencrypt.org/docs/profiles/). The default 24-hour check interval can handle this lifetime; an hourly interval leaves more opportunities to retry renewal failures. The one-third cap reduces `renew_days: 10` to about 53 hours 20 minutes before expiry for a 160-hour certificate. Set `acme_profile` explicitly if a private CA requires one; an empty setting does not force `shortlived` on that CA.

**DNS-01 on mainland China networks**: the defaults are UDP with an auto-selected public pair (`1.1.1.1` / `8.8.8.8` or `223.5.5.5` / `119.29.29.29`, whichever fully answers faster; `223.5.5.5` / `114.114.114.114` if neither answers), used for CNAME following and zone discovery; the default propagation check queries authoritative DNS directly and is not affected by recursive caches. The following mainly applies when `disable_complete_propagation` switches the check to recursive resolvers. Hosting DNS on Aliyun does not mean a recursive resolver immediately sees new TXT records. Check propagation from the deployment host. If logs show old TXT values, `expected_present=false`, or an authoritative response without AA, try the following, after confirming TCP port 53 to these servers is reachable:

```yaml
auto_cert:
  dns_transport: tcp
  propagation_dns: ["1.1.1.1:53", "8.8.8.8:53"]
```

TCP does not clear recursive caches. In an Aliyun repeat-issuance test within a 600-second TTL, the mainland resolvers returned old values over both UDP and TCP while the public resolvers over TCP returned the new values. This describes the tested network, not every mainland deployment. To keep using the original resolvers, wait for the cached records to expire, or increase the provider's `config.timeout` to cover the remaining TTL plus polling time. Persistent missing-AA responses require investigating the DNS path; a longer timeout alone will not fix them. Do not hide the issue by skipping propagation checks.

The native engine budgets each DNS order for at least ten minutes, extending it to cover the provider's propagation `timeout`, a configured positive `propagation_wait`, and two extra minutes. Longer propagation settings are no longer cut off by a fixed ten-minute order deadline. When checks are skipped, the budget excludes the propagation-check `timeout`. A shorter caller deadline still applies. `propagation_wait` runs once for the group of DNS challenges. Explicit `propagation_wait: "0s"` with `skip_propagation_check: "true"` immediately skips propagation checks, matching lego; `skip_propagation_check` alone has no effect without a configured `propagation_wait`.

On-demand authorization, locking and existing-certificate reads retain a two-minute preparation budget. Actual native issuance uses the order budget above, so long DNS propagation is not constrained by the preparation phase's fixed two-minute limit. Shutdown, a parent deadline or loss of the distributed lock can still cancel it. Prepare certificates ahead of production traffic when propagation is slow; do not rely on the first browser handshake waiting for the full issuance process.

---

### 3.1 Encrypted ClientHello (ECH)

Enable browser-to-gateway ECH in the main configuration using an existing enabled DNS provider:

```yaml
ech:
  enabled: true
  groups:
    - public_name: ech.example.com
      dns_provider: aliyun-main
    - public_name: ech.example.net
      dns_provider: cloudflare-main
  storage: file
  # For shared storage:
  # storage: kv
  # kv:
  #   provider: litemesh  # or consul, reuse the existing connection
  #   key_prefix: litegate/ech/mycluster/
  # key_prefix: litegate/ech/mycluster/
```

Disabled by default. Requires `auto_cert.enabled: true`, the `websecure` TCP listener on port 443, site TLS policies permitting TLS 1.3, and a built-in Aliyun or Cloudflare provider. Names must be concrete ASCII hostnames. Sites need direct A/AAAA records, without CNAME; Cloudflare records must be DNS only.

LiteGate arranges the public-name certificate, persists ECH keys, and publishes HTTPS DNS records with TTL 600. Keys rotate every 7 days; old keys stay accepted for 14 days after no potentially published records reference them. Failed writes retry every minute, and unmanaged HTTPS records are never overwritten. Configuration changes require a restart. Persist and back up `auto_cert.certs_dir/ech/<public_name>/state.json` (falling back to `tls.certs_dir`; matching legacy single-group state directories remain in use). Auto storage encrypts and shares state through Consul/LiteMesh only when config_watch is enabled; a publisher lease selects one DNS writer. Explicit storage: file supports one instance; storage: kv requires kv.provider (litemesh or consul) and kv.key_prefix. Root KV prefixes are parent directories; group prefixes are exact, and the state/publisher keys are appended. Explicit KV with local site files warns that every node must have identical sites. Withdraw HTTPS records and wait for DNS caches before disabling ECH. See [ECH](../06-certificates/ech.md) for deployment details.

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
    address: ""   # Registered address; auto-detects the outbound IP when empty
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
    address: ""   # Registered address; auto-detects the outbound IP when empty
    tags: ["gateway", "edge"]
    meta:
      version: "1.0"
```


Use the same `-litemesh-namespace prod` for publishing and bootstrap, or set `LITEGATE_LITEMESH_NAMESPACE`. Without an override, bootstrap reads the main configuration from `default`. The ordinary API token must match Litemesh `auth.token`. Namespaces do not provide tenant ACLs.

Workload credentials permit certificate signing, policy reads and explicit `authz` / `cert` subscriptions, but not KV access or registration writes. Configure ordinary API credentials separately for configuration watches and discovery. With mTLS enabled, certificate bootstrap retries in the background and `/readyz` requires a valid certificate and ready policy cache. Shared certificate locks and CAS do not provide global mutual exclusion across network partitions.

---

## 6. Service discovery

```yaml
service_discovery:
  catalogs:
    - enabled: false
      provider: "consul"          # consul / discovery
      name: ""                    # plugin discovery instance name, unique within a type
      config: {}                  # plugin-specific key/value configuration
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
      network_mode: "internal"     # internal (container network IP) or external (host port-mapped IP)
      swarm_mode: false            # explicit Swarm mode
      swarm_auto_detect: false     # opt in to manager-only detection

  tag_entrypoints:
    allowed_ports: []              # ports service tags may open (HTTP entrypoints and TCP/UDP streams), e.g. [8080, 15432]
  path_ingress: true             # Magic Ingress path routing (http://gateway/<service>/...): only for services without their own Router, and only on unmatched or catch-all hosts
```

Service tags (`litegate.entrypoints.<name>.address`, `litegate.tcp.port`, `litegate.udp.port`) may open a listener only on a port listed in `tag_entrypoints.allowed_ports`, and never with the name or port of an entrypoint in this file. When the list is empty, tags cannot open ports and may only reference existing entrypoints (`web` and `websecure` by default). See the Service Tags Guide.

`network_mode` selects between the container network IP (`internal`) and the host port-mapped IP (`external`). Swarm detection is opt-in through `swarm_auto_detect: true` or `LITEGATE_SWARM_AUTO_DETECT=true`; `swarm_mode: true` explicitly enables Swarm without detection. Detection failures reject startup rather than silently selecting standalone mode.

Docker catalogs also accept `constraints`, a strict expression composed of `Label("key", "value")`, `LabelRegex("key", "regex")`, `!`, `&&`, `||`, and parentheses. It filters original container/Service labels on complete snapshots and event refreshes, including declarations with zero Tasks. Invalid expressions reject startup. For example: `constraints: 'Label("team", "payments") && !LabelRegex("environment", "^test$")'`.

Setting `traefik_labels: true` on a Docker catalog also reads `traefik.*` labels on containers and Swarm Services. They are translated to the equivalent `litegate.*` labels and validated by the same rules. Workloads that declare `litegate.*` labels keep them, and their `traefik.*` labels are ignored. A label LiteGate cannot reproduce exactly (for example the digestAuth middleware, ipStrategy or TCP TLS termination) rejects the whole workload; diagnostics name the original label key, never its value. The option is off by default, so a gateway running alongside Traefik claims only the catalogs it is told to. See Migrating from Traefik for the mapping.

An SSH endpoint uses pure Go SSH and executes the fixed command `docker system dial-stdio`; the remote host must provide Docker CLI access for that user. The same client performs Swarm detection and later discovery calls. Operator authentication and host trust are configured on the catalog:

```yaml
socket_path: "ssh://root@192.168.50.44:22"
ssh:
  password_env: "LITEGATE_DOCKER_SSH_PASSWORD"
  known_hosts_file: "/etc/litegate/known_hosts"
  connect_timeout: "10s"
  # private_key_file: "/etc/litegate/docker_ed25519"
  # agent_socket: "/run/ssh-agent.sock"
```

The password comes only from the named environment variable; URL passwords are rejected. Private keys and an SSH agent are optional operator alternatives. With no explicit authentication, `SSH_AUTH_SOCK` is used. Host verification uses the configured known_hosts file (default `~/.ssh/known_hosts`) and negotiates algorithms matching pinned keys; unknown or changed keys fail. Connection setup, authentication and remote execution share the bounded `connect_timeout`. Established HTTP streams outlive their initial dial context and close when the client stops or a stream deadline expires.

> [!NOTE]
> `catalogs` is an array. The old single-object `catalog` form is gone from the current code.
> An external discovery provider uses its registered name as `provider`, keeps its own settings under `config`, and can use `name` to distinguish several instances of the same type.

---

## 7. Cache and Redis

```yaml
cache:
  local_ttl: "60s"
  proxy_cache_max_entries: 10000  # local proxy-cache LRU entry limit
  proxy_cache:
    backend: local              # local | redis; Redis must also be enabled below
    namespace: default          # separate environments
    max_object_bytes: 262144    # 256KB
    redis_timeout: 200ms
    # stale_while_revalidate: 0s # Redis defaults to zero; local otherwise honors upstream
  redis:
    enabled: false
    mode: "standalone"              # standalone or cluster
    address: "localhost:6379"
    addr: ""                      # alias for address
    addrs: []                     # Redis Cluster nodes, e.g. ["redis-1:6379", "redis-2:6379"]
    username: ""
    password: ""
    db: 1
    tls: false
    pool_size: 20
    min_idle_conns: 5  # legacy compatibility; Redigo creates connections on demand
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
  min_idle_conns: 5  # legacy compatibility; Redigo creates connections on demand
  dial_timeout: "3s"
  read_timeout: "2s"
  write_timeout: "2s"
  max_retries: 2
```

`proxy_cache_max_entries` bounds local response-cache entries. Select `cache.proxy_cache.backend: redis` explicitly for shared multi-node responses; enabling Redis alone does not switch this backend. Connections prefer enabled cache.redis, then global redis. Configure Redis capacity independently. Redis failures bypass caching; stale responses are disabled by default. Successful proxy writes can invalidate named read routes with `on_success.invalidate_proxy_cache`. Dashboard `POST /api/proxy-cache/purge` supports all/site/route/key scopes with existing authentication. `addr` is an alias for `address`; `addrs` lists Redis Cluster nodes.

---

## 9. Dashboard / metrics / pprof

```yaml
dashboard:
  enabled: true
  port: 9999
  address: 127.0.0.1             # listen IP; empty listens on all interfaces (legacy default, logs a warning)
  username: "admin"
  password: "$2a$..."
  token: ""                      # management API token, checked against the X-API-Key header
  cookie_secret: ""              # cookie encryption key (AES-256)
  allowed_origins: []            # origins allowed for CORS and WebSocket access (empty means same-origin only)
  require_secure_cookie: false   # require the dashboard session cookie to travel over HTTPS only
  theme: light                   # default look of all dashboard pages: light (default) | dark | auto

metrics:
  enabled: false
  port: 9090

pprof:
  enabled: false
  port: 6060
```

Failed dashboard logins are limited per client: after 5 failures within 5 minutes, further attempts get `429` until the window passes. Logging out revokes the session cookie. The `/login` shortcut that forwards to the dashboard is only offered on IP access and catch-all (`*`) sites, never under named hosts.

`token` is the management API token checked against the `X-API-Key` header. `allowed_origins` lists origins allowed for CORS and WebSocket access; empty means same-origin only.

`theme` sets the default look of every dashboard page, the login page included: `light` (the default when omitted), `dark`, or `auto` to follow each viewer's operating-system setting. It is only a default: a viewer who picks a theme with the sun/moon button keeps that choice in their own browser, and it wins over this setting. The dashboard never writes this key. An unknown value logs a warning and falls back to `light`. Like the other `dashboard` keys, it is read at startup; restart to apply a change.


### Go runtime (runtime)

Tunes the Go scheduler and garbage collector (GC). Omitted fields use Go's defaults.

```yaml
runtime:
  gomaxprocs: 4         # Maximum threads executing Go code at once; omit or use 0 for automatic selection
  gc_percent: 200        # same as GOGC, 25-1000; omit for Go's default of 100
  memory_limit: 1GiB     # same as GOMEMLIMIT, units B/KiB/MiB/GiB/TiB, at least 64MiB
```

* **`gc_percent`**: how far, as a percentage of the live heap, the heap may grow before the next collection. LiteGate keeps little resident memory, so under the default it can collect dozens of times per second at high load; `200` noticeably reduces collections (about +13% throughput for a `respond` site on 16 vCPUs) at the cost of more memory.
* **`memory_limit`**: a soft memory cap; near it the collector runs earlier and more often. Set it whenever you raise `gc_percent` so memory cannot grow unbounded; keep it below the machine or container memory with headroom for other processes. Raising `gc_percent` without a limit logs a startup warning.
* A positive `gomaxprocs` (at most 1024) fixes the scheduler's parallelism for the process. Compare CPU per request and tail latency at the same throughput when choosing a value.
* An explicitly set `GOMAXPROCS`, `GOGC`, or `GOMEMLIMIT` environment variable overrides the matching field and logs a warning.
* Changing `runtime` requires a process restart; hot reload rejects the change.

---

## 10. Logging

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
    max_size: 100         # Optional. Maximum size of one log file, in MB
    max_age: 7            # Optional. Maximum age of a rotated log file, in days
    max_backups: 30       # Optional. Maximum number of rotated log files kept
    compress: true        # Optional. Gzip rotated log files
    routing_detail: false
    webhook:
      enabled: false
      url: "http://mq-gateway:8080/access-log"
      batch_size: 100
      interval: "1s"
      headers:
        Authorization: "Bearer token"
```

`max_size` is per-file in MB, `max_age` the retention in days, `max_backups` the number of rotated files kept, and `compress` gzips them.

---

## 11. Global IP restrictions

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
  token: ""                      # admin token: full access, keep it for yourself
  diagnose_token: ""             # diagnose token: read-only, give it to AI tools
  public_url: ""                 # optional; only when a reverse proxy changes the path
```

- Both tokens are sent as `Authorization: Bearer <token>` and must differ.
- `diagnose_token` can only call diagnostic tools (site diagnosis, recent requests and errors, certificate and tunnel status). It cannot read the full configuration, or save, delete, publish or reload it. When the gateway misbehaves, hand this token to your AI.
- At least one token is required. With none configured, every MCP (SSE) connection is rejected.
- For finer roles such as `configure`, use the `access_tokens` list; each entry has `token` and `permission` (`diagnose`, `configure` or `admin`).
- Without `public_url`, clients connect directly to `http://<gateway>:<port>/sse`. Set it only when a reverse proxy changes the path (for example `/mcp/sse` externally).

---

## 13. Auth providers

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

Field reference:

| Field | Type | Description |
| :--- | :--- | :--- |
| `type` | string | Authentication protocol type: `oidc` or `oauth2` |
| `issuer` | string | OIDC Discovery Issuer URL (required for OIDC, LiteGate fetches `.well-known/openid-configuration` automatically) |
| `client_id` | string | OAuth2 / OIDC Client ID |
| `client_secret` | string | OAuth2 / OIDC Client Secret |
| `scopes` | string[] | Requested OAuth2 scopes (default `["openid", "email", "profile"]`) |
| `callback_path` | string | OAuth2 callback path (default `/_auth/callback/<provider>`) |
| `notify_url` | string | Optional. Webhook URL to notify business systems on token events |
| `auth_url` | string | Authorization endpoint for standard non-OIDC OAuth2 providers |
| `token_url` | string | Token exchange endpoint for standard non-OIDC OAuth2 providers |
| `user_info_url` | string | Optional OAuth2 user-info JSON endpoint, called with a bearer token. GitHub defaults to its `/user` endpoint; errors reject login. Configure this for identity-based access rules with generic OAuth2. |
| `clock_skew` | string | Nonnegative OIDC tolerance for expiry, issued-at and not-before checks, e.g. `5m`; default `0` uses strict checks. |
| `allowed_signing_algs` | string[] | Allowed JWT signing algorithms, e.g. `["RS256", "ES256"]` |
| `introspection_url` | string | RFC 7662 Token Introspection endpoint |
| `introspection_interval` | string | Token introspection refresh interval, e.g. `5m` |
| `auth_params` | map | Adds or overrides authorization request parameters (e.g. `prompt: login`); an empty value removes a default. Google defaults to `access_type: offline` and `prompt: consent`; other IdPs get none |

---

## 14. OIDC security

```yaml
oidc_security:
  token_allowed_ips: []
  me_allowed_ips: []
  token_one_shot: false
  cookie_secret: ""
  cookie_same_site: "lax"        # lax / strict / none
  max_concurrent_sessions: 10
  token_endpoint_enabled: false  # enables /_litegate/oauth/token
  refresh_allowed_ips: []        # callers of /_litegate/oauth/refresh; loopback only by default
  allowed_redirect_hosts: []     # external hosts allowed as redirect_back targets
  login_failure_limit: 20        # failed login callbacks per IP within 15 minutes; negative disables
```

---

## 15. Real IP

```yaml
real_ip:
  # Trusted reverse proxy / load balancer IPs, whose X-Forwarded-For the gateway resolves the real client IP from
  trusted_proxies:
    - "127.0.0.1/32"
    - "10.0.0.5/32"
  # Internal client IPs/ranges allowed to perform east-west instance routing via X-Selector-Sid
  selector_trusted_clients:
    - "127.0.0.1/32"
    - "10.0.0.0/8"
```

* **`trusted_proxies`**: which upstream proxies the gateway trusts when resolving the real client IP from `X-Forwarded-For`. Normally just the specific IPs of your front-facing load balancers. Empty by default: no peer is trusted, `X-Forwarded-For` is ignored and the client IP is the direct connection address. When nginx or another proxy runs on the same host in front of LiteGate, add `127.0.0.1` explicitly.
Per-IP limits use the client address resolved at ingress, never the raw request header. XFF is honored only when the direct peer belongs to `real_ip.trusted_proxies` (or a Unix ingress protected by filesystem permissions). All same-name fields form one chain, scanned right to left for the first untrusted IP; IPv4/IPv6 representations are canonicalized. Invalid or empty boundary hops fall back to the direct peer. The front proxy must overwrite incoming XFF or append the client IP it actually observes on the right of the complete chain. A gateway cannot authenticate client-supplied addresses blindly passed through by its trusted proxy. Do not trust public client networks, `0.0.0.0/0` or `::/0`.

* **`selector_trusted_clients`**: the networks allowed to perform east-west instance routing via `X-Selector-Sid`. Only requests originating inside these ranges may have that header honoured for physical instance isolation; a `X-Selector-Sid` arriving from anywhere else is stripped at ingress, so it cannot be forged externally. If unset, this falls back to `trusted_proxies`.

---

## 16. Other

```yaml
sites_dir: "./sites"
streams_dir: "./streams"
# disable_trace_id: true   # Omitted = automatic: in performance mode no trace IDs unless tracing or the access log is enabled; an explicit true/false wins

# Session-affinity cookie key (32-byte hex). Every node in a multi-node deployment
# must share the same value, or a sticky cookie cannot be decrypted across nodes. Pairs with lb_policy: cookie
sticky_key: ""

# OpenTelemetry distributed tracing (OTLP/HTTP)
# Uses OTLP/HTTP JSON; receivers must return HTTP 200 and an application/json object ({} on success).
# Transient network errors and 429/502/503/504 retry in the background: at most 3 attempts per batch within 10 seconds.
# Honors Retry-After; partial success reports rejected spans and warnings without replaying the batch.
# Permanent failures or exhausted budgets drop the batch. A full bounded queue drops spans without blocking requests.
# Shutdown drains for up to 2 seconds. Delivery is not persisted or guaranteed.
tracing:
  enabled: false
  endpoint: "http://127.0.0.1:4318" # OTLP/HTTP receiver address (/v1/traces is appended)
  service_name: "litegate"
  sample_ratio: 1.0                  # sample ratio 0.0 - 1.0 (1.0 samples everything)
  trust_incoming_sampled: true       # trust the sampled flag on an incoming traceparent
  batch_size: 128
  interval: "2s"

# Passive health checking and outlier detection
passive_health:
  consecutive_failures: 5            # consecutive failures before the node is ejected
  base_ejection_time: "3s"           # first ejection duration
  max_ejection_time: "30s"           # maximum ejection duration under exponential backoff
  ejection_reset_time: "30s"         # how long a node must run cleanly before the duration decays back to the base

# External plugin directory, loaded dynamically
# plugin_config:
#   path: "./plugins"
#   watch: true
```

`sticky_key` is a 32-byte hex key for session-affinity cookies. Every node in a multi-node deployment must share the same value, otherwise a sticky cookie issued by one node cannot be decrypted by another. It pairs with an action's `lb_policy: cookie`.

Under `tracing`, `endpoint` is the OTLP/HTTP receiver (`/v1/traces` is appended automatically) and `sample_ratio` runs from 0.0 to 1.0.

Under `passive_health` (outlier detection), a node is ejected after `consecutive_failures`, held out for `base_ejection_time` growing exponentially up to `max_ejection_time`, and decays back to the base duration after `ejection_reset_time` of stable operation.

---

## 17. Minimal example

```yaml
http:
  port: 80
  https_port: 443

sites_dir: "./sites"
streams_dir: "./streams"

mcp:
  enabled: true
  port: 8080
  diagnose_token: "change-me"   # read-only diagnostics for AI tools

dashboard:
  enabled: true
  port: 9999
  username: "admin"
  password: "$2a$..."
```

---

## 18. Scan protection

`scan_protection` blocks scanners dynamically using a threat score, banning the source IP when it probes sensitive paths (`.git`, `.env`) or non-existent APIs.

```yaml
scan_protection:
  enabled: false                      # master switch, off by default. Can be toggled at runtime from the dashboard or API
  block_duration: "1h"                # ban duration; h/m/s accepted
  max_404_attempts: 6                 # 404 probes tolerated per observation window; beyond it the score rises and blocking starts
  observation_period: "1m"            # length of the sliding observation window
  block_direct_ip: false              # leave false when rolling out; switch to true once no legitimate traffic is affected. Blocks requests reaching the gateway by raw IP with no Host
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

Leave `block_direct_ip` at `false` when first rolling this out, and turn it on once you have confirmed no legitimate traffic is affected; it immediately blocks requests that reach the gateway by raw IP with no Host header.

Field reference:

| Field | Type | Description |
| :--- | :--- | :--- |
| `enabled` | bool | Enable scan protection. Can be toggled at runtime from the dashboard or API. |
| `block_duration` | string | How long a ban lasts, e.g. `"1h"` or `"30m"`. |
| `max_404_attempts` | int | Maximum 404 probes tolerated within the observation window. |
| `observation_period` | string | Length of the sliding observation window. |
| `forbidden_paths` | string[] | Sensitive path prefixes and suffixes. |
| `block_direct_ip` | bool | Block requests that address the gateway by IP directly. |
| `global_rules` | array | Blocking rules pairing a match with an action. Supported actions: `deny`, `tarpit`, `rate_limit`, `score`, `observe`. |

---

## 19. LiteGate Connect

Connect lets a Home node initiate a tunnel to Cloud and publish Home Sites through Cloud ports 80/443:

```yaml
connect:
  server:                         # Cloud node
    enabled: true
    hostname: connect.example.com
    path: /_litegate/connect/v1
    state_file: data/connect-registry.json
    health:
      enabled: false              # Optional: probe published domains end-to-end
      node_name: cloud-node-01    # Unique node name (optional, defaults to hostname)
      advertise_addr: 10.0.0.5    # Cloud address published to LiteDNS / LiteMesh
      advertise_port: 443
      probe_path: /healthz        # Probed through the Connect reverse tunnel
      probe_interval: 5s
      probe_timeout: 2s
      ttl: 15s                    # Used only when service_registration is enabled
      fail_threshold: 2
      max_concurrent_probes: 32
      dns_registration:           # Publish passing domains to LiteDNS KV; default off
        enabled: false
        key_prefix: litedns/v1/records/
        record_ttl: 10
        kv_ttl: 15s
      service_registration:       # Register passing domains as LiteMesh services; default off
        enabled: false
    peers:
      private:
        token_file: /etc/litegate/secrets/private-connect.token
        allowed_domains: ["*.private.example.com"]  # optional when the peer name is a DNS label; it always owns *.private.connect.internal (forward_only Streams only)
        # referenced_by: ["a.example.com"]  # Optional: allow listed Cloud sites to reference this peer via connect://<hostname>
        max_sites: 200
        max_connections: 4096
        sessions: 2
        max_registrations_per_minute: 30

  client:                         # Private node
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

Cloud and Private normally use separate configurations and enable only their respective side. See `docs/en/user/09-advanced/connect.md` for the complete field reference, security boundaries, mTLS, multiple Cloud nodes, token rotation, and rollout procedure.

Health probing does not publish anything unless one of the two registration switches is enabled. `dns_registration` writes one expiring LiteDNS KV record per passing domain and Cloud node; `service_registration` is optional for applications that still use the LiteMesh service-discovery SDK. The switches are independent and both default to `false`.

### 19.1 Forward direct connections (P2P)

When a Forward client reaches a Connect Stream (SSH, databases, SOCKS5, ...), the first connection always goes through the Cloud relay while a direct QUIC path to the Private node is negotiated in the background. Once it is up, new connections use the direct path; if it cannot be established, traffic simply stays on the relay. **P2P is enabled by default**; turning it off on any side (Cloud, peer, Forward site, Private, or Forward client) keeps that traffic on the relay:

```yaml
connect:
  server:
    p2p:
      enabled: true                    # default true; false disables P2P coordination on this Cloud
      reflector_address: ""            # default: share the websecure UDP port (HTTP/3); or a dedicated port such as ":3478"
      public_reflector_address: ""     # reflector address that clients and Private nodes can actually reach, see below
      grant_ttl: 5m                    # direct-path grant lifetime, 2m–30m; clients renew ahead of expiry
    peers:
      private:
        allow_p2p: true                # default true; false forbids direct paths for this peer
  client:
    p2p:
      enabled: true                    # default true; the Private node binds its UDP port on the first direct invite
      listen_udp: ""                   # default: random port; when set, it is bound at startup and failure is fatal
      advertise_lan: true              # advertise LAN addresses to the peer
      advertise_ipv6: true             # advertise global IPv6 addresses
      reflector_address: ""            # optional: override the reflector announced by Cloud
```

Disable it for a Forward site with `forward.p2p.enabled: false`; on a Forward client with `p2p.enabled: false`, `p2p.mode: relay_only`, or `--p2p=false`.

**Reflector address**: to punch through NAT, both ends learn their public mapping from Cloud's UDP reflector. Without `public_reflector_address`, Cloud derives it from `reflector_address` (combined with `connect.server.hostname` when the address is a wildcard such as `:3478`), otherwise from `connect.server.hostname` and the websecure port, and announces it to Forward clients in the `X-Litegate-P2P-Reflector` handshake header. Set `public_reflector_address` explicitly when the derived address is unreachable:

- `connect.server.hostname` resolves to a CDN or a TCP-only load balancer;
- Cloud runs in a container whose published UDP port differs from the internal one;
- the reflector listens on a private address reached through NAT.

An unreachable reflector never breaks connectivity: direct paths are limited to LAN and IPv6, and everything else stays on the relay.

**Notes**:

- With P2P on, a client holding a Forward token learns the Private node's LAN and public addresses, and the Private node learns the client's. On a Cloud shared by tenants that do not trust each other, set `allow_p2p: false` or `forward.p2p.enabled: false` for them.
- Direct paths are only negotiated for Connect Stream targets. When the target cannot use P2P or a side has it disabled, Cloud tells the client to retry after 10 minutes instead of probing continuously.
- On desktops, the Forward client opens a UDP socket the first time it tries a direct path, so Windows or macOS may show a firewall prompt; declining it only keeps traffic on the relay.


## Custom access log templates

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

`template` formats access log stdout, files and webhooks consistently. Leave it empty to preserve existing output. Application logs still use `log.format`; dashboard data remains structured. Rotation, asynchronous output and level filtering still apply.

Without a template, webhooks send the built-in JSON object array with `Content-Type: application/json`. JSON object templates also send JSON object arrays, with custom fields per record. Text templates send newline-delimited text with `Content-Type: text/plain; charset=utf-8`. `batch_size` and `interval` apply to all three modes. Existing text-template receivers expecting the old fixed JSON schema should switch to a JSON template or clear the template.

### Custom JSON objects and batching

A JSON object `template` is compiled at startup. Each record contains only the configured fields, with JSON escaping handled by LiteGate. Webhooks always send a standard JSON object array, even for a single record. Receivers parse JSON once and iterate over the objects.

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

Complete `status`, `size_bytes`, `cost_ms` and `geo_asn` placeholders produce numbers, including quoted complete placeholders. Placeholders embedded in larger strings remain strings. Other fields produce strings; missing strings are empty, and JSON timestamps use RFC3339Nano. Nested objects, arrays and constants are supported; keys must be static. Stdout and files receive one JSON object per line. Text templates retain their existing behavior.

A batch of 100 records is one POST containing 100 objects, rather than 100 POSTs or an array of encoded JSON strings. At low traffic, `interval` flushes partial batches. A single background dispatcher sends serially; bounded queues drop records when full instead of increasing concurrency without limit.

Fields: `timestamp`, `client_ip`, `method`, `path`, `uri` (including the query), `host`, `status`, `size_bytes`, `cost_ms`, `upstream`, `route`, `site`, `trace_id`, `referer`, `user_agent`. Timestamps use the existing structured log timestamp; costs are milliseconds with fractional precision. Empty Referer and User-Agent values become `-`. Missing values become `-`. Newlines, control characters, quotes and backslashes in field values are escaped to prevent forged log lines. Templates must be single-line; unknown or malformed placeholders fail configuration validation. This uses LiteGate `{field}` syntax rather than Nginx `$variables`.

Log settings, including the access log template and destinations, take effect on a successful configuration reload. A matching site and route selects its file. A site-only rule handles other routes on that site. Unmatched records use the default outputs.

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

Structured logs record the named headers and cookies using keep, redact or hash (SHA-256). For client_ip, ip_mask keeps the IPv4 /24 or IPv6 /48 prefix.

### Shared matchers and configuration fragments

`matchers` and `snippets` are not main configuration. Definitions shared across sites live in `sites/_shared.yaml` (in KV mode, the `_shared.yaml` key under the sites prefix); see "Shared matchers and configuration fragments" in the site configuration reference. Writing these keys at the top level of `config.yaml` fails at load time.

## Upstream DNS resolvers

Changes to `resolvers` require a restart in Consul/LiteMesh `config_watch` mode. Filesystem reloads revalidate sites and reject removal of referenced resolvers. Stable ECH publication checks DNS every 30 minutes; failures retry every minute. To disable ECH, stop the instance, run `litegate ech withdraw -config config.yaml` to withdraw owned HTTPS records, then wait for caches to expire. Public-name certificate domains are derived at runtime without changing provider configuration.

```yaml
resolvers:
  corp:
    servers: [192.168.1.53:53, 192.168.1.54:53]
    timeout: 2s
```

Proxy objects and named Services reference this configuration with `resolver: corp`. Servers must be literal IP:port addresses (bracket IPv6); the default per-server query timeout is 2 seconds. Truncated UDP replies retry over TCP. Failed queries try backup servers in the same DNS view; NXDOMAIN / NODATA do not. Explicit resolvers bypass system DNS, hosts and environment HTTP proxies. Unconfigured upstreams retain existing behavior. New connections re-query DNS; existing connections can be reused. See [Upstream DNS](upstream-dns.md).

Set site-level `ech: ech.example.com` or `ech: ech.example.net` to select the public name and its DNS provider; domains are derived automatically. Boolean true is accepted only with one group; false disables ECH. Groups independently manage keys, rotation, DNS publication and KV leases. Default prefixes are litegate/ech/<public_name>/. Root key_prefix is a parent directory; group-level key_prefix is an exact, unique prefix. Legacy single-group configs keep their original state path and litegate/ech/default/ prefix. Site selection reloads live; group configuration changes require restart.

Third-party ECH DNS providers implement `plugin.HTTPSDNSProvider` and register the `https_records` capability. LiteGate owns ECH keys, rotation, KV synchronization, leases and retries; plugins only publish/withdraw public HTTPS records. HTTPS-only providers need separate certificate coverage; their domain selectors are excluded from certificate DNS-01 routing at runtime.
# SSH host certificates

Docker SSH also supports matching `@cert-authority` entries in known_hosts. Host certificates retain strict CA, principal and revocation verification; untrusted certificates never bypass pinned-key verification.


## GeoIP: local MMDB lookups and regional access control

GeoIP supports HTTP and Stream access policies, access logs and scan-protection enrichment. Only MMDB files with GeoIP2/GeoLite2 Country or City schemas in the geographic slot, and GeoIP2/GeoLite2 ASN in the ASN slot, are accepted. Legacy DAT and arbitrary custom MMDB schemas are not supported. Available fields depend on the database and individual records.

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

Configure at least one source. Relative paths follow the process working directory; absolute paths are recommended. The reload interval defaults to `5m`; `0s` disables polling. Country to City upgrades can hot reload; City to Country downgrades require restart. Unchanged rejected downgrades are skipped until the files change. Startup and -t reject missing, incompatible or invalid databases; ordinary configuration reloads validate settings against the active service metadata. Sources update independently: a failed source keeps its previous reader while the other can update. A rejected geographic downgrade remains visible in status until repaired. The protected `/status/json` response includes a `geoip` section with database versions, check/load times and errors; `litegate_geoip_*` metrics provide lookup and reload observations.

Existing named middleware syntax:

```yaml
site: admin.example.com
middlewares:
  regional-access:
    type: geo_access
    config:
      allow_countries: CN
      deny_asns: '64500' # Syntax example; replace with the intended ASN.
      on_unknown: deny
routes:
  - match: {path_prefix: /}
    use: [regional-access]
    action: {type: respond, body: ok}
```

Settings are scalars with comma-separated values. Supported pairs are `allow_countries` / `deny_countries`, `allow_subdivisions` / `deny_subdivisions` (for example `CN-BJ`, requiring a City database), and `allow_asns` / `deny_asns`. Different fields within a group use AND; values within one field use OR. Deny is evaluated first. A configured allow group must match; a deny-only policy permits known nonmatches. Country codes are case-insensitive; ASNs are nonzero uint32 decimal numbers.

Explicit `on_unknown: allow` or `deny` is required for missing records/fields, private or special-purpose addresses and lookup errors. A known false condition takes precedence over unknown within an AND group. An unknown deny group continues to allow: a definite allow nonmatch rejects the request; otherwise the result remains unknown and applies `on_unknown`. With only deny configured, an unknown result also applies `on_unknown`. Missing host service or required sources are configuration errors; missing service also fails closed at runtime.

Client identity uses existing trusted Ingress/`real_ip.trusted_proxies` resolution. GeoIP never independently trusts incoming XFF. Policies and logs share the first request lookup, which decodes both configured sources under one read lock and retains copied results from that generation. Untrusted direct connections cache results by database generation; trusted proxy identities remain request-scoped. Requests without consumers do not attach lookup state.

`log.access_log.geoip: true` adds `geo_country`, `geo_subdivision`, `geo_asn` and `geo_status` under `request` in structured logs. Text templates accept `{geo_country}`, `{geo_subdivision}`, `{geo_asn}`, `{geo_status}` and trigger lookups without the additional log switch. These fields require globally enabled GeoIP.

Operators supply licensed databases and updates; write a temporary file and replace the destination instead of writing partial updates. Deploy the set while stopped if strict cross-file version coordination is required. Each file is limited to 512 MiB. Immutable in-memory copies permit file replacement on Windows; updates temporarily require both old and new sets plus verification time. Requests never call an external GeoIP service.

GeoIP describes the network exit location and is affected by proxies/VPNs. L7 country/ASN routing matchers are supported. Geographic request-header injection and geographic rate limits are not implemented. Stream policies and scan enrichment are described below.

## 9. L4 Stream and scan protection

Streams inline the same policy keys and share the global GeoIP sources:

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

TCP and SOCKS5 check once after the IP ACL and before handshake or backend dialing. UDP checks on session creation, never per packet in an established session. Denied UDP source IPs are cached for 30 seconds, with at most 4096 entries per listener; a database generation change invalidates cached decisions. UDP plugins have no proxy sessions and cache source-IP admission decisions for 30 seconds, also bounded to 4096 entries. Policy edits use existing Stream reloads and do not retroactively terminate TCP/SOCKS5 connections. Streams currently inline policies rather than referencing HTTP named middleware.

Scan protection can add a small risk bonus for selected ASNs:

```yaml
scan_protection:
  enabled: true
  geo_asn_scores:
    64500: 5
```

Replace the example ASN. This requires globally enabled GeoIP and an ASN database. ASNs must be nonzero, and each bonus must be 1–10. Lookups and bonuses occur only while recording existing suspicious activity, at most once per IP per observation window. GeoIP never sets StrongSignal and cannot independently cause a ban. Normal ingress checks inspect existing IP state without querying the databases. Recorded probe events include available `country` and `asn` fields.

The app owns one Service shared by HTTP policies, logs, scan protection and L4. HTTP requests without consumers do not attach lookup state. Untrusted direct connections share lazy results invalidated by database generation; trusted proxies retain per-request identity and results. Startup fully verifies sources once; `-t` shares a separate read-only validation snapshot. Ordinary configuration reloads do not reread or Verify entire databases.

Database hot updates do not re-evaluate established TCP/SOCKS5 connections or UDP sessions. Direct SNI connections retain the peer address. Streams dispatched through Forward/Connect use the supplied connection RemoteAddr, exactly as IP ACLs do. The protocol layer may construct this logical client address from validated source metadata; GeoIP does not separately parse tunnel HTTP forwarding headers. Confirm that this address represents the real client before deployment. Private, loopback or unknown tunnel addresses are rejected with on_unknown: deny.

## 10. L7 upstream routing by country or ASN

Use `GeoCountry("CN")` or `GeoASN("13335")` inside `match.rule`. Multiple string arguments use OR, for example `GeoCountry("CN", "HK")`. Country codes are case-insensitive. ASNs are nonzero uint32 decimal strings without the `AS` prefix. Combine these predicates with paths, methods and `ClientIP()` using existing rule operators and route priorities.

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

Replace the example backends with real services. CN takes priority and selects 9001; remaining requests with known ASN 13335 select 9002; other and unknown clients select 9003. Enable global GeoIP. Country rules require `geoip.database`; ASN rules require `geoip.asn_database`. Missing sources fail configuration validation. Startup and `-t` still fully verify database files.

Routing predicates do not reject requests and have no `on_unknown` setting. Nonpublic/invalid addresses, missing records or fields, and unavailable lookups are unknown. A geographic predicate does not match an unknown result, and `!GeoCountry("CN")` also remains unknown rather than identifying an overseas client. Known false wins in AND; known true wins in OR. Thus `Path("/health") || GeoCountry("CN")` can match through its independent path condition. Configure an explicit fallback route rather than using negation as a fallback.

Country and ASN predicates and all candidate routes share the first lazy result for one routing decision; a concurrent reload cannot mix generations during selection. Put cheap conditions first, for example `PathPrefix("/api") && GeoCountry("CN")`, to avoid lookups on short-circuited branches. Requests without geographic routing, logging or access-policy consumers do not attach lookup state.

`ClientIP()` now prefers the resolved ingress client identity, matching GeoIP behavior. Without ingress metadata it falls back to the connection address and never independently trusts XFF. Configure `real_ip.trusted_proxies` for CDN/LB deployments. Dashboard routing explanations also support these rules through their `client_ip` input.

`geo_access` remains separate access control: a rejection does not try the next route. Remove a site-wide CN-only access policy if overseas clients should reach another backend. Geographic upstream routing is L7 only; L4 continues to use connection admission policies.

When a URL serves different content by geography, disable CDN caching for that path or have the backend set `Cache-Control: private`. LiteGate does not automatically add a geography-aware `Vary` header; a shared cache can otherwise serve one region’s response to another. MCP `lookup_route` accepts `client_ip` to simulate geographic routing; without it the tool reports that the result depends on GeoIP.


## Remote certificate service

`certificate_service` enables site-independent single-hostname CSR issuance and renewal for cross-network devices, including LiteDNS. See `examples/certificate-service.yaml`. Clients initiate HTTPS long polls; private keys stay local. The management endpoint requires a separately provisioned TLS identity (or loopback behind a secured HTTPS proxy), per-client tokens/scopes and a persistent single-process state file. Configuration changes require restart.

API: `GET /v1/certificates` lists authorized resources; `POST /v1/certificates` accepts a single-domain CSR. Devices retain private keys and need no public inbound 80/443 ports. DNS-01 requires publicly verifiable DNS records under a controlled domain. Clients must install certificates and enable TLS for each service. See `examples/certificate-service.yaml` and `docs/zh-cn/user/06-certificates/certificate-service-api.md`. Configuration and authorization changes require restart.

Certificate service requires DNS-01 ACME and rejects `auto_cert.issuer` plugins. Startup validates each client domain scope against actual DNS provider routing (wildcard scopes use a representative hostname). Private ACME CAs must support DNS-01 and be trusted by clients. Failed issuance starts with a 5-minute exponential backoff and respects later CA Retry-After deadlines.


## Global error pages (error_pages)

Top-level `error_pages` intercepts and replaces gateway-wide 4xx/5xx error responses, covering router ingress rejections (`403`, `421`, `429`, etc.), unmatched host `404` responses, and site or route errors not handled more specifically. Site-level `error_pages` takes precedence over global entries, and a route-level `error_pages` list replaces inherited rules (`[]` disables interception).

Each entry specifies `status` (`400`–`599`), an optional `match` rule DSL expression (including `GeoCountry` / `GeoASN` when global `geoip` is enabled), exactly one of `template` or `body`, and an optional `content_type`. Dispatching to an internal route (`route: '@...'`) requires a site and is rejected in global `config.yaml`.

Templates are read and compiled when the configuration loads (`html/template` by default; `text/template` with a `json` helper and JSON validity check for `application/json` or `+json`, exposing `.Status`, `.StatusText`, `.Path`, `.Host`, `.Time`, `.RequestID`, `.TraceID`, `.Route`, and `.Error`). Editing a template file requires a configuration reload; invalid templates fail validation and keep the active configuration.

```yaml
# config.yaml: applies to ingress rejections and unhandled fallback errors; route is site-only
error_pages:
  - status: [403, 421, 429]
    match: 'GeoCountry("CN")'
    content_type: application/json
    template: ./templates/errors/blocked.json
  - status: [404, 502, 503]
    template: ./templates/errors/site-error.html
```

## Cluster TLS and encrypted storage

Custom TLS HTTP entrypoints can enable `http3: true`. Allow UDP on the entrypoint's TCP port. This requires a QUIC-enabled build and an IP listener without inbound PROXY protocol or TCP routes.

Set `tls.shared_session_tickets: true` to share daily ticket keys across nodes using automatic certificates, the same Consul or LiteMesh certificate store and the same storage_secret. Restart to enable it. Resumption is scoped to the entrypoint, SNI and leaf certificate. Client-authenticated TLS uses a fresh handshake.

Nodes read both encrypted formats and default to writing LG_ENC_001. Once every reader supports v2, set the environment variable `LITEGATE_STORAGE_WRITE_VERSION=2` to write LG_ENC_002. Switching back affects subsequent writes only.

HTTP upstream client defaults, buffer size, transport shard count and response-header timeout are applied on reload. New requests select the new transport configuration. Certificate renewal settings (renew_days and check_interval) and the static domains list can also reload. A legacy single DNS provider built from the static list requires a restart to change that list. Changes to the issuer, account or storage still require a restart.

GeoIP can enable lookup, replace verified database files and change its polling interval on reload. A failed validation keeps the previous readers active. Removing an active geographic or ASN source, including downgrading City to Country, requires a restart.

With Consul or LiteMesh certificate storage, nodes share signed OCSP responses. A node verifies the issuer and leaf before reusing a response and schedules refresh after half of its signed validity period has elapsed. A verified revocation starts a replacement order for a configured managed certificate group whose stored leaf still matches.

ECH publishers apply domain-list changes on their next reconciliation after configuration reload. Changing the public name, DNS provider or key store requires a restart.
