# Auto-Cert (Automated Certificate Management)

LiteGate features an integrated high-performance ACME client that orchestrates the automated acquisition, deployment, and renewal of SSL/TLS certificates from trusted certificate authorities (such as Let's Encrypt or ZeroSSL). It serves as the primary component for enforcing secure HTTPS connections across all ingress routes.

---

## 1. Core Capabilities

- **Zero-Touch Renewals**: Certificates are checked daily and renewed when their remaining lifetime is at most `min(renew_days, total certificate lifetime / 3)` (`renew_days` defaults to 10), so short-lived certificates do not enter the renewal window immediately.
- **Multi-CA Support**: Beyond Let's Encrypt, LiteGate supports ZeroSSL, Google Trust Services, and any custom ACME service.
- **Cluster-Wide Sharing**: When operating under Litemesh grid configurations, certificates are persisted centrally in the distributed KV store rather than local drives. All gateway instances share the same certificate pool, preventing duplicate certificate acquisition that could trigger CA rate limits.
- **Flexible Verification Modes**: Supports straightforward **HTTP-01** challenges (requiring port 80 access), **TLS-ALPN-01** challenges (port 443, no port 80 or DNS credentials needed), and **DNS-01** challenges (enabling wildcard certificate acquisition).

---

## 2. Configuration Options

### HTTP-01 Challenge (Single Hostnames)
Best suited for deployments where port 80 is exposed publicly on the internet.

```yaml
site: example.com
https: true # Activating HTTPS forcing implicitly activates Auto-Cert
routes:
  - name: my-app
    match: {path_prefix: "/"}
    proxy: ["localhost:8080"]
```

### TLS-ALPN-01 Challenge (Port 443, No Port 80 or DNS Needed)
Best suited when inbound port 80 is blocked by ISPs or cloud firewalls, or when you operate a pure HTTPS gateway and do not want to configure DNS provider API credentials. The ACME CA connects directly to port 443 and negotiates the `acme-tls/1` protocol.

```yaml
# config.yaml
auto_cert:
  enabled: true
  email: "admin@example.com"
  default_challenge: "tls-alpn"  # Set default challenge for non-DNS domains: "http" (default) or "tls-alpn"
```

The challenge is chosen per domain as follows: a domain matched by an enabled `dns_providers` entry always uses DNS-01; every other domain uses `default_challenge`. There is no per-domain override between HTTP-01 and TLS-ALPN-01. If the chosen one fails while presenting or during CA validation (for example port 80 is blocked), the native engine retries once with the other in a new order. Rate limits and account problems never trigger this; if the fallback also fails, it is skipped for those names for 24 hours to avoid spending the CA's failed-validation quota.

> **Notes**:
> - Port 443 on the public host must route directly to LiteGate's HTTPS listener.
> - Per RFC 8737, TLS-ALPN does **not** support wildcard certificates (`*.example.com`). Use DNS-01 for wildcards.

### DNS-01 Challenge (Wildcards)
Best suited for securing wildcard domain subtrees (e.g. `*.example.com`) or environments lacking inbound port 80 routing.

First, register your DNS Provider globally in your `config.yaml`:

```yaml
auto_cert:
  enabled: true
  email: "admin@example.com"
  dns_providers:
    - name: "aliyun"
      type: "aliyun"
      enabled: true
      config:
        access_key_id: "LTAI..."
        access_key_secret: "..."
```

The domain-to-provider mapping lives in `config.yaml` under `dns_providers`:

```yaml
# config.yaml
auto_cert:
  enabled: true
  email: "you@example.com"
  dns_providers:
    - name: "aliyun-main"
      type: "aliyun"
      enabled: true
      domains: ["*.example.com", "example.com"]
```

---

## 3. Choosing a Certificate Authority (CA)

Let's Encrypt is used by default. Set `ca_provider` to switch to another authority; LiteGate automatically selects the matching ACME directory URL and stores a separate account key per CA (fully isolated from one another).

```yaml
auto_cert:
  enabled: true
  email: "you@example.com"
  ca_provider: "zerossl"   # letsencrypt(default) / zerossl / google / custom
```

| `ca_provider` | Built-in ACME URL | EAB Required |
| :--- | :--- | :--- |
| `letsencrypt` (default) | `https://acme-v02.api.letsencrypt.org/directory` | No |
| `zerossl` | `https://acme.zerossl.com/v2/DV90` | **Yes** |
| `google` | `https://dv.acme-v02.api.pki.goog/directory` | **Yes** |
| `custom` | Defined by `acme_url` | Depends on the service |


### Ordered CA failover and certificate key algorithms

`ca_providers` tries authorities in the user's configured order and stops at the first success. Initial issuance, scheduled renewal, manual reissue and CSR issuance all follow this order. Reorder this example to choose your own preference:

```yaml
auto_cert:
  enabled: true
  email: ""
  key_algorithm: ecdsa
  key_curve: P384
  ca_providers:
    - provider: letsencrypt
    - provider: google
      eab_kid: "your-google-eab-id"
      eab_hmac: "your-google-eab-key"
```

Each entry accepts `provider`, `eab_kid`, `eab_hmac`, `acme_profile`, and, for custom CAs, `acme_url`, `acme_ca_cert`, `acme_headers`. Google/ZeroSSL require their own EAB credentials; credentials are never inherited from another entry or legacy top-level fields. An entry's `acme_profile` overrides the global profile. `use_staging` and challenge settings remain global. Google staging needs staging EAB credentials.

A nonempty list replaces the legacy top-level CA, URL, EAB, trust-root and header settings. Without a list, existing single-CA configuration keeps working. Lists cannot be combined with a plugin `issuer`, or contain duplicate authorities (`google` and `gts` are aliases).

| Field | Supported values | Default behavior |
| --- | --- | --- |
| `key_algorithm` | `rsa`, `ecdsa` | ECDSA P-384 (a bare `key_size` means RSA) |
| `key_size` | `2048`, `3072`, `4096` | RSA only; default 2048 |
| `key_curve` | `P256`, `P384` (also `P-256`, `P-384`) | ECDSA only; default P384 |

These settings control locally generated certificate keys, not ACME account keys or the CA's signature algorithm. Changing settings does not immediately replace a valid certificate. Normal renewal generates a new key when the existing key differs from the explicit policy; manual reissue uses the new policy immediately. Without an explicit policy, normal renewal upgrades legacy ECDSA P-256 keys to ECDSA P-384 while retaining existing RSA and ECDSA P-384 keys (set `key_curve: P256` explicitly to keep P-256). External CSRs retain the caller's public key.

Accounts are independent per CA and persisted before registration, with `storage_secret` encryption and restart reuse. Valid fallback certificates remain accepted without forced reissuance to the preferred CA. The next necessary issuance/renewal tries available authorities in configured order, skipping entries still cooling down; failover never silently changes the selected algorithm. Each authority receives its own order timeout budget. Caller cancellation or shutdown stops the chain. When all authorities fail, the existing certificate remains in storage and the existing backoff mechanism schedules retries, with each CA's error recorded. Successful issuance is still required before the old certificate expires to maintain uninterrupted validity.

#### When failover continues

| Failure | Behavior |
| --- | --- |
| Unreachable CA, server error, order timeout, CAA rejection, no usable challenge or failure during issuance | Try the next CA |
| CA rate limit | Record a fixed retry deadline and try the next CA; honor a future `Retry-After`, otherwise cool down for one hour |
| Account configuration error, such as an invalid contact or missing EAB | Cool down this CA for 24 hours and try the next; fix configuration and restart |
| Issued chain depends on an ECDSA P-256 CA (see below) | Discard the certificate, try the next authority; no further orders to this CA with the same key type for 24 hours |
| DNS record write failure, propagation check failure or an explicit identifier validation failure | Stop this attempt's failover and fix the domain or validation environment; timeouts still follow the timeout failover rule above |

Cooldowns are per CA within the current process, reset on restart, and are not shared across nodes. The certificate manager's issuance backoff also applies, so cooldown expiry does not guarantee an immediate order. Reading a cached rate-limit error does not restart its waiting period. Stopping failover preserves earlier CA errors for diagnosis.

**Existing storage migration:** The ordered list is stored in `_cluster_ca_provider` to enforce consistent cluster policy. Rewriting a legacy single CA as an equivalent one-entry list preserves its identity and needs no metadata reset. Switching to multiple CAs, reordering them or changing the actual CA requires stopping nodes using that storage, backing up and deleting this metadata, and restarting all nodes with matching configuration. Preserve certificates and `_acme_account*` files. Existing local disk metadata enforces this consistency check too.

Changes to these global settings require a restart. The global template generated by `litegate -init` already includes commented list and key-policy examples. Through MCP, use `get_gateway_config_schema` to read the reference before validating and saving global configuration.

### Rejecting ECDSA P-256 CAs

Chrome plans to reject TLS paths to Chrome Root Store roots that require a P-256 root or intermediate CA from 2027-03-15 00:00 UTC, including previously issued certificates. P-256 leaf keys and locally trusted private PKIs are exempt. [Chrome announcement](https://blog.google/security/keeping-https-connections-safe-in-chrome/)

With enforcement enabled, LiteGate prefers a locally verified path without a P-256 CA from the same ACME order, including alternate chains. `preferred_chain` breaks ties. If the selected chain still requires a P-256 CA, LiteGate tries the next authority. If all attempts fail, LiteGate retains any existing certificate and retries with backoff. First issuance fails.

Local roots can differ from the Chrome Root Store. If path verification fails for a built-in production CA, LiteGate reports a separate verification error and tries the next CA. Check local roots and intermediates. Custom and staging endpoints log the unknown status and evaluate the presented CA keys.

```yaml
auto_cert:
  reject_p256_ca: true   # omitted: on for built-in public CAs, off for custom and staging CAs
  ca_providers:
    - provider: google
      eab_kid: "your-google-eab-id"
      eab_hmac: "your-google-eab-key"
    - provider: letsencrypt
```

- After a rejection, the same CA receives no further orders with that key type (ECDSA or RSA) for 24 hours (reset by a process restart), so issuance quota is not wasted.
- Configure at least one fallback CA. With a single CA that still issues from a P-256 CA, renewals keep failing and the site becomes unreachable once the old certificate expires; in an emergency, `reject_p256_ca: false` accepts such chains.
- With enforcement enabled, affected managed ACME certificates valid beyond the cutoff enter renewal 14 to 30 days before it, staggered by fingerprint. Earlier scheduled renewals still apply. For unidentified issuers in mixed configurations, early renewal requires all candidate CAs to require migration. Review deployed plugin, file and Kubernetes Secret certificates separately. LiteGate only audits them.

### EAB (External Account Binding)

ZeroSSL and Google Trust Services **require** EAB credentials. Obtain `eab_kid` / `eab_hmac` from the respective console and provide them together:

```yaml
auto_cert:
  enabled: true
  email: "you@example.com"
  ca_provider: "zerossl"
  eab_kid: "your-key-id"
  eab_hmac: "your-hmac-key"
```

> Note: Selecting zerossl/google/gts without EAB credentials will cause a configuration validation error at startup (missing eab_kid or eab_hmac).

### Custom ACME Services

For a private CA or step-ca, use `custom` together with `acme_url` (required):

```yaml
auto_cert:
  enabled: true
  ca_provider: "custom"
  acme_url: "https://ca.internal.example.com/acme/acme/directory"
  acme_ca_cert: "/etc/litegate/private-acme-root.pem"
  acme_headers:
    X-Lito-Token: "your-private-ca-token"
```

> [!TIP]
> **Custom CA Upgrade Migration Hint**
> - In newer versions, `custom` mode uses a SHA256 hash of the `acme_url` as a unique suffix (e.g., `custom_xxxx`) for CA metadata and account key isolation.
> - Upgrading a cluster from an older version (which used the literal `"custom"` identity) will trigger a CA provider mismatch error (`_cluster_ca_provider` mismatch) on startup.
> - **Solution**: Before upgrading, manually delete the `_cluster_ca_provider` key/file from your storage (Consul/Litemesh or the `_cluster_ca_provider.pem`/`_cluster_ca_provider.key` files inside `certs_dir`). The new version will then rebuild the metadata cleanly on start.
> - **Existing Certificate Re-issuance**: Changing only the `acme_url` will not automatically trigger a forced renewal of existing valid certificates. If you want to force re-issuing all existing certificates under the new custom ACME endpoint, simply delete their old certificate files (e.g., the `example.com.pem` and `example.com.key` files inside `certs_dir` on local disk, or the corresponding domain bundle key in Consul / Litemesh KV) manually while updating the configuration. The gateway will request new certificates on the next run.

---

## 4. Storage Security & Private Key Encryption

By default, locally stored certificates and ACME accounts are written to the directory specified by `certs_dir`:

```text
certs/
├── example.com.pem     # Standard fullchain certificate bundle
└── example.com.key     # Private key file
```

### Security Encryption for ACME Accounts

To prevent ACME registration account credentials from being stored in plaintext or unencrypted format inside shared Consul/Litemesh KV registries, it is highly recommended to configure a symmetric encryption key `storage_secret` in the `auto_cert` block of `config.yaml`:

```yaml
auto_cert:
  enabled: true
  certs_dir: "./certs"
  storage_secret: "a-secure-32-character-long-secret-key-here!" # Must be at least 32 bytes
```

- **Persistent Layer Encryption**: Once `storage_secret` is enabled, the global ACME account registration private key (stored under the key `_acme_account` for Let's Encrypt, or `_acme_account_<provider>` for other CAs such as `_acme_account_zerossl`, isolated per CA) as well as **individual domain certificate private keys** are automatically encrypted using the AES-256-GCM algorithm before being written to shared persistent storage (such as Consul or Litemesh KV registries). The encrypted binary payload starts with a magic header prefix: `LG_ENC_001` (default) or `LG_ENC_002` (with `LITEGATE_STORAGE_WRITE_VERSION=2`).
- **Fail-Closed Protection**: If `storage_secret` is defined but the encryption fails (e.g., due to an inadequate key length), LiteGate enforces a Fail-Closed policy, throwing an error and aborting the save operation rather than falling back to plain storage.
- **Missing decryption key blocks startup**: If an account key is encrypted but `storage_secret` is absent, both single-CA and list modes fail startup and retain the ciphertext, rather than overwrite it with a new plaintext account. Nodes sharing storage must use the same secret.
- **Back up before changing secrets**: If a nonempty `storage_secret` cannot decrypt an existing account key, the recovery path creates a replacement account key and encrypts it with the current secret. This changes the ACME account and may require fresh one-time Google/ZeroSSL EAB credentials. Restore the correct old secret after a configuration mistake; this recovery path is not a lossless secret rotation procedure.
- **Seamless Plaintext Migrations**: If your gateway environment already stores older plaintext ACME keys or domain private keys, configuring `storage_secret` later triggers an automated migration. When LiteGate loads a plaintext file from storage, it encrypts the key immediately in memory and overwrites it in the storage.
- **Local Disk Mirroring and Sync Encryption**: Local disk certificate private key files (`example.com.key`) will remain in plaintext and be protected by strict `0600` permissions (to satisfy TLS handshake performance constraints). However, during certificate sync and push operations (such as `SyncCertificatesToLitemesh`), private keys are automatically encrypted with `storage_secret` before being uploaded to Litemesh KV storage, preventing plaintext private key leakage in the shared KV registry.

---

## 5. Troubleshooting & FAQ

### ACME challenge status is stuck at "Pending"?
1. **Verify Inbound Access (HTTP-01)**: Confirm that the public DNS A-record maps correctly to your gateway and that port 80 is publicly reachable from Let's Encrypt's servers.
2. **DNS Propagation (DNS-01)**: Wait for DNS records to propagate. Some cloud DNS systems require additional latency before TXT records become visible.
3. **CA Rate Limiting**: Let's Encrypt enforces strict weekly limits on duplicate certificate requests. Check server logs to see if a rate limit exception was raised.

### How do I force an immediate certificate renewal?
To force a renewal, physically delete the target domain's certificate files (e.g., `example.com.pem` and `example.com.key` inside `certs_dir` on local disk, or the corresponding domain bundle key in Consul / Litemesh KV) and restart the LiteGate process. The gateway will immediately trigger a new ACME handshake on startup.

---

## Further Reading
- [Configuring Global Auto-Cert Parameters](../03-configuration/global-config.md)
- [Production Deployment Recommendations](../10-deployment/production.md)


## Outbound ACME proxy

```yaml
auto_cert:
  proxy: http://127.0.0.1:8080
```

`auto_cert.proxy` applies only to outbound ACME requests, including issuance and renewal. Supported schemes are `http`, `https`, `socks5`, and `socks5h`; the URL may include proxy credentials. An explicit proxy overrides environment proxies and `NO_PROXY`. When unset or empty, existing `HTTP_PROXY`, `HTTPS_PROXY`, and `NO_PROXY` behavior is preserved. All configured CAs share this setting. DNS provider API calls and site reverse proxies are unaffected. Invalid URLs fail configuration validation.

For HTTP-01, the CA still requests `http://your-domain/.well-known/acme-challenge/<token>` on public port 80. That request must reach LiteGate's challenge handler, through any load balancer or reverse proxy in front of it. An outbound proxy does not redirect validation traffic or provide public inbound access; consider DNS-01 when inbound access is unavailable.

## Issuance recovery and cluster state

Issued results are staged in `_pending/` under the certificate directory before publication to authoritative storage and the local mirror. A failed save retries the same certificate rather than placing another order. Staged keys are encrypted when `storage_secret` is configured; preserve the directory, its `_automation_node_id`, and the encryption secret for recovery. Do not share a local writable certificate directory between processes. Use Consul or LiteMesh storage for replicas.

Failure backoffs, authority cooldowns, and on-demand quota reservations are persisted in `_automation_state_v1`. Consul/LiteMesh replicas share this policy through distributed locks and protected writes. Unreadable or corrupt policy blocks new orders until repaired. An issued but unpublished result is recovered by its original node; peers do not place a duplicate order. A process exiting during an uncertain order leaves a 30-minute reservation before another order can start.

```yaml
auto_cert:
  enabled: true
  require_shared_challenges: true
  preferred_chain: "ISRG Root X1"
```

`require_shared_challenges` defaults to `false`. When enabled, HTTP-01/TLS-ALPN-01 must publish challenge material to shared storage before CA validation starts. Those challenges are rejected with local disk storage alone. DNS-01 is unaffected. `preferred_chain` selects a valid offered alternate chain by root certificate name, skipping invalid alternates and falling back to the default when no valid match exists; when `preferred_chain` is unset, LiteGate prefers the default chain when it meets policy. See `reject_p256_ca` above for chains containing an ECDSA P-256 CA.

Renewal queries ARI and spreads renewal times within the suggested window using the certificate fingerprint. Unsupported or unavailable ARI falls back to the local renewal window; ARI never delays its safety deadline. Checks run at least hourly; `check_interval` remains expressed in hours. DNS TXT cleanup retries at most three times within its existing cleanup budget. An exhausted cleanup records a diagnostic warning without failing an issued certificate.

Reload preserves a still-valid in-memory certificate when its existing file cannot be loaded. Removing the certificate file still removes it from the active set. Successful issuance is confirmed through storage, loading, and fingerprint verification before being reported active.

Administrators can obtain the SHA-256 fingerprint with MCP `inspect_certificate`, then call `replace_and_revoke_certificate` with `domain` and `fingerprint`. It issues and activates a replacement before revoking the selected old certificate with its own key. Failed replacement leaves the original unrevoked. Native ACME certificates only; a revocation failure explicitly reports that the replacement is active but revocation of the original failed. The original is retained in `_revocations/`; preserve that directory and retry with the same fingerprint.
