# 路由语法参考：可执行示例与错误边界

本文集中列出路径键、分流、改写和加载错误。每个 YAML 块都是独立站点；`check` 通过真实路由器发请求，`expect-error` 要求加载失败且包含指定提示。运行 `go test ./internal/router -run TestCookbookExamples`；运行 `go run ./tools/doccheck` 同时检查文档中的成功与失败示例。

接口中的编码斜杠、标签诊断和 MCP 方法输入还需要各自的入口回归测试；不要把站点 YAML 案例当成这些入口的替代验证。

## 1. 四种路径键

前缀匹配保留路径段边界，精确匹配不接受子路径。`~` 只改变大小写策略，不是正则。

<!-- case: reference-four-path-markers -->
```yaml
site: routes.example.com
/api: {respond: prefix}
~/Admin: {respond: insensitive-prefix}
=/ping: {respond: exact}
~=/OrderPush: {respond: insensitive-exact}
respond: fallback
```

```check
GET http://routes.example.com/api/x       => 200 "prefix"
GET http://routes.example.com/apix        => 200 "fallback"
GET http://routes.example.com/API         => 200 "fallback"
GET http://routes.example.com/ADMIN/x     => 200 "insensitive-prefix"
GET http://routes.example.com/ping        => 200 "exact"
GET http://routes.example.com/Ping        => 200 "fallback"
GET http://routes.example.com/ORDERPUSH   => 200 "insensitive-exact"
GET http://routes.example.com/orderpush/x => 200 "fallback"
```

## 2. 多路径、服务简写与负载均衡

每个分组成员都写完整标记。声明过的裸名称引用服务；地址含 `:`、`.` 或 `/`。单标签主机名要显式写 `proxy:`。路径列表表示多条规则，负载均衡地址列表必须放在 `proxy:` 下。

<!-- case: reference-groups-and-service-shorthand -->
```yaml
site: routes.example.com
services:
  backend: {to: localhost:8080}
=/a, =/b: backend
~/Router, ~/Push:
  service: backend
  strip_prefix: true
/lb:
  proxy: [localhost:8080, localhost:8081]
```

```check
GET http://routes.example.com/a        => 8080 /a
GET http://routes.example.com/b        => 8080 /b
GET http://routes.example.com/ROUTER/x => 8080 /x
GET http://routes.example.com/push/x   => 8080 /x
GET http://routes.example.com/lb       => 8080|8081 /lb
```

## 3. 条件列表、兜底与静态改写

条件与路径取交集；同路径、大小写模式、优先级和来源内，条件规则保持声明顺序，无条件兜底排后。静态改写替换整个路径，保留查询参数，不展开捕获组或变量。

<!-- case: reference-oauth-condition-and-static-rewrite -->
```yaml
site: routes.example.com
services:
  new_oauth: {to: localhost:8080}
  old_oauth: {to: localhost:8081}
=/oauthcallback:
  - match: {query: {state: "~new_*"}}
    rewrite: /new_oauthcallback
    service: new_oauth
  - old_oauth
=/new_oauthcallback, =/authorize: new_oauth
/oauth_portal/:
  service: new_oauth
  strip_prefix: true
```

```check
GET http://routes.example.com/oauthcallback?state=NEW_a&code=1 => 8080 /new_oauthcallback?state=NEW_a&code=1
GET http://routes.example.com/oauthcallback?state=old_a        => 8081 /oauthcallback?state=old_a
GET http://routes.example.com/oauthcallback                    => 8081 /oauthcallback
GET http://routes.example.com/oauthcallback?state=new_a&state=old_a => 8081 /oauthcallback?state=new_a&state=old_a
GET http://routes.example.com/authorize                        => 8080 /authorize
GET http://routes.example.com/oauth_portal/orders              => 8080 /orders
```

## 4. 条件数不决定优先级

下面 POST 规则先写，因此即使后面的规则多一个条件，也先命中它。显式 `priority` 高于自动兜底安排。已有的路径优先级和 YAML 对 Catalog 的来源优先级仍保留。

<!-- case: reference-conditional-order-and-explicit-priority -->
```yaml
site: routes.example.com
=/ordered:
  - respond: fallback
  - match: {method: POST}
    respond: first
  - match: {method: POST, query: {state: "new_*"}}
    respond: second
=/priority:
  - priority: 10
    match: {method: POST}
    respond: conditional
  - priority: 20
    respond: explicit
```

```check
GET  http://routes.example.com/ordered             => 200 "fallback"
POST http://routes.example.com/ordered?state=new_a => 200 "first"
POST http://routes.example.com/priority            => 200 "explicit"
```

## 5. 请求头和查询值的通配与字面值

`*` 匹配任意字符序列；前导 `~` 忽略大小写；列表中的值按“或”匹配。`literal:` 关闭这些语法，包括字面的 `regex:` 前缀。YAML 引号不会关闭通配。重复的同名查询值不会用于分流。

