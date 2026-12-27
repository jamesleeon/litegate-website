# 使用固定本地域名开发（`litegate dev`）

`litegate dev` 为本地开发应用提供固定的 `.localhost` HTTPS 域名（默认 `443` 端口，支持 HTTP/2 与 TLS）。它使用独立的本机回环代理、隔离的 Dev Root CA 和独立状态目录，**不读取 `config.yaml`**，也不写入生产站点目录、Consul 或 LiteMesh KV。

---

## 30 秒上手

```bash
# 1. 首次安装隔离的本地开发根证书到系统信任库
litegate dev trust

# 2. 启动应用或零后端直接发布 respond
litegate dev run myapp -- npm run dev
# -> https://myapp.localhost

# 或者无需任何后端服务，直接发布到 https://localhost：
litegate dev respond localhost --body "hello world"
# -> https://localhost

# 3. 排查连通性、Dev CA 有效期与系统信任状态
litegate dev doctor
```

---

## 命令、参数与环境变量速查

### 子命令

| 命令 | 说明 |
| :--- | :--- |
| `litegate dev run <name> [flags] -- <cmd...>` | 分配空闲端口启动应用并注册 `localhost` 或 `<name>.localhost`，退出时自动清理临时路由 |
| `litegate dev alias <name> --upstream <url> [flags]` | 为已运行的本地 HTTP/HTTPS 服务保存持久别名 |
| `litegate dev respond <name> [--body TEXT] [--status 200] [--content-type TYPE]` | 无需启动后端进程，直接由代理返回持久的内置响应（支持 `localhost` 与 `mock.api` 等子域） |
| `litegate dev remove <name>` | 删除静态别名或 `respond` 路由（代理停止时也可执行）；`run` 启动的路由需通过停止对应命令释放 |
| `litegate dev list` | 列出当前已注册域名与目标 |
| `litegate dev doctor` | 检查代理连通性、Dev CA 状态、真实 TLS 握手信任、`.localhost` 解析与上游 TCP |
| `litegate dev stop` | 仅停止共享后台代理（已启动的应用保持运行，静态别名保留） |
| `litegate dev trust` | 将隔离的 Dev Root CA 安装到系统信任库（Linux 同步支持 NSS） |
| `litegate dev untrust` | 从系统信任库与 NSS 中移除 Dev Root CA |
| `litegate dev proxy` | 前台运行共享代理（Windows Job 禁止脱离时可在独立终端运行） |

### 常用参数

| 参数 | 默认值 | 说明 |
| :--- | :--- | :--- |
| `--port` | HTTPS `443` / HTTP `80` | 代理主监听端口（如 `--port 8443`） |
| `--http` | `false` | 切换为纯明文 HTTP 模式（默认 `80` 端口） |
| `--http-port` | `0`（关闭） | 仅 HTTPS 模式可用：开启伴随 HTTP 端口，对合法 `.localhost` 返回 `307` 临时跳转 |
| `--app-port` | `0`（自动分配） | 显式指定子应用监听端口（仅 `run`） |
| `--upstream` | — | 回环上游地址，支持 `http://` 与 `https://`（仅 `alias`） |
| `--insecure-upstream` | `false` | 跳过本地自签 `https://` 上游的证书校验（仅 `alias`） |
| `--body` | `"hello world"`（`204`/`304` 为空） | 内置静态响应体，上限 64 KiB（仅 `respond`） |
| `--status` | `200` | HTTP 状态码 `200`–`599`（仅 `respond`） |
| `--content-type` | `text/plain; charset=utf-8` | 响应 `Content-Type`（仅 `respond`） |
| `--state-dir` | `<UserConfigDir>/litegate/dev/<scheme>-<port>` | 自定义代理状态目录；此时默认 CA 目录为 `<state-dir>/ca` |
| `--ca-dir` | `<UserConfigDir>/litegate/dev/ca` | 自定义 Dev Root CA 目录（不适用于 `--http` 与 `untrust`） |

