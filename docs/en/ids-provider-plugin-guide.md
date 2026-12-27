# IDS Provider development and deployment

Implement pkg/plugin.IDSProvider and register Factory, Description, Options metadata and Validate through RegisterIDSProvider. Separately register a same-name Kind: ids Manifest for CLI versions and examples. Manifest and IDS Options are distinct metadata; inspect does not automatically display the complete Options Schema.

Blank-import the package in a build entry or use litegate build --with, then bind ids.provider to its registered name. Route options contain non-secret policy/references read per request. plugin_config.path/watch supplies process-side dynamic configuration. Singletons own DB/Redis/HTTP clients; key rotation should invalidate old caches and clients.

Use Dependencies logging/configuration rather than Router access. pkg/plugin/idskit provides bounded caching, IdentityLoader and response helpers to reduce duplicate lookups and cache-key mistakes. Shared Redis is not intrinsic to every Provider. Return Forward/Respond; system errors default to deny. Restore input Body and allowlist projected headers.

Use plugins list/inspect/doctor to confirm registration, then Dashboard JSON, logs, metrics and real requests to confirm instantiation/binding. Registration alone is not invocation success. Circuits and route concurrency are isolated per Provider, site and route; different ports of one domain are different sites, and each tenant domain of a SaaS template is separate. A configuration reload keeps running-call counts and open circuits. `runtime.max_concurrency` is the total shared by all routes of a Provider; optional `runtime.max_route_concurrency` caps one route (default 0, no separate cap). `fail_policy: allow` covers ordinary Provider errors, script queue timeouts and circuits opened only by such failures. Timeouts, panics, resource aborts, circuits whose window contains any of them, concurrency limits and canceled requests always deny. Headers listed in `allowed_headers` belong to the Provider: it can read the client's value, but the host removes it unless the Provider projects its own. Monitor timeouts, panics, concurrency rejection, breakers and calls that have not actually exited. Lifecycle/notification methods must be concurrent-safe and honor cancellation. Never log keys, complete signatures or raw bodies.

## Simulation support

`IDSProviderDescription.SimulationSafe` defaults to `false`: [routing tests](user/03-configuration/config-tests.md) then do not call the Provider and report `UNKNOWN`. Set it to `true` only if `Evaluate` has no side effects and depends only on its input: it writes no state, consumes no quota, and calls neither Redis nor another service. The Factory and initialization also run during tests and must meet the same conditions.

## Related documentation and code

- [IDS SDK](../../pkg/plugin/ids.go)
- [Helper kit](../../pkg/plugin/idskit)
- [MD5 compatibility provider](openapi-md5-ids-plugin.md)
