# Routing tests and change impact (`litegate test`)

`litegate -t` only checks that a configuration loads. `litegate test` answers what happens to a request: which route it matches, which instances it can reach, and whether it is refused. It can also show which of those results a new configuration changes.

The command does not start a gateway, contact a backend, registry or Redis, or consume rate-limit quota. Route matching, rewrites, JWT identity projection, IDS decisions and instance filtering use the gateway's own code.

## Quick start

```yaml
# cases.yaml
instances: # Replaces discovery: every instance of the service
  orders:
    - {id: acme-1, port: 9001, metadata: {cluster: acme, version: v2}}
    - {id: shared-1, port: 9002, metadata: {cluster: shared, version: v1}}

tests:
  - name: acme reaches only its own cluster
    request:
      host: app.example.com
      path: /api/orders
      protocol: https
      identity: {tenant: acme}
    expect:
      route: orders-api
      instances: [acme-1]
      excluded: {shared-1: selector}
```

```bash
litegate test --config config.yaml cases.yaml
```

```text
PASS    acme reaches only its own cluster
        not checked: authentication (assumed to succeed for request.identity)

1 passed, 0 failed, 0 unknown
```

The command exits with an error when a case fails or cannot be decided, so it can run in CI. A complete example is in `examples/ids-saas-routing/cases.yaml`.

## Options

| Option | Description |
| --- | --- |
| `--config` | Main configuration to test; default `config.yaml`. `LITEGATE_CONFIG` is used when it is omitted |
| `--workdir` | Where relative paths in the configuration start; default is the directory of the main configuration. Set it if the gateway starts elsewhere |
| `--baseline` | Older main configuration; compares the two |
| `--baseline-workdir` | `--workdir` for the older configuration |
| `--json` | Print JSON |
| `-v` | Show every simulated result, the reason for each instance, and load warnings |

## Case fields

Unknown fields are errors, so a misspelled assertion is not ignored.

**`instances`**: keys are discovery service names, or `namespace/service`. An instance accepts `id`, `address` (default `127.0.0.1`), `port`, `metadata`, `tags`, `healthy` (default `true`) and `gray`. Without `id`, it is named `address:port`. Static upstreams in the configuration need no entry.

**`request`**

| Field | Description |
| --- | --- |
| `host` | Required; include a non-default port |
| `path` | May include a query; default `/` |
| `method`, `headers`, `cookies` | The method defaults to `GET` |
| `protocol` | For example `https`. With `force_https`, an HTTP request results in 308 |
| `entrypoint` | Needed when the site is limited to named entrypoints |
| `client_ip`, `remote_ip` | Needed by IP and GeoIP conditions. Forwarding headers are kept only when `remote_ip` is a trusted proxy |
| `identity` | The caller after authentication; omit it for an anonymous request |

`identity` states that authentication succeeded. No token is verified:

- JWT routes: `tenant` and `subject` fill the claims named by the route's `tenant_claim` and `subject_claim`. Put other claims in `claims`.
- Other authentication: list the headers it adds after success in `headers`.
- On a route without authentication, `identity` is ignored. An `X-Tenant-ID` in the request `headers` is removed, as it is for a real request.

**`expect`**: only the fields you write are checked.

| Field | Description |
| --- | --- |
| `site`, `route`, `path` | `path` is the path and query after rewriting |
| `outcome` | `forward`, `respond`, `reject`, `not_found`, or `handled` (built-in endpoints such as health checks, and actions that are not simulated, such as files) |
| `status` | Only for responses from the gateway itself; a backend's status cannot be simulated |
| `location` | `Location` header of a response from the gateway itself, redirect or not; `""` means the header is absent |
| `selector`, `meta`, `meta_fallback` | The effective hard conditions, soft preferences, and whether the preference fell back |
| `instances` | The exact set of candidates, in any order; `[]` means none |
| `excluded` | Why an instance was excluded |

Exclusion reasons: `service_tag`, `registry_unhealthy`, `active_health`, `selector`, `route_tags`, `meta_preference`, `passive_ejected`, `gray_split`, `connect_offline`.

## `PASS`, `FAIL` and `UNKNOWN`

`UNKNOWN` means an assertion depends on a step that cannot be simulated. For example:

- The service is missing from `instances`, or the route uses a `weighted` or `failover` service.
- An anonymous request meets authentication that an external service decides, or the request carries an unverified token.
- The route restricts IP addresses and the case has no `client_ip`.
- The case asserts `location`, but the route uses a plugin middleware, or `error_pages` may replace the error response.
- The IDS Provider does not declare simulation support. The built-in `js` provider does; for your own, see [IDS Provider development](../../ids-provider-plugin-guide.md).

These middlewares do run: `headers` (including `request_headers` and `response_headers`), `strip_prefix`, `replace_path_regex`, `redirect_scheme`, `redirect_regex`, `ip_restriction`, `geo_access` and `cors`.

`not checked` lists configured steps that did not run, such as WAF, rate limits and plugin middlewares. They do not affect the case, but may change a real request.

Tests also do not cover sites generated from service tags or KV, L4 streams, which candidate the load balancer finally picks, retries, or live health and circuit state. Verify critical paths with real requests before a release.

## Comparing two configurations

```bash
litegate test --baseline old/config.yaml --config new/config.yaml cases.yaml
```

Each configuration needs its own directory; `git worktree` is one way to check out the old version. The same cases run against both, and the old configuration loads in a separate process. `expect` is optional here; any assertions apply to the new configuration only.

```text
CHANGED acme reaches only its own cluster
        instances: [acme-1] -> [shared-1]
SAME    beta uses the shared cluster

Cases: 1 changed, 1 same, 0 unknown
Changed files: sites/app.yaml (changed)
Route orders-api of app.example.com (changed): 2 case(s)
NOT VERIFIED route reports of app.example.com (added): no decided case reaches it
1 changed route(s) are not verified; add cases for them.
```

- Affected tenants come only from your cases. A tenant without a case is not reported.
- `NOT VERIFIED` marks a route whose definition changed but that no case covers.
- A change to a `js` policy script counts as a change to the routes that use it.
- If only site-level or global settings changed, the route list may be empty; check `Changed files`.
- `SAME` only means that the simulated results are equal. After a change to a setting that is not simulated, such as a timeout, retries or a file directory, a case can still be `SAME`; the route line then says that no case shows a difference.
- If headers or body of the gateway's own response changed, the report says that `response` differs, without its content.
- `CHANGED` does not affect the exit status. A failed assertion, an assertion that cannot be decided, or a case that cannot be compared does.
- The report contains simulated results such as paths, selectors and redirect targets, but no configuration file content.
