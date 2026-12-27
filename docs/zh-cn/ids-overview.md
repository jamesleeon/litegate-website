# IDS 是什么，为什么需要它

> 本文是 IDS 的入口与定位文档。真实请求去了哪里，见 [IDS 决策链路](ids-observability.md)。契约细节见 [IDS Provider 开发与上线](ids-provider-plugin-guide.md)，可抄的场景见 [IDS 配方](ids-recipes.md)。

## 一句话

**IDS 是 LiteGate 在“路由已匹配、Action 尚未执行”之间开放的一道业务身份与选路决策接缝。** 内核不内置 `tenant_id`、`app_id`、JWT 或登录语义；由谁、准不准进、请求如何继续，全部交给插件根据原始 HTTP 请求和你的业务系统决定。

```text
客户端 → 路由匹配 → IDS Provider.Evaluate ──┬─ Forward：注入可信 Header / 限流后继续 Action（proxy 还可动态选路）
                                            ├─ Respond：直接回客户端（401/403/…）
                                            └─ error：按 fail_policy 处理
        → 动态限流 → Action（proxy：服务发现与 Selector/Meta 过滤 → 下游）
```

## 心智模型

内核只提供一个类型化契约，并对决策的每一部分**强制执行语义**：

| 决策字段 | 含义 | 内核如何对待 |
|---|---|---|
| `Action: Forward/Respond` | 放行或直接响应 | Respond 直接短路，不访问下游 |
| `Headers` | 注入下游的业务上下文头 | 保留头受限，敏感命名需 `allowed_headers` 授权；普通非敏感头可以投影 |
| `Discovery.Selector.Match` | 硬隔离边界，如 `{cluster: a}` | 只允许进入 A 集群，**绝不降级到 B** |
| `Discovery.Selector.Meta` | 边界内软偏好，如 `{version: v2}` | v2 在则用 v2，不在则回退同硬边界完整合格池，可能包含其他版本 |
| `RateLimit{Key, RequestsPerSecond}` | 按业务主体的动态限额 | Forward 后、Action 前执行，超限直接 429 |

Provider 是**按名懒加载的并发单例**；路由 `options` 每次调用传入当前值的副本，因此站点配置或服务标签热更新后**无需重启**。

## IDS 和 middleware 有什么区别

这是最常被问到的问题。标准答案：

> **Middleware 是一条"处理流水线"**——一串通用、有序、可组合的请求变换器（auth、cors、ratelimit、headers、strip_prefix），回答"这个请求该怎么被加工"。
> **IDS 是一个“决策点”**——路由匹配后、Action 执行前的单次业务身份裁决，回答“你是谁、准不准进、这次请求应如何继续”；proxy Action 还可据此选择后端实例。

结构性差异：

| 维度 | Middleware | IDS |
|---|---|---|
| 形态 | 链式、多个、有序组合 | 单点、每路由恰好一个 |
| 位置 | 通用请求管线中 | 路由匹配后、Action 执行前的边界 |
| 输出 | 不透明地改写 req/resp | 类型化决策，内核可理解并强制 |
| **能否选后端** | **不能** | **能**（Selector 硬边界 + Meta 软偏好） |
| 信任模型 | 依中间件实现 | 剥离客户端伪造的内部头；投影受保留头和敏感名授权规则约束 |
| 典型职责 | 跨切面加工 | 身份裁决 + 多租户选路 + 按主体限流 |

**在 LiteGate 的扩展契约中，IDS 的输出会直接喂给服务发现。** 身份裁决、实例筛选和按主体速率限制在一个类型化契约中完成，由宿主执行；其他网关也能通过中间件、脚本或模块组合实现类似效果。

## 为什么不把它做成一个 middleware

1. **落点固定**：必须在"匹配之后、发现之前"运行，且要产出结构化决策，而不是一个通用的 `ServeHTTP` 包装。
2. **决策可被内核推理**：Forward/Respond + Selector/Meta/RateLimit/Headers 是类型化的，内核据此做白名单投影、把 Selector 当硬隔离边界、对敏感头兜底。中间件只是不透明改请求，内核无从判断它做了什么。
3. **信任边界**：IDS 先剥离客户端传入的内部身份头（`X-Lito-Verified`、`X-Request-Source` 等）。保留头受限，敏感命名需显式白名单授权，普通非敏感头可以投影。
4. **单一裁决**：一条路由恰好一个 IDS，而中间件是一条链。

## 对标其他网关

| 方案 | 实现类似效果的路径 | 与 IDS 的区别 |
|---|---|---|
| **LiteGate IDS** | Go Provider 返回结构化决策，宿主执行实例筛选、限流、Header 投影及可选响应回调 | 统一决策契约；不能替换 Router 已选中的 Service |
| NGINX | auth_request_set 提取认证结果，组合变量、上游配置或扩展模块 | 需组合执行阶段及策略，不是统一 IDS 契约 |
| Caddy | Forward Auth、后续路由、动态上游或自定义 Go 模块 | 可实现类似业务效果，需选择模块和约定上下文 |
| Traefik | ForwardAuth、多层路由、Service 和限流中间件 | 可认证后选服务；与请求级实例筛选契约不同，Provider 范围需核对 |

**差异定位**：业务身份 → 实例硬边界/软偏好 → 动态限额，由网关统一执行并提供[真实请求诊断](ids-observability.md)。不应宣传其他网关只能 allow/deny 或无法选后端。

## 什么时候该用 IDS

适合：
- 多租户 SaaS：读身份 → 查租户系统/Redis → 注入数据库上下文 → 按租户切库/切集群。
- 开放平台：读 App ID → 取 Secret → 校验签名 → 注入通用头。
- 灰度/多版本：同集群内按业务规则选 v2，缺失时安全回退。
- 按租户/App/设备的动态限流，而非按整条路由的静态限流。

不适合（用普通 middleware 即可）：
- 与业务身份无关的通用加工：CORS、压缩、静态限流、统一改头。
- 标准 JWT/API-Key 鉴权且无需选路——直接用内置鉴权中间件。

## Provider 实现

- **JavaScript 脚本**（`provider: js`）：放进 `plugins/ids` 即可使用，修改后自动生效。不能访问网络、读取请求体或处理响应回调。适合租户信息已在令牌或配置里的场景。
- **Go Provider**：编译进网关，可访问 Redis、数据库和 HTTP，支持响应回调。适合需要实时查询租户归属或管理会话的场景。

## 下一步

- 判断是否适合你的 SaaS，了解架构、部署模型和故障行为 → 官网“IDS 架构与选型”页（源码 `website/ids.html`）
- 几分钟跑通按租户选集群 → 可运行样例（`examples/ids-saas-routing/README.md`）
- 设计登录、刷新和退出 → [SaaS 登录与集群选路](ids-saas-session-guide.md)
- 理解契约与安全边界 → [IDS Provider 开发与上线](ids-provider-plugin-guide.md)
- 抄一个端到端场景 → [IDS 配方](ids-recipes.md)
- 写 Go Provider → [IDS Provider 插件开发与配置](ids-provider-plugin-guide.md)
