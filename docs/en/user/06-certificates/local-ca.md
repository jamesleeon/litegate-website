# Local CA (Self-Signed, Self-Trusted)

The Local CA lets LiteGate **act as its own certificate authority**: it generates a local Root CA and signs leaf certificates on demand for local/internal domains. This is ideal for `localhost`, `*.test`, and internal domains that **public CAs cannot issue for**, giving local development real green-lock HTTPS. Equivalent to Caddy's `tls internal`.

> Difference from ACME / On-Demand TLS: ACME certs are issued by public CAs (Let's Encrypt, etc.) and trusted by browsers automatically; Local CA certs are self-signed, so you must **import its Root CA into the system/browser trust store once** to avoid warnings.

---

## 1. Automatic Enablement & Manual Configuration

### Automatic Enablement (`localhost` / `*.localhost`)

When a site configures HTTPS for `localhost` or `*.localhost` (for example `site: https://localhost` with `respond: "hello world"` in `sites/localhost.yaml`), LiteGate **automatically enables the Local CA** scoped strictly to `localhost` and `*.localhost` if both of the following hold:

- `tls.local_ca` is not explicitly set to `false` in `config.yaml`;
- No usable static certificate in `./certs` or custom site TLS certificate already covers that domain.

For security, automatic enablement **never** modifies your system/browser trust store (`local_ca_trust` remains `false`). To remove browser self-signed warnings with explicit consent, run `litegate trust` (or use `litegate dev trust` with `litegate dev`). To disable automatic issuance completely, explicitly set `tls.local_ca: false` in `config.yaml`.

### Manual Enablement

To allow `.test`, internal hostnames, or custom policies, enable it explicitly in `config.yaml`:

```yaml
tls:
  local_ca: true                       # Enable the Local CA
  local_ca_domains:                    # Domains allowed for signing (optional)
    - ".localhost"
    - ".test"
    - "my-app.internal"
  local_ca_trust: false                # Auto-install into the system trust store (see section 4)
```

Once enabled:

- The first start generates `local_root_ca.crt` and `local_root_ca.key` in the certs directory (default `./certs`);
- When a request hits an allowed domain, the gateway signs that domain's leaf certificate in memory and completes the HTTPS handshake.

### Certificate hierarchy

| Layer | Lifetime | Key | Stored | Renewal |
| :--- | :--- | :--- | :--- | :--- |
| `LiteGate Local Root CA` | 10 years | ECDSA P-384 | `local_root_ca.crt` / `.key` on disk | Never rotated automatically |
| `LiteGate Local Intermediate CA` | 7 days | ECDSA P-384 | Memory only | Rotated when less than 2 days remain, and on every restart |
| Leaf (one per hostname) | 24 hours | ECDSA P-384 | Memory only | Re-signed on the next handshake once less than 8 hours remain |

The root only signs intermediates; leaves are signed by the intermediate, and the handshake sends leaf + intermediate. Clients still only need to trust the root. A leaked leaf key is useful for at most 24 hours. Roots created by older releases (RSA 2048 / ECDSA P-256) keep working unchanged and are never replaced on upgrade.

---

## 2. Field Reference

| Field | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `local_ca` | bool | `false` | Enable on-demand signing via the Local CA |
| `local_ca_domains` | string[] | `[".localhost", ".test"]` | Allow-list of signable domains. A leading `.` means suffix match; no dot means exact match (and its subdomains) |
| `local_ca_trust` | bool | `false` | Whether to auto-install the Root CA into the system trust store **on first generation** |

`local_ca_domains: ["*.dev.test"]` allows single-label subdomains such as `app.dev.test` and `order.dev.test`, excluding `dev.test` and `a.b.dev.test`. `.dev.test` retains arbitrary-depth subdomain matching; `dev.test` allows both the base domain and its subdomains. This policy controls issuance authorization; each requested hostname receives its own certificate.

> `localhost`, `127.0.0.1`, and `::1` are always allowed without explicit configuration.

---

## 3. Domain Allow-List Matching

- `.localhost` — matches any subdomain such as `app.localhost`, `api.localhost`;
- `my-app.internal` — matches `my-app.internal` exactly, and its subdomains like `x.my-app.internal`;
- Domains not in the list are **never** signed by the Local CA (public domains still go through ACME).

This allow-list restricts LiteGate's normal signing requests, not an attacker holding a leaked Root CA private key. Protect that key; clients receive only the root certificate.

---

## 4. Trusting the Root CA

Browsers do not trust a self-signed CA by default. Two ways to make them trust it:

### Option A: Automatic (`local_ca_trust: true`)
LiteGate attempts to install the Root CA into the system trust store **on first generation**:

- Windows: `certutil -user -addstore ROOT` (user store, no admin needed)
- macOS: `security add-trusted-cert` (may prompt for authorization)
- Linux: copies to `/usr/local/share/ca-certificates/` and runs `update-ca-certificates` (requires root)

`litegate trust` does the same on demand, and also handles browsers with their own trust store:

| Browser store | What LiteGate does |
| :--- | :--- |
| Firefox on Windows / macOS | Adds `user_pref("security.enterprise_roots.enabled", true);` to each profile's `user.js` so Firefox trusts the OS store. On macOS, if Mozilla's `certutil` is installed (`brew install nss`), the root is also imported into each profile |
| Firefox on Linux (deb, snap, flatpak) | Imports the root into each profile's NSS database with `certutil` (`libnss3-tools` / `nss-tools`) |
| Chrome / Chromium / Edge on Linux | Imports the root into `~/.pki/nssdb` with `certutil` |

Under `sudo`, the invoking user's profiles are updated. A profile whose `user.js` explicitly sets the pref to `false` is left alone and reported as a warning. `litegate untrust` removes the root from NSS databases but keeps the `user.js` pref, which only trusts what the OS store holds. Restart Firefox after `litegate trust`.

> ⚠️ **Security note**: installing a Root CA into the system trust store grants it the power to sign certificates for any site. **Only enable `local_ca_trust` on your own development machine** — never on shared/staging/production hosts. This action runs only when the CA is first generated, not on every startup.

### Option B: Manual
Keep `local_ca_trust: false` and import `./certs/local_root_ca.crt` into your system/browser trust store yourself. This is recommended for shared teams as it is more controllable.

---

## 5. Typical Use: Local Development HTTPS

> **Tip**: if you only need day-to-day `.localhost` local development without maintaining `config.yaml` and `sites/`, use the zero-config [local development proxy `litegate dev`](../03-configuration/local-development.md) (`litegate dev trust` + `litegate dev run myapp -- npm run dev`). It uses a separate `LiteGate Dev Local Root CA` completely isolated from `./certs/local_root_ca.crt` and `litegate trust`.

```yaml
tls:
  local_ca: true
  local_ca_domains: [".localhost"]
  local_ca_trust: true        # Dev machine only
```

```yaml
# sites/app.localhost.yaml
site: https://app.localhost
proxy: 127.0.0.1:3000
```

Then `https://app.localhost` is trusted HTTPS with no certificate warning.

---

## Security Notes

- The Root CA private key is stored at `./certs/local_root_ca.key` with `0600` permissions — do not leak it or commit it to a repository.
- Signing is protected by a **rate limit (5/s)** and **cache eviction**, preventing CPU/memory exhaustion from many distinct SNI values.
- The Local CA is for local/internal use only; for public-facing sites use [Auto-Cert (ACME)](./auto-cert.md) or [On-Demand TLS](./on-demand-cert.md).

---

## Further Reading
- [Local Development Domains & HTTPS (`litegate dev`)](../03-configuration/local-development.md)
- [LAN CAs and service mTLS](lan-ca-and-mtls.md)
- [Auto-Cert](./auto-cert.md)
- [On-Demand TLS](./on-demand-cert.md)
