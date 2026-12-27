# Serve：静态网站和文件下载

`serve` 用于网站资源、默认首页、SPA 和直接文件下载。需要目录网页时用 [List](list.md)，需要上传和文件管理时用 [WebDAV](webdav.md)。

## 复制即可启动

先按[文件服务快速开始](../cookbook/09-file-services.md)准备工作目录，下载全局 [config.yaml](../cookbook/file-actions-config.yaml)。下面是完整站点文件，保存为 `sites/files.yaml`；先创建 `www/index.html`，再执行文末的校验和启动命令。

```yaml
# sites/files.yaml；相对路径基于启动 litegate 的工作目录。
site: "0.0.0.0"              # 任意 Host；监听地址由全局 config.yaml 决定。
entrypoints: [web]           # 对应全局 entrypoints.web。
https: false                # 本机 HTTP 示例：http://127.0.0.1:18080/。
compress: true              # 客户端支持时压缩，也可使用新鲜的 .gz/.br/.zst 文件。
serve:
  root: ./www               # 目录需预先存在；Windows 可写 D:/sites/www。
  index: index.html         # 请求 / 时返回 ./www/index.html。
  cache_control: no-cache   # 浏览器使用缓存前重新验证，适合会更新的 HTML。
  browse: false             # 不展示目录内容；无首页的目录不会自动列文件。
```

```sh
litegate -t -config ./config.yaml
litegate -config ./config.yaml
curl -i http://127.0.0.1:18080/
```

命令假设 `litegate` 在 PATH；否则用 `./litegate` 或 Windows 的 `.\litegate.exe`。已有实例只合并所需站点/路由；下面各示例是替代方案，不要同时加载多份同 `site` 的完整文件。

## 挂载到 /static

下面替换 `sites/files.yaml`，仍配套同一个全局配置。请求 `/static/logo.svg` 对应 `./www/logo.svg`，而不是 `./www/static/logo.svg`。

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
/static:
  strip_prefix: true       # 去掉匹配到的 /static 前缀后再查本地文件。
  compress: true
  serve:
    root: ./www
    index: index.html     # 访问 http://127.0.0.1:18080/static/。
    cache_control: no-cache
```

## Vue / React 等 SPA

将前端构建产物放到 `www`，确保其中存在 `index.html`。找不到物理文件时返回该入口，让前端路由处理 `/users/42` 等路径。

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
compress: true
serve:
  root: ./www
  index: index.html
  spa: true               # /users/42 等不存在的路径回退到 index.html。
  cache_control: no-cache # 不给可能更新的 HTML 配置长期 immutable 缓存。
```

## 缓存、压缩和目录浏览

| 字段 | 写在哪里 | 用途 |
|---|---|---|
| `root` | `serve` 内 | 本地目录，相对工作目录或使用绝对路径 |
| `index` | `serve` 内 | 目录首页，文件名必须位于 root 内 |
| `cache_control` | `serve` 内 | 浏览器缓存头；不是进程内部缓存开关 |
| `browse` | `serve` 内 | `true` 时列出没有首页的目录；默认关闭 |
| `spa` | `serve` 内 | 不存在的路径回退到首页 |
| `compress` | 与 `serve` 平级 | 根据 Accept-Encoding 协商压缩 |

对带内容哈希、更新时会改文件名的资源，可以把上面完整示例中的 `cache_control` 改为 `"public, max-age=31536000, immutable"`；不要不加区分地用于会更新的 HTML。`no-cache` 允许保存缓存，但每次使用前要重新验证，不等同于 `no-store`。

`compress: true` 按客户端编码质量值协商 Zstandard、Brotli、Gzip；同目录下存在新鲜的 `name.ext.zst`、`.br`、`.gz` 时优先使用，否则走动态压缩。可用 `precompressed: [br, gzip]` 限定探测哪些预压缩文件及同权重时的优先顺序（默认 zstd、br、gzip）。`compress: false` 不发送预压缩文件。Range、HEAD 和条件请求由服务端处理，不需要额外的 YAML 开关。 动态压缩会先选择编码版本，再使用该版本的 ETag 处理条件请求；多个 `Accept-Encoding` 字段共同参与质量值协商。响应的 `Cache-Control: no-transform` 禁止动态压缩，已存在的预压缩文件仍可作为独立版本提供；没有任何客户端可接受的版本时返回 406。

<a id="5-try_files"></a>

## try_files：按候选文件回退

此例仍使用快速开始中的 `www/index.html`，无需 PHP 或后端。`/missing` 没有对应文件时，内部重定向到 `/index.html`。

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
serve:
  root: ./www
  try_files:
    - "{path}"          # 先找当前路径对应的普通文件。
    - /index.html       # 最后一项是回退 URI；此文件必须实际存在。
