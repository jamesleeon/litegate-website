# Named Matchers: Give Request Conditions a Name

Once route conditions grow, `match: {path: [...], method: [...], header: {...}}` crowds into one line and you have to parse it in your head to know what the route handles. Named matchers define the condition separately under a name, and routes write only `match: "@name"`:

```text
matchers:
  blocked: {path: [/xmlrpc.php, "*.sql"]}   # definition: what kind of request this is
routes:
  - match: "@blocked"                       # use: how to handle it
    respond: {status: 403}
```

Remember three things:

1. **It is only a name.** `match: "@blocked"` is exactly equivalent to writing the definition inline under `match:`. It is expanded at load time; there is no runtime difference.
2. **Order and position don't matter.** Priority is decided by the condition itself; see [section 3](#3-which-route-matches-first-priority-rules).
3. **`@name` must be quoted.** `@` is reserved in YAML; without quotes you get a parse error.

---

## 1. Block scanners, split writes from reads

The typical use: block common scanner paths, send `POST` to a separate write service, and send everything else to the default backend.

<!-- case: matchers-basic -->
```yaml
site: example.com
matchers:
  blocked: {path: [/xmlrpc.php, /.env, "*.sql"]}
  post: {method: POST}
routes:
  - match: "@blocked"
    respond: {status: 403, body: forbidden}
  - match: "@post"
    proxy: localhost:8081
proxy: localhost:8080
```

```check
GET  http://example.com/xmlrpc.php          => 403 "forbidden"
GET  http://example.com/.env                => 403 "forbidden"
# * matches any characters including /, so .sql files in subdirectories are blocked too
GET  http://example.com/backup/db.sql       => 403 "forbidden"
# The wildcard matches the whole path: db.sql.txt does not end in .sql
GET  http://example.com/db.sql.txt          => 8080 /db.sql.txt
POST http://example.com/orders              => 8081 /orders
GET  http://example.com/orders              => 8080 /orders
```

---

## 2. Writing conditions

A named matcher accepts the same fields as an inline `match`:

| Field | Meaning | Example |
|---|---|---|
| `path` | A string: exact match; a list: any entry matches, `*` wildcards allowed | `/login`, `[/a, "/b/*"]` |
| `prefix` | Prefix match by path segment | `/api` |
| `ext` | Final URL path extension, case-insensitive | `[js, css, .png]` |
| `client_ip` | Resolved client IP/CIDR under the trusted-proxy policy | `[10.0.0.0/8, 127.0.0.1]` |
| `remote_ip` | Connection peer IP or CIDR (including a PROXY-protocol address when configured) | `192.0.2.0/24` |
| `protocol` | Received scheme or HTTP transport | `[h2, h3]` |
| `method` | One or a list | `POST`, `[PUT, DELETE]` |
| `header` | Request header equals a value | `{X-Canary: "1"}` |
| `query` | Query parameter matches a value (`*` wildcards allowed; leading `~` for case-insensitive match) | `{debug: "1"}`, `{state: "~new_*"}` |
| `rule` | Rule expression for complex cases | `` PathRegexp(`(?i)^/admin`) `` |

**Different fields are combined with AND; entries in a `path` list with OR.** Below, `api-write` means "`POST`/`PUT`/`DELETE` requests under `/api`", and `canary` means "requests with header `X-Canary: 1`":

<!-- case: matchers-combine -->
```yaml
site: api.example.com
matchers:
  api-write: {prefix: /api, method: [POST, PUT, DELETE]}
  canary: {header: {X-Canary: "1"}}
routes:
  - match: "@canary"
    proxy: localhost:8082           # canary: every request with the header goes to the new version
  - match: "@api-write"
    proxy: localhost:8081           # writes go to the primary service
/api:
  proxy: localhost:8080             # other /api requests go to the read-only service
respond: {status: 404, body: not found}
```

```check
PUT  http://api.example.com/api/orders/7             => 8081 /api/orders/7
GET  http://api.example.com/api/orders/7             => 8080 /api/orders/7
GET  http://api.example.com/api/orders/7 X-Canary: 1 => 8082 /api/orders/7
# POST but not under /api: only one of api-write's two conditions holds
POST http://api.example.com/upload                   => 404 "not found"
```

`path` wildcard details:

- Only `*` is a wildcard, matching zero or more characters (including `/`); `?` and `[]` are ordinary characters.
- It matches the **whole path** (without the query), so `"*.sql"` means "ends in `.sql`" and `"/admin/*"` means "anything under `/admin/`".
- Strings starting with `*` must be quoted in YAML.
- **Case-sensitive**: `/xmlrpc.php` does not block `/XMLRPC.PHP`. For security blocking, prefer `rule` with `(?i)`:

