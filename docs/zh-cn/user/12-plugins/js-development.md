# 开发 LiteGate JavaScript 插件

LiteGate 可以直接加载单文件 JavaScript 插件。DNS-01 是最适合入门的场景：脚本负责调用 DNS 厂商 API，LiteGate 负责计算挑战值、跟踪 CNAME、检查传播、签发和续期。后台导出和配置拉取也适合用 JS。核心鉴权和高流量 IDS 优先使用 Go 插件，因为当前 JS 运行时每次调用都会创建 VM 并执行脚本顶层代码。

## 1. 从一个可用的 DNS-01 插件开始

以仓库中的 [Cloudflare 插件](../../../../examples/dns-js/cloudflare.js) 为起点。先在仓库根目录验证脚本：

```sh
litegate plugins validate-js --capability dns-01 ./examples/dns-js/cloudflare.js
```

把脚本复制到插件根目录下的 `plugins/dns/cloudflare.js`。插件根目录默认是 LiteGate **进程工作目录**中的 `plugins`（Docker 中为 `/app/plugins`），也可以用全局配置 `js_plugins.dir` 指定绝对路径。在主配置中添加服务商，并从环境变量读取托管区 ID 和 API Token：

```yaml
auto_cert:
  enabled: true
  dns_providers:
    - name: example-cf
      type: js
      domains: ["example.com", "*.example.com"]
      config:
        script: cloudflare.js
        allowed_hosts: api.cloudflare.com
        zone: example.com
        zone_id: env://CF_ZONE_ID
        api_token: env://CF_API_TOKEN
```

把示例域名替换为自己的域名，令牌的权限限定在对应托管区。YAML 中的 `name: example-cf` 是实例名。同一脚本可以绑定多个实例，每个实例使用自己的配置。

## 2. 编写自己的服务商适配器

为新厂商创建一个文件，例如 `mydns.js`。文件名去掉 `.js` 后必须与 `definePlugin` 的 `name` 完全一致，包含大小写。每个文件只调用一次 `definePlugin`。以下为声明骨架，`appendTXT` 和 `removeExactTXT` 需要按厂商 API 实现。完整可运行的实现见上面的 Cloudflare 示例。

```js
definePlugin({
  name: "mydns",
  apiVersion: 1,
  version: "1.0.0",                 // optional, shown by list-js and the Dashboard
  description: "MyDNS TXT records", // optional
  capabilities: {
    "dns-01": {
      present(record, ctx) {
        appendTXT(record, ctx);
      },
      cleanup(record, ctx) {
        removeExactTXT(record, ctx);
      }
    }
  }
});
```

`record` 包含 `fqdn`、`zone` 和 `value`。前两个是以点结尾的完整 DNS 名称，`value` 是本次挑战要发布的 TXT 值。按厂商要求转换记录名，例如 API 要求相对名称时，先在标签边界上核对记录确实位于该托管区。

- `present` 追加指定值。已经存在时可以直接成功。根域和泛域名同单签发时，同一个 `_acme-challenge` 名称可能同时有两个值。
- `cleanup` 只撤回本次的值。按名称、记录类型和值查找，再使用厂商提供的记录 ID 精确删除。记录已不存在时按成功处理。查询有分页时，应检查所有相关页。
- 两个函数均同步执行，成功时返回 `undefined`。厂商拒绝操作时，通过 `ctx.fail` 返回适当的失败类别。
- 不要使用 `async`、生成器函数或 class。验证会尽早拦下常见写法，但这只是启发式检查。漏过检查的 async 函数在调用时会先执行到第一个 `await`，之后宿主才因为它返回 Promise 而判定失败，所以在此之前发出的 `ctx.http` 请求或 Go 扩展调用可能已经生效。

## 3. 使用宿主 API

`ctx` 由 LiteGate 在调用函数时注入。脚本可以用它读取当前实例的配置、签名或发送请求。没有共享的 VM 全局状态可供写入和清理函数交换记录 ID。如果需要 ID，清理时可以通过厂商接口重新查询。