```

`{path}` / `{uri}` 展开为请求路径；目录不算普通文件命中。最后一项以 `/` 开头时重新执行路由匹配；超过 5 次内部重定向返回 508。PHP 前端控制器可以把回退 URI 改成 `/index.php`，但还必须配置实际可用的 PHP/FastCGI 处理路由；仅替换文件名不会执行 PHP。简单 SPA 优先用 `spa: true`。

## 文件不存在时转交后端

前提：自己的后端已监听 `127.0.0.1:18081`；将 `proxy` 改成实际后端地址。本例不是启动后端的配置。

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
routes:
  - name: backend
    internal: true         # 仅供内部调用，不参与外部路径匹配。
    proxy: http://127.0.0.1:18081
  - match: /
    serve:
      root: ./www
      fallback: '@backend' # 引用同站点中的命名内部路由。
```

GET/HEAD 优先返回本地文件或目录首页；文件不存在、目录缺少首页时交给后端。其他方法（包括 POST、OPTIONS）直接交给后端。方法和请求体保持不变；源路由的 `rewrite`（含查询参数）会带到后端，`strip_prefix` 只影响本地映射。目标路由执行自己的完整中间件链及 `error_pages` 策略，源 serve 路由的错误页覆盖不会传递给目标。

权限错误、隐藏文件、越界符号链接不会触发 fallback。目录存在首页时保留末尾斜杠跳转；缺失 favicon 交给后端。fallback 仅支持本地目录，不能与 `spa`、`try_files`、`browse`、`file`、Markdown、KV、存储插件或 `not_found_file` 混用。

## 按 URL 处理图片

在站点中启用 `serve.image_filter: true` 后，每个请求可执行一个图片操作。第一次配置请从[如何开启图片缩略图](image-filter.md)开始。

### 图片处理参数

每个请求接受一个 `img` 操作，宽高均以像素计。

| `img` 示例 | 效果 |
|---|---|
| `crop:160x160` | 从中心裁出指定尺寸。宽高均须在原图范围内 |
| `fit:320x200` | 保持宽高比，缩小到给定范围内。小图保持原尺寸 |
| `resize:320x200` | 缩放到指定宽高，可拉伸，每条边最多放大 4 倍 |
| `flip:horizontal` | 水平镜像。`flip:vertical` 为垂直镜像 |
| `rotate:90` | 顺时针旋转，可选 90、180、270 度 |
| `sharpen` | 锐化内侧像素的 RGB 通道，保留透明度 |

缩小时按像素覆盖面积和透明度加权平均，放大时采用最近邻采样。默认沿用输入格式，JPEG 编码质量为 85。在 `img` 操作后加上 `&format=webp` 可输出保留透明度的无损 WebP。单独传 `?format=webp` 时仍返回原文件。对大尺寸 JPEG 做全分辨率变换时，无损 WebP 的体积可能达到原图的数倍。JPEG 按 EXIF 显示方向进行变换。若 fit 无需调整尺寸、方向或格式，响应保留原始文件字节和元数据。结果支持 HEAD、ETag 条件请求和字节范围请求。签名下载应在加入所有图片参数后签名。

### 用 OSS 原图展示商品缩略图

在主配置 `config.yaml` 中指定存储实例配置文件。

```yaml
plugin_config:
  path: ./plugin-config.yaml
```

将下面的内容保存为 `plugin-config.yaml`。示例使用阿里云杭州地域，请替换桶名、endpoint 和地域，并在启动 LiteGate 的环境中设置凭据变量。公开可读桶可以省略两个密钥字段。`minio` 是 LiteGate 内置的 S3 兼容存储插件名称。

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

