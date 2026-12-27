# Auto-Cert (自动化证书管理)

LiteGate 内置了高性能的 ACME 客户端，支持从 Let's Encrypt 等机构自动申请、部署并续期 SSL 证书。它是实现全站 HTTPS 的核心组件。

---

## 1. 核心特性

- **零人工干预**: 证书每日检查，在剩余时间小于等于 `min(renew_days, 证书总有效期 / 3)` 时自动触发续期（`renew_days` 默认为 10 天），无感切换。
- **多 CA 支持**: 除 Let's Encrypt 外，还支持 ZeroSSL、Google Trust Services 及任意自定义 ACME 服务。
- **集群级共享**: 在 Litemesh 模式下，证书存储在分布式 KV 中，所有网关节点共享同一份证书，避免重复申请触发频率限制。
- **多种验证方式**: 支持 HTTP-01（80 端口）、TLS-ALPN-01（443 端口，无需 80/DNS）和 DNS-01（支持泛域名）。

---

## 2. 启用配置

### HTTP-01 验证 (单域名)
适用于网关 80 端口已公网可用的场景。

```yaml
site: example.com
https: true # 开启此项即自动激活 Auto-Cert
routes:
  - name: my-app
    match: {path_prefix: "/"}
    proxy: ["localhost:8080"]
```

### TLS-ALPN-01 验证 (无需 80 端口，走 443 端口)
适用于运营商/云防火墙**封禁 80 端口**，或者纯 HTTPS 网关不希望对外暴露 80 端口，且**无需配置 DNS API 凭证**的场景。
CA 会直接向目标域名的 443 端口发起 TLS 握手，协商 `acme-tls/1` 协议完成所有权验证。

```yaml
# config.yaml
auto_cert:
  enabled: true
  email: "admin@example.com"
  default_challenge: "tls-alpn"  # 将默认非 DNS 域名的挑战类型设置为 tls-alpn（默认为 http）
```

挑战方式按域名选择：被已启用的 `dns_providers` 条目匹配的域名一律走 DNS-01，其余域名统一使用 `default_challenge`。目前不支持按单个域名在 HTTP-01 与 TLS-ALPN-01 之间单独指定。若所选方式在发布挑战或 CA 校验阶段失败（例如 80 端口被封），原生引擎会用另一种方式重新下单一次；限流和账户配置错误不会触发回退。回退也失败时，这些域名 24 小时内不再回退，避免消耗 CA 的失败校验配额。

> **注意**：
> - 宿主机外部的 443 端口必须能够直通/映射到 LiteGate 的 HTTPS 监听端口；
> - 根据 ACME 规范（RFC 8737），TLS-ALPN 验证仅支持单域名或 SAN 多域名，**不支持泛域名通配符**（泛域名必须使用 DNS-01）。

### DNS-01 验证 (泛域名)
适用于需要申请 `*.example.com` 或内网环境无法开放 80 端口的场景。

需要在 `config.yaml` 中配置 DNS Provider：

```yaml
auto_cert:
  enabled: true
  email: "admin@example.com"
  dns_providers:
    - name: "aliyun"
      type: "aliyun"
      enabled: true
      config:
        access_key_id: "LTAI..."
        access_key_secret: "..."
```

域名与供应商的映射写在 `config.yaml` 的 `dns_providers` 下：

```yaml
# config.yaml
auto_cert:
  enabled: true
  email: "you@example.com"
  dns_providers:
    - name: "aliyun-main"
      type: "aliyun"
      enabled: true
      domains: ["*.example.com", "example.com"]
```

> **安全最佳实践：不要在配置文件里写明文 AK/SK**
> - **首选：密文配置（`enc://`）**：用 `litegate secret encrypt` 把 AK/SK 加密成密文写进 yaml，私钥只留在网关本机，yaml 可以放心流转。详见 [密文配置（Sealed Secrets）](sealed-secrets.md)。
> - **需要集中管理多台网关的凭据**时，可配合 [CredKeeper 凭据托管服务](credkeeper.md) 使用。


