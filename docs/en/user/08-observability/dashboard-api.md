# Dashboard API Reference

The Dashboard pages and the management API share one port. This page lists every endpoint the current code registers, for scripts and automation.

## 1. Basics

```yaml
dashboard:
  enabled: true
  port: 9999                  # default 9999, listens on all interfaces
  username: admin
  password: REPLACE_WITH_STRONG_PASSWORD
  token: REPLACE_WITH_API_TOKEN   # for automation
  allowed_origins: []         # extra allowed Origins; empty means same-origin only
  require_secure_cookie: false    # enable when accessed over HTTPS
  theme: light                # default page theme: light | dark | auto (a viewer's own choice wins)
```

The Dashboard listens on all interfaces. In production restrict sources with a firewall or a fronting gateway; never expose it publicly.

### Authentication

Every endpoint except `/login`, `/api/login` and static assets requires authentication, checked in this order:

1. **API token**: header `X-API-Key: <dashboard.token>`. A correct value is accepted; a wrong value returns 401 immediately without falling back to the cookie.
2. **Login cookie**: `POST /api/login` sets a signed cookie valid for 24 hours. POST/PUT/DELETE requests authenticated by cookie must carry a same-origin `Origin` or `Referer`, or one matching `allowed_origins`; otherwise 403.

Without a configured `username`, cookie login is always refused. Unauthenticated page requests redirect to `/login`; JSON endpoints return 401.

`/api/scan-protection/toggle` and `/api/scan-protection/unblock` require a valid `Origin` or `Referer` regardless of the authentication method.

### Response envelope

Most management endpoints return:

```json
{"success": true, "message": "Saved successfully"}
{"success": true, "data": {}}
```

On failure `success` is `false`, `message` carries the reason, and the HTTP status reflects the error class.

### Example

```bash
curl -H "X-API-Key: $TOKEN" http://127.0.0.1:9999/status/json
```

## 2. Login

| Method | Path | Description |
|---|---|---|
| GET | `/login` | Login page |
| POST | `/api/login` | Body `{"username": "...", "password": "..."}`; sets the cookie on success |
| POST | `/api/logout` | Clears the cookie |

## 3. Status and runtime

| Method | Path | Description |
|---|---|---|
| GET | `/status` | Dashboard page |
| GET | `/status/json` | Gateway status JSON; `?service=<name>` narrows to one service |
| GET | `/overview/json` | Overview data |
| GET | `/api/runtime` | Runtime data (memory, goroutines, ...) |
| GET | `/api/upstreams` | Upstreams and health |
| GET | `/api/ddns` | DDNS and internal DNS sync status |
| GET | `/api/stream/traffic` | Live traffic (SSE) |
| GET | `/metrics` | Prometheus metrics; registered only when `metrics.enabled: true`, requires login |

## 4. Routing diagnostics

| Method | Path | Description |
|---|---|---|
| GET | `/status/routing` | Routing page |
| GET | `/api/routing` | Current routing table |
| GET | `/api/routing/explain` | Simulate matching for a request; parameters `host`, `method`, `path`, `entrypoint`, `client_ip` |
| GET | `/api/routing/pipeline` | Middleware pipeline of a route; parameters `site`, `route` |
| GET | `/status/tags` | Service tags page |
| GET | `/api/service-tags` | Parsed service tags |

## 5. Configuration

See [Publish a site through the API](../03-configuration/api-publish-site.md) for a complete walkthrough.

| Method | Path | Description |
|---|---|---|
| POST | `/api/config/validate` | Validate without saving. Body `{"kind": "site\|lite\|stream", "filename": "...", "content": "..."}`; `kind` is inferred from the filename when empty |
| GET | `/api/config/files` | List configuration artifacts. Optional `type=site\|stream` and `view=effective\|stored`; returns metadata and revisions, without content |
| GET | `/api/config/file` | Read raw YAML. Requires `filename`; `type` defaults to `site`; optional `view`; returns content and revision, or 404 when absent |
| POST | `/api/config/preview` | Preview differences and return the baseline `revision`. Body `{"kind": "site\|lite\|stream", "filename": "app.yaml", "content": "..."}`; does not write or reload |
| POST | `/api/save` | Save a file. Body `{"type": "site\|stream", "filename": "app.yaml", "content": "...", "expected_revision": "..."}`; revision is optional and conflicts return 409; `content` may be a YAML string or JSON object; `.yaml` / `.yml` filenames are supported |
| POST | `/api/delete` | Delete a file. Body `{"type": "site\|stream", "filename": "app.yaml"}` |