将本地示例中的 `/images` 路由替换为下面的配置。`/images/printer.jpg` 对应桶内的 `catalog/printer.jpg`。 [阿里云 S3 兼容访问说明](https://www.alibabacloud.com/help/en/oss/developer-reference/use-aws-sdks-to-access-oss)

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
       width="80" height="80" style="object-fit: contain" alt="打印机">
</a>
```

列表加载最大 160×160 的 WebP，适用于 80×80 的高像素密度显示。点击可查看原图。LiteGate 先用 HEAD 校验对象版本。缩略图缓存命中时只需这次探测；未命中时，网关再用 GET 读取源对象并生成缩略图。浏览器可按响应的缓存策略复用相同 URL。

**原图本身是 WebP 时**，网关内置编码器可输出 WebP，内置解码器支持 JPEG 和 PNG。若使用可公开读取且已启用图片处理的阿里云 OSS 桶，可另设一个固定尺寸的反向代理路由，由 OSS 读取 WebP 原图并生成缩略图。将示例主机替换为实际桶域名，页面访问 `/oss-thumb/catalog/printer.webp` 即可。[阿里云图片缩放说明](https://help.aliyun.com/zh/oss/user-guide/resize-images-4)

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

### 网关处理限制

原文件上限为 16 MiB，图像和请求尺寸的单边上限为 8192 像素，总像素上限为 12,582,912。重新编码的结果最多为 4,194,304 像素，原字节直出的 fit 可保留完整输入尺寸。渐进式 JPEG 的系数缓冲上限为 96 MiB。参数有误返回 400，尺寸、放大倍数或内存限制超限返回 413，格式不支持返回 415，图像损坏返回 422。对象下载与图片编解码分别限流，每个进程在每个阶段最多同时处理 2 个请求，另可等待 128 个请求。正在下载或等待编码的远端原图最多保留两份。S3 原图正文 GET 的时限为 30 秒。队列满时返回 503。

JPEG、PNG 和 WebP 重新编码时，灰度、CMYK、无法解析或超出预算的 ICC 配置会被忽略。RGB 配置的保留预算为编码后图像大小的四分之一，最低 4 KiB，最高 64 KiB。原字节直出的 fit 保留原始配置。会丢失动画的 APNG 变换返回 415，原字节直出的 fit 保留动画。

进程最多缓存 128 个缩略图，每项输出缓冲区上限为 256 KiB。本地文件按路径、修改时间、大小和变换参数识别版本；对象存储按实例、配置版本、对象路径、强 ETag 和变换参数区分。后端支持 HEAD 时，每次先探测元数据。冷缓存下，同一可缓存版本、同一变换的并发请求共用一次正文 GET。对于更大的结果，网关另存最多 512 项验证器、输出类型和编码长度。首次生成成功后，HEAD 和命中的条件请求可复用这些元数据，直到版本变化或条目被淘汰。冷缓存的首次 HEAD 仍需生成结果以确定长度。签名 URL 跳过两类缓存。没有强 ETag 的对象和带有 `no-store` 的响应跳过此缓存。

外层代理缓存或 CDN 的缓存键应区分图片参数。LiteGate 默认代理缓存键包含完整请求 URI，无关查询参数也会导致外层缓存未命中。仅按路径缓存会混用不同变换的结果。对象存储路由使用配置的凭据回源，需要在网关校验下载签名时请使用 LiteGate 的 `signed_url`。

## 路径和部署边界

默认拒绝隐藏文件（如 `.git`、`.env`）和越界符号链接，Serve 保留 `.well-known` 的 ACME 用途。 站内符号链接的目标路径也接受隐藏名称检查；指向隐藏文件或隐藏目录的公开别名返回 404，指向公开文件的合法相对链接仍可使用。`index`、`not_found_file` 必须是 root 内的相对路径。不配置 fallback 时只接受 GET、HEAD、OPTIONS，其他方法返回 405。

公开部署需要域名或证书时，参阅 [HTTPS 配置](../06-certificates/auto-cert.md)；目录网页见 [List](list.md)，账号与读写权限见 [WebDAV](webdav.md)。


## 更多 Web Server 配置

参见[完整 Web Server 食谱](../cookbook/10-web-server.md)及可复制 YAML：多首页、MIME、过期策略、Range 控制、目录 JSON、签名下载和缓存参数。

签名 URL 按 rewrite 中间件执行后的转义路径和查询参数验签。签名端必须使用相同的改写后路径和查询参数。


条件请求失败的 412 和编码协商失败的 406 不携带目标文件的 ETag、Content-Encoding 或 Last-Modified；错误正文不会被外层压缩中间件再次转换，`no-transform` 约束会保留。编码协商在静态文件解析后执行，缺失文件的 404、目录尾斜杠重定向和 `try_files` 内部回退保持各自语义。

隐藏目标的公开符号链接在 Serve、默认 List 和目录适配器中按不可见处理，并从目录列表移除。多个首页候选中不可公开的目标会被跳过；命名 fallback 只在没有可用首页时执行。合法公开链接的 MIME 类型及 MIME 覆盖按公开文件名推断，不使用链接目标文件名。

## 隐藏本地文件与目录

```yaml
serve:
  root: ./public
  hide: ["*.bak", "private", "exports/*.csv"]
```

不带斜杠的模式匹配任意层级的名称，含斜杠的模式匹配相对于根目录的路径。隐藏目录也会隐藏其子项，经符号链接访问时同样生效。模式采用 Go 路径 glob 语义，星号仅匹配单个路径段。