---

## 3. 选择证书颁发机构 (CA)

默认使用 Let's Encrypt。通过 `ca_provider` 可切换到其它机构，LiteGate 会自动选用对应的 ACME 目录地址，并为每个 CA 单独保存账号私钥（互不干扰）。

```yaml
auto_cert:
  enabled: true
  email: "you@example.com"
  ca_provider: "zerossl"   # letsencrypt(默认) / zerossl / google / custom
```

| `ca_provider` | 内置 ACME 地址 | 是否需要 EAB |
| :--- | :--- | :--- |
| `letsencrypt`（默认） | `https://acme-v02.api.letsencrypt.org/directory` | 否 |
| `zerossl` | `https://acme.zerossl.com/v2/DV90` | **是** |
| `google` | `https://dv.acme-v02.api.pki.goog/directory` | **是** |
| `custom` | 由 `acme_url` 指定 | 视服务而定 |


### 多 CA 自动故障切换与密钥算法

`ca_providers` 按用户配置的顺序尝试，成功后立即停止。首次申请、自动续期、手动重签和 CSR 签发都使用相同顺序。下面仅为示例，可以自由调整优先级：

```yaml
auto_cert:
  enabled: true
  email: ""
  key_algorithm: ecdsa
  key_curve: P384
  ca_providers:
    - provider: letsencrypt
    - provider: google
      eab_kid: "your-google-eab-id"
      eab_hmac: "your-google-eab-key"
```

列表项支持 `provider`、`eab_kid`、`eab_hmac`、`acme_profile`，以及自定义 CA 的 `acme_url`、`acme_ca_cert`、`acme_headers`。Google/ZeroSSL 必须在自己的条目中配置 EAB，凭据不会从其他 CA 或旧的顶层字段继承。条目的 `acme_profile` 优先于全局配置；`use_staging` 和验证方式仍使用全局配置。Google 测试环境需要对应的测试 EAB。

非空列表替代原有顶层 CA、URL、EAB、信任根和请求头配置；不配置列表时，原有单 CA 配置继续有效。列表不能与插件 `issuer` 同时使用，也不能重复配置同一 CA（`google` 与 `gts` 是别名）。

| 字段 | 支持值 | 默认行为 |
| --- | --- | --- |
| `key_algorithm` | `rsa`、`ecdsa` | ECDSA P-384（只写 `key_size` 时视为 RSA） |
| `key_size` | `2048`、`3072`、`4096` | 仅 RSA，默认 2048 |
| `key_curve` | `P256`、`P384`（也接受 `P-256`、`P-384`） | 仅 ECDSA，默认 P384 |

算法配置作用于本机生成的网站证书密钥，不改变 ACME 账户密钥或 CA 自己的签名算法。更改算法不会立即重签有效证书；正常续期时，旧密钥不符合显式配置才生成新密钥，手动重签则立即使用新配置。未配置算法时，正常续期会自动将存量 ECDSA P-256 密钥升级为 ECDSA P-384，同时继续复用现有的 RSA 与 ECDSA P-384 密钥（如需保留 P-256，可显式设置 `key_curve: P256`）。外部 CSR 使用调用方提供的公钥。

每个 CA 独立保存账户密钥，在任何注册请求之前持久化，支持 `storage_secret` 加密和重启复用。备用 CA 签发的有效证书继续使用，不会因为它不是首选 CA 而反复重签。下一次需要申请或续期时，按配置顺序尝试当前可用的 CA，跳过仍在冷却的条目；不会因为切换 CA 而降低用户指定的算法。每个 CA 有独立的订单超时预算，调用方取消或实例关闭时停止整条链。全部失败后保留原证书、记录各 CA 错误，并沿用现有退避重试机制；仍需在原证书过期前成功签发，才能维持有效证书。

