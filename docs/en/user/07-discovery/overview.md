# Service Discovery Sources Overview

LiteGate backend discovery includes `litemesh`, `litedeploy`, `docker`, `consul`, and `discovery`, with additional sources such as `nomad` through Discovery Provider plugins. After ingestion, all of them are normalized into the same `ServiceEndpoint` model, then the same `litegate.*` tags drive routing, upstream pools, authentication, IDS, mTLS, and observability.

The tag system is not owned by a single provider. Tags can come from Docker labels, Litemesh/LiteDeploy/Consul tags or metadata, or metadata returned by an external discovery agent. LiteGate only needs the normalized service name, instance address, health state, tags, and metadata.

## 1. Source Matrix

| Source | Config value | Connects to | Update mode | Best fit |
| :--- | :--- | :--- | :--- | :--- |
| Litemesh | `provider: litemesh` / `upstream_type: litemesh` | Litemesh Agent | SSE push | Litemesh environments, mTLS, frequent instance changes |
| LiteDeploy | `provider: litedeploy` / `upstream_type: litedeploy` | LiteDeploy Agent or cluster endpoints | SSE push | Services and metadata managed by LiteDeploy |
| Docker | `provider: docker` / `upstream_type: docker` | Docker Daemon socket | Docker event stream | Single-host Docker or Swarm using container labels |
| Consul | `provider: consul` / `upstream_type: consul` | Consul Agent / Catalog | Catalog sync | Existing Consul catalog and health checks |
| [Nomad](nomad.md) | `provider: nomad` | Nomad HTTP API | Startup scan + 30-second polling | Native Nomad registrations through a direct plugin |
| Discovery | `provider: discovery` / `upstream_type: external` | `camodns_discovery` or compatible agent | Blocking query | Aggregating heterogeneous registries such as Docker, K8s, Nacos, Etcd, and Litemesh |

> [!NOTE]
> `provider: discovery` maps to LiteGate's external discovery client at runtime: the HTTP blocking-query adapter for `camodns_discovery` or a compatible aggregation layer. The Nomad plugin connects directly to the Nomad API instead.

## Synchronization, degradation, and readiness

Catalog synchronization separates remote directory queries from instance queries, with a 10-second budget for each phase. Sources query independently, with up to 32 instance queries per source, so a slow source cannot consume another source's query slots. The complete scan retains its 30-second deadline. Discovery Provider plugins must honor context cancellation.

Failures and timeouts retain each source's last successful snapshot; successful directory and instance lists update membership. LiteDeploy validates HTTP status, business `code: 200`, and an explicit `data` array, rejecting malformed or oversized (over 16 MiB) full responses. Full snapshots and deltas share per-instance validation: unsupported names (such as names containing a colon), protocols (such as `websocket`), addresses, or ports skip only that instance and record its service error. Other instances continue updating. Skipped full-snapshot instances are removed; a delta that makes an existing instance unsupported also removes it. A valid full response completes synchronization even when every instance is skipped. Plugin publication rejects late older results, including lookups for services removed by a newer directory.

With Catalog enabled, initial synchronization waits at most 60 seconds. Sources can publish earlier when synchronized. At the deadline, pending initial queries are canceled and the gateway publishes available snapshots and local static configuration while incomplete sources keep retrying. Kubernetes caches that have not completed their initial sync are excluded from routing until they recover. A successful empty snapshot completes synchronization; an open connection or a single delta does not replace a full sync. The timeout only relaxes discovery completeness: configuration commit and route/listener publication must still succeed. Every independent readiness check must pass, including Litemesh mTLS certificate and policy readiness. Later transient discovery failures do not revoke the initial publication latch.

Dashboard source cards distinguish `Initializing`, `Active`, `Degraded`, and `Stopped`, showing the last accepted data timestamp, its age, and when degradation began. Last success does not mean every service is fresh. Success for one service cannot clear another service's or watch stream's failure. LiteDeploy instance validation errors appear per service in `service_errors`, without marking the entire synchronizing source as failed. Readiness after the startup timeout does not mean every source has synchronized; these statuses identify outstanding failures. Snapshot age alone does not imply a fault. Stopping external discovery cancels in-flight requests and retry waits.

