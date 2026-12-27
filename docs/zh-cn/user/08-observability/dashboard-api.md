# Dashboard API 参考

## 远程证书服务管理接口

以下接口使用 Dashboard 管理员会话或 `X-API-Key`，不是设备的 Bearer Token。
浏览器写操作沿用 Dashboard 同源 CSRF 校验。所有响应禁止缓存。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/certificate-service` | 本节点运行状态、授权客户端、证书元数据、脱敏诊断与最近事件；不刷新设备租期 |
| POST | `/api/certificate-service/records/{id}/renew` | 排队续期，要求 `If-Match` 当前版本；保留现有冷却与退避规则 |
| DELETE | `/api/certificate-service/records/{id}` | 带 `If-Match` 注销登记，不撤销证书 |
| GET | `/api/certificate-service/records/{id}/certificate` | 下载公开 PEM 证书链，不包含私钥 |

版本过期返回 412，缺少版本返回 428，续期冷却返回 429 并提供 `Retry-After`。
服务未运行时操作返回 503；设备活跃租期过期的续期请求返回 409。
概况接口在服务未启用时仍返回 200，`enabled=false`，在未运行时返回对应 `state`。
`records[].history` 为随登记持久化的最近 20 条状态变化；注销的审计记录保留在服务端日志。
`persistence_error_at` 表示最近一次尚未恢复的状态写入失败，应检查磁盘和服务端日志。

Dashboard 的页面与管理接口运行在同一个端口上。本文列出当前代码注册的全部接口，供脚本和自动化调用。

## 1. 基础信息

```yaml
dashboard:
  enabled: true
  port: 9999                  # 默认 9999，监听所有网卡
  username: admin
  password: REPLACE_WITH_STRONG_PASSWORD
  token: REPLACE_WITH_API_TOKEN   # 自动化调用使用
  allowed_origins: []         # 额外允许的 Origin；留空只允许同源
  require_secure_cookie: false    # 通过 HTTPS 访问时建议开启
  theme: light                # 页面默认主题：light | dark | auto（访问者自己的选择优先）
```

Dashboard 监听所有网卡，生产环境请用防火墙或前置网关限制访问来源，不要直接暴露到公网。

### 鉴权

除 `/login`、`/api/login` 和静态资源外，所有接口都需要鉴权，按以下顺序判断：

1. **API Token**：请求头 `X-API-Key: <dashboard.token>`。值正确直接放行；值错误立即返回 401，不再尝试 Cookie。
2. **登录 Cookie**：`POST /api/login` 成功后下发签名 Cookie，有效期 24 小时。使用 Cookie 的 POST/PUT/DELETE 请求必须带同源的 `Origin` 或 `Referer`，或匹配 `allowed_origins`，否则返回 403。

未配置 `username` 时 Cookie 登录一律拒绝。未登录访问页面会跳转到 `/login`，访问 JSON 接口返回 401。

`/api/scan-protection/toggle` 与 `/api/scan-protection/unblock` 无论用哪种方式鉴权，都要求请求带合法的 `Origin` 或 `Referer`。

### 响应格式

大部分管理接口返回：

```json
{"success": true, "message": "Saved successfully"}
{"success": true, "data": {}}
```

失败时 `success` 为 `false`，`message` 为原因，HTTP 状态码同时反映错误类型。

### 示例

```bash
curl -H "X-API-Key: $TOKEN" http://127.0.0.1:9999/status/json
```

## 2. 登录

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/login` | 登录页面 |
| POST | `/api/login` | 请求体 `{"username": "...", "password": "..."}`，成功后下发 Cookie |
| POST | `/api/logout` | 清除 Cookie |

## 3. 状态与运行时

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/status` | Dashboard 主页面 |
| GET | `/status/json` | 网关状态 JSON；可加 `?service=<name>` 只看某个服务 |
| GET | `/overview/json` | 概览数据 |
| GET | `/api/runtime` | 运行时数据（内存、goroutine 等） |
| GET | `/api/upstreams` | 上游与健康状态 |
| GET | `/api/ddns` | DDNS 与内网 DNS 同步状态 |
| GET | `/api/stream/traffic` | 实时流量（SSE） |
| GET | `/metrics` | Prometheus 指标；仅在 `metrics.enabled: true` 时注册，需要登录 |

## 4. 路由诊断

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/status/routing` | 路由页面 |
| GET | `/api/routing` | 当前路由表 |
| GET | `/api/routing/explain` | 模拟一次请求的匹配，参数 `host`、`method`、`path`、`entrypoint`、`client_ip` |
| GET | `/api/routing/pipeline` | 查看某条路由的中间件管线，参数 `site`、`route` |
| GET | `/status/tags` | 服务标签页面 |
| GET | `/api/service-tags` | 服务标签解析结果 |

