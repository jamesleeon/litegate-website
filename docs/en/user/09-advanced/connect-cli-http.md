# Publish an HTTP Service with the CLI

`litegate connect http` publishes a single LAN HTTP/HTTPS upstream, such as a NAS, audit service, or development server. Home initiates the connection to Cloud, so it needs no inbound port and no LiteGate Site configuration.

## How it works

```text
Browser --HTTPS--> Cloud LiteGate --Connect tunnel--> CLI --HTTP/HTTPS--> LAN upstream
```

Public TLS terminates on Cloud. The Dashboard therefore reports two separate states:

- **Registration**: whether Cloud accepted the hostname and the tunnel is online;
- **Cloud TLS**: whether Cloud has a usable certificate for that hostname.

Both must be healthy before public HTTPS works. A successful CLI registration alone does not prove that TLS is ready.

## 1. Configure Cloud

Generate a token:

```bash
litegate connect token --output /etc/litegate/secrets/home-connect.token
```

Authorize the peer in the Cloud configuration:

```yaml
connect:
  server:
    enabled: true
    hostname: connect.example.com
    path: /_litegate/connect/v1
    peers:
      home:
        token_file: /etc/litegate/secrets/home-connect.token
        allowed_domains:
          - "*.home.example.com"
        max_sites: 20
        max_connections: 512
        sessions: 2

auto_cert:
  enabled: true
  email: ops@example.com
  on_demand:
    enabled: true
    max_certs_per_hour: 10
    max_certs_per_day: 50
```

`allowed_domains` is the peer's authorization boundary. Each CLI process must register one **exact hostname**; HTTP registrations cannot contain wildcard hostnames. The wildcard above only describes the allowed namespace.

## 2. Configure DNS and certificates

Point both `connect.example.com` and the published `audit.home.example.com` hostname at Cloud.

Cloud can provide TLS in these ways:

| Method | Best for | Dashboard result |
| --- | --- | --- |
| Installed exact or SAN certificate | Existing enterprise certificates | `ready · exact` |
| Installed `*.home.example.com` wildcard | Many services under one suffix; recommended | `ready · wildcard` |
| On-demand with HTTP-01 | A few exact names and public access to Cloud ports 80/443 | `eligible/issuing`, then `ready` |
| On-demand with a matching DNS provider | DNS-01 or environments where HTTP-01 is unavailable | Shows `dns-01:<provider>` |

When `auto_cert.on_demand.enabled` is enabled, Cloud asynchronously pre-issues a missing certificate after accepting a new CLI HTTP registration. The registration ACK does not wait for ACME, and hourly/daily issuance limits still apply. An existing exact, SAN, or wildcard certificate prevents duplicate issuance.

Connect does not enable on-demand TLS by itself. Without on-demand, install a certificate first or the Dashboard will report `missing`.

## 3. Run the CLI on Home

Copy the token file securely to Home, then run:

```bash
litegate connect http \
  --remote https://connect.example.com \
  --name home \
  --token-file ./home-connect.token \
  --domain audit.home.example.com \
  --upstream http://192.168.50.247:8090
```

Common options:

| Option | Meaning |
| --- | --- |
| `--sessions 2` | Number of persistent tunnels |
| `--max-connections 128` | Maximum concurrent requests per session |
| `--internal` | Internal-only mode: reachable only from Cloud routes via `connect://<hostname>`, hidden from public HTTP/HTTPS/SNI and `auto_cert` |
| `--host-header preserve` | Default; preserve the public Host upstream |
| `--host-header upstream` | Use the Host from `--upstream` |
| `--host-header original` | Use the original outer Host from `X-Forwarded-Host` (for `--internal` + Cloud `connect://`, the Cloud site hostname; falls back to `--domain`) |
| `--host-header audit.internal` | Use an explicit virtual host |
| `--cert-file` / `--key-file` | Client certificate and key when Cloud requires mTLS |

The CLI also accepts `LITEGATE_CONNECT_REMOTE`, `LITEGATE_CONNECT_NAME`, `LITEGATE_CONNECT_TOKEN_FILE`, and `LITEGATE_CONNECT_TOKEN`. There is deliberately no plaintext token command-line option, preventing exposure in shell history and process listings.

## 4. Verify in the Dashboard

Open **Connect Network** and expand the peer and hostname:

| State | Meaning |
| --- | --- |
| Registration `ready` | Cloud accepted the hostname; also check the peer's online state |
| Cloud TLS `ready` | A certificate is loaded, with coverage, source, challenge, and expiry details |
| Cloud TLS `eligible` | Automatic issuance is authorized and about to start |
| Cloud TLS `issuing` | ACME issuance is in progress |
| Cloud TLS `failed` | Issuance failed; expand the row for the error |
| Cloud TLS `missing` | No certificate and no usable automatic issuance configuration |

Finally verify from outside the LAN:

```bash
curl -v https://audit.home.example.com/healthz
curl -N https://audit.home.example.com/events
```

