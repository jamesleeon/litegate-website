# LiteGate 比较审阅发现的问题与复现记录

配套比较文档：[LiteGate 与 Nginx Caddy Traefik 源码能力比较](litegate-nginx-caddy-traefik-comparison.md)。

审阅基线为 2026-10-25 的工作区：HEAD `38e2ce5a8b7a536180489bd7d6880417238f4e31`，**包含审阅前已有的未提交改动**。下列原始复现结果不能直接归因于该提交或某个发布版本。首次审阅仅记录问题；随后按修复请求修改了实现并加入回归测试。

首次审阅时，现有 13 个包的测试全部通过，而针对正确行为编写的五个测试函数失败，确认四类问题。**B01—B04 现已修复，原始五个复现测试已全部通过**。下文保留修复前的触发条件和失败输出用于追溯；“建议修复”“规避方式”描述的是原始审阅意见，实际实现以下面的修复记录为准。优先级是工程排序，不是安全评分。

| 编号 | 问题 | 优先级 | 验证层次 |
| --- | --- | --- | --- |
| B01 | gRPC 14 触发非幂等调用自动重放 | P1 | 执行完整 ExecuteProxy 路径，MockTransport 计数 |
| B02 | Redis 配额故障日志泄露完整 API Key | P1 | APIKeyHandler + 故障 Redis client + 捕获日志 |
| B03 | 缓存忽略禁止过期复用指令 | 对严格新鲜度数据 P1，其余 P2 | 策略函数及 ProxyCacheHandler 两次请求 |
| B04 | Bearer 方案名被区分大小写 | P2 | 签名有效 JWT 的认证对照 |

## 修复记录

| 编号 | 当前实现 | 回归证据 |
| --- | --- | --- |
| B01 | 删除 gRPC 14 的自动重试分支及“必定未执行”标记，保留上游 status/message/details；拨号失败等确定未发送请求的重试继续有效。未新增 RPC 级重试配置 | [gRPC/gRPC-Web 副作用与拨号失败测试](../../internal/action/grpc_retry_safety_regression_test.go)、[真实 h2c 响应测试](../../internal/action/proxy_grpc_test.go) |
| B02 | 删除凭据前缀、完整 Redis key 和可能回显凭据的 Redis 错误正文日志；记录 site、route 和 error_type。保留原有配额存储 key 格式，避免滚动升级时预算分裂 | [短/长 key、无效 key、本地/Redis 配额及故障回退日志测试](../../internal/middleware/auth_security_regression_test.go) |
| B03 | 必须重新验证的响应不再设置 stale 窗口；读取旧缓存时再次检查指令。过期请求同步回源，保留新鲜命中和合法的 stale-while-revalidate | [策略、Age/Date、多行指令、GET/HEAD、本地/Redis 旧条目、源站失败测试](../../internal/middleware/cache_revalidation_policy_test.go) |
| B04 | JWT 和 API Key 共用 [authorizationToken](../../internal/middleware/authorization.go)，scheme 按大小写无关比较，凭据字节保持不变；检查分隔符与空凭据。ApiKey scheme 同时修正 | [认证方案与非法格式测试](../../internal/middleware/auth_security_regression_test.go) |

B02 的修复对象是日志泄露，配额存储仍使用原有 key 格式；若以后需要隐藏 Redis 键中的凭据，应设计共享指纹秘密与迁移策略。B03 使用过期后同步重新获取响应的保守实现，不声称新增了完整同步条件验证状态机。

修复后验证：`go test -race ./internal/action ./internal/middleware ./internal/router ./internal/loader -count=1 -timeout=180s` 全部通过；收紧认证分隔符后，相关认证 race 测试再次通过。本文原始 overlay 中的五个测试函数、全仓 `go vet ./...` 和文档 YAML 检查也全部通过。完整命令及结果见比较文档的验证记录。

## B01 gRPC UNAVAILABLE 被错误视为未执行请求

**代码位置**：[`proxy.go`](../../internal/action/proxy.go) 的 gRPC 响应处理与 `retryIsSafe`。原缺陷分支和特殊错误标记已删除。

**触发条件**：路由启用了重试，仍有预算/尝试机会，请求体可重放，上游在响应头中返回 gRPC trailers-only 风格的 `grpc-status: 14`。非幂等 RPC 通常也使用 HTTP POST。

