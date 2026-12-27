# 路由写法参考：路径键与匹配条件

本页集中说明 v2 站点文件中「请求怎么匹配到路由」的全部写法：路径键的四种标记、路径键下能写什么、附加条件、条件值的通配语法、匹配顺序和静态改写。

本页的每个 YAML 例子都由自动化测试执行（`internal/router/cookbook_test.go`）：`=>` 左边是请求，右边是结果。`8080 /path` 表示请求到达 8080 后端，后端收到的路径是 `/path`；`200 "ok"` 表示网关直接返回 200 和 `ok`。

想看场景案例，请到 [Cookbook](../cookbook/README.md)；想看全部字段，请到 [站点配置参考](site-config.md)。

---

## 一页速查

```text
路径键（站点文件顶层，以 / 开头）
  /path          前缀匹配，按路径段边界，区分大小写
  ~/path         前缀匹配，忽略大小写
  =/path         精确匹配，区分大小写
  ~=/path        精确匹配，忽略大小写
  =/a, =/b, /c   多个路径共用同一份配置，每项都要写自己的标记

路径键的值
  地址字符串      /api: localhost:8080              代理到该地址
  服务名          /api: orders                      引用 services 中的同名服务
  映射            /api: {proxy: ..., strip_prefix: true}
  规则列表        /api: [{match: {...}, proxy: ...}, ..., 兜底]

match 附加条件（与路径取「并且」）
  method   GET / [POST, PUT]，标准方法必须大写
  header   {X-Gray: canary}，请求头名不区分大小写
  query    {state: "new_*"}，参数名区分大小写
  rule     表达式，如 ClientIP(`10.0.0.0/8`)

条件值写法（header / query）
  abc           精确匹配
  new_*         * 通配任意字符，区分大小写
  ~new_*        前导 ~ 忽略大小写
  literal:*/*   字面值，* 和 ~ 不再有特殊含义
  regex:^\d+$   正则
  [a, b_*]      列表，任意一项匹配即可

改写
  rewrite: /new_path      整条路径替换为固定值，保留查询串
  rewrite: {path: ...}    正则改写，见 rewrite.md
```

---

## 1. 和 nginx location 对照

从 nginx 迁移时可以按下表对应：

