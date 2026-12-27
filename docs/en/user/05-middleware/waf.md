# WAF (Web Application Firewall)

LiteGate includes a high-performance, lightweight **Web Application Firewall (WAF)** that inspects requests at the edge and blocks common exploits before they reach your backend. You can configure it inline on a route (or site defaults), or define it as a reusable named middleware (`type: waf`).

---

## 1. Detected Threat Patterns

Out of the box, the built-in WAF scans for:

- **SQL Injection (SQLi)**: `UNION SELECT`, numeric/string tautologies, `SLEEP()`/`PG_SLEEP()`/`WAITFOR DELAY`, stacked queries, and inline-comment obfuscation (e.g. `UN/**/ION`).
- **Cross-Site Scripting (XSS)**: `<script>`/`<svg>` tags, `onerror=`/`srcdoc=` event handlers, `javascript:` pseudo-protocols, and execution sinks.
- **Path Traversal & Sensitive File Probes**: `../`, `..\\`, double URL-encoded traversal, NUL-byte obfuscation, and probes targeting `/etc/passwd`, `.git/config`, or `WEB-INF/web.xml`.
- **OS Command Injection**: shell chaining (`&&`, `||`, `$(...)`, backticks) and common OS binary execution.
- **SSTI / JNDI (Log4Shell)**: `${jndi:ldap://...}` and template-injection gadget chains (`__class__`, `__subclasses__`, etc.).
- **XXE**: `<!ENTITY ... SYSTEM/PUBLIC>` and internal DTD declarations.
- **SSRF**: cloud metadata endpoints (`169.254.169.254`, etc.) and dangerous schemes (`gopher://`, `file://`, `dict://`).

By default the WAF inspects Query parameters (split per key/value to avoid `&` delimiter false positives), `Path`, `RawPath`, `User-Agent`, and `Referer`. You can opt in to **Cookie**, **custom Header**, and **bounded Request Body** inspection, with bounded multi-pass URL decoding (default 2 passes).

---

## 2. Configuration

### 2.1 Inline Route Configuration

```yaml
site: example.com
routes:
  - name: app
    match:
      path_prefix: /
    waf:
      enabled: true
      block_mode: true # true = reject with reject_status (default 403); false = audit only
      sensitivity: medium # low | medium | high
      inspect_body: true
      max_body_size: 65536
      inspect_cookies: true
      anomaly_threshold: 0 # 0 = block on first blocking hit; >0 = accumulate score
      exempt_ips:
        - "10.0.0.0/8"
      exclude_paths:
        - "/webhook/*"
      exclude_params:
        - "redirect_uri"
      disabled_rules:
        - "sqli-comment"
      report_to_scan_protection: true
    proxy:
      - "localhost:8080"
```

### 2.2 Named Middleware Reuse

```yaml
site: api.example.com
middlewares:
  api-waf:
    type: waf
    config:
      enabled: true
      block_mode: true
      sensitivity: high
      inspect_body: true
      max_body_size: 32768
      exclude_params: "state,redirect_uri"
      report_to_scan_protection: true
routes:
  - name: api
    match:
      path_prefix: /api
    use:
      - api-waf
    proxy:
      - "localhost:8080"
```

### 2.3 Configuration Fields

