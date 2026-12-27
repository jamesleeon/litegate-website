# Forward and Connect: Crossing Networks & P2P Overview

LiteGate has two "cross-network" capabilities: **Forward** and **Connect**. Both can operate solely over public TCP/443 with inside-out connections, but they differ fundamentally in traffic direction, who can access them, and whether traffic can upgrade to a **direct P2P path**.

> [!NOTE]
> **Terminology**: **Forward** here is the point-to-point encrypted tunnel for mapping isolated assets (such as a cloud VPC RDS database or a private LAN SSH/database) to a local port.
> If you need a standard HTTP forward proxy so ordinary browsers or crawlers can use LiteGate as an egress hop to the internet, see [Forward (asset mapping tunnel) vs Forward Proxy](../../forward-vs-forward-proxy.md).

## At a Glance: Standalone vs Combined P2P

| Mode | Who dials out | Data path | Uses Cloud data bandwidth | Supported protocols / forms | What visitors install | Section |
| --- | --- | --- | --- | --- | --- | --- |
| **Standalone Forward** | `litegate forward` on user's machine | Client ──443──▶ Cloud ──▶ Cloud-reachable target | **Yes** (always relayed by Cloud) | TCP / SOCKS5 reachable from Cloud | `litegate` client | Section 3.1, [Forward service groups](#publish-a-forward-service-group-from-dashboard) |
| **Standalone Connect** | Private/Home gateway (or `connect http`) | Visitor ──443──▶ Cloud ──Connect──▶ Private | **Yes** (relayed by Cloud via SNI/HTTP) | Public HTTPS sites, public SNI TCP | Nothing (a browser is enough) | Section 3.2, [Connect guide](connect.md) |
| **Forward + Connect (Relay)** | Private gateway + `litegate forward` | Client ──443──▶ Cloud ──Connect──▶ Private ──▶ LAN target | **Yes** (both control & data traverse Cloud) | Private LAN TCP / SOCKS5 (`v2` or `v3`) | `litegate` client | Section 3.3 |
| **Forward + Connect (P2P Direct)** | Same control plane; after hole-punching, Client dials Private UDP directly | Control/auth/signaling via Cloud 443; data **Client ══QUIC (UDP)══▶ Private** | **No** (direct data bypasses Cloud; falls back to relay if UDP fails) | **Forward v3** + Connect L4 Stream (TCP / SOCKS5, including `connect tcp`) | `litegate` client (on by default) | **Section 4 (P2P)** |

In one sentence: **Standalone Forward is "I use services in the cloud"; standalone Connect is "others use websites at my home/office"; `Forward + Connect` is "authorized users reach private-network non-HTTP services, upgrading automatically to direct P2P QUIC when possible to save cloud server bandwidth".**

---

## 1. Two Directions in One Picture

```text
Standalone Forward: bring "a service in the cloud" to "my computer"
──────────────────────────────────────────────────────────────────────
Navicat ──TCP──▶ litegate forward ══TLS 443══▶ Cloud LiteGate ──TCP──▶ RDS in cloud VPC
(local port)      (client, dials out)            (Forward Site)

Standalone Connect: publish "a website in a private network" to "the internet"
──────────────────────────────────────────────────────────────────────
Browser ──HTTPS──▶ Cloud LiteGate ◀══TLS 443══ Private LiteGate ──▶ NAS / internal web app
                   (forwards by SNI)  (Private dials out &       (TLS terminates on Private;
                                       carries traffic back)      full Site & middleware)

Forward + Connect: reach private LAN TCP / SOCKS5 services (with optional P2P direct)
──────────────────────────────────────────────────────────────────────
Control / fallback path: Client forward ══TLS 443══▶ Cloud ◀══TLS 443══ Private ──▶ LAN target
P2P direct data path:    Client forward ═══════════ QUIC (UDP) ══════════▶ Private ──▶ LAN target
```

| | Standalone Forward | Standalone Connect | Forward + Connect |
| --- | --- | --- | --- |
| Who can access | Only clients holding the Forward token | Anyone on the internet (subject to Site auth) | Only clients holding the Forward token (`forward_only` hides public SNI) |
| Typical targets | Cloud-VPC DBs, Redis, SSH | Websites, internal HTTPS apps | Private LAN DBs, SSH, allowlisted SOCKS5 |
| Direct P2P | N/A (target is already on Cloud) | N/A (browsers connect to public TCP 443) | **Supported** (Forward v3 negotiates QUIC P2P; falls back seamlessly to Cloud relay) |

