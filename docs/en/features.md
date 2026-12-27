# What LiteGate can do: scenarios and feature list

LiteGate is an application gateway for websites, APIs and private services. A Go binary combines website hosting, HTTP/TCP/UDP proxying, automatic HTTPS, discovery and access governance, with optional business-identity plugins, private-network connections and event integrations.

This page describes current repository implementations, reviewed on 2026-10-30. Start with a scenario, then use the detailed inventory below. Release versions and custom builds may include different modules; follow the linked references for exact configuration and limits.

[Keyword index](keywords.md) · [Documentation](README.md) · [User guide](user/README.md)

## Start with what you want to do

| Your goal | How LiteGate helps | Requirements and next step |
| --- | --- | --- |
| Publish a website, frontend or documentation | Serve static files, SPAs and Markdown; proxy `/api` to an application on the same site | Built-in hosting/proxying; [First site](user/01-getting-started/first-site.md), [Serve](user/04-actions/serve.md) |
| Give applications a shared entrypoint | Route by host, path, method and headers; proxy WebSocket, SSE and gRPC | Configure upstreams and transports; [Proxy](user/04-actions/proxy.md) |
| Govern multiple backend instances | Load balancing, health checks, persistence, retries, breakers, rate limits and mirroring | Route/Service configuration; [Traffic governance](user/05-middleware/traffic-and-upstream.md) |
| Automate HTTPS and wildcard certificates | ACME issuance/renewal with HTTP-01, TLS-ALPN-01 or DNS-01 | DNS-01 needs DNS API access; [Certificate guide](user/06-certificates/certificate-application-guide.md) |
| Accept SaaS customer domains | Obtain certificates on demand for approved domains | Domain authorization policy; [On-Demand TLS](on_demand_tls.md) |
| Publish routes as services come online | Discover Docker/Swarm, Kubernetes, Consul and Litemesh instances; consume tags or platform resources | Platform access and Provider configuration; [Discovery](user/07-discovery/overview.md) |
| Protect internal applications | Basic, API keys, JWT, OIDC or delegation to existing authentication services | OIDC/external auth requires an identity service; [Authentication](user/05-middleware/authentication.md) |
| Send tenants to their assigned clusters | IDS converts verified business identity into instance constraints, preferences and rate limits | Write/compile a business Provider and supply tenant mappings; [IDS](ids-overview.md) |
| Explain a plugin verdict and final backend | Trace route, reasons, filters, fallback, limits, attempts and final response by Trace ID | Real requests and Dashboard Logs; [IDS decision traces](ids-observability.md) |
| Publish services from a private network | Connect nodes dial out to a public gateway; TLS keys can remain private | Public gateway and private Connect node; [Connect](user/09-advanced/connect.md) |
| Reach private databases, Redis or SSH locally | Forward maps approved remote TCP assets to local ports | Local client, server-side targets and token; [Database access](database-proxy-solution.md) |
| Notify a specific user or tenant | One HTTP POST; live push over SSE, offline catch-up, application acknowledgment and redelivery | Compiled NATS plugin and external broker; [NATS capabilities](nats_capability_matrix.md) |

## Relate it to familiar gateway workloads

Common NGINX, Caddy and Traefik workloads provide three ways to understand LiteGate. These are workload mappings, not configuration, plugin or runtime compatibility claims.

| Familiar workload | LiteGate capabilities | What to check |
| --- | --- | --- |
| NGINX-style website/application entrypoint | Static files, proxying, FastCGI, TCP/UDP, caching and traffic controls | Complex rewrites, cache policies and specialized protocols need individual review |
| Caddy-style concise setup and automatic HTTPS | `site:` shorthand, managed certificates, on-demand TLS, local CA, hosting and templates | Domain authorization, DNS modules, storage and custom extensions need configuration |
| Traefik-style dynamic service entrypoint | Providers, tag DSL, Router/Service/Middleware and container/Kubernetes integration | Provider scope, resource fields and annotation semantics need review |

LiteGate also integrates **IDS business routing and diagnostics, Connect/Forward, frontend package publishing, NATS workflows, Dashboard and MCP**. The benefit is reducing integration work; other gateways may achieve similar outcomes through extensions.

## How features are delivered