| nginx | LiteGate | 说明 |
|---|---|---|
| `location /api/ { ... }` | `/api: ...` | 前缀。LiteGate 按路径段匹配，`/api` 匹配 `/api` 和 `/api/x`，不匹配 `/apix` |
| `location ~* ^/goapi { ... }` | `~/goapi: ...` | 忽略大小写的前缀 |
| `location = /health { ... }` | `=/health: ...` | 精确路径 |
| （无直接对应） | `~=/OrderPush: ...` | 忽略大小写的精确路径 |
| `location / { ... }` | 顶层 `proxy:` / `spa:` 等 | 站点兜底，所有路径键都没命中时使用 |
| `location ~ \.php$ { ... }` | `routes` 中 `match: {path: "*.php"}` | 通配路径，见 [第 6 节](#6-匹配顺序) |
| `if ($arg_state ~ ^new_) { ... }` | 路径键下的规则列表 + `match.query` | 见 [第 4 节](#4-附加匹配条件-match) |

两者的一个重要区别：nginx 的正则 location 按书写顺序匹配；LiteGate 先按「精确 > 条件 > 长前缀 > 短前缀」排序，只有同一路径下的条件路由才保持书写顺序，详见 [第 6 节](#6-匹配顺序)。

---

## 2. 路径键的四种标记

<!-- case: path-markers -->
```yaml
site: example.com
/api: localhost:8080
~/goapi: localhost:8081
=/health:
  respond: ok
~=/OrderPush: localhost:8082
proxy: localhost:8083
```

```check
GET http://example.com/api/users     => 8080 /api/users
GET http://example.com/apix          => 8083 /apix
GET http://example.com/GoApi/v1      => 8081 /GoApi/v1
GET http://example.com/health        => 200 "ok"
GET http://example.com/health/deep   => 8083 /health/deep
GET http://example.com/orderpush     => 8082 /orderpush
GET http://example.com/ORDERPUSH/x   => 8083 /ORDERPUSH/x
```

- `/api` 不匹配 `/apix`：前缀按路径段边界判断。
- `=/health` 只匹配 `/health` 本身，`/health/deep` 落到站点兜底。
- `~=/OrderPush` 匹配 `/orderpush`、`/ORDERPUSH` 等大小写变体，但仍然是精确匹配。

**路径要写解码后的形式。** 网关用解码后的请求路径匹配，所以路径键不接受 `%`：写 `=/a b`，不要写 `=/a%20b`。

<!-- expect-error: match paths must use decoded paths -->
```yaml
site: example.com
=/a%20b: localhost:8080
```

**大小写冲突。** 两条路由的附加条件相同、路径只差大小写，且至少一条忽略大小写时，会报 `duplicate normalized match`，因为同一个请求会同时命中两条。两条都区分大小写时可以并存（例如 `=/OrderPush` 和 `=/orderpush`）。

<!-- expect-error: duplicate normalized match -->
```yaml
site: example.com
=/OrderPush: localhost:8080
~=/orderpush: localhost:8081
```

**精确路径不能去前缀。** `strip_prefix: true` 只对前缀匹配有意义，写在 `=/path` 下会报错：

<!-- expect-error: true requires a prefix match -->
```yaml
site: example.com
=/callback:
  proxy: localhost:8080
  strip_prefix: true
```

---

## 3. 路径键的值

路径键下可以写三种值：一个字符串、一个映射，或一个规则列表。

<!-- case: path-values -->
```yaml
site: example.com
services:
  orders: {to: localhost:8080}

/orders: orders
/legacy: localhost:8081
/admin:
  proxy: localhost:8082
  strip_prefix: true
=/callback:
  - match: {query: {state: "new_*"}}
    proxy: localhost:8083
  - orders
```

```check
GET http://example.com/orders/1               => 8080 /orders/1
GET http://example.com/legacy                 => 8081 /legacy
GET http://example.com/admin/users            => 8082 /users
GET http://example.com/callback?state=new_1   => 8083 /callback?state=new_1
GET http://example.com/callback?state=old     => 8080 /callback?state=old
```

### 3.1 字符串：服务名还是地址

字符串按以下顺序解析：

1. 与 `services` 中某个服务同名 → 引用该服务（等价于 `service: orders`）。
2. 含有 `:`、`.` 或 `/` → 当作代理地址（等价于 `proxy: localhost:8081`）。
3. 都不是 → 报错 `unknown service`。

第 3 条可以拦住拼写错误：服务名写错时不会被当成主机名，运行时才去解析 DNS。

<!-- expect-error: unknown service -->
```yaml
site: example.com
services:
  orders: {to: localhost:8080}
/orders: ordres
```

确实要代理到一个不带点、不带端口的主机名时，写成显式的 `proxy:`，例如 `/api: {proxy: backend}`。显式的 `proxy:` 永远表示地址，即使恰好有同名服务。

`sites/_shared.yaml` 中定义的 `services` 也参与第 1 步解析；站点内同名的服务优先。

### 3.2 映射：完整的路由

映射就是一条完整路由：一个动作（`proxy`、`service`、`respond`、`serve`、`spa`、`redirect` 等）加上治理配置（`strip_prefix`、`use`、`cors`、`rate_limit`、`rewrite` 等）。

### 3.3 规则列表：同一路径按条件分流

列表中每一项是一条路由，可以是映射，也可以是 3.1 的字符串。通常前面几项带 `match` 条件，最后一项不带条件作为兜底。

列表里**只有字符串**时会报错，因为这样写出来的是几条条件完全相同的路由。要做负载均衡，请写 `proxy: [a, b]`：

<!-- expect-error: for load balancing use proxy: [a, b] -->
```yaml
site: example.com
/api: [localhost:8080, localhost:8081]
```

<!-- case: load-balance -->
```yaml
site: example.com
/api:
  proxy: [localhost:8080, localhost:8081]
```

```check
GET http://example.com/api/x   => 8080|8081 /api/x
```

---

## 3.4 多个路径共用一份配置

用逗号把多个完整的路径键写在一起，每一项都必须带自己的标记（`/`、`~/`、`=/`、`~=/`）：

<!-- case: grouped-paths -->
```yaml
site: example.com
services:
  new_oauth: {to: localhost:8080}
  old_oauth: {to: localhost:8081}

=/authorize, =/token, =/new_callback: new_oauth
=/oauth, ~=/OrderPush, /legacy: old_oauth
```

```check
GET http://example.com/token          => 8080 /token
GET http://example.com/new_callback   => 8080 /new_callback
GET http://example.com/orderpush      => 8081 /orderpush
GET http://example.com/legacy/a       => 8081 /legacy/a
GET http://example.com/token/x        => 404
```

- 编译时每个路径生成一条独立路由，各自保留原本的匹配优先级，不会合并成一个正则。
- 值是规则列表时，整个列表会在每个路径下各展开一份。
- 写了 `name` 的路由会追加 `__path_1`、`__path_2` 等后缀，保证名称唯一。
- 逗号是分隔符。路径本身含逗号时，请改用 `routes` 下的 `match.path`。
- 分组中每一项两侧的空白会被忽略；单独一个带引号的路径键会保留末尾空格。路径确实需要末尾空格时，使用独立路径键或 `routes` 下的 `match.path`。

漏写标记会报错：

<!-- expect-error: each grouped route key must start with -->
```yaml
site: example.com
=/a, b: localhost:8080
```

---

## 4. 附加匹配条件 match

路径键下的路由可以写 `match`，条件与路径取「并且」。不同字段之间是「并且」，同一字段的列表内部是「或者」。

| 字段 | 写法 | 说明 |
|---|---|---|
| `method` | `GET`、`[POST, PUT]` | 区分大小写。标准方法（GET、POST 等）必须大写，写成 `get` 会直接报错 |
| `header` | `{X-Gray: canary}` | 请求头名不区分大小写；值的写法见 [第 5 节](#5-条件值的写法) |
| `query` | `{state: "new_*"}` | 参数名区分大小写；同名参数出现多次时不匹配 |
| `rule` | `` "ClientIP(`10.0.0.0/8`)" `` | 表达式，可与其他字段同时使用 |
| `"@名字"` | `match: "@canary"` | 引用 `matchers` 中的命名条件，见 [命名条件](../cookbook/06-matchers.md) |

<!-- case: path-conditions -->
```yaml
site: example.com
/api:
  - match: {header: {X-Gray: canary}}
    proxy: localhost:8081
  - match: {method: [POST, PUT, DELETE]}
    proxy: localhost:8082
  - proxy: localhost:8080
```

```check
GET  http://example.com/api/x X-Gray: canary   => 8081 /api/x
POST http://example.com/api/x                  => 8082 /api/x
POST http://example.com/api/x X-Gray: canary   => 8081 /api/x
GET  http://example.com/api/x                  => 8080 /api/x
```

带 `X-Gray: canary` 的 POST 请求同时满足前两条，按书写顺序命中第一条。

路径已经由路径键决定，`match` 里不能再写 `path` 或 `prefix`（通过 `"@名字"` 引入的也不行）。需要路径以外的组合时，改用 `routes` 列表：

<!-- expect-error: path-key routes cannot also specify path or prefix -->
```yaml
site: example.com
/api:
  match: {path: /api/v1}
  proxy: localhost:8080
```

标准方法写成小写会报错，并提示正确的大写形式：

<!-- expect-error: must use uppercase -->
```yaml
site: example.com
/api:
  - match: {method: post}
    proxy: localhost:8081
  - proxy: localhost:8080
```

---

## 5. 条件值的写法

`match.header` 和 `match.query` 的值使用同一套语法：

| 写法 | 含义 | 例子 |
|---|---|---|
| `abc` | 精确匹配 | `state: abc` |
| `new_*` | `*` 匹配任意字符序列，区分大小写 | `state: "new_*"` |
| `~new_*` | 前导 `~` 表示忽略大小写 | `state: "~new_*"` |
| `literal:...` | 字面值，`*`、前导 `~`、`regex:` 都不再特殊 | `Accept: "literal:*/*"` |
| `regex:...` | 正则表达式，写错会在加载时报错 | `v: "regex:^[0-9]+$"` |
| `[a, b_*]` | 列表，任意一项匹配即可 | `X-Gray-Tag: [staging, "test_*"]` |

<!-- case: value-syntax -->
```yaml
site: example.com
=/callback:
  - match: {query: {state: "new_*"}}
    proxy: localhost:8081
  - match: {query: {state: "~beta_*"}}
    proxy: localhost:8082
  - match: {header: {X-Token: "literal:*"}}
    proxy: localhost:8083
  - match: {query: {v: "regex:^[0-9]+$"}}
    proxy: localhost:8084
  - match: {header: {X-Gray-Tag: [staging, "test_*"]}}
    proxy: localhost:8085
  - proxy: localhost:8080
```

```check
GET http://example.com/callback?state=new_a              => 8081
GET http://example.com/callback?state=NEW_a              => 8080
GET http://example.com/callback?state=BETA_x             => 8082
GET http://example.com/callback X-Token: *               => 8083
GET http://example.com/callback X-Token: abc             => 8080
GET http://example.com/callback?v=42                     => 8084
GET http://example.com/callback?v=4a                     => 8080
GET http://example.com/callback X-Gray-Tag: test_1       => 8085
GET http://example.com/callback?state=new_a&state=new_b  => 8080
```

注意事项：

- **YAML 引号不会关闭通配。** `"new_*"` 和 `new_*` 含义相同。要匹配字面的 `*`，必须写 `literal:`。
- **含 `*` 的值建议加引号。** `*` 在 YAML 中有特殊含义，以 `*` 开头的值不加引号会解析失败。
- **请求头条件要求该字段存在。** `X-Tenant: "*"` 不匹配缺失的请求头；字段存在但值为空时，可以匹配 `*`、空字面值或接受空字符串的正则。
- **同名参数出现多次时不匹配。** 例如 `?state=new_a&state=new_b`，网关无法确定后端会取哪一个值，因此不按它选路。
- 旧版本中 `*`、`~` 是精确匹配的普通字符。升级后，依赖它们精确匹配的配置需要改成 `literal:`。

无效的正则在加载时报错，不会变成一条永远不匹配的路由：

<!-- expect-error: invalid regular expression -->
```yaml
site: example.com
/api:
  - match: {header: {X-A: "regex:("}}
    proxy: localhost:8081
  - proxy: localhost:8080
```

---

## 6. 匹配顺序

网关先把站点的所有路由排好序，再逐条检查，命中第一条就停止。排序规则：

| 顺序 | 路由类型 | 例子 |
|---|---|---|
| 1 | 显式 `priority` 更高的路由 | `priority: 100` |
| 2 | 精确路径，长的优先 | `=/login`、`~=/OrderPush` |
| 3 | 没有路径的条件路由（包括带 `*` 的路径列表） | `match: {path: "*.php"}`、`match: "@blocked"` |
| 4 | 前缀路由，长的优先 | `/api/v2` 先于 `/api` |
| 5 | 站点兜底 | 顶层的 `proxy`、`spa`，或 `/` 路径键 |

**`/` 路由与 `priority`**：`/` 前缀默认是兜底，排在所有其他路由之后。只有**带条件**（header、method、rule 等）且 `priority` 大于 0 的 `/` 路由才按 `priority` 参与排序，适合全站灰度；不带条件的 `/` 设置 `priority` 也仍是兜底，否则会盖住整个站点。由 Kubernetes Ingress / Gateway 资源生成的 `/` 路由始终是兜底。

<!-- case: root-priority -->
```yaml
site: example.com
routes:
  - match: {prefix: /, header: {X-Gray: "1"}}
    priority: 100
    proxy: localhost:8081
/api:
  match: {method: GET}
  proxy: localhost:8080
proxy: localhost:8082
```

```check
GET  http://example.com/api/x X-Gray: 1   => 8081 /api/x
GET  http://example.com/api/x             => 8080 /api/x
POST http://example.com/api/x             => 8082 /api/x
GET  http://example.com/other             => 8082 /other
```

**HEAD 请求**：先找接受 HEAD 的非兜底路由，没有时按 GET 再找一遍，最后才用站点兜底。因此只写了 `method: GET` 的 `/api` 也会处理 `HEAD /api/x`，上游收到的方法仍是 HEAD。

**同一路径内部**（路径、大小写模式、优先级都相同）：

- 带条件的路由**保持书写顺序**；
- 不带条件的路由自动移到最后，作为兜底。

所以兜底写在列表的哪个位置都可以，但条件路由之间的先后由你决定。网关不会推断「哪组条件更具体」，条件之间有重叠时，把想优先的那条写在前面，或者给它设置 `priority`。

<!-- case: written-order -->
```yaml
site: example.com
routes:
  - match: {prefix: /api, rule: "ClientIP(`10.0.0.0/8`)"}
    proxy: localhost:8081
  - match: {prefix: /api, header: {X-A: "1"}, query: {b: "1"}}
    proxy: localhost:8082
/api: localhost:8080
```

```check
GET http://example.com/api?b=1 from 10.1.2.3 X-A: 1   => 8081
GET http://example.com/api?b=1 X-A: 1                 => 8082
GET http://example.com/api from 10.1.2.3              => 8081
GET http://example.com/api                            => 8080
```

第一个请求两条条件都满足。第二条的条件虽然更多，但按书写顺序第一条先命中。

同一服务的路由同时来自站点文件和服务发现（Consul、Docker 标签等）时，站点文件中的路由先于服务发现的路由，包括站点文件中的兜底路由。

---

## 7. 静态改写 rewrite

`rewrite: /new_path` 把整条请求路径替换成固定值，原样保留查询串。它不做正则匹配，也不展开变量。

最常见的用法是在同一个回调地址上，按参数把部分请求改发给新服务的新路径：

<!-- case: static-rewrite -->
```yaml
site: example.com
=/callback:
  - match: {query: {state: "new_*"}}
    rewrite: /new_callback
    proxy: localhost:8081
  - proxy: localhost:8080
```

```check
GET http://example.com/callback?state=new_1&code=x   => 8081 /new_callback?state=new_1&code=x
GET http://example.com/callback?state=old&code=x     => 8080 /callback?state=old&code=x
```

`rewrite` 只改写发给上游的路径，**不会**重新匹配其他路由，也不能用来切换后端。要换后端，就像上例那样写两条路由。

静态改写的值有两条限制：

- 不能包含 `$` 或 `{`。需要捕获组或变量时，改用 `rewrite.path`，见 [Rewrite](rewrite.md)。
- 不能包含 `%`，要写解码后的路径（例如 `/a b`），网关转发时会正确编码。

<!-- expect-error: static rewrite cannot contain $ or { -->
```yaml
site: example.com
/old:
  rewrite: /new/$1
  proxy: localhost:8080
```

---

## 8. 大小写规则汇总

| 对象 | 是否区分大小写 | 想要相反行为时 |
|---|---|---|
| 路径（`/path`、`=/path`） | 区分 | 改用 `~/path`、`~=/path` |
| HTTP 方法 | 区分，标准方法必须大写 | 不能关闭；写错大小写会在加载时报错 |
| 请求头名 | 不区分 | — |
| 请求头值、查询参数值 | 区分 | 值前加 `~` |
| 查询参数名 | 区分 | — |

---

## 9. 跨站点共享服务

`sites/_shared.yaml` 中定义的 `services` 会作为每个站点的默认服务，可以直接用服务名引用：

```text
# sites/_shared.yaml
services:
  old_oauth: {to: 10.0.0.5:9091}
matchers:
  wechat: {header: {User-Agent: "~*MicroMessenger*"}}

# sites/oauth.yaml
site: oauth.example.com
=/oauth, =/OrderPush: old_oauth
```

- 站点内定义了同名服务时，站点内的优先。
- 共享服务可以引用站点内定义的 `transports`，合并进站点后才检查是否存在。
- `_shared.yaml` 只接受 `services`、`matchers`、`snippets` 三个字段，本身不会被编译成站点。

---

## 10. 常见报错对照

| 报错片段 | 原因 | 改法 |
|---|---|---|
| `duplicate normalized match` | 两条路由会被同一个请求同时命中 | 合并它们，或加不同的 `match` 条件 |
| `unknown service` | 路径键的值不是已声明的服务，也不像地址 | 检查服务名拼写；主机名请写 `proxy:` |
| `for load balancing use proxy: [a, b]` | 路径键下写了只有地址的列表 | 改成 `proxy: [a, b]` |
| `path-key routes cannot also specify path or prefix` | 路径键下的 `match` 里又写了路径 | 删掉 `match.path`，或改用 `routes` |
| `each grouped path must start with` | 逗号分隔的某一项缺少路径标记 | 每一项都写 `/`、`~/`、`=/` 或 `~=/` |
| `route list must not be empty` | 路径键的值是空列表 | 至少写一条路由 |
| `must use uppercase` | 标准 HTTP 方法写成了小写 | `get` 改成 `GET` |
| `match paths must use decoded paths` | 路径键、path、前缀或路径列表含 `%` | 写解码后的匹配路径 |
| `static rewrite cannot contain $ or {` | 静态改写里用了变量或捕获组 | 改用 `rewrite.path` |
| `invalid regular expression` | `regex:` 后面的正则写错 | 修正正则 |
| `true requires a prefix match` | 精确路径下写了 `strip_prefix: true` | 改用前缀路径键，或去掉 `strip_prefix` |

更多加载报错见 [常见错误与报错对照](../cookbook/04-pitfalls.md)。

---

## 11. 调试：请求到底命中了哪条路由

- `litegate -t -config config.yaml`：不重启，检查全部站点文件能否加载。
- `litegate test --config config.yaml cases.yaml`：用写好的请求用例检查命中的路由和候选实例，见[路由用例测试](config-tests.md)。
- 状态看板的路由诊断接口 `/api/routing/explain?host=example.com&method=GET&path=/callback`：逐条显示请求经过了哪些路由、为什么没命中。
- MCP 工具 `lookup_route`：让 AI 助手查询某个请求会命中哪条路由。

排序规则的背景说明见 [路由优先级解析](../02-concepts/routing-priority.md)。