---

## 2. How to Choose

| Your need | Choice | Topic page |
| --- | --- | --- |
| No public IP at home/office; use a VPS to publish a NAS or internal web app as public HTTPS | Standalone Connect | [Connect configuration and rollout](connect.md) |
| Developers reach cloud RDS/Redis that only has VPC private addresses without a VPN | Standalone Forward | [Secure database access](../../database-proxy-solution.md) |
| Remote colleagues access private LAN DBs, SSH, or an allowlisted LAN subnet while offloading Cloud bandwidth | **Forward + Connect (auto P2P)** | Sections 3.3 & 4 below |
| Publish internal systems from multiple branch offices through one cloud entry | Connect, one Peer per branch | [Connect configuration and rollout](connect.md) |
| Full L3 virtual network mesh, arbitrary IPs, raw UDP payloads | Out of scope; see Section 7 | — |

---

## 3. Three Typical Topologies

### 3.1 Standalone Forward: reach a cloud-internal database from your machine

On the Cloud, an HTTPS domain binds to one Stream or a Forward service group; clients **cannot** choose arbitrary targets:

```yaml
# Cloud: streams/rds.yaml
name: rds
protocol: tcp
enabled: true
listen: false
upstream: 10.0.0.25:3306
idle_timeout: 600
```

```yaml
# Cloud: sites/forward.example.com.yaml
site: forward.example.com
forward:
  stream: rds
  token_file: /etc/litegate/secrets/rds-forward.token
```

```bash
# Cloud: generate token (dir 0700, file 0600, never overwrites) and hand it to the user securely
litegate forward token --output /etc/litegate/secrets/rds-forward.token

# User's computer
litegate forward --remote https://forward.example.com --local 127.0.0.1:3306 --token-file ./rds-forward.token
```

Navicat connects to `127.0.0.1:3306`. To expose several targets from one domain, use a **Dashboard Forward service group** below, or replace the Stream with a `socks5` Stream with `allowed_destinations` and multiple client `mappings` (see [Stream configuration](../03-configuration/stream-config.md)).

A Forward site can also set `respond: api is ok` inside `forward` for a plain-text health/landing response on exact root `/` (GET returns 200 with the text, HEAD returns 200 without a body; disabled by default, while tunnel authentication remains enforced).

#### Publish a Forward service group from Dashboard

To publish multiple TCP or Connect Stream services under one HTTPS domain and token from the UI:

1. Open **Releases → Configure Forward** in the Cloud Dashboard and enter the HTTPS domain (suggestions auto-load existing groups; new domains are checked for certificate coverage and DNS resolution).
2. Add one or more services:
   - **TCP**: enter a `host:port` reachable from the Cloud gateway (local port defaults to target port; always relays through Cloud).
   - **Connect Stream**: pick a service published by a Private node from the `peer / service` dropdown (SOCKS5 services are labelled `[SOCKS5]`) and set the client local port (`1080` is suggested for SOCKS5).
3. The first save and publish generates an access token shown **only once**. Select **Download token file**, place `<domain>.token` alongside the client config, and run:

```bash
litegate forward sync --run --remote https://forward.example.com --config ./forward.example.com.yaml --token-file ./forward.example.com.token
```

- **Catalog auto-sync & local overrides**: `--run` re-syncs every minute by default (`--sync-interval`, minimum `10s`, `0` disables) and re-reads the token file on every pass. Added or removed services appear automatically without redeploying. Local edits to `mappings[].local` and `enabled` are preserved per service ID.
- **Change confirmation & token rotation**: edits/removals prompt with affected services; rotating the token in **Access token** immediately invalidates the old credential.
- **P2P & transport options (Advanced)**: **Allow P2P direct connections** is enabled by default (`forward.p2p.enabled` defaults to `true`; unchecking sets `forward.p2p.enabled: false`). Forward v3 keeps one session pool per service (default server limit: 32 concurrent v3 sessions per source IP). For large groups behind a shared NAT, select `v2 (WebSocket)` (adds `--transport v2`; note v2 does not negotiate P2P).

