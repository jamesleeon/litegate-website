# Publish a site through the API

An application or deployment platform can submit a complete YAML document in the JSON `content` field to create, update or delete a LiteGate site. LiteGate remains the gateway, proxies the upstream and manages HTTPS.

## 1. Prepare the gateway and site

Enable the Dashboard and set an automation token in server-side `config.yaml`, then start or restart LiteGate:

```yaml
dashboard:
  enabled: true
  port: 9999
  token: "REPLACE_WITH_API_TOKEN"

auto_cert:
  enabled: true
  email: "ops@your-domain.com"
```

Use a trusted network or an HTTPS management endpoint. `X-API-Key` uses `dashboard.token`, not the certificate webhook token. It grants administrative access and should not be distributed directly to unrelated customers.

Create a UTF-8 file named `customer-app.yaml` on the client:

```yaml
site: https://app.your-domain.com
/:
  proxy: http://10.0.0.20:8080
```

Replace the hostname with a real domain you control. Its A/AAAA records must point to the corresponding public addresses of LiteGate. HTTP-01 requires public port 80; HTTPS traffic requires port 443. The upstream must be reachable from the gateway's network.

## 2. Submit `filename` and `content`

```json
{
  "type": "site",
  "filename": "customer-app.yaml",
  "content": "site: https://app.your-domain.com\n/:\n  proxy: http://10.0.0.20:8080\n"
}
```

`filename` is the server-side artifact name, not a client path. Reusing the name updates the same artifact. `.yaml` and `.yml` are supported; directories, `..` and path separators are rejected. The configuration is saved to the file, Consul or LiteMesh backend actually used by the gateway.

`content` is the complete YAML string, not a URL or filename. JSON decoding restores newlines, indentation and quotes. Read the file and use a JSON library; do not construct JSON or escape newlines manually. The save endpoint also accepts a JSON object, but a YAML string is preferable for retaining comments and the original representation.

## 3. Validate, preview and save: complete Python example

For existing configurations, list files with `GET /api/config/files?type=site`, then read `data.content` and `data.revision` with `GET /api/config/file?type=site&filename=customer-app.yaml`. Edit the YAML and use the revision as `expected_revision` when saving. The workflow below obtains the revision through preview so the diff can also be inspected. See the [Dashboard API reference](../08-observability/dashboard-api.md) for views and response contracts.

This script uses only the Python standard library. Set `LITEGATE_API_URL` (for example `http://127.0.0.1:9999`) and `LITEGATE_API_TOKEN`, then run it beside the YAML file. It deliberately leaves a shared draft unpublished so unrelated, unreviewed edits are not published together.

```python
import json
import os
from pathlib import Path
from urllib.request import Request, urlopen

base = os.environ["LITEGATE_API_URL"].rstrip("/")
token = os.environ["LITEGATE_API_TOKEN"]
filename = "customer-app.yaml"
content = Path(filename).read_text(encoding="utf-8")

def post(path, payload=None):
    request = Request(
        base + path,
        data=json.dumps(payload or {}, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", "X-API-Key": token},
        method="POST",
    )
    with urlopen(request, timeout=60) as response:
        result = json.load(response)
    if result.get("success") is False:
        raise RuntimeError(result)
    return result

# Validation may return HTTP 200 with valid: false. Check the body.
candidate = {"kind": "site", "filename": filename, "content": content}
validation = post("/api/config/validate", candidate)
if not validation.get("valid"):
    raise RuntimeError(validation)

# Preview neither writes nor reloads; revision identifies the stored/draft baseline.
preview = post("/api/config/preview", candidate)
print("preview:", json.dumps(preview, ensure_ascii=False, indent=2))

# HTTP 409 means the baseline changed. Preview again before deciding to retry.
saved = post("/api/save", {
    "type": "site", "filename": filename, "content": content,
    "expected_revision": preview["revision"],
})
print("saved:", json.dumps(saved, ensure_ascii=False, indent=2))
data = saved.get("data", {})
if data.get("requires_publish"):
    print("Draft requires review and publication:", data["draft_id"])
elif data.get("activation") != "applied":
    raise RuntimeError("Saved but not confirmed applied; inspect activation and runtime")
```

Omitting `expected_revision` disables this overwrite protection. For a new file, preview returns `revision: "missing"`, allowing create-only-if-still-absent behavior. Keep the candidate unchanged between preview and save; validate and preview again after editing it.

## 4. Explicit publication

By default, `dashboard.release_control.enabled` is off and save attempts to apply the configuration. HTTP 200 or `success: true` alone does not confirm activation. Inspect `data.activation`:

| Value | Meaning and next step |
|---|---|
| `applied` | Reload completed on this instance; verify the application and certificate |
| `pending` | Stored, waiting for reload or a KV watcher; check runtime convergence |
| `failed` | Stored, but runtime application failed; inspect `data.message` and repair |
| `superseded` | Configuration changed again during reload; read or preview the current version |

With release control enabled, save returns `data.requires_publish: true` and `data.draft_id`. The current draft may contain edits from other callers. Review the entire draft and diff before publication. The following Bash commands require `curl`; obtain `DRAFT_ID` from the save response:

After reviewing the diff, paste the X-Release-Revision header from that same response at the read prompt. It covers the entire draft and live site and stream configuration. A missing header returns HTTP 428. A conflict returns HTTP 409. Review the new diff before retrying. For MCP, pass the Revision from get_release_diff as revision to publish_release.

```bash
curl --fail-with-body -H "X-API-Key: $LITEGATE_API_TOKEN" \
  "$LITEGATE_API_URL/api/releases/$DRAFT_ID"
curl --fail-with-body -X POST -H "X-API-Key: $LITEGATE_API_TOKEN" \
  "$LITEGATE_API_URL/api/releases/$DRAFT_ID/validate"
curl -i --fail-with-body -H "X-API-Key: $LITEGATE_API_TOKEN" \
  "$LITEGATE_API_URL/api/releases/$DRAFT_ID/diff"
# After reviewing the release, validation report and diff:
read -r REVISION
curl --fail-with-body -X POST -H "X-API-Key: $LITEGATE_API_TOKEN" \
  -H "X-Release-Revision: $REVISION" \
  "$LITEGATE_API_URL/api/releases/$DRAFT_ID/publish"
```

A successful validation request is not proof that its report passed. Publish validates again internally. See [release control](../../release_control_guide.md) for multi-file releases, history and rollback.

## 5. Verify, update and delete

Inspect current routes with `GET /api/routing`, then visit `https://app.your-domain.com/` to verify TLS and the upstream response. Certificate issuance is asynchronous: `applied` does not confirm issuance, DNS propagation or convergence across all cluster nodes. Check gateway logs and certificate webhooks for issuance results.

To update, edit the local YAML and repeat validation, preview and save using the same filename. To delete, POST the following body to `/api/delete`:

```json
{"type": "site", "filename": "customer-app.yaml"}
```

Release control still requires publishing the draft. Delete currently has no `expected_revision` guard; coordinate concurrent deletion and updates. Deleting a site does not remove customer DNS records.

See the [Dashboard API reference](../08-observability/dashboard-api.md) and the [Caddy admin API comparison](api-caddy-comparison.md).