## 5. 配置管理

完整操作示例见[通过 API 发布站点](../03-configuration/api-publish-site.md)。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/config/validate` | 只校验不保存。请求体 `{"kind": "site\|lite\|stream", "filename": "...", "content": "..."}`，`kind` 为空时按文件名推断 |
| GET | `/api/config/files` | 配置制品列表。可选 `type=site\|stream`、`view=effective\|stored`；返回元数据和 revision，不含正文 |
| GET | `/api/config/file` | 读取原始 YAML。必填 `filename`，`type` 默认 `site`，可选 `view`；返回正文与 revision；不存在返回 404 |
| POST | `/api/config/preview` | 预览差异并返回基线 `revision`。请求体 `{"kind": "site\|lite\|stream", "filename": "app.yaml", "content": "..."}`；不写入或重载 |
| POST | `/api/save` | 保存配置。请求体 `{"type": "site\|stream", "filename": "app.yaml", "content": "...", "expected_revision": "..."}`；版本条件可选，冲突返回 409；`content` 可为 YAML 字符串或 JSON 对象；支持 `.yaml` / `.yml` |
| POST | `/api/delete` | 删除配置。请求体 `{"type": "site\|stream", "filename": "app.yaml"}` |

开启 `dashboard.release_control.enabled` 后，`/api/save` 与 `/api/delete` 只修改草稿，返回草稿信息，需要再通过发布接口生效；未开启时直接写入配置存储并触发重载。

`/api/config/validate` 的 HTTP 200 响应仍需检查 `valid`。普通保存还需检查 `data.activation`（`applied`、`pending`、`failed`、`superseded`）；`success: true` 表示已保存，不保证运行时应用或证书签发成功。预览返回裸对象，`revision` 位于顶层；保存时通过 `expected_revision` 原样传回。删除接口目前不支持版本条件。

### 读取配置及编辑基线

```bash
curl --fail-with-body -H "X-API-Key: $LITEGATE_API_TOKEN" \
  "$LITEGATE_API_URL/api/config/files?type=site"
curl --fail-with-body -H "X-API-Key: $LITEGATE_API_TOKEN" \
  "$LITEGATE_API_URL/api/config/file?type=site&filename=customer-app.yaml"
```

列表响应为 `{"success": true, "data": [...]}`，每项含 `type`、`filename`、`revision`、`backend`、`source`、`baseline`；空列表为 `[]`，按类型和文件名排序。单文件响应的 `data` 为同样的对象，增加 `content`（完整 YAML 字符串，包括注释和换行）。把返回的 `revision` 用作保存的 `expected_revision`。读取不解析 YAML、不解析密钥引用，因此无效配置也能读出后修复。

`view` 默认为 `effective`，表示**编辑基线，不是运行时配置**：启用发布控制时有草稿则读草稿，无草稿则读其活动配置源；没有发布控制时读当前存储。`view=stored` 始终绕过草稿，读取当前配置后端。`baseline` 标识 `release draft`、`active configuration (new draft)` 或 `stored artifact`；`backend` 为 `file`、`consul` 或 `litemesh`；`source` 描述目标文件路径或 KV 位置。草稿中删除的文件在默认视图返回 404，存储视图可能仍可读取。

两个接口沿用 Dashboard 管理鉴权，返回 `Cache-Control: no-store`。单文件读取与管理快照一样返回原始配置，**其中可能含明文凭据**，不做脱敏，也不会将 `env://` 等引用解析为密钥。不要将管理 Token 分发给租户；默认不提供全局 `config.yaml` 或解析后的运行时对象。非法类型、视图或文件名返回 400，非 GET 返回 405，后端不可用返回 503；列表任一后端读取失败时不返回部分成功结果。

## 6. 发布控制

除下表注明的例外，以下接口需要开启 `dashboard.release_control.enabled`，否则返回 400。流程说明见[配置发布控制面](../../release_control_guide.md)。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/releases` | 列出所有版本（含草稿） |
| POST | `/api/releases` | 用一组配置创建草稿，请求体为配置制品数组；存在生效配置时拒绝空数组 |
| GET | `/api/releases/{id}` | 版本详情 |
| POST | `/api/releases/{id}/validate` | 预检 |
| POST | `/api/releases/{id}/impact` | 对比请求行为 (X-Release-Revision) |
| POST | `/api/releases/{id}/publish` | 发布 (X-Release-Revision) |
| GET | `/api/releases/{id}/diff` | 该版本相对当前生效配置的差异 |
| POST | `/api/releases/{id}/rollback` | 回滚到该版本；`{id}` 写 `previous` 表示回滚到上一个生效版本 |
| GET | `/api/releases/history` | 变更历史，`active_release_id` 是当前生效版本。`enabled` 表示发布控制是否可用。未开启时返回 HTTP 200 和 `enabled: false`，客户端应根据此字段判断，不依赖提示文案。 |
| GET | `/api/snapshot/export` | 导出快照文件 `litegate-snapshot.json` |
| POST | `/api/snapshot/import` | 导入快照为新草稿 |
| GET | `/api/snapshot/resolved-sites` | 导出解析后的站点 `resolved-sites.json`（不要求发布控制） |

## 7. 证书

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/cert/download?file=<name>` | 下载证书与私钥 ZIP |
| POST | `/api/cert/dry-run` | 检查 DNS Provider 能否为域名申请证书，请求体 `{"provider": "...", "domain": "..."}`；自动证书未启用时返回 503 |

