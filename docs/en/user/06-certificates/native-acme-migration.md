# Upgrading to the native ACME engine

The lego ACME engine has been removed. Every build uses the built-in `native` engine (`pkg/acme`), and `-tags lego` no longer has any effect. An existing deployment keeps its CA, ACME account key and certificate storage; certificates issued by lego in earlier releases keep loading and are renewed by native.

The only configuration that must change is a leftover selection of lego: `auto_cert.acme_engine: lego` or `LITEGATE_ACME_ENGINE=lego` now fails `litegate -t` and startup with a message naming the setting. Delete it or set it to `native`. Upgrade one node first and verify it as described below.

This guide provides operating and acceptance steps; it does not claim that your environment has passed public issuance or renewal tests. Commands assume Linux, a binary named `litegate`, and an existing `litegate.service` systemd unit. Replace paths, service names and example identifiers. For containers, replace one instance and inspect its logs instead.

## 1. Preserve state and remove the lego selection

Back up the current configuration, certificate storage and account key. Record the running version, CA directory URL, certificate SANs, serial numbers and validity periods. Keep these unchanged:

- `ca_provider`, `acme_url`, `use_staging`, any existing `acme_profile`, and EAB settings.
- The actual `auto_cert.certs_dir` / `tls.certs_dir` directory, working directory, volume mounts and permissions; for KV, the same backend and certificate key prefix.
- Existing account keys, certificates and their private keys, and `storage_secret`. Do not delete `_acme_account*`, `_cluster_ca_provider` or certificate bundles to test the switch.
- Existing sites, SAN groups, DNS providers, propagation settings and challenge selection.

Certificates and account keys written by lego use the same formats as native. Upgrading does not require valid certificates to be reissued. Existing certificates load from the same storage; native handles subsequent orders and renewals. Do not toggle `use_staging` against production storage for a preflight test. Use a separate deployment, storage and test identifiers for staging practice.

```yaml
# Only if the existing configuration selects lego; retain other values
auto_cert:
  acme_engine: native   # or delete the line
```

A nonempty `LITEGATE_ACME_ENGINE` environment variable overrides `auto_cert.acme_engine`. Inspect systemd, container and startup-script environments: a leftover `LITEGATE_ACME_ENGINE=lego` fails startup even when the YAML is correct, so remove it or set it to `native`.

## 2. Check configuration, then replace one node

From the original working directory, use the binary you intend to deploy and the same configuration source:

```bash
litegate -version
litegate -t -config /etc/litegate/config.yaml
```

`-t` checks configuration and local site/Stream files, including the ACME engine setting. It does not complete ACME registration, DNS writes, CA challenges or real renewals. For remote KV configuration, retain the existing Consul/LiteMesh bootstrap flags and environment. Confirm the reported configuration source matches the deployment. Run the check with the service's own environment, since `LITEGATE_ACME_ENGINE` set there is not visible to an interactive shell.

Install the new binary on the first node, restart it and inspect logs:

```bash
sudo systemctl restart litegate
sudo journalctl -u litegate -n 100 --no-pager
sudo journalctl -u litegate -f
```

Confirm `ACME engine selected` has `engine=native`, and that the existing account key was loaded from storage. If an existing account instead triggers key generation, decryption failure, a CA identity conflict or certificate load errors, check storage paths, permissions and keys before attempting new issuance.

## 3. Verify three separate outcomes

### Reuse existing certificates

Visit a site with a valid existing certificate. Check its chain, SANs, validity and application response. Inspect the same certificate file before and after switching; this command does not read the private key:

```bash
openssl x509 -in /var/lib/litegate/certs/app.example.com.pem -noout -serial -dates -issuer -ext subjectAltName
curl -I https://app.example.com/
```

Use `curl --resolve` to check a particular node while retaining the hostname and SNI:

```bash
curl --resolve app.example.com:443:203.0.113.10 -I https://app.example.com/
```

Replace the address with a reachable node address. Do not use `-k` to hide trust or name failures. If the site has a manually configured certificate, confirm which certificate is actually served. Loading an old certificate alone does not test native issuance.

### Complete a real new order

Choose a controlled, low-traffic test hostname, or a public IP that needs a certificate. Trigger issuance through an existing site configuration or explicit `auto_cert.domains`; do not delete an active certificate to trigger an order. Check the relevant network conditions below, then observe order, challenge, certificate-save and TLS-reload logs. Finally verify the served certificate from an external client.

