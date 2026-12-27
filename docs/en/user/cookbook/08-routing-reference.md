# Routing syntax reference: executable examples and error boundaries

This page collects path syntax, routing, rewrites, and load errors. Every YAML block is an independent site. Check blocks send requests through the real router; expect-error blocks require loading to fail with the given diagnostic. Run `go test ./internal/router -run TestCookbookExamples` and `go run ./tools/doccheck` to verify successful and rejected examples.

Encoded-slash APIs, tag diagnostics, and MCP method inputs also require their own entry-point regression tests; site YAML recipes do not replace them.

## 1. The four path markers

Prefixes respect path boundaries; exact paths reject child paths. The tilde changes case handling, not regex syntax.

<!-- case: reference-four-path-markers -->
```yaml
site: routes.example.com
/api: {respond: prefix}
~/Admin: {respond: insensitive-prefix}
=/ping: {respond: exact}
~=/OrderPush: {respond: insensitive-exact}
respond: fallback
```

```check
GET http://routes.example.com/api/x       => 200 "prefix"
GET http://routes.example.com/apix        => 200 "fallback"
GET http://routes.example.com/API         => 200 "fallback"
GET http://routes.example.com/ADMIN/x     => 200 "insensitive-prefix"
GET http://routes.example.com/ping        => 200 "exact"
GET http://routes.example.com/Ping        => 200 "fallback"
GET http://routes.example.com/ORDERPUSH   => 200 "insensitive-exact"
GET http://routes.example.com/orderpush/x => 200 "fallback"
```

## 2. Grouped paths, services, and load balancing

Each grouped member has its own marker. Declared bare names reference services; addresses contain a colon, dot, or slash. Use explicit proxy syntax for single-label hosts. Path lists define routes; backend lists belong under proxy.

<!-- case: reference-groups-and-service-shorthand -->
```yaml
site: routes.example.com
services:
  backend: {to: localhost:8080}
=/a, =/b: backend
~/Router, ~/Push:
  service: backend
  strip_prefix: true
/lb:
  proxy: [localhost:8080, localhost:8081]
```

```check
GET http://routes.example.com/a        => 8080 /a
GET http://routes.example.com/b        => 8080 /b
GET http://routes.example.com/ROUTER/x => 8080 /x
GET http://routes.example.com/push/x   => 8080 /x
GET http://routes.example.com/lb       => 8080|8081 /lb
```

## 3. Conditional lists, fallbacks, and static rewrites

Conditions are ANDed with the path. Within a path, case mode, priority, and source, conditional routes retain declaration order and unconditional routes move last. Static rewrites replace the whole path, preserve the query, and expand neither captures nor variables.

<!-- case: reference-oauth-condition-and-static-rewrite -->
```yaml
site: routes.example.com
services:
  new_oauth: {to: localhost:8080}
  old_oauth: {to: localhost:8081}
=/oauthcallback:
  - match: {query: {state: "~new_*"}}
    rewrite: /new_oauthcallback
    service: new_oauth
  - old_oauth
=/new_oauthcallback, =/authorize: new_oauth
/oauth_portal/:
  service: new_oauth
  strip_prefix: true
```

```check
GET http://routes.example.com/oauthcallback?state=NEW_a&code=1 => 8080 /new_oauthcallback?state=NEW_a&code=1
GET http://routes.example.com/oauthcallback?state=old_a        => 8081 /oauthcallback?state=old_a
GET http://routes.example.com/oauthcallback                    => 8081 /oauthcallback
GET http://routes.example.com/oauthcallback?state=new_a&state=old_a => 8081 /oauthcallback?state=new_a&state=old_a
GET http://routes.example.com/authorize                        => 8080 /authorize
GET http://routes.example.com/oauth_portal/orders              => 8080 /orders
```

## 4. Condition counts do not determine priority

The first POST rule wins even when the later rule has an extra condition. Explicit priority overrides fallback placement. Path specificity and YAML precedence over Catalog remain in force.

<!-- case: reference-conditional-order-and-explicit-priority -->
```yaml
site: routes.example.com
=/ordered:
  - respond: fallback
  - match: {method: POST}
    respond: first
  - match: {method: POST, query: {state: "new_*"}}
    respond: second
=/priority:
  - priority: 10
    match: {method: POST}
    respond: conditional
  - priority: 20
    respond: explicit
```

```check
GET  http://routes.example.com/ordered             => 200 "fallback"
POST http://routes.example.com/ordered?state=new_a => 200 "first"
POST http://routes.example.com/priority            => 200 "explicit"
```

## 5. Header/query wildcards and literal values

A star matches a character sequence; a leading tilde ignores case; list values are ORed. The literal prefix disables these syntaxes, including a literal regex prefix. YAML quotes do not disable wildcards. Duplicate values of the same query key do not select a value-based route.