With `dashboard.release_control.enabled`, `/api/save` and `/api/delete` only change the draft and return it; publish it to take effect. Otherwise they write to the configuration store directly and trigger a reload.

Check `valid` even when `/api/config/validate` returns HTTP 200. For ordinary saves, inspect `data.activation` (`applied`, `pending`, `failed`, `superseded`); `success: true` confirms storage, not runtime application or certificate issuance. Preview returns an unwrapped object with top-level `revision`; pass it back as `expected_revision` when saving. Delete currently has no revision condition.

### Configuration reads and editing baselines

```bash
curl --fail-with-body -H "X-API-Key: $LITEGATE_API_TOKEN" \
  "$LITEGATE_API_URL/api/config/files?type=site"
curl --fail-with-body -H "X-API-Key: $LITEGATE_API_TOKEN" \
  "$LITEGATE_API_URL/api/config/file?type=site&filename=customer-app.yaml"
```

Lists return `{"success": true, "data": [...]}` with `type`, `filename`, `revision`, `backend`, `source` and `baseline`. Empty lists are `[]`; entries are sorted by type and filename. Single-file reads return the same object in `data`, plus `content` containing the original YAML string, including comments and newlines. Use the returned `revision` as `expected_revision` when saving. Reads neither parse YAML nor resolve secret references, so invalid configurations remain readable for repair.

`view` defaults to `effective`, meaning the **editing baseline, not runtime configuration**. With release control it reads the draft if present, otherwise the active configuration source; without release control it reads storage. `view=stored` always bypasses drafts. `baseline` is `release draft`, `active configuration (new draft)` or `stored artifact`; `backend` is `file`, `consul` or `litemesh`; `source` describes the target file or KV location. A file deleted in a draft returns 404 in the default view but may remain readable in the stored view.

Both endpoints require Dashboard admin authentication and return `Cache-Control: no-store`. Like admin snapshots, single-file reads return raw configuration, **which may contain plaintext credentials**. Content is not redacted, and references such as `env://` are not resolved. Do not distribute admin tokens to tenants. Global `config.yaml` and resolved runtime objects are outside these endpoints. Invalid types, views or filenames return 400; non-GET methods return 405; backend failures return 503 without partial list results.

## 6. Release control

Except where noted below, these endpoints require `dashboard.release_control.enabled` and return 400 otherwise. See [Configuration release control](../../release_control_guide.md) for the workflow.

| Method | Path | Description |
|---|---|---|
| GET | `/api/releases` | List all releases, drafts included |
| POST | `/api/releases` | Create a draft from an array of configuration artifacts; an empty array is refused while active configuration exists |
| GET | `/api/releases/{id}` | Release details |
| POST | `/api/releases/{id}/validate` | Dry run |
| POST | `/api/releases/{id}/impact` | Compare request behavior (X-Release-Revision) |
| POST | `/api/releases/{id}/publish` | Publish (X-Release-Revision) |
| GET | `/api/releases/{id}/diff` | Diff of this release against the active configuration |
| POST | `/api/releases/{id}/rollback` | Roll back to this release; use `previous` as `{id}` for the previously active release |
| GET | `/api/releases/history` | Change history. `active_release_id` identifies the current release. `enabled` indicates whether release control is available. When disabled, returns HTTP 200 with `enabled: false`; clients should use this field rather than the message text. |
| GET | `/api/snapshot/export` | Download snapshot `litegate-snapshot.json` |
| POST | `/api/snapshot/import` | Import a snapshot as a new draft |
| GET | `/api/snapshot/resolved-sites` | Download resolved sites `resolved-sites.json` (does not need release control) |

## 7. Certificates

| Method | Path | Description |
|---|---|---|
| GET | `/api/cert/download?file=<name>` | Download certificate and key as ZIP |
| POST | `/api/cert/dry-run` | Check whether a DNS provider can complete a challenge for a domain. Body `{"provider": "...", "domain": "..."}`; 503 when auto cert is not running |

## 8. Security and cache

| Method | Path | Description |
|---|---|---|
| POST | `/api/scan-protection/toggle?enabled=true\|false` | Toggle scan protection until restart |
| POST | `/api/scan-protection/unblock?ip=<ip>` | Unblock one IP |
| POST | `/api/proxy-cache/purge` | Purge the proxy cache. Body `{"scope": "all\|site\|route\|key", "site": "...", "route": "...", "base_key": "..."}` |

