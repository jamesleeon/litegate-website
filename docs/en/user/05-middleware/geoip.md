# GeoIP (geographic access control)

GeoIP looks up the client IP's country, subdivision and ASN in local MMDB databases. Use the named `geo_access` middleware to restrict HTTP requests, or record location data in access logs without restricting access. Requests do not call an external GeoIP API.

[中文](../../../zh-cn/user/05-middleware/geoip.md) · [User guide](../README.md)

## 1. Prepare databases

Use a LiteGate build that includes GeoIP support and supply production databases appropriate for your policy:

| Required capability | Database | Global setting |
|---|---|---|
| Country access control or country logs | GeoLite2-Country / GeoIP2-Country | `geoip.database` |
| Country/subdivision policies; city information lookups | GeoLite2-City / GeoIP2-City | `geoip.database`, replacing Country |
| ASN access control or ASN logs | GeoLite2-ASN / GeoIP2-ASN | `geoip.asn_database` |

A Country MMDB is sufficient for country-only rules. Do not load both Country and City; ASN is a separate, optional source.

Start with [MaxMind's GeoLite database documentation](https://dev.maxmind.com/geoip/geolite2-free-geolocation-data/), create an account and obtain databases through its official process. Extract downloads and point LiteGate at the actual `.mmdb` files. LiteGate does not download databases, so download credentials do not belong in its GeoIP configuration.

Only MMDB files with the Country/City/ASN schemas above are supported. CSV, legacy DAT, archives and arbitrary custom MMDB schemas are not accepted. Renaming a file does not convert its format. The repository's `*-Test.mmdb` fixtures are for automated tests, not production lookups.

## 2. Quick start: allow a country

### 2.1 Enable the global source

Merge the following into your existing `config.yaml`, preserving other settings. Adjust ports and directories for your deployment; this walkthrough uses HTTP port 8080 for verification:

```yaml
http:
  port: 8080
sites_dir: /etc/litegate/sites

geoip:
  enabled: true
  database: /var/lib/litegate/geoip/GeoLite2-Country.mmdb
  reload_interval: 5m
```

GeoIP does not need a separate listening port. Enabling the service alone does not restrict sites: attach `geo_access` to the intended routes.

Use absolute paths and make files readable by the LiteGate service account. Relative database paths resolve from the **process working directory**, not the directory containing `config.yaml`. On Windows, YAML paths such as `D:/LiteGate/geoip/GeoLite2-Country.mmdb` work; containers must use the mounted path inside the container.

### 2.2 Create a site

Save this as `/etc/litegate/sites/admin.yaml`:

```yaml
site: admin.example.com
https: false

middlewares:
  regional-access:
    type: geo_access
    config:
      allow_countries: CN
      on_unknown: deny

/:
  use: [regional-access]
  respond: "GeoIP access allowed"
```

This permits client IPs whose database country code is `CN`. Other countries, unknown locations and missing country fields receive `403 Forbidden`. The `respond` action makes verification easy; replace it with your backend after checking the policy:

```yaml
/:
  use: [regional-access]
  proxy: 127.0.0.1:9000
```

For production HTTPS, follow the [site configuration guide](../03-configuration/site-yaml-v2-concepts.md). GeoIP does not change certificate management.

### 2.3 Validate and restart

Use the deployed binary, actual configuration source and service working directory:

```bash
litegate -t -config /etc/litegate/config.yaml
```

Validation checks readable files, compatible formats/types, policy settings and required sources. It does not prove that a real visitor's location is resolved correctly. Restart LiteGate after first enabling global GeoIP. For an existing systemd unit named `litegate`:

```bash
sudo systemctl restart litegate
sudo journalctl -u litegate -n 100 --no-pager
```

Substitute your actual unit name, or restart the corresponding container instance.

### 2.4 Verify from a client

Visit from a client in the allowed country. Before configuring public DNS, you can use:

```bash
curl --resolve admin.example.com:8080:SERVER_IP \
  http://admin.example.com:8080/
```

Replace `SERVER_IP` with the reachable server address. The example returns `GeoIP access allowed` for accepted requests and 403 for denied requests. After switching to proxy, successful responses depend on the backend.

**Loopback and private IPs do not receive public geolocation results.** With `on_unknown: deny`, a local curl or private-network connection is expected to be rejected. Test from a real public client; adding an arbitrary `X-Forwarded-For` header does not simulate a trusted visitor.

## 3. Settings

### Global `geoip`

| Field | Type | Default | Meaning |
|---|---|---|---|
| `enabled` | bool | `false` | Enable local GeoIP service |
| `database` | string | Empty | Country or City MMDB path |
| `asn_database` | string | Empty | ASN MMDB path |
| `reload_interval` | Duration string | `5m` | Local file check interval; `0s` disables polling |

At least one source is required when enabled. Country policies require `database`, subdivision policies require a City database, and ASN policies require `asn_database`.

### Named middleware `geo_access.config`

| Field | Example value | Meaning |
|---|---|---|
| `allow_countries` | `"CN,JP"` | Country codes in the allow group |
| `deny_countries` | `"US,CA"` | Country codes in the deny group |
| `allow_subdivisions` | `"CN-BJ,CN-SH"` | First-level subdivision codes in the allow group; requires City |
| `deny_subdivisions` | `"CN-BJ"` | First-level subdivision codes in the deny group; requires City |
| `allow_asns` | `"64500,64501"` | ASNs in the allow group; numbers here are syntax examples |
| `deny_asns` | `"64500"` | ASNs in the deny group; replace with actual intended ASNs |
| `on_unknown` | `deny` or `allow` | **Required** action when policy-required data cannot be determined |

Use scalar values, with commas for multiple items, rather than YAML lists. At least one allow/deny field is required. Empty items, unknown settings and invalid formats are rejected. Country/subdivision codes are normalized to uppercase. ASNs are nonzero uint32 decimal numbers without an `AS` prefix. There is no middleware `enabled` setting; remove the route's `use` reference to stop applying the policy to that route.

## 4. Combining conditions

Values within one field use **OR**. Different fields within the same allow or deny group use **AND**. Deny is evaluated before allow.

```yaml
middlewares:
  regional-access:
    type: geo_access
    config:
      allow_countries: "CN,JP"
      deny_asns: "64500,64501"
      on_unknown: deny
```

This requires both geographic and ASN databases. A matching denied ASN rejects the request. Once the deny group is known not to match, the country must be CN or JP to pass.

Putting `allow_countries` and `allow_asns` in the same policy requires the country **and** the ASN to match; it is not an either/or rule. A deny-only policy permits requests known not to match its deny group.

Conditions have three outcomes: match, no match, and unknown. A known false condition makes an AND group a nonmatch, even if another field is missing. Otherwise a missing required field makes that group unknown. An unknown deny group continues to allow: a definite allow nonmatch rejects the request; otherwise the result remains unknown and applies `on_unknown`. With only deny configured, an unknown result also applies `on_unknown`.

`on_unknown` covers missing records/fields, nonpublic or special-purpose addresses, invalid IPs and lookup errors. **`allow` permits only a final unknown result; a known country outside the allow list is still rejected.** Missing global service or required sources are configuration errors and cannot be bypassed with `on_unknown: allow`.

To protect only part of a site, attach `use` only to those routes. GeoIP cannot relax existing IP restrictions or authentication requirements.

## 5. Behind a proxy or CDN

GeoIP uses the client identity resolved by gateway ingress. Declare the actual trusted proxy addresses or networks globally:

```yaml
real_ip:
  trusted_proxies:
    - 10.20.0.10/32
```

Replace the example with your proxy's real egress address. The proxy must maintain the forwarding chain correctly. Without trusted proxy configuration, LiteGate may see the proxy address; XFF from an untrusted peer does not establish visitor identity. Do not trust all sources just to simplify testing.

See [IP restrictions](ip-restriction.md) for more information about forwarded client IPs.

## 6. Logs and runtime status

### Record locations without restricting access

After enabling a global source, merge these log settings without attaching `geo_access`:

```yaml
log:
  access_log:
    enabled: true
    geoip: true
```

Structured access logs add `geo_country`, `geo_subdivision`, `geo_asn` and `geo_status` inside `request`. Missing ASN data is represented by 0; this is not a real resolved ASN. A successful country lookup does not guarantee subdivision or ASN data.

Text templates support the same fields:

```yaml
log:
  access_log:
    enabled: true
    template: '{client_ip} {host} {status} {geo_country} {geo_subdivision} {geo_asn} {geo_status}'
```

GeoIP placeholders trigger lookups without additionally setting the log's `geoip: true`, but global `geoip.enabled` must be enabled. Missing location fields render empty in templates. `geo_status` can be `found`, `not_found`, `non_public`, `invalid_ip` or `unavailable`; `found` means at least one record type matched, not that all fields are present.

### Inspect loaded databases

If you already use a protected Dashboard, query with its existing authentication. Adjust the port to your Dashboard configuration:

```bash
curl -H "X-API-Key: $TOKEN" http://127.0.0.1:9999/status/json
```

Inspect `geoip`: `enabled`, `generation`, `geographic` / `asn` database `type` and `build_epoch`, `last_check`, `last_load`, `last_error`, `reload_success` and `reload_failure`. Any successful source replacement advances the active generation. A partial success retains the failed source error and can increment both success and failure counters. GeoIP does not automatically enable Dashboard; see the [Dashboard API](../08-observability/dashboard-api.md) for setup and authentication.

When metrics are enabled, inspect `litegate_geoip_lookups_total`, `litegate_geoip_lookup_duration_seconds`, `litegate_geoip_reloads_total` and `litegate_geoip_database_build_epoch`.

## 7. Updating files and configuration

LiteGate checks and reloads local files; it does not fetch MaxMind updates. Arrange a separate download task following [MaxMind's update guide](https://dev.maxmind.com/geoip/updating-databases/).

Write a complete replacement to a temporary path on the same filesystem, then replace the active file. For example on Linux:

```bash
# First ensure the download is complete and readable by LiteGate's service account.
cp /path/to/download/GeoLite2-Country.mmdb \
  /var/lib/litegate/geoip/GeoLite2-Country.mmdb.next
mv /var/lib/litegate/geoip/GeoLite2-Country.mmdb.next \
  /var/lib/litegate/geoip/GeoLite2-Country.mmdb
```

Do not overwrite an active path with a partial download. After the check interval, inspect `generation`, `last_load` and errors. Sources are checked and updated independently. Corrupt, unreadable or rejected sources retain their previous readers without blocking the other source. A rejected geographic downgrade stays visible in status while ASN can still update, until the geographic file is repaired. Country to City upgrades can hot reload; City to Country downgrades are rejected and require restart. An unchanged rejected downgrade is not repeatedly read, verified or logged; changing the files permits a new attempt.

Global enablement, paths and check interval changes require restart. Middleware policy edits use the existing site configuration loading process; validate with `-t` before publishing. With `reload_interval: 0s`, restart after replacing files. Each node maintains local copies; stop the service to deploy a complete set if strict cross-file release consistency is required.

Each file is limited to 512 MiB. The current implementation owns immutable memory copies, so updates need room for both old and new sets. Disabling polling does not unload existing data.

## 8. Troubleshooting and current scope

| Symptom | Check |
|---|---|
| Startup reports `open failed` | Paths, service-account permissions, working directory and container mounts |
| `unsupported MMDB schema` or `invalid MMDB` | Extract the archive; verify format/type and that ASN is not configured as the geographic source |
| Subdivision policy fails validation | Use City in `database` and country-prefixed codes such as `CN-BJ` |
| Local/private-network tests always return 403 | With `on_unknown: deny`, loopback/private addresses have unknown public location |
| All traffic appears to come from one location | Check trusted proxies, forwarding chain and logged `client_ip` |
| Updates still show an old version | Check polling, file changes and `last_error`; retaining a good old version after failure is expected |
| Sources are configured but nothing is restricted | Reference the middleware through `use` on the intended routes |

This release supports HTTP country, subdivision and ASN policies and location logs. City names are not policy selectors. L7 country/ASN routing is supported (section 10). Geographic request-header injection and geographic rate limits are not implemented. See the next section for TCP/UDP/SOCKS5 Stream policies and scan protection. Geolocation describes the network exit; proxies and VPNs affect the result. Keep authentication on management interfaces.

Related: [Global configuration](../03-configuration/global-config.md) · [Middleware pipeline](pipeline.md) · [Access logs](../08-observability/access-log.md) · Repository example (`examples/geoip/README.md`)

## 9. L4 Stream and scan protection

Streams inline the same policy keys and share the global GeoIP sources:

```yaml
name: regional-tcp
protocol: tcp
port: 15432
enabled: true
upstream: 127.0.0.1:5432
geo_access:
  allow_countries: CN
  deny_asns: '64500'
  on_unknown: deny
```

TCP and SOCKS5 check once after the IP ACL and before handshake or backend dialing. UDP checks on session creation, never per packet in an established session. Denied UDP source IPs are cached for 30 seconds, with at most 4096 entries per listener; a database generation change invalidates cached decisions. UDP plugins have no proxy sessions and cache source-IP admission decisions for 30 seconds, also bounded to 4096 entries. Policy edits use existing Stream reloads and do not retroactively terminate TCP/SOCKS5 connections. Streams currently inline policies rather than referencing HTTP named middleware.

Scan protection can add a small risk bonus for selected ASNs:

```yaml
scan_protection:
  enabled: true
  geo_asn_scores:
    64500: 5
```

Replace the example ASN. This requires globally enabled GeoIP and an ASN database. ASNs must be nonzero, and each bonus must be 1–10. Lookups and bonuses occur only while recording existing suspicious activity, at most once per IP per observation window. GeoIP never sets StrongSignal and cannot independently cause a ban. Normal ingress checks inspect existing IP state without querying the databases. Recorded probe events include available `country` and `asn` fields.

The app owns one Service shared by HTTP policies, logs, scan protection and L4. HTTP requests without consumers do not attach lookup state. Untrusted direct connections share lazy results invalidated by database generation; trusted proxies retain per-request identity and results. Startup fully verifies sources once; `-t` shares a separate read-only validation snapshot. Ordinary configuration reloads do not reread or Verify entire databases.

Database hot updates do not re-evaluate established TCP/SOCKS5 connections or UDP sessions. Direct SNI connections retain the peer address. Streams dispatched through Forward/Connect use the supplied connection RemoteAddr, exactly as IP ACLs do. The protocol layer may construct this logical client address from validated source metadata; GeoIP does not separately parse tunnel HTTP forwarding headers. Confirm that this address represents the real client before deployment. Private, loopback or unknown tunnel addresses are rejected with on_unknown: deny.

## 10. L7 upstream routing by country or ASN

Use `GeoCountry("CN")` or `GeoASN("13335")` inside `match.rule`. Multiple string arguments use OR, for example `GeoCountry("CN", "HK")`. Country codes are case-insensitive. ASNs are nonzero uint32 decimal strings without the `AS` prefix. Combine these predicates with paths, methods and `ClientIP()` using existing rule operators and route priorities.

```yaml
site: regional.example.com
routes:
  - name: mainland
    priority: 200
    match:
      rule: 'GeoCountry("CN")'
    proxy: http://127.0.0.1:9001
  - name: selected-asn
    priority: 100
    match:
      rule: 'GeoASN("13335")'
    proxy: http://127.0.0.1:9002
/:
  proxy: http://127.0.0.1:9003
```

Replace the example backends with real services. CN takes priority and selects 9001; remaining requests with known ASN 13335 select 9002; other and unknown clients select 9003. Enable global GeoIP. Country rules require `geoip.database`; ASN rules require `geoip.asn_database`. Missing sources fail configuration validation. Startup and `-t` still fully verify database files.

Routing predicates do not reject requests and have no `on_unknown` setting. Nonpublic/invalid addresses, missing records or fields, and unavailable lookups are unknown. A geographic predicate does not match an unknown result, and `!GeoCountry("CN")` also remains unknown rather than identifying an overseas client. Known false wins in AND; known true wins in OR. Thus `Path("/health") || GeoCountry("CN")` can match through its independent path condition. Configure an explicit fallback route rather than using negation as a fallback.

Country and ASN predicates and all candidate routes share the first lazy result for one routing decision; a concurrent reload cannot mix generations during selection. Put cheap conditions first, for example `PathPrefix("/api") && GeoCountry("CN")`, to avoid lookups on short-circuited branches. Requests without geographic routing, logging or access-policy consumers do not attach lookup state.

`ClientIP()` now prefers the resolved ingress client identity, matching GeoIP behavior. Without ingress metadata it falls back to the connection address and never independently trusts XFF. Configure `real_ip.trusted_proxies` for CDN/LB deployments. Dashboard routing explanations also support these rules through their `client_ip` input.

`geo_access` remains separate access control: a rejection does not try the next route. Remove a site-wide CN-only access policy if overseas clients should reach another backend. Geographic upstream routing is L7 only; L4 continues to use connection admission policies.

When a URL serves different content by geography, disable CDN caching for that path or have the backend set `Cache-Control: private`. LiteGate does not automatically add a geography-aware `Vary` header; a shared cache can otherwise serve one region’s response to another. MCP `lookup_route` accepts `client_ip` to simulate geographic routing; without it the tool reports that the result depends on GeoIP.