| Delivery | Meaning | Examples |
| --- | --- | --- |
| Built-in / configurable | Implemented by the project; enable and configure it as needed | Hosting, reverse proxy, ACME, JWT, limits, Dashboard |
| External dependency | LiteGate integrates with a separately deployed or authorized service | OIDC, Redis cache, registries, NATS |
| Plugin / custom | Confirm the module is compiled in, or implement a business Provider | Additional DNS providers, Nomad, custom IDS, storage/exporters |

Check the binary using `litegate plugins list` and `litegate plugins doctor`. A registered plugin does not prove that routes are bound or external dependencies are ready.

## A concrete multi-tenant IDS example

All customers call `api.example.com/orders`. A business Provider verifies the caller and returns “cluster=a only, prefer v2, 20 QPS.” The gateway enforces those conditions within the selected Service and records the actual route.

- Match is a hard boundary: an empty cluster-a pool does not fall back to cluster b.
- Meta is soft: missing v2 falls back to the complete eligible cluster-a pool, potentially including other versions. Mandatory version isolation belongs in Match.
- Per-subject QPS is rate control, not monthly billing or transactional charging.
- Header projection can pass tenant/database references. Applications still own database connections, data authorization and user authentication.
- Logs explain the decision, effective constraints, candidates, fallback, attempts and final response.

IDS cannot replace the Router-selected Service or return an arbitrary target URL. Go Providers are trusted concurrent code. Optional response hooks can support login/refresh/logout workflows, while the plugin owns sessions and storage. See the SaaS example (`examples/ids-saas-session/README.md`).

## Scope to understand before choosing

- LiteGate is pre-1.0. A feature implementation is not a blanket production, compatibility or scale certification.
- Gateway API support is field/resource scoped, without a full-conformance claim or complete ingress-nginx annotation compatibility.
- The lightweight WAF does not inspect request bodies; IDS is not a general network intrusion detector.
- Replicas do not automatically share all state. Configure shared cache, limits, sessions and certificates separately; some breaker/ban state remains local.
- Shared-port SNI routing requires a TLS-first protocol. Use an appropriate Forward workflow for SSH or database protocols that begin in plaintext.

The full inventory below links to configuration and detailed boundaries.

## 1. Entrypoints and protocols

HTTP/1.1, HTTP/2 and HTTP/3 client entrypoints; HTTPS, multiple and wildcard domains; WebSocket, SSE and gRPC proxying; TCP/UDP streams and TLS SNI routing. L4 TLS passthrough and HTTPS can share port 443. Upstream protocols require the appropriate transport configuration.

MySQL/PostgreSQL upgrade TLS after a plaintext handshake, while SSH has no TLS ClientHello: use Forward for these assets rather than direct SNI multiplexing.

References: [Entrypoints](user/03-configuration/entrypoints.md), [Proxy](user/04-actions/proxy.md), [L4](user/03-configuration/l4-guide.md), [Shared 443](user/09-advanced/shared-443-l4-stream.md).

## 2. Sites, routing and configuration

Unified `site:` YAML supports shorthand and explicit routes/actions, multiple YAML documents, and compatibility with legacy `domain:` and `.lite.yaml` formats. Routing includes host, path, prefix, method and header conditions, priorities, rewrites, prefix stripping, redirects, request/response headers and custom responses. Named services and two-layer routing combine gateway routes with discovered instances and service policies.

Configuration operations include hot reload, validation, control APIs and release controls. The service-tag DSL supports shorthand and named routers, services, middleware, transports and entrypoints, with previews and diagnostics.

References: [Site configuration](user/03-configuration/site-config.md), [Routing priority](user/02-concepts/routing-priority.md), [Services](user/03-configuration/services.md), [Two-layer routing](user/09-advanced/two-layer-routing.md), [Release control](release_control_guide.md), [Tag reference](user/03-configuration/tag-reference.md).

## 3. Reverse proxy and traffic governance

Static/discovered upstreams and HTTP Unix sockets, including constrained `{host}` filename templates. Balancing policies: `round_robin`, `ip_hash`, `weighted`, `weighted_round_robin`, `p2c`, `least_conn`, `cookie`. Cookie/header session persistence, weighted named-service compositions and failover have source/protocol restrictions.

Active health checks, timeouts, conditional replay-safe retries and backoff, concurrency limits, circuit breakers, proxy caching/revalidation, compression, bandwidth controls, upstream DNS, TLS verification, SNI and mTLS are available.

