# LiteGate + NATS 消息总线架构

> 本文是总览:讲清楚**为什么**在网关里放一个 NATS 插件、整套系统由哪几块组成、消息怎么流动、每一块各负什么责任。
>
> 细节分别见:
> - 网关侧能力与消费者线路契约:[nats_capability_matrix.md](./nats_capability_matrix.md)
> - 从零部署:[nats_deployment_guide.md](./nats_deployment_guide.md)
> - 浏览器订阅:[NATS SSE](user/04-actions/nats-sse.md)、[可靠事件通知](user/04-actions/nats-events.md)
> - 消费者框架:独立项目 `ecp.natsconsume.template.v1`(`docs/architecture.md`、`docs/extend_consumer.md`)
>
> 对应代码:`internal/plugins/nats/`(网关侧)、`pkg/natspub/`(Go 发布 SDK)。

---

## 1. 要解决的问题

第三方和内部业务方需要向我们的系统**投递消息或发起调用**。直接让它们连消息中间件有几个问题:

| 问题 | 后果 |
|---|---|
| 第三方要装 NATS/MQ 客户端、拿 MQ 凭据 | 接入门槛高,MQ 凭据暴露到组织外 |
| MQ 端口暴露到公网或外部网段 | 攻击面大,无法复用网关已有的 TLS、鉴权、限流、审计 |
| 发布方可以随意写 subject | 一个配置错误或恶意调用就能写进别人的命名空间 |
| 老业务(Delphi)直接扛 HTTP | Indy/ICS 的每连接一线程模型在高并发下撑不住 |

所以设计成:**对外只暴露 HTTP(S),对内用 NATS 解耦,消费端统一由一套 Go 消费者框架承接。**

```
发布方只需要会发 HTTP  ──▶  LiteGate 负责安全与协议转换  ──▶  NATS 负责解耦与可靠存储  ──▶  消费者只关心业务
```

---

## 2. 系统全景

```
 ┌──────────────────────────────────────────────────────────────────────────────┐
 │  发布方 / 调用方                                                              │
 │  第三方系统(curl / 任意语言 HTTP 客户端)· 内部 Go 服务(pkg/natspub)· 浏览器 │
 └───────────────┬──────────────────────────────────────────────▲───────────────┘
                 │ HTTP(S) POST / GET                            │ HTTP 响应 / SSE
                 ▼                                               │
 ┌──────────────────────────────────────────────────────────────────────────────┐
 │  LiteGate                                                                    │
 │  TLS · 鉴权(JWT/API Key/IDS)· 限流 · 路由匹配                              │
 │  ┌────────────────────────────────────────────────────────────────────────┐  │
 │  │ nats Action 插件 (internal/plugins/nats)                                │  │
 │  │  Subject 解析与收口 · 报文封装 · 在途背压 · 幂等 MsgId · 连接管理 · 指标 │  │
 │  │  HTTP→NATS:request / publish / jetstream_publish / cancel_schedule     │  │
 │  │  NATS→HTTP:subscribe(SSE)/ jetstream_subscribe + jetstream_ack        │  │
 │  └────────────────────────────────────────────────────────────────────────┘  │
 └───────────────┬──────────────────────────────────────────────▲───────────────┘
                 │ NATS 客户端协议 (4222,可 TLS/creds)           │
                 ▼                                               │
 ┌──────────────────────────────────────────────────────────────────────────────┐
 │  NATS Server / 集群(外部部署,网关不内嵌)                                    │
 │   Core NATS:request-reply、瞬时 pub/sub                                      │
 │   JetStream:Stream 持久化、去重窗口、Durable Consumer、ADR-51 定时投递       │
 └───────────────┬──────────────────────────────────────────────────────────────┘
                 │ Queue Group 推送 (request) / Pull Fetch (jetstream)
                 ▼
 ┌──────────────────────────────────────────────────────────────────────────────┐
 │  natsconsume(ecp.natsconsume.template.v1)多实例                             │
 │  pkg/consumer 内核:订阅 · 重连 · 并发 · 容量背压 · 分片保序 · Ack 语义        │
 │  ─── classname 注册表 ───────────────────────────────────────────────────    │
 │   hello / echo   print / null   url_forward   ipc_submit / delphi_ipc   你的 Go │
 │   (链路验证)     (排空/打印)   (转发 HTTP)   (桥接 Delphi 进程)        业务   │
 └──────────────────────────────────────────────────────┬───────────────────────┘
                                                        │ 命名管道 / Unix 套接字 / stdin-stdout
                                                        ▼
                                           Delphi 遗留业务进程池(FireDAC/DataSet)
```

