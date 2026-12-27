# LiteGate 与 Caddy 管理 API 对比

核对日期：2026-11-01。范围为当前仓库注册的 Dashboard HTTP 管理 API 与 [Caddy 官方 Admin API](https://caddyserver.com/docs/api)，不是代理性能或所有插件能力对比。MCP 和自助发布门户是不同入口，不能算作相同 HTTP 接口已经存在。

## 1. 已有能力与差异

| 能力 | Caddy | LiteGate 当前状态 |
|---|---|---|
| 完整配置提交 | `POST /load` 接收完整配置，支持已编入的适配器 | `/api/save` 提交单个站点/Stream 的 `filename + content`；发布控制支持多文件草稿和快照；没有等价的统一主配置 `/load` |
| YAML/文本传输 | `/load`、`/adapt` 按 Content-Type 选择适配器；不能假定默认内置 YAML 适配器 | 原始 YAML 放进 JSON `content`，已有能力，无需改变传输方式 |
| 配置读取和局部操作 | `GET /config/[path]`，以及 POST/PUT/PATCH/DELETE；`@id` 支持稳定定位 | 已有 `/api/config/files` 列表、`/api/config/file` 原始 YAML 读取及 revision，支持草稿/存储视图；没有同样统一的配置树局部更新和稳定 ID 定位接口；HTTP 尚无对应 MCP 的全局配置读写接口 |
| 乐观并发 | GET 返回 ETag，修改可带 If-Match，冲突返回 412；官方标为实验性 | 预览返回 `revision`，保存支持 `expected_revision`，冲突返回 409；删除没有同样的条件保护；已有并发控制，不是从零缺失 |
| 应用结果 | `/load` 阻塞到完成或失败，失败恢复旧配置 | 普通保存区分 `applied/pending/failed/superseded`，失败可能已写入存储；发布控制有校验、重载确认及回滚流程，但不能将普通保存描述为失败自动撤销 |
| 多次请求与版本治理 | 单次配置请求有原子性；官方不提供跨请求事务 | 内置草稿、预检、diff、发布历史、回滚、快照；当前草稿共享，需要避免多个客户端把未审核变更一起发布 |
| 转换与校验 | `/adapt` 只转换，不加载；`/load` 才尝试加载 | `/api/config/validate` 校验，`/api/config/preview` 提供差异；没有直接等价的规范化配置转换 API，不能把 `/adapt` 当完整运行时校验 |
| 后端与诊断 | `/reverse_proxy/upstreams`；配置读取供控制器分析 | 已有 `/api/upstreams`、路由解释、管线、运行时和日志接口 |
| 管理入口保护 | 默认 localhost:2019，可配置管理地址；官方建议需要时使用有权限限制的 Unix socket | Dashboard API 使用 X-API-Key 或 Cookie；当前管理 Token 是管理员权限，不是每客户资源范围令牌 |

Caddy 的接口行为、加载失败回退、`@id`、适配器和并发条件请求均以[官方 API 文档](https://caddyserver.com/docs/api)为依据。上表中的 LiteGate 结论来自本地实现：`internal/app/app.go` 的路由注册、`internal/status/status.go` 的保存/删除/发布、`internal/status/config_preview.go` 的版本预览，以及 `internal/mcp/tools.go` 的独立 MCP 能力。

## 2. 真正需要补什么

以下是建议，**不是已实现的新接口**。现有 `filename + content` 足够完成站点发布，不需要先重写成另一种配置格式。

| 优先级 | 建议 | 原因 |
|---|---|---|
| 已补齐基础能力 | 配置列表 `/api/config/files` 与单文件 `/api/config/file` 返回来源、revision，单文件含原始正文 | 已可完成“读 → 修改 → 条件保存”；仅管理员可读，正文不脱敏、密钥引用不解析；后续可按需要增加面向租户的脱敏与授权 |
| P1 | 删除补充版本条件；明确草稿归属或锁定审核版本再发布 | 保存已有并发保护，删除和共享草稿仍可能与其他调用方竞争 |
| P1 | 统一保存/发布的应用结果契约；异步时返回可查询的操作 ID 和目标 revision | 调用方要区分已存储、当前节点已应用、全节点收敛和证书已就绪，超时后也能查询结果 |
| P1 | 提供正式 OpenAPI、稳定错误码与请求/响应示例 | 当前文档以手写接口说明为主；校验的 `valid`、普通接口的 `success`、预览的裸对象等格式不统一，SDK 不容易生成 |
| P2 | 按需增加站点/路由/上游的局部更新，使用稳定资源 ID 和版本条件 | 减少为修改一个上游而重传整份文件；不是基本发布的前置条件 |
| P2 | 对可热更新的主配置提供明确 HTTP 接口；返回需重启字段，明确主配置与站点的边界 | MCP 有部分全局配置读写能力，HTTP 管理 API 仍缺统一入口；不能承诺所有设置均可热更新 |
| 按接入模式决定 | 每客户 Token、域名/站点权限范围、调用方审计、配额，以及重试去重 | 自有平台统一调用管理员 API 时可后置；互不信任客户直接调用时需要优先做权限隔离 |

资源隔离、OpenAPI、异步操作查询和幂等请求是面向 LiteGate 平台化的建议，不能据此声称 Caddy 官方 API 已经内置这些功能。

## 3. 推荐顺序

沿用 YAML `content` 和[站点发布流程](api-publish-site.md)，目前已经具备“读取制品 + revision → 条件保存”。接着补条件删除和应用结果查询，再决定是否需要局部 PATCH。Caddy 的配置树 API 更细粒度，LiteGate 的内置发布历史、diff 和回滚已经覆盖另一类运维需求，二者不需要逐个路径照搬。
