# Migrating from Traefik

Deployments that drive Traefik with Docker Compose or Swarm labels can switch to LiteGate in two ways. Both use the same translation rules:

| Approach | How | When |
| :--- | :--- | :--- |
| Read at runtime | Set `traefik_labels: true` on the Docker catalog; the gateway reads `traefik.*` labels directly | Replace the gateway first and keep the Compose files for now |
| Convert once | `litegate migrate traefik docker-compose.yml --output docker-compose.litegate.yml` | Maintain native `litegate.*` labels from now on |

## Reading labels at runtime

```yaml
service_discovery:
  catalogs:
    - name: local-docker
      enabled: true
      provider: docker
      traefik_labels: true
```

- Off by default. When LiteGate runs alongside Traefik, enable it only on the catalogs LiteGate should take over, so the two gateways do not claim the same routes.
- A workload that already declares `litegate.*` labels keeps them; its `traefik.*` labels are ignored with a warning.
- Translation results appear in the dashboard and MCP `preview_service_tags` diagnostics: `litegate.compat.source=traefik` marks translated labels, `litegate.compat.warn.*` is informational and `litegate.compat.error.*` rejects the whole workload.

## Converting a Compose file

```bash
litegate migrate traefik docker-compose.yml --output docker-compose.litegate.yml
```

- Converts `labels` and `deploy.labels`, keeping other content, comments and non-Traefik labels.
- A label block that cannot be translated exactly is left unchanged and reported, and the command exits non-zero. Fix it and run again.
- Label blocks that use YAML anchors or merge keys (`<<:`) must be expanded first.
- The result is checked again with LiteGate's tag parser and middleware validators; a block that would not load (for example a non-bcrypt basicAuth hash) is also left unchanged.
- `--config config.yaml` checks entrypoint names against the gateway's main configuration; without it, custom entrypoints only produce a warning.
- `--report-json` prints the findings as JSON for scripts.
- Flags may appear before or after the input filename. Use `--` before a filename beginning with `-`.
- Converted files retain `litegate.compat.source=traefik` so middleware order is checked again when the gateway loads them.

## Translation rules

Both approaches **fail closed**: behavior LiteGate cannot reproduce is never dropped silently; the whole workload is rejected instead. Diagnostics name the original label key and the reason, never the label value (values may hold password hashes or tokens).

### Routers

| Traefik | LiteGate |
| :--- | :--- |
| `rule` | `rule`. v3 rules are kept verbatim; v2 rules (``Host(`a`,`b`)``, `Headers`, `HostHeader`, ``Query(`k=v`)``) are rewritten to v3 matchers with a warning. v2 placeholders (``Path(`/u/{id}`)``, ``HostRegexp(`{sub:[a-z]+}.a.com`)``) are rejected. `ClientIP` produces a warning: LiteGate resolves the client IP through trusted proxies, while Traefik ignores X-Forwarded-For |
| `ruleSyntax=v2` | Forces the v2 rewrite |
| `entrypoints`, `priority`, `service`, `middlewares` | Same properties. For HTTP middleware, `name@docker` / `name@swarm` references a declaration in the same Docker/Swarm catalog; bare names not declared on the workload also fall back to the catalog (local declarations take precedence). `name@file` references an operator resource. |
| Omitted `priority` or `priority=0` | Explicit priority equal to the original rule's byte length, before any v2 rewrite |
| `tls`, `tls.certresolver`, `tls.domains` | `tls.enabled=true`, attached to `websecure` when no `entrypoints` are set. LiteGate's auto_cert or site certificate configuration issues the certificate; resolver and domains produce a warning |
| `tls.options=name@file` | `tls.options=name@file` |

### Services

| Traefik | LiteGate |
| :--- | :--- |
| `loadbalancer.server.port` / `scheme` | Same properties |
| `loadbalancer.healthcheck.*` | `healthcheck.*` with `healthcheck.enabled=true`; `hostname` becomes `healthcheck.headers.Host` |
| `loadbalancer.sticky.cookie.*` | `loadbalancer.sticky.cookie.*`; `maxAge` becomes `ttl` |
| `loadbalancer.strategy=wrr/p2c` | `weighted_round_robin` / `p2c` |
| `loadbalancer.serverstransport=name@file` | Same property |

### Middlewares