Unix HTTP upstreams currently exclude upstream TLS, HTTP/2 and active health checks. Retries depend on methods, errors/status codes and body replayability.

References: [Proxy](user/04-actions/proxy.md), [Traffic governance](user/05-middleware/traffic-and-upstream.md), [Circuit breaker](user/09-advanced/circuit-breaker.md), [Proxy cache](user/05-middleware/proxy-cache.md), [Upstream DNS](user/03-configuration/upstream-dns.md), [Swarm limits](docker_swarm_capability_matrix.md).

## 4. Websites, files and applications

Static hosting, SPA fallback, file caching/precompressed assets, Markdown documentation sites, directory browsing, WebDAV, server templates and extensible template functions, PHP/FastCGI, frontend KV package publishing/versioning, status pages, responses and redirects. Extensible [file storage](file-storage.md) supports MinIO instances with separate buckets, prefixes and credentials.

References: [Serve](user/04-actions/serve.md), [Markdown](user/04-actions/markdown.md), [List](user/04-actions/list.md), [WebDAV](user/04-actions/webdav.md), [Templates](user/04-actions/template.md), [PHP](fastcgi_config.md), [KV publishing](serve_kv_mode.md), [Status](user/04-actions/status.md).

## 5. HTTPS, certificates and DNS

Native ACME issuance/renewal supports HTTP-01, TLS-ALPN-01, DNS-01 and wildcard certificates. On-Demand TLS supports authorized custom domains. Private PKI includes local/LAN CA, mTLS and Connect CSR delegation. Credential facilities include CredKeeper, Sealed Secrets and credential references.

Default DNS providers are Aliyun, Tencent and Cloudflare; libdns/custom DNS plugins extend them. DDNS supports A/AAAA and multiple nodes. TLS 1.3 ECH includes associated DNS HTTPS record publication and key management.

TXT support does not imply A/AAAA or HTTPS record support. ECH also requires compatible clients and DNS resolution.

References: [Automatic certificates](user/06-certificates/auto-cert.md), [On-demand](user/06-certificates/on-demand-cert.md), [Local CA](user/06-certificates/local-ca.md), [LAN CA/mTLS](user/06-certificates/lan-ca-and-mtls.md), [CSR delegation](user/06-certificates/connect-csr-delegation.md), [DNS providers](user/06-certificates/dns-providers.md), [DDNS](user/06-certificates/ddns.md), [ECH](user/06-certificates/ech.md), [CredKeeper](user/06-certificates/credkeeper.md), [Sealed Secrets](user/06-certificates/sealed-secrets.md).

## 6. Authentication, security and tenants

Basic Auth, API keys, JWT, OIDC/OAuth2, Forward Auth, Remote Auth, Authelia/Authentik integration and single-callback OAuth. IP/GeoIP controls, rate limiting, body/concurrency limits, WAF, scan protection, CSRF and CORS provide request governance.

IDS providers implement business identity/tenant decisions, allow/deny behavior, upstream selection and tenant governance. Go providers and an OpenAPI MD5 compatibility provider are available. IDS here describes the project's identity/decision contract, not a general network intrusion detection system.

References: [Authentication](user/05-middleware/authentication.md), [Forward Auth](user/05-middleware/forward-auth.md), [WAF](user/05-middleware/waf.md), [Scan protection](user/05-middleware/scan-protection.md), [IDS](ids-overview.md), [IDS governance](user/05-middleware/ids-governance.md).

IDS request diagnostics are available in Dashboard Logs: filter by Trace ID/provider/route/upstream and expand decisions, pool filtering, fallback, rate limits, attempts and final responses. See [IDS decision traces](ids-observability.md).

## 7. Discovery and container platforms

Consul, Litemesh, Docker, Kubernetes and extensible discovery providers; tag-driven routing, Magic Ingress and catalog updates. Docker/Swarm supports network/port selection and named HTTP/TCP/UDP resources. Nomad is available through a discovery plugin that must be compiled in.

Kubernetes covers Service/EndpointSlice, Ingress/IngressClass, Secrets/status, GatewayClass/Gateway, HTTPRoute/GRPCRoute/TLSRoute/TCPRoute/UDPRoute, ReferenceGrant, BackendTLSPolicy, LiteGateTrafficPolicy, authentication resources, Helm/RBAC, Lease election and readiness.

