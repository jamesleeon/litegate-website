# DDNS：站点域名自动解析到网关

> [!NOTE]
> 这里的 DDNS 不是给家庭宽带准备的动态域名工具。它的主要用途是：**在 LiteGate 里加一个站点，它的域名就自动解析到网关；用 HTTP 方式申请证书时，不必再去域名服务商后台手工添加一次 A/AAAA 记录。**

默认内置阿里云、腾讯云和 Cloudflare。使用其他 DNS 服务商时，见 [添加 DNS 服务商](dns-providers.md)：兼容的 libdns 实现可以通过 `litegate build --dns` 按需编入，无需编写插件代码。

---

## 1. 它解决什么问题

用 HTTP-01 或 TLS-ALPN-01 申请证书时，CA 要先通过 DNS 找到你的网关，所以域名必须已经解析到网关 IP。不启用 DDNS 时，每上线一个站点要做两件事：在 LiteGate 里配置站点，再到域名服务商后台添加 A/AAAA 记录。启用 DDNS 后，第二件事由 LiteGate 完成：

- 启动或热加载时，LiteGate 把已加载的 Site/Stream 精确域名写成指向本节点公网 IP 的 A/AAAA 记录；
- 之后每 5 分钟复查一次，记录被误删会自动补回，本节点公网 IP 变化时跟着更新；
- 站点下线后，撤回本节点写入的记录。

| 证书验证方式 | 对 DNS 的要求 | DDNS 的作用 |
| :--- | :--- | :--- |
| HTTP-01 / TLS-ALPN-01 | 域名先解析到网关（A/AAAA） | 自动完成；不启用就要手工添加记录 |
| DNS-01（包括泛域名） | 写入验证用 TXT | 用不到；TXT 由证书流程单独写入和清理 |

多节点时，每个节点只登记自己的地址，不覆盖其他节点（见第 5 节）。IP 会变的环境（例如动态公网 IP）也能用，但那只是附带效果，不是这项功能的目的。

> [!WARNING]
> 对 DDNS 管理的域名，LiteGate 在 HTTP-01 或 TLS-ALPN-01 签发前会先同步 A/AAAA，并最多等待 1 分钟，直接向各权威 DNS 服务器确认本轮成功发布的地址。自动探测不到某个地址族（例如机器没有公网 IPv6）时，会记录警告；只要另一个地址族成功发布，就不会因此阻止签发。服务商写入失败或显式配置的地址无效仍会阻止签发。检查复用 provider 的 `recursive_nameservers` 和 `dns_transport` 设置，不使用本机 hosts 或系统解析结果；未配置递归服务器时使用公共 DNS 做区域和 NS 发现。网关需要能通过出口访问递归 DNS 和权威 DNS 服务器（按配置放行 UDP/TCP 53，或自定义递归 DNS 端口）；若检查超时，请先排查出口防火墙和 DNS 连通性。DNS 未就绪时不会提交 CA 订单，首次按本地失败在 5 分钟后重试。DNS-01 不需要此检查。权威 DNS 就绪仍不保证 CA 的递归缓存立即更新。

---

## 2. 启用配置

DDNS 配置嵌套在 `auto_cert.dns_providers` 的每个 Provider 下：

```yaml
auto_cert:
  enabled: true
  email: admin@example.com
  dns_providers:
    - name: "aliyun-main"
      type: "aliyun"
      enabled: true
      domains: ["*.example.com", "example.com"]
      ddns:
        enabled: true
        ipv4: ""               # 留空则自动检测公网 IPv4
        ipv6: ""               # 留空则自动检测公网 IPv6
        sync_a: true           # 同步 A 记录
        sync_aaaa: true        # 同步 AAAA 记录
        # domains 可选；省略时复用上层 domains 选择 Provider。
        # 这里的通配符也只做匹配，实际记录来自已加载的 Site/Stream 精确域名。
      config:
        access_key_id: "LTAI..."
        access_key_secret: "..."
```

---

## 3. 支持的 DNS 服务商

| 服务商 | type 值 | 所需 config 参数 |
| :--- | :--- | :--- |
| 阿里云 DNS | `aliyun` | `access_key_id`, `access_key_secret` |
| 腾讯云 DNSPod | `tencent` / `tencentcloud` | `secret_id`, `secret_key` |
| Cloudflare | `cloudflare` | `api_token` |

> [!TIP]
> 除上述内置服务商外，你可以通过 **DNS Provider 插件**接入任意 DNS 服务商（自定义 `type` 名），同一插件还可同时承担证书 DNS-01 质询。开发方式见 [DNS Provider 插件开发指南](../../dns-provider-plugin-guide.md)。

---

## 4. 自动检测 IP

当 `ipv4` 和 `ipv6` 字段留空时，LiteGate 通过以下方式自动检测公网 IP：

1. 先扫描本机网卡的公网地址，排除私网及 CGNAT（`100.64.0.0/10`）地址。Linux 还会根据 `/proc/net/if_inet6` 跳过 temporary、deprecated、tentative 和 DAD 失败的 IPv6 地址，保留 stable-privacy 地址；外部探测也不会把已排除的本机地址重新发布。找不到可用地址时，分别通过 IPv4 请求 `https://api.ipify.org`、通过 IPv6 请求 `https://api6.ipify.org`，不经过 HTTP 代理。每个接口超时为 5 秒，结果按地址族和接口列表缓存 1 分钟；失败会记录日志并显示在 DDNS 状态中。
2. 获取成功后，与 DNS 记录中的值进行比较。
3. 如果不同，自动调用 DNS API 更新记录。

