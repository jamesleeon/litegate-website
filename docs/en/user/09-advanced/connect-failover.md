# Cloud primary + private standby: failover with `connect://`

This guide covers a common hybrid-cloud layout. A Cloud LiteGate serves the business domain. When the Cloud backend fails, traffic switches automatically to a standby running in a private network (data center, office or edge site). When the Cloud backend recovers, traffic switches back.

The private network opens no inbound ports, and the standby is never exposed to the public internet. WAF, authentication, rate limits and access logs on the Cloud site apply equally to primary and standby traffic.

> This page explains when to use it, how to configure it and what to verify before going live. For every parameter, see:
> [CLI HTTP §5](connect-cli-http.md) · [`connect://` in the proxy action](../04-actions/proxy.md) · [services](../03-configuration/services.md) · [circuit breaker](circuit-breaker.md)

## 1. When to use it

| Scenario | Description | Feature |
| --- | --- | --- |
| **Cloud primary, private standby** | Switch to the private standby when the Cloud backend fails, is unreachable, fails health checks or trips its breaker; switch back on recovery | `failover` |
| **Hybrid split / canary** | Send a share of traffic to the private environment to validate an on-premises deployment or migrate gradually | `weighted` |
| **Mirror production traffic** | Copy Cloud requests asynchronously to a private test environment without affecting responses | `mirror` |
| **Multi-site standby pool** | `to: ["connect://a.bj.internal", "connect://a.sh.internal"]`; offline sites are skipped automatically | load balancing + online filtering |

When not to use it:

- **WebSocket / HTTP Upgrade / gRPC**: `connect://` currently carries ordinary HTTP only (including uploads, downloads and SSE), and Service Graph (`failover` / `weighted`) does not support upgraded protocols either.
- **Cloud must not see plaintext**: `connect://` uses CLI HTTP mode, so TLS terminates on Cloud. Use [Site mode](connect-scenarios.md) for confidential data.
- **The private backend is the only production backend**: publish it directly with `litegate connect http`; you do not need a primary/standby structure.

## 2. Why not register the same domain or use a public backup domain

- **Private registers `a.example.com` directly**: Cloud already owns that Site, so the registration conflicts. With `connect_override`, all traffic moves to the private side, and Cloud rejects requests while the private side is offline instead of falling back. That is migration, not failover.
- **Private publishes a public backup domain and Cloud fails over to it**: it works, but the backup domain is public and bypasses the main domain's WAF and authentication; traffic loops through Cloud's own port 443 with a second TLS handshake; and you have to handle `Host` loops (a backup request carrying `Host: a.example.com` re-enters the local Site).

`connect://` is built for this case: Cloud forwards in-process over the already established Connect tunnel, without public listeners, DNS or certificates.

## 3. Architecture

```text
client ─▶ Cloud LiteGate  a.example.com (WAF / auth / rate limit / logs apply)
              └─ failover
                   ├─ primary : http://10.0.0.10:8080            Cloud backend
                   └─ fallback: connect://a-backup.home.internal  in-process Connect session
                                                │  (reverse HTTP/2, dialed out by private side)
                                                ▼
                                   private: litegate connect http --internal
                                                ▼
                                          standby 192.168.1.50:8080
```

`a-backup.home.internal` is only an internal Connect routing name; it needs no real DNS and never gets a certificate.

## 4. Configuration

### 4.1 Cloud global config (`config.yaml`)

```yaml
connect:
  server:
    enabled: true
    hostname: connect.example.com
    path: /_litegate/connect/v1
    peers:
      home:
        token_file: /etc/litegate/secrets/home-connect.token
        allowed_domains: ["*.home.internal"]   # names this peer may register
        referenced_by: ["a.example.com"]       # Cloud Sites allowed to reference this peer via connect://
        max_sites: 10
        max_connections: 1024
        sessions: 2
```

`referenced_by` is a security boundary: other Sites on the same Cloud (including other tenants) cannot reference this peer's services at will. A referencing Site is allowed only if:

