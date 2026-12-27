# Web Dashboard

## Deploy under a shared domain

The publishing portal on the dashboard port retains `/publish`, `/api/publish/`, and the publish host's root path independently of `base_path`. The dashboard's Prometheus endpoint moves with the prefix, for example to `/_litegate/metrics`; update the scrape path if you previously scraped `/metrics` on the dashboard port. The separate metrics listener is unaffected.

Paths on the same domain share a browser origin. Cookie Path restricts where cookies are sent, but does not isolate scripts: XSS in a business application can use an administrator's session to call dashboard APIs. Use this deployment only when you trust all business content on that origin.

Changing `base_path` requires a restart. Runtime reload rejects dashboard configuration changes, logs that a restart is required, and keeps the previous configuration.

`dashboard.base_path` defaults to `/`; omitted or empty values preserve existing behavior. Login, APIs, assets and session cookies use the configured prefix. Restart after changing it.

```yaml
dashboard:
  enabled: true
  port: 9999
  base_path: /_litegate
  # Keep your existing username/password authentication settings.
```

The dashboard still listens on its own port. Add this path proxy to your existing business site while retaining its other routes:

```yaml
site: example.com
/_litegate:
  proxy: 127.0.0.1:9999
  strip_prefix: false
```

Open `https://example.com/_litegate/`. The proxy must preserve the prefix. The entry redirects to `/_litegate/status`, or `/_litegate/login` when authentication is required. A non-root prefix disables the business listener's legacy `/login` and `/api/login` dashboard shortcuts.


LiteGate includes an integrated, real-time **Web Dashboard**, providing system administrators and SRE teams with a visual console to monitor gateway metrics, hot-reload site configurations, and analyze traffic logs directly in standard web browsers.

---

## 1. Activation & Settings

Configure the Dashboard port and Bcrypt credentials globally inside `config.yaml`:

```yaml
dashboard:
  enabled: true
  port: 9999           # Ingress port for dashboard access
  username: "admin"
  password: "$2a$..."  # Cryptographic password hash generated via Bcrypt
```

---

## 2. Core Functional Modules

### Real-Time Telemetry (`Status`)
- **System Metrics**: Host CPU load, physical memory footprint, active Go Goroutines, and garbage collection metrics.
- **Traffic Overview**: Real-time RPS (Requests Per Second), total accumulated request counts, and active concurrent TCP connections.
- **SSL/TLS Auditing**: Visual countdowns and alerts tracking TLS certificate expiration dates for all bound domain names.

### Ingress Site Management (`Sites`)
- **Hot-Reload Editor**: Modify L7 site YAML routing rules directly inside the browser editor; changes take effect instantly across the gateway cluster without restarting.
- **Site Diagnostics**: Real-time HTTP error rates (5xx counts) and request processing latencies (latency percentile tracking) per host domain.

### Service Discovery Catalog (`Discovery`)
- View active upstreams and discoverable endpoints from Litemesh, LiteDeploy, Docker, Consul, Kubernetes, Discovery Agent, and external Discovery Provider plugins.
- Audit active target pod IP bindings mapped behind L7 routing rules.
- The Control Plane Providers section creates one card for every successfully loaded Discovery Provider plugin instance and shows its Watch/Namespace/Tags/Metadata capabilities. Provider configuration and secrets are never included in dashboard status data.

### Compiled Plugins
- Lists Action, Middleware, LoadBalancer, KV, DNS, IDS, and Discovery plugins actually registered in the running binary.
- Shows registration name, kind, version, public API version, and capabilities. Legacy plugins without a manifest are marked as compatibility unknown.
- When a manifest supplies `ConfigExample`, its card shows the description plus an expandable, copyable setup snippet. Official plugins such as NATS, OpenAPI MD5 and forward proxy provide configuration references.
- This inventory means “compiled and registered”; Discovery Provider connection health remains visible under Control Plane Providers and Discovery Mesh.

### Connect Network
- Shows each peer's online sessions, registration generation, active connections, and published hostnames.
- CLI HTTP hostnames report **Registration** and **Cloud TLS** separately, so an accepted registration is not mistaken for working public HTTPS.
- Cloud TLS reports `ready`, `eligible`, `issuing`, `failed`, or `missing`, with exact/wildcard coverage, source, ACME challenge, expiry, and failure details where available.
- Full Connect Sites terminate TLS on Home. Cloud TLS status applies only to hostnames published with `litegate connect http`.
- **P2P Direct Observability**: the summary bar displays the Cloud UDP reflector (`P2P reflector · UDP ...` or amber `P2P: LAN/IPv6 only` warning), each Stream hostname shows `DIRECT`, `P2P READY`, or `RELAY`, and traffic badges track Cloud-relayed `Relay ↑↓` separately from `Direct ↑↓` bytes that bypass Cloud.
- **Private "Connect services" Form**: Private nodes running `connect.client` expose a **Connect services** button in the Connect panel to manage `forward_only` TCP and policy-bounded SOCKS5 (`allowed_destinations` / `denied_destinations`) services (`connect-<id>.yaml`), with automatic `<id>.<peer>.connect.internal` hostnames, live Cloud sync badges, and Release Control draft support without touching hand-written Stream files.

### Releases & Forward Service Groups (`Releases → Configure Forward`)
- The Releases view includes a **Configure Forward** modal to publish multi-service Forward groups combining Cloud-local TCP targets and Private Connect Streams (with `[SOCKS5]` markers), featuring live certificate/DNS checks, one-time token download/rotation, per-group `forward.p2p.enabled` control, v2/v3 transport selection, and the ready-to-run `litegate forward sync --run` command.

### Telemetry Stream (`Logs`)
- Real-time access log tails.
- Integrated search filters to trace and locate specific error payloads.

