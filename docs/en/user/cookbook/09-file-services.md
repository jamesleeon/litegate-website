# File services: copy the configuration and start

Run a static website, a directory download page, and read-only WebDAV on one HTTP port. No domain, certificate, or backend is required.

Download and save:

- [file-actions-config.yaml](file-actions-config.yaml) as `config.yaml` (listener and configuration directories).
- [file-actions-site.yaml](file-actions-site.yaml) as `sites/files.yaml` (the three file services).

## 1. Prepare the directory and files

Start LiteGate from a separate working directory. Relative paths resolve from this directory, **not from the YAML file's directory**.

```text
file-services/
├── config.yaml
├── sites/
│   └── files.yaml
├── streams/
├── www/
│   └── index.html
└── shared/
    └── hello.txt
```

Linux / macOS:

```sh
mkdir -p sites streams www shared
printf '<h1>LiteGate file services</h1>\n' > www/index.html
printf 'Hello from LiteGate\n' > shared/hello.txt
```

Windows PowerShell:

```powershell
New-Item -ItemType Directory -Force sites, streams, www, shared | Out-Null
Set-Content -Encoding utf8 www/index.html '<h1>LiteGate file services</h1>'
Set-Content -Encoding utf8 shared/hello.txt 'Hello from LiteGate'
```

These commands create directories and sample content; save the two YAML files separately as named above. Commands below assume `litegate` is on PATH; otherwise use `./litegate` or `.\litegate.exe`. Use `curl.exe` rather than the `curl` alias in Windows PowerShell.

## 2. Validate and start

```sh
litegate -t -config ./config.yaml
litegate -config ./config.yaml
```

| URL | Result |
|---|---|
| `http://127.0.0.1:18080/static/` | Serves `www/index.html` |
| `http://127.0.0.1:18080/files/` | List / Grid page for `shared` |
| `http://127.0.0.1:18080/files/hello.txt` | Downloads or displays the file |
| `http://127.0.0.1:18080/dav/` | Read-only browser UI; DAV clients use the same URL |

`site: "0.0.0.0"` matches any Host; it **does not select the listening interface**. For LAN access, change `entrypoints.web.address` in the global YAML to the server's actual LAN IP and port, then use that IP in the URLs. This example publicly reads the selected directories and does not allow anonymous writes.

## 3. Use your own directories

Edit `root` in `sites/files.yaml`. On Windows, prefer paths such as `D:/data/downloads`. Create the directories first. The process needs read permissions and, for writable accounts, filesystem write permissions as well.

| Goal | Setting |
|---|---|
| Change the website directory | `/static.serve.root`; put build output there |
| Change the download directory and title | `/files.list.root`, `title` |
| Change the DAV directory | `/dav.webdav.root` |
| Change URL prefixes | Rename route keys `/static`, `/files`, `/dav` |
| Keep only one service | Remove unwanted complete route blocks |
| Control uploads and downloads by account | Use the private DAV configuration below |

Dots describe YAML nesting, not literal field names. These examples explicitly set `strip_prefix: true`: List needs prefix stripping, while Serve already uses the matched prefix by default. WebDAV handles its prefix automatically; do not strip it again.

## 4. Account-based WebDAV access

Download [webdav-private-site.yaml](webdav-private-site.yaml). Generate account password hashes:

```sh
litegate -hash 'replace-with-your-admin-password'
litegate -hash 'replace-with-your-reader-password'
```

Paste the complete bcrypt hashes into `auth.users.admin` and `auth.users.reader`, then **replace** `sites/files.yaml` with this file. `admin: rw` may read and write; `reader: ro` may only read. Connect to `http://127.0.0.1:18080/dav/` using the account name and original password, not its hash.

This is a local HTTP demo. Configure a TLS listener using [HTTPS setup](../06-certificates/auto-cert.md) before exposing account authentication publicly. Do not load several complete examples with the same `site`; merge required routes into an existing site instead.

## 5. Choose the action

- [Serve](../04-actions/serve.md): website assets, indexes, SPA, browser caching and compression.
- [List](../04-actions/list.md): directory pages, search, sorting, image previews and downloads; no upload or delete.
- [WebDAV](../04-actions/webdav.md): DAV clients, file management UI, account permissions and file mutations.
- [List + SSO](07-file-browser.md): browser login before browsing or downloading.

List rendering, PUT buffer reuse, and request-scoped PROPFIND root reuse are automatic. **No extra performance or cache switches are required.** Browser cache headers control a different layer.
