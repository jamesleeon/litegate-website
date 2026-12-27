# 跨网络证书服务 API

机器可读接口定义：[OpenAPI 3.0](../../../certificate-service.openapi.json)。

为无法开放公网 80/443 验证端口的设备提供 DNS-01 证书申请与自动续期。
设备只需主动连接证书服务的 HTTPS 地址，例如 `https://cert.example.com:9443`。
服务端须能访问 CA 和 DNS Provider API，且拥有申请域名的 DNS 验证权限。
当前仅支持 DNS-01 ACME 签发，不支持 `auto_cert.issuer` 插件 CA；使用私有
ACME CA 也须满足 DNS-01 条件及客户端信任要求。启动时逐项检查授权域名的
DNS provider 路由，通配符授权使用示例子域名检查。
业务域名可以只在企业内部解析到私网地址；公网须能查询 DNS-01 验证记录。
公网证书的域名会进入 CT 日志。完全隔离或要求名称保密的企业应评估私有 CA。

## 认证与配置

所有请求携带 `Authorization: Bearer <token>`。每台设备建议独立 client ID、
至少 32 字节随机 Token 和精确的 `allowed_domains`。配置见
`certificate-service.yaml` (`examples/certificate-service.yaml`)。
管理 API 必须有独立可信 TLS 身份；客户端不得关闭证书验证。

## 接入流程

1. 本地生成并持久化私钥，生成只有一个具体 DNS SAN 的 PEM CSR。
2. POST 登记，保存返回的 `id` 和 `version`。
3. GET 获取状态；保存响应中的最新 `version`，用于下一次长轮询。
4. 收到 `cert_pem` 后校验域名、公钥、信任链和有效期，原子安装证书并重载业务服务。
5. 持续查询续期结果；更新失败时保留原有可用证书，按退避策略重试。

私钥不上传。LiteDNS 的 TLS 只保护其自身的加密 DNS 服务；其他业务须分别安装
证书并启用 TLS，或通过已启用 TLS 的内网代理提供服务。

## 接口

### 登记

`POST /v1/certificates`，`Content-Type: application/json`：

```json
{"domain":"oa.corp.example.com","csr_pem":"-----BEGIN CERTIFICATE REQUEST-----\n...\n-----END CERTIFICATE REQUEST-----\n"}
```

新登记返回 202，相同客户端、域名和公钥重复登记返回 200；不同公钥返回 409。
当前仅支持单域名，不支持通配符证书、IP SAN 或多 SAN。

### 获取与长轮询

`GET /v1/certificates/{id}?version=<上次版本>&wait=45s`

版本不同时返回 200 和最新状态；相同版本等待变化，超时返回 204（无响应体）。
`wait` 支持 0s 至 60s，默认 45s；首次请求可不传 `version`。
反向代理应保留 Authorization、禁用缓存，上游响应超时至少 75 秒。
每客户端最多 2 个同时等待的请求。

成功响应字段：`id`、`domain`、`version`、`status`，以及可选的 `cert_pem`、
`renew_at`、`error`、`retry_at`。时间为 RFC3339；版本是不透明字符串。
`status` 为 `pending`、`ready`、`retrying` 或 `validation_failed`。
续期失败时响应可能仍有旧证书，客户端需自行检查有效期。

### 批量查询与恢复

`GET /v1/certificates` 返回 `{"items":[...]}`，按域名排序；空列表为 `{"items":[]}`。
只包含当前客户端仍获授权的资源，并刷新这些资源的活跃租期。
这是即时快照，不提供批量长轮询。多证书设备可定时查询，加入随机抖动及错误退避。

`GET /v1/certificates?domain=oa.corp.example.com&wait=0s` 根据域名恢复自己的登记。
返回单个资源，响应格式与逐资源 GET 相同。

### 注销与换钥

### 主动续期与安装确认（v1.1）

`POST /v1/certificates/{id}/renew` 携带当前 `If-Match`，返回 202 和资源。
复用原 CSR，保留原证书；重复排队或进行中的请求不重复下单。主动续期有持久化
的 24 小时冷却时间，且不绕过失败退避与 CA 限流；冷却返回 429 和 Retry-After。
客户端应先 GET 最新版本，412 后刷新状态，不能使用 DELETE 模拟主动续期。