| API | 用法 |
| --- | --- |
| `ctx.config` | 读取当前实例的设置。DNS 和服务发现把自定义字段直接写在 `config` 下，扩展插件写在 `config.values`。 |
| `ctx.log(level, message)` | 输出脱敏日志（`level` 为 `"debug"`、`"info"` 或 `"warn"`，单次调用最多 16 条）。 |
| `ctx.http(method, url, body, ...headerPairs)` | 同步 HTTPS。无请求体时传空字符串，Header 参数按名称和值交替排列。返回 `{ status, headers, body }`；传输错误会区分 `timeout`、`dns`、`tls`、`connect`、`canceled` 或 `network`。 |
| `ctx.fail(kind, message)` | 结束本次调用。DNS 可用 `auth`, `rate_limited`, `record_conflict`, `zone_not_found`, `invalid_config` 或 `temporary`。诊断消息上限 1 KiB。 |
| `ctx.sha256(text)`、`ctx.hmacSHA256(key, text, keyEncoding?)` | SHA-256 与 HMAC-SHA256，返回十六进制。HMAC 可传 `"hex"` 读取上一步的二进制签名密钥。 |
| `ctx.hash(algorithm, text, outputEncoding?)`、`ctx.hmac(algorithm, key, text, keyEncoding?, outputEncoding?)` | 算法支持 `md5`、`sha1`、`sha256`、`sha512`，输出默认 `hex`，也可选 `base64` 或 `base64url`。HMAC 密钥默认按 UTF-8 读取，也可用 `hex`、`base64` 或 `base64url`。 |
| `ctx.base64Encode(text, inputEncoding?, outputEncoding?)` | 生成标准 `base64`（默认）或无填充 `base64url`，输入支持 `utf8`、`hex`、`base64` 和 `base64url`。 |
| `ctx.base64Decode(text, outputEncoding?)` | 解码标准或 URL 安全 Base64，输出支持 `utf8`（默认）或 `hex`。 |
| `ctx.sign(algorithm, privateKeyPEM, message, outputEncoding?)` | 使用私钥 PEM 签名，支持 `rs256`、`es256`（P-256 原始 64 字节 `r\|\|s`）和 `ed25519`；输出默认 `base64url`，也可选 `base64` 或 `hex`。 |

`allowed_hosts` 是逗号分隔的 HTTPS 主机和可选端口，省略端口时使用 443。后台与扩展绑定还支持可选的 `proxy`（出站 HTTP/HTTPS/SOCKS5 代理）、`ca_cert`（额外信任的 CA PEM 路径，便于对接内网自签 HTTPS DNS 接口）和 `timeout`（如 `45s`，范围 `1s`–`120s`，默认使用全局 `js_plugins.background_timeout_seconds`，即 30 秒）。请求不会自动跟随重定向。HTTP 非 2xx 状态仍会返回给脚本，应检查 `status`，并根据厂商契约检查响应体中的业务错误。HTTP 参数总量和响应体各限 1 MiB，最多允许 32 对请求头。IDS、HTTP Action 和中间件的 `ctx` 不提供出站 HTTP。

把凭据放到 LiteGate 支持的密钥引用中，例如 `env://CF_API_TOKEN`。错误消息只写操作、状态码或固定原因，避免包含凭据、签名和厂商原始响应。未捕获的 JS 异常对调用方仍只返回固定摘要，但宿主机密脱敏后会在网关日志中记录具体原因，便于排查。脚本与网关共用进程，VM 没有硬内存上限，只部署管理员信任的代码。每个脚本调用开始时记录进程堆，如果堆比当前仍在运行的最早一次调用开始时增长超过阈值（默认约 128 MiB，可用 `js_plugins.heap_growth_limit_mb` 调整），LiteGate 会分两阶段取消运行中的调用：若存在后台脚本（DNS、导出、发现等），优先取消后台调用以免误伤并发的请求路径调用；若没有未取消的后台调用或内存继续增长，再取消全部运行中的调用，并记录一条 `JavaScript plugin memory guard cancelled running scripts` 警告日志。这些调用以 `JavaScript plugins exceeded the memory growth limit` 失败，可以重试。守卫看的是整个进程的堆，网关自身的突发分配也会计入。在被取消的 VM 全部退出并完成一次垃圾回收之前，新的后台脚本调用会被直接拒绝；IDS、Action 和中间件这类请求路径调用仍会正常执行。被取消的 JS IDS 调用即使配置了 `fail_policy: allow` 也会拒绝请求。一次不可中断的大字符串拼接仍可能先多分配数百 MiB，所以这只是防护，不是硬上限。

