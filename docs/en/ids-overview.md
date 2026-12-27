# What IDS Is and Why You Need It

> For real-request decisions and upstream attempts, see [IDS decision traces](ids-observability.md). This is the entry and positioning page for IDS. For contract details see [IDS Provider development and rollout](ids-provider-plugin-guide.md); for copyable scenarios see [IDS recipes](ids-recipes.md).

## In one sentence

**IDS is a business-identity and routing decision seam that LiteGate opens between "route matched" and "action not yet executed".** The core has no built-in `tenant_id`, `app_id`, JWT or login semantics; who the caller is, whether they may enter, and how the request continues are all decided by a plugin from the raw HTTP request and your business systems.

```text
Client → route match → IDS Provider.Evaluate ──┬─ Forward: inject trusted headers / rate limit, then run the Action (proxy can also pick instances)
                                               ├─ Respond: answer the client directly (401/403/...)
                                               └─ error: handled by fail_policy
        → dynamic rate limit → Action (proxy: service discovery with Selector/Meta filtering → downstream)
```

## Mental model

The core offers one typed contract and **enforces the semantics** of every part of the decision:

| Decision field | Meaning | How the core treats it |
|---|---|---|
| `Action: Forward/Respond` | Pass or respond directly | Respond short-circuits; downstream is not contacted |
| `Headers` | Trusted identity headers injected downstream | Reserved headers are restricted; sensitive names need explicit allow-listing; ordinary non-sensitive headers may be projected |
| `Discovery.Selector.Match` | Hard isolation boundary, e.g. `{cluster: a}` | Only cluster A may be used, **never degrading to B** |
| `Discovery.Selector.Meta` | Soft preference inside the boundary, e.g. `{version: v2}` | Uses v2 when present, otherwise falls back to the complete eligible pool in the same hard boundary, which may include other versions |
| `RateLimit{Key, RequestsPerSecond}` | Dynamic quota per business subject | Applied after Forward and before the Action; over the limit returns 429 |

Providers are **lazily created concurrent singletons by name**; each call receives a copy of the route's current `options`, so site configuration or service tag hot reloads **need no restart**.

## How IDS differs from middleware

The most common question. The standard answer:

> **Middleware is a processing pipeline** — a chain of generic, ordered, composable request transformers (auth, cors, ratelimit, headers, strip_prefix) answering "how should this request be processed".
> **IDS is a decision point** — a single business-identity verdict after route matching and before the Action, answering "who are you, may you enter, and how should this request continue"; a proxy Action can also choose backend instances from it.

Structural differences:

| Aspect | Middleware | IDS |
|---|---|---|
| Shape | Chained, many, ordered | Single point, exactly one per route |
| Position | In the generic request pipeline | At the boundary after matching and before the Action |
| Output | Opaque request/response rewrites | A typed decision the core understands and enforces |
| **Can it choose backends** | **No** | **Yes** (Selector hard boundary + Meta soft preference) |
| Trust model | Looser | Strips client-forged internal headers; projection enforces reserved-header and sensitive-name rules |
| Typical job | Cross-cutting processing | Identity verdict + multi-tenant routing + per-subject rate limiting |

**Within LiteGate, IDS output directly feeds service discovery through a typed contract.** Identity, instance constraints and per-subject rate limits happen in one business-neutral contract — that is why IDS exists and why an ordinary middleware cannot replace it.

## Why not make it a middleware

1. **Fixed placement**: it must run "after matching, before discovery" and produce a structured decision, not a generic `ServeHTTP` wrapper.
2. **The core can reason about the decision**: Forward/Respond + Selector/Meta/RateLimit/Headers are typed, so the core can project allow-listed headers, treat Selector as a hard isolation boundary and backstop sensitive headers. Middleware just rewrites requests opaquely; the core cannot tell what it did.
3. **Trust boundary**: IDS first strips internal identity headers sent by clients (`X-Lito-Verified`, `X-Request-Source`, ...) and enforces reserved-header restrictions and explicit authorization for sensitive names.
4. **Single verdict**: exactly one IDS per route, whereas middleware is a chain.

## Compared with other gateways

NGINX can combine auth_request_set with variables and upstream configuration. Caddy can combine Forward Auth, later routing and dynamic upstream modules. Traefik multi-layer routing can select services using authentication-enriched headers. Similar business outcomes are possible; do not describe other gateways as allow/deny-only.

LiteGate provides a typed contract for identity decisions, instance filtering, dynamic rate limits, header projection and optional response hooks, enforced by the host and visible in [real-request traces](ids-observability.md). It cannot replace the Router-selected Service. Within LiteGate's own extension model, IDS directly feeds discovery; general middleware does not expose that same contract.

## When to use IDS

Good fit:
- Multi-tenant SaaS: read identity → query tenant system/Redis → inject database context → route per tenant to a database or cluster.
- Open platforms: read App ID → fetch secret → verify signature → inject common headers.
- Canary / multi-version: pick v2 within a cluster by business rules, falling back safely when absent.
- Dynamic rate limits per tenant/app/device rather than static limits per route.

Not a fit (ordinary middleware will do):
- Generic processing unrelated to business identity: CORS, compression, static rate limits, header rewriting.
- Standard JWT/API-key authentication without routing — use the built-in authentication middleware.

## Provider implementation

- **JavaScript** (`provider: js`): copy a script into `plugins/ids`; changes take effect automatically. It cannot make network calls, read the request body or handle response hooks. Use it when the tenant is already in the token or in configuration.
- **Go Provider**: compiled into the gateway, can reach Redis, databases and HTTP, and supports response hooks. Use it to look tenants up at request time or to manage sessions.

## Next steps

- Decide whether it fits your SaaS, and learn the architecture, deployment models and failure behaviour → “IDS architecture and fit” on the website (source: `website/en/ids.html`)
- Run tenant-to-cluster routing in a few minutes → runnable example (`examples/ids-saas-routing/README.md`)
- Design login, refresh and logout → [SaaS login and cluster routing](ids-saas-session-guide.md)
- Understand the contract and security boundaries → [IDS Provider development and rollout](ids-provider-plugin-guide.md)
- Copy an end-to-end scenario → [IDS recipes](ids-recipes.md)
- Write a Go Provider → [IDS Provider plugin development and configuration](ids-provider-plugin-guide.md)