<!-- case: reference-wildcards-and-literal-values -->
```yaml
site: routes.example.com
=/choose:
  - match: {header: {User-Agent: "~*MicroMessenger*"}, query: {state: ["new_*", "~sub_*"]}}
    respond: gray
  - match: {header: {Accept: "literal:*/*"}}
    respond: literal
  - respond: normal
=/literal:
  - match: {query: {q: "literal:~new_*"}}
    respond: exact
  - respond: normal
```

```check
GET http://routes.example.com/choose?state=new_a User-Agent: MicroMessenger/1 => 200 "gray"
GET http://routes.example.com/choose?state=SUB_a User-Agent: MICROMESSENGER/1 => 200 "gray"
GET http://routes.example.com/choose?state=NEW_a User-Agent: MicroMessenger/1 => 200 "normal"
GET http://routes.example.com/choose Accept: */*       => 200 "literal"
GET http://routes.example.com/choose Accept: text/html => 200 "normal"
GET http://routes.example.com/literal?q=~new_*         => 200 "exact"
GET http://routes.example.com/literal?q=NEW_a          => 200 "normal"
```

## 6. Named matchers and case-insensitive path lists

The path_ignore_case flag requires path and supports exact paths, lists, and wildcards. Lists compile to regex and do not inherit native exact-path precedence; prefer grouped path keys when native paths suffice. Prefixes use path_prefix_ignore_case or the ~/ marker.

<!-- case: reference-named-path-lists-ignore-case -->
```yaml
site: routes.example.com
matchers:
  endpoints: {path: [/alpha, /beta], path_ignore_case: true}
routes:
  - match: ["@endpoints", {method: POST}]
    respond: selected
respond: {status: 404, body: miss}
```

```check
POST http://routes.example.com/ALPHA   => 200 "selected"
POST http://routes.example.com/Beta    => 200 "selected"
GET  http://routes.example.com/ALPHA   => 404 "miss"
POST http://routes.example.com/alpha/x => 404 "miss"
```

## 7. Reusable governance on grouped paths

Grouped paths expand into independent routes while retaining imported governance. Explicit names receive __path_N suffixes.

<!-- case: reference-grouped-snippet-policy -->
```yaml
site: routes.example.com
snippets:
  common:
    response_headers: {X-Policy: shared}
=/one, =/two:
  name: endpoint
  import: common
  proxy: localhost:8080
```

```check
GET http://routes.example.com/one => 8080 /one; X-Policy: shared
GET http://routes.example.com/two => 8080 /two; X-Policy: shared
```

## 8. Decoded paths and the encoded-slash limitation

Path keys, match.path, prefixes, path lists, and static rewrites reject percent signs; use decoded values. For matching, %2F decodes to /. Rewriting to / does not send %2F: both static and regex path rewrites clear RawPath and cannot express an upstream encoded-slash distinction. Avoid path rewriting for APIs that require that distinction.

<!-- case: reference-decoded-match-and-rewrite-paths -->
```yaml
site: routes.example.com
=/a b:
  rewrite: /new path
  proxy: localhost:8080
=/a/b:
  rewrite: /new/path
  proxy: localhost:8080
```

```check
GET http://routes.example.com/a%20b?x=1 => 8080 /new%20path?x=1
GET http://routes.example.com/a%2Fb     => 8080 /new/path
```

## 9. Site transport references

Shared services may reference site transports. Service settings are checked in the shared file; transport references are checked after site merge. Each inheriting site must supply the definition or override the service locally. This complete site demonstrates the same reference validation.

<!-- case: reference-site-transport-reference -->
```yaml
site: routes.example.com
transports:
  plain: {tls: {enabled: false}}
services:
  backend:
    to: localhost:8080
    lb: {servers_transport: plain}
=/transport: backend
```

```check
GET http://routes.example.com/transport => 8080 /transport
```

## 10. Configurations that must be rejected

Each example is an independent file. Expected errors use stable diagnostic fragments so accidental acceptance fails validation.

### Standard methods require uppercase

<!-- expect-error: uppercase -->
```yaml
site: routes.example.com
=/x: {match: {method: get}, respond: ok}
```

### Named methods are validated too

<!-- expect-error: uppercase -->
```yaml
site: routes.example.com
matchers: {bad: {method: post}}
=/x: {match: "@bad", respond: ok}
```

### Methods inside expressions

<!-- expect-error: uppercase -->
```yaml
site: routes.example.com
=/x: {match: {rule: 'Method("get")'}, respond: ok}
```

### Retry methods require uppercase

<!-- expect-error: uppercase -->
```yaml
site: routes.example.com
services:
  backend: {to: localhost:8080, retry: {attempts: 1, methods: [get]}}
=/x: backend
```

### Unknown service names are not implicit hostnames

<!-- expect-error: unknown service -->
```yaml
site: routes.example.com
services: {backend: {to: localhost:8080}}
=/x: backned
```

### Backend lists belong under proxy