> [!TIP]
> 如果你的服务器有已知的固定公网 IP，建议直接填写 `ipv4` 字段以跳过自动检测。

---

可以通过 `ddns.ipv4_sources` 和 `ddns.ipv6_sources` 替换默认探测接口，每个地址族最多配置 8 个返回纯文本公网 IP 的 HTTP(S) 地址，按顺序尝试，成功后停止。例如可根据网络环境配置：

```yaml
ddns:
  enabled: true
  sync_a: true
  sync_aaaa: true
  ipv4_sources: ["https://4.ipw.cn", "https://api.ipify.org"]
  ipv6_sources: ["https://6.ipw.cn", "https://api6.ipify.org"]
```

请将 `ddns-identity.key` 与 `ddns-owned.json` 一起持久化。归属指纹使用本节点随机密钥的 HMAC-SHA-256，不再保存凭据的裸哈希；密钥丢失或损坏时停用改名恢复，原 Provider 名称不变时仍可正常清理。Linux 无法读取 IPv6 地址标记时，请显式设置 `ipv6`。

## 5. 多节点 A/AAAA 记录

LiteGate 将 A/AAAA 按 **RRset（记录集合）** 管理。每个节点只确保自己的地址在集合中，不会把其它节点已经写入的地址覆盖掉。例如三个节点都加载了 `gateway.example.com` Site 后，最终记录为：

```text
gateway.example.com.  A     203.0.113.10
gateway.example.com.  A     203.0.113.11
gateway.example.com.  A     203.0.113.12

gateway.example.com.  AAAA  2001:db8::10
gateway.example.com.  AAAA  2001:db8::11
gateway.example.com.  AAAA  2001:db8::12
```

内置阿里云、腾讯云和 Cloudflare 会追加同名记录；第三方插件也应保留 RRset 中其它节点的地址。使用 Litemesh 或 Consul 作为证书存储时，LiteGate 还会按“Provider + 域名 + 记录类型”加分布式锁，避免多个节点同时进行读改写而丢失地址：

```yaml
litemesh:
  enabled: true
  roles:
    cert_storage: true   # 启用集群证书存储及 DDNS 分布式协调
```

每次同步都是幂等的；相同地址不会重复创建。LiteGate 会短暂缓存刚验证过的结果来合并启动阶段的重复请求，之后仍会重新查询 DNS，因此人工删除记录后能够自愈。

> [!IMPORTANT]
> 多 A/AAAA 是 DNS 轮询，不是健康检查负载均衡。递归 DNS 和客户端可能缓存故障节点的地址。需要秒级摘除、权重或主动健康检查时，应在 DNS 前增加支持健康探测的流量调度，或让多个地址都落到具备健康检查能力的 LiteGate 层。

> [!WARNING]
> LiteGate 通过 `ddns-owned.json` 持久化本节点的记录归属：新地址发布成功后撤回自己的旧地址，完整扫描后撤回不再承载的域名记录。请持久化该文件。已经下线的节点无法主动撤回，仍需手动清理。新记录支持在凭据不变时重命名 Provider；若原 DNS 账号无法确定，需要恢复原配置或手动清理旧值。不会把这些行为当作节点健康探测或故障自动摘除。

---

## 6. 泛域名选择器与精确记录

当 `ddns.domains` 配置为 `*.example.com` 时，它只负责选择处理该域名范围的 DNS
Provider。LiteGate 扫描实际加载的 Site/Stream，并分别同步精确域名，例如
`refund.example.com`、`order.example.com`：

```yaml
ddns:
  enabled: true
  sync_a: true
  sync_aaaa: true
  domains:
    - "*.example.com"
```

上述配置不会创建字面量 `*.example.com` A/AAAA。即使证书 Provider 的 `domains` 包含
`*.example.com`，通配符也只用于证书范围和 Provider 匹配；同步请求本身含 `*` 时会被
直接跳过。底层记录写入接口也会拒绝任何通配 A/AAAA owner，防止其它调用路径绕过。

`*.local` 可以作为私有 DNS Provider 的匹配选择器，但仍只会发布实际加载的精确主机名。
公共 DNS 服务商通常不托管 `.local`，而且 `.local` 在终端系统上常用于 mDNS；纯内网环境
更建议使用组织控制的私有后缀，例如 `*.internal.example.com`。

---

## 7. 内网 DNS（LiteMesh KV → LiteDNS）

DDNS 把公网 IP 写到域名服务商；`dns_update` 则把本网关的内网 IP 按域名写入 LiteMesh KV，由 LiteDNS 应答内网客户端。同一个域名、同一张证书，内网直连网关。需要启用 litemesh。

```yaml
auto_cert:
  dns_update:
    enabled: true
    auto_service_host_sync: true       # 发布所有已加载站点/流的域名
    ip: ""                             # 留空自动检测出口网卡 IP
    key_prefix: "litedns/v1/records/"  # 与 LiteDNS 配置一致
    node_id: ""                        # 留空使用主机名
    record_ttl: 30
    heartbeat_interval: 30s            # KV TTL 为其 3 倍
```

详见 [内网 DNS 自动发布 - 多节点网关支持](../../dynamic-dns-multi-node.md)。
