# LiteGate and Caddy admin APIs

Reviewed on 2026-11-01. This compares the Dashboard HTTP management API registered in this repository with the [official Caddy admin API](https://caddyserver.com/docs/api), not proxy performance or all plugin capabilities. MCP and the self-service portal are separate interfaces and do not establish equivalent HTTP API coverage.

## 1. Existing capabilities and differences

| Capability | Caddy | LiteGate today |
|---|---|---|
| Submit complete configuration | `POST /load` accepts a complete config and compiled-in adapters | `/api/save` accepts a site/Stream artifact as `filename + content`; release control supports multi-file drafts and snapshots; no equivalent unified main-config `/load` |
| YAML/text transport | `/load` and `/adapt` select a compiled-in adapter through Content-Type; do not assume a YAML adapter is included by default | Raw YAML in JSON `content` is already supported; no transport redesign is needed |
| Read and mutate configuration | `GET /config/[path]` plus POST/PUT/PATCH/DELETE; `@id` provides stable addressing | `/api/config/files` lists artifacts and `/api/config/file` reads raw YAML with revisions and draft/stored views; no equivalent config-tree partial mutations or ID addressing; HTTP has no counterpart to MCP's global-config read/write tools |
| Optimistic concurrency | GET returns ETag; mutations can use If-Match and return 412 on conflict; documented as experimental | Preview returns `revision`; save accepts `expected_revision` and returns 409 on conflict; delete lacks equivalent conditions; concurrency control already exists |
| Application results | `/load` waits for completion/failure and restores the old config on failure | Ordinary save reports `applied/pending/failed/superseded`; failure may occur after storage changed. Release control adds validation, reload confirmation and rollback workflows; ordinary save is not an automatic undo contract |
| Multiple requests and version governance | Individual config requests are atomic; no transactions spanning requests | Built-in drafts, validation, diff, history, rollback and snapshots; the current draft is shared, so callers must avoid publishing unrelated unreviewed edits |
| Adaptation and validation | `/adapt` converts without loading; `/load` attempts to load | `/api/config/validate` validates; `/api/config/preview` reports differences; no direct normalized-config adaptation API. `/adapt` is not full runtime validation |
| Upstreams and diagnostics | `/reverse_proxy/upstreams` and config reads | `/api/upstreams`, routing explanations, pipelines, runtime data and logs already exist |
| Management access | Defaults to localhost:2019; configurable admin address; official guidance includes permissioned Unix sockets | X-API-Key or Cookie authentication; the management token grants admin access rather than per-customer resource scopes |

Caddy behavior, rollback on failed load, IDs, adapters and conditional requests are documented in its [official API reference](https://caddyserver.com/docs/api). LiteGate findings come from route registration in `internal/app/app.go`, save/delete/release handlers in `internal/status/status.go`, preview revisions in `internal/status/config_preview.go`, and separate MCP functionality in `internal/mcp/tools.go`.

## 2. Recommended additions

These are proposals, **not implemented endpoints**. Existing `filename + content` already supports site publication and does not require a new configuration format.

| Priority | Proposal | Reason |
|---|---|---|
| Basic support implemented | `/api/config/files` and `/api/config/file` return source and revision; single-file reads include raw content | Read/edit/conditional-save is available to admins; content is unredacted and secret references are not resolved. Tenant redaction and authorization can follow if needed |
| P1 | Conditional delete and draft ownership or publication tied to the reviewed revision | Save already has concurrency protection; delete and shared drafts still allow competing callers |
| P1 | A common activation contract; operation ID and target revision for asynchronous work | Distinguish storage, local application, cluster convergence and certificate readiness; recover the result after a timeout |
| P1 | Formal OpenAPI, stable error codes and request/response examples | Current documentation is mostly handwritten; `valid`, `success` and unwrapped preview responses differ, making SDK generation harder |
| P2 | Optional partial mutations of sites, routes and upstreams with stable IDs and revision checks | Avoid resubmitting a whole file for one upstream edit; not a prerequisite for basic publishing |
| P2 | An explicit HTTP main-config API for reloadable settings with restart-required fields | MCP offers global-config tools, while HTTP lacks a uniform equivalent; not every setting can reload live |
| Depends on access model | Customer-scoped tokens, domain/site authorization, caller audit, quotas and retry deduplication | Can follow later for a trusted internal platform; essential authorization work when unrelated customers call directly |

Scopes, OpenAPI, operation polling and idempotency are platform recommendations for LiteGate. This comparison does not imply that the official Caddy API already implements them.

## 3. Suggested order

Keep YAML `content` and the [publication workflow](api-publish-site.md). Artifact reads with revisions and conditional saves are now available; follow with conditional deletes and application-result queries before adding partial PATCH operations. Caddy offers finer config-tree mutations; LiteGate already offers built-in history, diff and rollback for another class of operational needs. Matching every URL is unnecessary.