Forward clients can also enable an independent read-only traffic page (in-memory counters only; see Section 4.3 for per-mapping P2P path status):

```yaml
monitor:
  enabled: true
  address: 127.0.0.1:19090
```

---

### 3.2 Standalone Connect: publish a private website to the internet

Business domains point DNS to Cloud. Cloud defines Peer permissions and Private dials out:

```yaml
# Cloud: config.yaml
connect:
  server:
    enabled: true
    hostname: connect.example.com
    peers:
      home:
        token_file: /etc/litegate/secrets/home-connect.token
        allowed_domains: ["*.home.example.com"]
        max_connections: 4096
```

```yaml
# Private / Home: config.yaml
connect:
  client:
    enabled: true
    name: home
    remote: https://connect.example.com/_litegate/connect/v1
    token_file: /etc/litegate/secrets/home-connect.token
    publish_sites: true
    exclude_domains: [connect.example.com]
```

All Sites exposed on `websecure` at Private register automatically. Certificates stay on Private and TLS terminates on Private; Cloud routes strictly by SNI and never sees plaintext. To publish a single internal HTTP upstream quickly without running full Site configuration on the Private host, see [`litegate connect http`](connect-cli-http.md).

---

### 3.3 Forward + Connect: reach private LAN TCP / SOCKS5 services from outside

When services live inside a private network with no public IP and speak non-HTTP protocols (MySQL, PostgreSQL, Redis, SSH, or an entire allowlisted LAN subnet), combine **Forward** and **Connect** using one of three methods:

#### Option A (Recommended when running full LiteGate on Private): automatic names + Dashboard "Connect services"

A `forward_only` L4 service needs **no explicit hostname, no DNS record, and no TLS certificate**. LiteGate automatically derives `<service-id>.<peer>.connect.internal` (`.internal` is reserved for private networks and never collides with public DNS):

- **Minimal Cloud config**: whenever `connect.server.peers.<peer>` uses a lowercase DNS label (lowercase letters, digits, hyphens), that peer implicitly owns `*.<peer>.connect.internal` strictly for `forward_only` Streams, so **`allowed_domains` can be omitted**. Cloud never exposes `.connect.internal` to public SNI routing and peers cannot claim another peer's namespace.
- **Manage in Private Dashboard**: open Deployments → Connect panel → **Connect services** and add rows:
  - **TCP service**: choose protocol `TCP`, enter a lowercase service ID (e.g. `ssh`) and a LAN target `host:port` (e.g. `10.0.0.5:22`).
  - **SOCKS5 proxy service** (expose an allowlisted subnet through one endpoint): choose protocol `SOCKS5`, enter `allowed_destinations` rules (required, e.g. `192.168.1.0/24:22,3306` or `private:22,80,443`; separate multiple rules with **spaces or semicolons**, and list multiple ports inside one rule with **commas**) plus optional `denied_destinations` (always overrides allow rules, e.g. `192.168.1.1:22`).
    - The form never pre-fills `any`; rules containing `any`, `0.0.0.0/0`, `::/0`, `public` (even on a specific port like `public:443`), or `private` without port restrictions require explicit confirmation before saving.
  - Each service is persisted as a managed file `connect-<id>.yaml` and **does not require `publish_streams: true`**. The table shows the generated `<id>.<peer>.connect.internal` hostname and live Cloud sync state (`Published` / `Waiting for Cloud` / `Rejected by Cloud` / `Conflict on Cloud` / `Cloud offline`). Hand-written Stream files are never overwritten or deleted.
- **Reference in Cloud Forward service group**: pick target type **Connect Stream** and choose `peer / service` (SOCKS5 services are marked `[SOCKS5]`). After running `litegate forward sync --run`:
  - TCP services listen on `127.0.0.1:<local_port>` directly;
  - SOCKS5 services expose a local SOCKS5 proxy (e.g. **`socks5h://127.0.0.1:1080`**) enforced by Private's `allowed_destinations` / `denied_destinations` policy, **with automatic QUIC P2P direct support**.

Hand-written Stream YAML can also use automatic names (omit `hostnames`, set `connect_publish: forward_only`, and use a lowercase DNS label for `name`):

