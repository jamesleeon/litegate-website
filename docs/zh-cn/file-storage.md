# 文件存储扩展（实验性）

`serve.storage` 可以引用插件注册的只读文件存储实例。不指定时继续使用本地文件系统，现有配置不变。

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

`root` 是存储内部的子目录，不是宿主机路径。路径使用 `/` 分隔，不允许 `..`。默认存储根目录为 `.`，也可以写 `/`。

## 插件接入

插件实现 `pkg/plugin.FileStorage`，并调用 `RegisterFileStorage` 注册具名实例。同一种实现可注册多个实例；连接配置和凭据由插件管理。本版没有新增全局存储配置、动态插件加载器或 S3 SDK。

```go
type FileStorage interface {
    Open(ctx context.Context, name string) (fs.File, error)
}
```

`name` 遵循 `fs.ValidPath`，根目录为 `.`。后端必须保证访问不超出其存储边界，支持并发访问，尽可能响应上下文取消，并使用标准 `fs.ErrNotExist`、`fs.ErrPermission` 表示错误。已打开文件的 `Stat` 应描述其实际内容版本。每个文件由调用方关闭。

现有 `fs.FS` 可直接适配，例如插件中嵌入站点：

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

`FSStorage` 只在打开前检查取消；需要中断远程 I/O 的后端应直接实现接口。不要用不受边界保护的本地文件适配器暴露不可信目录；默认本地 `serve` 保留 `os.Root` 保护。

注册实例后，可通过 `RegisterManifest` 发布 `kind: file_storage` 的名称、描述、能力和配置示例；Dashboard 会自动将它列入 File Storage 分类。需要共享配置热更新的插件可额外实现 `FileStorageResolver.ResolveFileStorage(ConfigProvider)`，在请求开始时从固定配置快照解析具体实例；解析不应发起网络请求，网关会按该快照版本隔离缓存。

## 第一版能力与限制

- 支持 GET、HEAD、OPTIONS、自定义首页、SPA 回退、缓存响应头和可选目录浏览，拒绝隐藏及敏感路径。
- 文件实现 `io.ReadSeeker` 时，使用标准 HTTP 条件请求和 Range 处理；普通顺序流支持条件请求，声明 `Accept-Ranges: none`，不缓冲整个文件。
- 文件或其 FileInfo 可实现 `plugin.ObjectInfo` 提供带引号的 HTTP ETag 和 Content-Type，实现 `plugin.ObjectHeaders` 提供 Cache-Control、Content-Encoding。显式 `serve.cache_control` 优先；开启 SPA 且未显式配置时，SPA 回退和根首页强制使用 `no-cache`，覆盖对象缓存策略；非 SPA 站点保留对象缓存策略。开启 compress 时按 Accept-Encoding 协商；不开启时保持原有对象头透传。带 Content-Encoding 且无法确定 MIME 时使用 `application/octet-stream`。
- 目录浏览依赖 `fs.ReadDirFile`，复用已打开的目录，最多列出 1000 条原始目录项，超出时提示列表已截断。插件须遵守 ReadDir(n) 的条数限制。后端无需合成目录：路径不存在且以 `/` 结尾或没有扩展名时，尝试其下的首页，再进行 SPA 回退；缺失的普通静态资源不额外探测首页。
- 不缓存文件正文；S3 保留后端 ETag，普通 fs.FS 适配器未提供 ETag 时可用有效修改时间和大小生成元数据验证器。网关缓存短期元数据（包括不存在结果）；超时映射为 504，其他后端错误为 502；客户端取消不渲染错误页。流式复制失败后通过 `http.ErrAbortHandler` 中止连接或 HTTP/2 流，避免截断内容被当成完整响应；非取消错误同时记录 debug 日志。
- 支持 `compress`，暂不支持与 `kv_mode`、`file`、Markdown、`try_files`、`not_found_file` 组合，配置校验会拒绝这些选项。
- 实例未注册时返回服务不可用，不会回退到本地目录。`ReplaceFileStorage` 可原子替换已注册实例，旧请求继续使用旧实例。网关不会调用存储实例的 Close，插件不要主动关闭仍可能被请求引用的共享 client。

本接口只用于读取文件，不替代 KV、证书存储或 WebDAV 接口。

## 与 HTTP 代理的定位

HTTP 对象源可以考虑通过代理保留上游原生 Range、条件请求和流式传输。FileStorage 适合非 HTTP 内容源，或需要统一首页、隐藏文件过滤、SPA、目录浏览的场景。自带 MinIO/S3 插件通过可选接口使用对象服务原生的 Range 和条件请求，签名逻辑无需额外 SDK。

