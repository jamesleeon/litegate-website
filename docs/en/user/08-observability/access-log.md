# Access Log

LiteGate structured access logs capture detailed metrics for every single incoming HTTP(S) request passing through the edge gateway. They serve as the primary source of truth for traffic analysis, API troubleshooting, and security audit telemetry.

---

## 1. Global Logging Configurations

Configure active access log behaviors globally inside your `config.yaml` under the `log` section:

```yaml
log:
  format: json            # json or console — controls all log output, including access logs
  access_log:
    enabled: true
    stdout: true          # write access logs to the console
    level: info           # none, error, warn, info, debug
    file_enabled: false   # set true to write access logs to file
    file: ""              # optional; defaults to ./logs/access.log when file_enabled is true
    max_size: 100         # optional; max size of a single log file (MB)
    max_age: 7            # optional; max number of days to retain old log files
    max_backups: 30       # optional; max number of old log files to retain
    compress: true        # optional; gzip-compress rotated log files
    routing_detail: false # set true for detailed routing-decision logs
```

---

## 2. Structured JSON Field Reference

LiteGate outputs rich L7 routing and networking metadata variables in standard JSON formats to streamline ingestion into downstream Big Data analytics pipelines:

| Property Field | Description | JSON Value Example |
| :--- | :--- | :--- |
| `time` | ISO-8601 timestamp when request processing finished | `"2026-03-22T10:00:00Z"` |
| `client_ip` | Extracted true downstream client IP address | `"1.2.3.4"` |
| `method` | Requested HTTP standard verb | `"POST"` |
| `path` | Requested absolute URL routing pathway | `"/api/v1/user"` |
| `status` | Emitted HTTP response status code | `200` |
| `latency` | Combined gateway L7 processing overhead latency (ms) | `15.5` |
| `upstream` | Physical backend instance IP address mapped by selector | `"10.0.0.5:8080"` |
| `site` | Target site domain | `"api.example.com"` |
| `route` | ID of the matched routing rule | `"user-service-route"` |

---

## 3. Collection Modes & Performance

Access logs support three output targets (`stdout` / `file` / `webhook`), which can be enabled simultaneously:

| Output Target | Write Mode | Impact on Request Performance | Use Case |
| :--- | :--- | :--- | :--- |
| `webhook` | Background batched POST | Formatting, copying and enqueueing | Remote analysis without local files |
| `file` | Background buffered writes and rotation | Formatting and enqueueing | Local retention and collector ingestion |
| `stdout` | Background buffered output; console formatting processes individual records | Formatting and enqueueing | Container collection and debugging |

All three destinations perform I/O in background workers. Request handling still extracts fields, formats records and enqueues them without blocking. Bounded queues drop records when full. Disable stdout and files when only remote analysis is needed to avoid duplicate output.

**Two recommended deployment modes:**

1. **Centralized Mode**: Use `webhook` to asynchronously push logs to a third-party log service or MQ ingress for analysis or storage. Delivery is best-effort; queue overflow or failed sends can lose records.

    ```yaml
    log:
      format: json
      access_log:
        enabled: true
        stdout: false       # send only to the remote service
        file_enabled: false # do not write local log files
        webhook:
          enabled: true
          url: http://<mq-ingress>/access-log  # MQ ingress that enqueues and returns immediately
          batch_size: 100   # max entries per batch, default 100
          interval: 1s      # batch flush interval, default 1s
    ```

2. **File Mode**: Background buffered writes with built-in rotation/cleanup. An independent collector can read these files. Plan disk and collector capacity for the expected log volume.

    **Safe-by-default fallback**: when `file_enabled: true` is set without rotation parameters, the gateway rotates each file at 100 MB and retains only the last 7 days, preventing unbounded disk growth. Tune per available disk space:

    ```yaml
    log:
      access_log:
        file_enabled: true
        max_size: 100      # optional; max size of a single log file (MB)
        max_age: 7         # optional; max days to retain old files (defaults to 7 when both max_age and max_backups are unset)
        max_backups: 30    # optional; max number of archived log files to retain
        compress: true     # optional; gzip-compress rotated log files
    ```

---

## 4. Other Best Practices

1. **Dedicated Storage Volumes**: When using file mode, direct log directories to a dedicated disk partition to prevent log growth from impacting core system operation.
2. **Graceful Shutdown**: On shutdown, the gateway flushes the webhook buffer after it stops accepting requests, minimizing log loss (in centralized mode, delivery is best-effort and logs may still be dropped under extreme conditions).
3. **ELK Ingestion**: In file mode, pair with Filebeat to ship JSON logs directly into Elasticsearch.


