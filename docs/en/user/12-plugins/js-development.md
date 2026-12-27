# Developing LiteGate JavaScript plugins

LiteGate can load single-file JavaScript plugins at runtime. DNS-01 is the best place to start: the script calls the DNS provider's API, and LiteGate computes the challenge value, follows CNAMEs, checks propagation, and issues and renews the certificate. Background exporters and configuration pulls also suit JavaScript. Prefer Go plugins for core authentication and high-traffic IDS, because the JavaScript runtime creates a VM and runs the script's top level on every call.

## 1. Start from a working DNS-01 plugin

Use the repository's [Cloudflare plugin](../../../../examples/dns-js/cloudflare.js) as a starting point. Validate it from the repository root first:

```sh
litegate plugins validate-js --capability dns-01 ./examples/dns-js/cloudflare.js
```

Copy the script to `dns/cloudflare.js` under the plugin root. The plugin root defaults to `plugins` in LiteGate's **process working directory** (`/app/plugins` in Docker); set the global `js_plugins.dir` to an absolute path when the working directory is not fixed, for example under systemd. Then add the provider to the main configuration and read the zone ID and API token from environment variables:

```yaml
auto_cert:
  enabled: true
  dns_providers:
    - name: example-cf
      type: js
      domains: ["example.com", "*.example.com"]
      config:
        script: cloudflare.js
        allowed_hosts: api.cloudflare.com
        zone: example.com
        zone_id: env://CF_ZONE_ID
        api_token: env://CF_API_TOKEN
```

Replace the example domains with your own and scope the token to that zone. `name: example-cf` is the instance name. One script can back several instances, each with its own configuration.

## 2. Write your own provider adapter

Create one file per provider, for example `mydns.js`. The filename without `.js` must equal the `name` passed to `definePlugin`, including case. Call `definePlugin` exactly once per file. The skeleton below declares the interface; implement `appendTXT` and `removeExactTXT` against the provider's API. The Cloudflare example above is a complete implementation.

```js
definePlugin({
  name: "mydns",
  apiVersion: 1,
  version: "1.0.0",                 // optional, shown by list-js and the Dashboard
  description: "MyDNS TXT records", // optional
  capabilities: {
    "dns-01": {
      present(record, ctx) {
        appendTXT(record, ctx);
      },
      cleanup(record, ctx) {
        removeExactTXT(record, ctx);
      }
    }
  }
});
```

`record` has `fqdn`, `zone` and `value`. The first two are fully qualified names ending in a dot; `value` is the TXT value to publish for this challenge. Convert the record name as the provider requires. If its API wants relative names, first check on a label boundary that the record really lies inside the zone.

- `present` adds the value. If it already exists, succeed. When the apex and a wildcard are issued together, one `_acme-challenge` name may carry two values at once.
- `cleanup` withdraws only this value. Look it up by name, type and value, then delete it by the provider's record ID. If it is already gone, succeed. If lookups are paginated, check every relevant page.
- Both functions run synchronously and return `undefined` on success. When the provider rejects an operation, report a suitable category with `ctx.fail`.
- Do not use `async`, generator functions or classes. Validation catches the common forms early, but it is a heuristic: an async function that slips through runs up to its first `await` before the host fails it for returning a Promise, so `ctx.http` requests or Go extension calls made before that may already have taken effect.

## 3. Host API

LiteGate passes `ctx` to every handler call. Use it to read the instance configuration, compute signatures or send requests. There is no shared VM state the present and cleanup calls could use to exchange record IDs; if you need an ID during cleanup, look it up again through the provider's API.

