# Web Dashboard (可视控制面板)

## 同域名子路径部署

Dashboard 端口上的自助发布门户继续使用原来的 `/publish`、`/api/publish/` 和 publish 域名根路径，不随 `base_path` 移动。Dashboard 自身的 Prometheus 接口则随前缀移动，例如 `/_litegate/metrics`；如原来抓取 Dashboard 端口的 `/metrics`，需同步更新抓取路径。独立 metrics 监听端口不受影响。

同域名的不同路径仍属于同一个浏览器源。Cookie 的 Path 只限制发送路径，不能隔离同源脚本；业务站点若存在 XSS，脚本可借助管理员会话调用面板 API。仅在信任该域名下所有业务内容时采用此方式。

修改 `base_path` 后必须重启：运行中的配置重载会拒绝 Dashboard 配置变更并记录需要重启的日志，继续保留原配置。

`dashboard.base_path` 默认为 `/`，省略或空字符串保持原行为。登录、API、静态资源和会话 Cookie 均使用此前缀。修改后需要重启。

```yaml
dashboard:
  enabled: true
  port: 9999
  base_path: /_litegate
  # username/password 等鉴权配置沿用现有设置
```

Dashboard 仍监听独立端口。给现有业务站点增加下面的路径代理，保留其他业务配置：

```yaml
site: example.com
/_litegate:
  proxy: 127.0.0.1:9999
  strip_prefix: false
# 其余业务路由保持原配置
```

访问 `https://example.com/_litegate/`。代理必须保留 `/_litegate` 前缀；面板入口会跳转到 `/_litegate/status`，未登录时进入 `/_litegate/login`。配置非根路径后，业务入口不再保留 `/login`、`/api/login` 面板快捷代理。


## 远程证书服务

Security 页新增 **Remote Certificate Service**，管理本节点的 `certificate_service`：

- 展示实际运行状态、监听地址、节点名、登记数量、签发失败、即将到期与未确认安装数量。
- 按域名或客户端搜索，筛选需要处理或尚未确认安装的证书；证书有效性、签发阶段与安装回执分别显示。
- 详情显示有效期、证书指纹、连续失败次数、下次重试、脱敏失败分类和排查建议。
- 展示授权客户端的域名范围、资源配额及最近设备活动，不显示 Token 或密钥引用。
- 支持手动续期、下载公开证书链和注销登记。续期不绕过失败退避、CA 限流或 24 小时手动续期冷却；注销需要当前版本，不撤销已有证书，运行中的客户端可能重新登记。

安装确认只表示客户端上报了对应证书指纹，不等同于实际 TLS 服务探测成功。
Dashboard 读取及管理员续期不更新设备活动租期；活动租期过期后须先让设备重新连接。
每个登记持久化保留最近 20 条状态变化，旧登记不补造历史。管理员操作与注销结果写入服务端日志。
该页面是节点本地视图，不聚合其他 LiteGate 实例的状态。更改客户端授权仍需修改主配置并重启。

LiteGate 内置了一个直观、实时的 **Web Dashboard**，允许运维人员在浏览器中直接监控网关运行状态、管理站点配置以及分析流量日志。

---

## 1. 启用配置

在 `config.yaml` 中配置 Dashboard 的访问权限：

```yaml
dashboard:
  enabled: true
  port: 9999           # 面板访问端口
  username: "admin"
  password: "$2a$..."  # 必须使用 Bcrypt 哈希加密后的密码
```

---

## 2. 核心功能板块

### 实时指标 (Status)
- **系统状态**: CPU、内存、Goroutines 活跃数。
- **流量概况**: RPS (每秒请求数)、累计请求总量、在线连接数。
- **证书监控**: 所有域名的证书过期倒计时。

### 站点管理 (Sites)
- **在线编辑**: 直接在浏览器中修改站点的 `.yaml` 配置并即时生效。
- **状态监控**: 每一个 Site 的实时报错率和响应延迟 (Latency)。

### 服务发现 (Discovery)
- 查看 Litemesh、LiteDeploy、Docker、Consul、Kubernetes、Discovery Agent 以及外部 Discovery Provider 插件中的在线服务。
- 确认具体路由后端绑定的真实 IP 列表。
- “Control Plane Providers” 会为每个成功加载的 Discovery Provider 插件实例动态生成卡片，展示注册类型、实例名和 Watch/Namespace/Tags/Metadata 能力；插件配置和密钥不会进入状态接口。

