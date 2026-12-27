# Serve: static websites and downloads

Use `serve` for website assets, indexes, SPA routes and file downloads. See [List](list.md) for directory pages and [WebDAV](webdav.md) for uploads.

## Copy and start

Prepare the directory using the [file services quick start](../cookbook/09-file-services.md) and its global [config.yaml](../cookbook/file-actions-config.yaml). Save this complete site as `sites/files.yaml` and create `www/index.html` first.

```yaml
site: "0.0.0.0"              # Any Host; config.yaml controls the listener.
entrypoints: [web]           # Matches entrypoints.web in the global config.
https: false                # Local HTTP: http://127.0.0.1:18080/.
compress: true              # Negotiate compression; fresh sidecars work too.
serve:
  root: ./www               # Relative to working directory, not sites/.
  index: index.html         # / serves ./www/index.html.
  cache_control: no-cache   # Browsers revalidate before reuse.
  browse: false             # Do not list directories without an index.
```

```sh
litegate -t -config ./config.yaml
litegate -config ./config.yaml
curl -i http://127.0.0.1:18080/
```

Use `./litegate` or `.\litegate.exe` if it is not on PATH. The complete examples below are alternatives: replace the site file or merge required routes into an existing site, rather than loading competing sites.

## Mount at /static

`/static/logo.svg` maps to `./www/logo.svg`, not `./www/static/logo.svg`.

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
/static:
  strip_prefix: true       # Remove the matched prefix for local lookup.
  compress: true
  serve:
    root: ./www
    index: index.html     # Open http://127.0.0.1:18080/static/.
    cache_control: no-cache
```

## SPA frontend

Put the frontend build output in `www`, including `index.html`. Missing paths such as `/users/42` return that entrypoint.

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
compress: true
serve:
  root: ./www
  index: index.html
  spa: true               # Missing physical paths return the index.
  cache_control: no-cache # Avoid immutable caching for changing HTML.
```

## Fields, caching and compression

| Field | Location | Meaning |
|---|---|---|
| `root` | Inside serve | Existing local directory; relative to working directory or absolute |
| `index` | Inside serve | Index filename contained within root |
| `cache_control` | Inside serve | Browser cache header, not an internal cache switch |
| `browse` | Inside serve | List directories without indexes; disabled by default |
| `spa` | Inside serve | Return the index for missing paths |
| `compress` | Alongside serve | Negotiate using Accept-Encoding |

Windows roots may use `D:/sites/www`. For content-hashed assets whose names change on updates, change `cache_control` in a complete example to `"public, max-age=31536000, immutable"`. Do not apply it indiscriminately to changing HTML. `no-cache` allows storage but requires revalidation; it differs from `no-store`.

With `compress: true`, clients negotiate Zstandard, Brotli or Gzip. Fresh `name.ext.zst`, `.br` or `.gz` sidecars take precedence; otherwise dynamic compression is used. Set `precompressed: [br, gzip]` to limit which sidecars are probed and their tie-break order (default zstd, br, gzip). `compress: false` disables sidecars. Range, HEAD and conditional requests need no extra switch. Dynamic compression selects the representation before evaluating its ETag. All `Accept-Encoding` field lines participate in quality negotiation. A response marked `Cache-Control: no-transform` is not dynamically compressed; existing precompressed files may still be served as separate representations. A request excluding every available representation receives 406.

<a id="5-try_files"></a>

## try_files

This uses the quick start's `www/index.html` without PHP or a backend. Missing `/missing` redirects internally to `/index.html`.

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
serve:
  root: ./www
  try_files:
    - "{path}"          # Try the regular physical file for the path.
    - /index.html       # Final fallback URI; this file must exist.
