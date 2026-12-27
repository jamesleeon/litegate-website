# 本地 CA (Local CA / 自签自信任)

本地 CA 让 LiteGate **自己充当证书颁发机构**：生成一个本地 Root CA，并为本地/内网域名按需即时签发叶子证书。适合 `localhost`、`*.test`、内网域名等**公网 CA 签不了**的场景，让本地开发也能用上绿锁 HTTPS。对标 Caddy 的 `tls internal`。

> 与 ACME / On-Demand TLS 的区别：ACME 由 Let's Encrypt 等公网 CA 签发、浏览器默认信任；本地 CA 由 LiteGate 自签，需要把它的 Root CA **导入一次系统/浏览器信任库**才不会报警告。

---

## 1. 自动启用与手动配置

### 自动启用（`localhost` / `*.localhost`）

如果站点使用了 `localhost` 或 `*.localhost` 的 HTTPS（例如在 `sites/localhost.yaml` 中写 `site: https://localhost` 和 `respond: "hello world"`），且满足以下条件时，LiteGate 会**自动启用本地 CA**，作用域严格限制为 `localhost` 与 `*.localhost`：

- `config.yaml` 中未显式设置 `tls.local_ca: false`；
- `./certs` 目录和站点自身配置中尚未提供覆盖该域名的可用证书。

出于安全边界，自动启用**不会**修改操作系统/浏览器受信任根证书库（`local_ca_trust` 保持为 `false`）。如需消除浏览器自签证书警告，请显式执行 `litegate trust`（或使用 `litegate dev trust` 配合 `litegate dev`）。若想完全禁止自动签发，可在 `config.yaml` 中显式配置 `tls.local_ca: false`。

### 手动开启

如需用于 `.test`、内网域名或自定义策略，在 `config.yaml` 中显式开启：

```yaml
tls:
  local_ca: true                       # 启用本地 CA
  local_ca_domains:                    # 允许签发的域名（可选）
    - ".localhost"
    - ".test"
    - "my-app.internal"
  local_ca_trust: false                # 是否自动装入系统信任库（见第 4 节）
```

启用后：

- 首次启动会在证书目录（默认 `./certs`）生成 `local_root_ca.crt` 与 `local_root_ca.key`；
- 访问命中允许域名时，网关在内存即时签发该域名的叶子证书并完成 HTTPS 握手。

### 证书层级

| 层级 | 有效期 | 密钥 | 存放位置 | 续期 |
| :--- | :--- | :--- | :--- | :--- |
| `LiteGate Local Root CA` | 10 年 | ECDSA P-384 | 磁盘上的 `local_root_ca.crt` / `.key` | 不会自动轮换 |
| `LiteGate Local Intermediate CA` | 7 天 | ECDSA P-384 | 仅内存 | 剩余不足 2 天时轮换，每次重启也会重新生成 |
| 叶子证书（每个主机名一张） | 24 小时 | ECDSA P-384 | 仅内存 | 剩余不足 8 小时时，下一次握手重新签发 |

根证书只签中间证书，叶子证书由中间证书签发，握手时下发“叶子 + 中间证书”。客户端仍然只需信任根证书。叶子私钥泄露后最多可用 24 小时。旧版本生成的根证书（RSA 2048 / ECDSA P-256）继续可用，升级时不会被替换。

---

## 2. 字段参考

| 字段 | 类型 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `local_ca` | bool | `false` | 启用本地 CA 按需签发 |
| `local_ca_domains` | string[] | `[".localhost", ".test"]` | 允许签发的域名白名单。`.` 开头表示后缀匹配；不带点表示精确匹配（含其子域） |
| `local_ca_trust` | bool | `false` | 是否在**首次生成** Root CA 时自动装入本机系统信任库 |

`local_ca_domains: ["*.dev.test"]` 允许一级子域名（如 `app.dev.test`、`order.dev.test`），不包含 `dev.test` 和 `a.b.dev.test`。`.dev.test` 保留任意层级子域名匹配；`dev.test` 同时允许域名本身及其子域名。每个访问域名仍单独签发证书。

> `localhost`、`127.0.0.1`、`::1` 始终允许，无需显式配置。

---

## 3. 域名白名单匹配规则

