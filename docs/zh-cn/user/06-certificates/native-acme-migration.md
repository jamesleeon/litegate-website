# 升级到 native ACME 引擎

lego ACME 引擎已移除。所有构建都使用内置的 `native` 引擎（`pkg/acme`），`-tags lego` 不再有任何作用。现有部署继续使用原来的 CA、ACME 账户钥和证书存储；旧版本由 lego 签出的证书照常加载，并由 native 续期。

唯一必须修改的是残留的 lego 选择：`auto_cert.acme_engine: lego` 或 `LITEGATE_ACME_ENGINE=lego` 现在会让 `litegate -t` 和启动报错，并指出是哪一项。删除该项或改为 `native` 即可。先升级一个节点，按下文验收。

本文是操作与验收步骤，不代表你的生产环境已经完成公网签发或续期验证。示例命令按 Linux、二进制名 `litegate`、已有 systemd 单元 `litegate.service` 编写；路径、服务名和示例标识请替换为实际值。容器部署对应替换单个实例并查看其日志。

## 1. 保留原状态，去掉 lego 选择

在修改前备份当前配置、证书存储及账户钥，记录运行版本、CA directory URL、证书 SAN、序列号和有效期。保持以下内容一致：

- `ca_provider`、`acme_url`、`use_staging`、已有的 `acme_profile` 和 EAB 配置。
- `auto_cert.certs_dir` / `tls.certs_dir` 的实际目录、工作目录、卷挂载、文件权限；使用 KV 时保持同一后端和证书 key prefix。
- 原账户钥、证书及其私钥、`storage_secret`。不要删除 `_acme_account*`、`_cluster_ca_provider` 或证书 bundle 来“测试切换”。
- 现有站点、SAN 分组、DNS Provider、传播参数和挑战方式。

lego 写入的证书与账户钥和 native 格式相同。升级不要求有效证书重签；已有证书仍由相同存储加载，后续新订单和续期由 native 执行。不要在同一生产存储上切换 `use_staging` 来做预检；如需 staging 练习，使用独立部署、独立存储和测试标识。

```yaml
# 仅当现有配置选择了 lego 时修改；其余字段保持原值
auto_cert:
  acme_engine: native   # 或直接删除这一行
```

非空的环境变量 `LITEGATE_ACME_ENGINE` 优先于 `auto_cert.acme_engine`。检查 systemd、容器编排及启动脚本中的环境变量：残留的 `LITEGATE_ACME_ENGINE=lego` 即使 YAML 正确也会导致启动失败，需删除或改为 `native`。

## 2. 先验证配置，再替换一个节点

在原工作目录下，用准备部署的二进制和相同配置来源执行：

```bash
litegate -version
litegate -t -config /etc/litegate/config.yaml
```

`-t` 检查配置及本地站点/Stream 配置（包括 ACME 引擎设置），不会完成 ACME 注册、DNS 写入、CA 挑战或真实续期。远程 KV 配置部署应保留现有 Consul/LiteMesh 引导参数和环境；确认输出的配置来源就是待上线来源。服务环境里设置的 `LITEGATE_ACME_ENGINE` 在交互 shell 中看不到，检查时要带上服务自己的环境。

在第一个节点换上新二进制，重启并看日志：

```bash
sudo systemctl restart litegate
sudo journalctl -u litegate -n 100 --no-pager
sudo journalctl -u litegate -f
```

确认 `ACME engine selected` 的 `engine` 为 `native`，并确认已有账户钥从存储加载。若原本有账户却提示重新生成、解密失败、CA 身份冲突或证书无法加载，先检查存储路径、权限和密钥，再开始新签发。

## 3. 分三步验收

### 复用现有证书

先访问一个已有有效证书的站点，确认链、SAN、有效期及业务请求正常。可在切换前后查看相同证书文件；此命令不读取私钥：

```bash
openssl x509 -in /var/lib/litegate/certs/app.example.com.pem -noout -serial -dates -issuer -ext subjectAltName
curl -I https://app.example.com/
```

针对单个节点验证域名 HTTPS，可用 `curl --resolve`，保留正确的域名及 SNI：

```bash
curl --resolve app.example.com:443:203.0.113.10 -I https://app.example.com/
```

地址必须替换成可到达的节点地址；不要用 `-k` 掩盖信任链或名称不匹配。如果有手工配置的站点证书，也要确认实际提供的是预期证书。仅成功加载旧证书，还没有验证 native 的签发能力。

### 验证一次真实新订单

选择一个受控的低流量测试域名，或确实需要签发的公网 IP，用现有站点配置方式或显式 `auto_cert.domains` 触发。不要为了触发订单删除在用证书。先确认下文对应挑战的网络条件，再观察订单、挑战、证书保存及 TLS 重载日志，最后从外部客户端验证实际提供的证书。

