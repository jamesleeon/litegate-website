# 云端主服务 + 私网备机：基于 `connect://` 的主备容灾

本文介绍一个常见的混合云部署方式：业务域名由云端 LiteGate 统一对外提供服务；云端后端出问题时，流量自动切到私有网络（机房、办公室、边缘节点）里的一套备机；云端恢复后，流量自动切回。

私网不需要开放任何入站端口，备机也不会暴露到公网。云端的 WAF、鉴权、限流、访问日志对主备流量完全一致。

> 本文讲"什么场景用、怎么配、上线前要验证什么"。各个参数的完整说明见：
> [CLI 发布 HTTP 服务 §5](connect-cli-http.md#5-内部模式与云边容灾) · [proxy 动作中的 `connect://`](../04-actions/proxy.md) · [services 配置](../03-configuration/services.md) · [熔断器](circuit-breaker.md)

## 1. 适用场景

| 场景 | 说明 | 用到的能力 |
| --- | --- | --- |
| **云端主、私网备** | 云端后端故障、不可达、探活失败或熔断时，自动切到私网备机；恢复后切回 | `failover` |
| **云边混合分流 / 灰度** | 按权重把一部分流量送到私网环境，验证本地部署或逐步迁移 | `weighted` |
| **生产流量镜像到私网** | 把云端请求异步复制一份到私网测试环境，响应不影响用户 | `mirror` |
| **多机房备机池** | `to: ["connect://a.bj.internal", "connect://a.sh.internal"]`，离线的机房会自动跳过 | 负载均衡 + 在线过滤 |

不适用的情况：

- **需要 WebSocket / HTTP Upgrade / gRPC**：`connect://` 目前只支持普通 HTTP 请求（含上传下载、SSE）；Service Graph（`failover` / `weighted`）本身也不支持升级协议。
- **数据不能让云端看到明文**：`connect://` 走的是 CLI HTTP 模式，TLS 在云端终止。对数据保密有要求时请用 [Site 模式](connect-scenarios.md)。
- **私网是唯一的生产后端**：直接用 `litegate connect http` 公网发布即可，不需要本文的主备结构。

## 2. 为什么不直接注册同名域名或用一个公网备用域名

- **私网直接注册 `a.example.com`**：云端已有同名站点，注册会被判为冲突；配了 `connect_override` 则会把流量 100% 切走，而且私网离线时云端会直接拒绝请求，不会回落到云端后端。这是"迁移"语义，不是"主备"语义。
- **私网发布一个公网备用域名 `a-backup.example.com`，云端 failover 指向它**：能跑通，但备用域名暴露在公网，可以绕过主域名的 WAF / 鉴权；流量要在云端本机绕一圈 443 和二次 TLS；还要处理 `Host` 回环（备用请求带着 `Host: a.example.com` 回到云端入口会再次命中本地站点）。

`connect://` 是专门为这个场景做的：云端进程内直接走已经建立好的 Connect 隧道，不经过公网入口，也不涉及 DNS 和证书。

## 3. 架构

```text
客户端 ─▶ Cloud LiteGate  a.example.com（WAF / 鉴权 / 限流 / 日志 全部生效）
              └─ failover
                   ├─ primary : http://10.0.0.10:8080            云端内网主服务
                   └─ fallback: connect://a-backup.home.internal  进程内直通 Connect 会话
                                                │  （反向 HTTP/2，私网主动外连）
                                                ▼
                                   私网 litegate connect http --internal
                                                ▼
                                          私网备机 192.168.1.50:8080
```

`a-backup.home.internal` 只是 Connect 内部的路由名，不需要真实 DNS、也不会申请证书。

## 4. 配置步骤

### 4.1 云端全局配置（`config.yaml`）

```yaml
connect:
  server:
    enabled: true
    hostname: connect.example.com
    path: /_litegate/connect/v1
    peers:
      home:
        token_file: /etc/litegate/secrets/home-connect.token
        allowed_domains: ["*.home.internal"]   # 私网可以注册的域名范围
        referenced_by: ["a.example.com"]       # 允许哪些云端站点引用这个 Peer 的 connect:// 目标
        max_sites: 10
        max_connections: 1024
        sessions: 2
```

`referenced_by` 是安全边界：同一台云端上的其他站点（包括其他租户）不能随意引用这个 Peer 发布的服务。引用方站点满足下面任一条件才允许：

1. 站点域名本身在该 Peer 的 `allowed_domains` 范围内；
2. 站点域名被列在该 Peer 的 `referenced_by` 中。

加载站点时会检查一次；运行时还会按实际注册该域名的 Peer 再检查一次。修改 `referenced_by` 热加载即可生效，不会断开已有隧道。

### 4.2 私网启动备机发布

```bash
litegate connect http \
  --remote https://connect.example.com \
  --name home \
  --token-file /etc/litegate/secrets/home-connect.token \
  --domain a-backup.home.internal \
  --upstream http://192.168.1.50:8080 \
  --internal \
  --host-header original \
  --sessions 2
```

- `--internal`：只允许云端站点通过 `connect://` 引用；公网 HTTP/HTTPS/SNI 都访问不到它，也不会触发 `auto_cert`。启动日志显示 `Published internal://a-backup.home.internal -> ...`。
- `--host-header original`：备机收到的 `Host` 是用户实际访问的域名（`a.example.com`），而不是内部名。**容灾场景强烈推荐**，否则备机生成的跳转地址、Cookie Domain、绝对链接里会出现 `a-backup.home.internal`。一个备机同时为多个云端站点兜底时也只能用这个模式。
- 备机同时会收到 `X-Forwarded-Host: a.example.com`、`X-Forwarded-Proto` 和真实客户端的 `X-Real-IP`。

### 4.3 云端站点（`sites/a.example.com.yaml`）

```yaml
site: a.example.com

transports:
  cloud_fast:
    dial_timeout: 2s              # 主服务连不上时快速失败
  backup_tr:
    response_header_timeout: 10s  # 备机响应头超时（connect:// 唯一支持的传输参数）

services:
  cloud_primary:
    to: ["http://10.0.0.10:8080"]
    lb: { servers_transport: cloud_fast }
    health:
      path: /healthz
      interval: 5s
      timeout: 2s
      healthy_threshold: 3        # 连续成功 3 次才算恢复，避免主备来回抖动
    circuit_breaker:
      trip_threshold: 3
      timeout: 30                 # 熔断打开 30 秒后半开探测

  private_backup:
    to: ["connect://a-backup.home.internal"]
    lb: { servers_transport: backup_tr }

  ha_pool:
    failover:
      service: cloud_primary
      fallback: private_backup
    timeout: 15s                  # 请求超时只能写在组合 Service（根节点）上
    retry:
      attempts: 1
      on_status: [502, 503, 504]

/:
  service: ha_pool
```

## 5. 切换行为：什么时候切、POST 会不会重放

| 主服务状态 | GET / HEAD 等幂等请求 | POST / PUT 等非幂等请求 |
| --- | --- | --- |
| 正常 | 走主服务 | 走主服务 |
| 探活已摘除 或 熔断已打开 | **直接走备机**，不碰主服务 | **直接走备机**，不碰主服务 |
| 尚未被发现（探活窗口内），主服务返回 502/503/504 | 由 `retry` 切到备机 | 默认**不切**，把错误返回给客户端（防止重放） |
| 尚未被发现，主服务连不上（dial 失败） | 切到备机 | 切到备机（请求确定没发出去，不会重放） |
| 私网隧道离线 | 备机不参与选择，主服务也不可用时立即返回 503 | 同左 |

要点：

- **探活 + 熔断是非幂等请求能切换的前提。** 一旦主服务被判定不可用，所有方法都会零延迟直接走备机。在"探活间隔 × 失败阈值"这段发现窗口里，POST 只有在连不上主服务时才会切换，这是有意的防重放取舍。
- 如果业务接口确实幂等，可以在根 Service 的 `retry.methods` 里显式加上 `POST`，但要自己承担重复提交的风险。
- 备机不做常驻主动探活（避免消耗私网上行带宽），它的可用性由 Connect 隧道在线状态 + 被动熔断决定。隧道离线会在**选择阶段**直接排除，不会等到超时。
- 主服务恢复后：探活连续成功（或熔断半开探测成功）就自动切回，不需要人工操作。

## 6. 其他用法示例

### 6.1 按权重分流到私网

```yaml
services:
  cloud_primary:
    to: ["http://10.0.0.10:8080"]
  private_backup:
    to: ["connect://a-backup.home.internal"]
  canary:
    weighted:
      services:
        - {name: cloud_primary, weight: 90}
        - {name: private_backup, weight: 10}
    timeout: 15s

/:
  service: canary
```

私网隧道离线时，`private_backup` 这一支会被自动跳过，流量全部给云端。

### 6.2 把生产流量镜像到私网测试环境

```yaml
services:
  cloud_primary:
    to: ["http://10.0.0.10:8080"]
  home_shadow:
    to: ["connect://a-test.home.internal"]

/:
  service: cloud_primary
  mirror: {service: home_shadow, percent: 10}
```

镜像请求同样要通过 `referenced_by` 授权；隧道离线时镜像请求直接失败（503），不影响主请求。

## 7. 限制与容易踩的坑

1. **多台云端节点时需要 `--sessions >= remote 数量`。** Home 把会话轮流分配给各个 remote；会话数比 remote 少，就会有云端节点上根本没有隧道，那台节点上的 `connect://` 永远不可用。数量不够时 Home 会打印告警。
2. **`litegate connect http` 目前只接受一个 `--remote`。** 多云端 HA 可以起多个 CLI 实例，或使用配置文件 `connect.client.remotes`。
3. **`connect://` 叶子不支持** `host`、`resolver`、`proto`（HTTPS / h2c / gRPC / FastCGI）、主动 `health`、上游 TLS 选项；只支持 `servers_transport.response_header_timeout`。配了会在加载时报错。
4. **路由级 `request_headers.Host` 对 `connect://` 无效**（Connect 内部按发布域名寻址），加载时会告警。想控制备机收到的 Host，用私网侧的 `--host-header`。
5. **只能写在静态 YAML 站点里。** Docker / K8s / Consul 标签、KV 快照、远程插件源、目录服务生成的路由都不能引用 `connect://`。站点必须是具体域名，不能是兜底站点。
6. **云端必须开启 `connect.server.enabled`。**
7. **公网访问内部域名不会到达备机。** Connect 不认领 `--internal` 发布的域名，请求按普通未知域名处理（没有兜底站点时返回 404，也不会 308 跳转），HTTPS/SNI 直连会被拒绝。
8. **云端版本需要支持 `internal_only`。** 新版 Home 带 `--internal` 连接旧版云端时会在注册前直接报错退出，不会退化成公网发布，此时需要先升级云端。
9. **没有加 `--host-header original` 时**，备机收到的 `Host` 是 `a-backup.home.internal`。

## 8. 上线验证清单

| # | 验证项 | 操作 | 预期 |
| --- | --- | --- | --- |
| 1 | 主服务正常 | 访问 `https://a.example.com/` | 主服务响应，收到 `Host: a.example.com`；备机无请求 |
| 2 | 主服务异常自动切备 | 停掉主服务或让它返回 503，再 GET | 备机返回 200，收到 `Host` 与 `X-Forwarded-Host` 均为 `a.example.com` |
| 3 | 熔断后 POST 直切 | 连续失败触发熔断后发 POST | 直接由备机处理，主服务 0 请求 |
| 4 | 自动切回 | 恢复主服务，等待探活恢复 / 熔断超时 | 流量回到主服务 |
| 5 | 内部域名隔离 | 公网直接请求 `a-backup.home.internal`（HTTP 与 HTTPS） | 不会到达备机，无 308 跳转，不申请证书 |
| 6 | 防伪造 | 客户端带 `X-Litegate-Original-Host: evil.example.com` 请求 | 备机只看到 `a.example.com` |
| 7 | 授权 | 从 `referenced_by` 移除站点后热加载 | 该站点的 `connect://` 变为不可用（503），已有隧道不断开 |
| 8 | 隧道离线 | 停掉私网 CLI 后请求 | 主服务也故障时快速返回 503；`weighted` 不再分流到私网 |
| 9 | 多云端 | 每台云端节点分别执行第 2 项 | 每台节点都能切到备机 |

## 相关文档

- [使用 CLI 发布内网 HTTP 服务](connect-cli-http.md)
- [Connect 场景与架构指南](connect-scenarios.md)
- [Connect 配置与上线指南](connect.md)
- [proxy 动作](../04-actions/proxy.md)
- [services 配置](../03-configuration/services.md)
- [熔断器](circuit-breaker.md)