---

## 3. Production Security Hardening

> [!WARNING]
> **Dashboard Security Hardening Guidelines**:
> 1. **Deactivate Defaults**: Change the default `admin` username.
> 2. **Strong Bcrypt Pacing**: Ensure the password uses a strong Bcrypt hash with high computational costs.
> 3. **Firewall Limits**: Restrict ingress access to the Dashboard port to specific administrative IP ranges (e.g., nesting an `ip_restriction` check on the dashboard routing table).
> 4. **Protect diagnostic details**: Connect Cloud TLS failures include original ACME errors that may contain internal hostnames, provider details, or network information. Do not expose the Dashboard or its status endpoint to untrusted users.

---

## Further Reading
- [How to Generate Password Hashes](../../user/01-getting-started/installation.md)
- [Prometheus Ingestion Specifications](./metrics.md)
- [Publish an HTTP Service with the CLI](../09-advanced/connect-cli-http.md)
- [Forward and Connect: Crossing Networks & P2P Overview](../09-advanced/forward-and-connect.md)

## Configuration changes and data freshness

Preview returns a `revision`; Dashboard sends it as `expected_revision` when saving. A concurrent change to the same file/draft returns 409 and preserves editor contents for another preview. Preview failures stop saving. With release control, the baseline is the current draft, or active configuration when creating the first draft.

Local saves use a same-directory temporary file, sync and replacement, preserving permissions and a backup. Brief Windows sharing violations receive bounded retries. API saves serialize revision checks; Consul/Litemesh use CAS. External editors do not participate in the process lock; avoid concurrent external writes to the same file.

Shared previews expand filesystem and accepted source documents against old/new definitions and report effective site/route changes, respecting local overrides. Other unpublished draft edits and future discovery changes still require full release validation.

Without release control, `data.activation` distinguishes `pending`, `applied`, `failed` and `superseded`. Failed application means the file was saved but runtime application was incomplete; `superseded` means another writer changed the file during reload, so preview it again. Runtime `config_reload` reports `rejected` for pre-publication rejection, `degraded` for reconciliation failure after publication (up to two automatic retries), and `success` for completed synchronous reload steps. Certificate/DNS readiness remains asynchronous and is shown in its own panels.

Use `GET /api/runtime` to check `config_reload.route_generation`. This process-local counter advances when a new HTTP routing table is published. Rejections before publication leave it unchanged. `draining_route_generations` counts older tables still serving requests and is omitted when zero. Long-lived requests can keep a table alive. A table is never released while a request still uses it. LiteGate logs a warning when more than 8 older tables are in use, which points to long-lived connections or very frequent reloads. The counter resets on restart. Use the stored configuration `revision` to compare nodes.

To transfer an extra HTTP site port to a TCP Stream or back, remove the previous listener and declare the replacement in the same update. LiteGate reuses the underlying TCP socket when both the bind address and network interface match. If the addresses differ but overlap (such as `:80` and `10.0.0.1:80`) and cannot be bound together, the old listener is released first, new connections may be refused briefly, and a failed reload binds it again. The replacement starts accepting requests after validation and route publication. A failed bind leaves the old listener serving. This handoff applies to built-in TCP listeners and excludes UDP, external listener plugins and interface changes.

Local failures do not hold back other changes. A site whose certificate cannot be read keeps the certificate it is serving, or has no HTTPS if there is none. A discovered site or Stream whose port cannot be bound is skipped and the state becomes `degraded`. A site on a port owned by a Stream stays inactive with a warning: it neither routes nor contributes TLS policies. This applies to every configuration source, whatever the order of publication, and the latest version of the site becomes active again with the reload that releases the port. A local file takes precedence over a site of the same name from another source, which becomes active again once the file is removed. If HTTP/3 loses its UDP port while the port changes hands, HTTPS keeps serving over TCP, the state becomes `degraded` and later reloads retry. When two other sources, such as a KV snapshot or a single KV document and a plugin, declare the same site, the one published later is rejected. A Stream whose name or listener conflicts with a Stream of another source rejects the whole reload. A port declared in configuration files that cannot be bound still rejects the whole reload. With Consul/LiteMesh snapshots, a rejected local main config does not block KV site updates; the state is also `degraded`.

Consul/LiteMesh saves using individual KV documents (without a snapshot) return `pending` until the watcher applies them; matching stored content does not confirm runtime activation. Snapshot-backed saves can report `applied` after synchronous reload.

Runtime, DDNS and release history show the last data timestamp. Failed refreshes or data older than one minute display `STALE`, retaining previous data for troubleshooting. Disabled release control stays hidden, and failed DDNS refreshes preserve the panel's previous visibility.


## Remote certificate service

Security includes a node-local Remote Certificate Service panel for `certificate_service`.
It shows listener/runtime state, registration and failure counts, expiry, client authorization
scopes and resource usage. Search/filter registrations and open details for certificate validity,
issuance stage, fingerprint-based installation reports, retry deadlines and sanitized diagnostic advice.
These are separate states: failed renewal does not invalidate the existing certificate; an installation
ACK is a client report, not a live TLS probe.

Administrators can request renewal, download public certificate chains or unregister a resource.
Renewal respects failure backoff, CA limits and the 24-hour manual renewal cooldown.
Writes require the current resource version. Unregistering does not revoke a certificate;
a running device may register again. Neither dashboard reads nor administrator renewals refresh
device activity leases; inactive devices must reconnect before an administrator can renew.

Each registration retains its latest 20 state transitions across restart. Existing registrations
are not given fabricated history. Administrator operations and deletion outcomes are logged server-side.
Device tokens, credential references, CSRs and private keys are not returned to the page.
This panel does not aggregate other nodes. Client authorization changes still require a config edit and restart.