**一句话分工:**

| 组件 | 职责 | 明确不做 |
|---|---|---|
| LiteGate nats 插件 | 把 HTTP 请求安全地变成 NATS 消息(或反过来推 SSE),给出可验证的接收结果 | 不跑业务、不内嵌 NATS、不管消费侧 Consumer/死信、不自动重试同步请求 |
| NATS / JetStream | 解耦、负载分担(Queue Group)、持久化、去重窗口、定时投递 | 不懂 HTTP,不懂业务 |
| natsconsume 框架 | 把消息可靠地交给业务 Handler,并按结果回复 / Ack / Nak / Term | 不替业务做幂等(去重必须在业务数据库事务内) |
| 业务 Handler | 收到一条消息后做什么 | 不碰连接、并发、重试、确认 |

---

## 3. 三条核心链路

网关路由的 `mode` 决定走哪条链路,消费者订阅的 `mode` 必须与之配对:

| 网关 `mode` | NATS 通道 | 消费者 `mode` | 消费者接口 | HTTP 调用方得到什么 |
|---|---|---|---|---|
| `request` | Core NATS request-reply | `request` | `RequestHandler` | 消费者的真实业务响应 |
| `jetstream_publish` | JetStream Stream | `jetstream` | `EventHandler` | `202` + stream/sequence(已持久化) |
| `publish` | Core NATS 发布 | — | — | `202`(仅表示已发出,无在线订阅者即丢) |

### 3.1 同步调用:`request`

```
调用方 ─POST /api/orders/query─▶ LiteGate
                                  │ 1. 鉴权/限流/路由
                                  │ 2. max_in_flight 在途配额
                                  │ 3. 生成 LiteGate-Request-Id,封装 Header + 原始 Body
                                  │ 4. RequestMsgWithContext(subject, timeout)
                                  ▼
                               NATS ──Queue Group 随机选一个──▶ natsconsume 实例
                                                                 │ 容量满 → 立即回 503
                                                                 │ 已过 Deadline → 丢弃
                                                                 │ HandleRequest()
                                  ◀──── Reply(LiteGate-Http-Status + Body) ┘
                                  │ 5. 校验状态码、Request-Id 防串包
调用方 ◀─ HTTP 状态 + Body ───────┘
```

- 语义:**至多一次**,网关不重试。客户端断开会立刻取消等待。
- 背压在两头:网关 `max_in_flight` 防止洪峰压垮下游;消费者 `concurrency + queue_size` 满了**立刻回 503**——因为 Core NATS 推送没有流控,积压会被服务端当慢消费者丢弃,快速失败是唯一保护。
- 适用:查询、校验、短事务。

### 3.2 可靠异步:`jetstream_publish`(第三方投递消息的主路径)

```
第三方 ─POST /mq/publish?topic=order_created (Idempotency-Key: xxx)─▶ LiteGate
                                  │ 1. subject = subject_prefix + topic,经白名单/字符集校验
                                  │ 2. (可选)payload_from 从 JSON 信封里取业务体
                                  │ 3. Nats-Msg-Id = f(租户, 路由, 连接, Stream, Subject, 幂等键)
                                  │ 4. 确认 Stream 存在(可 create_if_absent 兜底建流)
                                  │ 5. js.PublishMsg → 等 PubAck
第三方 ◀─ 202 {request_id, stream, sequence, duplicate} ─┘

                 JetStream Stream(持久化) ─── Pull Fetch(按空闲容量) ──▶ natsconsume
                                                                          │ InProgress 自动续约 AckWait
                                                                          │ HandleEvent() → Action
                                                                          ├ Ack   → 消息完成
                                                                          ├ Nak   → NakWithDelay 服务端延迟重投
                                                                          └ Term  → 毒消息终结(或超 max_deliver)
```