| API | Usage |
| --- | --- |
| `ctx.config` | The current instance's settings. DNS and discovery put custom fields directly under `config`; extension plugins under `config.values`. |
| `ctx.log(level, message)` | Emit a redacted log entry (`"debug"`, `"info"`, or `"warn"`, capped at 16 entries per call). |
| `ctx.http(method, url, body, ...headerPairs)` | Synchronous HTTPS. Pass an empty string when there is no body; header arguments alternate name and value. Returns `{ status, headers, body }`; transport errors classify the cause (`timeout`, `dns`, `tls`, `connect`, `canceled`, or `network`). |
| `ctx.fail(kind, message)` | Ends the call. DNS accepts `auth`, `rate_limited`, `record_conflict`, `zone_not_found`, `invalid_config` or `temporary`. The message is capped at 1 KiB. |
| `ctx.sha256(text)`, `ctx.hmacSHA256(key, text, keyEncoding?)` | SHA-256 and HMAC-SHA256 as hex. Pass `"hex"` as the key encoding to chain a binary signing key from a previous step. |
| `ctx.hash(algorithm, text, outputEncoding?)`, `ctx.hmac(algorithm, key, text, keyEncoding?, outputEncoding?)` | `md5`, `sha1`, `sha256`, or `sha512`; output `hex` (default), `base64`, or `base64url`. HMAC keys are read as UTF-8 by default, or as `hex`, `base64`, or `base64url`. |
| `ctx.base64Encode(text, inputEncoding?, outputEncoding?)` | Standard `base64` (default) or unpadded `base64url` from `utf8`, `hex`, `base64`, or `base64url` input. |
| `ctx.base64Decode(text, outputEncoding?)` | Decode standard or URL-safe Base64 into `utf8` (default) or `hex`. |
| `ctx.sign(algorithm, privateKeyPEM, message, outputEncoding?)` | Sign with a PEM private key using `rs256`, `es256` (P-256 raw 64-byte `r\|\|s`), or `ed25519`; output defaults to `base64url` (`base64` and `hex` also supported). |

`allowed_hosts` is a comma-separated list of HTTPS hosts with optional ports (443 when omitted). Background and extension bindings also accept optional `proxy` (outbound HTTP/HTTPS/SOCKS5 proxy), `ca_cert` (PEM path appended to trusted roots, e.g. for private self-signed DNS APIs), and `timeout` (e.g. `45s`, `1s`–`120s`, overriding `js_plugins.background_timeout_seconds` which defaults to 30s). Redirects are not followed. Non-2xx statuses are still returned to the script, so check `status`, and check the body for business errors as the provider documents them. HTTP arguments and the response body are each limited to 1 MiB, with at most 32 header pairs. The `ctx` of IDS, HTTP actions and middleware has no outbound HTTP.

Keep credentials in LiteGate secret references such as `env://CF_API_TOKEN`. Error messages should name the operation, status code or a fixed reason, never credentials, signatures or raw provider responses. Uncaught script exceptions still return a fixed summary to callers, while logging a redacted detail line on the gateway for troubleshooting.

Scripts run inside the gateway process and VMs have no hard memory cap, so deploy only code the operator trusts. Each call records the process heap when it starts. When the heap grows by more than the threshold (about 128 MiB by default, see `js_plugins.heap_growth_limit_mb`) above the earliest start of the calls still running, LiteGate cancels running calls in two stages: if background calls (DNS, exporters, discovery and so on) are running, it cancels those first so concurrent request-path calls are spared; if none remain or growth continues, it cancels all active calls and logs `JavaScript plugin memory guard cancelled running scripts`. Those calls fail with `JavaScript plugins exceeded the memory growth limit` and can be retried. The guard watches the whole process heap, so a burst of gateway allocations counts too. Until the cancelled VMs have exited and a garbage collection has run, new background calls are refused; request-path calls (IDS, actions, middleware) still run. A cancelled JS IDS call rejects the request even with `fail_policy: allow`. One uninterruptible string operation can still allocate hundreds of MiB first, so this is a safeguard, not a hard limit.

