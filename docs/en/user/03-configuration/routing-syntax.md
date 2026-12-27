# Routing Syntax Reference: Path Keys and Match Conditions

This page covers how v2 site files match requests to routes: the four path markers, values accepted under path keys, additional conditions, wildcard value syntax, matching order, and static rewrites.

Every YAML example on this page is executed by automated tests (`internal/router/cookbook_test.go`). In check blocks, the request is on the left of `=>` and the expected result is on the right. `8080 /path` means the request reaches backend 8080 with the path `/path`; `200 "ok"` means the gateway returns status 200 and `ok` directly.

For scenario-based examples, see the [Cookbook](../cookbook/README.md). For all configuration fields, see the [site configuration reference](site-config.md).

---

## Quick Reference

```text
Path keys (at the top level of a site file)
  /path          Case-sensitive prefix with path boundaries
  ~/path         Case-insensitive prefix
  =/path         Case-sensitive exact path
  ~=/path        Case-insensitive exact path
  =/a, =/b, /c   Shared configuration; each member needs its own marker

Path-key values
  Address        /api: localhost:8080              Proxy to that address
  Service name   /api: orders                      Reference services.orders
  Mapping        /api: {proxy: ..., strip_prefix: true}
  Route list     /api: [{match: {...}, proxy: ...}, ..., fallback]

Additional match conditions (ANDed with the path)
  method   GET / [POST, PUT]; standard methods must be uppercase
  header   {X-Gray: canary}; header names are case-insensitive
  query    {state: "new_*"}; parameter names are case-sensitive
  rule     An expression, such as ClientIP(`10.0.0.0/8`)

Header/query value syntax
  abc           Exact match
  new_*         * matches any character sequence, case-sensitively
  ~new_*        A leading ~ ignores case
  literal:*/*   Literal value; * and leading ~ have no special meaning
  regex:^\d+$   Regular expression
  [a, b_*]      Match any listed alternative

Rewrites
  rewrite: /new_path      Replace the whole path; preserve the query string
  rewrite: {path: ...}    Regex rewrite; see rewrite.md
```

---

## 1. Mapping nginx location Rules

Use this table when migrating from nginx:

| nginx | LiteGate | Notes |
|---|---|---|
| `location /api/ { ... }` | `/api: ...` | Prefix. LiteGate respects path boundaries: `/api` matches `/api` and `/api/x`, but not `/apix` |
| `location ~* ^/goapi { ... }` | `~/goapi: ...` | Case-insensitive prefix |
| `location = /health { ... }` | `=/health: ...` | Exact path |
| No direct equivalent | `~=/OrderPush: ...` | Case-insensitive exact path |
| `location / { ... }` | Top-level `proxy:`, `spa:`, etc. | Site fallback, used when no path route matches |
| `location ~ \.php$ { ... }` | `match: {path: "*.php"}` under `routes` | Wildcard path; see [Section 6](#6-matching-order) |
| `if ($arg_state ~ ^new_) { ... }` | A route list under a path key with `match.query` | See [Section 4](#4-additional-match-conditions) |

An important difference: nginx regex locations are checked in declaration order. LiteGate sorts by exact paths, conditions without native path fields, and prefixes from longest to shortest. Conditional routes within the same path group retain declaration order. See [Section 6](#6-matching-order).

---

## 2. The Four Path Markers

<!-- case: path-markers -->
```yaml
site: example.com
/api: localhost:8080
~/goapi: localhost:8081
=/health:
  respond: ok
~=/OrderPush: localhost:8082
proxy: localhost:8083
```

```check
GET http://example.com/api/users     => 8080 /api/users
GET http://example.com/apix          => 8083 /apix
GET http://example.com/GoApi/v1      => 8081 /GoApi/v1
GET http://example.com/health        => 200 "ok"
GET http://example.com/health/deep   => 8083 /health/deep
GET http://example.com/orderpush     => 8082 /orderpush
GET http://example.com/ORDERPUSH/x   => 8083 /ORDERPUSH/x
```

- `/api` does not match `/apix`: prefixes respect path boundaries.
- `=/health` matches only `/health` itself; `/health/deep` uses the site fallback.
- `~=/OrderPush` matches case variants such as `/orderpush` and `/ORDERPUSH`, while remaining an exact-path match.

**Write decoded paths.** The gateway matches the decoded request path, so path keys reject `%`: write `=/a b`, not `=/a%20b`.

<!-- expect-error: match paths must use decoded paths -->
```yaml
site: example.com
=/a%20b: localhost:8080
```

**Case conflicts.** If two routes have identical additional conditions and paths differing only in case, and either route ignores case, loading fails with `duplicate normalized match`. The same request could otherwise match both. Two case-sensitive variants may coexist, such as `=/OrderPush` and `=/orderpush`.

<!-- expect-error: duplicate normalized match -->
```yaml
site: example.com
=/OrderPush: localhost:8080
~=/orderpush: localhost:8081
```

**Exact paths cannot strip their prefix automatically.** `strip_prefix: true` requires a prefix match and is rejected under `=/path`:

<!-- expect-error: true requires a prefix match -->
```yaml
site: example.com
=/callback:
  proxy: localhost:8080
  strip_prefix: true
```

---

## 3. Path-Key Values

A path key accepts a string, a mapping, or a list of routes.

<!-- case: path-values -->
```yaml
site: example.com
services:
  orders: {to: localhost:8080}

/orders: orders
/legacy: localhost:8081
/admin:
  proxy: localhost:8082
  strip_prefix: true
=/callback:
  - match: {query: {state: "new_*"}}
    proxy: localhost:8083
  - orders
```

```check
GET http://example.com/orders/1               => 8080 /orders/1
GET http://example.com/legacy                 => 8081 /legacy
GET http://example.com/admin/users            => 8082 /users
GET http://example.com/callback?state=new_1   => 8083 /callback?state=new_1
GET http://example.com/callback?state=old     => 8080 /callback?state=old
```

### 3.1 Strings: Service Names or Addresses

Strings are resolved in this order:

1. A name declared in `services` references that service, equivalent to `service: orders`.
2. A value containing `:`, `.`, or `/` is a proxy address, equivalent to `proxy: localhost:8081`.
3. Anything else produces `unknown service`.

The third rule catches typos before a misspelled service name becomes a hostname that fails DNS resolution at runtime.

<!-- expect-error: unknown service -->
```yaml
site: example.com
services:
  orders: {to: localhost:8080}
/orders: ordres
```

To proxy to a hostname with no dot or port, use explicit `proxy:` syntax, such as `/api: {proxy: backend}`. Explicit `proxy:` always means an address, even when a service has the same name.

Services declared in `sites/_shared.yaml` also participate in the first resolution step. Site-local definitions take precedence over shared services with the same name.

### 3.2 Mappings: Complete Routes

A mapping defines a complete route: one action (`proxy`, `service`, `respond`, `serve`, `spa`, `redirect`, etc.) alongside governance settings (`strip_prefix`, `use`, `cors`, `rate_limit`, `rewrite`, etc.).

### 3.3 Route Lists: Conditional Routing at One Path

Each list entry is a route, expressed either as a mapping or as a string resolved using Section 3.1. Typically, the first entries have `match` conditions and the last entry is an unconditional fallback.

A list containing **multiple string-only entries** is rejected because it would define routes with identical conditions. For load balancing, use `proxy: [a, b]`:

<!-- expect-error: for load balancing use proxy: [a, b] -->
```yaml
site: example.com
/api: [localhost:8080, localhost:8081]
```

<!-- case: load-balance -->
```yaml
site: example.com
/api:
  proxy: [localhost:8080, localhost:8081]
```

```check
GET http://example.com/api/x   => 8080|8081 /api/x
```

---

## 3.4 Sharing Configuration Across Multiple Paths

Separate complete path keys with commas. Every member needs its own marker (`/`, `~/`, `=/`, or `~=/`):

<!-- case: grouped-paths -->
```yaml
site: example.com
services:
  new_oauth: {to: localhost:8080}
  old_oauth: {to: localhost:8081}

=/authorize, =/token, =/new_callback: new_oauth
=/oauth, ~=/OrderPush, /legacy: old_oauth
```

```check
GET http://example.com/token          => 8080 /token
GET http://example.com/new_callback   => 8080 /new_callback
GET http://example.com/orderpush      => 8081 /orderpush
GET http://example.com/legacy/a       => 8081 /legacy/a
GET http://example.com/token/x        => 404
```

- Compilation generates an independent route for each path, preserving its native matching priority instead of combining paths into a regex.
- If the value is a route list, the whole list is expanded separately for each path.
- Explicit route names receive suffixes such as `__path_1` and `__path_2` to keep them unique.
- Commas are separators. For a literal comma in a path, use `match.path` under `routes`.
- Whitespace around grouped members is ignored. A single quoted path key preserves trailing spaces; use a separate key or `routes` with `match.path` when a path needs a literal trailing space.

Omitting a marker produces an error:

<!-- expect-error: each grouped route key must start with -->
```yaml
site: example.com
=/a, b: localhost:8080
```

---

## 4. Additional Match Conditions

Routes under path keys may specify `match`. These conditions are ANDed with the path. Different fields are ANDed together; alternatives within a field's list are ORed.

| Field | Syntax | Notes |
|---|---|---|
| `method` | `GET`, `[POST, PUT]` | Case-sensitive. Standard methods such as GET and POST must be uppercase; `get` is rejected |
| `header` | `{X-Gray: canary}` | Header names are case-insensitive; see [Section 5](#5-condition-value-syntax) for values |
| `query` | `{state: "new_*"}` | Parameter names are case-sensitive; duplicate values of the same key do not match |
| `rule` | `` "ClientIP(`10.0.0.0/8`)" `` | An expression that may be combined with other fields |
| `"@name"` | `match: "@canary"` | References a named condition in `matchers`; see [named matchers](../cookbook/06-matchers.md) |

<!-- case: path-conditions -->
```yaml
site: example.com
/api:
  - match: {header: {X-Gray: canary}}
    proxy: localhost:8081
  - match: {method: [POST, PUT, DELETE]}
    proxy: localhost:8082
  - proxy: localhost:8080
```

```check
GET  http://example.com/api/x X-Gray: canary   => 8081 /api/x
POST http://example.com/api/x                  => 8082 /api/x
POST http://example.com/api/x X-Gray: canary   => 8081 /api/x
GET  http://example.com/api/x                  => 8080 /api/x
```

A POST request carrying `X-Gray: canary` satisfies both of the first two routes. The first one wins because of declaration order.

The path key already defines the path, so its `match` cannot also contain `path` or `prefix`, including fields imported through `"@name"`. Use a `routes` list when you need to define the path as part of the match:

<!-- expect-error: path-key routes cannot also specify path or prefix -->
```yaml
site: example.com
/api:
  match: {path: /api/v1}
  proxy: localhost:8080
```

Lowercase standard methods are rejected with guidance to use their uppercase form:

<!-- expect-error: must use uppercase -->
```yaml
site: example.com
/api:
  - match: {method: post}
    proxy: localhost:8081
  - proxy: localhost:8080
```

---

## 5. Condition Value Syntax

`match.header` and `match.query` use the same value syntax:

| Syntax | Meaning | Example |
|---|---|---|
| `abc` | Exact match | `state: abc` |
| `new_*` | `*` matches any character sequence, case-sensitively | `state: "new_*"` |
| `~new_*` | A leading `~` ignores case | `state: "~new_*"` |
| `literal:...` | Literal value: stars, leading tildes, and `regex:` lose their special meaning | `Accept: "literal:*/*"` |
| `regex:...` | Regular expression; invalid patterns fail during loading | `v: "regex:^[0-9]+$"` |
| `[a, b_*]` | Matches any listed alternative | `X-Gray-Tag: [staging, "test_*"]` |

<!-- case: value-syntax -->
```yaml
site: example.com
=/callback:
  - match: {query: {state: "new_*"}}
    proxy: localhost:8081
  - match: {query: {state: "~beta_*"}}
    proxy: localhost:8082
  - match: {header: {X-Token: "literal:*"}}
    proxy: localhost:8083
  - match: {query: {v: "regex:^[0-9]+$"}}
    proxy: localhost:8084
  - match: {header: {X-Gray-Tag: [staging, "test_*"]}}
    proxy: localhost:8085
  - proxy: localhost:8080
```

```check
GET http://example.com/callback?state=new_a              => 8081
GET http://example.com/callback?state=NEW_a              => 8080
GET http://example.com/callback?state=BETA_x             => 8082
GET http://example.com/callback X-Token: *               => 8083
GET http://example.com/callback X-Token: abc             => 8080
GET http://example.com/callback?v=42                     => 8084
GET http://example.com/callback?v=4a                     => 8080
GET http://example.com/callback X-Gray-Tag: test_1       => 8085
GET http://example.com/callback?state=new_a&state=new_b  => 8080
```

Keep in mind:

- **YAML quotes do not disable wildcards.** `"new_*"` and `new_*` have the same meaning. Use `literal:` to match a literal star.
- **Quote values containing stars.** A star has special meaning in YAML; an unquoted value starting with `*` may fail to parse.
- **Header conditions require the header to exist.** `X-Tenant: "*"` does not match a missing header. An explicitly present empty value may match `*`, an empty literal, or a regex accepting an empty string.
- **Duplicate query keys do not match.** With `?state=new_a&state=new_b`, the gateway cannot know which value the backend will use, so it does not select a value-based route from that parameter.
- Older versions treated stars and tildes as ordinary exact-match characters. Migrate configurations relying on those literal values to `literal:`.

Invalid regular expressions fail during loading instead of creating routes that never match:

<!-- expect-error: invalid regular expression -->
```yaml
site: example.com
/api:
  - match: {header: {X-A: "regex:("}}
    proxy: localhost:8081
  - proxy: localhost:8080
```

---

## 6. Matching Order

The gateway sorts a site's routes, checks them in order, and stops at the first match:

| Order | Route type | Example |
|---|---|---|
| 1 | Higher explicit `priority` | `priority: 100` |
| 2 | Exact paths, longest first | `=/login`, `~=/OrderPush` |
| 3 | Conditions without native path fields, including paths lowered to regex | `match: {path: "*.php"}`, `match: "@blocked"` |
| 4 | Prefixes, longest first | `/api/v2` before `/api` |
| 5 | Site fallback | Top-level `proxy`, `spa`, or the `/` path key |

**`/` routes and `priority`**: a `/` prefix is a fallback by default and comes after every other route. Only a `/` route that has **conditions** (header, method, rule, and so on) and a `priority` above 0 is sorted by `priority`, which suits site-wide canaries. An unconditional `/` remains the fallback whatever its `priority`, since it would otherwise hide the whole site. `/` routes generated from Kubernetes Ingress or Gateway resources are always fallbacks.

<!-- case: root-priority -->
```yaml
site: example.com
routes:
  - match: {prefix: /, header: {X-Gray: "1"}}
    priority: 100
    proxy: localhost:8081
/api:
  match: {method: GET}
  proxy: localhost:8080
proxy: localhost:8082
```

```check
GET  http://example.com/api/x X-Gray: 1   => 8081 /api/x
GET  http://example.com/api/x             => 8080 /api/x
POST http://example.com/api/x             => 8082 /api/x
GET  http://example.com/other             => 8082 /other
```

**HEAD requests**: the gateway first looks for a non-fallback route that accepts HEAD, then looks again as GET, and only then uses the site fallback. A `/api` route limited to `method: GET` therefore also handles `HEAD /api/x`; the upstream still receives HEAD.

**Within the same path group** (same path, case mode, priority, and source):

- Conditional routes **retain declaration order**.
- Unconditional routes move to the end as fallbacks.

The fallback may appear anywhere in the list, but you control the order of conditional routes. The gateway does not infer which set of conditions is more specific. When conditions overlap, place the preferred route first or assign it a higher `priority`.

<!-- case: written-order -->
```yaml
site: example.com
routes:
  - match: {prefix: /api, rule: "ClientIP(`10.0.0.0/8`)"}
    proxy: localhost:8081
  - match: {prefix: /api, header: {X-A: "1"}, query: {b: "1"}}
    proxy: localhost:8082
/api: localhost:8080
```

```check
GET http://example.com/api?b=1 from 10.1.2.3 X-A: 1   => 8081
GET http://example.com/api?b=1 X-A: 1                 => 8082
GET http://example.com/api from 10.1.2.3              => 8081
GET http://example.com/api                            => 8080
```

The first request satisfies both conditional routes. Although the second route has more conditions, the first one wins by declaration order.

When routes for the same service come from both a site file and service discovery (Consul, Docker tags, etc.), the site-file source takes precedence at otherwise equal priority and path specificity. This includes site-file fallbacks.

---

## 7. Static Rewrites

`rewrite: /new_path` replaces the entire request path with a fixed value and preserves the query string unchanged. It performs no regex matching or variable expansion.

A common use is to send some requests on a shared callback URL to a new service and its new callback path, selected by a query parameter:

<!-- case: static-rewrite -->
```yaml
site: example.com
=/callback:
  - match: {query: {state: "new_*"}}
    rewrite: /new_callback
    proxy: localhost:8081
  - proxy: localhost:8080
```

```check
GET http://example.com/callback?state=new_1&code=x   => 8081 /new_callback?state=new_1&code=x
GET http://example.com/callback?state=old&code=x     => 8080 /callback?state=old&code=x
```

`rewrite` changes the path sent upstream. It **does not** rerun route selection or switch backends. To change the backend, define separate routes as shown above.

Static targets have two restrictions:

- They cannot contain `$` or `{`. Use `rewrite.path` for captures or variables; see [Rewrite](rewrite.md).
- They cannot contain `%`. Write decoded paths, such as `/a b`, and the gateway applies the required encoding when forwarding.

<!-- expect-error: static rewrite cannot contain $ or { -->
```yaml
site: example.com
/old:
  rewrite: /new/$1
  proxy: localhost:8080
```

---

## 8. Case-Sensitivity Summary

| Item | Case-sensitive? | Alternative |
|---|---|---|
| Paths (`/path`, `=/path`) | Yes | Use `~/path` or `~=/path` |
| HTTP methods | Yes; standard methods must be uppercase | Cannot be disabled; incorrect case fails during loading |
| Header names | No | None |
| Header values and query parameter values | Yes | Prefix the value with `~` |
| Query parameter names | Yes | None |

---

## 9. Sharing Services Across Sites

Services in `sites/_shared.yaml` become defaults for every site and can be referenced directly by name:
```text
# sites/_shared.yaml
services:
  old_oauth: {to: 10.0.0.5:9091}
matchers:
  wechat: {header: {User-Agent: "~*MicroMessenger*"}}

# sites/oauth.yaml
site: oauth.example.com
=/oauth, =/OrderPush: old_oauth
```

- Site-local services take precedence over shared definitions with the same name.
- Shared services may reference site-local `transports`; those references are checked after merging into the site.
- `_shared.yaml` accepts only `services`, `matchers`, and `snippets`. It is not compiled as a site itself.

---

## 10. Common Errors

| Diagnostic fragment | Cause | Fix |
|---|---|---|
| `duplicate normalized match` | Routes have duplicate or case-conflicting match conditions | Merge them or add distinct `match` conditions |
| `unknown service` | A path-key value is neither a declared service nor an address | Check the service name; use explicit `proxy:` for a hostname |
| `for load balancing use proxy: [a, b]` | A path-key list contains only backend addresses | Move the list under `proxy:` |
| `path-key routes cannot also specify path or prefix` | A path-key route repeats path criteria inside `match` | Remove `match.path` or use `routes` |
| `each grouped path must start with` | A comma-separated member lacks a path marker | Give each member `/`, `~/`, `=/`, or `~=/` |
| `route list must not be empty` | A path key has an empty list | Define at least one route |
| `must use uppercase` | A standard HTTP method uses incorrect case | Replace `get` with `GET` |
| `match paths must use decoded paths` | A path key, path field, prefix, or path list contains `%` | Write decoded match paths |
| `static rewrite cannot contain $ or {` | A static target contains variables or captures | Use `rewrite.path` |
| `invalid regular expression` | A pattern after `regex:` is invalid | Correct the expression |
| `true requires a prefix match` | An exact-path route sets `strip_prefix: true` | Use a prefix path key or remove `strip_prefix` |

See [common errors and fixes](../cookbook/04-pitfalls.md) for more loading diagnostics.

---

## 11. Debugging Route Selection

- `litegate -t -config config.yaml`: validate all site files without restarting.
- `litegate test --config config.yaml cases.yaml`: check matched routes and candidate instances against written cases; see [routing tests](config-tests.md).
- The dashboard routing diagnostic API, `/api/routing/explain?host=example.com&method=GET&path=/callback`: trace which routes were checked and why they did not match.
- The MCP `lookup_route` tool: let an AI assistant inspect which route a request would select.

For the reasoning behind the ordering rules, see [routing priority](../02-concepts/routing-priority.md).