## 5. Internal-only mode and failover

> For scenarios, switching semantics (when POST fails over) and a go-live checklist, see [Cloud primary + private standby failover](connect-failover.md). This section covers the parameters only.

When a private service is meant solely as an internal backend or failover target for a Cloud site—without exposing the backup hostname on the public internet—pass `--internal` on Home and point the Cloud site's upstream to `connect://<hostname>`:

### Four-layer isolation

With `--internal`, Cloud enforces four layers of isolation on the registered hostname:

1. **Hidden from public L7 Router**: direct HTTP/HTTPS requests to that hostname return `404`, and port 80 does not emit a `308` redirect.
2. **Hidden from public SNI Mux**: direct TLS/SNI connections are rejected (`connect_internal_only`).
3. **Skips `auto_cert`**: ACME on-demand issuance is never triggered, so internal names such as `*.home.internal` can be used safely (subject to the peer's `allowed_domains` boundary).
4. **In-process `connect://` only**: requests first pass TLS termination, WAF, auth, and failover/weighted routing on the Cloud site, then traverse the active Connect HTTP/2 tunnel in-process.

### Authorization (`referenced_by`) and anti-spoofing original Host forwarding

- If the Cloud site domain (e.g., `a.example.com`) is not itself matched by the target peer's `allowed_domains`, add it to that peer's `referenced_by` list. Dynamic catalog sources (Docker, Kubernetes, Consul) are rejected from referencing `connect://` upstreams.
- Hot-reloading `referenced_by` refreshes policy snapshots without disconnecting live Connect sessions; revoking authorization at runtime makes the `connect://` endpoint immediately unavailable (`503`) at selection time.
- With `--internal` and `--host-header original`, Cloud strips any client-spoofed `X-Litegate-Original-Host` / `X-Litegate-Original-Proto` headers and safely passes the outer Cloud site authority so the private origin sees `a.example.com` in `Host`, `X-Forwarded-Host`, and `X-Forwarded-Proto`.

### Complete example

Cloud global config (`config.yaml`):

```yaml
connect:
  server:
    enabled: true
    hostname: connect.example.com
    peers:
      home:
        token_file: /etc/litegate/secrets/home-connect.token
        allowed_domains: ["*.home.internal"]
        referenced_by: ["a.example.com"]
        sessions: 2
```

Home CLI:

```bash
litegate connect http \
  --remote https://connect.example.com \
  --name home \
  --token-file /etc/litegate/secrets/home-connect.token \
  --domain a-backup.home.internal \
  --upstream http://192.168.50.247:8090 \
  --internal \
  --host-header original
```

Cloud failover site (`sites/a.example.com.yaml`):

```yaml
site: a.example.com
transports:
  cloud_fast:
    dial_timeout: 2s
  backup_tr:
    response_header_timeout: 5s
services:
  cloud_primary:
    to: ["http://10.0.0.10:8080"]
    lb: { servers_transport: cloud_fast }
    circuit_breaker: { enabled: true, trip_threshold: 3, timeout: 30 }
  private_backup:
    to: ["connect://a-backup.home.internal"]
    lb: { servers_transport: backup_tr }
  ha_pool:
    failover: { service: cloud_primary, fallback: private_backup }
    timeout: 15s
    retry: { attempts: 1, on_status: [502, 503, 504] }
/:
  service: ha_pool
```

> In Service Graphs (`failover` / `weighted`), `connect://` endpoints are checked at selection time for online readiness and authorization: offline tunnels fail fast (`503`) and `weighted` excludes offline `connect://` branches. Currently `connect://` supports ordinary requests, uploads/downloads, and SSE, and rejects leaf `host` overrides, `resolver`, `proto`, upstream TLS, active health checks, and WebSocket/HTTP Upgrade.

## Limits and troubleshooting

- CLI HTTP supports ordinary requests, uploads, downloads, long polling, and SSE. It does not support WebSocket/HTTP Upgrade; use a full [LiteGate Connect](connect.md) Site for those protocols.
- The public Host is preserved by default. Use `--host-header upstream` or an explicit value when the origin enforces a Host allowlist.
- Cloud discards client-supplied `Forwarded`, `X-Forwarded-*`, and `X-Real-IP`, then rebuilds forwarding headers from its trusted-proxy result.
- For an HTTP-01 failure, check public ports 80/443, DNS, and the ACME challenge path. For DNS-01, check the selected provider credentials.
- Ordinary CLI downtime does not remove its registration: Cloud retains hostname ownership and renewal authorization. An on-demand certificate loses this Connect authorization only when a later registration explicitly removes/replaces the hostname or Cloud loses its persisted Registry state; registering it again triggers pre-issuance.
- When a peer is offline, Cloud retains hostname ownership and returns 503 instead of falling back to a local wildcard Site.
- A `failed` detail includes the original ACME error and may reveal internal hostnames, provider details, or network information. Restrict the Dashboard and its status endpoint to trusted administrators.