```yaml
# Private: streams/connect-ssh.yaml → ssh.<peer>.connect.internal
name: ssh
protocol: tcp
enabled: true
listen: false
connect_publish: forward_only
upstream: 10.0.0.5:22
```

```yaml
# Private: streams/connect-lan.yaml → lan.<peer>.connect.internal
name: lan
protocol: socks5
enabled: true
listen: false
connect_publish: forward_only
socks5:
  allowed_destinations:
    - "192.168.1.0/24:22,80,443,3306"
  denied_destinations:
    - "192.168.1.1:22"
```

#### Option B (Zero config files): `litegate connect tcp` CLI

If you do not want to run a full LiteGate instance on the LAN machine, publish one or more TCP services directly with one command (`forward_only` and P2P-capable by default):

```bash
litegate connect tcp --remote https://connect.example.com --name home \
  --token-file ./home-connect.token \
  --service ssh=192.168.1.20:22 \
  --service mysql=192.168.1.20:3306
```

A bare ID becomes `<id>.<name>.connect.internal`; a full hostname (`mysql.home.example.com=...`) is also accepted within `allowed_domains`. Common flags:

| Option | Meaning |
| --- | --- |
| `--service id=ip:port` | Service to publish (repeatable, up to 64); `hostname=ip:port` also works |
| `--public` | Also allow public SNI access (default: Forward-only; disallowed with bare automatic IDs) |
| `--p2p=false` | Disable P2P and always relay through Cloud |
| `--p2p-listen-udp` | Fixed local UDP bind address for P2P (default: random port bound on first invite) |
| `--p2p-advertise-lan=false` | Do not advertise LAN IP candidates |

> Note: `litegate connect tcp` focuses on TCP services. For policy-bounded `SOCKS5` Connect Streams, configure them in the full Private LiteGate Dashboard (**Connect services**) or `streams/*.yaml`.

#### Option C (Classic explicit YAML): `hostnames` + `publish_streams`

```yaml
# Private: streams/home-mysql.yaml
name: home-mysql
protocol: tcp
enabled: true
listen: false
connect_publish: forward_only
hostnames: [mysql.home.example.com]
upstream: 192.168.1.20:3306
```

```yaml
# Cloud: sites/home-db.example.com.yaml
site: home-db.example.com
forward:
  target:
    type: connect
    name: mysql.home.example.com
  token_file: /etc/litegate/secrets/home-db-forward.token
```

This form requires `connect.client.publish_streams: true` on Private and `mysql.home.example.com` covered by the peer's `allowed_domains` on Cloud (still needs no public DNS record or certificate).

---

## 4. Forward + Connect P2P Direct (Offloading Cloud Bandwidth)

When tunneling bulk traffic (SSH file transfers, database dumps, or internal tools reached via SOCKS5) through a cloud server, relaying every byte through Cloud consumes cloud server bandwidth. With **Forward v3 + Connect L4 Streams (TCP / SOCKS5)**, LiteGate automatically negotiates a **direct QUIC (UDP) P2P path** between the user's client and Private:

### 4.1 How P2P Upgrade & Relay Fallback Work

```text
1. Auth & first bytes (Relay-First over Cloud TCP/443):
   Client forward v3 ══HTTPS/H2══▶ Cloud ══Connect H2══▶ Private ──▶ LAN target
   • New connections succeed immediately over the existing relay without waiting for NAT punching.
   • Cloud acts as signaling broker and UDP reflector to help both sides discover addresses.

2. Direct upgrade (QUIC over UDP, bypassing Cloud):
   Client forward v3 ═══════════ QUIC + P2P Grant ══════════▶ Private ──▶ LAN target
   • Both sides exchange ephemeral keys, cert fingerprints, and LAN/IPv6/server-reflexive candidates.
   • Once connected, subsequent streams flow directly Client ⇄ Private over UDP and bypass Cloud.
   • Existing relay streams drain cleanly without interruption.
   • If both ends sit behind strict symmetric NAT or UDP is blocked, traffic seamlessly stays on/falls back to Cloud relay.
```

