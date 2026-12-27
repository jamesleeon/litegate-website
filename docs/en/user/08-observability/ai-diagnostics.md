# Diagnose a running gateway with AI

When a website fails to load, a certificate looks wrong, or an upstream cannot be reached, an AI client can use MCP to inspect the gateway's runtime state. Give the client a **read-only diagnosis token** so it can inspect the gateway without changing configuration.

## 1. Configure a diagnosis token

```yaml
mcp:
  enabled: true
  port: 8080
  token: "replace-with-a-random-admin-secret"        # Full admin access; keep this private.
  diagnose_token: "replace-with-a-random-diag-secret" # Read-only diagnosis; share with AI.
```

- Use long, random, distinct values. Reloading configuration activates the new tokens and invalidates the old ones.
- Configure at least one token. Without any tokens, all MCP SSE connections are rejected.
- A diagnosis token can call only diagnosis tools: `diagnose_site`, `test_connection`, `get_gateway_status`, `get_recent_requests`, `get_recent_errors`, `list_certificates_status`, `list_active_tunnels`, and `get_connect_status`. It cannot read the full configuration, save, delete, publish, reload, or roll back configuration.
- For finer access control, use `access_tokens` with `permission` set to `diagnose`, `configure`, or `admin`. The `configure` permission allows reading configuration, validation, and change previews, but does not allow saving.

MCP is available only through the running gateway's SSE endpoint, and every client needs a token. Diagnostics belong to the connected gateway instance; use `test_connection` to confirm its identity and your permission.

## 2. Connection addresses

- Direct connection: `http://<gateway IP or hostname>:<mcp.port>/sse`. No `public_url` is required.
- Through the gateway: `http(s)://<gateway hostname>/mcp/sse`, using the same diagnosis token.
- Set `mcp.public_url` only when a reverse proxy changes the path, so the message address returned over SSE matches the address visible to the client.

The MCP listener uses plain HTTP and sends the token with each request. For public access, place it behind an HTTPS reverse proxy or restrict source IPs.

The Dashboard's **Connect AI Tools** button shows the current connection address, whether a diagnosis token is configured, and client configuration you can copy.

## 3. Configure an AI client

Most MCP clients that support SSE use a configuration similar to this:

```json
{
  "url": "http://203.0.113.10:8080/sse",
  "transport": "sse",
  "headers": {
    "Authorization": "Bearer <mcp.diagnose_token>"
  }
}
```

After connecting, ask the AI to call `test_connection` and compare the returned instance ID with **Gateway identity** in the Dashboard. Once you confirm they match, ask a question such as "Why can't I open example.com?" The AI can call:

```json
{"name":"diagnose_site","arguments":{"domain":"example.com","path":"/api","method":"GET"}}
```

## 4. Interpret the results

`diagnose_site` returns `instance`, `collected_at`, `configuration`, `scope`, `findings`, `evidence`, and `uncertainty`. Each finding includes a confidence level of `confirmed`, `suspected`, or `insufficient`, with references to its evidence.

- Request records cover only recent completed requests retained by this process, returning at most 20 records. No records does not mean there was no traffic.
- At most five errors are correlated by trace ID. Unrelated global errors are excluded.
- Route simulation uses only the supplied method and path, without request headers, query parameters, or the client IP. A real request may match another route.
- Upstream TCP probes target only configured upstream addresses, at most once per second, with a two-second timeout. TCP connectivity does not establish application health.
- `verify_http: true` sends an additional unauthenticated GET request, which may behave differently from the failed client request.
- Certificate checks use local certificate metadata. On-demand issuance or external TLS termination may not appear.
- Configuration may change during collection. The reported fingerprint comes from the current loader, rather than an independently verified published version.
