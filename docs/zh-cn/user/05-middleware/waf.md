# WAF (Web 应用防火墙)

LiteGate 内置了一个高性能、轻量级 **Web 应用防火墙(WAF)**，在边缘层检查请求，在恶意流量到达后端之前拦截常见攻击。它既可以直接配置在路由（或站点默认配置）上，也可以作为内置命名中间件（`type: waf`）在多条路由间复用。

---

## 1. 检测的攻击模式

WAF 默认扫描并可拦截以下模式：

- **SQL 注入 (SQLi)**：`UNION SELECT`、数字/字符串恒等条件、`SLEEP()`/`PG_SLEEP()`/`WAITFOR DELAY`、堆叠查询、内联注释拆分（如 `UN/**/ION`）等。
- **跨站脚本 (XSS)**：`<script>`/`<svg>` 等危险标签、`onerror=`/`srcdoc=` 事件处理器、`javascript:` 伪协议与执行 sink。
- **路径穿越与敏感文件探测**：`../`、`..\\`、双重 URL 编码穿越、空字节混淆，以及 `/etc/passwd`、`.git/config`、`WEB-INF/web.xml` 等探测。
- **OS 命令注入**：Shell 命令链（`&&`、`||`、`$(...)`、反引号）及常见系统二进制执行。
- **SSTI / JNDI (Log4Shell)**：`${jndi:ldap://...}` 与常见模板注入链（`__class__`、`__subclasses__` 等）。
- **XXE**：`<!ENTITY ... SYSTEM/PUBLIC>` 与内部 DTD 声明。
- **SSRF**：云元数据地址（`169.254.169.254` 等）与 `gopher://`、`file://` 等危险协议。

检测引擎默认检查 Query（按参数拆分校验，避免 `&` 分隔符误报）、Path、`RawPath`、`User-Agent`、`Referer`；支持按需开启 **Cookie**、**额外请求头** 与 **有界请求体（Body）** 检查，并支持多轮 URL 容错解码（默认最多 2 轮）。

---

## 2. 配置

### 2.1 路由内联配置

```yaml
site: example.com
routes:
  - name: app
    match:
      path_prefix: /
    waf:
      enabled: true
      block_mode: true # true = 拦截并返回 reject_status (默认 403); false = 审计模式
      sensitivity: medium # low | medium | high
      inspect_body: true
      max_body_size: 65536
      inspect_cookies: true
      anomaly_threshold: 0 # 0 = 命中即处理; >0 = 累计异常分达到阈值后阻断
      exempt_ips:
        - "10.0.0.0/8"
      exclude_paths:
        - "/webhook/*"
      exclude_params:
        - "redirect_uri"
      disabled_rules:
        - "sqli-comment"
      report_to_scan_protection: true
    proxy:
      - "localhost:8080"
```

### 2.2 作为命名中间件复用

```yaml
site: api.example.com
middlewares:
  api-waf:
    type: waf
    config:
      enabled: true
      block_mode: true
      sensitivity: high
      inspect_body: true
      max_body_size: 32768
      exclude_params: "state,redirect_uri"
      report_to_scan_protection: true
routes:
  - name: api
    match:
      path_prefix: /api
    use:
      - api-waf
    proxy:
      - "localhost:8080"
```

### 2.3 配置字段说明

