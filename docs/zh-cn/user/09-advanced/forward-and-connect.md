# Forward 与 Connect：内网穿透与 P2P 直连总览

LiteGate 有两个“跨网络”能力：**Forward** 和 **Connect**。两者都可以只依赖公网 TCP/443 完成建连，且都由内侧主动向外拨出，但适用方向、访问人群、以及能否升级 **P2P 直连** 完全不同。

> [!NOTE]
> **概念辨析**：本文介绍的 **Forward** 是专用于将隔离网络内的资产（如云内网 RDS 或私网 SSH/数据库）安全映射到本地端口的端到点加密隧道。
> 如果你需要的是让普通浏览器或爬虫通过 LiteGate 作为出网跳板访问互联网的标准 HTTP 正向代理，请参阅：[Forward (资产映射隧道) 与 Forward Proxy (正向代理) 的区别](../../forward-vs-forward-proxy.md)。

## 一览对比：单独使用 vs 组合 P2P

| 模式 | 谁主动拨出 | 流量路径 | 是否消耗云端业务带宽 | 支持的协议/形态 | 访问者需要安装什么 | 文档位置 |
| --- | --- | --- | --- | --- | --- | --- |
| **单独 Forward** | 使用者本机 `litegate forward` | 本机 ──443──▶ Cloud ──▶ 云内网目标 | **是**（始终经 Cloud 转发） | Cloud 可直达的 TCP / SOCKS5 | `litegate` 客户端 | 第 3.1 节、[Forward 服务组](#在-dashboard-发布-forward-服务组) |
| **单独 Connect** | Private/Home 网关（或 `connect http`） | 访客 ──443──▶ Cloud ──Connect──▶ Private | **是**（经 Cloud SNI/HTTP 转发） | HTTPS 站点（浏览器直访）、公开 SNI TCP | 无需安装，浏览器即可 | 第 3.2 节、[Connect 指南](connect.md) |
| **Forward + Connect（中转模式）** | Private 网关 + 使用者本机 `litegate forward` | 本机 ──443──▶ Cloud ──Connect──▶ Private ──▶ 内网目标 | **是**（双方控制与数据都走 Cloud） | Private 内网 TCP / SOCKS5（`v2` 或 `v3`） | `litegate` 客户端 | 第 3.3 节 |
| **Forward + Connect（P2P 直连模式）** | 控制面同上；打洞后本机直连 Private UDP | 控制/鉴权/打洞走 Cloud 443；业务数据 **本机 ══QUIC (UDP)══▶ Private** | **否**（直连建立后业务流量绕过 Cloud；UDP 不通时自动回退中转） | **Forward v3** + Connect L4 Stream（TCP / SOCKS5，含 `connect tcp`） | `litegate` 客户端（默认开启） | **第 4 节（P2P 专题）** |

一句话记住：**单独 Forward 是“我去用云里的服务”；单独 Connect 是“让别人用我内网的网站”；`Forward + Connect` 则是“我（或同事）安全访问私有内网的非 HTTP 服务，且在条件允许时自动走 P2P 直连省掉云服务器带宽”。**

---

## 1. 一张图看清两个方向

```text
单独 Forward：把"云里的服务"带到"我的电脑"
──────────────────────────────────────────────────────────────────────
Navicat ──TCP──▶ litegate forward ══TLS 443══▶ Cloud LiteGate ──TCP──▶ 云内网 RDS
（本机端口）      （客户端，主动拨出）            （Forward Site）

单独 Connect：把"私有内网的网站"发布到"公网"
──────────────────────────────────────────────────────────────────────
浏览器 ──HTTPS──▶ Cloud LiteGate ◀══TLS 443══ Private LiteGate ──▶ 内网 Web / NAS
                  （按 SNI 转发）   （Private 主动拨出，     （在 Private 终止 TLS，
                                      反向承载流量）           走完整 Site 与中间件）

Forward + Connect：在外部安全访问私有内网 TCP / SOCKS5（支持 P2P 直连）
──────────────────────────────────────────────────────────────────────
控制/鉴权/回退路径: 本机 forward ══TLS 443══▶ Cloud ◀══TLS 443══ Private ──▶ 内网目标
P2P 直连数据路径:   本机 forward ═══════════ QUIC (UDP) ══════════▶ Private ──▶ 内网目标
```

| | 单独 Forward | 单独 Connect | Forward + Connect |
| --- | --- | --- | --- |
| 谁能访问 | 持有 Forward Token 的客户端 | 公网任何人（按 Site 认证） | 持有 Forward Token 的客户端（`forward_only` 不暴露公网 SNI） |
| 典型对象 | 云内网数据库、Redis、SSH | 内网 HTTPS 网站、Web 系统 | 私有内网数据库、SSH、运维 SOCKS5 代理 |
| P2P 直连 | 不适用（目标已在 Cloud 侧） | 不适用（浏览器只连公网 443） | **支持**（Forward v3 自动协商 QUIC P2P，失败无感回退 Cloud 中转） |

---

## 2. 怎么选

| 你的需求 | 选择 | 专题文档 |
| --- | --- | --- |
| 家里/办公室没有公网 IP，想借一台 VPS 把 NAS、内网 Web 系统发布成公网 HTTPS | 单独 Connect | [Connect 配置与上线](connect.md) |
| 开发人员不开 VPN，从本机访问云上只有 VPC 内网地址的 RDS、Redis | 单独 Forward | [数据库 TCP 资产访问](../../database-proxy-solution.md) |
| 在外访问私有内网的数据库、SSH 或整个授权内网网段，希望省下云服务器转发带宽 | **Forward + Connect（默认自动 P2P）** | 本文第 3.3 节、第 4 节 |
| 多个分支机构的内网系统统一从一个云入口发布 | Connect，每个分支一个 Peer | [Connect 配置与上线](connect.md) |
| 需要完整 L3 虚拟网卡组网、访问任意协议/原始 UDP 流量 | 不属于应用级代理边界，见第 7 节 | — |

---

## 3. 三种典型拓扑与操作方式

### 3.1 单独 Forward：本机访问云内网数据库

Cloud 上把一个 HTTPS 域名绑定到一个 Stream 或一个 Forward 服务组，客户端**无法**自行指定未授权的主机：

```yaml
# Cloud: streams/rds.yaml
name: rds
protocol: tcp
enabled: true
listen: false
upstream: 10.0.0.25:3306
idle_timeout: 600
```

```yaml
# Cloud: sites/forward.example.com.yaml
site: forward.example.com
forward:
  stream: rds
  token_file: /etc/litegate/secrets/rds-forward.token
```

```bash
# Cloud：生成 Token（目录 0700、文件 0600，不会覆盖已有文件），再安全地交给使用者
litegate forward token --output /etc/litegate/secrets/rds-forward.token

# 使用者电脑
litegate forward --remote https://forward.example.com --local 127.0.0.1:3306 --token-file ./rds-forward.token
```

Navicat 连接 `127.0.0.1:3306` 即可。需要一个客户端访问多个目标时，可以使用下方的 **Dashboard Forward 服务组**，或者把 Stream 换成带 `allowed_destinations` 白名单的 SOCKS5 Stream 并配置多个 `mappings`，详见 [Stream 配置](../03-configuration/stream-config.md)。

Forward 站点还可在 `forward` 内设置 `respond: api is ok`，为精确的根路径 `/` 提供公开纯文本响应（GET 返回 200 和该文本，HEAD 返回 200 且无正文，默认不启用；其他路径与隧道鉴权保持不变）。

#### 在 Dashboard 发布 Forward 服务组

如果希望用一个 HTTPS 域名、一个令牌一次发布多个 TCP 或 Connect 流服务，推荐直接在 Cloud Dashboard 操作：

1. 打开「发布」→「配置 Forward」，填写 HTTPS 域名（如 `forward.example.com`）。输入框会列出已有服务组并支持选中自动加载；输入新域名时会自动检查覆盖证书与 DNS 解析。
2. 添加一个或多个服务：
   - **TCP**：填写 Cloud 可直接访问的 `host:port`，本地端口默认与目标端口相同（适合云 VPC 内网资产，始终经 Cloud 中转）。
   - **Connect 流**：从下拉建议中选择 Private 节点发布的服务（格式 `节点 / 服务`，SOCKS5 服务会额外标注 `[SOCKS5]`），并填写客户端本地端口（SOCKS5 默认建议 `1080`）。
3. 首次保存并发布时，Dashboard 会生成访问令牌且**只显示一次**。点击「下载令牌文件」将 `<域名>.token` 放到客户端目录，运行页面命令：

```bash
litegate forward sync --run --remote https://forward.example.com --config ./forward.example.com.yaml --token-file ./forward.example.com.token
```

- **自动同步与本地端口保留**：使用 `--run` 时默认每分钟同步一次服务目录（`--sync-interval` 可调，最小 `10s`，设为 `0` 关闭），每次同步都会重读令牌文件。在 Dashboard 增删服务后，运行中的客户端会在一分钟内自动增删监听。客户端默认监听 `127.0.0.1`；修改过某项的 `mappings[].local` 或启用状态后，后续同步会按服务 ID 保留你的本地设置。
- **变更确认与令牌轮换**：删除或修改已有服务时，页面会列出受影响条目并要求确认；在「访问令牌」区域轮换令牌后，旧令牌立即失效，客户端需替换新令牌文件。
- **P2P 与传输协议（高级选项）**：服务组默认允许 P2P（Connect 流服务会尝试与 Private 网关建立 QUIC 直连，失败时自动回退 Cloud 中转；TCP 目标始终走 Cloud 中转）。可在「高级」中取消勾选「允许 P2P 直连」（写入 `forward.p2p.enabled: false`）。Forward v3 为每项服务维护独立会话池，服务端默认每个来源 IP 最多允许 32 个并发 v3 会话；若服务数较多或多人共用出口 NAT，可在「高级」切换为 `v2 (WebSocket)`（会写入 `--transport v2`，注意 v2 不支持 P2P）。

Forward 客户端还可以开启独立只读流量监控页（不解析内容、不写库，重启清零，详见第 4.4 节）：

```yaml
monitor:
  enabled: true
  address: 127.0.0.1:19090
```

---

### 3.2 单独 Connect：把私有内网网站发布到公网

业务域名 DNS 指向 Cloud。Cloud 声明 Peer 权限，Private/Home 主动向 Cloud 建立隧道：

```yaml
# Cloud: config.yaml
connect:
  server:
    enabled: true
    hostname: connect.example.com
    peers:
      home:
        token_file: /etc/litegate/secrets/home-connect.token
        allowed_domains: ["*.home.example.com"]
        max_connections: 4096
```

```yaml
# Private / Home: config.yaml
connect:
  client:
    enabled: true
    name: home
    remote: https://connect.example.com/_litegate/connect/v1
    token_file: /etc/litegate/secrets/home-connect.token
    publish_sites: true
    exclude_domains: [connect.example.com]
```

Private 上所有暴露在 `websecure` 的 Site 会自动注册。证书在 Private，TLS 在 Private 终止，Cloud 只看 SNI 转发、看不到明文。如果只想用一条命令发布单个内网 HTTP 服务而无需在 Private 侧部署完整 Site 配置，也可使用 [`litegate connect http`](connect-cli-http.md)。

---

### 3.3 Forward + Connect：从外部安全访问私有内网 TCP / SOCKS5

当要访问的服务在没有公网 IP 的私有内网（且协议不是 HTTP，例如 MySQL、PostgreSQL、Redis、SSH，或一整段内网网段）时，组合 **Forward** 与 **Connect** 是标准解法，共有三种发布方式：

#### 方式 A（推荐，Private 部署完整版 LiteGate）：自动命名 + Dashboard「Connect 服务」

`forward_only` 的 L4 服务可以**不写任何公网 hostname、也不需要 DNS 解析和证书**，由系统自动生成 `<服务ID>.<节点名>.connect.internal`（`.internal` 为私有保留后缀，永远不会与公网 DNS 冲突）：

- **Cloud 端配置极简**：只要 `connect.server.peers.<节点名>` 中的节点名是小写 DNS 标签（小写字母、数字、连字符），该 Peer 自动拥有 `*.<节点名>.connect.internal` 命名空间（仅限 `forward_only` 流使用），**`allowed_domains` 可以完全省略**。Cloud 永远不会将 `.connect.internal` 暴露到公网 SNI 路由，Peer 之间也互不占用。
- **Private 端可视化管理**：打开 Private 节点部署页（Deployments）的 Connect 面板 → 点击「Connect 服务」→ 添加服务：
  - **TCP 服务**：协议选 `TCP`，填写服务 ID（如 `ssh`）和内网目标 `host:port`（如 `10.0.0.5:22`）。
  - **SOCKS5 代理服务**（一次暴露受控网段）：协议选 `SOCKS5`，填写允许目标规则 `allowed_destinations`（必填，例如 `192.168.1.0/24:22,3306` 或 `private:22,80,443`；多条规则用**空格或分号**分隔，单条规则内多个端口用**逗号**分隔）以及可选拒绝列表 `denied_destinations`（优先级高于白名单，例如 `192.168.1.1:22`）。
    - 为防止误开开放代理，界面永远不预填 `any`；若规则包含 `any`、`0.0.0.0/0`、`::/0`、`public`（含限定端口如 `public:443`）或无端口限制的 `private`，保存前会弹出安全确认。
  - 每个服务保存为独立托管流文件 `connect-<id>.yaml`，**无需开启全局 `publish_streams`**；页面实时显示生成的 `<id>.<节点名>.connect.internal` 主机名及同步状态（`已发布` / `等待 Cloud 确认` / `被 Cloud 拒绝` / `Cloud 上存在冲突` / `Cloud 未连接`）。手写流文件不会被该表单覆盖或删除。
- **Cloud Forward 服务组引用**：在 Cloud Dashboard 的「配置 Forward」里选目标类型 `Connect 流`，下拉列表按 `节点 / 服务` 展示（SOCKS5 服务带 `[SOCKS5]` 标签）。选定后客户端运行 `litegate forward sync --run` 即可使用：
  - 对 TCP 服务（如本地端口 `2222`）：直接连接 `127.0.0.1:2222`；
  - 对 SOCKS5 服务（建议本地端口 `1080`）：客户端软件直接配置代理 **`socks5h://127.0.0.1:1080`**，由 Private 端按 `allowed_destinations` 白名单校验目标 IP 与端口后在内网建连，同样**自动支持 QUIC P2P 直连**。

手写流文件同样支持自动命名与 `socks5`（满足 `connect_publish: forward_only`、省略 `hostnames` 且 `name` 为小写 DNS 标签）：

```yaml
# Private: streams/connect-ssh.yaml → 自动发布为 ssh.<peer>.connect.internal
name: ssh
protocol: tcp
enabled: true
listen: false
connect_publish: forward_only
upstream: 10.0.0.5:22
```

```yaml
# Private: streams/connect-lan.yaml → 自动发布为 lan.<peer>.connect.internal
name: lan
protocol: socks5
enabled: true
listen: false
connect_publish: forward_only
socks5:
  allowed_destinations:
    - "192.168.1.0/24:22,80,443,3306"
  denied_destinations:
    - "192.168.1.1:22"
```

#### 方式 B（极简命令行）：`litegate connect tcp`

如果内网机器上不想部署完整的 LiteGate 与配置文件，可以直接用 CLI 一条命令发布一个或多个 TCP 服务（默认 `forward_only`，默认支持 P2P 直连）：

```bash
litegate connect tcp --remote https://connect.example.com --name home \
  --token-file ./home-connect.token \
  --service ssh=192.168.1.20:22 \
  --service mysql=192.168.1.20:3306
```

只写服务 ID（如 `ssh=...`）时自动命名为 `ssh.home.connect.internal`；也可以写完整域名（`mysql.home.example.com=...`），此时需落在 `allowed_domains` 内。常用参数：

| 参数 | 说明 |
| --- | --- |
| `--service id=ip:port` | 要发布的服务，可重复，最多 64 个；也可写 `hostname=ip:port` |
| `--public` | 同时允许公网按 SNI 直连（默认仅允许经 Forward 访问；自动命名不支持 `--public`） |
| `--p2p=false` | 关闭 P2P，始终经 Cloud 中转 |
| `--p2p-listen-udp` | 固定 P2P 本地 UDP 地址（默认在收到首次直连邀请时按需随机绑定） |
| `--p2p-advertise-lan=false` | 不通告局域网地址 |

> 提示：`litegate connect tcp` 专注于直接发布 TCP 服务。如需发布带白名单访问控制的 `SOCKS5` Connect 流，请在 Private 完整版 LiteGate 的 Dashboard「Connect 服务」或 `streams/*.yaml` 中配置。

#### 方式 C（传统静态 YAML 绑定）：显式 `hostnames` + `publish_streams`

如需使用自定义内部名称或单站点独立 YAML：

```yaml
# Private: streams/home-mysql.yaml
name: home-mysql
protocol: tcp
enabled: true
listen: false
connect_publish: forward_only
hostnames: [mysql.home.example.com]
upstream: 192.168.1.20:3306
```

```yaml
# Cloud: sites/home-db.example.com.yaml
site: home-db.example.com
forward:
  target:
    type: connect
    name: mysql.home.example.com
  token_file: /etc/litegate/secrets/home-db-forward.token
```

这种方式需在 Private 的 `config.yaml` 中开启 `connect.client.publish_streams: true`，且 `mysql.home.example.com` 需落在 Cloud Peer 的 `allowed_domains` 之内（仍无需公网 DNS 记录或证书）。

---

## 4. Forward + Connect P2P 直连（卸载云服务器带宽）

很多用户最关心的问题是：**如果把私有内网的大流量服务（例如 SSH 传输大文件、数据库导出、内网测试平台 HTTP/HTTPS 通过 SOCKS5 访问）经云服务器穿透出去，会吃满云服务器的出站/入站带宽。**

LiteGate 在 **Forward v3 + Connect（TCP / SOCKS5 Stream）** 组合下内置了 **QUIC (UDP) P2P 直连升级** 能力：

### 4.1 为什么能做到真正的 P2P、何时回退中转

```text
1. 鉴权与首包（Relay-First，经 Cloud TCP/443）：
   本机 forward v3 ══HTTPS/H2══▶ Cloud ══Connect H2══▶ Private ──▶ 内网目标
   • 新连接先用现成 Relay 秒通，不让首包等待 NAT 打洞；
   • Cloud 同时作为信令与 UDP 反射器（Reflector），协调 Client 与 Private 收集候选地址。

2. 升级直连（QUIC over UDP，绕过 Cloud）：
   本机 forward v3 ═══════════ QUIC + P2P Grant ═══════════▶ Private ──▶ 内网目标
   • 双方交换加密密钥、证书指纹与地址列表后尝试 UDP 打洞与局域网/IPv6 探测；
   • 打洞成功后，后续新的数据连接/流直接走 Client ⇄ Private 端到端 QUIC，不再经过 Cloud；
   • 原先已建立的存量流平滑保留在原路径上，不会因为切换而中断；
   • 若两端均为对称 NAT 或防火墙封禁 UDP，自动保持或平滑回退到 Cloud 中转。
```

**明确适用边界（哪些会走 P2P、哪些不会）**：
- ✅ **支持 P2P**：Forward **v3** 客户端 + Connect L4 Stream（`tcp` 或 `socks5`，无论通过 Private 完整节点、Dashboard「Connect 服务」、还是 `litegate connect tcp` 发布）。
- ❌ **不走 P2P**：
  - 单独 Forward 访问 Cloud 自身 VPC 内网资产（目标已经在 Cloud 同侧网络）；
  - 单独 Connect 发布给公网浏览器的 HTTPS Site（标准浏览器无法使用私有 QUIC 打洞协议）；
  - 客户端强制或回退到 Forward **v2**（WebSocket 不携带 P2P 协商）；
  - 使用 `-tags nohttp3` 编译裁剪了 QUIC 协议栈的二进制构建。

### 4.2 三端完整配置说明（默认即开启）

在大多数场景下，只要 Cloud 拥有公网可达的 UDP 端口，**三端配置全部默认开启 P2P**。各端关键配置项如下：

#### ① Cloud 端（`config.yaml` 与 Forward Site）

```yaml
# Cloud: config.yaml
entrypoints:
  websecure:
    address: ":443"
    http3: true                      # Connect P2P 复用 websecure 的 UDP 443 作为反射器

connect:
  server:
    enabled: true
    hostname: connect.example.com
    p2p:
      enabled: true                  # 默认 true；设为 false 可全局禁止 Cloud 协调 P2P
      # reflector_address: ":3478"   # 可选：未启用 HTTP/3 或需独立 UDP 反射器端口时填写
      # public_reflector_address: "connect.example.com:443"  # 可选：Cloud 位于四层负载均衡/NAT 后时显式通告公网 UDP 地址
      # grant_ttl: 5m                # 可选：直连授权凭证有效期
    peers:
      home:
        token_file: /etc/litegate/secrets/home-connect.token
        allow_p2p: true              # 默认 true；设为 false 可单独禁止该 Peer 的 P2P 直连（并立刻吊销已发直连授权）
```

在 Cloud 的 Forward 站点（或 Dashboard Forward 服务组「高级 → 允许 P2P 直连」），也可以按站点粒度和令牌规则粒度控制：

```yaml
# Cloud: sites/forward.example.com.yaml
site: forward.example.com
forward:
  p2p:
    enabled: true                    # 默认 true；设为 false 时仅此 Forward 站点禁止 P2P（热关闭时会立即吊销对应直连）
  target:
    type: connect
    name: ssh.home.connect.internal
  token_file: /etc/litegate/secrets/forward.token
```

> **重要网络前提**：云服务器安全组/防火墙**必须放行反射器的 UDP 端口**（复用 HTTP/3 时即 **UDP 443**）。如果云前面对接了仅转发 TCP 443 的七层/四层代理，请启用独立 `reflector_address` 或直通 UDP 端口。即使完全没有公网反射器，处于同一局域网或双端具备公网 IPv6 时，客户端与 Private 仍可尝试局域网/IPv6 直连。

#### ② Private / Home 端（`config.yaml` 或 `connect tcp`）

```yaml
# Private: config.yaml
connect:
  client:
    enabled: true
    name: home
    remote: https://connect.example.com/_litegate/connect/v1
    token_file: /etc/litegate/secrets/home-connect.token
    p2p:
      enabled: true                  # 默认 true
      # listen_udp: ":40443"         # 可选：固定本地 UDP 端口（利于出口 NAT 端口固定/手动映射）；默认按需随机绑定
      advertise_lan: true            # 默认 true：同局域网客户端优先走内网直连
      advertise_ipv6: true           # 默认 true：具备 IPv6 时优先尝试直连
      # reflector_address: ""        # 可选：覆盖 Cloud 下发的反射器地址
```

#### ③ Forward 客户端（`forward.yaml`）

```yaml
version: 1
remote: https://forward.example.com
token_file: ./forward.example.com.token
transport: auto                      # P2P 仅在 v3 下工作；不要设为 v2
p2p:
  enabled: true                      # 默认 true
  mode: prefer                       # prefer（默认，优先直连失败回退中转）| relay_only（强制走 Cloud 中转）
  allow_lan: true                    # 默认 true
  allow_ipv6: true                   # 默认 true
  # reflector_address: ""            # 可选：覆盖反射器地址
```

### 4.3 如何确认流量真的走了 P2P 直连

可通过**两端可观测面板**交叉确认：

1. **Cloud Dashboard → Deployments → Connect 面板**：
   - **顶部反射器徽标**：显示 `P2P reflector · UDP <地址>` 表示反射器就绪；若显示琥珀色 `P2P: LAN/IPv6 only`，说明 Cloud 没有公网 UDP 反射器，跨 NAT 流量会走中转。
   - **每个服务徽标**：
     - `DIRECT`（绿色）：当前有活跃的 P2P 直连流正在运行；
     - `P2P READY`（青色）：已成功协商出直连会话，当前暂无活跃流；
     - `RELAY`（灰色）：尚未协商直连，当前流量经 Cloud 中转（鼠标悬停可查看具体原因）。
   - **流量统计徽标**：Cloud 上同时统计 `Relay ↑↓`（经云服务器中转字节）和由 Private 上报的 `Direct ↑↓`（未经过云服务器的直连字节）。验证大文件传输时，可以看到 `Direct ↑↓` 快速上涨而 `Relay ↑↓` 几乎保持不动。
2. **Forward 客户端本地 Monitor（`http://127.0.0.1:19090/` 与 `/api/stats`）**：
   - 在多服务 Forward 服务组下，界面与 JSON 都会为**每条 mapping 单独展示** `path` 字段（例如 `DIRECT (LAN)`、`DIRECT (WAN)`、或 `RELAY (...)`），方便区分哪些服务走了直连、哪些服务因是 VPC TCP 或禁用 P2P 而走中转。

### 4.4 P2P 常见排错

| 现象 | 常见原因与排查建议 |
| --- | --- |
| Dashboard 提示 `P2P: LAN/IPv6 only` | Cloud 未启用 `websecure` HTTP/3 且未配置 `connect.server.p2p.reflector_address`。请开启 HTTP/3 或配置独立反射器端口。 |
| 反射器地址正常，但始终显示 `RELAY` | 1. 云服务器安全组未放行 **UDP 443**（或自定义的 UDP 反射器端口）；<br>2. 客户端使用了 `--transport v2`（`v2` 不协商 P2P）；<br>3. 检查 `forward.p2p.enabled`、Peer `allow_p2p` 或客户端 `p2p.mode: relay_only` 是否关闭了 P2P；<br>4. 客户端和 Private 双方同时处于严格对称型 NAT 且无可用 IPv6（系统会自动保持 Cloud 中转保底，可在 Private 侧开启 IPv6 或设置固定 `listen_udp` + 端口映射改善成功率）。 |
| 日志提示无 QUIC/HTTP3 支持 | 二进制使用了 `-tags nohttp3` 编译，仅支持中转模式；需使用标准启用 HTTP/3 的构建版。 |
| P2P 中途突然退回 `RELAY` | Cloud 撤销直连授权（例如热修改配置关闭了 P2P、吊销 Peer、或服务从服务组移除），或直连空闲过期/控制通道断开；客户端会自动切回 Cloud 中转并重新建立会话。 |

---

## 5. 安全模型

| 边界 | 机制 |
| --- | --- |
| 谁能建隧道 | Forward：每个 Forward Site 一个 Token；Connect：每个 Peer 一个 Token，可叠加 mTLS 客户端证书。两者都用常量时间比较，Connect 在内存中只保留 Token 的 SHA-256 摘要；P2P 直连使用双向证书指纹绑定、随机 32 字节打洞密钥及 Cloud 签发的短期 Grant |
| 能去哪里 | Forward 的目标由服务端配置唯一决定，客户端不能选择主机或端口；SOCKS5 模式必须配置 `allowed_destinations`，且在解析后的 IP 上判定 |
| 能发布什么 | Connect Peer 只能注册 `allowed_domains` 内的域名（以及只限 `forward_only` 的自有 `<peer>.connect.internal` 自动命名空间）；与 Cloud 本地 Site、保留域名、其他 Peer 冲突时拒绝（状态 `conflict`） |
| 离线时 | 域名保留归属，状态变为 `offline` 并直接拒绝连接，不会回落到 Cloud 的泛域名站点 |
| 明文可见性 | Connect 发布的 Site 在 Home 终止 TLS，Cloud 只转发加密字节；Forward 公网段与 P2P QUIC 均全程加密，数据库原生 SSL 可原样穿透；P2P 直连下业务字节完全不经过 Cloud |
| Token 与授权轮换 | Connect 的 Token 文件每行一个 Token，可新旧并存实现零中断轮换。Forward 每个 Site 只有一个 Token：替换后已建立的连接不受影响，新连接需要客户端换上新 Token；v3 会话在轮换后对新连接返回 403，存量连接跑完后会话才关闭；吊销 Peer 或关闭 P2P 时会同步吊销活跃 P2P Grant |

---

## 6. 传输协议：Forward v3

Forward 客户端默认使用 **v3**（`transport: auto`）：

| | v2（WebSocket） | v3（HTTP/2 多路复用 + 可选 QUIC P2P） |
| --- | --- | --- |
| 连接模型 | 每个本地连接一条独立 WSS | 每个 Cloud 一条长连接，每个本地连接是其中一个流 |
| 新建连接的开销 | TCP + TLS + WebSocket 握手（带 target 时还要 SOCKS5） | 一个 HTTP/2 HEADERS 帧，直连后走 QUIC 流 |
| 存活检测 | WebSocket Ping | HTTP/2 PING（30 秒空闲探测、15 秒超时），本地应用暂停读取不会被误判断开 |
| P2P 直连 | 不支持（始终经 Cloud 中转） | **支持**（对 Connect 流服务自动升级为 QUIC 直连） |
| 流控 | 整条连接 | 每个流独立 |
| 被拒绝时 | 连接被关闭 | 返回明确状态码和原因 |
| 经过代理 | 大多数 L7 代理/CDN 支持 | 控制握手需要代理放行自定义 Upgrade |

Connect 在 Cloud 与 Home 之间一直是 HTTP/2 多路复用，v3 让 Forward 也采用了同一套传输实现。

**`auto` 的回退规则**：以下情况自动改用 v2，并在 10 分钟后重新尝试 v3。

- 服务端是尚未升级的旧版本；
- 设置了 `HTTPS_PROXY` 等代理环境变量；
- 前面的 SLB、WAF、CDN 不放行 v3 的 Upgrade（返回 400、403、502 等）。

服务端明确拒绝时**不回退**，而是直接报错：`429`（会话数超限）和 `503`（目标不可用）。需要固定协议时使用 `--transport v2` 或 `--transport v3`。服务端无需任何配置，v2 与 v3 同时支持。

**会话上限**：每个客户端 IP 默认最多 32 个 v3 会话，每个站点最多 256 个。正常情况下一个客户端对每个 Cloud 服务只保持一个会话，上限只用于防止持有合法 Token 的客户端堆积空闲会话。

**已知限制**：

- 未走 P2P 走中转路径时，v3 的所有流共用一条 TCP 连接，网络丢包时会互相拖慢；单条连接在强丢包环境下跑满云中转带宽的大批量传输时，可以用 `--transport v2` 让它独占连接（如果目标是 Private Connect 流，优先排查并启用 P2P 直连通常收益更大）。
- 方向性关闭：客户端可以只关闭发送方向并继续接收响应；服务端一侧先结束发送时，整个流随之结束（与 Connect 相同）。
- 隧道内业务载荷仅承载 TCP（含 SOCKS5 代理的 TCP 目标），不支持转发原始 UDP/QUIC 应用数据报（P2P 的 QUIC 是 LiteGate 自身的底层传输通道，用来承载 TCP 流）。

---

## 7. 与其他工具的边界

多路复用、反向隧道本身都不是新技术。LiteGate 的差异在于**隧道和网关是同一个程序**：穿透进来的流量直接进入完整的 Site、证书、WAF、认证、限流和访问日志链路。下表用于判断该选哪个工具，而不是说谁更好。

| 工具 | 更适合 | 与 LiteGate 的主要区别 |
| --- | --- | --- |
| frp | 成熟的通用内网穿透，支持原生 UDP、KCP 等多种转发 | frp 只转发字节，TLS 证书、WAF、认证需另行搭建；LiteGate 由 Home 网关持有证书并直接套用 Site 策略，Cloud 端还有域名归属与冲突管控，且内置 P2P QUIC 升级 |
| Cloudflare Tunnel | 不想维护 VPS，需要全球边缘和 DDoS 防护 | Cloudflare 在其边缘终止 TLS；LiteGate Connect 在 Home 终止 TLS，Cloud 看不到明文，入口 VPS 由自己掌控 |
| SSH 端口转发（`-L` / `-R`） | 临时、一次性的访问 | SSH 客户端可自行选择转发目标，需要为使用者开系统账号；Forward 的目标由服务端或 SOCKS5 白名单绑定，Token 与账号体系分离 |
| Tailscale / WireGuard | 整网 L3 互通、访问任意内网 IP、跑原生 UDP、全网状点对点 | 每台设备都要安装虚拟网卡客户端并加入同一平面网络；LiteGate Connect 的网站访客只需浏览器，Forward + Connect 虽然也支持基于 QUIC 的 P2P 直连，但严格限定在授权服务和端口白名单边界内，不暴露整张内网 |

---

## 8. 排错

### Forward 客户端常见错误

| 现象 | 含义与处理 |
| --- | --- |
| 握手 `HTTP 404` | 最常见的是 Token 错误：为避免被探测，Token 错误、未使用 HTTPS 与路径不对都统一返回 404。其次检查域名是否确实配置了 `forward:` 且暴露在当前入口 |
| 握手 `HTTP 429` | 超过 v3 会话上限，检查是否有客户端在循环重建会话，或服务组过大时切换 `v2` |
| `HTTP 503 (target unavailable)` | 目标 Stream 不存在或未就绪；目标是 connect 时，检查 Private/Home 是否在线且目标服务状态为 `Published` |
| `HTTP 503 (target has reached max_sessions)` | 目标 Stream 的 `max_sessions` 已满 |
| `HTTP 403` | 会话建立后 Token 被轮换、站点被删除或不再暴露在该入口；客户端会自动用新握手重新鉴权 |
| `server rejected destination` | SOCKS5 目的地不在 `allowed_destinations` 内，或被 `denied_destinations`/内置保留网段规则拦截，或目标拒绝连接；此类错误不会切换到其他 Cloud 重试 |

### Status 看板上的 Connect 面板

| 字段 | 含义 |
| --- | --- |
| ROLE | 本节点角色：Cloud（接受 Private 接入）、Private（主动拨出），或两者同时启用 |
| TUNNEL HEALTH | Cloud 上是“在线 Peer 数 / 已配置 Peer 数”；Private 上是“已连接的上行会话数 / 配置的 `sessions`” |
| PUBLISHED HOSTNAMES | 已注册域名，分为 `ready`、`pending`（通常是 Private 证书未就绪）、`conflict`（与 Cloud 本地路由冲突） |
| P2P REFLECTOR / P2P: LAN/IPv6 ONLY | 显示 Cloud 正在通告的公网 UDP 反射器地址；无反射器时告警跨 NAT 仅走中转 |
| DIRECT / P2P READY / RELAY | 对应已发布流服务的实时路径状态与 P2P 协商状态 |
| Relay ↑↓ / Direct ↑↓ | Cloud 中转流量与 Private 上报的 P2P 直连流量（后者不经过云服务器） |
| ACTIVE DATA FLOWS | 当前经 Cloud 中转的数据流数量（上限为 Peer 的 `max_connections`；P2P 直连流不占用此配额） |
| REVISION | `epoch` 在新的 Private 实例重启接入时递增，普通断线重连不变；`generation` 随发布内容变化递增 |

Connect 各状态的详细处理见 [Connect 配置与上线](connect.md) 第 9 节；Forward 客户端监控页细节见第 4.3 节。

---

## 9. 相关文档

- [LiteGate Connect 配置与上线](connect.md)：Cloud/Private 全部字段、多 Cloud、mTLS、迁移、Token 轮换
- [Stream 配置](../03-configuration/stream-config.md)：Forward Site、SOCKS5、客户端 `mappings` 与 `transport`
- [Web Dashboard 可视控制面板](../08-observability/dashboard.md)：Forward 服务组、Connect 服务与 P2P 状态观测
- [数据库 TCP 资产访问](../../database-proxy-solution.md)：Forward 数据库场景的逐步教程
- [Forward 与 HTTP 正向代理的区别](../../forward-vs-forward-proxy.md)
