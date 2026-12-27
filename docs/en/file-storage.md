# File storage extensions (experimental)

`serve.storage` references a named read-only file storage instance registered by a plugin. Omitting it keeps the existing local filesystem behavior.

```yaml
site: example.com
compress: true
serve:
  storage: frontend
  root: /
  index: index.html
  spa: true
  storage_meta_ttl: 5s
```

`root` is a directory inside the storage, not a host path. Paths use `/`, reject `..`, and default to `.`; `/` also selects the storage root.

## Plugin integration

Implement `pkg/plugin.FileStorage` and register named instances with `RegisterFileStorage`. One implementation can register several instances. Plugins manage connection settings and credentials; this interface adds no global storage configuration, dynamic plugin loader, or S3 SDK.

```go
type FileStorage interface {
    Open(ctx context.Context, name string) (fs.File, error)
}
```

Names follow `fs.ValidPath`, with `.` representing the root. Backends must enforce storage boundaries, support concurrent access, respond to cancellation where possible, and return standard errors such as `fs.ErrNotExist` and `fs.ErrPermission`. An opened file's `Stat` must describe that content version. The caller closes each file.

Adapt an existing `fs.FS`, for example embedded website assets:

```go
//go:embed public
var assets embed.FS

func registerAssets() error {
    site, err := fs.Sub(assets, "public")
    if err != nil {
        return err
    }
    return plugin.RegisterFileStorage("frontend", plugin.FSStorage{FS: site})
}
```

`FSStorage` checks cancellation before opening only. Implement the interface directly to cancel remote I/O. Do not expose untrusted directories through an adapter without boundary protection; local `serve` retains `os.Root` protection.

Publish a `kind: file_storage` manifest through `RegisterManifest` to expose the instance's name, description, capabilities, and examples in the Dashboard's File Storage category. Plugins supporting shared configuration reloads can implement `FileStorageResolver.ResolveFileStorage(ConfigProvider)`. Resolve from the request's fixed configuration snapshot without network requests; caches are isolated by snapshot version.

## Capabilities and limits

- Supports GET, HEAD, OPTIONS, custom index pages, SPA fallback, cache headers, and optional directory browsing. Hidden and sensitive paths are rejected.
- Files implementing `io.ReadSeeker` use standard HTTP conditional requests and Range handling. Sequential streams support conditional requests, advertise `Accept-Ranges: none`, and are not buffered in full.
- Files or their FileInfo can implement `plugin.ObjectInfo` for a quoted HTTP ETag and Content-Type, and `plugin.ObjectHeaders` for Cache-Control and Content-Encoding. Explicit `serve.cache_control` wins. With SPA enabled and no explicit setting, the root index and SPA fallback use `no-cache`, overriding object policy; other sites retain object policy. Compression follows Accept-Encoding when enabled; otherwise object headers pass through. Encoded objects with unknown MIME use `application/octet-stream`.
- Directory browsing requires `fs.ReadDirFile`, reuses the opened directory, and lists at most 1000 raw entries with a truncation notice. Plugins must honor ReadDir(n) limits. Backends need not synthesize directories: missing paths ending in `/` or lacking an extension try an index and then SPA fallback. Missing ordinary static assets do not trigger index probes.
- File bodies are not cached. S3 retains backend ETags; ordinary fs.FS adapters can derive metadata validators from valid modification times and sizes. Short-lived metadata caching includes missing objects. Timeouts map to 504 and other backend errors to 502; client cancellation does not render an error page. Stream copy failures abort the connection or HTTP/2 stream through `http.ErrAbortHandler`; non-cancellation errors also produce a debug log.
- Supports `compress`; combining storage with `kv_mode`, `file`, Markdown, `try_files`, or `not_found_file` is rejected during validation.
- Unregistered instances return service unavailable without local fallback. `ReplaceFileStorage` atomically replaces registered instances while existing requests retain the old one. The gateway does not close shared storage clients; plugins must not close clients that requests may still reference.

This interface reads files; it does not replace KV, certificate storage, or WebDAV interfaces.

## Choosing between storage and HTTP proxying

For HTTP object sources, a proxy can preserve upstream Range, conditional requests, and streaming. FileStorage suits non-HTTP sources or shared index, hidden-file filtering, SPA, and directory-browsing behavior. The bundled MinIO/S3 plugin uses optional interfaces for native object Range and conditional requests without an additional SDK.

## Compression and publishing Vue/Vite sites

Enable `compress: true` at site or route level (beside `serve` in v2, inside action in legacy routes/action syntax). Resource URLs stay unchanged:

```yaml
site: frontend.example.com
compress: true
serve:
  storage: minio:website
  root: /
  spa: true
  storage_meta_ttl: 5s
  precompressed: [br, gzip] # Enable only when these variants exist in the bucket.
```

Upload original files and precompressed variants from the same build:

```text
index.html
index.html.br
index.html.gz
assets/app.<hash>.js
assets/app.<hash>.js.br
assets/app.<hash>.js.gz
assets/app.<hash>.css
assets/app.<hash>.css.br
assets/app.<hash>.css.gz
```

