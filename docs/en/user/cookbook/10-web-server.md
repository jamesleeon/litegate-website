# Static Web Server recipes

These examples cover local files, MIME mapping, ordered indexes, expiry, JSON directory lists and signed downloads. They do not perform image processing.

1. Save [web-server-config.yaml](web-server-config.yaml) as `config.yaml` and [web-server-site.yaml](web-server-site.yaml) as `sites/web-server.yaml`. Use a fresh directory so other catch-all sites do not conflict.
2. Create `www`, `shared`, `sites`, and `streams`; put `index.htm` in `www` and `hello.txt` in `shared`. Paths are relative to LiteGate's working directory.
3. Set `LITEGATE_DOWNLOAD_SECRET` **in the process environment before starting LiteGate**, then validate and start:

```powershell
$env:LITEGATE_DOWNLOAD_SECRET = python -c "import secrets; print(secrets.token_urlsafe(32))"
.\litegate.exe -t -config ./config.yaml
.\litegate.exe -config ./config.yaml
```

```sh
export LITEGATE_DOWNLOAD_SECRET="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
./litegate -t -config ./config.yaml
./litegate -config ./config.yaml
```

Keep the generated secret in your service environment. The signer and LiteGate must use the same value; generate a separate secret for each site. The server rejects missing/short secrets with 503, rather than allowing unsigned requests.

Open `http://127.0.0.1:18080/static/` to read `www/index.htm`, or `/api/files/` to read the JSON listing. Download [sign-static-url.py](sign-static-url.py) and generate a URL in a terminal with the same environment variable:

```sh
python sign-static-url.py http://127.0.0.1:18080/download/hello.txt --ttl 600
```

Use the printed URL with a browser or `curl`. Unsigned or modified URLs return 403; correctly signed expired URLs return 410. GET and HEAD share a signature; Range/conditional headers are allowed. Signed responses use `Cache-Control: private, no-store`. Sign the final public URL including its prefix and all query parameters; do not add query parameters, rewrite its path/query, or change the escaped path after signing. Redirect destinations require their own signatures, so use this route for direct file downloads. Hosts are not part of the signature: use a separate key per site/root and do not reuse a key for unrelated mounts.

`indexes` replaces `index`; configuring both is rejected. Directory indexes are tried in order; SPA fallback uses the first existing regular candidate in the root. Custom MIME entries are scoped to the route, use lowercase extensions including the dot, and apply to the original file type even when compressed. `default_type` applies only when the extension has no registered MIME type. Neither changes file contents or performs charset transcoding.

`expires: 24h` uses response time; `expires: modified 24h` uses Last-Modified where available. Negative durations expire immediately. Expires is generated for 200/206/304; an explicit `cache_control` overrides the generated Cache-Control. Use separate routes for HTML and immutable assets with different policies. Dates and durations use Go syntax (`168h`, not `7d`).

`list_format: json` works with `list`, and with `serve` when `browse: true` and no index exists. It returns the current directory as an array, directories first, then natural filename order, with `name`, `size` (bytes), `mod_time` (RFC3339), and `is_dir`. Hidden entries and escaping symlinks remain filtered. Local lists have no pagination; storage-plugin lists retain the existing 1000-entry limit and set `X-Listing-Truncated: true` when truncated. JSON listing links do not automatically issue signed download URLs.

`max_ranges` omitted preserves existing behavior; `0` disables Range and advertises `Accept-Ranges: none`. Requests exceeding the configured count get a complete 200 response, subject to normal conditional requests. `download_after` counts response body bytes per request, exempts only that scope's `download` limit, and never bypasses `total_download` or another scope's quotas.

`http.static_cache` is process-wide, applies to local files, and preserves existing defaults when omitted. Reloading changes limits and invalidates existing cached metadata. Byte limits are 0..1 GiB; TTLs 0s..1h. Zero byte limits disable the content cache; zero idle-FD limits disable retaining idle descriptors. Active transfers remain valid. The byte budget does not include compression caches, metadata, or active request buffers. Storage plugins continue using `storage_meta_ttl`, independently of these local caches.

The default policy retains the existing 256 KiB Range/sidecar memory fast path. Changing `small_file_size` also caps that path.
