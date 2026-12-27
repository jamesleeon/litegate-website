# Comparison review: findings and fixes

This is the English index to the [detailed historical review](../zh-cn/litegate-comparison-bug-review.md). The original review used the October 25, 2026 workspace at `38e2ce5a8b7a536180489bd7d6880417238f4e31`, including pre-existing uncommitted changes. Its reproduction results must not be attributed to that commit or a released version alone.

All four findings below were subsequently fixed. The original review retains the pre-fix reproduction steps and output for traceability.

| Finding | Correction | Regression coverage |
|---|---|---|
| B01: gRPC status 14 could replay non-idempotent operations | Removed the assumption that UNAVAILABLE proves the operation was not executed; retries for requests known not to have been sent remain supported | [gRPC retry safety](../../internal/action/grpc_retry_safety_regression_test.go) |
| B02: Redis quota error logs exposed API keys | Removed credential prefixes, full Redis keys and potentially credential-bearing error bodies from logs; preserved the existing quota storage keys | [Authentication regression tests](../../internal/middleware/auth_security_regression_test.go) |
| B03: stale responses ignored revalidation requirements | Do not serve expired responses when cache directives require revalidation; retain fresh hits and permitted stale-while-revalidate | [Cache revalidation tests](../../internal/middleware/cache_revalidation_policy_test.go) |
| B04: Bearer scheme names were case-sensitive | Compare authentication scheme names without case sensitivity while preserving credential bytes and validating separators | [Authorization parser](../../internal/middleware/authorization.go) |

The original report documents the test commands and their historical results. Those are not a claim about tests executed by the reader or about the latest production deployment.

See also the [comparison overview](litegate-nginx-caddy-traefik-comparison.md).