至少确认：SAN 覆盖全部请求标识、IP 在 IP SAN 中、证书链可信、有效期符合所选 profile、重启后仍能加载、DNS TXT 已正确清理。某个标识已被 CA 授权复用时，该订单可能不再执行挑战；若要验收挑战链路，使用尚未授权的新测试标识。

### 验证自动续期

保留一张由旧版本（lego 引擎）签出的受控证书，待其进入续期窗口后观察 native 完成续期；记录续期前后的序列号、`notAfter`、SAN 和对外服务结果。查找 `Certificate is expiring, renewing...`、`Certificate renewed successfully`，同时确认持久化与 TLS 重载成功。

`check_interval` 的单位是**小时**。可将试运行部署设为 `1`，但它只提高检查频率，不会强制所有证书立即续期。实际续期窗口为 `min(renew_days 天, 证书完整有效期 / 3)`。当前 CLI 没有 `renew --force` 命令；完整验收需要覆盖真实续期窗口。只完成新签发时，应明确记录“自动续期尚未观察”，不能据此宣布续期验证通过。

## 4. DNS-01：公网、内网与分区 DNS

沿用原 DNS Provider 与凭据。确认所用发行版已编入该 Provider，同一 SAN 组命中同一挑战 Provider；泛域名必须用 DNS-01。公网 CA 必须能在公网 DNS 视图看到 TXT；业务服务器位于内网不影响这种方式。[Let's Encrypt 挑战说明](https://letsencrypt.org/docs/challenge-types/) 也说明了 DNS 委托及多值 TXT 的使用。

私有 CA 使用内部 DNS 时，LiteGate 的 CNAME/zone 查询、传播检查和 CA 查询必须看到同一份有效记录。分区 DNS（split horizon）中，只在内部解析器查到 TXT 不能证明公网 CA 能看到它。可按部署设置全局 `propagation_dns`，或在 Provider `config` 中用 `recursive_nameservers` 覆盖；不要把公共解析器机械套用到私有 zone。

```yaml
# 合并到原有 Provider 的 config，保留凭据与其他配置
config:
  timeout: "15m"
  polling_interval: "10s"
  # recursive_nameservers: "10.0.0.53:53"  # 仅适合对应的内部 DNS 视图
```

默认传播检查直接查询 zone 的全部权威 DNS（与 CA 看到的一致），不向递归 DNS 查询 TXT，避免写入后过早查询得到的 NXDOMAIN 被公共 DNS 按否定缓存时间（常见 10 分钟）缓存；只有设置 `disable_complete_propagation` 时才改为检查递归 DNS。Provider 自带检查器时使用其实现。防火墙应允许所需 DNS 路径，`dns_transport: tcp` 可用于 TCP DNS，但不能清除缓存。改为检查递归 DNS 时，若同名 TXT 的 TTL 为 600 秒，`timeout` 应覆盖剩余缓存时间并留余量。native 整单预算至少 10 分钟，包含传播 timeout、有效固定等待及额外 2 分钟；调用方更短的截止时间仍会提前终止。

按需签发的前置授权、加锁及已有证书读取仍有 2 分钟准备预算；实际 native 签发使用独立的订单预算，长 DNS 传播不再被该固定 2 分钟截断。关闭、父请求截止或丢失分布式锁仍可取消操作。传播可能耗时数分钟时，生产应提前准备证书，不要依赖首个浏览器握手等待全程。

`propagation_wait: "0s"` 配合 `skip_propagation_check: "true"` 表示立即跳过本地传播检查；单独设置 skip、未设置等待时不生效。跳过检查仍需 CA 验证 TXT，并不会绕过 split horizon、错误 zone 或尚未传播的问题。生产试运行保留检查；只有已确认 CA 可见性、明确接受失败风险时才考虑固定等待加 skip。不要通过关闭检查掩盖错误的 DNS 视图或缺失的权威应答。

## 5. 公网 IPv4 / IPv6

native 引擎支持 IP 证书。具体公网 IP 的 HTTPS 站点、启用自动证书并列出 IP 的 Stream，或显式 `auto_cert.domains` 都可触发申请；DNS 通配授权不覆盖 IP。下面的地址仅是保留格式示例，必须替换为你控制的真实公网 IP：

```yaml
auto_cert:
  enabled: true
  acme_engine: native
  ca_provider: letsencrypt
  domains: ["203.0.113.10", "2001:db8::10"]
  default_challenge: tls-alpn
  check_interval: 1
```

IPv6 配置填写裸地址，不加 `[]`、端口或 `%zone`。HTTP-01 要求 CA 到达 TCP 80；TLS-ALPN-01 要求 CA 到达 TCP 443 并协商 `acme-tls/1`。IP 不能使用 DNS-01，反向 DNS 记录也不能代替 IP 控制权验证，见 [RFC 8738](https://www.rfc-editor.org/rfc/rfc8738.html)。普通 HTTPS 请求成功并不能单独证明 TLS-ALPN 挑战能通过前置代理。

未指定 `acme_profile` 时，仅 Let's Encrypt 正式/staging 的 IP 订单自动选择 `shortlived`；域名订单及其他 CA 保留默认行为。显式 profile 的值须由对应 directory 公布。[Let's Encrypt profiles](https://letsencrypt.org/docs/profiles/) 当前列出 `shortlived` 为 **160 小时**。默认 `renew_days: 10` 会被三分之一窗口限制到到期前约 53 小时 20 分钟；建议每小时检查并观察至少一次自动续期。

IP 客户端通常无 SNI，LiteGate 按连接本地目的 IP 选择证书及站点 TLS 策略。若 NAT/LB 将公网目的 IP 改写为另一个私网 IP，当前不能从私网地址自动推断公网 IP。终止 TLS 的连接需保留与证书对应的目的地址，或由前置代理终止 TLS。公网签发成功并不代表任意 NAT 拓扑都能提供该证书。

## 6. 私有 CA、内部 IP 与 Local CA

内部 IP 需要支持 IP 标识符的私有 ACME CA 或对应 issuer 插件；不要提交给不支持该地址的公共 CA。站点/Stream 自动收集在默认或命名公网 CA 下仅纳入公网 IP，排除回环、私网、链路本地、CGNAT、多播及未指定地址；显式自定义 `acme_url` 或 issuer 可使用内部 IP。此规则限制自动收集：显式 `auto_cert.domains` 或受管组仍保留签发意图，并不保证公共 CA 会接受其中的内部地址。

```yaml
auto_cert:
  enabled: true
  acme_engine: native
  ca_provider: custom
  acme_url: "https://ca.internal.example/acme/directory"
  acme_ca_cert: "/etc/litegate/acme-and-issuer-roots.pem"
  domains: ["10.0.0.10", "fd00::10"]
  default_challenge: http
  check_interval: 1
  # acme_profile: "your-ca-profile"  # 仅填写该 CA 公布且需要的值
```

`acme_ca_cert` 接受 PEM 文件或内联 bundle，在进程的系统根基础上追加信任根，供 ACME 服务 HTTPS 连接和签出证书链验证使用。如果服务 TLS 根与签发 CA 根不同，两者都放入同一 bundle；客户端也要信任签发 CA。此选项不关闭验证，也不修改操作系统信任库。私有 CA 不会被自动强制使用 `shortlived`，而且仍需从 CA 到目标 IP 的挑战网络路径。

已启用 `tls.local_ca` 且名称/IP 命中其允许范围时，如未配置显式 ACME 组，Local CA 优先，站点/Stream 不会隐式把它交给 ACME。`auto_cert.domains` 或已启用的受管 DNS 组明确表示 ACME 意图，仍按该组申请；若希望这些名称使用 Local CA，应移除对应 ACME 组。Local CA 关闭不会阻止公网 IP 的自动申请。Local CA 自己签发，不经过 ACME，不能作为 native 签发验收样本；配置与信任方式见 [Local CA](local-ca.md)。

## 7. 集群逐节点升级与回退

先确认所有节点共享同一证书存储、账户钥、CA 身份和 `storage_secret`，以及一致的标识授权、挑战方式和 DNS 配置。证书共享还需要挑战共享：使用实现共享挑战存储的 Consul/LiteMesh 后端时，启动日志会出现 `ACME HTTP-01/TLS-ALPN-01 challenges are shared through cluster storage`。仅复制证书文件不等于共享正在进行的挑战。

先升级一个节点，验证其旧证书加载和实际服务，再安排一次由 native 执行的新订单及续期。共享存储中订单可能由仍在运行旧版本的节点取得锁；仅看到共享证书更新不能证明 native 签发成功，应核对执行订单的节点及其引擎日志。HTTP-01/TLS-ALPN-01 的挑战请求可能被分配到任意节点，需确认每个入口都能应答；未具备共享挑战能力的旧节点，应先统一升级能力或把测试标识的挑战流量固定到试运行节点。

验收完成后再逐节点扩大。遇到持续挑战失败、续期失败、证书加载失败或线上 TLS 回归时，把该节点回退到升级前的发行版二进制，使用它升级前的配置，按原方式重启。新版本无法再切回 lego。账户、CA、存储、证书和 `storage_secret` 保持原值；无需撤销或删除 native 已签出的有效证书，旧版本可以继续加载和续期。记录失败时间、节点、引擎、标识、挑战类型、CA 错误及 DNS 传播观测，不在报告中暴露私钥或 DNS API 凭据。

## 相关配置

- [证书申请指南](certificate-application-guide.md)
- [全局 Auto-Cert 配置](../03-configuration/global-config.md)
- [DNS Provider](dns-providers.md)
- [集群状态与高可用](../10-deployment/ha-state.md)
- [CLI 参考](../01-getting-started/cli-reference.md)