By default, `compress: true` performs dynamic edge compression without probing sidecar files. Explicit `serve.precompressed` also supports zstd. Accept-Encoding q values choose an encoding, with configuration order breaking ties. At most one variant is probed; missing, forbidden, or failed variants fall back to the original without probing other encodings. Missing and forbidden variants enter a separate negative cache; transient failures do not. A successful variant response or native 304 normally requires one object request.

Configure variants only when uploaded. Missing variants add a round trip; the default 5-second negative cache avoids repeat probes, while `storage_meta_ttl: 0s` probes every time. Responses use the original resource extension's MIME, the selected Content-Encoding, and `Vary: Accept-Encoding`. A variant may omit Content-Encoding; if present it must match. Give original JS, CSS, and HTML correct Content-Type values, rather than application/octet-stream.

Without a usable variant, text, JS/CSS, JSON, SVG, and WASM can be compressed as streams. Bodies are not buffered or cached. Already encoded objects, images/archives, SSE, and no-transform objects are not dynamically compressed. Content below 256 bytes is normally skipped unless identity is forbidden and compression is accepted. Return 406 when no available representation is acceptable. Production static assets should use precompression to reduce CPU use.

Each precompressed representation has a separate ETag namespace; dynamic representations use separate weak ETags. Dynamic conditional requests restore the selected encoding's tag to its backend tag while retaining client identity tags. Native backend 304 responses return the matching client tag without downloading bodies. Incompressible resources pass conditions through. HEAD has no body. Dynamic responses omit Content-Length and advertise `Accept-Ranges: none`; application/octet-stream is outside the dynamic allowlist.

For dynamic If-None-Match, restored backend tags omit `W/` for S3 compatibility while preserving weak comparison semantics. Dynamic weak tags cannot satisfy If-Match and return 412. Range requests always use original files and their ETags without precompression or dynamic compression. SPA index/fallback still uses no-cache; hashed assets can use `Cache-Control: public, max-age=31536000, immutable`.

Publish original assets and their variants first, then HTML and its variants. Variant Cache-Control and ETag come from the variant itself. Updating originals does not invalidate variants; publish all representations from the same build. The gateway does not fetch originals to compare variant freshness. Keep old hashed assets for cached pages. Set `storage_meta_ttl: 0s` when newly published files must be immediately visible.

## Optional RangeOpener

```go
type RangeOpener interface {
    OpenRange(context.Context, string, plugin.OpenOptions) (plugin.OpenResult, error)
}
```

`OpenOptions` carries GET/HEAD, a valid single Range (including suffix ranges), If-Match, If-None-Match, If-Modified-Since, If-Unmodified-Since, and If-Range. Evaluate conditions before Range. Superseded date conditions are omitted; invalid or multiple ranges request a complete response. The original range avoids an extra size lookup for suffix ranges.

`OpenResult` contains `File`, `StatusCode`, and `ContentRange`. Allowed statuses are 200, 206, 304, 412, and 416. Even bodyless responses return a closable File for metadata. `Stat.Size()` is response body length (range length for 206); Content-Range supplies total size and is mandatory for 206. Stat must use already obtained metadata without another remote request. Backends without this interface retain Seeker/sequential-stream handling.

## Metadata cache

`storage_meta_ttl` defaults to `5s`, accepts `0s` through `1h`, and is disabled by `0s`. A thread-safe 4096-entry LRU isolates entries by registration generation, instance name, optional configuration version, and full storage path. Only directory metadata and missing results are cached. Positive file metadata does not reduce S3 requests and is not cached. Handles, bodies, permission errors, timeouts, missing buckets, signature errors, and server errors are not cached. Direct HEAD responses with an unclassified 404 do not populate the negative cache.

Negative hits avoid backend requests; directory metadata skips repeated probes, though browsing still opens the directory. S3 has no directories, so its benefit is negative caching. Files still open on the backend for native conditions and Range. A repeated SPA route usually takes three object requests cold and one after two negative hits; new routes remain cold. Newly created objects can remain hidden until negative entries expire. Publish assets before index.html or disable caching for immediate visibility. Replacing/re-registering an instance isolates old entries immediately. MinIO rebuilds clients and cache versions only when that instance's settings change.

## Bundled MinIO/S3 plugin

Standard `go build ./cmd/litegate` includes MinIO storage, as it includes NATS. The Dashboard lists MinIO / S3 and configuration examples even when unconfigured; availability does not imply connection health. Exclude it with `-tags nominio`; custom builds can import `pkg/plugins/minio`.

Load shared plugin configuration in the main configuration:

```yaml
plugin_config:
  path: ./plugin-config.yaml
  watch: true
```

`plugin-config.yaml`:

```yaml
plugins:
  minio:
    instances:
      website:
        endpoint: http://127.0.0.1:9000
        bucket: website
        prefix: public
        region: us-east-1
        addressing: path
        http2: false
        access_key: "${MINIO_ACCESS_KEY}"
        secret_key: "${MINIO_SECRET_KEY}"
        request_timeout: 30s
      downloads:
        endpoint: https://s3.example.com/s3
        bucket: installers
        addressing: virtual
        access_key: "${DOWNLOAD_ACCESS_KEY}"
        secret_key: "${DOWNLOAD_SECRET_KEY}"
```