IDS, HTTP actions and middleware run the script's top level in a fresh VM for every request, with per-call budgets of 100 ms, 250 ms and 250 ms; validating the top-level declaration uses the same budgets. In production the budget includes waiting for a run slot. IDS and action/middleware have separate slot pools (`js_plugins.ids_slots`, `js_plugins.request_slots`), so slow actions cannot starve IDS. A call that gets no slot within its budget fails with `JavaScript plugins are busy` before any script code ran; JS IDS then applies `fail_policy`. Validation only starts timing once it has a slot, so passing `-t` shows the top level is fast enough on its own, not that every request fits the budget under load; load-test if that matters. When any script is replaced, the change is noticed within about a second and validated in the background; it replaces the running version once it passes, and requests keep the previous version meanwhile. If it does not pass, the previous version keeps running and the error appears in the log, `litegate plugins list-js` and the Dashboard. Resolved `values` of HTTP actions and middleware are cached for about 30 seconds, so a rotated secret takes effect after that at the latest.

## 4. Validate at three levels

1. **Script declaration.** `litegate plugins validate-js --capability <capability> <file.js>` checks syntax, filename, API version and the required synchronous functions. Options go before the file path. Validation runs the top-level declaration without provider credentials and does not call handlers.
2. **Deployed configuration.** After copying the script, run `litegate -t` from LiteGate's working directory to check that the real configuration finds and loads it.
3. **Provider behavior.** Run a DNS-01 dry run against a test zone to verify real TXT writes, propagation and cleanup (a dry run changes TXT records in that zone). Then check two coexisting values for one name, repeated present, repeated cleanup and provider API failures, and finally issue a test certificate covering both the apex and a wildcard.

## 5. Other plugin types

The capability names under `capabilities` select the entry points and return types. One file can declare several capabilities and be bound by each module that needs it. See [JavaScript plugin configuration](configuration.md#javascript-plugins) for each type's configuration, directory, arguments and limits.

- The [metrics exporter example](../../../../examples/metrics-js/README.md) shows background snapshots pushed to an HTTPS endpoint.
- The [HTTP action and middleware example](../../../../examples/action-js/README.md) shows structured responses and passing a request on.
- The [IDS example](../../../../examples/ids-js/README.md) shows reading authorized request fields and returning a decision. Measure concurrent throughput, P99, GC and the timeout ratio before moving a core entry point to JavaScript.

## 6. Extend ctx from Go

When several scripts need a shared internal client, authentication or a special algorithm, register host functions from a Go plugin and compile it in with `litegate build --with <Go package>`. This example registers `companyDNS.normalizeName`:

```go
package companydns

import (
    "context"
    "encoding/json"
    "fmt"
    "strings"

    "github.com/jamesleeon/LiteGate/pkg/plugin"
)

func init() {
    err := plugin.RegisterJSHostExtension("companyDNS", map[string]plugin.JSHostFunction{
        "normalizeName": func(_ context.Context, args []string) (json.RawMessage, error) {
            if len(args) != 1 {
                return nil, fmt.Errorf("expected one DNS name")
            }
            return json.Marshal(strings.ToLower(strings.TrimSuffix(args[0], ".")))
        },
    })
    if err != nil {
        panic(err)
    }
}
```

Grant it with `allowed_extensions: companyDNS` under the `config` of each instance that needs it; separate several namespaces with commas. Names are case-sensitive and unknown names fail configuration validation. Scripts call it from a handler:

```js
const name = ctx.extensions.companyDNS.normalizeName(record.fqdn);
```

- DNS, discovery, configuration sources, certificate issuers and background exporters support this grant. IDS, HTTP actions and middleware do not. An instance that only calls Go extensions may omit `allowed_hosts`; it then has no `ctx.http`.
- Methods take at most 32 string arguments, 256 KiB in total. Encode structured arguments as a JSON string in JavaScript and validate them in Go. The result must be one JSON value of at most 256 KiB; a Go `nil` arrives as `null`.
- Callbacks may run concurrently and must honor the `context.Context` they receive. Its deadline is at most 5 seconds and also bounded by the remaining time of the outer call. Go error text is not exposed to scripts. Callbacks run with the gateway process's privileges and enforce network access and business authorization themselves.