<!-- expect-error: load balancing use proxy: [a, b] -->
```yaml
site: routes.example.com
/api: [localhost:8080, localhost:8081]
```

### Header regexes must compile

<!-- expect-error: invalid regular expression -->
```yaml
site: routes.example.com
=/x: {match: {header: {X-A: "regex:("}}, respond: ok}
```

### Query-list regexes are validated

<!-- expect-error: invalid regular expression -->
```yaml
site: routes.example.com
=/x: {match: {query: {state: [ok, "regex:("]}}, respond: ok}
```

### Static targets reject captures

<!-- expect-error: use rewrite.path -->
```yaml
site: routes.example.com
=/x: {rewrite: "/new/$1", respond: ok}
```

### Static targets reject variables

<!-- expect-error: use rewrite.path -->
```yaml
site: routes.example.com
=/x: {rewrite: "/new/{query.id}", respond: ok}
```

### An empty rewrite is not an operation

<!-- expect-error: at least one path or query operation -->
```yaml
site: routes.example.com
=/x: {rewrite: {}, respond: ok}
```

### Regex rewrite patterns must compile

<!-- expect-error: invalid rewrite pattern -->
```yaml
site: routes.example.com
=/x: {rewrite: {path: {pattern: "[", target: /new}}, respond: ok}
```

### Exact-path case conflicts

<!-- expect-error: duplicate normalized match -->
```yaml
site: routes.example.com
=/OrderPush: localhost:8080
~=/orderpush: localhost:8081
```

### Prefix case conflicts

<!-- expect-error: duplicate normalized match -->
```yaml
site: routes.example.com
/GoApi: localhost:8080
~/goapi: localhost:8081
```

### Exact-path case flags require a path

<!-- expect-error: path_ignore_case requires path -->
```yaml
site: routes.example.com
routes:
  - match: {prefix: /api, path_ignore_case: true}
    respond: ok
```

### Path keys cannot repeat path criteria

<!-- expect-error: cannot also specify path or prefix -->
```yaml
site: routes.example.com
=/x:
  match: {path: [/a, /b]}
  respond: ok
```

### Path keys reject percent encoding

<!-- expect-error: decoded paths -->
```yaml
site: routes.example.com
=/a%20b: localhost:8080
```

### Exact-path fields are checked too

<!-- expect-error: decoded paths -->
```yaml
site: routes.example.com
routes: [{match: {path: /a%20b}, respond: ok}]
```

### Prefix fields are checked too

<!-- expect-error: decoded paths -->
```yaml
site: routes.example.com
routes: [{match: {prefix: /a%20b}, respond: ok}]
```

### Path lists are checked before lowering

<!-- expect-error: decoded paths -->
```yaml
site: routes.example.com
routes: [{match: {path: [/a%20b, /c]}, respond: ok}]
```

### Static targets reject percent encoding

<!-- expect-error: decoded path -->
```yaml
site: routes.example.com
=/x: {rewrite: /a%20b, respond: ok}
```

### Static rewrites cannot express encoded slashes

<!-- expect-error: encoded slashes cannot be represented -->
```yaml
site: routes.example.com
=/x: {rewrite: /a%2Fb, respond: ok}
```

### Grouped paths cannot have empty members

<!-- expect-error: each grouped route key must start -->
```yaml
site: routes.example.com
=/a,: localhost:8080
```

### Groups reject duplicate paths

<!-- expect-error: duplicate normalized match -->
```yaml
site: routes.example.com
=/a, =/a: localhost:8080
```

### Route lists must not be empty

<!-- expect-error: route list must not be empty -->
```yaml
site: routes.example.com
=/x: []
```

### Referenced site transports must exist

<!-- expect-error: unknown servers transport -->
```yaml
site: routes.example.com
services:
  backend:
    to: localhost:8080
    lb: {servers_transport: missing}
=/x: backend
```

### Missing named matchers

<!-- expect-error: undefined matcher reference -->
```yaml
site: routes.example.com
=/x: {match: "@missing", respond: ok}
```

## 11. Compatibility and other inputs

- Condition counts do not reorder conditional routes. Use declaration order or explicit priority.
- With identical additional criteria, sensitive/insensitive path conflicts are rejected. Two sensitive case variants may coexist.
- Commas in path keys separate grouped paths. Put a literal comma in match.path under routes.
- Standard HTTP methods must be uppercase; custom methods retain their case. Tag match.methods, retry.methods, direct proxy retry_methods, diagnostics, and MCP lookup_route follow this rule.
- Both v2 and legacy YAML path fields reject percent signs. Validation does not automatically decode configuration values.
- The regex prefix retains its meaning. Use literal for stars, leading tildes, and literal regex prefixes. Wildcard and comma semantics are compatibility changes documented in the changelog.

See also [configuration concepts](../03-configuration/site-yaml-v2-concepts.md), [path recipes](02-paths.md), [named matchers](06-matchers.md), and [common errors](04-pitfalls.md).