<!-- case: reference-wildcards-and-literal-values -->
```yaml
site: routes.example.com
=/choose:
  - match: {header: {User-Agent: "~*MicroMessenger*"}, query: {state: ["new_*", "~sub_*"]}}
    respond: gray
  - match: {header: {Accept: "literal:*/*"}}
    respond: literal
  - respond: normal
=/literal:
  - match: {query: {q: "literal:~new_*"}}
    respond: exact
  - respond: normal
```

```check
GET http://routes.example.com/choose?state=new_a User-Agent: MicroMessenger/1 => 200 "gray"
GET http://routes.example.com/choose?state=SUB_a User-Agent: MICROMESSENGER/1 => 200 "gray"
GET http://routes.example.com/choose?state=NEW_a User-Agent: MicroMessenger/1 => 200 "normal"
GET http://routes.example.com/choose Accept: */*       => 200 "literal"
GET http://routes.example.com/choose Accept: text/html => 200 "normal"
GET http://routes.example.com/literal?q=~new_*         => 200 "exact"
GET http://routes.example.com/literal?q=NEW_a          => 200 "normal"
```

## 6. 命名条件与忽略大小写的路径列表

`path_ignore_case` 需要 `path`，支持精确路径、列表和通配路径。列表会编译成正则，因此不具有原生精确路径的优先级；仅需多个原生路径时优先用分组路径键。前缀使用 `path_prefix_ignore_case` 或 `~/`。

<!-- case: reference-named-path-lists-ignore-case -->
```yaml
site: routes.example.com
matchers:
  endpoints: {path: [/alpha, /beta], path_ignore_case: true}
routes:
  - match: ["@endpoints", {method: POST}]
    respond: selected
respond: {status: 404, body: miss}
```

```check
POST http://routes.example.com/ALPHA   => 200 "selected"
POST http://routes.example.com/Beta    => 200 "selected"
GET  http://routes.example.com/ALPHA   => 404 "miss"
POST http://routes.example.com/alpha/x => 404 "miss"
```

## 7. 分组路径复用片段

同一路径组展开为独立路由，保留片段引用的行为。显式 `name` 会追加 `__path_N` 后缀。

<!-- case: reference-grouped-snippet-policy -->
```yaml
site: routes.example.com
snippets:
  common:
    response_headers: {X-Policy: shared}
=/one, =/two:
  name: endpoint
  import: common
  proxy: localhost:8080
```

```check
GET http://routes.example.com/one => 8080 /one; X-Policy: shared
GET http://routes.example.com/two => 8080 /two; X-Policy: shared
```

## 8. 解码后的路径与编码斜杠限制

路径键、`match.path`、`prefix`、路径列表和静态 rewrite 都不接受 `%`，写解码后的值。匹配时 `%2F` 等同于 `/`。但 rewrite 输出 `/` 并不等于发送 `%2F`：当前静态及正则路径改写会清除 `RawPath`，不能表达上游必须区分的编码斜杠；依赖此语义的接口应避免路径改写。这不是两种 rewrite 写法之间的替换技巧。

<!-- case: reference-decoded-match-and-rewrite-paths -->
```yaml
site: routes.example.com
=/a b:
  rewrite: /new path
  proxy: localhost:8080
=/a/b:
  rewrite: /new/path
  proxy: localhost:8080
```

```check
GET http://routes.example.com/a%20b?x=1 => 8080 /new%20path?x=1
GET http://routes.example.com/a%2Fb     => 8080 /new/path
```

## 9. 站点 transport 引用

共享服务也可引用站点 transport：共享文件仍检查服务设置，只将 transport 引用延后到站点合并后检查。每个继承该服务的站点必须提供对应定义，或用本地同名服务覆盖它。这里用完整站点演示相同的引用校验。

<!-- case: reference-site-transport-reference -->
```yaml
site: routes.example.com
transports:
  plain: {tls: {enabled: false}}
services:
  backend:
    to: localhost:8080
    lb: {servers_transport: plain}
=/transport: backend
```

```check
GET http://routes.example.com/transport => 8080 /transport
```

## 10. 必须报错的写法

下列每项都是独立文件。报错描述使用稳定的英文片段，防止配置被意外放行。

### 标准方法必须大写

<!-- expect-error: uppercase -->
```yaml
site: routes.example.com
=/x: {match: {method: get}, respond: ok}
```

### 命名条件也校验方法

<!-- expect-error: uppercase -->
```yaml
site: routes.example.com
matchers: {bad: {method: post}}
=/x: {match: "@bad", respond: ok}
```

### 表达式中的方法

<!-- expect-error: uppercase -->
```yaml
site: routes.example.com
=/x: {match: {rule: 'Method("get")'}, respond: ok}
```

### 重试方法也必须大写

<!-- expect-error: uppercase -->
```yaml
site: routes.example.com
services:
  backend: {to: localhost:8080, retry: {attempts: 1, methods: [get]}}
=/x: backend
```

### 未知服务名不是主机名

<!-- expect-error: unknown service -->
```yaml
site: routes.example.com
services: {backend: {to: localhost:8080}}
=/x: backned
```

### 负载均衡列表放在 proxy 下