1. its domain is within the peer's `allowed_domains`, or
2. its domain is listed in the peer's `referenced_by`.

This is checked when the Site loads and again at runtime against the peer that actually registered the name. Changing `referenced_by` takes effect on hot reload without dropping live tunnels.

### 4.2 Start the private standby

```bash
litegate connect http \
  --remote https://connect.example.com \
  --name home \
  --token-file /etc/litegate/secrets/home-connect.token \
  --domain a-backup.home.internal \
  --upstream http://192.168.1.50:8080 \
  --internal \
  --host-header original \
  --sessions 2
```

- `--internal`: only Cloud Sites can reach it through `connect://`; public HTTP/HTTPS/SNI cannot, and `auto_cert` is never triggered. The log shows `Published internal://a-backup.home.internal -> ...`.
- `--host-header original`: the standby receives the domain the user actually visited (`a.example.com`) as `Host`, not the internal name. **Strongly recommended for failover**; otherwise redirects, cookie domains and absolute links generated by the standby contain `a-backup.home.internal`. It is also required when one standby backs several Cloud Sites.
- The standby also receives `X-Forwarded-Host: a.example.com`, `X-Forwarded-Proto` and the real client's `X-Real-IP`.

### 4.3 Cloud Site (`sites/a.example.com.yaml`)

```yaml
site: a.example.com

transports:
  cloud_fast:
    dial_timeout: 2s              # fail fast when the primary is unreachable
  backup_tr:
    response_header_timeout: 10s  # the only transport option connect:// supports

services:
  cloud_primary:
    to: ["http://10.0.0.10:8080"]
    lb: { servers_transport: cloud_fast }
    health:
      path: /healthz
      interval: 5s
      timeout: 2s
      healthy_threshold: 3        # three successes before recovery, avoids flapping
    circuit_breaker:
      trip_threshold: 3
      timeout: 30                 # half-open probe after 30 seconds

  private_backup:
    to: ["connect://a-backup.home.internal"]
    lb: { servers_transport: backup_tr }

  ha_pool:
    failover:
      service: cloud_primary
      fallback: private_backup
    timeout: 15s                  # request timeout belongs on the composite (root) service only
    retry:
      attempts: 1
      on_status: [502, 503, 504]

/:
  service: ha_pool
```

## 5. Switching behavior: when it switches and whether POST is replayed

| Primary state | Idempotent requests (GET, HEAD, …) | Non-idempotent requests (POST, PUT, …) |
| --- | --- | --- |
| Healthy | primary | primary |
| Removed by health check or breaker open | **standby directly**, primary untouched | **standby directly**, primary untouched |
| Not yet detected, primary returns 502/503/504 | `retry` switches to standby | **not switched** by default; the error is returned (no replay) |
| Not yet detected, primary unreachable (dial failure) | standby | standby (the request was never sent, so no replay) |
| Private tunnel offline | standby excluded during selection; immediate 503 if the primary is also down | same |

Key points:

- **Health checks plus a breaker are what let non-idempotent requests fail over.** Once the primary is marked unavailable, every method goes straight to the standby with no extra latency. During the detection window (health interval × failure threshold), POST switches only on dial failures; this is a deliberate anti-replay trade-off.
- If your endpoints really are idempotent, you can add `POST` to the root service's `retry.methods`, accepting the risk of duplicate submissions.
- The standby has no standing active health check (to save private uplink bandwidth). Its availability comes from the Connect tunnel state plus passive breaking. An offline tunnel is excluded **at selection time** rather than after a timeout.
- After the primary recovers, traffic switches back automatically once health checks pass (or the half-open probe succeeds).

## 6. Other patterns

### 6.1 Weighted split to the private side

```yaml
services:
  cloud_primary:
    to: ["http://10.0.0.10:8080"]
  private_backup:
    to: ["connect://a-backup.home.internal"]
  canary:
    weighted:
      services:
        - {name: cloud_primary, weight: 90}
        - {name: private_backup, weight: 10}
    timeout: 15s

/:
  service: canary
```