## 8. 安全与缓存

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/scan-protection/toggle?enabled=true\|false` | 临时开关扫描防护，重启后恢复为配置值 |
| POST | `/api/scan-protection/unblock?ip=<ip>` | 解封一个 IP |
| POST | `/api/proxy-cache/purge` | 清理代理缓存。请求体 `{"scope": "all\|site\|route\|key", "site": "...", "route": "...", "base_key": "..."}` |

## 9. 日志与文档

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/status/logs` | 日志页面 |
| GET | `/api/logs/tail` | 最近日志，参数 `after`（游标）、`limit` |
| GET | `/status/docs` | 内置配置文档页面 |
| GET | `/api/docs` | 内置文档索引 |
| GET | `/api/docs/content?slug=<slug>&lang=<zh\|en>` | 内置文档正文 |

## 10. 自助发布

开启 `self_service` 后，`/publish`、`/publish/` 与 `/api/publish/` 由自助发布门户处理，使用独立的账号与 Cookie，不走本文的鉴权规则。

## 相关文档

- [Dashboard](dashboard.md)
- [Metrics](metrics.md)
- [配置发布控制面](../../release_control_guide.md)

## 配置预览与诊断字段

`POST /api/config/preview` 是只读接口，使用与保存相同的鉴权。请求体：

```json
{"kind":"site","filename":"app.yaml","content":"site: app.test\nrespond: hello\n"}
```

`kind` 可为 `site`、`lite`、`stream`；共享定义由 `_shared.yaml` 文件名识别。设置 `delete: true` 可预览删除，无需提供 content。接口比较当前存储文件与候选内容，返回 changes（站点或 Stream 的增删、路由增删修改、站点设置变化）和 warnings。差异不返回配置值。它不写文件、不重载、不执行业务请求。它不是未来发现状态的承诺，也不会探测证书、DNS 或后端连通性；共享定义需通过完整发布校验。Dashboard 的保存向导会先显示此预览。

存储的旧配置无效时，预览仍返回成功，但标记 `baseline_unavailable: true`、`change: candidate_only`，仅展示候选内容并警告无法计算完整差异，不会把候选路由误报成新增。保存向导和 Raw 编辑器在预览读取失败、服务异常或非 JSON 响应时，允许用户确认后继续提交保存；保存接口仍独立校验候选配置。

Docs 页面提供“预览删除”开关，只发送只读预览请求，不执行删除。Lite 模式下预览普通 `.yaml` / `.yml` 文件时，页面会将文件名明确改为 `.lite.yaml` / `.lite.yml`；删除预览不改目标文件名。API 的显式 `kind: lite` 同样控制解析格式；如果保留不匹配的文件名，会提示保存时应使用的后缀。共享定义预览仅汇总站点数量，不逐项列出未经确认的使用者。

`GET /api/routing` 的站点增加 provenance，包含静态/动态来源、同名中间件冲突名称与优先级规则。冲突只返回名称，不返回认证等配置值。

`GET /api/routing/explain` 的 winner 增加 source、可用时的 pipeline，以及 proxy 上游的缓存快照统计。unknown 表示尚无可用快照，不等于故障；empty 表示已有快照但没有实例。复杂服务图、请求变量和动态租户选择保留为 unknown。该接口不执行认证、限流、IDS 或最终负载均衡选择。

proxy 上游有可用快照时，还会返回生效的 `selector`、`meta`、`route_tags`，以及 `instances`：每个实例是否为候选，未入选时附 `reason` 与 `detail`。`no_match` 表示有实例但全部被条件排除。数据只读自缓存和已有的健康状态，不触发探测或服务发现请求。原因代码见[路由用例测试](../03-configuration/config-tests.md)。

`GET /api/runtime` 的 diagnoses 汇总已报告的发现源异常、主动健康检查失败，以及 Connect 断连、归属冲突和 HTTP 证书未就绪，并附下一步检查方向。诊断基于已有快照；没有诊断项不代表所有组件都通过了连通性检查。内置发现源尚未报告的状态不会被推断为健康。