## Vue/Vite 站点的压缩与发布

在站点或路由层开启 `compress: true`（v2 写在 `serve` 同级；旧版 routes/action 格式写在 action 内）。不需要更换浏览器请求的资源 URL：

```yaml
site: frontend.example.com
compress: true
serve:
  storage: minio:website
  root: /
  spa: true
  storage_meta_ttl: 5s
  precompressed: [br, gzip] # 仅在桶里上传了这些变体时开启
```

构建后把原文件和同一次构建生成的预压缩文件一起上传：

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

`compress: true` 默认只做边缘动态压缩，不探测旁文件。上传变体后，在 `serve` 内显式配置 `precompressed: [br, gzip]`（也支持 zstd）。网关按 Accept-Encoding 的 q 值从声明的编码中选择一种；等权时按配置顺序选择。每次最多探测一个变体，缺失、无权限或后端故障时回退原文件，不逐个尝试其他编码。缺失与权限拒绝进入独立的变体负缓存，临时故障不缓存。命中预压缩版本及其原生 304 通常各需一次请求。

只有桶里确实存在对应变体时才配置 `precompressed`。变体缺失会使每个资源多一次往返；默认 5 秒负缓存有效期内不会重复探测，设置 `storage_meta_ttl: 0s` 则每次都会探测。

预压缩响应使用原资源扩展名的 MIME、正确的 Content-Encoding 和 `Vary: Accept-Encoding`，不会把 `.br`/`.gz` 的归档 MIME 当作 JS/CSS MIME。压缩对象可不设置 Content-Encoding，网关根据所选版本设置；若对象已经设置该头，必须与所选编码一致。原文件应设置正确的 Content-Type（如 JS 为 application/javascript、CSS 为 text/css、HTML 为 text/html），尤其不要把需要动态压缩的文本声明为 application/octet-stream。

没有可用预压缩版本时，网关可流式动态压缩文本、JS/CSS、JSON、SVG、WASM 等内容；不整体读入内存，不重复压缩已有编码，不动态压缩图片/归档、SSE 或带 no-transform 的对象。通常跳过小于 256 字节的内容；若客户端禁止 identity 而接受压缩，则小文本也可压缩。客户端不接受任何可提供表示时返回 406。动态压缩结果不做正文缓存，生产静态资源推荐预压缩以降低边缘 CPU。

每种预压缩表示有独立命名空间的 ETag；动态表示使用独立的弱 ETag。动态条件请求会将所选编码的标签还原成原对象标签，并保留客户端的 identity 标签交给后端验证。后端原生 304 无需传输正文，网关返回匹配的客户端标签。不可压缩资源的条件头直接透传。HEAD 不写正文。动态压缩响应没有 Content-Length，声明 `Accept-Ranges: none`；application/octet-stream 不在动态压缩白名单内，大文件下载应使用原始表示。

动态标签用于 If-None-Match 时，还原给后端的标签会去掉 `W/`，兼容不识别弱标签的 S3 服务；该条件使用弱比较，语义不变。客户端使用动态压缩的弱 ETag 发送 If-Match 时会返回 412，因为 If-Match 要求强比较，弱标签无法满足条件。

Range 请求统一使用原文件，不选择压缩旁文件、不动态压缩，保留原文件 ETag 和字节范围，确保断点下载稳定。SPA 首页和回退仍遵守 no-cache 策略，带 hash 的资源可在 S3 设置 `Cache-Control: public, max-age=31536000, immutable`。

发布顺序为：先上传原始静态资源及对应压缩版本，最后上传 HTML 及其压缩版本。命中变体时，Cache-Control 和 ETag 来自变体对象自身，而非原文件。只更新原文件不会使旧变体失效，必须同时发布原文件与变体。所有表示必须来自同一次构建；网关不会额外读取原文件来核对预压缩版本的新旧。使用带 hash 的资源名，并保留旧版本资源，避免已有缓存页面引用的文件被过早删除。负缓存默认 5 秒，要求新文件立即可见可设 `storage_meta_ttl: 0s`。

## 可选 RangeOpener

```go
type RangeOpener interface {
    OpenRange(context.Context, string, plugin.OpenOptions) (plugin.OpenResult, error)
}
```