<!-- case: matchers-ignore-case -->
```yaml
site: example.com
matchers:
  blocked:
    rule: "PathRegexp(`(?i)^/xmlrpc\\.php$`) || PathRegexp(`(?i)\\.sql$`)"
routes:
  - match: "@blocked"
    respond: {status: 403}
proxy: localhost:8080
```

```check
GET http://example.com/xmlrpc.php      => 403
GET http://example.com/XMLRPC.PHP      => 403
GET http://example.com/dump/DB.SQL     => 403
GET http://example.com/index.php       => 8080 /index.php
```

---

## 3. Which route matches first: priority rules

As in Caddy, **routes with conditions are more specific than routes that only look at a path prefix**. Within a site, routes are tried in this order and the first match wins:

| Order | Route kind | Example |
|---|---|---|
| 1 | Routes with a higher explicit `priority` | `priority: 100` |
| 2 | Exact paths (at the same path and priority, conditional routes precede unconditional fallbacks) | `=/login`, `path: /login`, `path: [/login]` |
| 3 | Condition routes without `path` / `prefix` | `@blocked` (wildcard path), `@post`, `@canary` |
| 4 | Prefix routes, longest first (at the same prefix and priority, conditional routes precede unconditional fallbacks) | `/api/v2` before `/api` |
| 5 | Site-level action (fallback) | top-level `proxy`, `spa` |

So a blocking rule is not taken over by a prefix route such as `/api`:

<!-- case: matchers-order -->
```yaml
site: example.com
matchers:
  blocked: {path: ["*.sql"]}
routes:
  - match: "@blocked"
    respond: {status: 403}
  - match: {path: /export/report.sql}   # exact paths come before condition routes
    proxy: localhost:8081
/api:
  proxy: localhost:8080
spa: ./dist
```

```check
# The /api prefix route ranks after @blocked
GET http://example.com/api/backup.sql        => 403
GET http://example.com/api/orders            => 8080 /api/orders
# The exact path ranks before @blocked
GET http://example.com/export/report.sql     => 8081 /export/report.sql
GET http://example.com/settings              => 200 "<h1>dist</h1>"
```

Two things to note:

- **A method-only condition such as `@post` takes every request with that method on the site**, including those under `/api`. To limit it to a path, put `prefix` in the condition (see `api-write` in section 2).
- To make a condition route beat an exact path, give it a higher `priority`.

---

## 4. Adding conditions to a named matcher

`match` can also be a list whose items must **all** hold: each item is `"@name"`, an inline condition, or a `/prefix` shorthand. One named matcher can then be reused by several routes, each adding its own condition:

<!-- case: matchers-compose -->
```yaml
site: api.example.com
matchers:
  api: {prefix: /api, header: {X-Tenant: acme}}
  api-write: ["@api", {method: [POST, PUT, DELETE]}]   # definitions can compose too
routes:
  - match: "@api-write"
    proxy: localhost:8081
  - match: ["@api", {query: {debug: "1"}}]
    proxy: localhost:8082
  - match: "@api"
    proxy: localhost:8080
respond: {status: 404, body: not found}
```

```check
PUT  http://api.example.com/api/orders/7 X-Tenant: acme          => 8081 /api/orders/7
GET  http://api.example.com/api/orders/7?debug=1 X-Tenant: acme  => 8082 /api/orders/7?debug=1
GET  http://api.example.com/api/orders/7 X-Tenant: acme          => 8080 /api/orders/7
# Missing X-Tenant: all three routes require @api, so none matches
PUT  http://api.example.com/api/orders/7                         => 404 "not found"
```

Merge rules:

- `rule` values are joined with AND; `header` and `query` are merged, but the same key cannot appear twice (`header` is case-insensitive).
- `prefix`, `path`, `method` and the other fields may come from only one item. The same value in two items is fine; different values are an error rather than silently picking one.
- Lists cannot be nested. For layering, define matchers under `matchers` and reference them by name. Matchers may reference each other; cycles are an error.

<!-- expect-error: composed matchers set conflicting prefix -->
```yaml
site: example.com
matchers:
  api: {prefix: /api}
routes:
  - match: ["@api", {prefix: /admin}]
    respond: ok
proxy: localhost:8080
```

---

## 5. When not to use named matchers