- `202` 的含义是**消息已被 JetStream 按 Stream 配置接受**,不是业务已执行。
- **发布侧去重**:同一个 `Idempotency-Key` 在 Stream 的 `duplicates` 窗口内重复提交只入队一次,响应 `duplicate: true` 并返回原序号。`pkg/natspub` 在未指定幂等键时自动生成,所有重试共用。
- **消费侧至少一次**:消费者崩溃会重投,业务必须以 `LiteGate-Request-Id`(或业务键)在**同一个数据库事务**里去重。
- 背压是“不 Fetch”:忙的实例自然少拿,天然工作窃取;消息安全留在 Stream 里。
- 适用:所有涉及写库的异步任务。**不要用 `publish` 做这类事。**

### 3.3 定时投递:`jetstream_publish` + `schedule`

基于 NATS 2.12+ 的 ADR-51 消息调度:网关把消息写到 `sched.<prefix>.<key>`,到点由 NATS 服务端投递到目标 subject。**消费者完全无感**,收到的就是普通 JetStream 消息。同 key 再发即改期,`jetstream_cancel_schedule` 幂等取消。典型场景:授权 token 到期前刷新接力。

### 3.4 反方向:NATS → 浏览器

不是本文重点,列出来是为了完整:

- `subscribe`:Core NATS 广播 → SSE,在线推送,无持久化(通知、进度)。
- `jetstream_subscribe` + `jetstream_ack`:每个订阅身份一个 durable consumer,离线续推,客户端处理后用签名 ACK token 确认(配置变更通知)。
- 插件通知总线(`notify_transport.go`):网关内插件(如 IDS)订阅自己声明的 subject 做缓存失效。

---

## 4. 网关侧设计要点(`internal/plugins/nats`)

### 4.1 Subject 收口 —— 第三方不能写进不属于它的地方

subject 有三种来源,动态来源必须被约束:

| 方式 | 配置 | 约束 |
|---|---|---|
| 静态 | `subject: svc.orders.query.v1` | 加载期校验 |
| 从请求取 | `subject_from: query.topic` / `header.X` / `body.x` / `path.N` | 必须配 `subject_prefix` 或 `subject_allowlist`;禁止通配符、`_INBOX.`、`$SYS.`、非法字符 |
| 模板 | `subject_template: tenant.{auth.tenant}.orders` | 每个占位符只填一个 token;可取鉴权结果,调用方无法伪造 |

应用层白名单之外,**NATS 账号本身也应只授予目标前缀(如 `legacy.>`)的 publish 权限**,两层防线。

### 4.2 报文封装 —— 一份与语言无关的线路契约

默认 `envelope_mode: nats_headers`:元数据放 NATS Header,Body 原样透传、无 Base64。

| Header | 来源 | 用途 |
|---|---|---|
| `LiteGate-Request-Id` | 网关生成 UUID,不可伪造 | 追踪、幂等键 |
| `LiteGate-Client-Request-Id` | 客户端 `X-Request-Id`(校验后) | 关联追踪 |
| `LiteGate-Tenant-Id` | **仅网关鉴权通过后注入** | 多租户 |
| `LiteGate-Method` / `-Path` / `-Query` | HTTP 请求 | 消费者路由/参数 |
| `LiteGate-Deadline` | 同步=请求超时;异步=仅配置 `message_deadline` 时 | 业务有效期 |
| 白名单 Header | `headers_whitelist` | 业务透传;`Authorization`/`Cookie` 等永远不透传 |

回复方向:`LiteGate-Http-Status`(200–599)决定 HTTP 状态;若回填 `LiteGate-Request-Id` 必须一致,否则 `502` 防串包。

`envelope_json` 是兼容备选(JSON + Base64),仅在消费端难以读 NATS Header 时用。**注意:natsconsume 模板只解析 `nats_headers`。**

### 4.3 可靠性与运维