## 9. Logs and docs

| Method | Path | Description |
|---|---|---|
| GET | `/status/logs` | Logs page |
| GET | `/api/logs/tail` | Recent log lines; parameters `after` (cursor), `limit` |
| GET | `/status/docs` | Built-in configuration docs page |
| GET | `/api/docs` | Built-in docs index |
| GET | `/api/docs/content?slug=<slug>&lang=<zh\|en>` | Built-in doc body |

## 10. Self-service publishing

With `self_service` enabled, `/publish`, `/publish/` and `/api/publish/` are handled by the self-service portal, which has its own account and cookie and does not use the rules above.

## Related

- [Dashboard](dashboard.md)
- [Metrics](metrics.md)
- [Configuration release control](../../release_control_guide.md)

## Configuration preview and diagnosis fields

`POST /api/config/preview` is read-only and uses the same authentication as saving:

```json
{"kind":"site","filename":"app.yaml","content":"site: app.test\nrespond: hello\n"}
```

Kinds are `site`, `lite` and `stream`; `_shared.yaml` identifies shared definitions. Set `delete: true` to preview removal without content. The response compares the stored artifact with the candidate and returns changes (sites/streams, added/removed/modified routes and site settings) plus warnings. Configuration values are not included in diffs. It does not write, reload or execute application requests. It does not predict future discovery updates or probe certificates, DNS or backend connectivity. Shared definitions still require complete release validation. Dashboard save wizards show this preview before saving.

When the stored baseline is invalid, preview still succeeds with `baseline_unavailable: true` and `change: candidate_only`. It shows the candidate and warns that a complete diff is unavailable, rather than claiming candidate routes are additions. If preview fails to read storage, the service fails, or the response is not JSON, both save wizards and the Raw editor offer confirmation to continue saving. The save endpoint independently validates the candidate.

Docs includes a deletion-preview checkbox; it sends a read-only request and does not delete anything. For Lite previews, the page explicitly updates ordinary `.yaml` / `.yml` filenames to `.lite.yaml` / `.lite.yml`. Deletion preview keeps the exact target name. Explicit `kind: lite` also controls API parsing, with a warning when the storage filename has an incompatible suffix. Shared-definition warnings summarize the loaded-site count without listing unconfirmed consumers.

`GET /api/routing` adds site provenance: static/dynamic owners, conflicting middleware names and precedence rules. Configuration values are omitted.

`GET /api/routing/explain` adds winner source, the compiled pipeline when available, and cached proxy candidate counts. `unknown` means no usable snapshot; `empty` means a known snapshot contains no endpoints. Service graphs, request variables and dynamic tenant decisions remain unknown. Authentication, rate-limit admission, IDS and final load-balancer selection are not executed.

When a proxy upstream has a usable snapshot, the winner also contains the effective `selector`, `meta` and `route_tags`, and `instances`: whether each instance is a candidate, with `reason` and `detail` when it is not. `no_match` means instances exist but the conditions exclude all of them. The data comes only from caches and existing health state; no probe or discovery request is made. Reason codes are listed in [routing tests](../03-configuration/config-tests.md).

`GET /api/runtime` adds diagnoses for reported discovery-source failures, failed active backend probes, disconnected Connect sessions, ownership conflicts and missing/failed HTTP certificates, with suggested next checks. These are existing snapshots: no findings does not establish connectivity or imply that unreported built-in provider state is healthy.


## Remote certificate service management

These endpoints require a dashboard administrator session or `X-API-Key`, not a device Bearer token.
Browser writes use the dashboard's existing same-origin CSRF protection. Responses use no-store.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/certificate-service` | Node-local service state, authorized clients, redacted registration metadata and recent events; does not refresh device leases |
| POST | `/api/certificate-service/records/{id}/renew` | Queue renewal with current `If-Match`; retain CA limits, backoff and manual cooldown |
| DELETE | `/api/certificate-service/records/{id}` | Unregister with current `If-Match`, without revoking the issued certificate |
| GET | `/api/certificate-service/records/{id}/certificate` | Download the public PEM chain only |

Missing/stale versions return 428/412. Cooldown returns 429 with Retry-After. Inactive-device renewal
returns 409; operations on a non-running service return 503. The overview remains readable with
enabled=false or a non-running state. Each registration history retains up to 20 persisted transitions;
deletions are audited in server logs. A nonzero persistence_error_at indicates an unresolved state write failure.