Gateway API support is resource/field scoped, not a complete conformance claim; only a subset of ingress-nginx annotations is supported. Lease election does not synchronize in-memory rate-limit or breaker counters across replicas.

References: [Discovery](user/07-discovery/overview.md), [Magic Ingress](user/09-advanced/magic-ingress.md), [Docker](litegate_docker_provider_deployment_guide.md), [Swarm](docker_swarm_capability_matrix.md), [Kubernetes capabilities](litegate_kubernetes_capabilities.md), [Kubernetes usage](litegate_k8s_usage_guide.md), [Nomad](user/07-discovery/nomad.md).

## 8. Private publishing and remote assets

Connect publishes private services through outbound connections to a public gateway, allowing TLS keys to remain private. Forward provides token-authenticated TCP mappings, multiple local mappings and connection recovery. The Forward Proxy ingress plugin provides HTTP CONNECT with target ACLs. Connect has CLI and HTTP management interfaces.

References: [Connect](user/09-advanced/connect.md), [Connect scenarios](user/09-advanced/connect-scenarios.md), [Forward comparison](forward-vs-forward-proxy.md), [Database access](database-proxy-solution.md), [Connect CLI/HTTP](user/09-advanced/connect-cli-http.md).

## 9. Business notifications and NATS

Your backend sends one HTTP POST. Online users receive it at once, offline users catch up when they return, and verified tenant and user identity decides who receives it. Start with the [notification guide](user/09-advanced/event-notification.md).

HTTP-to-NATS request/reply, Core publish and JetStream publish; browser SSE subscriptions, JWT authentication and constrained subject templates. Reliable delivery includes durable consumers, offline delivery, explicit ACK/redelivery, publish idempotency keys, scheduled delivery/cancellation. Plugins can subscribe to declared subjects and perform cache updates/Resync.

An external NATS Server and compiled NATS plugin are required. Default Make builds include NATS; `NATS=0` excludes it. General account management, KV/Object Store, dead-letter queues and general consumer management are outside this integration. Core publication does not establish persistence; reliable consumers must handle duplicates.

References: [Capability matrix](nats_capability_matrix.md), [SSE](user/04-actions/nats-sse.md), [Reliable notifications](user/04-actions/nats-events.md), [Events](user/09-advanced/event-notification.md), [JWT integration](user/09-advanced/notify-jwt-integration.md).

## 10. Observability, administration and deployment

Dashboard and API expose sites, routes, health, certificates and diagnostics. Prometheus metrics, Grafana panels, access logs, Trace IDs and debugging support operations. MCP SSE supports configuration/site management, tag previews, validation, reload and diagnostics.

Deployment options include a single binary, Docker, systemd, Kubernetes/Helm and Windows/Linux/macOS builds; documentation covers shared state/HA, health checks, benchmarking and troubleshooting.

References: [Dashboard](user/08-observability/dashboard.md), [Metrics](user/08-observability/metrics.md), [Access logs](user/08-observability/access-log.md), [Trace IDs](user/08-observability/trace-id.md), [MCP matrix](litegate_mcp_capability_matrix.md), [Production](user/10-deployment/production.md), [HA/state](user/10-deployment/ha-state.md).

## 11. Plugin extensions

`litegate build --with ...` compiles third-party modules; `--dns ...` adds DNS providers. Inspect builds with `plugins list` and `plugins doctor`.

Extension points include Action, Middleware, Load Balancer, Discovery, DNS, IDS, Ingress, Stream, Response Filter, Upstream Transport, KV, Config Source, File Storage, Cert Issuer, Access Log/Trace/Metrics Exporter and Template Function. An interface does not imply a default implementation for every third-party integration.

References: [Overview](user/12-plugins/README.md), [Authoring](user/12-plugins/authoring-guide.md), [Build/CLI](user/12-plugins/build-and-cli.md), [Interfaces](../../pkg/plugin/extensions.go).

## Maintenance scope

This inventory excludes planned features and historical design proposals. Primary implementation areas: `internal/action`, `internal/middleware`, `internal/config`, `internal/loader`, `internal/provider`, `internal/connect`, `internal/forward`, `internal/plugins/nats`, `pkg/plugin` and `pkg/litegate`, checked alongside the linked capability references. See the [keyword index](keywords.md) for configuration names, tags, CLI options and MCP tools.
