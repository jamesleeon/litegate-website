# WebDAV: sharing, accounts and file management

WebDAV supports downloads, property queries and, with permission, uploads, directory creation, copy, move, locking and deletion. Files live in a local directory; `kv_mode` is not DAV file storage. Site configuration from KV uses the same YAML.

## Copy-ready read-only share

Prepare the directory and global [config.yaml](../cookbook/file-actions-config.yaml) using the [file services quick start](../cookbook/09-file-services.md). Save this complete site as `sites/files.yaml` and create `shared/hello.txt` first.

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false                 # Local HTTP: http://127.0.0.1:18080/dav/.
/dav:
  # Mount prefix is automatic; do not add strip_prefix or rewrite.
  webdav:
    root: ./shared           # Working directory relative; Windows: D:/data/shared.
    read_only: true          # No PUT, MKCOL, DELETE or other writes.
    web_ui: true             # Browser UI; false for protocol-only.
    browse: true             # Anonymous browsing allowed in this example.
    direct_download: true    # Anonymous downloads allowed in this example.
    show_hidden: false       # Do not publish hidden content.
```

```sh
litegate -t -config ./config.yaml
litegate -config ./config.yaml
curl -i http://127.0.0.1:18080/dav/hello.txt
curl -i -X PROPFIND -H 'Depth: 1' http://127.0.0.1:18080/dav/
```

Browsers show the read-only UI at `/dav/`; DAV clients use the same URL. PROPFIND succeeds with `207 Multi-Status`. Unauthenticated writes are refused with 401 or 403.

## Writable administrator and read-only reader

Download [webdav-private-site.yaml](../cookbook/webdav-private-site.yaml). Generate password hashes, then replace `sites/files.yaml` rather than loading it alongside the previous complete site.

```sh
litegate -hash 'your-admin-password'
litegate -hash 'your-reader-password'
```

Replace both `REPLACE_...` values with the complete bcrypt hashes. Clients use the original passwords.

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false                   # Local HTTP; configure HTTPS for public use.
/dav:
  webdav:
    root: ./shared
    web_ui: true
    show_hidden: false
    browse: false              # No anonymous browsing.
    direct_download: false     # No anonymous downloads.
    read_only: true            # Default read-only; explicit admin rw overrides.
  auth:                        # Alongside webdav, not inside it.
    type: basic
    realm: File Services
    allow_anonymous: false
    users:
      admin: 'REPLACE_WITH_ADMIN_BCRYPT_HASH'
      reader: 'REPLACE_WITH_READER_BCRYPT_HASH'
    permissions:
      admin: rw                # Read, upload, create, copy, move and delete.
      reader: ro               # Read only; writes return 403.
```

Browsers prompt for credentials; DAV clients select Basic Auth. Explicit `rw` overrides default `read_only: true`. Set every account to `ro` for an entirely read-only share. Permissions control read/write access, not a login allowlist; define only permitted accounts in `users`. The process also needs filesystem write permission.

Use the quick start's `shared/hello.txt` to upload, download and delete (use `curl.exe` in Windows PowerShell):

```sh
curl -i -u admin -T ./shared/hello.txt http://127.0.0.1:18080/dav/uploaded.txt
curl -i -u reader http://127.0.0.1:18080/dav/uploaded.txt
curl -i -u admin -X DELETE http://127.0.0.1:18080/dav/uploaded.txt
```

`-u admin` / `-u reader` prompts for the password. Uploads may return 201/204; deletion returns 204.

## Browser form login with local SSO

Use the whole site so the same configuration handles login/logout. Run `litegate -secret` and `litegate -hash 'your-password'`, replace the key/hash, and save this alternative as `sites/files.yaml`.

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
webdav:
  root: ./shared
  web_ui: true
  browse: false
  direct_download: false
  show_hidden: false
  read_only: true
# Browsers use a form session; DAV clients use the same account's Basic Auth.
auth:
  type: sso
  sso_enabled: true
  allow_anonymous: false
  secret: 'REPLACE_WITH_RANDOM_SECRET_AT_LEAST_32_BYTES'
  cookie_secure: false        # Local HTTP only; true with HTTPS.
  cookie_same_site: lax
  session_ttl: 3600
  users:
    admin: 'REPLACE_WITH_ADMIN_BCRYPT_HASH'
  permissions:
    admin: rw
```

Visit `http://127.0.0.1:18080/` to log in. No OIDC provider is needed. DAV clients normally cannot complete form login; use Basic Auth with `admin` and the original password. External providers such as Keycloak/Authentik use [OIDC](../05-middleware/oidc.md), with different identity/role configuration.

## Fields and troubleshooting

| Field | Meaning |
|---|---|
| `webdav.root` | Existing local share directory |
| `webdav.web_ui` | Browser file management UI |
| `webdav.browse` | Anonymous browsing, not account write permission |
| `webdav.direct_download` | Anonymous file downloads |
| `webdav.read_only` | Default policy; explicit authenticated rw may override |
| `auth.users` | Account names mapped to complete bcrypt hashes |
| `auth.permissions` | Account ro or rw; JWT matches the value of `subject_claim` (default `sub`) |

`auth: {type: jwt}` requires a valid token and takes the same fields as on other routes. Verified users are read-only by default. To allow writes, set `read_only: false` or grant the user `rw` in `permissions`. A token without a user identifier is always read-only. Reads without a token need an explicit `allow_anonymous: true` (with `browse` not disabled) or `direct_download: true`. An invalid token always returns 401.

Without auth or read_only, anonymous access is read-only. Anonymous writes need explicit `read_only: false`, which opens upload/delete access to the directory.

For 401, check credentials; for 403, check account/filesystem permissions; for 423, check locks and Lock-Token. Do not restrict DAV routes to GET/POST: they also need PROPFIND, PUT, MKCOL, COPY, MOVE, LOCK, UNLOCK and DELETE. Front proxies must preserve the prefix and allow methods/bodies. Upload limits also depend on the proxy and disk; there is no `http.write_timeout` field.

Hidden paths, traversal and escaping symlinks are blocked by default. Shared content uses `Content-Security-Policy: sandbox`; uploaded HTML/SVG must not execute as site script. With `render_markdown`, raw HTML in uploaded Markdown is text.

PUT buffer reuse and request-scoped PROPFIND root reuse are automatic, without extra YAML switches. Configure [HTTPS](../06-certificates/auto-cert.md) for public account access; HTTP and `cookie_secure: false` here are local demos.