**Where P2P applies (and does not apply)**:
- ✅ **Uses P2P**: Forward **v3** client + Connect L4 Stream (`tcp` or `socks5`, published by full Private LiteGate or `litegate connect tcp`).
- ❌ **Does not use P2P**:
  - Standalone Forward to Cloud-side VPC targets (already at Cloud);
  - Standalone Connect for public HTTPS sites (standard web browsers connect to Cloud TCP/443);
  - Clients pinned or fallen back to Forward **v2** (WebSocket);
  - Binaries built with `-tags nohttp3` (QUIC compiled out).

### 4.2 Configuration Reference (Enabled by Default)

As long as Cloud has a reachable UDP port, **P2P is enabled by default on all three sides**:

#### ① Cloud (`config.yaml` and Forward Site)

```yaml
# Cloud: config.yaml
entrypoints:
  websecure:
    address: ":443"
    http3: true                      # Connect P2P reuses websecure UDP 443 as the reflector

connect:
  server:
    enabled: true
    hostname: connect.example.com
    p2p:
      enabled: true                  # Default true; set false to disable P2P coordination globally
      # reflector_address: ":3478"   # Optional standalone UDP reflector if HTTP/3 is disabled
      # public_reflector_address: "connect.example.com:443"  # Optional public UDP host:port behind NAT/SLB
      # grant_ttl: 5m                # Optional direct grant lifetime
    peers:
      home:
        token_file: /etc/litegate/secrets/home-connect.token
        allow_p2p: true              # Default true; set false to block P2P for this peer (revokes active grants)
```

Control per Forward site (or in Dashboard Forward service group → **Advanced → Allow P2P direct connections**):

```yaml
site: forward.example.com
forward:
  p2p:
    enabled: true                    # Default true; false disables P2P for this Forward site and revokes active grants
  target:
    type: connect
    name: ssh.home.connect.internal
  token_file: /etc/litegate/secrets/forward.token
```

> **Firewall prerequisite**: allow the Cloud reflector's **UDP port (typically UDP 443)** in your cloud security group / firewall. If Cloud sits behind a TCP-only L4/L7 proxy, configure an independent `reflector_address` with UDP exposed. Note that same-LAN and global IPv6 direct paths can still succeed even without a UDP reflector.

#### ② Private / Home (`config.yaml` or `connect tcp`)

```yaml
connect:
  client:
    enabled: true
    name: home
    remote: https://connect.example.com/_litegate/connect/v1
    token_file: /etc/litegate/secrets/home-connect.token
    p2p:
      enabled: true                  # Default true
      # listen_udp: ":40443"         # Optional fixed UDP bind address; default binds lazily on first invite
      advertise_lan: true            # Default true
      advertise_ipv6: true           # Default true
      # reflector_address: ""        # Optional override
```

#### ③ Forward Client (`forward.yaml`)

```yaml
version: 1
remote: https://forward.example.com
token_file: ./forward.example.com.token
transport: auto                      # Do not pin to v2 if you want P2P
p2p:
  enabled: true                      # Default true
  mode: prefer                       # prefer (default) | relay_only
  allow_lan: true                    # Default true
  allow_ipv6: true                   # Default true
  # reflector_address: ""            # Optional override
```

### 4.3 Verifying That Traffic Actually Bypasses Cloud

1. **Cloud Dashboard → Deployments → Connect panel**:
   - **Reflector badge**: `P2P reflector · UDP <addr>` confirms NAT traversal is ready; amber `P2P: LAN/IPv6 only` warns that only LAN/IPv6 direct paths are possible without a reflector.
   - **Per-host path badge**:
     - `DIRECT` (green): active direct QUIC streams are running;
     - `P2P READY` (cyan): a direct session is established and ready for streams;
     - `RELAY` (neutral): flows currently traverse Cloud (hover tooltip shows the reason).
   - **Traffic badges**: compare `Relay ↑↓` (Cloud-relayed bytes) against `Direct ↑↓` (direct P2P bytes reported by Private). During bulk transfers over P2P, `Direct ↑↓` increases while `Relay ↑↓` stays flat.
2. **Forward Client Monitor (`http://127.0.0.1:19090/` and `/api/stats`)**:
   - In multi-service Forward groups, each mapping row reports its own `path` (`DIRECT (LAN)`, `DIRECT (WAN)`, or `RELAY (...)`), making it easy to verify which services are direct and which stay on relay.

### 4.4 P2P Troubleshooting