新版资源声明 `renewal_supported: true`，并增加 `stage`（queued、issuing、
ready、retry_wait 等）、安全的 `error_code`、`fingerprint`、
`installed_fingerprint` 和 `installed_at`。`retry_at` 只在失败时有实际含义。
签发内部的详细 DNS/ACME 阶段仍记录在服务端日志。

客户端安装完成后发送 `POST /v1/certificates/{id}/installed`：

```json
{"fingerprint":"<叶证书 DER 的 SHA-256，小写十六进制>"}
```

成功返回 204。不匹配当前证书返回 409；重复确认幂等，不改变证书 watch 版本。
确认仅表示客户端报告安装完成，不替代外部 TLS 探测。服务端只接受原客户端和
仍在授权范围内的域名；客户端私钥不上传。实际签发超时由 ACME 引擎根据 provider
传播预算决定，证书服务不再使用额外的固定 10 分钟上限。

### 注销操作

`DELETE /v1/certificates/{id}`，携带 `If-Match: "<当前版本>"`。
成功返回 204；缺少版本返回 428，版本过期返回 412。
注销停止本服务的后续续期，不撤销已签发证书。
当前换钥需停止旧客户端、查询最新版本、注销后重新登记；尚不提供无缝换钥 API。

## 错误响应

业务错误统一返回 JSON，例如：

```json
{"code":"key_conflict","message":"key differs from registered CSR; ..."}
```

| HTTP | code | 客户端处理 |
|---|---|---|
| 400 | invalid_request / invalid_csr / invalid_wait / invalid_domain | 修正请求 |
| 401 | unauthorized | 检查 Token |
| 403 | domain_not_authorized | 检查域名授权 |
| 404 | not_found | 检查登记 ID 和归属 |
| 409 | key_conflict | 恢复原私钥或按换钥流程操作 |
| 412 | version_conflict | 获取当前版本后重新确认注销 |
| 415 | unsupported_media_type | 使用 application/json |
| 428 | precondition_required | 提供 If-Match |
| 429 | quota_exceeded | 清理登记或联系管理员，不要立即循环重试 |
| 429 | too_many_polls | 减少并发，遵循 Retry-After |
| 503 | persistence_failed | 遵循 Retry-After 并退避重试 |

不支持的路径、方法或代理层错误可能返回非 JSON，客户端应先检查 Content-Type。
目前每客户端最多 16 个资源、总计 1024 个，签发最多并行 4 个，同域名串行。
服务端单进程文件存储，不支持多个实例共享状态文件。
客户端长期不活跃会停止续期并最终清理登记；默认 inactive_ttl 为 720h。
签发失败按 5、10、20、40、80、160、320 分钟退避，之后上限为 320 分钟。
停机取消后仍尝试保存已签发结果一次；若磁盘写入失败，无法保证结果跨重启保留。
Webhook Token 在投递任务中解析，临时解析失败与网络失败共用最多三次尝试。
Token 解析失败后分别等待 2 秒、4 秒再试，并记录不含凭据的 Warn 日志；
三次失败后记录重试耗尽。等待期间可响应停机取消。
队列不是持久化消息队列；持续故障、队列满或进程终止仍可能丢失通知，需要最终
同步保障的部署应配置 webhook resync。

## ARI 续期调度

委托证书的续期会自动查询 CA 的 ARI 建议窗口，并在窗口内按证书指纹分散执行。查询结果按 CA 返回的 Retry-After 缓存；ACME 客户端未收到该值时默认六小时后再查。服务约每小时检查一次是否到期。`renew_at` 是本地安全期限（证书剩余三分之一有效期时），ARI 只会让续期提前，不会推迟到该期限之后。

续期订单会通过 `replaces` 指明被替换的证书；CA 不支持 ARI 时不发送该字段，CA 拒绝该引用时 ACME 客户端会去掉它并重新下单。ARI 查询失败不影响续期，仍按本地安全期限执行。服务启动时，已登记的有效证书也会立即开始检查 ARI，无需重新登记。以上过程由服务端自动完成，客户端无需修改，续期继续复用原 CSR，私钥保持不变。