- **连接管理**(`client_manager.go`):懒连接、按配置指纹热更新(make-before-break)、引用计数优雅 Drain;`publish` 模式另有最多 8 条独占发布连接。
- **在途背压**:`max_in_flight` 按站点+路由+配置分组计数,超限 `429`。
- **超时语义分离**:`publish_timeout` 只约束网关自己的发送/PubAck,**永远不会写成消息的 deadline**;业务有效期用 `message_deadline` 单独表达,避免排队的可靠消息被消费者误判为过期。
- **Stream 兜底**:`create_if_absent` 只建不改;发布时发现流被删会失效缓存并自愈一次。
- **错误可诊断**:同样是 `503`,指标的 `result` 标签区分 `no_responders`(没消费者)、`unavailable`(连不上 NATS);网关自身限流是 `429`,对应 `rejected`。
- **断线快速失败**:重连期间的请求立即返回 `503`,不进入重连缓冲,恢复后也不会补发。

---

## 5. 消费侧设计要点(`ecp.natsconsume.template.v1`)

### 5.1 核心思想:框架是消费者,业务只是一个 Handler

```
pkg/consumer(框架内核,业务无关,不改)
   │ classname 注册表(consumer.Register / RegisterFactory)
   ├── RequestHandler.HandleRequest(ctx, *natsproto.Request) → *Response   // 同步
   └── EventHandler.HandleEvent(ctx, *natsproto.Request)     → Action      // 异步
```

业务开发三步:写 Handler → 在自己文件 `init()` 里注册 → `topic.json` 配订阅。**换实现 = 改一行 `classname`**,不换二进制、不动网关。

### 5.2 模块划分

| 路径 | 职责 |
|---|---|
| `pkg/natsproto` | 线路契约,与网关 Header 一一对应(`Request` / `Response` / `BuildReply`) |
| `pkg/consumer` | Manager(订阅注册校验)、Consumer(Push/Pull 循环、容量、分片、InProgress 续约、Ack 决策)、Registry |
| `pkg/bootstrap` | 配置加载、进程单实例锁、NATS 连接(无限重连、TLS/creds)、按需启用 JetStream、优雅停机 |
| `pkg/config` | `natsconsume.json` + `nats.json` + `topic.json`(支持 JSONC 注释) |
| `pkg/resource` | 共享资源容器(DB 池、Redis 等),懒加载、逆序关闭,Handler 工厂通过 `resource.Get` 取用 |
| `pkg/lockd` | 跨实例分布式锁(看门狗续约),配合 `enablelock` |
| `pkg/litemeshclient` | 把消费者以 `client` 身份注册到 LiteMesh 做资产/存活跟踪(不接流量) |
| `pkg/metrics` | `/metrics`、`/healthz` |
| `internal/app` | 内置示例 Handler:`hello`、`echo`、`print`、`null`、`private_events` |
| `internal/urlforward` | `url_forward`:把消息转发到每条订阅各自配置的 HTTP 目标 |
| `internal/ipc` | `delphi_ipc`:内置进程池,spawn/listen 两种形态驱动 Delphi worker |
| `internal/ipcsubmit` | `ipc_submit`:把消息提交给独立的 `ecp.ipc` 服务,由它管理 Delphi worker |

### 5.3 运行时保护

| 机制 | 解决什么 |
|---|---|
| 容量 = `concurrency + queue_size`,request 满即 503 | Core NATS 推送无流控 |
| Pull 按空闲容量 Fetch | 异步背压 + 实例间工作窃取 |
| InProgress 按 `AckWait/2` 自动续约 | 长任务不被误判失联而重复执行 |
| `Action` 零值为 `Unknown`;`err != nil` 时 Ack 被纠正为 Nak | 防止错误分支误确认 |
| `max_deliver` 超限 Term、`nack_delay` 服务端延迟重投 | 毒消息熔断,本地无定时器状态 |
| `sharding`:`fnv32a(key) % concurrency` 固定 worker | 同 key 实例内有序 |
| `enablelock`:lockd 分布式锁 | 同 key 跨实例互斥 |
| Panic recover、Deadline 过期短路 | 单条消息不拖垮进程 |
| 停机:Drain → 等在途 → 剩余 Nak 归还 → `Lifecycle.Stop` 逆序释放 | 滚动发布不丢消息 |