- **A single path prefix**: write the path key `/api:` directly; it is shorter than `matchers`.
- **Several routes sharing auth, rate limits and other policies**: that is governance; use [snippets](03-governance.md#5-share-one-policy-across-apis-snippets), not matchers.
- **Security policy that must run before every route**: `@blocked` is an ordinary rejecting route and only protects while it ranks first. If you use `priority` to rank other routes ahead of it, those routes are not protected. Blocking that must cover the whole site belongs in a `use` middleware.

---

## 6. Common errors

### Missing quotes

<!-- expect-error: found character that cannot start any token -->
```yaml
site: example.com
matchers:
  post: {method: POST}
routes:
  - match: @post
    proxy: localhost:8081
proxy: localhost:8080
```

`@` cannot start an unquoted YAML string; write `match: "@post"`.

### Reference to a name that doesn't exist

<!-- expect-error: undefined matcher reference -->
```yaml
site: example.com
matchers:
  post: {method: POST}
routes:
  - match: "@posts"
    proxy: localhost:8081
proxy: localhost:8080
```

Names are case-sensitive. References look in this site's `matchers` first, then in shared definitions in `sites/_shared.yaml`; definitions in other site files are not visible.

### Empty definition or misspelled field

<!-- expect-error: at least one match criterion is required -->
```yaml
site: example.com
matchers:
  empty: {}
proxy: localhost:8080
```

Definitions are validated even when no route references them; a misspelled field (such as `methods`) is also an error.

### Wildcard path not starting with `/` or `*`

<!-- expect-error: path must start with / -->
```yaml
site: example.com
matchers:
  blocked: {path: [xmlrpc.php]}
routes:
  - match: "@blocked"
    respond: {status: 403}
proxy: localhost:8080
```

### The same condition on two routes

<!-- expect-error: duplicate normalized match -->
```yaml
site: example.com
matchers:
  post: {method: POST}
routes:
  - match: "@post"
    proxy: localhost:8081
  - match: {method: POST}      # expands to the same method as @post
    proxy: localhost:8082
proxy: localhost:8080
```

When two routes have identical conditions, the second can never match, so it is an error. To reuse one named matcher, add a different condition per route with a list (see [section 4](#4-adding-conditions-to-a-named-matcher)).

For every field, see the [site configuration reference](../03-configuration/site-config.md#named-request-matchers).

## Matching file extensions

`match.ext` accepts one extension or a non-empty list, such as `js` or `[js, css, .png]`. Entries combine with OR and other conditions with AND. Named matchers and additional conditions on path-key routes are supported. It tests the final extension of the decoded URL path, ignoring case and an optional leading dot. Query parameters, filesystem contents and response types are not inspected. Directory paths such as `/app.js/` do not match. Use existing `path` wildcards or `rule` for compound suffixes such as `tar.gz`.

<!-- case: extension-cache -->
```yaml
site: static.example.com
routes:
  - match: {ext: [js, css, png]}
    response_headers: {Cache-Control: 'public, max-age=3600'}
    file_server: ./public
serve: ./public
```

Extensions cannot contain paths, wildcards or regular expressions. They are routing conditions; cache policies still depend on resource versioning and the actual action. Use `PathRegexp` for complex paths and `$1` in `rewrite.path.pattern/target` for rewrite captures. Route matcher captures are not automatically exported to actions.

## Client IP conditions

`match.client_ip` accepts an IPv4/IPv6 address, CIDR, or non-empty list. Entries use OR; other conditions use AND. Named matchers and additional conditions on path-key routes are supported. Invalid addresses and empty lists fail loading; ranges are canonicalized, sorted and deduplicated.

<!-- case: client-ip-office -->
```yaml
site: example.com
matchers:
  office: {client_ip: [10.0.0.0/8, '2001:db8::/32']}
routes:
  - match: ['@office', {prefix: /api}]
    proxy: localhost:8081
proxy: localhost:8080
```

The semantics match `ClientIP()`: use the client identity resolved at ingress under the trusted-proxy policy, or the immediate peer when ingress information is absent. Forwarding headers supplied by clients are not trusted directly. This is not an alias for a peer-only `remote_ip` condition. MCP `lookup_route` accepts `client_ip` when simulating requests.

An IP mismatch may fall through to another route. To restrict access, configure an explicit deny fallback or existing access controls.

## Connection matching

`remote_ip` and `protocol` each accept one value or a non-empty list. Values within a list use OR. Use `RemoteIP("192.0.2.0/24")` and `Protocol("h2", "h3")` in rule expressions.

`http` and `https` select cleartext and TLS respectively. `h1` selects HTTP/1.x on either transport. `h2` selects HTTP/2 over TLS, `h2c` selects cleartext HTTP/2, and `h3` selects HTTP/3. LiteGate evaluates the received connection, so after TLS termination at a load balancer a cleartext hop matches `http`. Use `client_ip` for the resolved client identity. Dashboard and MCP route simulation accept `remote_ip`, `client_ip` and `protocol` independently.

## Negation and native gRPC

Use `not: "@name"` or `not: {method: POST}` to negate one matcher group. Sibling conditions still use AND. For example, `match: {protocol: grpc, not: "@internal"}` matches native gRPC requests outside the `internal` matcher. An unknown GeoIP result remains unknown under negation.

`grpc` matches POST requests over HTTP/2 or later with `Content-Type: application/grpc` or a native subtype such as `application/grpc+proto`. gRPC-Web has its own media type. To preview native gRPC, select `grpc` and use method `POST`.