`OpenOptions` 包含 GET/HEAD、合法单段 Range（包含后缀范围）、If-Match、If-None-Match、If-Modified-Since、If-Unmodified-Since 和 If-Range。后端必须先判断条件再处理 Range。网关根据条件优先级省略被覆盖的日期条件；不合法或多段 Range 按完整响应处理。使用原始单段范围而非 Offset/Length，允许后端直接处理后缀范围，无需额外查询完整对象大小。

`OpenResult` 返回 `File`、`StatusCode` 和 `ContentRange`。允许 200、206、304、412、416；无正文响应也须返回可关闭的 File 提供元数据。`Stat.Size()` 表示实际响应正文长度，206 时为范围长度；完整大小来自 Content-Range。206 必须提供合法的 Content-Range。Stat 必须使用打开时已取得的元数据，不能再发远端请求。后端不实现此接口时继续使用原有 Seeker/顺序流分支。

## 元数据缓存

`storage_meta_ttl` 默认 `5s`，范围 `0s` 到 `1h`，`0s` 禁用。缓存使用线程安全 LRU，总容量 4096 条，按注册实例代次、实例名、可选配置版本和存储内完整路径隔离。只保存目录元数据及不存在结果；文件正向元数据不会减少 S3 请求，因此不缓存。不保存文件句柄或正文，不缓存权限、超时、桶不存在、签名或服务端错误。客户端直接发送 HEAD 得到无错误码的 404 时不写负缓存。

缓存命中的不存在结果不再请求后端；目录元数据用于跳过重复目录探测（browse 仍需实际打开目录）。S3 没有目录，其实际收益来自负缓存。实际文件响应仍交给后端打开，从而正确执行原生条件请求和 Range。重复 SPA 路由冷请求通常为 3 次对象请求，两个负缓存命中后为 1 次；不同的新路由首次仍为冷请求。负缓存有效期内，新建对象可能暂时不可见，发布时应先上传静态资源，最后更新 index.html；要求立即可见时使用 `storage_meta_ttl: 0s`。替换或重新注册实例会改变代次，立即隔离旧缓存。默认 MinIO 插件仅在自身实例配置改变时更换 client 和缓存版本，无关插件更新不会导致重建。

## 默认自带 MinIO/S3 插件

标准 `go build ./cmd/litegate` 默认包含 `minio` 文件存储插件，与 NATS 一样编译即有，无需自定义构建。即使未配置，也会在 Dashboard 的 **File Storage** 分类显示 MinIO / S3 和启用示例；编译可用不代表已经连接或健康。精简构建可通过 `-tags nominio` 排除它，自定义构建可导入 `pkg/plugins/minio`。

在主配置中加载共享插件配置（与 NATS 使用同一机制）：

```yaml
plugin_config:
  path: ./plugin-config.yaml
  watch: true
```

`plugin-config.yaml`：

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

站点配置：

```yaml
site: static.example.com
compress: true
serve:
  storage: minio:website
  root: /
  spa: true
  storage_meta_ttl: 5s
```

每个实例独立配置桶、前缀、端点、凭据和连接池，站点分别引用 `minio:website`、`minio:downloads`。实例名使用小写字母、数字、`_` 或 `-`；已编译插件的非法实例名会在共享配置加载时明确报错，拒绝发布更新。旧的 `plugins.minio.endpoint/bucket/...` 配合 `storage: minio` 仍兼容。

`prefix`、`region`、`session_token`、`request_timeout`、`addressing` 可选，region 默认 `us-east-1`。公开桶可同时省略两个密钥。`request_timeout` 仅限制等待响应头，默认 30 秒；没有覆盖整个正文的 Client.Timeout，下载时间由请求上下文控制。专用 Transport 的拨号超时 5 秒、每 host 最多 128 个空闲连接、空闲超时 90 秒。配置变化时仅关闭旧 client 的空闲连接，已有下载不受影响。

默认使用 HTTP/1.1 连接池。可以按实例设置 `http2: true` 启用 HTTPS HTTP/2 协商；并发大文件下载应在实际链路上比较吞吐，再决定是否开启，不假定任一协议总是更快。调用公开包时，如果 `cfg.Client` 自带 Transport，则沿用调用方的 Transport，`ResponseHeaderTimeout` 和 `HTTP2` 不会覆盖它；调用方需要自行设置这些参数。

`addressing: path`（默认）生成 `endpoint/bucket/key`；`virtual` 生成 `bucket.endpoint-host/key`，签名 Host 随之改变，适用于要求虚拟主机寻址的 S3 兼容服务。virtual 模式需配置正确的 DNS 和 TLS 证书。endpoint 可以包含 `/s3` 等路径前缀。