| 字段 | 类型 | 默认值 | 作用 |
| --- | --- | --- | --- |
| `enabled` | bool | `false`（命名中间件为 `true`） | 开启 WAF。 |
| `block_mode` | bool | `false` | `true` 拦截命中请求；`false` 为审计模式（仅记录日志/指标）。 |
| `sensitivity` | string | `medium` | 检测强度：`low`、`medium`、`high`。 |
| `inspect_body` | bool | `false` | 开启有界请求体检查（仅扫描匹配的文本/JSON/Form/XML 类型，读取后流式回放给上游）。 |
| `max_body_size` | int64 | `65536` | 单次扫描请求体的最大字节数（有效范围 `0`–`10485760`，即 10 MiB；`0` 表示使用默认值）；超出扫描上限的请求体仅扫描前缀并保留原始流不截断转发（且不触发 `body` 目标 `allow` 规则）。 |
| `body_content_types` | []string | JSON/Form/XML/Text/GraphQL | 允许触发 Body 检查的 `Content-Type` 列表（支持 `text/*` 通配）。 |
| `inspect_cookies` | bool | `false` | 检查 `Cookie` 请求头（受 `exclude_params` 豁免）。 |
| `inspect_headers` | []string | 空 | 除 `User-Agent`、`Referer` 外额外检查的请求头名称列表。 |
| `max_decode_depth` | int | `2` | URL 多轮解码上限（1–4）。 |
| `disabled_rules` | []string | 空 | 按规则 ID 或分类关闭规则（如 `sqli-comment`、`ssrf`）。 |
| `rule_actions` | map[string]string | 空 | 为规则 ID 或分类单独设置动作：`block`、`log`、`off`。 |
| `anomaly_threshold` | int | `0` | 异常评分阈值；`0` 表示命中阻断规则即刻拦截，`>0` 则跨字段累计得分达到阈值再拦截。 |
| `custom_rules` | []object | 空 | 自定义规则（`id`、`targets`、`pattern`/`contains`、`action`: `block`/`log`/`allow`、`score`）；`pattern` 默认大小写不敏感（可通过 `(?-i)` 开启精确匹配），`action: allow` 必须显式指定 `targets`。 |
| `exempt_ips` | []string | 空 | 豁免检查的客户端 IP 或 CIDR。 |
| `exclude_paths` | []string | 空 | 豁免检查的路径（支持后缀 `*` 前缀匹配）。 |
| `exclude_params` | []string | 空 | 豁免检查的 Query/Form/Cookie 参数名。 |
| `exclude_headers` | []string | 空 | 豁免检查的请求头名（小写匹配）。 |
| `report_to_scan_protection` | bool | `false` | 命中后向全局 `ScanProtector` 上报强风险事件，触发自动限速/Tarpit/封禁。 |
| `scan_protection_score` | int | `30` | 上报给 `ScanProtector` 的风险分值。 |
| `reject_status` | int | `403` | 阻断响应 HTTP 状态码（400–599）。 |
| `reject_body` | string | `"Access Denied"` | 自定义阻断响应体。 |
| `reject_content_type` | string | `"text/plain; charset=utf-8"` | 自定义阻断响应 `Content-Type`。 |
| `expose_rule` | bool | `false` | `true` 时在默认阻断响应中附带命中的规则分类；默认隐藏细节防止探测器枚举。 |
| `engine` | string | `"builtin"` | WAF 引擎名称；预留给外部注册的 `WAFEngine` 插件。 |

---

## 3. 命中后的响应与可观测性

当 `block_mode: true` 且触发阻断时：

1. 客户端收到 `reject_status`（默认 `403 Forbidden`）及响应头 `X-WAF-Action: Block`。
2. 网关在告警日志中记录 `client_ip`、`trace_id`、`source`、`attack_type`、`rule_id`、`score`、`sample` 与 `uri`。
3. 更新监控指标：
   - `litegate_waf_detected_requests_total{rule, source}`：统计所有检测命中（含审计模式）。
   - `litegate_waf_blocked_requests_total{rule, source}`：仅统计实际阻断的请求。
   - `litegate_requests_rejected_total{reason="waf"}`：计入网关统一安全拒绝总量。

---

## 4. 最佳实践

1. **先审计后阻断**：先使用 `block_mode: false` 运行，结合日志中的 `rule_id` 和 `sample` 排查业务参数误报，再通过 `exclude_params`、`disabled_rules` 或 `anomaly_threshold` 调优后开启 `block_mode: true`。
2. **配合 ScanProtection 形成闭环**：开启 `report_to_scan_protection: true`，让持续发送探测载荷的扫描器自动触发边缘封禁。
3. **API 路由按需开启 Body 检查**：对 JSON/Form 接口开启 `inspect_body: true` 并保持合理的 `max_body_size`（如 `65536`），文件上传路由保持关闭。

## 灵敏度与统计口径

省略 `sensitivity` 等同于 `medium`，未知值在配置加载时拒绝。

| 灵敏度 | 检测范围 |
|---|---|
| `low` | 保留明确的注入/执行语法（如 `UNION SELECT`、数字/字符串恒等条件、脚本标签、事件处理器、路径穿越、命令执行、JNDI/SSTI、XXE、元数据 SSRF），允许单独的 `HAVING`、SQL 注释标记及 `alert()` 等容易误报的片段 |
| `medium` | 在 `low` 基础上，额外检查 `ORDER BY`、`GROUP BY`、`HAVING`、`information_schema`、SQL 注释标记、独立 JavaScript 执行函数与非常规 SSRF 协议 |
| `high` | 在 `medium` 基础上，额外检查 `SELECT … FROM`、`INSERT INTO`、`DELETE FROM`、`UPDATE … SET`、`DROP TABLE/DATABASE` |

Query 与 `application/x-www-form-urlencoded` 表单解码会把 `+` 转为空格；Path 与请求头保留 `+`。