**根因**：代码把该状态包装成 `errRetryableUnavailable`，`retryIsSafe` 对这个错误直接放行。附近注释进一步把 14 解释成“服务端没有处理调用”，这个前提不成立。gRPC 官方文档明确说明 `UNAVAILABLE` 不保证非幂等操作可以安全重试。[gRPC 状态码](https://grpc.io/docs/guides/status-codes/)

**实际结果**：配置 `Retry=1`、两个候选上游、一个小 POST 请求，transport 每次读完请求体后模拟一次业务提交，再返回 14。客户端只调用一次，transport 被调用两次：

```text
TestComparisonGRPCNonIdempotentReplay
upstream calls=2, status=200, grpc-status=14, err=<nil>
FAIL: non-idempotent call replayed
```

这是请求执行路径的定向复现；副作用计数由测试模拟，并未连接真实订单或支付系统。实际应用若在提交操作后返回临时故障，就存在重复写入、重复发消息等风险。

**期望行为**：仅凭状态 14 不应绕过非幂等保护。只应在能够确定请求未交给应用，或配置明确允许该 RPC 重试、业务提供幂等保证时重放。

**建议修复**：移除“14 必然安全”的特殊标记；若要保留应用级 gRPC 重试，增加清晰的 RPC/方法策略，并与请求体可重放、预算和取消条件一起判断。不要简单地把所有 gRPC POST 加入默认允许列表。

**回归要点**：非幂等调用提交后返回 14 只能执行一次；明确配置可重试的幂等 RPC 可转移上游；连接尚未发出请求的失败仍可安全重试；流式响应开始后不得重放。

**修复前的规避方式**：关闭非幂等 gRPC 路由的网关重试，并由应用侧通过幂等键或去重实现必要的重试。

## B02 Redis 故障日志泄露完整有效 API Key

**代码位置**：[`api_key.go`](../../internal/middleware/api_key.go) 中 `APIKeyHandler` 拼接缓存/Redis key 和输出故障日志的分支。

**触发条件**：请求使用有效 API Key、配置了正数配额、启用 Redis，执行限流脚本时 Redis client 返回错误。

**根因**：Redis key 直接包含 `siteName:routeName:apiKey`；故障分支通过 `.Str("key", redisKey)` 记录完整字符串，绕开了其他分支使用的 `maskAPIKey`。

**实际结果**：测试提供纯合成 key，注入返回错误的 Redis client，捕获 zerolog 输出。请求正常回退到本地限流，但日志中能找到完整 key：

```text
TestComparisonAPIKeyLogDisclosure
status=200; full synthetic key present in log=true
FAIL: full API key disclosed in Redis fallback log
```

**影响**：合法凭据可能进入日志平台、故障工单或日志备份，使原本只有日志读取权限的主体获得 API 访问凭据。故障本身不需要绕过 API Key 校验，正常用户访问与 Redis 中断同时发生即可触发。

**建议修复**：日志仅记录 site/route、错误和不可逆凭据指纹；Redis/local limiter 的身份 key 也可采用带作用域的散列，避免凭据明文作为存储键。对可猜测、低熵凭据，优先考虑带服务端秘密的 HMAC 指纹，而不是把短前缀当作充分脱敏。

修复前同文件的 `maskAPIKey` 对长度不超过 8 的字符串会保留全部字符再加 `...`。原始 B02 复现针对长 key 的 Redis 故障分支；修复时也删除了这个前缀日志函数，并对短 key 的配额拒绝日志加入回归测试。

**回归要点**：有效/无效 key、短 key、配额拒绝、Redis 故障四组日志均不出现完整凭据；日志中不能通过拼接字段恢复原始 key。

**修复前的规避方式**：对日志 sink 中该事件的 `key` 字段做删除/脱敏；如果暂时停用此处 Redis 配额，要同时评估本地配额带来的多节点语义变化。

## B03 禁止过期复用的缓存指令未约束 STALE 响应

**代码位置**：[`shouldCacheResponseAt`](../../internal/middleware/proxy_cache.go#L942)；[`HEAD STALE 分支`](../../internal/middleware/proxy_cache.go#L501) 和 [`GET STALE 分支`](../../internal/middleware/proxy_cache.go#L524)。

**触发条件**：路由启用了代理缓存，响应可缓存且声明 `stale-while-revalidate`，同时携带禁止过期复用的指令，例如：

```http
Cache-Control: max-age=1, stale-while-revalidate=60, must-revalidate
```

`proxy-revalidate` 或对共享缓存适用的 `s-maxage` 也需要对应处理。

**根因**：策略解析提取了 max-age/s-maxage 与 stale-while-revalidate，但没有用 must-revalidate/proxy-revalidate 等限制 stale 窗口。请求命中过期条目后，先返回 `STALE`，再安排后台再验证。

**实际结果一**：策略函数对下列组合均返回 `cacheable=true`、`ttl=1s`、`stale=1m0s`：

```text
max-age=1, stale-while-revalidate=60, must-revalidate
max-age=1, stale-while-revalidate=60, proxy-revalidate
max-age=1, stale-while-revalidate=60, s-maxage=1
```

**实际结果二**：用真正的 ProxyCacheHandler 填充一次响应，等待 1.2 秒后再次 GET：

```text
TestComparisonCacheMustRevalidateHTTP
second response cache=STALE status=200
FAIL: must-revalidate response served stale before successful revalidation
```

**期望行为**：过期后，在成功验证前不能直接返回旧响应。RFC 9111 第 4.2.4 节明确列出这些禁止过期响应的协议指令。[RFC 9111 过期响应规则](https://www.rfc-editor.org/rfc/rfc9111.html#section-4.2.4)

**影响**：价格、资格、配置或其他需要严格新鲜度的数据可能在源站明确要求重新验证时仍被旧值应答。该复现不证明跨用户缓存泄露；它证明的是新鲜度指令未被执行。

**建议修复**：在响应策略中建模 `mustRevalidate`、共享缓存语义和冲突指令优先级；相应情况下禁止直接 STALE。可以先禁用 stale 窗口，或实现同步验证成功后再返回；不要仅保留原响应头，却继续按宽松 stale 策略服务。

**回归要点**：GET/HEAD、本地/Redis 后端、304/200 验证结果、验证失败、多个 Cache-Control 字段行、Age/Date 共同参与计算。没有禁止指令时，合法 stale-while-revalidate 应继续工作。

**修复前的规避方式**：对严格新鲜度路由关闭代理缓存，或让源站暂用 `Cache-Control: no-store`；仅增加 must-revalidate 不足以规避当前实现。

## B04 Bearer 认证方案名被错误地区分大小写

**代码位置**：[`jwtFromRequest`](../../internal/middleware/jwt_verify.go#L114) 和 [`extractAPIKey`](../../internal/middleware/api_key.go)；两者现调用共同的认证方案解析函数。

**触发条件**：客户端提供有效 JWT，但使用 `Authorization: bearer ...` 或 `Authorization: BEARER ...`。

**根因**：提取逻辑采用 `strings.HasPrefix(h, "Bearer ")`，进行大小写敏感比较。HTTP 认证方案名应不区分大小写；token 本身仍然区分大小写。[RFC 9110 认证方案](https://www.rfc-editor.org/rfc/rfc9110.html#section-11.1)

**实际结果**：三个请求使用相同 HMAC 签名、未过期 JWT，只有认证方案名不同：

```text
scheme=Bearer status=0
scheme=bearer status=401
scheme=BEARER status=401
```

这里 `status=0` 是 `AuthenticateJWT` 的成功返回约定，不是 HTTP 响应码 0。API Key 提取的同类问题由源码确认，运行对照测试直接覆盖 JWT。

**影响**：符合协议的客户端或 SDK 请求被误拒绝，表现为认证失败；不是认证绕过。

**建议修复**：先分离 scheme 与 credential，按 `EqualFold` 比较 scheme，并依协议检查分隔与凭据格式；保留 token 原始字节。检查其他认证入口是否重复同样逻辑，不要对完整 Authorization 值统一转小写。

**回归要点**：`Bearer`、`bearer`、`BEARER`；空凭据、非法 scheme、空白处理；JWT 与 API Key 两种 Bearer 提取路径。

**修复前的规避方式**：客户端使用标准拼写 `Bearer `。

## 需要继续确认的状态生命周期

以下保留原始静态审阅的长期运行风险，**不计入上面四类已运行复现的问题**。

后续加固已为规则和正则编译缓存设置固定容量，并将重试预算改为有容量上限、闲置回收和在途请求保护的注册表。回归覆盖配置反复替换、缓存并发碰撞与预算饱和；这证明相关状态的结构性边界，不等于完成长期生产内存曲线测量。下面的进程级 map 描述属于修复前的审阅记录：

[`router/matcher.go`](../../internal/router/matcher.go#L15) 的 `ruleCache`、`regexCache`，以及 [`action/proxy.go`](../../internal/action/proxy.go) 的 `routeRetryBudgets` 是进程级 map。本次全仓引用搜索未见这些 map 的按配置代际淘汰或容量限制。持续创建和删除不同规则/路由后，旧键可能一直驻留。

触发来源主要是配置变更，不能据此断言普通外部请求可以无限创建条目，也没有测出具体内存增长速率。建议用大量不同规则和路由反复发布、删除、触发 GC，再检查存活对象/条目数；若确认持续增长，将缓存绑定配置代际、增加容量上限或在删除路由时回收重试预算。

普通负载均衡池全部不可用时的兜底，与服务图的失败行为不同；灰度池为空时也存在回退。这些已在比较文档中说明，属于需要明确产品合同的策略，未在此直接列为 bug。

## 如何运行本文的复现测试

下面两段源码就是本次 overlay 验证使用的测试，经 gofmt 格式化。第一段使用仓库已有 `proxy_review_fixes_test.go` 中的 `endpointFor` 和 `proxyExecutor` helper；它们会一并参与 `go test` 编译。

在仓库根目录执行下面的 PowerShell，会从本文提取测试到临时目录，以 overlay 方式添加虚拟测试文件，**不改写 `internal` 下的源码或测试文件**。修复前五个测试会失败；当前修复后的工作区已验证全部通过。长期回归还包括上面链接的正式测试文件。

```powershell
$reviewRoot = (Get-Location).Path
$reviewDoc = Get-Content -LiteralPath (Join-Path $reviewRoot 'docs/zh-cn/litegate-comparison-bug-review.md') -Raw -Encoding UTF8
$reviewTemp = Join-Path ([System.IO.Path]::GetTempPath()) ('litegate-review-' + [guid]::NewGuid().ToString('N'))
[System.IO.Directory]::CreateDirectory($reviewTemp) | Out-Null
$reviewReplace = @{}
$reviewUtf8 = New-Object System.Text.UTF8Encoding($false)
foreach ($reviewPackage in @('action', 'middleware')) {
    $reviewPattern = '(?s)<!-- repro:' + $reviewPackage + ' -->\s*```go\r?\n(.*?)\r?\n```'
    $reviewMatch = [regex]::Match($reviewDoc, $reviewPattern)
    if (-not $reviewMatch.Success) { throw "Missing test block: $reviewPackage" }
    $reviewSource = Join-Path $reviewTemp ($reviewPackage + '_test.go')
    [System.IO.File]::WriteAllText($reviewSource, $reviewMatch.Groups[1].Value + "`n", $reviewUtf8)
    $reviewVirtual = Join-Path $reviewRoot ('internal/' + $reviewPackage + '/zz_comparison_audit_test.go')
    if (Test-Path -LiteralPath $reviewVirtual) { throw "Refusing to overlay existing file: $reviewVirtual" }
    $reviewReplace[$reviewVirtual] = $reviewSource
}
$reviewOverlay = Join-Path $reviewTemp 'overlay.json'
$reviewJSON = @{ Replace = $reviewReplace } | ConvertTo-Json -Depth 4
[System.IO.File]::WriteAllText($reviewOverlay, $reviewJSON, $reviewUtf8)
go test -overlay $reviewOverlay ./internal/action ./internal/middleware -run '^TestComparison' -count=1 -v -timeout=60s
if ($LASTEXITCODE -ne 0) { throw "go test exited with code $LASTEXITCODE; review the test failures above." }
```

### Action 复现源码

<!-- repro:action -->

```go
package action

import (
	"github.com/jamesleeon/LiteGate/internal/loader"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type comparisonRT func(*http.Request) (*http.Response, error)

func (f comparisonRT) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestComparisonGRPCNonIdempotentReplay(t *testing.T) {
	ex := proxyExecutor(endpointFor(t, "a", "http://127.0.0.1:18881"), endpointFor(t, "b", "http://127.0.0.1:18882"))
	calls := 0
	ex.MockTransport = comparisonRT(func(r *http.Request) (*http.Response, error) {
		_, _ = io.ReadAll(r.Body)
		calls++ // Models a committed application side effect before reporting UNAVAILABLE.
		h := http.Header{"Content-Type": []string{"application/grpc"}, "Grpc-Status": []string{"14"}}
		return &http.Response{StatusCode: 200, Header: h, Body: io.NopCloser(strings.NewReader("")), ContentLength: 0, Request: r}, nil
	})
	r := httptest.NewRequest("POST", "http://audit.test/orders/Create", strings.NewReader("\x00\x00\x00\x00\x00"))
	r.Header.Set("Content-Type", "application/grpc")
	a := loader.Action{Type: "proxy", ServiceName: "audit", RouteName: "non-idempotent"}
	a.Retry = 1
	w := httptest.NewRecorder()
	err := ex.ExecuteProxy(&Context{W: w, Req: r, Site: "audit.test"}, &a)
	t.Logf("upstream calls=%d, status=%d, grpc-status=%s, err=%v", calls, w.Code, w.Header().Get("Grpc-Status"), err)
	if calls != 1 {
		t.Errorf("non-idempotent call replayed: got %d calls, want 1 without explicit RPC retry policy", calls)
	}
}
```

### Middleware 复现源码

<!-- repro:middleware -->

```go
package middleware

import (
	"bytes"
	"context"
	"errors"
	"github.com/golang-jwt/jwt/v5"
	"github.com/jamesleeon/LiteGate/internal/loader"
	"github.com/rs/zerolog"
	"github.com/rs/zerolog/log"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

type comparisonFailedRedis struct{}

func (comparisonFailedRedis) Do(context.Context, string, ...interface{}) (interface{}, error) {
	return nil, errors.New("audit Redis unavailable")
}
func (comparisonFailedRedis) Close() error { return nil }
func TestComparisonAPIKeyLogDisclosure(t *testing.T) {
	oldLogger := log.Logger
	var buf bytes.Buffer
	log.Logger = zerolog.New(&buf)
	defer func() { log.Logger = oldLogger }()
	sharedRedisMu.Lock()
	old := sharedRedisClient
	sharedRedisClient = comparisonFailedRedis{}
	sharedRedisMu.Unlock()
	defer func() { sharedRedisMu.Lock(); sharedRedisClient = old; sharedRedisMu.Unlock() }()
	const key = "audit-only-not-a-real-secret-0123456789"
	h := APIKeyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(200) }), "audit.test", "audit-log", "header:X-API-Key", map[string]bool{key: true}, nil, 1)
	r := httptest.NewRequest("GET", "/", nil)
	r.Header.Set("X-API-Key", key)
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	t.Logf("status=%d; full synthetic key present in log=%v", w.Code, strings.Contains(buf.String(), key))
	if strings.Contains(buf.String(), key) {
		t.Error("full API key disclosed in Redis fallback log")
	}
}
func TestComparisonBearerSchemeCase(t *testing.T) {
	secret := "audit-only-hmac-secret"
	token, err := jwt.NewWithClaims(jwt.SigningMethodHS256, jwt.MapClaims{"sub": "audit-user", "exp": time.Now().Add(time.Hour).Unix()}).SignedString([]byte(secret))
	if err != nil {
		t.Fatal(err)
	}
	for _, scheme := range []string{"Bearer", "bearer", "BEARER"} {
		r := httptest.NewRequest("GET", "/", nil)
		r.Header.Set("Authorization", scheme+" "+token)
		status, _ := AuthenticateJWT(r, JWTOptions{Secret: secret})
		t.Logf("scheme=%s status=%d", scheme, status)
		if status != 0 {
			t.Errorf("case-insensitive auth scheme %s rejected", scheme)
		}
	}
}
func TestComparisonCacheMustRevalidate(t *testing.T) {
	r := httptest.NewRequest("GET", "http://audit.test/", nil)
	for _, directive := range []string{"must-revalidate", "proxy-revalidate", "s-maxage=1"} {
		h := http.Header{"Cache-Control": []string{"max-age=1, stale-while-revalidate=60, " + directive}}
		ok, ttl, stale, _ := shouldCacheResponse(r, 200, h, loader.Action{ProxyCache: true, ProxyCacheTTL: 120})
		t.Logf("directive=%s cacheable=%v ttl=%s stale=%s", directive, ok, ttl, stale)
		if ok && stale > 0 {
			t.Errorf("stale reuse allowed despite %s", directive)
		}
	}
}

func TestComparisonCacheMustRevalidateHTTP(t *testing.T) {
	SetProxyCacheStorageRoot(t.TempDir())
	ResetProxyCache()
	defer ResetProxyCache()
	var calls atomic.Int32
	h := ProxyCacheHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		w.Header().Set("Cache-Control", "max-age=1, stale-while-revalidate=60, must-revalidate")
		w.Write([]byte("body"))
	}), loader.Action{ProxyCache: true, ProxyCacheTTL: 120})
	request := func() *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", "http://audit.test/cache", nil))
		return w
	}
	request()
	time.Sleep(1200 * time.Millisecond)
	w := request()
	t.Logf("second response cache=%s status=%d", w.Header().Get("X-LiteGate-Cache"), w.Code)
	deadline := time.Now().Add(time.Second)
	for len(proxyCacheRevalidateSlots) != 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	if w.Header().Get("X-LiteGate-Cache") == "STALE" {
		t.Error("must-revalidate response served stale before successful revalidation")
	}
}
```
