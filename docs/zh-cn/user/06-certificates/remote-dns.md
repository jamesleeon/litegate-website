# 内网 LiteDNS 远程证书服务

LiteGate 接收单域名 CSR，经 DNS-01 代签和续期，无需站点或 auto_cert.domains。客户端用 HTTPS 长轮询，私钥不上传。配置见 examples/certificate-service.yaml。

推荐每台设备独立 client ID、至少 32 字节随机 Token，精确 allowed_domains，例如 dns.home.example.com。公网证书名称通常公开在 CT 日志中；通配符授权仅在确有动态子域名需求时使用。

管理接口需要独立 HTTPS 证书，或仅监听回环并由 HTTPS 代理保护。cert_file/key_file 每隔最多 5 秒在新握手时重读，坏文件和半写入保留上一套；续期文件不需重启，配置和授权变化需重启。代理保留 Authorization、禁用缓存，上游响应超时至少 75 秒。

## 接口与恢复

- POST /v1/certificates：Bearer 鉴权，JSON 包含 domain 和 csr_pem；新资源 202，相同公钥返回原资源。
- GET /v1/certificates/{id}?version=...&wait=45s：版本变化返回证书和状态，无更新超时 204。
- GET /v1/certificates?domain=dns.home.example.com&wait=0s：找回自己的资源 ID 和版本。
- DELETE /v1/certificates/{id}：所属 Token 加 If-Match 当前版本。缺少版本 428，版本过旧 412。

不同公钥保持返回 409。完全丢失私钥时，停止相关客户端，显式删除登记再重新生成密钥；不必停 LiteGate 或改运行中的 JSON。删除释放配额、取消在途任务、禁止旧结果复活。未停止的客户端可能重新登记；删除不撤销已有证书。

LiteDNS 从完整 bundle 恢复缺失 key_file；保持同一云端和 key_file 修改域名时，先登记并成功加载新证书，再通过本地 key_file.registration.json 的持久化待清理列表注销旧登记。403、pending 和安装失败保留旧登记。更换云端地址不发送凭证到旧地址，身份文件丢失可手动注销或等 GC。

## 续期、状态与租期

state_file 保存 CSR、证书、状态和活跃时间。剩余有效期约三分之一时复用 CSR 续期；私钥不自动轮换，换钥采用显式删除再登记。

失败改变版本并通知 retrying、error 和 retry_at。CA 已签发而校验失败时，持久化候选，返回 validation_failed 并重验。结构、域名、公钥正确的候选达到续期点或过期后会自动替换，不再永久卡住续期；刚返回就已老化的结果按有效期窗口限速，防止时钟前跳导致循环下单。其他永久无效结果可用 litedns cert reset 重置。原有可用证书保留。

inactive_ttl 默认 720h，至少可设 24h。每次启动后的一个完整 inactive_ttl 内不会执行删除，便于长时间停机后重连和恢复误配的 ID/授权。未授权记录立即停止续期，宽限期后才可清理。GC 最多每分钟检查一次，仅有删除时复制 map。频繁重启会延迟 GC，可用显式 reset 释放配额。心跳每小时及优雅退出持久化，续期不算客户端活跃。

缓存证书不再受 LiteDNS 本机时间门禁阻断，TLS 客户端仍校验有效期。管理 HTTPS 和新证书链仍要求正确时间，不能关闭验证代替 NTP。

同域名主备推荐不同 client ID、Token、各自私钥。共用 client 须共享私钥，最多 2 个同时长轮询。每 client 最多 16 个资源，总计 1024 个、4 个并行签发，同域名在本服务内串行。

当前仅单进程文件存储，不支持多副本共享。备份状态和私钥，路径建议绝对路径。自动测试使用本地 CA，真实公开 CA / DNS Provider 仍需部署账号联调。