```

`{path}` / `{uri}` expand to the request path. Directories do not count as regular-file matches. A final URI starting with `/` re-runs routing; more than five internal redirects returns 508. A PHP fallback such as `/index.php` also needs a working PHP/FastCGI route; changing the filename alone does not execute PHP. Prefer `spa: true` for simple SPAs.

## Transform local images by URL

After enabling `serve.image_filter: true` on a route, you can request one image operation per URL. For setup and verification, see [Enable image thumbnails](image-filter.md).

### Image filter parameters

Each request accepts one `img` operation. Dimensions are in pixels.

| Example `img` value | Result |
|---|---|
| `crop:160x160` | Center crop to the given dimensions. Both must fit inside the source |
| `fit:320x200` | Shrink proportionally to fit the box. Smaller images keep their dimensions |
| `resize:320x200` | Scale to the exact width and height, including stretching or enlargement up to 4× per axis |
| `flip:horizontal` | Mirror horizontally. Use `flip:vertical` for a vertical mirror |
| `rotate:90` | Rotate clockwise by 90, 180 or 270 degrees |
| `sharpen` | Sharpen the RGB channels of interior pixels and preserve alpha |

Downscaling averages the covered source pixels, weighting colors by alpha. Enlargement uses nearest-neighbor sampling. The default output uses the source format, with JPEG quality 85. Use `format=webp` together with an `img` operation for lossless WebP output with alpha. A request with only `?format=webp` serves the original file. For large JPEGs, a full-resolution lossless WebP can be several times larger than the source. JPEG operations use the EXIF display orientation. When fit requires no change in dimensions, orientation or format, the response preserves the source bytes and metadata. Results support HEAD, ETag validation and byte ranges. Include all image parameters before signing a download URL.

### Product thumbnails from an OSS bucket

Add the storage configuration path to the main `config.yaml`.

```yaml
plugin_config:
  path: ./plugin-config.yaml
```

Save the following as `plugin-config.yaml`. This example uses Alibaba Cloud OSS in Hangzhou. Set the bucket name, endpoint and region to match your bucket, and supply credentials in LiteGate's environment. Publicly readable buckets can omit both credential fields. The name `minio` identifies the gateway's built-in S3-compatible storage plugin.

```yaml
plugins:
  minio:
    instances:
      products:
        endpoint: https://oss-cn-hangzhou.aliyuncs.com
        bucket: your-product-bucket
        region: cn-hangzhou
        addressing: virtual
        access_key: "${OSS_ACCESS_KEY_ID}"
        secret_key: "${OSS_ACCESS_KEY_SECRET}"
```

Replace the local example's `/images` route with the one below. `/images/printer.jpg` maps to the object key `catalog/printer.jpg`. [Alibaba Cloud S3 compatibility guide](https://www.alibabacloud.com/help/en/oss/developer-reference/use-aws-sdks-to-access-oss)

```yaml
/images:
  strip_prefix: true
  serve:
    storage: minio:products
    root: catalog
    image_filter: true
```

```html
<a href="/images/printer.jpg">
  <img src="/images/printer.jpg?img=fit:160x160&amp;format=webp"
       width="80" height="80" style="object-fit: contain" alt="Printer">
</a>
```

The list loads a WebP up to 160×160 pixels for an 80×80 high-density display box. Following the link opens the original. LiteGate checks the object version with HEAD. A thumbnail cache hit needs only that probe. On a miss, LiteGate reads the source object with GET and generates the thumbnail. Browsers can reuse an identical URL according to its cache headers.

**For WebP originals**, the gateway provides a WebP encoder and decodes JPEG and PNG. With a publicly readable Alibaba Cloud OSS bucket supporting image processing, a fixed-size proxy route can ask OSS to decode the original and return a WebP thumbnail. Replace the example hostname with your bucket hostname and request `/oss-thumb/catalog/printer.webp`. [Alibaba Cloud OSS image resizing](https://help.aliyun.com/en/oss/user-guide/resize-images-4)

```yaml
GET, HEAD /oss-thumb:
  strip_prefix: true
  proxy: https://YOUR-BUCKET.oss-cn-hangzhou.aliyuncs.com
  request_headers:
    Host: '{upstream.host}'
    '-Authorization': ''
    '-Cookie': ''
  rewrite:
    query:
      set:
        x-oss-process: image/resize,m_lfit,w_160,h_160/format,webp