### 5.4 遗留 Delphi 的接入方式

目标是让 Delphi **彻底退出网络层**,只做它擅长的 FireDAC/DataSet 业务:

```
NATS ─▶ natsconsume ─▶ delphi_ipc / ipc_submit ─▶ 本机管道 ─▶ Delphi 进程(一进程一请求)
```

- 帧协议 `LGF1`:`magic | hdr_len | body_len | header(JSON) | body(原始字节)`;magic 不符即判定流失步、重启 worker。
- **一进程、一管道、一次一个请求**:无需关联表;进程死 = 管道 EOF;卡死可强杀(事务自动回滚);并发靠进程数,老代码不必线程安全。
- spawn(消费者拉起子进程,stdin/stdout)或 listen(Delphi 常驻,连命名管道 / Unix 套接字,可直接挂调试器)。只走本机传输,刻意没有 TCP。
- 传出数据必须是中立格式(JSON),这样日后把某个 subject 换成 Go 实现只需改 `classname`。

---

## 6. 演进与灰度

整个架构的终点是**逐步用 Go 替换 Delphi,而对外 HTTP API 和网关配置都不变**:

```
阶段 ①  echo/hello          验证 HTTP→LiteGate→NATS→消费者 链路(长期保留作对照组)
阶段 ②  fakedelphi+delphi_ipc 压测进程池、崩溃重启、超时强杀
阶段 ③  真 Delphi 接管道      框架已验证,只剩业务问题
阶段 ④  Go 实现同一 subject   新旧实例加入同一 queue_group / durable,按实例数调比例,随时回滚
```

因为负载分担完全由 NATS Queue Group / Durable Consumer 决定,灰度**不需要改网关一行配置**。

---

## 7. 端到端配置示例

**网关**(`sites/mq.yaml`):第三方按 topic 投递可靠消息

```yaml
site: mq.example.com
routes:
  - name: third-party-publish
    match: { path: /mq/publish, method: [POST] }
    action:
      type: nats
      mode: jetstream_publish
      connection: default
      subject_from: query.topic
      subject_prefix: "legacy."
      subject_allowlist: [order_created, user_updated]
      max_in_flight: 1000
      stream:
        name: LEGACY_STREAM
        create_if_absent:
          subjects: ["legacy.>"]
          retention: workqueue
          storage: file
          max_age: 72h
          duplicates: 2m
          replicas: 1
      response_body: '{"code":0,"request_id":"{{request_id}}","seq":{{sequence}}}'
```

**第三方调用**:

```bash
curl -X POST "https://mq.example.com/mq/publish?topic=order_created" \
  -H "Idempotency-Key: order-1001" -H "Content-Type: application/json" \
  -d '{"order_id":"1001","amount":19900}'
```

**消费者**(`topic.json`):

```jsonc
{
  "topics": [{
    "enabled": true,
    "subject": "legacy.order_created",
    "classname": "order_created",        // 你的 EventHandler
    "mode": "jetstream",
    "stream": "LEGACY_STREAM",
    "durable": "ORDER_CREATED_WORKERS",
    "concurrency": 8,
    "ack_wait": "30s",
    "nack_delay": "2s",
    "max_deliver": 5
  }]
}
```

---

## 8. 责任边界速查

| 保证 | 由谁负责 |
|---|---|
| 调用方身份、限流、subject 不越界 | LiteGate(+ NATS 账号权限) |
| 发布侧重复提交只入队一次(窗口内) | LiteGate 生成 MsgId + JetStream duplicates |
| 消息持久化、重投、定时投递 | JetStream |
| 不积压丢消息、长任务不重复、毒消息不死循环 | natsconsume 框架 |
| **业务只执行一次** | **业务 Handler,在数据库事务内以 Request-Id/业务键去重** |
| Stream 容量、副本、死信 advisory | NATS 运维 |

> 整个链路是**至少一次**。没有任何一层能替代业务在数据库事务里做幂等。