#### 何时切换 CA

| 失败情况 | 行为 |
| --- | --- |
| CA 网络不可达、服务端错误、订单超时、CAA 拒绝、无可用验证方式或签发阶段失败 | 尝试下一个 CA |
| CA 限流 | 记录固定的可重试时间后尝试下一个 CA；优先遵守未来的 `Retry-After`，未提供有效时间时冷却 1 小时 |
| 账户配置错误，例如无效邮箱或缺少 EAB | 当前 CA 冷却 24 小时，并尝试下一个；应修正配置后重启 |
| 签发的证书链依赖 ECDSA P-256 CA（见下文） | 弃用该证书并尝试下一个 CA；24 小时内不再用同类密钥向该 CA 下单 |
| DNS 写记录失败、传播检查失败或明确的域名验证失败 | 停止本次回退，先修复域名或验证环境；超时仍按上述超时回退规则处理 |

冷却状态按 CA 保存在当前进程内，重启后重置，不跨节点共享。它与证书管理器的申请退避共同生效，不保证冷却结束后立即发起订单。限流等待时间不会因读取冷却状态而重新起算。停止回退时仍保留此前各 CA 的错误，便于排查。

**已有存储的迁移：** 有序列表写入 `_cluster_ca_provider` 元数据，防止集群节点使用不同顺序。仅将旧单 CA 写法改为等价的单元素列表，标识不变，无需重置元数据。改为多 CA、修改顺序或更换实际 CA 时，应先停止使用该存储的节点，备份并删除此元数据，再用一致配置启动全部节点。保留证书及 `_acme_account*` 账户文件。本地磁盘中已有的 CA 元数据也执行此一致性检查。

这些全局设置修改后需要重启。`litegate -init` 生成的全局模板已包含列表和密钥策略的注释示例；通过 MCP 可使用 `get_gateway_config_schema` 查看配置说明，再校验、保存全局配置。

### 拒绝 ECDSA P-256 CA