### 环境变量

| 变量 | 作用范围 | 说明 |
| :--- | :--- | :--- |
| `LITEGATE_DEV_PORT` | CLI 输入 | 全局默认主端口；显式 `--port` 优先 |
| `LITEGATE_DEV_HTTP` | CLI 输入 | 设为 `1`/`true`/`yes` 默认启用 `--http` 模式 |
| `LITEGATE_DEV_HTTP_PORT` | CLI 输入 | HTTPS 模式默认伴随 `307` 跳转端口；切回 `--http` 时会自动忽略此环境变量（但显式传入 `--http --http-port` 仍报错） |
| `PORT` / `HOST` | 注入子进程 | 由 `run` 自动设置（`HOST=127.0.0.1`） |
| `LITEGATE_DEV_URL` | 注入子进程 | 子进程可直接使用，如 `https://myapp.localhost` |
| `NODE_EXTRA_CA_CERTS` | 注入子进程 | HTTPS 模式下当父环境未设置时自动注入 Dev Root CA 路径；**绝不覆盖** `SSL_CERT_FILE` 或 `REQUESTS_CA_BUNDLE` |

```bash
# 示例：统一使用非特权端口与 307 跳转
export LITEGATE_DEV_PORT=8443
export LITEGATE_DEV_HTTP_PORT=8080
litegate dev list
```

PowerShell 使用 `$env:LITEGATE_DEV_PORT = '8443'`。

---

## 信任本地开发根证书（HTTPS）

首次使用 HTTPS 模式前，将隔离的 Dev Root CA 安装到本机信任库：

```bash
litegate dev trust
# 如需移除：
litegate dev untrust
```

Dev Root CA 使用 **ECDSA P-384**，带有 SKI/AKI 与 **X.509 Name Constraints（仅允许 `localhost` / `.localhost`）**，即使本机根私钥泄露也无法签发公网域名证书。CA 默认保存在 `<UserConfigDir>/litegate/dev/ca`，与主网关的 `./certs/local_root_ca.crt` 及 `litegate trust` 使用完全不同的 Common Name 和 Linux 锚点文件名，互不覆盖。

- **Windows**：安装到当前用户的根证书存储，无需管理员权限。
- **macOS / Linux**：需要管理员权限（如 `sudo litegate dev trust`）。在 Linux 上使用 `sudo` 时，会自动解析 `SUDO_USER` 的真实用户家目录并通过 `sudo -u` 同步其 `~/.pki/nssdb`（供 Chrome/Chromium/Edge/Firefox 使用）；若检测到 `~/.pki/nssdb` 但缺少 `certutil`（`libnss3-tools`）或同步失败，会输出明确告警。浏览器已在运行时需重启生效。
- **自定义 CA 目录提示**：当代理使用了非默认 CA 目录（如显式 `--state-dir` 下的 `<state-dir>/ca` 或 `--ca-dir`）时，未信任提示和 `dev doctor` 会给出精确的 `litegate dev trust --ca-dir ...` 命令，并按当前系统 Shell（PowerShell 含 `$` 路径用单引号、POSIX 单引号等）正确引用。
- **后台自启不弹信任窗**：后台自动拉起的代理不会尝试修改系统信任库；未信任时 `run`/`alias` 会在标准错误输出一行提示，可通过 `litegate dev doctor` 实时校验信任状态。

---

## 启动应用

```bash
litegate dev run myapp -- npm run dev
# https://myapp.localhost
```

首次运行自动启动共享的后台代理，默认监听 `127.0.0.1:443` 和 `[::1]:443`（HTTPS/HTTP2）。系统不支持 IPv6 回环时仅监听 IPv4；IPv6 端口被其他服务占用时会启动失败，避免浏览器访问到其他服务。应用端口也会在两个地址族上预留。