- `.localhost` —— 匹配 `app.localhost`、`api.localhost` 等任意子域；
- `my-app.internal` —— 精确匹配 `my-app.internal`，也匹配其子域 `x.my-app.internal`；
- 不在白名单内的域名**不会**被本地 CA 签发（公网域名仍走 ACME）。

此白名单限制 LiteGate 正常运行时的签发请求，不能限制持有已泄露 Root CA 私钥的人。必须保护根私钥；客户端只接收根证书。

---

## 4. 信任 Root CA

浏览器默认不信任自签 CA。两种方式让它信任：

### 方式 A：自动（`local_ca_trust: true`）
LiteGate 会在**首次生成** Root CA 时尝试装入系统信任库：

- Windows：`certutil -user -addstore ROOT`（用户级，无需管理员）
- macOS：`security add-trusted-cert`（可能需要授权）
- Linux：复制到 `/usr/local/share/ca-certificates/` 并执行 `update-ca-certificates`（需要 root）

`litegate trust` 按需执行同样的操作，并额外处理使用独立信任库的浏览器：

| 浏览器信任库 | LiteGate 的处理 |
| :--- | :--- |
| Windows / macOS 上的 Firefox | 在每个配置文件的 `user.js` 中写入 `user_pref("security.enterprise_roots.enabled", true);`，让 Firefox 信任系统证书库。macOS 上若装有 Mozilla 的 `certutil`（`brew install nss`），还会把根证书直接导入每个配置文件 |
| Linux 上的 Firefox（deb、snap、flatpak） | 用 `certutil`（`libnss3-tools` / `nss-tools`）把根证书导入每个配置文件的 NSS 数据库 |
| Linux 上的 Chrome / Chromium / Edge | 用 `certutil` 把根证书导入 `~/.pki/nssdb` |

通过 `sudo` 运行时，处理的是调用者本人的配置文件。若某个配置文件的 `user.js` 显式把该选项设为 `false`，LiteGate 不会改动它，只输出警告。`litegate untrust` 会从 NSS 数据库中移除根证书，但保留 `user.js` 中的选项（它只信任系统库中已有的证书）。执行 `litegate trust` 后请重启 Firefox。

> ⚠️ **安全提示**：把 Root CA 装进系统信任库等于赋予其签发任意站点证书的能力。**仅在你自己的开发机上开启 `local_ca_trust`**，不要在共享/staging/生产环境开启。该动作只在首次生成 CA 时执行，不会每次启动重复。

### 方式 B：手动
保持 `local_ca_trust: false`，把 `./certs/local_root_ca.crt` 手动导入系统/浏览器信任库。团队共享时推荐这种方式，更可控。

---

## 5. 典型用法：本地开发 HTTPS

> **提示**：如果只是日常本机 `.localhost` 前后端开发、不需要维护 `config.yaml` 和 `sites/`，可直接使用零配置的 [本地开发代理 `litegate dev`](../03-configuration/local-development.md)（`litegate dev trust` + `litegate dev run myapp -- npm run dev`）。它使用独立的 `LiteGate Dev Local Root CA`，与主网关的 `./certs/local_root_ca.crt` 及 `litegate trust` 完全隔离。

```yaml
tls:
  local_ca: true
  local_ca_domains: [".localhost"]
  local_ca_trust: true        # 仅本机开发开启
```

```yaml
# sites/app.localhost.yaml
site: https://app.localhost
proxy: 127.0.0.1:3000
```

之后访问 `https://app.localhost` 即为受信任的 HTTPS，无证书警告。

---

## 安全说明

- Root CA 私钥保存在 `./certs/local_root_ca.key`，文件权限 `0600`，请勿外泄或提交到仓库。
- 签发受**速率限制（5/s）**与**缓存淘汰**保护，避免被构造大量不同 SNI 打爆 CPU / 内存。
- 本地 CA 仅用于本地/内网；面向公网的站点请使用 [Auto-Cert (ACME)](./auto-cert.md) 或 [On-Demand TLS](./on-demand-cert.md)。

---

## 延伸阅读
- [本地开发域名与 HTTPS (`litegate dev`)](../03-configuration/local-development.md)
- [局域网 CA 与服务间 mTLS 实战](lan-ca-and-mtls.md)
- [Auto-Cert 自动证书](./auto-cert.md)
- [On-Demand TLS 按需签发](./on-demand-cert.md)