Chrome 计划从 2027-03-15 00:00 UTC 起拒绝依赖 ECDSA P-256 根或中间 CA 且链到 Chrome Root Store 的 TLS 证书，包括此前签发的证书。网站叶证书的 P-256 密钥及本地信任的私有 PKI 不受这项政策影响。[Chrome 公告](https://blog.google/security/keeping-https-connections-safe-in-chrome/)

启用策略后，LiteGate 优先选择同一 ACME 订单中可在本机验证且无需 P-256 CA 的链，包括 CA 提供的替代链。在同等条件下优先采用 `preferred_chain`。如仍依赖 P-256 CA，则尝试下一家 CA。所有 CA 都失败时保留已有证书并退避重试，首次申请会失败。

本机信任库可能与 Chrome Root Store 不同。若完整路径无法验证，内置公共 CA 的生产端点会返回独立的链验证错误并尝试下一家 CA。请检查本机根证书和中间链。自定义及测试端点记录未知状态，并按已提供的 CA 公钥判断。

```yaml
auto_cert:
  reject_p256_ca: true   # 省略时：内置公共 CA 启用，自定义与测试环境 CA 不启用
  ca_providers:
    - provider: google
      eab_kid: "your-google-eab-id"
      eab_hmac: "your-google-eab-key"
    - provider: letsencrypt
```

- 同一 CA 因此被拒后，24 小时内（进程重启后重新计算）不再用同类密钥（ECDSA 或 RSA）向它下单，避免消耗签发额度。
- 建议至少配置一个备用 CA。只有一个 CA 且它仍用 P-256 CA 签发时，续期会一直失败，旧证书到期后网站将无法访问；紧急情况下可设 `reject_p256_ca: false` 暂时接受。
- 启用策略后，依赖 P-256 CA 且有效期跨过截止日的 ACME 托管证书按指纹分批提前续期，时间在截止日前 14 至 30 天之间。更早的正常续期照常进行。混合 CA 配置下，若无法识别签发方，仅在所有候选 CA 都要求迁移时提前续期。插件、手动加载及 Kubernetes Secret 证书仅审计，请单独核对实际部署的链。

### EAB（外部账号绑定）

ZeroSSL 与 Google Trust Services **强制要求** EAB 凭证。请先到对应控制台获取 `eab_kid` / `eab_hmac`，并在配置中成对填写：

```yaml
auto_cert:
  enabled: true
  email: "you@example.com"
  ca_provider: "zerossl"
  eab_kid: "your-key-id"
  eab_hmac: "your-hmac-key"
```

> 提示：若选择 zerossl/google/gts 却未配置 EAB 凭证（eab_kid/eab_hmac），LiteGate 将在启动初始化时直接报告配置错误并拒绝启动。

### 自定义 ACME 服务

私有 CA 或 step-ca 等场景，使用 `custom` 并填写 `acme_url`（必填）：

```yaml
auto_cert:
  enabled: true
  ca_provider: "custom"
  acme_url: "https://ca.internal.example.com/acme/acme/directory"
  acme_ca_cert: "/etc/litegate/private-acme-root.pem"
  acme_headers:
    X-Lito-Token: "your-private-ca-token"
```

> [!TIP]
> **关于 custom CA 升级迁移**
> - 从新版本起，`custom` 模式的全局 CA 校验和账号私钥加入了对 `acme_url` 的 SHA256 哈希作为唯一身份后缀进行强隔离。
> - 如果您是从旧版本（旧版本使用统一的 `"custom"` 作为元数据）升级，启动时可能会被集群 CA 一致性冲突校验（`_cluster_ca_provider` 不匹配）拦截。
> - **解决方法**：升级前，只需手动删除存储（Consul / Litemesh 或者是本地磁盘）中的系统元数据键 `_cluster_ca_provider`（如本地磁盘 `certs_dir` 目录下的 `_cluster_ca_provider.pem` 和 `_cluster_ca_provider.key` 两个系统文件），再次启动即可自动完成无缝迁移。
> - **已有证书重签说明**：仅修改 `acme_url` 时，处于有效期内的已有域名证书**不会被自动强制重签**。若希望立刻将已有域名证书全部切换至新的 Custom ACME 服务端下，可在更改配置的同时，手动在存储中删除对应的旧域名证书（如本地磁盘 `certs_dir` 目录下的 `example.com.pem` 和 `example.com.key` 文件，或者 Consul / Litemesh KV 中对应的 domain bundle 键），网关下次运行即可立即自动完成换签。

---

## 4. 证书存储路径与安全加密

证书及 ACME 私钥默认存储在配置文件指定的 `certs_dir` 目录下：

```text
certs/
├── example.com.pem     # 包含完整证书链
└── example.com.key     # 证书私钥
```

### ACME 账号私钥安全加密

为了避免 ACME 账号注册私钥明文落盘或未加密存储在 Consul/Litemesh 等共享 KV 中引发的安全隐患，建议在全局配置 `config.yaml` 的 `auto_cert` 块中配置 `storage_secret` 对称加密密钥：

```yaml
auto_cert:
  enabled: true
  certs_dir: "./certs"
  storage_secret: "a-secure-32-character-long-secret-key-here!" # 对称密钥，长度需 >= 32 字节
```

- **持久层强加密**：配置 `storage_secret` 后，申请证书所需的全局 ACME 账号私钥（Let's Encrypt 对应键 `_acme_account`，其它 CA 为 `_acme_account_<provider>`，如 `_acme_account_zerossl`，各 CA 互相隔离）以及**域名证书私钥**在保存到持久存储（如共享 Consul/Litemesh KV 存储）之前，均会先通过 AES-256-GCM 算法进行高强度对称加密，默认写入 `LG_ENC_001`。确认所有节点均可读取 v2 后，设置 `LITEGATE_STORAGE_WRITE_VERSION=2` 可写入 `LG_ENC_002`。
- **Fail-Closed 故障防御**：若配置了 `storage_secret` 但在持久化时因密钥长度不足等引发加密失败，系统将执行 Fail-Closed 阻断，拒绝明文落盘并报错，消除明文兜底存储漏洞。
- **缺少解密密钥时拒绝启动**：账户密钥已加密而启动配置未提供 `storage_secret` 时，单 CA 和列表模式均直接报错，保留原有密文，不生成明文新账户覆盖它。所有共享存储的节点应使用相同密钥。
- **更换密钥前先备份**：非空 `storage_secret` 无法解开旧账户密钥时，现有恢复逻辑会生成替代账户密钥并用当前密钥加密保存。这会更换 ACME 账户，可能需要重新取得 Google/ZeroSSL 的一次性 EAB 凭据；误配时应恢复正确的旧密钥，而不是把它当作无损轮换流程。
- **平滑无感升级**：当网关中存有先前保存的明文 ACME 私钥或域名证书私钥，一旦在 `config.yaml` 中追加定义了非空 `storage_secret` 并在启动或加载时检测到明文，网关在成功将其加载到内存的瞬间，会立即执行 AES 对称加密并覆写回持久化存储层。
- **本地磁盘镜像与同步加密**：本地磁盘上的证书私钥文件（`example.com.key`）仍将保持明文并受严格的 `0600` 文件权限保护（以满足 TLS 握手的高速加载需求）。但是在执行证书同步推送（如 `SyncCertificatesToLitemesh`）上传至 Litemesh KV 存储时，网关会自动使用 `storage_secret` 对私钥进行 AES 加密后再进行分发存储，防止在共享 KV 注册表中发生私钥明文泄漏。

---

## 5. 常见问题排查

### 证书申请一直处于 Pending 状态？
1.  **检查 80 端口**: 如果是 HTTP-01 验证，请确保公网能访问到网关的 80 端口。
2.  **检查 DNS 解析**: 域名 A 记录必须已经指向网关 IP。
3.  **检查频率限制**: Let's Encrypt 对单一域名有每周申请次数限制。

### 如何强制续期？
删除对应的证书及私钥文件（如本地磁盘 `certs_dir` 目录下的 `example.com.pem` 和 `example.com.key`，或者 Consul/Litemesh KV 中对应的 domain bundle/key 键）并重启 LiteGate，网关会立即进入申请流程。

---

## 延伸阅读
- [配置全局 Auto-Cert 参数](../03-configuration/global-config.md)
- [生产环境部署建议](../10-deployment/production.md)


## CAA 签发前检查

首次申请和续期都会在注册账户、创建订单之前检查 DNS CAA 授权。检查使用 ACME 目录声明的 `caaIdentities`，沿域名父级查找最近生效的记录，并跟随查询中的 CNAME；通配符优先使用 `issuewild`，没有时使用 `issue`。

- 明确不允许当前 CA：跳过该 CA；配置了 `ca_providers` 时继续尝试下一家。全部失败时，错误包含域名、生效记录及来源和授权记录示例。
- 没有相关限制：继续申请。每次尝试重新查询，不缓存拒绝结果。
- DNS 查询失败、预检查超过 8 秒、CA 没有声明身份或遇到无法确定的扩展：交给 CA 实际校验，不阻断申请。
- Let's Encrypt 的 `validationmethods` 会与本次验证方式比较；`accounturi` 仅在已知账户 URL 时比较，未知时交给 CA。其他 CA 的附加参数由 CA 校验。

查询使用 DNS 服务商配置的 `recursive_nameservers` / `dns_transport`，未配置时使用全局 `propagation_dns` / `dns_transport` 和默认解析器。预检查通过不代表一定能签发，CA 仍独立执行最终校验。CAA 规则参考 [RFC 8659](https://www.rfc-editor.org/rfc/rfc8659.html) 和 [Let's Encrypt CAA 文档](https://letsencrypt.org/docs/caa/)。

## ACME 出站代理

```yaml
auto_cert:
  proxy: http://127.0.0.1:8080
```

`auto_cert.proxy` 仅用于 LiteGate 向 ACME 服务发送的申请、续期等请求，支持 `http://`、`https://`、`socks5://` 和 `socks5h://`，可在 URL 中提供代理用户名和密码。配置后优先使用指定代理（不受 `NO_PROXY` 影响）；未配置或为空时保留环境变量 `HTTP_PROXY`、`HTTPS_PROXY`、`NO_PROXY` 的行为。多个 CA 共用此设置；DNS 服务商 API 和站点反向代理不使用此设置。地址无效会在配置校验时报告错误。

HTTP-01 验证的方向与出站请求不同：证书机构访问 `http://你的域名/.well-known/acme-challenge/<token>`，公网 80 端口的请求必须能到达 LiteGate 的验证处理器。若前面有负载均衡器或反向代理，应将此路径转发到 LiteGate。配置出站代理不会将验证请求引向该代理，也不能解决 LiteGate 无公网入站入口的问题；这种场景可以考虑 DNS-01。

## 申请故障恢复与集群状态

签发结果会先保存在证书目录的 `_pending/` 中，再提交到权威存储并同步本地文件。保存失败后优先重试同一证书，避免再次下单；配置了 `storage_secret` 时，待保存私钥同样加密。恢复需要保留证书目录、其中的 `_automation_node_id` 和原密钥。不要让多个进程共同写一个本地证书目录；多副本应使用 Consul 或 LiteMesh 存储。

失败退避、CA 冷却和按需签发额度保存在 `_automation_state_v1` 元数据中。Consul/LiteMesh 部署通过分布式锁及受保护写入共享这些状态。元数据不可读或损坏时不会开始新订单；修复存储后再重试。已签发但未提交的记录由原节点恢复，其他节点不会重复申请。进程在未确认的订单中退出时，预留记录会暂缓后续订单 30 分钟。

```yaml
auto_cert:
  enabled: true
  require_shared_challenges: true
  preferred_chain: "ISRG Root X1"
```

`require_shared_challenges` 默认为 `false`。设为 `true` 后，HTTP-01/TLS-ALPN-01 必须先成功写入共享挑战存储，再通知 CA 验证；仅使用本地磁盘且没有共享挑战存储时，这两种验证会被拒绝。DNS-01 不受此开关影响。`preferred_chain` 按根证书名称选择 CA 提供的有效替代链（会跳过校验失败的替代链并在无有效匹配时回退默认链）；未设置 `preferred_chain` 时，LiteGate 优先使用符合拒绝策略的默认链。链中存在 ECDSA P-256 CA 时的处理见上文 `reject_p256_ca`。

续期会查询 ARI 建议窗口，并在窗口内按证书指纹分散执行；CA 不支持或查询失败时回退到本地续期窗口，ARI 不会延后本地安全期限。实际检查间隔不超过一小时，`check_interval` 仍以小时配置。DNS TXT 清理失败会在本次清理预算内最多尝试三次；最终失败保留诊断警告，不影响已经签出的证书。

证书重载会保留仍然有效的旧内存证书，直至对应文件恢复；删除证书文件仍会撤下该证书。签发成功还必须完成存储、加载与指纹确认，才记录为已生效。

管理员可通过 MCP `inspect_certificate` 获取 SHA-256 指纹，再调用 `replace_and_revoke_certificate`，提供 `domain` 和 `fingerprint`。该操作先申请并激活替代证书，再使用原证书私钥撤销指定旧证书；替换失败时不撤销旧证书。仅适用于原生 ACME 签发，CA 撤销失败会明确返回“替代已生效、原证书撤销失败”；原证书保存在 `_revocations/`，保留该目录后可使用同一指纹重试。