IDS、HTTP Action 和中间件每次请求都在新的 VM 中重新执行顶层代码，每次调用的预算分别为 100 ms、250 ms 和 250 ms，验证顶层声明时也使用同样的预算。线上预算包含排队等待执行槽的时间（IDS 与 Action/中间件各有独立的执行槽，数量可用 `js_plugins.ids_slots`、`js_plugins.request_slots` 调整；若在预算内一直没拿到执行槽，调用以 `JavaScript plugins are busy` 失败，JS IDS 此时按 `fail_policy` 处理），验证则只从拿到执行槽开始计时，所以 `-t` 通过只说明顶层代码本身足够快，不代表高负载下每个请求都能在预算内完成；需要的话请另做压测。所有类型的脚本文件被替换后，最迟约 1 秒内被发现并在后台校验，通过后替换正在运行的版本，校验期间请求继续使用旧版本；校验不通过时继续运行上一个版本，错误显示在日志、`litegate plugins list-js` 和 Dashboard 上。HTTP Action 和中间件的 `values` 解析结果会缓存约 30 秒，轮换后的密钥最迟在这之后生效。

## 4. 按三个层次验证

1. **脚本声明**。用 `litegate plugins validate-js --capability <能力> <文件.js>` 检查语法、文件名、API 版本和必需的同步函数。选项放在文件路径前。验证会执行顶层声明，无需厂商凭据，也不会运行业务函数。
2. **部署配置**。复制脚本后从 LiteGate 工作目录运行 `litegate -t`，检查实际配置能否找到并加载脚本。
3. **厂商行为**。用测试托管区运行 DNS-01 dry run，验证真实 TXT 写入、传播和清理。Dry run 会改动测试区的 TXT 记录。再验证两个同名 TXT 共存、重复写入、重复清理和厂商 API 失败时的结果，最后跑一次根域和泛域名同单的测试签发。

## 5. 开发其他类型的插件

脚本由 `capabilities` 下的能力名决定入口和返回类型。同一个文件可以声明多种能力，部署时按相应模块绑定。各类型的配置入口、目录、参数与大小限制见 [JavaScript 插件配置](configuration.md#javascript-插件)。

- [指标导出示例](../../../../examples/metrics-js/README.md) 演示后台快照和向 HTTPS 端点推送。
- [HTTP Action 与中间件示例](../../../../examples/action-js/README.md) 演示结构化响应和继续处理。
- [IDS 示例](../../../../examples/ids-js/README.md) 演示如何读取授权的请求字段并返回决策。把核心入口迁到 JS 前，应先测并发吞吐、P99、GC 和超时比例。

## 6. 用 Go 扩展 ctx

当多个脚本需要复用内部系统客户端、认证或专用算法时，可以在 Go 插件中注册宿主函数，再用 `litegate build --with <Go 包>` 编入。下面的例子注册 `companyDNS.normalizeName`：

```go
package companydns

import (
    "context"
    "encoding/json"
    "fmt"
    "strings"

    "github.com/jamesleeon/LiteGate/pkg/plugin"
)

func init() {
    err := plugin.RegisterJSHostExtension("companyDNS", map[string]plugin.JSHostFunction{
        "normalizeName": func(_ context.Context, args []string) (json.RawMessage, error) {
            if len(args) != 1 {
                return nil, fmt.Errorf("expected one DNS name")
            }
            return json.Marshal(strings.ToLower(strings.TrimSuffix(args[0], ".")))
        },
    })
    if err != nil {
        panic(err)
    }
}
```

在需要这项能力的实例 `config` 下配置 `allowed_extensions: companyDNS`。多个命名空间用逗号分隔。名称区分大小写，未知名称会导致配置校验失败。脚本可在处理函数里调用：

```js
const name = ctx.extensions.companyDNS.normalizeName(record.fqdn);
```

- DNS、服务发现、配置源、证书签发器及后台导出器支持此授权。IDS、HTTP Action 和中间件没有这个接口。只调用 Go 扩展的实例可以省略 `allowed_hosts`，此时没有 `ctx.http`。
- 方法接收最多 32 个字符串，合计最多 256 KiB。要传结构化参数，先在 JS 中编码为 JSON 字符串，并在 Go 方法里验证。返回值需是单个 JSON 值，最多 256 KiB。Go 返回 `nil` 时，JS 收到 `null`。
- 回调可能并发执行，必须遵守收到的 `context.Context`。截止时间最多 5 秒，也受外层调用的剩余时间约束。Go 错误正文不会暴露给脚本。Go 回调以网关进程的权限运行，网络访问和业务授权由回调自身控制。
