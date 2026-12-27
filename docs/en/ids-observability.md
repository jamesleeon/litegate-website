# IDS decision traces: why a request passed and where it went

Open Dashboard → Logs, select **IDS only**, and search the retained requests by Trace ID, provider, route or upstream. Expand IDS to inspect the matched site/route, plugin verdict and duration, failure policy, selector merge policy, projected header names, dynamic rate limit, effective discovery constraints, pool counts, preference fallback, upstream selections/retries, response hook and final client status.

`forward` means the plugin allowed processing, not that proxying succeeded. `selected` means an instance was selected, not that it returned a response. Check each upstream status and the final client response separately. Requests handled by local/cache actions or rejected before proxying may have no upstream attempt.

`Match` is the hard instance boundary. An empty eligible set does not fall back outside that boundary. `Meta` is a preference: a miss uses the **complete eligible Match pool**, which may contain other versions, not only unversioned/default instances. Isolation requirements belong in Match. The trace reports effective merged constraints, not just plugin-proposed values.

Filtered-cache hits can lack original pool counts or preference evidence; these are shown as unknown. Custom discovery clients may not provide filtering diagnostics. Synthetic routing Explain does not run IDS or predict its verdict: inspect a real request instead.

## Plugin reason codes

Optionally return `IDSDecision.Reason`, for example `tenant_disabled`, `session_expired` or `tenant_active`. Use fixed codes of at most 64 bytes containing lowercase letters, digits, `_`, `-`, or `.`. Never include credentials, identities or raw errors. Invalid formats are omitted from diagnostics without changing enforcement. The host does not infer business reasons from response bodies.

## Evidence and limits

- Existing authenticated access-tail/recent-request responses include `trace_id` and an optional `ids` object. Default structured access logs include `ids`; custom access-log templates keep their existing behavior.
- `litegate_ids_decisions_total{provider,decision}` counts host-validated `forward`, `respond`, `error` and `fail_open` verdicts, not upstream successes. Existing evaluate-success counters still include ordinary business rejections returned without a Go error.
- Logs retain their existing bounded window and performance-mode/LiveStream policy. Long-lived requests normally appear after completion.
- No request body, token, options, private plugin state, header values or raw plugin error is copied. Selected deployment dimensions are readable; custom/identity values and limiter subjects are fingerprinted. Dimension names and reason codes must remain non-sensitive. Fingerprints are correlation aids, not strong anonymization.
- At most 16 discovery records and the first 16 selections are retained, with a truncation flag and a separate last selection/result. Up to 8 dimensions are displayed; diagnostic limits do not change enforcement.
- Details remain in protected management data, not public response headers.

The SaaS session example (`examples/ids-saas-session/README.md`) demonstrates login/API/refresh/logout and notification integration. Providers still own tenant directories, sessions and storage. IDS cannot replace the Router-selected Service or return an arbitrary URL. NGINX, Caddy and Traefik can compose identity-aware routing too; LiteGate's distinction is the shared typed decision/enforcement/diagnostic contract.