443 端口被占用（例如 Windows 上被 IIS / HTTP.sys / Docker 占用）或 Linux 非特权用户没有权限绑定特权端口时，可指定其他端口或切回纯 HTTP 模式：

```bash
# 使用非特权 HTTPS 端口
litegate dev run myapp --port 8443 -- npm run dev
# https://myapp.localhost:8443

# 开启伴随 HTTP -> HTTPS 307 临时跳转（默认关闭）
litegate dev run myapp --port 8443 --http-port 8080 -- npm run dev

# 仅使用明文 HTTP（默认 80 端口，也可配合 --port 8080）
litegate dev run myapp --http --port 8080 -- npm run dev
# http://myapp.localhost:8080
```

> **Linux 绑定 443/80 提示**：不要使用 `sudo litegate dev run`，否则应用进程和构建缓存会以 `root` 身份运行。请改用非特权端口（如 `--port 8443`），或为二进制授予低端口绑定能力：`sudo setcap cap_net_bind_service=+ep $(which litegate)`。

> **复用运行中代理的参数校验**：如果同一状态目录、协议和端口的代理已在运行，不传 `--http-port` 和 `--ca-dir` 会直接复用该代理；但若显式或非零传入了与运行中代理不一致的 `--http-port` 或 `--ca-dir`，命令会明确报错并提示先执行 `litegate dev stop`，不会静默忽略参数。

### 框架适配与生命周期

- **自动参数注入**：对于 Vite、`astro dev`、`ng serve`，包括 `package.json` 中直接调用这些命令的简单 npm/pnpm/yarn/bun 脚本，会自动补充 `--port`、`--host`，Vite 还会补充 `--strictPort`。已有的端口和 host 参数会保留；端口与显式 `--app-port` 不一致时会报错。
- **自定义命令与批处理**：未知框架、带 shell 管道或复杂引号的脚本仍须读取 `PORT`，或显式指定 `--app-port` 并向框架传入相同端口；Windows 运行 `npm.cmd` 等批处理入口需通过 `cmd /c` 启动：

```bash
litegate dev run frontend --port 8443 --app-port 5173 -- npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

```powershell
litegate.exe dev run myapp --port 8443 -- cmd /c npm run dev
```

- **多应用与协议透传**：多个终端可同时启动不同名称的应用（如 `myapp`、`api.myapp`，按 SNI 动态签发精确域名证书，支持多级子域）。WebSocket（`ws`/`wss`）和 SSE 会透传；代理会自动设置 `X-Forwarded-Proto`、`X-Forwarded-Host` 和 `X-Forwarded-Port`，并剥离上游的 `Strict-Transport-Security` 响应头，避免切回 `--http` 后被浏览器 HSTS 锁死。
- **续约、退出与 Windows Job**：Ctrl+C 会优雅结束应用进程树（等待 2 秒后强制清理）并删除其临时路由。运行期间每 5 秒续约（异常终止约 30 秒过期）；代理重启后自动读取新令牌恢复路由而不抢占他人名称。`run` 采用非交互模式（断开子进程 stdin）。Windows 后台代理会请求脱离父 Job，若被宿主策略禁止，请先在独立终端运行 `litegate dev proxy --port 8443`。

---

## 为现有应用添加别名、直接发布 `respond` 与管理

```bash
# 零后端直接发布到 https://localhost 或子域 Mock
litegate dev respond localhost --body "hello world"
litegate dev respond mock.api --body '{"ok":true}' --content-type application/json