HTTPS virtual 寻址时，带点桶名会产生多级子域名，通常无法匹配单层通配符证书；应使用不带点的桶名、匹配该完整主机名的证书，或后端支持的 path 寻址，不要关闭证书校验。

每个请求在开始时固定共享配置快照，稳定配置解析使用无锁原子快照。热更新若未通过本地语义校验（如 endpoint 格式、非法 timeout/http2），保留上次有效实例及其缓存版本，每组被拒绝的设置只记一次 error；修正后再切换。首次配置无效仍返回 503；显式删除实例配置会停用它。解析时不探测网络，格式正确但不可达的 endpoint 或远端认证失败不属于本地校验失败，不自动回退到旧实例。已有请求保留原实例，不会访问本地文件。

## 零 SDK 实现与外部插件示例

实现位于 `pkg/plugin/s3storage`，仅使用 Go 标准库；默认插件注册入口位于 `internal/plugins/minio`。`examples/filestorage/minio` 保留公开复用示例，`examples/plugins/storage/minio` 演示第三方插件如何根据环境变量注册独立实例 `example_minio`，不依赖宿主内部包：

```powershell
$env:LITEGATE_MINIO_ENDPOINT = 'http://192.168.50.45:9000'
$env:LITEGATE_MINIO_BUCKET = 'files'
$env:LITEGATE_MINIO_PREFIX = 'litegate-storage-test/20261020-rangeopener'
# 在本地设置 LITEGATE_MINIO_ACCESS_KEY 和 LITEGATE_MINIO_SECRET_KEY。
# 可选 LITEGATE_MINIO_REGION（默认 us-east-1）、LITEGATE_MINIO_SESSION_TOKEN。
cd examples/plugins
go run -mod=mod ./cmd/litegate
```

站点配置使用 `storage: example_minio`、`root: /`。示例采用手写 SigV4 和流式 GET，无前置 HEAD、插件层重试、重定向跟随或自动解压；通过 httptrace 统计实际请求写出次数，包含标准传输层可能发生的透明重试。隐式目录需要重定向时，优先用 HEAD 探测首页，避免 GET 正文后立即丢弃。匿名公开桶可省略凭据。示例不实现目录浏览。

私有桶的 SPA 回退要求凭据具备相应 `s3:ListBucket` 权限，以区分不存在对象（404）和禁止访问（403）。不能把所有 403 当成不存在，否则会掩盖权限及签名错误。后端读取最多 8KB 错误体，仅解析 Code：NoSuchKey 才作为明确的对象不存在；NoSuchBucket、SignatureDoesNotMatch、RequestTimeTooSkewed、InvalidAccessKeyId 等不会写负缓存。诊断 warn 每实例最多每分钟一条，只记录白名单错误码和 HTTP 状态，不记录正文、对象路径、密钥或消息。AccessDenied 降为 debug，避免无 ListBucket 权限时的常规缺失对象探测产生 warn；HTTP 权限及 SPA 行为不变。S3 的 HEAD 错误可能没有 XML 正文，此时无法精确诊断错误码。

S3 不原生支持 If-Range，示例在带 If-Range 时忽略 Range，安全回退为完整响应。

本地可重复验证（不依赖真实凭据）：

```powershell
$env:GOOS = 'windows'
go test ./pkg/plugin/s3storage ./internal/action -run 'Test(SigV4|ObjectPath|MinIOStorageRoundTrips)' -count=1 -v
```

真实只读验证设置 `LITEGATE_MINIO_ENDPOINT`、`LITEGATE_MINIO_BUCKET`、`LITEGATE_MINIO_OBJECT`（桶内对象完整路径）及凭据，再执行：

```powershell
go test ./internal/action -run '^TestMinIOStorageLive$' -count=1 -v
```

若显式设置 `LITEGATE_MINIO_CREATE_FIXTURE=1`，测试会 PUT 一个 84 字节的 HTML 对象，只允许 `litegate-storage-test/` 前缀；默认不写入、不列举、不删除。真实测试验证 200/206/304 各 1 次对象请求，以及 SPA 冷 3 次、热 1 次。请求计数仅统计该测试实例发往对象存储的请求，不含建立连接或测试前上传。

压缩的真实验证使用 `TestMinIOStorageCompressionLive`：将 OBJECT 设为测试前缀下的 `.js` 路径，首次显式开启 CREATE_FIXTURE 后上传 4800 字节 JS 及 `.gz`、`.br`、`.zst`；后续可只读重跑。它分别验证三个编码的完整解压结果、单请求 200/304，以及单请求原文件 Range 206。