## Custom access log templates

```yaml
log:
  format: json
  access_log:
    enabled: true
    stdout: true
    file_enabled: true
    file: ./logs/access.log
    template: '{client_ip} - [{timestamp}] "{method} {uri}" {status} {size_bytes} "{referer}" "{user_agent}" {cost_ms}'
```

Query values in `{uri}` and `{referer}` are written as `REDACTED` (parameter names are kept), so tokens, OAuth codes and API keys never reach disk. Set `raw_query: true` under `access_log` to log them verbatim.

`template` formats access log stdout, files and webhooks consistently. Leave it empty to preserve existing output. Application logs still use `log.format`; dashboard data remains structured. Rotation, asynchronous output and level filtering still apply.

Without a template, webhooks send the built-in JSON object array with `Content-Type: application/json`. JSON object templates also send JSON object arrays, with custom fields per record. Text templates send newline-delimited text with `Content-Type: text/plain; charset=utf-8`. `batch_size` and `interval` apply to all three modes. Existing text-template receivers expecting the old fixed JSON schema should switch to a JSON template or clear the template.

To send only through a webhook, without file or stdout output:

```yaml
log:
  access_log:
    enabled: true
    stdout: false
    file_enabled: false
    template: '{client_ip} {method} {path} {status} {size_bytes} {cost_ms} {trace_id}'
    webhook:
      enabled: true
      url: http://log-service/access-log
      batch_size: 100
      interval: 1s
```

The receiver parses the request body line by line using the same template escaping rules. Delivery remains best-effort: queue overflow or failed sends can lose logs; there is no persistent retry queue.

### Custom JSON objects and batching

A JSON object `template` is compiled at startup. Each record contains only the configured fields, with JSON escaping handled by LiteGate. Webhooks always send a standard JSON object array, even for a single record. Receivers parse JSON once and iterate over the objects.

```yaml
log:
  access_log:
    enabled: true
    stdout: false
    file_enabled: false
    template: '{"timestamp":"{timestamp}","client_ip":"{client_ip}","method":"{method}","path":"{path}","status":{status},"size_bytes":{size_bytes},"cost_ms":{cost_ms},"trace_id":"{trace_id}","user_agent":"{user_agent}"}'
    webhook:
      enabled: true
      url: http://log-service/access-log
      batch_size: 100
      interval: 1s
```

Complete `status`, `size_bytes`, `cost_ms` and `geo_asn` placeholders produce numbers, including quoted complete placeholders. Placeholders embedded in larger strings remain strings. Other fields produce strings; missing strings are empty, and JSON timestamps use RFC3339Nano. Nested objects, arrays and constants are supported; keys must be static. Stdout and files receive one JSON object per line. Text templates retain their existing behavior.

A batch of 100 records is one POST containing 100 objects, rather than 100 POSTs or an array of encoded JSON strings. At low traffic, `interval` flushes partial batches. A single background dispatcher sends serially; bounded queues drop records when full instead of increasing concurrency without limit.

Fields: `timestamp`, `client_ip`, `method`, `path`, `uri` (including the query), `host`, `status`, `size_bytes`, `cost_ms`, `upstream`, `route`, `site`, `trace_id`, `referer`, `user_agent`. Timestamps use the existing structured log timestamp; costs are milliseconds with fractional precision. Empty Referer and User-Agent values become `-`. Missing values become `-`. Newlines, control characters, quotes and backslashes in field values are escaped to prevent forged log lines. Templates must be single-line; unknown or malformed placeholders fail configuration validation. This uses LiteGate `{field}` syntax rather than Nginx `$variables`.

Log settings, including the access log template and destinations, take effect on a successful configuration reload. A matching site and route selects its file. A site-only rule handles other routes on that site. Unmatched records use the default outputs.

```yaml
log:
  access_log:
    enabled: true
    files:
      - site: example.com
        route: checkout
        file: ./logs/checkout.log
    client_ip: ip_mask
    request_headers: {X-Request-ID: keep}
    response_headers: {ETag: keep}
    cookies: {session: redact}
```

Structured logs record the named headers and cookies using keep, redact or hash (HMAC-SHA256 with a random per-process key, so hashes are stable within one process but differ across restarts and nodes). For client_ip, ip_mask keeps the IPv4 /24 or IPv6 /48 prefix.