```

### Gateway processing limits

The source file limit is 16 MiB. Images and requested dimensions are limited to 8192 pixels per side and 12,582,912 pixels total. An encoded result may contain up to 4,194,304 pixels. A byte-for-byte fit can retain the full input dimensions. Progressive JPEG coefficient buffers are limited to 96 MiB. Invalid parameters return 400, size or enlargement limits return 413, unsupported formats return 415 and damaged images return 422. Object downloads and image processing each have a separate per-process limit of two active jobs and 128 waiting jobs. At most two remote source snapshots can be downloading or waiting for an encoder. An S3 image body GET has a 30-second deadline. A full queue returns 503.

When re-encoding JPEG, PNG or WebP, the gateway omits grayscale, CMYK, unreadable and over-budget ICC profiles. The RGB profile budget is one quarter of the encoded image size, with a 4 KiB floor and a 64 KiB ceiling. A byte-for-byte fit preserves the original profile. A transform that would flatten APNG returns 415. A byte-for-byte fit preserves the animation.

The process keeps up to 128 thumbnails with an output buffer of at most 256 KiB each. Local keys include the file path, modification time, size and filter. Object storage keys include the storage instance and configuration version, object path, strong ETag and filter. HEAD-capable backends receive a metadata probe even on a cold request. Concurrent requests for the same cacheable version and filter share one body GET. For larger results the gateway keeps up to 512 entries containing validators, output type and encoded length. After the first successful render these can serve HEAD and matching conditional requests until eviction or a source change. The first HEAD on a cold version still needs to determine the encoded length. Signed URLs bypass both caches. Objects without a strong ETag and responses marked `no-store` bypass this cache.

An outer proxy cache or CDN must distinguish image parameters. LiteGate’s default proxy cache key includes the full request URI, so unrelated query fields can cause outer cache misses. A path-only key mixes image variants. Object-storage routes fetch with the configured storage credentials. Use LiteGate `signed_url` to authorize downloads at the gateway.

## Paths and deployment

Hidden paths such as `.git` and `.env`, traversal and escaping symlinks are blocked by default; Serve retains `.well-known` for ACME. `index` and `not_found_file` must be relative paths inside root. Without fallback, only GET, HEAD and OPTIONS are accepted; other methods return 405.

Symlink targets inside the root are also checked for hidden files and directories: public aliases to hidden targets return 404. Safe relative links to public files remain supported, as does the `.well-known` directory.

See [HTTPS setup](../06-certificates/auto-cert.md) for TLS deployment.

## Mixed static and backend routes

Prerequisite: run your own backend at 127.0.0.1:18081. This example does not start it.

`serve.fallback` references a named internal route in the same site, optionally prefixed with `@`. Declare the target with `internal: true` and a `proxy` or `service` action. Internal routes do not participate in external path matching and cannot have `match` conditions.

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
routes:
  - name: backend
    internal: true
    proxy: http://127.0.0.1:18081
  - match: /
    serve:
      root: ./www
      fallback: '@backend'
```

GET/HEAD serve local files or directory indexes first. Missing files and directories without an index dispatch to the backend. Other methods, including POST and OPTIONS, dispatch directly. Fallback forwards the request after the source route's rewrites; it does not restore the original path or query. Source `rewrite` changes to the path and query reach the backend: rewriting `/old/x` to `/new/x` makes the backend receive `/new/x`. The method and body are preserved; the source route's `strip_prefix` only affects local file mapping. The target may explicitly configure its own rewrites and runs its complete middleware pipeline, including authentication and access restrictions.

Backend responses use the target route's `error_pages` policy: omission uses the site mapping, an explicit list replaces it, and `[]` disables replacement. The source serve route's override does not carry over to the target.


Permission errors, hidden files and symlinks escaping the root do not trigger fallback. Directories with an index retain trailing-slash redirects. Missing favicons also dispatch to the backend. Fallback requires a local directory and cannot be combined with `spa`, `try_files`, `browse`, `file`, Markdown, KV, storage plugins or `not_found_file`. Use the existing `try_files` option for URI-based internal redirects.

## Additional Web Server options

See the [complete Web Server cookbook](../cookbook/10-web-server.md) and its copyable YAML for `indexes`, `mime_types`, `default_type`, `expires`, `max_ranges`, `list_format`, signed downloads and process-wide cache limits. `list` supports `list_format`, MIME, expiry, Range controls and signed downloads; ordered indexes apply to `serve`.

Signed URLs are verified against the escaped request path and query after rewrite middleware runs. Sign that rewritten path and query when using rewrites before `serve`.


Static 412 precondition failures and 406 negotiation failures do not carry the target file's ETag, Content-Encoding, or Last-Modified. Error bodies bypass outer compression middleware and retain no-transform. Negotiation follows static resource resolution, preserving missing-resource 404s, directory slash redirects, and try_files internal fallbacks.

Public symlink aliases to hidden targets are treated as unavailable by Serve, default List, and the directory adapter, and are omitted from listings. Unavailable index candidates are skipped; named fallback runs only when no usable index exists. MIME inference and overrides use the public filename of a safe alias rather than its physical target name.

## Hide local files and directories

```yaml
serve:
  root: ./public
  hide: ["*.bak", "private", "exports/*.csv"]
```

A basename pattern matches at any depth. Patterns containing a slash match paths relative to the serving root. Hidden directories hide their descendants, including through symbolic links. Go path globs match one path component at a time.