| Symptom | Likely cause and fix |
| --- | --- |
| Dashboard shows `P2P: LAN/IPv6 only` | Neither `websecure` HTTP/3 nor `connect.server.p2p.reflector_address` is enabled. Enable HTTP/3 on `websecure` or configure a standalone UDP reflector. |
| Reflector shown, but path stays `RELAY` | 1. Cloud security group blocks **UDP 443** (or custom reflector UDP port);<br>2. Client is running with `--transport v2`;<br>3. Check `forward.p2p.enabled`, peer `allow_p2p`, and client `p2p.mode`;<br>4. Both endpoints are behind strict symmetric NAT with no IPv6 (client keeps using Cloud relay safely; enabling IPv6 or setting a fixed `listen_udp` + port forward on Private can unblock direct QUIC). |
| Logs say QUIC/P2P disabled | Binary was built with `-tags nohttp3`; use a standard HTTP/3-enabled build. |
| P2P drops back to `RELAY` mid-session | Cloud revoked the grant (P2P disabled, peer reloaded, service removed) or idle grant expired; client recovers via Cloud relay automatically. |

---

## 5. Security Model

| Boundary | Mechanism |
| --- | --- |
| Who can build tunnels | Forward: one token per Forward Site; Connect: one token per Peer, optionally with mTLS client certificates. Both compare in constant time; Connect keeps only the SHA-256 digest of tokens in memory; P2P binds peer TLS fingerprints, ephemeral 32-byte punch keys, and short-lived Cloud-issued grants |
| Where they can go | Forward targets are fixed by server configuration; the client cannot choose hosts or ports. SOCKS5 mode requires `allowed_destinations`, checked on the resolved IP |
| What can be published | A Connect Peer can register only domains within `allowed_domains` (plus its own `<peer>.connect.internal` forward-only namespace); conflicts with Cloud-local Sites, reserved domains or other Peers are rejected (status `conflict`) |
| When offline | The domain keeps its ownership, its status becomes `offline` and connections are rejected; it never falls back to a Cloud wildcard site |
| Plaintext visibility | Connect Sites terminate TLS on Private so Cloud never sees plaintext; Forward's public segment and P2P QUIC are encrypted end-to-end between client and gateway, and native database SSL passes through untouched; direct P2P data never traverses Cloud |
| Token & grant revocation | Connect token files hold one token per line for zero-downtime rotation. Each Forward Site has one token: replacing it leaves existing connections intact and rejects new ones with 403 on v3 until refreshed; removing a peer or disabling P2P immediately revokes active P2P grants |

---

## 6. Transport: Forward v3

The Forward client uses **v3** by default (`transport: auto`):

| | v2 (WebSocket) | v3 (HTTP/2 multiplexing + optional QUIC P2P) |
| --- | --- | --- |
| Connection model | One WSS per local connection | One long-lived connection per Cloud; each local connection is a stream on it |
| Cost of a new connection | TCP + TLS + WebSocket handshake (plus SOCKS5 with a target) | One HTTP/2 HEADERS frame, or one QUIC stream once P2P is active |
| Liveness | WebSocket Ping | HTTP/2 PING (30s idle probe, 15s timeout); slow local readers aren't dropped |
| P2P direct | Not supported (always relays through Cloud) | **Supported** (upgrades Connect Stream targets to direct QUIC) |
| Flow control | Whole connection | Per stream |
| On rejection | Connection closed | Explicit HTTP status code and reason |
| Through proxies | Supported by most L7 proxies/CDNs | Control handshake requires custom Upgrade passthrough |

Connect has always used HTTP/2 multiplexing between Cloud and Private; v3 brings Forward onto the same transport implementation.

**Fallback rules of `auto`**: switches to v2 and retries v3 after 10 minutes when:

- The server runs an older version without v3;
- Proxy environment variables such as `HTTPS_PROXY` are set;
- An SLB, WAF or CDN blocks the v3 Upgrade (400, 403, 502, ...).

Explicit server rejections (`429` session limit, `503` target unavailable) **do not fall back**. Use `--transport v2` or `--transport v3` to pin a mode.

**Session limits**: by default at most 32 v3 sessions per client IP and 256 per site.

**Known limitations**:

