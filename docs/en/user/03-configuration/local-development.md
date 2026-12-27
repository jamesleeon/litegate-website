# Named Local Development URLs (`litegate dev`)

`litegate dev` provides fixed `.localhost` HTTPS URLs for local apps (port `443` by default, with HTTP/2 and TLS). It runs an isolated loopback proxy, an isolated Dev Root CA, and its own state directory. It **never reads `config.yaml`** or writes production sites, Consul, or LiteMesh KV.

---

## 30-Second Quick Start

```bash
# 1. Install the isolated Dev Root CA into your system trust store once
litegate dev trust

# 2. Start your app or publish a built-in respond route directly
litegate dev run myapp -- npm run dev
# -> https://myapp.localhost

# Or serve a built-in response on https://localhost with no backend process:
litegate dev respond localhost --body "hello world"
# -> https://localhost

# 3. Verify proxy connectivity, Dev CA validity, and live OS TLS trust
litegate dev doctor
```

---

## Commands, Flags, and Environment Variables

### Subcommands

| Command | Description |
| :--- | :--- |
| `litegate dev run <name> [flags] -- <cmd...>` | Reserves an app port, starts the command, registers `localhost` or `<name>.localhost`, and removes the temporary route on exit |
| `litegate dev alias <name> --upstream <url> [flags]` | Saves a persistent route for an already running local HTTP/HTTPS server |
| `litegate dev respond <name> [--body TEXT] [--status 200] [--content-type TYPE]` | Publishes a persistent built-in response directly without a backend process (supports `localhost` and subdomains such as `mock.api`) |
| `litegate dev remove <name>` | Deletes a static alias or `respond` route (works offline too); stop the owning `run` process to release a temporary route |
| `litegate dev list` | Lists currently registered hostnames and targets |
| `litegate dev doctor` | Checks proxy connectivity, Dev CA status, live OS TLS trust handshake, `.localhost` DNS, and upstream TCP |
| `litegate dev stop` | Stops the shared background proxy only (apps keep running; saved aliases persist) |
| `litegate dev trust` | Installs the isolated Dev Root CA into the system trust store (also updates Linux NSS if present) |
| `litegate dev untrust` | Removes the isolated Dev Root CA from the system trust store and Linux NSS |
| `litegate dev proxy` | Runs the shared proxy in the foreground (useful when Windows Job policy forbids background breakaway) |

### Flags

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--port` | `443` (HTTPS) / `80` (`--http`) | Primary proxy listening port (e.g. `--port 8443`) |
| `--http` | `false` | Switches to plaintext HTTP mode (default port `80`) |
| `--http-port` | `0` (disabled) | HTTPS mode only: binds a companion HTTP port serving `307` temporary redirects for valid `.localhost` hosts |
| `--app-port` | `0` (auto) | Explicit port assigned to the child application (`run` only) |
| `--upstream` | — | Loopback `http://` or `https://` upstream origin (`alias` only) |
| `--insecure-upstream` | `false` | Skips TLS certificate verification for self-signed `https://` loopback upstreams (`alias` only) |
| `--body` | `"hello world"` (empty for `204`/`304`) | Static response body up to 64 KiB (`respond` only) |
| `--status` | `200` | HTTP status code `200`–`599` (`respond` only) |
| `--content-type` | `text/plain; charset=utf-8` | Response `Content-Type` header (`respond` only) |
| `--state-dir` | `<UserConfigDir>/litegate/dev/<scheme>-<port>` | Custom proxy state directory; defaults CA directory to `<state-dir>/ca` |
| `--ca-dir` | `<UserConfigDir>/litegate/dev/ca` | Custom Dev Root CA directory (disallowed with `--http` and `untrust`) |

### Environment Variables

| Variable | Scope | Description |
| :--- | :--- | :--- |
| `LITEGATE_DEV_PORT` | CLI input | Default primary port across commands; explicit `--port` overrides |
| `LITEGATE_DEV_HTTP` | CLI input | Set to `1`/`true`/`yes` to default to `--http` plaintext mode |
| `LITEGATE_DEV_HTTP_PORT` | CLI input | Default companion `307` HTTP redirect port in HTTPS mode; automatically ignored when switching to `--http` (explicit `--http --http-port` is still rejected) |
| `PORT` / `HOST` | Child env | Set automatically by `run` (`HOST=127.0.0.1`) |
| `LITEGATE_DEV_URL` | Child env | Full origin URL exposed to the child app (e.g. `https://myapp.localhost`) |
| `NODE_EXTRA_CA_CERTS` | Child env | Injected with the Dev Root CA path in HTTPS mode when unset; **never overrides** `SSL_CERT_FILE` or `REQUESTS_CA_BUNDLE` |