| Traefik | LiteGate |
| :--- | :--- |
| stripPrefix | `strip_prefix` with `match_mode=raw`, preserving raw-prefix matching and `X-Forwarded-Prefix` |
| addPrefix, replacePath, replacePathRegex | `replace_path_regex` |
| redirectScheme, redirectRegex | `redirect_scheme`, `redirect_regex` |
| headers | With both CORS and header rules, the original name refers to a chain containing both. `accessControlAllowOriginList` activates CORS. STS, frameDeny and other security options become response headers. |
| basicAuth | `basic_auth`. Only bcrypt hashes (`htpasswd -B`) are accepted; MD5/SHA1 hashes are rejected at load time |
| forwardAuth | `forward_auth` with `forward_response_body=true` so 401/403 and valid redirect bodies and Content-Type from the auth service are relayed. Traefik forwards every request header to the authorization service; LiteGate forwards Cookie, Authorization and Accept unless `authRequestHeaders` is set |
| rateLimit | `ratelimit`; `average/period` becomes qps, limited per client IP |
| inFlightReq | `limit_conn` |
| ipAllowList / ipWhiteList | `ip_restriction.allow_ips`. `ipStrategy` is rejected: LiteGate resolves the client IP through its trusted proxies |
| compress, chain, retry | `compress`, `chain`, `retry` |
| grpcWeb | Not needed; LiteGate translates gRPC-Web requests automatically |

Omitted CORS methods and headers remain ungranted; translation does not enable LiteGate's permissive defaults. `headers.customRequestHeaders.Host` changes the upstream request authority, and forwarding headers set or cleared via `headers.customRequestHeaders` (such as `X-Forwarded-Proto`, `X-Real-Ip`, `Forwarded`) are preserved over gateway defaults.

LiteGate executes middleware in fixed phases. After expanding chains and resolving `@file` references, the loader rejects any declaration order that would change during execution. For example, `strip,add` cannot be translated directly because native AddPrefix runs before StripPrefix. Migrate such a chain manually instead of reordering it without checking the resulting behavior. This check applies to both runtime labels and converted Compose files. Supply `--config` during migration to validate operator-owned definitions too.

### Sharing middleware across containers

With `traefik_labels: true`, a policy container can declare both middlewares once:

```yaml
labels:
  traefik.http.middlewares.authelia.forwardauth.address: http://authelia:9091/api/authz/forward-auth
  traefik.http.middlewares.secure-headers.headers.frameDeny: "true"
```

Each application's router can use `traefik.http.routers.app.middlewares=authelia@docker,secure-headers@docker` (or `@swarm` in Swarm deployments; bare names such as `authelia,secure-headers` also fall back to the Docker/Swarm catalog when not declared on the current workload). In this order the frame header applies to the application's response after authorization. Putting the headers first also applies them to authentication denials and login redirects.

A publisher only needs middleware labels. Discovery refreshes update every consumer. Missing or conflicting definitions reject dependent workloads until the definition is available again. Identical replicas can publish the same definition. Local declarations take precedence over bare names; bare chain members not declared on the publisher also fall back to the catalog, while explicit `@docker` / `@swarm` always resolves via the catalog. Compose migration validates publishers before consumers, keeps the references and checks `labels` separately from `deploy.labels`.

### TCP / UDP

| Traefik | LiteGate |
| :--- | :--- |
| ``HostSNI(`a`) \|\| HostSNI(`b`)`` with `tls.passthrough=true` | `match.sni` with TLS passthrough |
| ``HostSNI(`*`)`` | Raw TCP without SNI matching |
| UDP routers / services | Same properties |
| Router without `service` | Filled in when the workload declares exactly one service of that protocol; otherwise an error |

### Rejected labels

digestAuth, errors, buffering, circuitBreaker expressions, contentType, passTLSClientCert, stripPrefixRegex, Traefik plugins, TCP TLS termination and TCP middlewares, services declared on another container, `passHostHeader=false`, `server.url` and `healthcheck.port`. Migrate these manually with LiteGate site configuration, `error_pages`, Stream YAML or operator resources.

### Behavioral differences

- Traefik's `exposedByDefault=true` exposes every container; LiteGate only handles workloads with `traefik.*` or `litegate.*` labels.
- A container with only `traefik.enable=true` and no router relies on Traefik's generated default rule (defaultRule). That rule is not translated; a warning asks you to declare a router rule.
- A plain router without `entrypoints` attaches to `web` and `websecure`, matching Traefik's attach-to-every-entrypoint default; a TLS router attaches to `websecure` only.
- Entrypoint names referenced by labels (such as `websecure` or `postgres`) must exist in the LiteGate main configuration; TCP/UDP entrypoint ports must also be listed in `allowed_ports`.