### 编译插件 (Compiled Plugins)
- 独立列出当前二进制中实际注册的 Action、Middleware、LoadBalancer、KV、DNS、IDS 和 Discovery 插件。
- 展示插件注册名、类型、版本、公共 API 版本和能力；没有 Manifest 的旧插件会标记为兼容性未知。
- 插件 Manifest 提供 `ConfigExample` 时，卡片会显示说明，并提供“如何启用”折叠区与一键复制 YAML；NATS、OpenAPI MD5 和 forward proxy 等官方插件提供配置参考。
- 此区域表示“已经编入二进制”，Discovery Provider 的连接健康仍以 Control Plane Providers 和 Discovery Mesh 为准。

### Connect Network
- 查看每个 Peer 的在线 Session、注册 generation、活动连接数和已发布 hostname。
- CLI HTTP hostname 会分别显示 **Registration** 和 **Cloud TLS**，避免把“注册成功”误认为“公网 HTTPS 已可用”。
- Cloud TLS 会报告 `ready`、`eligible`、`issuing`、`failed` 或 `missing`，并尽可能展示精确/泛域名覆盖、证书来源、ACME 验证方式、过期时间和失败原因。
- 完整 Connect Site 的 TLS 在 Home 终止；Cloud TLS 状态只适用于 `litegate connect http` 发布的 hostname。
- **P2P 直连状态观测**：顶部徽标展示 Cloud UDP 反射器状态（`P2P reflector · UDP ...` 或无反射器时的 `P2P: LAN/IPv6 only`），各流服务展示 `DIRECT`、`P2P READY` 或 `RELAY`，汇总栏分别显示 Cloud 中转流量 `Relay ↑↓` 与未经过云服务器的 P2P 直连流量 `Direct ↑↓`。
- **Private「Connect 服务」管理**：启用了 `connect.client` 的内网节点会在 Connect 面板提供「Connect 服务」入口，可直接在界面新增/编辑/删停 `forward_only` 的 TCP 或 SOCKS5（含 `allowed_destinations` / `denied_destinations`）服务，自动生成 `<id>.<peer>.connect.internal` 主机名并保存为受管文件 `connect-<id>.yaml`（支持发布控制草稿流程且不会覆盖手写 Stream）。

### 发布与 Forward 服务组 (`Releases → Configure Forward`)
- 在 Releases 页面可直接通过 **Configure Forward** 弹窗创建或修改多服务 Forward 服务组（包含直连 Cloud VPC 的 TCP 目标和来自 Private 节点的 Connect 流 `[SOCKS5]`/`TCP` 目标），内置证书与 DNS 检查、一次性令牌下载/轮换、`forward.p2p.enabled` 开关、v2/v3 传输切换，以及一键复制的 `litegate forward sync --run` 命令。

### 日志分析 (Logs)
- 实时访问日志流 (Access Log Tails)。
- 关键错误日志定位与搜索。

---

## 3. 安全建议

> [!WARNING]
> **生产环境安全建议**:
> 1.  务必修改默认用户名 `admin`。
> 2.  务必设置复杂的 Bcrypt 强密码。
> 3.  建议限制 Dashboard 端口的访问 IP（可以在外层再套一个 `ip_restriction` 中间件）。
> 4.  Connect Cloud TLS 的 `failed` 详情包含 ACME 原始错误，可能带有内部域名、Provider 或网络信息；不要向非受信用户开放 Dashboard 或对应状态接口。

---

## 延伸阅读
- [如何生成密码哈希](../../user/01-getting-started/installation.md)
- [Prometheus 指标集成](./metrics.md)
- [使用 CLI 发布内网 HTTP 服务](../09-advanced/connect-cli-http.md)
- [Forward 与 Connect：内网穿透与 P2P 直连总览](../09-advanced/forward-and-connect.md)

## 配置变更与状态新鲜度