# 为已有本地端口添加别名
litegate dev alias myapp --upstream http://127.0.0.1:3000
litegate dev alias localtls --upstream https://127.0.0.1:5001 --insecure-upstream
litegate dev list
litegate dev doctor
litegate dev remove myapp
litegate dev stop
```

- **裸 `localhost` 与默认状态页**：名称支持直接传入 `localhost`（访问 `https://localhost`）。当 `localhost` 未显式注册任何 `run`、`alias` 或 `respond` 路由时，访问 `https://localhost`（或 `http://localhost`）会返回内置的欢迎与当前路由列表页；一旦为 `localhost` 注册了自定义路由，立即优先走该路由，删除后自动恢复默认页。
- **回环上游校验**：别名支持带明确端口的 `http://` 和 `https://` 回环地址（`127.0.0.1`、`::1`、`localhost`）；`localhost` 拨号先试 `127.0.0.1` 再试 `::1`，不依赖系统 DNS。拒绝非回环地址。本地自签 `https://` 上游需显式传入 `--insecure-upstream`。
- **重定向改写**：指向当前上游源站（同协议+同回环主机端口）的绝对 `Location` 重定向，会按当前接入协议（`https` 或 `http`）改写到用户访问的本地域名；其他站点或端口的重定向保持原样。
- **持久化与离线管理**：别名按名称排序保存在 `aliases.json`，代理重启后自动恢复。`remove` 可在代理停止时离线删除静态别名。若从旧版 `litegate/dev/<port>` 升级到 `--http` 模式默认目录 `litegate/dev/http-<port>`，代理启动前或离线 `remove` 时会自动原子迁移 `aliases.json`（保留原文件且不覆盖已有新配置）。

---

## `litegate dev` 与主网关 `tls.local_ca` 如何选择？

| 对比维度 | `litegate dev`（本指南） | 主网关 `tls.local_ca`（[Local CA](../06-certificates/local-ca.md)） |
| :--- | :--- | :--- |
| **适用场景** | 日常前后端联调、单机多项目 `.localhost` | 需要完整 `config.yaml` / `sites/*.yaml`、WAF/OIDC/复杂路由、或 `.test`/`.internal`/局域网域名 |
| **配置成本** | 零配置，命令行即开即用，随进程生命周期自动注册/清理 | 需维护主配置文件与站点 YAML |
| **Root CA 与信任** | `LiteGate Dev Local Root CA`（ECDSA P-384 + Name Constraints），`litegate dev trust` 管理 | `LiteGate Local Root CA`（ECDSA P-384），`litegate trust` / `local_ca_trust` 管理 |
| **数据隔离** | 独立状态目录，不触碰生产站点、Consul 或 LiteMesh KV | 读取完整网关配置与存储后端 |

两者 Root CA 名称与 Linux 信任锚点完全隔离，在同一台开发机上可放心分别安装或卸载，互不影响。

---

## 状态、控制面与诊断

- **隔离控制面**：代理会额外绑定一个仅限本机的临时端口 `127.0.0.1:0` 专门处理 `/_litegate/dev` 控制请求（记录在 `proxy.json` 的 `control_address`），业务端口（443/80/8443 等）不会暴露控制接口，CLI 也无需依赖业务端口的 TLS 信任即可管理代理。
- **状态目录与清理**：默认状态目录为 `<UserConfigDir>/litegate/dev/<scheme>-<port>`（如 `https-443`、`https-8443`、`http-80`），CA 默认位于 `litegate/dev/ca`。`proxy.json` 含控制令牌，勿提交到版本库；代理异常退出残留的 `proxy.json` 会在确认连接被拒绝且监听端口可独占时自动清理。
- **DNS 与 TLS 诊断**：`litegate dev` 绝不修改 `hosts` 文件。浏览器通常内置将 `.localhost` 解析到回环地址，系统解析器无结果并不代表浏览器无法访问，`doctor` 会标记为未验证而非 DNS 报错；在 HTTPS 模式下，`doctor` 还会直接向本机 HTTPS 端口发起真实 TLS 握手，精准验证系统信任库是否已信任当前 Dev CA。

该模式暂不自动推断项目名或 Git worktree，也不提供局域网发布或 HTTP/3（QUIC）。生产环境请使用正常的 LiteGate 网关配置。