| Field | Type | Default | Purpose |
| --- | --- | --- | --- |
| `enabled` | bool | `false` (`true` for named middleware) | Enable the WAF. |
| `block_mode` | bool | `false` | `true` rejects matching requests; `false` logs/records metrics only (audit mode). |
| `sensitivity` | string | `medium` | Detection aggressiveness: `low`, `medium`, or `high`. |
| `inspect_body` | bool | `false` | Enable bounded body inspection (replays the stream intact to upstream). |
| `max_body_size` | int64 | `65536` | Maximum body bytes inspected (allowed range `0`–`10485760`, i.e. 10 MiB; `0` uses the default); larger bodies inspect only the prefix, preserve the full stream, and do not trigger `body`-targeted `allow` rules. |
| `body_content_types` | []string | JSON/Form/XML/Text/GraphQL | Content-Types eligible for body inspection (supports `text/*` wildcards). |
| `inspect_cookies` | bool | `false` | Inspect `Cookie` headers (honors `exclude_params`). |
| `inspect_headers` | []string | empty | Extra headers to inspect beyond `User-Agent` and `Referer`. |
| `max_decode_depth` | int | `2` | Maximum iterative URL-decoding passes (1–4). |
| `disabled_rules` | []string | empty | Rule IDs or categories to disable (e.g. `sqli-comment`, `ssrf`). |
| `rule_actions` | map[string]string | empty | Per-rule or per-category override: `block`, `log`, or `off`. |
| `anomaly_threshold` | int | `0` | Score threshold; `0` blocks immediately, `>0` accumulates scores across fields before blocking. |
| `custom_rules` | []object | empty | Custom rules (`id`, `targets`, `pattern`/`contains`, `action`: `block`/`log`/`allow`, `score`); `pattern` defaults to case-insensitive (`(?i)`, use `(?-i)` for case-sensitive), and `action: allow` requires explicit `targets`. |
| `exempt_ips` | []string | empty | Client IPs or CIDRs exempted from WAF checks. |
| `exclude_paths` | []string | empty | Paths exempted from WAF checks (supports trailing `*` prefix match). |
| `exclude_params` | []string | empty | Query/Form/Cookie parameter names skipped during inspection. |
| `exclude_headers` | []string | empty | Lowercased header names skipped during inspection. |
| `report_to_scan_protection` | bool | `false` | Report WAF hits to global `ScanProtector` for automatic throttling/tarpit/banning. |
| `scan_protection_score` | int | `30` | Risk score added when reporting to `ScanProtector`. |
| `reject_status` | int | `403` | HTTP status code returned on block (400–599). |
| `reject_body` | string | `"Access Denied"` | Custom block response body. |
| `reject_content_type` | string | `"text/plain; charset=utf-8"` | Custom block response `Content-Type`. |
| `expose_rule` | bool | `false` | Include the matched category in the default block body; off by default to avoid leaking rule details. |
| `engine` | string | `"builtin"` | WAF engine name; reserved for registered `WAFEngine` plugins. |

---

## 3. Detection Response & Observability

When `block_mode: true` and a request is blocked:

1. The client receives `reject_status` (default `403 Forbidden`) with `X-WAF-Action: Block`.
2. The gateway emits a warning log with `client_ip`, `trace_id`, `source`, `attack_type`, `rule_id`, `score`, `sample`, and `uri`.
3. Prometheus metrics are updated:
   - `litegate_waf_detected_requests_total{rule, source}`: all rule detections including audit mode.
   - `litegate_waf_blocked_requests_total{rule, source}`: requests actually blocked.
   - `litegate_requests_rejected_total{reason="waf"}`: global gateway rejection counter.

---

## 4. Best Practices

1. **Roll out in audit mode first**: run with `block_mode: false`, inspect `rule_id` and `sample` in logs, add `exclude_params` / `disabled_rules` or tune `anomaly_threshold`, then enable `block_mode: true`.
2. **Pair with ScanProtection**: enable `report_to_scan_protection: true` so repeat exploit scanners are automatically throttled or banned at the edge.
3. **Enable body inspection selectively**: turn on `inspect_body: true` on JSON/Form API routes with a bounded `max_body_size` (e.g. `65536`), leaving file upload routes bypassed.

## Sensitivity and Counters

Omitted `sensitivity` defaults to `medium`. Unknown values are rejected at config load time.

| Level | Detection scope |
|---|---|
| `low` | Explicit injection/execution syntax (`UNION SELECT`, tautologies, script tags, event handlers, traversal, shell execution, JNDI/SSTI, XXE, metadata SSRF); allows ambiguous `HAVING`, SQL comment markers, and standalone `alert()` fragments |
| `medium` | `low` plus `ORDER BY`, `GROUP BY`, `HAVING`, `information_schema`, SQL comment markers, standalone JS execution sinks, and non-HTTP SSRF schemes |
| `high` | `medium` plus `SELECT … FROM`, `INSERT INTO`, `DELETE FROM`, `UPDATE … SET`, and `DROP TABLE/DATABASE` |

Query and `application/x-www-form-urlencoded` form decoding treats `+` as a space; path and header decoding preserves `+`.
