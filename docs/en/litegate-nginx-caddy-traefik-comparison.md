# LiteGate, Nginx, Caddy and Traefik: comparison record

The [full source-based comparison](../zh-cn/litegate-nginx-caddy-traefik-comparison.md) is currently maintained in Chinese. This English index points to that dated record rather than presenting its historical conclusions as a fresh evaluation of current upstream releases.

The record covers existing gateway capabilities, configuration and routing, proxy protocols, traffic governance, certificates, discovery, operational behavior and validation evidence. Consult its scope, baseline and qualification notes before using a comparison to make deployment decisions.

Four issues found during that review were fixed: unsafe gRPC retries, credentials in Redis quota logs, stale-cache revalidation semantics and case-sensitive authentication schemes. The [findings and fixes index](litegate-comparison-bug-review.md) links to their regression coverage.

For current LiteGate behavior, use these maintained references:

- [Proxy behavior](user/04-actions/proxy.md)
- [Traffic and upstream governance](user/05-middleware/traffic-and-upstream.md)
- [Proxy response cache](user/05-middleware/proxy-cache.md)
- [Automatic certificates](user/06-certificates/auto-cert.md)
- [Service discovery](user/07-discovery/overview.md)
- [Replica state and failure isolation](user/10-deployment/ha-state.md)
- [Dashboard operations](user/08-observability/dashboard.md)

This page does not claim complete feature equivalence or reproduce performance results outside the original report's test environment.