- On the relay path, all v3 streams share one TCP connection so packet loss slows them together (`--transport v2` isolates bulk transfers when P2P is unavailable).
- Half-close: the client can close only its sending direction and keep receiving; when the server side finishes sending first, the whole stream ends.
- Tunneled application payloads are TCP only (including TCP targets proxied through SOCKS5); raw application UDP/QUIC datagrams are not tunneled (QUIC is LiteGate's own P2P transport carrying TCP streams).

---

## 7. Relation to Other Tools

Multiplexing and reverse tunnels are not new. LiteGate's difference is that **the tunnel and the gateway are the same program**: traffic enters the full Site, certificate, WAF, authentication, rate limiting and access log pipeline directly.

| Tool | Better for | Main difference from LiteGate |
| --- | --- | --- |
| frp | Mature general-purpose tunneling with raw UDP, KCP, etc. | frp forwards bytes; TLS certificates, WAF and authentication are separate. LiteGate integrates gateway policy, Cloud ownership control, and automatic QUIC P2P |
| Cloudflare Tunnel | No VPS to maintain; global edge and DDoS protection | Cloudflare terminates TLS at its edge; LiteGate Connect terminates TLS on Private so Cloud sees no plaintext, and you control the entry VPS |
| SSH port forwarding (`-L` / `-R`) | Temporary, one-off access | SSH needs system accounts; Forward targets and SOCKS5 rules are server-enforced and token-isolated |
| Tailscale / WireGuard | Full L3 mesh, arbitrary IPs, raw UDP payloads | Every device installs a virtual NIC and joins a network; Connect needs only a browser for websites, and Forward + Connect adds P2P QUIC strictly scoped to authorized TCP/SOCKS5 services without exposing the whole LAN |

---

## 8. Troubleshooting

### Common Forward client errors

| Symptom | Meaning and fix |
| --- | --- |
| Handshake `HTTP 404` | Most often a wrong token (to resist probing, bad tokens, plain HTTP and unknown paths all return 404). Otherwise verify `forward:` is configured on that domain and entrypoint |
| Handshake `HTTP 429` | Over the v3 session limit; check for restart loops or switch large groups to `v2` |
| `HTTP 503 (target unavailable)` | Target Stream not ready; for Connect targets, check Private is online and service shows `Published` |
| `HTTP 503 (target has reached max_sessions)` | Target Stream's `max_sessions` limit is full |
| `HTTP 403` | Token rotated, site removed or moved off entrypoint; client re-authenticates automatically |
| `server rejected destination` | SOCKS5 destination outside `allowed_destinations` / blocked by `denied_destinations` or built-in metadata rules, or target refused connection |

### The Connect panel on the status dashboard

| Field | Meaning |
| --- | --- |
| ROLE | Cloud (accepts Private connections), Private (dials out), or both |
| TUNNEL HEALTH | Cloud: `online Peers / configured Peers`; Private: `connected sessions / configured sessions` |
| PUBLISHED HOSTNAMES | Registered hostnames (`ready`, `pending`, `conflict`) |
| P2P REFLECTOR / P2P: LAN/IPv6 ONLY | Public UDP reflector address advertised by Cloud, or warning when none is available |
| DIRECT / P2P READY / RELAY | Live P2P negotiation and active direct path status per Stream hostname |
| Relay ↑↓ / Direct ↑↓ | Cloud-relayed bytes vs Private-reported direct P2P bytes (which bypass Cloud) |
| ACTIVE DATA FLOWS | Active relayed flows (capped by `max_connections`; direct P2P streams do not consume Cloud relay quota) |
| REVISION | `epoch` increments when a new Private instance connects; `generation` increments on registration changes |

See [Connect configuration and rollout](connect.md#rollout-and-monitoring) for Connect status handling details.

---

## 9. Related Docs

- [LiteGate Connect configuration and rollout](connect.md): Cloud/Private fields, multiple Clouds, mTLS, migration, token rotation
- [Stream configuration](../03-configuration/stream-config.md): Forward Sites, SOCKS5, client `mappings` and `transport`
- [Web Dashboard](../08-observability/dashboard.md): Forward service groups, Connect services, and P2P observability
- [Secure database access](../../database-proxy-solution.md): step-by-step Forward database tutorial
- [Forward vs HTTP forward proxy](../../forward-vs-forward-proxy.md)
