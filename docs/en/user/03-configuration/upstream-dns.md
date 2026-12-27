# Upstream DNS

By default, upstream domains use Go's default name resolution. For corporate networks, VPNs or split DNS, define a resolver in `config.yaml`:

```yaml
resolvers:
  corp:
    servers: [192.168.1.53:53, 192.168.1.54:53]
    timeout: 2s
    min_ttl: 0s
    max_ttl: 60s
```

Servers must be literal IP:port addresses; bracket IPv6. The per-server query timeout defaults to 2 seconds. Failed queries try the next server; NXDOMAIN and NODATA do not. Backup servers should provide the same DNS view. The upstream connection timeout and request deadline bound the entire operation.

Reference the resolver from a V2 proxy object:

```yaml
site: app.example.com
proxy:
  to: https://a.b.com
  resolver: corp
```

Or from a named Service:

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

Legacy/advanced proxy actions accept `resolver` alongside `upstream` or `service_name`. Routes referencing a Service cannot override its resolver. Unknown resolver references, including unused Service definitions, fail validation.

HTTP, HTTPS, gRPC, fast HTTP/1, WebSocket/protocol upgrades, FastCGI TCP connections and related active probes use the selected resolver. IP addresses connect directly, and Unix sockets require no DNS. URL, Host and TLS SNI/hostname verification retain their existing semantics.

Explicit resolvers bypass system DNS, hosts and environment HTTP proxies; upstreams without a resolver retain existing behavior. Different DNS configurations have separate transport pools and active health states. UDP queries retry over TCP when truncated; A, AAAA and CNAME records are supported.

Queries share a bounded TTL cache and concurrent identical queries are coalesced, isolated by resolver configuration and record type. Positive answers use the minimum answer TTL, including CNAME dependencies; negative answers use the SOA lifetime when supplied. `min_ttl` defaults to zero (TTL-zero answers are not cached), and `max_ttl` defaults to 60 seconds. Raising `min_ttl` deliberately extends shorter authoritative lifetimes. Canceling one request does not cancel a shared query for other callers. Existing connections can remain open after DNS changes. Successfully recompiled sites use pools keyed by the new resolver settings; in-flight requests retain their old configuration. With the default `static` mode, DNS addresses remain connection candidates rather than separate load-balancing instances.

## DNS endpoint discovery

For request-level balancing across A/AAAA addresses, explicitly select `upstream_type: dns` in a legacy/advanced action:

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

This mode requires an explicit resolver and HTTP(S) targets (or bare host:port targets); it does not accept `service_name` or Unix sockets. Each resolved IP becomes an independent endpoint, so balancing and passive failures operate per instance even with HTTP keep-alive or HTTP/2. The original hostname supplies the TLS identity unless an explicit TLS setting overrides it. HTTP Host forwarding retains the usual route behavior; active probes retain the logical upstream authority.

A background worker refreshes membership using the remaining DNS lifetime, with a 100ms polling floor for zero or very short TTLs. Requests read the published snapshot and apply health and routing filters each time. Surviving instances retain transports and live health, latency and in-flight state; removed instances stop receiving new requests and their cached idle connections close. Existing streams finish naturally. Unused probe targets are reclaimed by the health manager's existing idle GC. Pools unused for ten minutes retire, and client shutdown cancels refresh workers.

DNS query failures fail closed without serving stale membership or using system DNS, with retries backing off from one to thirty seconds. Authoritative empty answers remove membership. A working address family remains usable when the other family fails. DNS discovery is opt-in: configuring only `resolver` does not expand static upstreams.

Filesystem sites recompile on successful global configuration reloads; removing a referenced resolver rejects the reload and preserves the old configuration. In Consul/LiteMesh `config_watch` mode, changing or removing `resolvers` requires a restart and is explicitly rejected during hot reload, avoiding stale resolver bindings.

## SRV discovery

Use `dns_srv` when DNS supplies backend ports, priorities and weights:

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

Supply the complete SRV query name, as a bare name or HTTP(S) URL. Explicit ports, literal IPs, Unix sockets and `service_name` are rejected; ports come from SRV records. The URL scheme selects HTTP or HTTPS, independently of the DNS service label. Paths and query strings are retained.

Each SRV Target expands to its A/AAAA addresses. Matching additional-section addresses avoid redundant queries; omitted address families are resolved through the same configured resolver. Refreshes account for SRV, CNAME and address lifetimes, including additional records. An isolated target lookup failure omits that target while retaining other resolved targets; SRV query failures fail closed. `Target="."` publishes an empty service, and cannot be mixed with live targets in the same answer.

Selection first considers the lowest Priority with eligible instances after active and passive health checks. Within it, smooth weighted round robin selects a Target, then `lb_policy` selects one of that Target's IPs. This preserves target shares regardless of address count. Zero-weight targets act as fallback when no positive-weight target is eligible at that priority; if all weights are zero, targets receive equal shares. `ip_hash` uses weighted rendezvous hashing between Targets and preserves affinity within each Target. Sticky sessions cannot pin traffic to a backup priority while a primary is eligible.

TLS SNI and certificate verification default to the **SRV Target hostname**, never the `_service._tcp` query name. Set an explicit transport TLS server name if certificates identify the logical service instead. Existing HTTP Host forwarding rules still apply; active probes use the Target hostname and SRV port. Priority and weight updates retain live backend state; port changes create new instances. DNS view isolation, TTL caching, concurrent-query coalescing and worker shutdown are shared with `dns` mode.

DoH, DoT and ECH are outside this feature.