```bash
# Example: share an unprivileged HTTPS port and companion 307 redirect across terminals
export LITEGATE_DEV_PORT=8443
export LITEGATE_DEV_HTTP_PORT=8080
litegate dev list
```

In PowerShell, use `$env:LITEGATE_DEV_PORT = '8443'`.

---

## Trusting the Dev Root CA (HTTPS)

Before opening HTTPS URLs in browsers, install the isolated Dev Root CA once:

```bash
litegate dev trust
# Remove it later:
litegate dev untrust
```

The Dev Root CA uses **ECDSA P-384**, SKI/AKI, and **X.509 Name Constraints (`localhost` / `.localhost` only)**, so even if the local root key were compromised, it cannot issue valid certificates for public domains. By default it lives in `<UserConfigDir>/litegate/dev/ca`, using a distinct Common Name and Linux anchor filename from `./certs/local_root_ca.crt` and `litegate trust`, so neither overwrites the other.

- **Windows**: installs into the current user's ROOT store without administrator elevation.
- **macOS / Linux**: requires administrator privileges (e.g. `sudo litegate dev trust`). On Linux under `sudo`, `trust` and `untrust` resolve the invoking `SUDO_USER`'s home directory and update their `~/.pki/nssdb` via `sudo -u` (for Chrome/Chromium/Edge/Firefox). If `~/.pki/nssdb` exists without `certutil` (`libnss3-tools`) or NSS updates fail, explicit warnings are printed. Restart open browsers for changes to take effect.
- **Custom CA directory hints**: when a proxy uses a non-default CA directory (such as `<state-dir>/ca` under `--state-dir` or `--ca-dir`), untrusted hints and `dev doctor` emit the exact `litegate dev trust --ca-dir ...` command using shell-appropriate quoting (including PowerShell single quotes when paths contain `$` or `` ` ``).
- **No background trust prompts**: the auto-started background proxy never touches the system trust store. When untrusted, `run` and `alias` print a hint to stderr, and `litegate dev doctor` verifies trust directly.

---

## Starting Applications

```bash
litegate dev run myapp -- npm run dev
# https://myapp.localhost
```

The shared background proxy starts automatically and binds `127.0.0.1:443` and `[::1]:443` (HTTPS/HTTP2). IPv6 is optional only when unsupported; an occupied IPv6 port is an error. Application port reservations also check both families.

If port `443` is occupied (e.g., by IIS, HTTP.sys, or Docker on Windows) or unprivileged users cannot bind privileged ports on Linux, select another port or switch to plaintext HTTP:

```bash
# Unprivileged HTTPS port:
litegate dev run myapp --port 8443 -- npm run dev
# https://myapp.localhost:8443

# Enable companion HTTP -> HTTPS 307 temporary redirects (disabled by default):
litegate dev run myapp --port 8443 --http-port 8080 -- npm run dev

# Plaintext HTTP mode (default port 80, or combine with --port 8080):
litegate dev run myapp --http --port 8080 -- npm run dev
# http://myapp.localhost:8080
```

> **Linux port 443/80 note**: do not run `sudo litegate dev run`, which runs your application and caches as `root`. Use an unprivileged port (`--port 8443`) or grant capability to the binary: `sudo setcap cap_net_bind_service=+ep $(which litegate)`.

> **Running-proxy flag checks**: if a matching proxy is already running for the same state directory, scheme, and port, omitting `--http-port` and `--ca-dir` reuses it. Passing a conflicting `--http-port` or `--ca-dir` fails explicitly and asks you to run `litegate dev stop` first instead of silently ignoring flags.

### Framework Adapters & Lifecycle

- **Automatic argument injection**: Vite, `astro dev`, and `ng serve` (including simple `package.json` scripts run via npm/pnpm/yarn/bun) receive automatic `--port` and `--host` arguments; Vite also receives `--strictPort`. Explicit framework ports/hosts are preserved, and conflicting `--app-port` values are rejected.
- **Custom commands and batch files**: unknown frameworks and complex shell scripts must honor `PORT`, or pass matching `--app-port` and framework flags. On Windows, invoke batch entrypoints such as `npm.cmd` via `cmd /c`:

```bash
litegate dev run frontend --port 8443 --app-port 5173 -- npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

```powershell
litegate.exe dev run myapp --port 8443 -- cmd /c npm run dev
```

- **Multi-app & protocol forwarding**: run different names in separate terminals (`myapp`, `api.myapp` — leaf ECDSA P-384 certificates are issued dynamically per SNI). WebSocket (`ws`/`wss`) and SSE are forwarded; the proxy sets `X-Forwarded-Proto`, `X-Forwarded-Host`, and `X-Forwarded-Port`, and strips upstream `Strict-Transport-Security` headers so switching back to `--http` is never locked out by browser HSTS.
- **Renewal, shutdown & Windows Jobs**: Ctrl+C gracefully stops the application's process tree (2-second grace period before forced cleanup) and removes its temporary route. Temporary routes renew every 5 seconds and expire ~30 seconds after the last renewal; after a proxy restart, `run` reloads the new token and re-registers without stealing occupied names. `run` disconnects child stdin (non-interactive). On Windows, if parent Job policy prohibits breakaway, run `litegate dev proxy --port 8443` in a separate terminal.

---

## Existing Applications, `respond` Routes, and Management

```bash
# Publish directly to https://localhost or a mock subdomain without a backend
litegate dev respond localhost --body "hello world"
litegate dev respond mock.api --body '{"ok":true}' --content-type application/json

# Add an alias for an existing local port
litegate dev alias myapp --upstream http://127.0.0.1:3000
litegate dev alias localtls --upstream https://127.0.0.1:5001 --insecure-upstream
litegate dev list
litegate dev doctor
litegate dev remove myapp
litegate dev stop
```

- **Bare `localhost` & default welcome page**: bare `localhost` is a valid route name (`https://localhost`). When `localhost` has no explicit `run`, `alias`, or `respond` route registered, visiting `https://localhost` (or `http://localhost`) serves a built-in welcome/route listing page; registering a route for `localhost` overrides it, and removing that route restores the default page.
- **Loopback upstream validation**: aliases accept `http://` and `https://` loopback origins with explicit ports (`127.0.0.1`, `::1`, `localhost`). `localhost` is dialed over IPv4 first, then IPv6 on failure, without system DNS. Remote upstreams are rejected. Self-signed `https://` loopback upstreams require `--insecure-upstream`.
- **Redirect rewriting**: absolute `Location` redirects pointing to the route's exact upstream origin are rewritten to the active incoming scheme (`https` or `http`) and named local origin; redirects to other hosts or ports are preserved.
- **Persistence & offline removal**: aliases are saved sorted by name in `aliases.json` and persist across restarts. `remove` deletes static aliases even when the proxy is stopped. When upgrading from legacy `litegate/dev/<port>` to the default `--http` directory `litegate/dev/http-<port>`, existing `aliases.json` files are atomically migrated before proxy load or offline `remove` without overwriting newer files.

---

## Choosing Between `litegate dev` and Main Gateway `tls.local_ca`

| Dimension | `litegate dev` (this guide) | Main Gateway `tls.local_ca` ([Local CA](../06-certificates/local-ca.md)) |
| :--- | :--- | :--- |
| **Best for** | Day-to-day local app dev with `.localhost` | Full `config.yaml` / `sites/*.yaml`, WAF/OIDC/complex routing, `.test`/`.internal`/LAN domains |
| **Setup** | Zero config; CLI-managed ephemeral & alias routes | Explicit YAML / KV gateway configuration |
| **Root CA & trust** | `LiteGate Dev Local Root CA` (ECDSA P-384 + Name Constraints) via `litegate dev trust` | `LiteGate Local Root CA` (ECDSA P-384) via `litegate trust` or `local_ca_trust` |
| **Isolation** | Separate state dir; never touches production sites, Consul, or LiteMesh KV | Shares gateway configuration and storage backend |

Because their Root CA names and Linux trust anchors are completely separate, both can be installed or uninstalled independently on the same workstation.

---

## State, Control Plane, and Diagnostics

- **Decoupled control plane**: the proxy binds a separate ephemeral loopback listener (`127.0.0.1:0`, stored as `control_address` in `proxy.json`) exclusively for `/_litegate/dev`. Public proxy ports (`443`/`80`/`8443`) never expose control endpoints, and CLI operations do not depend on TLS trust.
- **State directories & cleanup**: state lives in `<UserConfigDir>/litegate/dev/<scheme>-<port>` (`https-443`, `https-8443`, `http-80`), and the shared Dev CA lives in `litegate/dev/ca`. `proxy.json` contains a private control token and must not be committed. Stale `proxy.json` files are cleaned after connection refusal is confirmed and the primary listener port can be exclusively reserved.
- **DNS and TLS diagnostics**: `litegate dev` never edits hosts files. Browsers may resolve `.localhost` even when the OS resolver returns nothing; `doctor` reports that case as unverified rather than a DNS failure. In HTTPS mode, `doctor` also performs a live TLS handshake against the proxy using the system trust store to verify whether the Dev CA is trusted.

Automatic project/worktree naming, HTTP/3 (QUIC), and LAN publishing are outside this command's scope. Production deployments continue to use the normal gateway configuration.