## 2. How Tags Flow

```mermaid
flowchart LR
    L["litemesh / litedeploy / docker / consul / discovery / nomad"] --> M["service name + instances + health + tags/metadata"]
    M --> C["CatalogLoader / DiscoveryClient"]
    C --> T["litegate.* tag parser"]
    T --> R["dynamic routes, upstream pools, IDS, mTLS, governance"]
    R --> P["proxy / stream forwarding"]
```

Common tag responsibilities:

| Tag scope | Purpose |
| :--- | :--- |
| `litegate.http.host/path/path_prefix/strip_path` | Shortcut: forward one domain to this service |
| `litegate.http.routers.<name>.*` | Declare Host/path rules and reference IDS, Middleware, and Service resources; attached to web and websecure by default |
| `litegate.entrypoints.<name>.*` | Open a new HTTP listener; the port must be in `service_discovery.tag_entrypoints.allowed_ports` |
| `litegate.http.services.<name>.*` | Declare discovery, selectors, balancing, health checks, retry, and circuit breaking |
| `litegate.http.middlewares.<name>.*` | Declare reusable request/response processing |
| `mtls`, `mtls_port`, `spiffe_id` | Declare Litemesh mTLS backend access |
| `sid`, `env`, `version`, etc. | Drive canary routing, tenant isolation, and IDS-selected physical steering |

## 3. Discovery and camodns_discovery

The `discovery` source connects to `camodns_discovery`. LiteGate treats it as an HTTP agent compatible with Consul Catalog semantics and consumes blocking-query style endpoints such as:

- `GET /v1/catalog/services`
- `GET /v1/health/service/:service_name`

The point of blocking query is to avoid tight polling loops. The agent can hold the request until its service index changes, then return the new index and instance list. This lets an external aggregation layer normalize Docker, K8s, Nacos, Etcd, Litemesh, and other registries into a service catalog LiteGate can consume.

```yaml
service_discovery:
  catalogs:
    - enabled: true
      provider: discovery
      url: "http://127.0.0.1:55500"
      namespace: "default"
```

If `camodns_discovery` itself is registered in Litemesh or Consul, LiteGate can resolve the discovery agent by service name first, then consume its blocking-query API:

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

## 4. Choosing a Source

| Current environment | Recommended source |
| :--- | :--- |
| Backends already use Litemesh and need mTLS | `litemesh` |
| Releases are managed by LiteDeploy | `litedeploy` |
| Services mostly run on Docker / Swarm | `docker` |
| Consul Catalog and health checks already exist | `consul` |
| Multiple registries need to be aggregated before LiteGate consumes them | `discovery` + `camodns_discovery` |

## Further Reading

- [Site YAML V2: Integrating Discovery Sources, Tags, and V2](../03-configuration/site-yaml-v2-concepts.md#14-integrating-discovery-sources-tags-and-v2): routing responsibilities, Hybrid merging, conflicts, and decommissioning
- [Tag DSL](../03-configuration/tag-dsl.md)
- [Proxy Action](../04-actions/proxy.md)
- [Consul Discovery](./consul.md)
- [Litemesh Discovery](./litemesh.md)
- [Litemesh mTLS](./litemesh-mtls.md)
- [Docker Provider Deployment Guide](../../litegate_docker_provider_deployment_guide.md)

## Traffic protection on registered services

Register this identical resource tag set on every orders instance. Rate limiting admits at most 100 requests per client IP in a one-minute sliding log window. Circuit breaking tracks completed upstream outcomes independently per backend address over 30 seconds, opening at 20 samples and a failure ratio of 0.5. Rate-limit window accepts a duration (1m) or integer milliseconds; breaker window is integer seconds (30). Deregistration removes an instance after the discovery update reaches the gateway; requests during that propagation interval can still fail. Backend failures remain breaker samples. Do not mix named resources with shortcut tags.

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

For MCP generation, read `get_config_guide(topic="traffic")`, then run `preview_service_tags`: errors must be fixed; review warnings before applying. For YAML, run `validate_site_config` before `save_site_config`.
