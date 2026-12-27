# List: directory pages, previews and downloads

`list` provides List / Grid layouts, search, sorting, image previews and downloads. It does not upload, rename or delete files; use [WebDAV](webdav.md) for those operations.

## Copy and start

Prepare the directory and global [config.yaml](../cookbook/file-actions-config.yaml) using the [file services quick start](../cookbook/09-file-services.md). Save this complete site as `sites/files.yaml` and put `hello.txt` in `shared`.

```yaml
site: "0.0.0.0"            # Any Host; global config selects the listener.
entrypoints: [web]         # Matches config.yaml's entrypoints.web.
https: false              # Local HTTP: http://127.0.0.1:18080/.
list:
  root: ./shared          # Relative to working directory, not sites/.
  title: File downloads   # Defaults to File List.
  show_hidden: false      # Hide dotfiles and reject direct downloads.
```

```sh
litegate -t -config ./config.yaml
litegate -config ./config.yaml
curl -i http://127.0.0.1:18080/hello.txt
```

Open `http://127.0.0.1:18080/`. List always lists a directory, even if `index.html` exists. Listing, original images and downloads use the same route. Use `./litegate` or `.\litegate.exe` if it is not on PATH.

## Mount at /files

This complete alternative maps `/files/hello.txt` to `./shared/hello.txt`.

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
/files:
  strip_prefix: true      # Otherwise lookup includes shared/files/hello.txt.
  list:
    root: ./shared        # Windows absolute example: D:/data/downloads.
    title: Public downloads
    show_hidden: false
```

Open `http://127.0.0.1:18080/files/`. Choose one complete example or merge its routes into an existing site; do not load competing examples for the same site.

## Require login for browsing and downloads

Run `litegate -secret` for a separate session key and `litegate -hash 'your-password'` for a bcrypt hash. Replace both `REPLACE_...` values before saving this complete alternative as `sites/files.yaml`.

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
# Root-level auth covers listing, images, downloads and login/logout.
auth:
  type: sso
  secret: 'REPLACE_WITH_RANDOM_SECRET_AT_LEAST_32_BYTES' # Paste -secret output.
  users:
    demo: 'REPLACE_WITH_BCRYPT_HASH' # Paste -hash output, not the password.
  session_ttl: 3600             # Session lifetime in seconds.
  cookie_same_site: lax
  cookie_secure: false          # Local HTTP only; true with HTTPS.
list:
  root: ./shared
  title: Private files
  show_hidden: false
```

Visit `http://127.0.0.1:18080/` and sign in as `demo` using the original password. Downloadable files are available in [List + SSO](../cookbook/07-file-browser.md). Subpath deployments must also cover login/logout with authentication; protecting the directory page alone is insufficient.

## Fields and UI

| Field | Type | Default | Meaning |
|---|---|---|---|
| `root` | string | Required | Existing directory readable by the process |
| `title` | string | `File List` | Page title |
| `show_hidden` | bool | `false` | Allow dotfiles/directories, including direct file access |
| `strip_prefix` | bool or string | No stripping | Alongside list; true uses the matched route prefix |

List / Grid buttons switch layouts. Grid previews PNG, JPEG, GIF, WebP, AVIF, BMP and SVG; other files use icons. Search and sorting apply to the current directory. The browser remembers the layout.

Click an image for the in-page viewer, with previous/next, arrow keys, mobile swipes and Esc. Its order follows filtering and sorting. Originals load lazily; no thumbnails are generated, so large originals still need transferring.

A page lists that directory's entries. No extra performance switch, server-side pagination parameter or cache toggle is required. Updated linear page construction is automatic; organize large collections into subdirectories. Traversal and escaping symlinks cannot access outside root.

## Additional Web Server options

See the [complete Web Server cookbook](../cookbook/10-web-server.md) and its copyable YAML for `indexes`, `mime_types`, `default_type`, `expires`, `max_ranges`, `list_format`, signed downloads and process-wide cache limits. `list` supports `list_format`, MIME, expiry, Range controls and signed downloads; ordered indexes apply to `serve`.