Check all requested SANs, IP SANs for IP identifiers, trusted chains, the expected profile validity, loading after restart, and correct DNS TXT cleanup. A CA may reuse an existing authorization and skip challenges for that identifier. Use a previously unauthorized test identifier when you need to verify the challenge path itself.

### Observe automatic renewal

Keep a controlled certificate issued by an earlier release (lego engine). Once it reaches its renewal window, observe native renew it; record the old and new serial numbers, `notAfter`, SANs and externally served result. Look for `Certificate is expiring, renewing...` and `Certificate renewed successfully`, and confirm persistence and TLS reload.

`check_interval` is in **hours**. Setting it to `1` on the trial deployment increases check frequency but does not force immediate renewal. The effective renewal window is `min(renew_days days, full certificate lifetime / 3)`. There is currently no `renew --force` CLI command. Full acceptance requires observing a real renewal window. If only new issuance has completed, record automatic renewal as unobserved.

## 4. DNS-01: public, private and split-horizon DNS

Retain the original DNS provider and credentials. Check that the deployed binary includes that provider and all SANs in a group match the same challenge provider. Wildcards require DNS-01. A public CA must see the TXT record in public DNS, even if the application server is private. The [Let's Encrypt challenge documentation](https://letsencrypt.org/docs/challenge-types/) also describes delegation and multiple TXT values.

For a private CA using internal DNS, LiteGate's CNAME/zone lookups, propagation checks and the CA must see the relevant records. In split-horizon DNS, finding a TXT record through an internal resolver does not prove that a public CA can see it. Configure global `propagation_dns`, or override it with provider `config.recursive_nameservers`. Public resolvers are not suitable for every private zone.

```yaml
# Merge into the existing provider config; retain credentials and other settings
config:
  timeout: "15m"
  polling_interval: "10s"
  # recursive_nameservers: "10.0.0.53:53"  # Only for the appropriate internal DNS view
```

Default propagation checks query every authoritative nameserver of the zone (what the CA sees) and do not ask recursive resolvers for the TXT record, so an early NXDOMAIN cannot be cached by a public resolver for the zone's negative TTL (often 10 minutes). Recursive resolvers are checked only when `disable_complete_propagation` is set. A provider-supplied checker uses its own implementation. Permit the required DNS paths through firewalls. `dns_transport: tcp` enables TCP DNS but does not flush caches. When checking recursive resolvers instead, for a previous TXT record with a 600-second TTL, allow the remaining cache lifetime plus polling margin. Native's order budget is at least 10 minutes and includes propagation timeout, an effective fixed wait and another two minutes; a shorter caller deadline still takes precedence.

On-demand authorization, locking and existing-certificate reads retain a two-minute preparation budget. Actual native issuance has a separate order budget, so long DNS propagation is no longer cut off by that fixed two-minute limit. Shutdown, a parent deadline or loss of the distributed lock can still cancel it. Prepare certificates ahead of production traffic when propagation takes minutes; do not rely on the first browser handshake waiting for the entire process.

`propagation_wait: "0s"` with `skip_propagation_check: "true"` skips local propagation checks immediately. Skip alone, without a configured wait, has no effect. The CA still validates the TXT record: skipping does not solve split-horizon DNS, an incorrect zone or incomplete propagation. Keep checks enabled for the production trial. Consider fixed waiting plus skip only after establishing CA visibility and accepting the failure risk; do not hide an incorrect DNS view or missing authoritative responses by disabling checks.

## 5. Public IPv4 and IPv6

The native engine supports IP certificates. A concrete public-IP HTTPS site, an auto-cert-enabled Stream listing the IP, or explicit `auto_cert.domains` can trigger issuance. DNS wildcard authorization does not cover IPs. These reserved addresses illustrate syntax only; replace them with real public IPs you control:

```yaml
auto_cert:
  enabled: true
  acme_engine: native
  ca_provider: letsencrypt
  domains: ["203.0.113.10", "2001:db8::10"]
  default_challenge: tls-alpn
  check_interval: 1
```

Configure IPv6 as a bare address without brackets, a port or `%zone`. HTTP-01 requires CA access to TCP 80; TLS-ALPN-01 requires TCP 443 with `acme-tls/1` negotiation. DNS-01 cannot validate an IP, and reverse DNS cannot substitute for IP control validation; see [RFC 8738](https://www.rfc-editor.org/rfc/rfc8738.html). A successful ordinary HTTPS request alone does not prove a front proxy passes TLS-ALPN challenges.

With no `acme_profile`, only IP orders at Let's Encrypt production/staging automatically select `shortlived`. DNS orders and other CAs retain their default behavior. An explicit profile must be advertised by the relevant directory. [Let's Encrypt profiles](https://letsencrypt.org/docs/profiles/) currently lists **160 hours** for `shortlived`. Default `renew_days: 10` is capped to roughly 53 hours 20 minutes before expiration. Check hourly and observe at least one automatic renewal.

IP clients commonly omit SNI. LiteGate then selects the certificate and site TLS policy using the connection's local destination IP. If NAT/LB rewrites a public destination to a different private IP, LiteGate cannot automatically infer the original public IP. Preserve the matching destination at TLS termination, or terminate TLS at the front proxy. Successful public issuance does not establish that an arbitrary NAT topology can serve the certificate.

## 6. Private CAs, internal IPs and Local CA

Internal IPs require a private ACME CA supporting IP identifiers, or a suitable issuer plugin. Do not submit them to a public CA that cannot issue for them. With the default or a named public CA, automatic site/Stream collection includes only public IPs, excluding loopback, private, link-local, CGNAT, multicast and unspecified addresses. An explicit custom `acme_url` or issuer can use internal IPs. This limits automatic collection: explicit `auto_cert.domains` or managed groups retain issuance intent and do not guarantee public-CA acceptance of internal addresses.

```yaml
auto_cert:
  enabled: true
  acme_engine: native
  ca_provider: custom
  acme_url: "https://ca.internal.example/acme/directory"
  acme_ca_cert: "/etc/litegate/acme-and-issuer-roots.pem"
  domains: ["10.0.0.10", "fd00::10"]
  default_challenge: http
  check_interval: 1
  # acme_profile: "your-ca-profile"  # Only when advertised and required by this CA
```

`acme_ca_cert` accepts a PEM file or inline bundle, extending system-based roots in the process for both ACME HTTPS and issued-chain verification. If the HTTPS service and certificate issuer use different roots, include both in one bundle. Clients must also trust the issuing CA. This does not disable verification or alter the OS trust store. Private CAs do not automatically receive `shortlived`; their challenge network path to the target IP is still required.

When `tls.local_ca` is enabled and allows a name/IP, Local CA takes priority unless an explicit ACME group is configured. Sites/Streams do not implicitly send those identifiers to ACME. `auto_cert.domains` or an enabled managed DNS group expresses explicit ACME intent and continues through that group; remove such groups if those names should use Local CA. Disabling Local CA does not prevent public-IP issuance. Local CA signs directly without ACME, so its success is not a native issuance test. See [Local CA](local-ca.md) for configuration and trust setup.

## 7. Upgrade node by node and roll back

First confirm that nodes share certificate storage, account keys, CA identity and `storage_secret`, with consistent identifier authorization, challenge selection and DNS settings. Certificate sharing also needs challenge sharing. A Consul/LiteMesh backend implementing shared challenges logs `ACME HTTP-01/TLS-ALPN-01 challenges are shared through cluster storage` at startup. Copying certificate files alone does not share active challenges.

Upgrade one node first, check existing certificate loading and service, then arrange a new order and renewal executed by native. A node still running an earlier release may acquire the order lock in shared storage. A shared certificate update alone does not prove native issued it: check the issuing node and its engine logs. HTTP-01/TLS-ALPN-01 requests may reach any node, so every ingress path must answer. Upgrade older nodes lacking shared challenges first, or direct the test identifier's challenge traffic to the trial node.

Expand one node at a time after acceptance. For persistent challenge or renewal failures, load errors or live TLS regressions, roll the affected node back to the previous release binary, using the configuration it ran with before the upgrade, and restart it through the existing deployment method. Newer releases cannot switch back to lego. Preserve accounts, CA, storage, certificates and `storage_secret`. Valid certificates issued by native need not be revoked or deleted; the previous release can load and renew them. Record failure time, node, engine, identifier, challenge, CA error and DNS observations without exposing private keys or DNS API credentials.

## Related configuration

- [Certificate issuance guide](certificate-application-guide.md)
- [Global Auto-Cert configuration](../03-configuration/global-config.md)
- [DNS providers](dns-providers.md)
- [Cluster state and availability](../10-deployment/ha-state.md)
- [CLI reference](../01-getting-started/cli-reference.md)