While the private tunnel is offline, the `private_backup` branch is skipped and all traffic goes to Cloud.

### 6.2 Mirror production traffic to a private test environment

```yaml
services:
  cloud_primary:
    to: ["http://10.0.0.10:8080"]
  home_shadow:
    to: ["connect://a-test.home.internal"]

/:
  service: cloud_primary
  mirror: {service: home_shadow, percent: 10}
```

Mirrored requests are subject to the same `referenced_by` authorization; when the tunnel is offline the shadow request fails (503) without affecting the primary request.

## 7. Limitations and pitfalls

1. **With several Cloud nodes, use `--sessions >=` the number of remotes.** Home assigns sessions to remotes in turn; with fewer sessions than remotes, some Cloud nodes have no tunnel and `connect://` is never available there. Home logs a warning in that case.
2. **`litegate connect http` accepts a single `--remote`.** For multi-Cloud HA, run several CLI instances or use `connect.client.remotes` in a config file.
3. **`connect://` leaves do not support** `host`, `resolver`, `proto` (HTTPS / h2c / gRPC / FastCGI), active `health` or upstream TLS options; only `servers_transport.response_header_timeout`. Loading fails otherwise.
4. **Route-level `request_headers.Host` has no effect on `connect://`** (Connect addresses by the published name) and produces a load warning. Control the standby's `Host` with `--host-header` on the private side.
5. **Static YAML Sites only.** Routes generated from Docker / K8s / Consul labels, KV snapshots, remote plugin sources or catalog services cannot reference `connect://`. The Site must have a concrete domain, not a catch-all.
6. **Cloud must enable `connect.server.enabled`.**
7. **Public requests for the internal name never reach the standby.** Connect does not claim names published with `--internal`, so the request is treated as an unknown host (404 when there is no catch-all Site, no 308 redirect), and direct HTTPS/SNI is rejected.
8. **Cloud must support `internal_only`.** A new Home using `--internal` against an older Cloud stops with an error before registering instead of falling back to public publication; upgrade Cloud first.
9. **Without `--host-header original`**, the standby receives `Host: a-backup.home.internal`.

## 8. Go-live checklist

| # | Check | Action | Expected |
| --- | --- | --- | --- |
| 1 | Primary healthy | Request `https://a.example.com/` | Primary responds with `Host: a.example.com`; standby gets nothing |
| 2 | Automatic failover | Stop the primary or make it return 503, then GET | Standby returns 200 and sees `Host` and `X-Forwarded-Host` = `a.example.com` |
| 3 | POST after breaker opens | Trip the breaker, then POST | Standby handles it; primary gets zero requests |
| 4 | Automatic switch-back | Restore the primary and wait for health / breaker timeout | Traffic returns to the primary |
| 5 | Internal isolation | Request `a-backup.home.internal` publicly (HTTP and HTTPS) | Never reaches the standby, no 308, no certificate request |
| 6 | Anti-spoofing | Send `X-Litegate-Original-Host: evil.example.com` from the client | Standby only sees `a.example.com` |
| 7 | Authorization | Remove the Site from `referenced_by` and hot reload | That Site's `connect://` becomes unavailable (503); live tunnels stay up |
| 8 | Tunnel offline | Stop the private CLI and send requests | Fast 503 if the primary is also down; `weighted` stops sending to the private side |
| 9 | Multiple Cloud nodes | Repeat check 2 on every Cloud node | Every node can fail over |

## Related documentation

- [Publish an HTTP service with the CLI](connect-cli-http.md)
- [Connect scenarios](connect-scenarios.md)
- [LiteGate Connect configuration and rollout](connect.md)
- [proxy action](../04-actions/proxy.md)
- [services](../03-configuration/services.md)
- [Circuit breaker](circuit-breaker.md)