保存前的预览返回 `revision`；Dashboard 保存时携带 `expected_revision`。期间同一文件或草稿被修改时返回 409，保留编辑内容，重新预览后再保存。预览失败时不继续保存。发布控制启用时，预览基线是当前草稿（不存在草稿则使用活动配置），而不是始终比较活动文件。

本地配置使用同目录临时文件、同步落盘后替换，并保留原权限和备份；Windows 短暂文件占用会进行有界重试。接口保存串行检查版本，Consul/Litemesh 使用 CAS；外部编辑器不参与本进程的文件锁，仍需避免同时改写同一文件。

共享配置预览会对文件和已接受的配置源文档分别展开旧、新定义，展示有实际变化的站点/路由，遵守站点局部覆盖。尚未发布的其他草稿文件和未来服务发现变化仍须整批发布校验。

未启用发布控制时，保存结果的 `data.activation` 区分 `pending`、`applied`、`failed`、`superseded`。失败表示配置已保存但运行时未完整应用，不能按“保存成功”判断已上线；`superseded` 表示重载期间其他写入者又修改了文件，需要重新预览。运行状态中的 `config_reload` 显示最近重载结果：`rejected` 保留候选发布前的配置；`degraded` 表示发布后协调失败，最多自动重试两次；`success` 表示同步重载步骤完成，证书/DNS 的异步就绪仍看各自面板。

通过 `GET /api/runtime` 查看 `config_reload.route_generation`，可以确认当前进程正在使用哪一版 HTTP 路由表。每次发布新表后编号递增，发布前拒绝的变更不会改变编号。`draining_route_generations` 表示仍有请求在使用的旧路由版本数，归零时省略该字段。长连接可能让旧版本保留更久；只要还有请求在使用，旧版本就不会提前释放。仍被占用的旧版本超过 8 个时会记录警告，可据此排查长连接或过于频繁的重载。进程重启后编号重新开始，跨节点比较配置时请使用配置存储的 `revision`。

在站点的额外 HTTP 端口和 TCP Stream 之间迁移监听时，请在同一次重载中移除旧监听并声明新监听。绑定地址和网卡相同时，LiteGate 会复用底层 TCP 套接字；地址不同但重叠（例如 `:80` 与 `10.0.0.1:80`）且无法同时绑定时，会先释放旧监听再绑定，期间新连接可能短暂被拒绝，失败则恢复旧监听。新路由发布后，新监听才开始接收流量。如果预绑定失败，旧监听会继续服务。此机制仅适用于内置 TCP 监听器，不适用于 UDP、外部监听器插件或更换网卡的情况。

局部故障不会阻止其他变更生效：站点证书无法读取时，沿用该站点正在使用的证书（没有则该站点 HTTPS 不可用）；服务发现的站点或 Stream 端口无法绑定时，跳过该监听并把状态标为 `degraded`；站点端口已被 Stream 占用时，该站点暂不生效（不路由、不影响 TLS 策略）并记录警告；这对所有配置来源一致，与发布顺序无关。Stream 释放端口后，下一次重载会自动恢复该站点的最新配置。本地文件与其他来源声明同名站点时以文件为准，删除文件后原站点自动恢复；HTTP/3 的 UDP 端口在端口交接中丢失时，HTTPS 继续通过 TCP 提供服务，状态标为 `degraded` 并在后续重载中重试；两个非文件来源（如 KV 快照或单个 KV 文档与插件）声明同名站点时，后发布的一方被拒绝；Stream 与其他来源的名称或监听端口冲突时，拒绝整次重载。配置文件中声明的端口无法绑定时仍会拒绝整次重载。使用 Consul/LiteMesh snapshot 时，本地主配置被拒绝不影响 KV 站点更新，状态同样为 `degraded`。

Consul/LiteMesh 使用单个 KV 文档（无 snapshot）时，保存返回 `pending`，等待 watcher 应用；存储内容一致不代表运行时已经生效。snapshot 模式在同步重载完成后可以返回 `applied`。

运行状态、DDNS 和发布历史显示最后数据时间；刷新失败或数据超过一分钟未更新会显示 `STALE`，保留旧数据供排查，不再把旧数据当作实时状态。未启用发布控制时隐藏发布卡片；DDNS 刷新失败时保留面板原先的显示或隐藏状态。