<!-- expect-error: load balancing use proxy: [a, b] -->
```yaml
site: routes.example.com
/api: [localhost:8080, localhost:8081]
```

### 请求头正则必须有效

<!-- expect-error: invalid regular expression -->
```yaml
site: routes.example.com
=/x: {match: {header: {X-A: "regex:("}}, respond: ok}
```

### 查询列表的正则也检查

<!-- expect-error: invalid regular expression -->
```yaml
site: routes.example.com
=/x: {match: {query: {state: [ok, "regex:("]}}, respond: ok}
```

### 静态改写不接受捕获组

<!-- expect-error: use rewrite.path -->
```yaml
site: routes.example.com
=/x: {rewrite: "/new/$1", respond: ok}
```

### 静态改写不接受变量

<!-- expect-error: use rewrite.path -->
```yaml
site: routes.example.com
=/x: {rewrite: "/new/{query.id}", respond: ok}
```

### 空改写不是有效操作

<!-- expect-error: at least one path or query operation -->
```yaml
site: routes.example.com
=/x: {rewrite: {}, respond: ok}
```

### 正则改写的表达式必须有效

<!-- expect-error: invalid rewrite pattern -->
```yaml
site: routes.example.com
=/x: {rewrite: {path: {pattern: "[", target: /new}}, respond: ok}
```

### 精确路径的大小写冲突

<!-- expect-error: duplicate normalized match -->
```yaml
site: routes.example.com
=/OrderPush: localhost:8080
~=/orderpush: localhost:8081
```

### 前缀的大小写冲突

<!-- expect-error: duplicate normalized match -->
```yaml
site: routes.example.com
/GoApi: localhost:8080
~/goapi: localhost:8081
```

### 精确路径开关不能用于前缀

<!-- expect-error: path_ignore_case requires path -->
```yaml
site: routes.example.com
routes:
  - match: {prefix: /api, path_ignore_case: true}
    respond: ok
```

### 路径键下不能再声明路径

<!-- expect-error: cannot also specify path or prefix -->
```yaml
site: routes.example.com
=/x:
  match: {path: [/a, /b]}
  respond: ok
```

### 路径键不接受百分号编码

<!-- expect-error: decoded paths -->
```yaml
site: routes.example.com
=/a%20b: localhost:8080
```

### 精确路径字段同样检查

<!-- expect-error: decoded paths -->
```yaml
site: routes.example.com
routes: [{match: {path: /a%20b}, respond: ok}]
```

### 前缀字段同样检查

<!-- expect-error: decoded paths -->
```yaml
site: routes.example.com
routes: [{match: {prefix: /a%20b}, respond: ok}]
```

### 路径列表编译前检查

<!-- expect-error: decoded paths -->
```yaml
site: routes.example.com
routes: [{match: {path: [/a%20b, /c]}, respond: ok}]
```

### 静态改写不接受百分号编码

<!-- expect-error: decoded path -->
```yaml
site: routes.example.com
=/x: {rewrite: /a%20b, respond: ok}
```

### 静态改写不能表达编码斜杠

<!-- expect-error: encoded slashes cannot be represented -->
```yaml
site: routes.example.com
=/x: {rewrite: /a%2Fb, respond: ok}
```

### 路径分组不能有空成员

<!-- expect-error: each grouped route key must start -->
```yaml
site: routes.example.com
=/a,: localhost:8080
```

### 分组也检查重复路径

<!-- expect-error: duplicate normalized match -->
```yaml
site: routes.example.com
=/a, =/a: localhost:8080
```

### 规则列表不能为空

<!-- expect-error: route list must not be empty -->
```yaml
site: routes.example.com
=/x: []
```

### 站点必须定义所引用 transport

<!-- expect-error: unknown servers transport -->
```yaml
site: routes.example.com
services:
  backend:
    to: localhost:8080
    lb: {servers_transport: missing}
=/x: backend
```

### 缺失命名条件

<!-- expect-error: undefined matcher reference -->
```yaml
site: routes.example.com
=/x: {match: "@missing", respond: ok}
```

## 11. 兼容性和其他入口

- 条件路由不按条件数量排序；需要改变先后顺序时使用声明顺序或显式 `priority`。
- 同条件的大小写敏感/不敏感路径冲突时拒绝加载；两条都区分大小写的路径变体可以并存。
- 路径中的逗号是分组分隔符。字面逗号请写在 `routes` 的 `match.path` 中。
- 标准 HTTP 方法必须大写，自定义方法保留大小写；标签 `match.methods`、`retry.methods`、直接代理 `retry_methods`、诊断接口和 MCP `lookup_route` 都遵循这一规则。
- v2、旧 YAML 的路径字段都拒绝百分号；这是加载校验，不是自动解码转换。
- `regex:` 原义保留；字面 `*`、前导 `~` 或 `regex:` 用 `literal:`。这些通配和逗号语义变化已列入仓库 CHANGELOG。

继续查阅：[配置概念](../03-configuration/site-yaml-v2-concepts.md)、[路径案例](02-paths.md)、[命名条件](06-matchers.md)、[常见错误](04-pitfalls.md)。