Site configuration:

```yaml
site: static.example.com
compress: true
serve:
  storage: minio:website
  root: /
  spa: true
  storage_meta_ttl: 5s
```

Each instance has its own bucket, prefix, endpoint, credentials, and pool, referenced as `minio:website` or `minio:downloads`. Names allow lowercase letters, digits, `_`, and `-`; invalid names for compiled plugins reject shared configuration updates. Legacy `plugins.minio.endpoint/bucket/...` with `storage: minio` remains supported.

Optional fields include prefix, region (default us-east-1), session_token, request_timeout, and addressing. Public buckets may omit both keys. The default 30-second request timeout limits response headers only, not body duration, which follows the request context. The dedicated Transport uses a 5-second dial timeout, 128 maximum idle connections per host, and a 90-second idle timeout. Configuration updates close only idle connections on old clients.

HTTP/1.1 pooling is the default; `http2: true` enables HTTPS HTTP/2 negotiation per instance. Compare throughput on the actual network before choosing. Public-package callers supplying a Client Transport retain it: ResponseHeaderTimeout and HTTP2 do not override caller settings.

Default path addressing produces endpoint/bucket/key. Virtual addressing produces bucket.endpoint-host/key and signs that Host; configure corresponding DNS/TLS. Endpoint path prefixes such as `/s3` are supported. Dotted bucket names under HTTPS virtual addressing usually do not match a single-level wildcard certificate. Use an undotted name, a matching full-host certificate, or supported path addressing; retain certificate verification.

Requests pin a shared configuration snapshot using atomic snapshots for stable resolution. Locally invalid reload settings retain the previous instance/cache version and log once per rejected setting group. Initial invalid settings return 503; explicit instance removal disables it. Resolution does not probe the network. Unreachable endpoints and remote authentication failures do not trigger fallback. Existing requests keep their instance and never fall back to local files.

## SDK-free implementation and external example

`pkg/plugin/s3storage` uses only the Go standard library; bundled registration lives in `internal/plugins/minio`. `examples/filestorage/minio` is a public reuse example. `examples/plugins/storage/minio` registers an independent `example_minio` instance from environment variables without internal host packages:

```powershell
$env:LITEGATE_MINIO_ENDPOINT = 'http://192.168.50.45:9000'
$env:LITEGATE_MINIO_BUCKET = 'files'
$env:LITEGATE_MINIO_PREFIX = 'litegate-storage-test/20261020-rangeopener'
# Set LITEGATE_MINIO_ACCESS_KEY and LITEGATE_MINIO_SECRET_KEY locally.
# Optional: LITEGATE_MINIO_REGION (us-east-1), LITEGATE_MINIO_SESSION_TOKEN.
cd examples/plugins
go run -mod=mod ./cmd/litegate
```

Use `storage: example_minio` and `root: /`. The example implements SigV4 and streaming GET without preliminary HEAD, plugin retries, redirects, or automatic decompression. httptrace counts actual request writes, including transparent transport retries. Implicit-directory redirects prefer HEAD index probes to avoid discarding GET bodies. Public buckets can omit credentials. Directory browsing is not implemented.

Private-bucket SPA fallback needs appropriate `s3:ListBucket` permission to distinguish 404 from 403. Treating every 403 as missing hides authentication errors. Read at most 8 KB of error bodies and inspect only Code: NoSuchKey means missing; NoSuchBucket, SignatureDoesNotMatch, RequestTimeTooSkewed, and InvalidAccessKeyId are not negative-cached. Warnings are limited to once per minute per instance and contain only allowlisted codes and HTTP status, excluding bodies, paths, keys, and messages. AccessDenied logs at debug level; HTTP behavior is unchanged. HEAD errors may omit XML, limiting diagnosis. S3 does not natively support If-Range; requests containing it safely ignore Range and return complete content.

Repeatable checks without credentials:

```powershell
$env:GOOS = 'windows'
go test ./pkg/plugin/s3storage ./internal/action -run 'Test(SigV4|ObjectPath|MinIOStorageRoundTrips)' -count=1 -v
```

For live read-only checks, set LITEGATE_MINIO_ENDPOINT, LITEGATE_MINIO_BUCKET, LITEGATE_MINIO_OBJECT (full object path), and credentials:

```powershell
go test ./internal/action -run '^TestMinIOStorageLive$' -count=1 -v
```

Explicit `LITEGATE_MINIO_CREATE_FIXTURE=1` permits PUT of an 84-byte HTML fixture only under `litegate-storage-test/`. By default tests do not write, list, or delete. They verify one request each for 200/206/304, three for cold SPA, and one for warm SPA. Counts exclude connection setup and fixture upload.

`TestMinIOStorageCompressionLive` uses a `.js` OBJECT under the test prefix. The first explicitly enabled fixture upload writes 4800-byte JS plus `.gz`, `.br`, and `.zst`; later runs can be read-only. It verifies decompression for all three encodings, single-request 200/304, and single-request original-file Range 206.
