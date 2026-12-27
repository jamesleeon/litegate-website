# GeoIP（地域访问控制）

GeoIP 使用本地 MMDB 数据库识别客户端 IP 的国家、省州和 ASN，通过命名中间件 `geo_access` 限制 HTTP 请求，也可以只把归属信息写入访问日志。请求处理不调用外部 GeoIP API。

[English](../../../en/user/05-middleware/geoip.md) · [用户手册](../README.md)

## 1. 准备数据库

使用包含 GeoIP 功能的新版本 LiteGate，并准备正式数据库。按需要选择：

| 需要的能力 | 数据库 | 全局配置字段 |
|---|---|---|
| 国家访问控制或国家日志 | GeoLite2-Country / GeoIP2-Country | `geoip.database` |
| 国家和省州访问控制；城市信息查询 | GeoLite2-City / GeoIP2-City | `geoip.database`，替代 Country 库 |
| ASN 访问控制或 ASN 日志 | GeoLite2-ASN / GeoIP2-ASN | `geoip.asn_database` |

只按国家限制时，一份 Country MMDB 就够了；不需要同时加载 Country 与 City。ASN 是独立数据源，只在需要时配置。

可以从 [MaxMind GeoLite 数据库说明](https://dev.maxmind.com/geoip/geolite2-free-geolocation-data/)开始，注册账号并按官方流程获取数据库。下载后解压，配置指向实际的 `.mmdb` 文件。LiteGate 不代为下载数据库；下载凭据不需要写入 LiteGate 的 GeoIP 配置。

当前只支持上述 Country/City/ASN 数据结构的 MMDB，不支持 CSV、旧 DAT、压缩包或任意自定义 MMDB。把文件改名为 `.mmdb` 不会转换其格式。仓库测试用的 `*-Test.mmdb` 仅用于自动化测试，不是生产数据库。

## 2. 快速开始：只允许指定国家访问

### 2.1 在全局配置中启用数据源

将下面内容合并到现有 `config.yaml`，保留已有配置。端口和目录按实际部署调整；以下示例使用 HTTP 8080 便于验证：

```yaml
http:
  port: 8080
sites_dir: /etc/litegate/sites

geoip:
  enabled: true
  database: /var/lib/litegate/geoip/GeoLite2-Country.mmdb
  reload_interval: 5m
```

GeoIP 不需要独立监听端口。仅启用 `geoip` 不会限制任何站点，必须在目标路由上引用 `geo_access` 中间件。

建议使用绝对路径，并确保 LiteGate 运行账号可读取文件。相对数据库路径以**进程工作目录**为基准，不以 `config.yaml` 所在目录为基准。Windows 可使用 `D:/LiteGate/geoip/GeoLite2-Country.mmdb` 这样的 YAML 路径；容器内应填写挂载后的容器路径。

### 2.2 新建站点配置

保存为 `/etc/litegate/sites/admin.yaml`：

```yaml
site: admin.example.com
https: false

middlewares:
  regional-access:
    type: geo_access
    config:
      allow_countries: CN
      on_unknown: deny

/:
  use: [regional-access]
  respond: "GeoIP access allowed"
```

这份配置只允许数据库国家代码为 `CN` 的客户端 IP 访问；其他国家、无法查询归属及缺少国家字段的请求返回 `403 Forbidden`。`respond` 便于验证策略，通过后可替换为：

```yaml
/:
  use: [regional-access]
  proxy: 127.0.0.1:9000
```

生产站点的 HTTPS 配置按[站点配置说明](../03-configuration/site-yaml-v2-concepts.md)设置，GeoIP 不改变证书管理方式。

### 2.3 校验并重启

使用实际部署的二进制、配置来源及工作目录执行：

```bash
litegate -t -config /etc/litegate/config.yaml
```

校验会检查数据库能否读取、格式和类型是否兼容，以及中间件配置与必要数据源。它不代表真实客户端归属已正确识别。首次启用全局 GeoIP 后需要重启 LiteGate；例如已有 systemd 服务名为 `litegate` 时：

```bash
sudo systemctl restart litegate
sudo journalctl -u litegate -n 100 --no-pager
```

服务名按实际部署替换；容器部署则重启对应实例。

### 2.4 从客户端验证

从允许地区的客户端访问服务器，域名尚未配置 DNS 时可用：

```bash
curl --resolve admin.example.com:8080:SERVER_IP \
  http://admin.example.com:8080/
```

将 `SERVER_IP` 换成服务器实际可达地址。示例中允许请求返回 `GeoIP access allowed`，拒绝请求返回 403；更换为 proxy 后，成功状态由后端决定。

**本机回环和私网地址不会得到公网地理归属**，因此使用 `on_unknown: deny` 时，本机 `curl` 或内网直连被拒绝属于预期行为。应从真实公网客户端验证；随意添加 `X-Forwarded-For` 不会模拟成可信客户端。

## 3. 配置字段

### 全局 `geoip`

| 字段 | 类型 | 默认值 | 说明 |
|---|---|---|---|
| `enabled` | bool | `false` | 启用本地 GeoIP 服务 |
| `database` | string | 空 | Country 或 City MMDB 路径 |
| `asn_database` | string | 空 | ASN MMDB 路径 |
| `reload_interval` | duration string | `5m` | 本地文件检查间隔；`0s` 关闭自动检查 |

启用时至少提供一个数据源。国家策略要求 `database`，省州策略要求 City 库，ASN 策略要求 `asn_database`。

### 命名中间件 `geo_access.config`

| 字段 | 值示例 | 说明 |
|---|---|---|
| `allow_countries` | `"CN,JP"` | 允许组的国家代码 |
| `deny_countries` | `"US,CA"` | 拒绝组的国家代码 |
| `allow_subdivisions` | `"CN-BJ,CN-SH"` | 允许组的一级行政区代码，要求 City 库 |
| `deny_subdivisions` | `"CN-BJ"` | 拒绝组的一级行政区代码，要求 City 库 |
| `allow_asns` | `"64500,64501"` | 允许组的 ASN；此处数字仅作语法示例 |
| `deny_asns` | `"64500"` | 拒绝组的 ASN；替换成要限制的实际 ASN |
| `on_unknown` | `deny` 或 `allow` | **必填**，无法确定策略所需归属时的处理方式 |

所有值使用标量，多值用逗号分隔，不写 YAML 列表。至少设置一个 allow/deny 字段；空列表项、未知字段和非法格式会被拒绝。国家/省州代码会转为大写；ASN 使用非零 uint32 十进制数字，不加 `AS` 前缀。没有独立的 `enabled` 中间件字段；移除路由的 `use` 引用即可停止该路由使用此策略。

## 4. 规则如何组合

同一字段内多个值是 **OR**；同一个 allow 或 deny 组里的不同字段是 **AND**。先判断 deny，再判断 allow。

```yaml
middlewares:
  regional-access:
    type: geo_access
    config:
      allow_countries: "CN,JP"
      deny_asns: "64500,64501"
      on_unknown: deny
```

上述配置需要同时加载地理库和 ASN 库。命中任一被拒绝 ASN 时拒绝；确认没有命中拒绝组后，国家为 CN 或 JP 才允许。

如果将 `allow_countries` 与 `allow_asns` 写在同一策略中，表示“国家符合**且** ASN 符合”，不是二选一。只配置 deny 时，能够确定不命中的请求允许通过。

条件有“命中、不命中、未知”三种结果：同一 AND 组中，任一已知条件为 false，该组就是不命中；否则有必需字段缺失时，该组为未知。deny 组为未知时继续检查 allow：allow 明确不命中时拒绝；其余情况仍为未知，执行 `on_unknown`。只配 deny 且结果未知时也执行 `on_unknown`。

`on_unknown` 覆盖未命中记录、字段缺失、非公网/特殊地址、无效 IP 和查询错误。**`allow` 只放行最终仍未知的结果；已知国家不在 allow 列表中时仍然拒绝**。缺少全局服务或必需数据库属于配置错误，不会由 `on_unknown: allow` 绕过。

只保护部分路径时，将 `use` 挂在对应路由上，其他路由不引用该中间件。GeoIP 中间件不会放宽已有 IP 访问控制或认证规则。

## 5. 位于代理或 CDN 后面

GeoIP 使用网关入口统一解析的客户端 IP。若前面有代理，在全局配置声明实际可信的代理地址或网段：

```yaml
real_ip:
  trusted_proxies:
    - 10.20.0.10/32
```

上面的地址只是示例，请替换为自己的代理出口。前置代理应正确维护转发链。没有可信代理配置时，LiteGate 可能看到代理地址；不可信来源提供的 XFF 不会被当作访客身份。不要为方便测试把所有来源设置为可信代理。

详见 [IP 访问控制](ip-restriction.md#3-代理后的真实客户端-ip)。

## 6. 访问日志与运行状态

### 仅记录归属，不限制访问

启用全局数据源后，合并以下日志配置即可；不必挂载 `geo_access`：

```yaml
log:
  access_log:
    enabled: true
    geoip: true
```

结构化访问日志在 `request` 内增加 `geo_country`、`geo_subdivision`、`geo_asn`、`geo_status`。没有 ASN 数据时 ASN 值为 0；不能据此推断真实 ASN。国家查询成功也不代表省州或 ASN 字段一定存在。

文本模板也支持这些占位符：

```yaml
log:
  access_log:
    enabled: true
    template: '{client_ip} {host} {status} {geo_country} {geo_subdivision} {geo_asn} {geo_status}'
```

模板中的 GeoIP 字段会自行触发查询，不要求额外设置日志的 `geoip: true`，但全局 `geoip.enabled` 必须开启。模板缺失的归属字段为空。`geo_status` 可能为 `found`、`not_found`、`non_public`、`invalid_ip`、`unavailable`；其中 `found` 表示至少一类记录命中，不保证每个字段都有值。

### 查看数据库是否加载

如果已有受保护的 Dashboard，可使用其现有鉴权查询；以下端口以 Dashboard 实际配置为准：

```bash
curl -H "X-API-Key: $TOKEN" http://127.0.0.1:9999/status/json
```

检查响应中的 `geoip`：`enabled`、`generation`、`geographic` / `asn` 的 `type` 与 `build_epoch`、`last_check`、`last_load`、`last_error`、`reload_success` 和 `reload_failure`。只要有一个数据源成功切换就会递增活动代际；部分成功时仍保留失败源的错误，并可能同时增加成功与失败计数。此功能不会自动开启 Dashboard；鉴权和启用方式见 [Dashboard API](../08-observability/dashboard-api.md)。

已开启指标时，还可查看 `litegate_geoip_lookups_total`、`litegate_geoip_lookup_duration_seconds`、`litegate_geoip_reloads_total`、`litegate_geoip_database_build_epoch`。

## 7. 更新数据库与配置

LiteGate 只检查并重载本地文件，不从 MaxMind 下载更新。部署方可按 [MaxMind 更新指南](https://dev.maxmind.com/geoip/updating-databases/)单独安排下载任务。

将完整的新文件写到同一文件系统的临时路径，再替换正式文件，例如 Linux 下：

```bash
# 先确认下载已完成，且新文件对 LiteGate 运行账号可读。
cp /path/to/download/GeoLite2-Country.mmdb \
  /var/lib/litegate/geoip/GeoLite2-Country.mmdb.next
mv /var/lib/litegate/geoip/GeoLite2-Country.mmdb.next \
  /var/lib/litegate/geoip/GeoLite2-Country.mmdb
```

不要将下载中的半文件直接覆盖到活动路径。等待检查间隔后查看 `generation`、`last_load` 和错误信息；两个数据源独立判断和更新，损坏、不可读或被拒的数据源保留旧版本，不阻塞另一个库。地理库降级被拒后，ASN 仍可更新，状态持续保留地理库错误，直到问题修复。Country 升级为 City 可以热加载；City 降级为 Country 会被拒绝并要求重启。同一份被拒绝的降级文件不会每个周期反复整读、校验和记录警告；文件再次变化时才重试。

全局开关、路径、检查间隔变更均要求重启；中间件策略沿用站点配置加载流程，可先运行 `-t` 再发布。`reload_interval: 0s` 时，替换文件后需要重启才会加载。多节点分别维护本地文件；需要多个库严格使用同一发布版本时，停服部署整套文件后再启动。

单个文件上限 512 MiB。当前使用不可变内存副本，更新期间需容纳旧、新两套数据库；关闭自动检查不会卸载已加载的数据。

## 8. 常见问题与当前边界

| 现象 | 检查方向 |
|---|---|
| 启动时报 `open failed` | 路径、运行账号权限、工作目录、容器挂载 |
| 报 `unsupported MMDB schema` 或 `invalid MMDB` | 是否已解压，是否下载了 CSV/错误类型，是否把 ASN 放入了地理库字段 |
| 省州规则无法加载 | `database` 必须是 City 库，代码使用 `CN-BJ` 这样的带国家前缀格式 |
| 本机或内网测试总是 403 | `on_unknown: deny` 下，回环/私网地址按未知归属处理 |
| 所有访问看起来来自同一地区 | 检查可信代理配置、转发链和日志里的 `client_ip` |
| 更新后仍是旧版本 | 检查轮询是否关闭、文件是否确实变化，以及 `last_error`；失败时保留旧版本是预期行为 |
| 配置了数据源但没有任何限制 | 定义中间件后还必须在目标路由 `use` 引用 |

当前支持 HTTP 国家、省州、ASN 访问控制与归属日志；城市名称尚不能用于访问策略，L7 支持国家和 ASN 路由匹配（见第 10 节），暂未提供地域请求头注入或地域限流；TCP/UDP/SOCKS5 Stream 和扫描防护的接入见下节。IP 归属描述网络出口，VPN 或代理会改变结果，管理后台仍应配合认证。

相关参考：[全局配置](../03-configuration/global-config.md) · [中间件管线](pipeline.md) · [访问日志](../08-observability/access-log.md) · 仓库示例 (`examples/geoip/README.md`)

## 9. L4 Stream 与扫描防护

Stream 可直接内联相同的策略字段，复用全局 GeoIP 数据源：

```yaml
name: regional-tcp
protocol: tcp
port: 15432
enabled: true
upstream: 127.0.0.1:5432
geo_access:
  allow_countries: CN
  deny_asns: '64500'
  on_unknown: deny
```

TCP 和 SOCKS5 在 IP ACL 之后、握手或连接后端之前判断一次；UDP 在创建 session 时判断，已有 session 不按包重查。拒绝的 UDP 源 IP 缓存 30 秒，每个监听器最多 4096 项，数据库 Generation 更新会使缓存失效。UDP 插件没有代理 session，按源 IP 缓存准入结果 30 秒，最多 4096 项。策略变更通过原有 Stream 重载生效，不追溯终止已有 TCP/SOCKS5 连接。Stream 当前使用内联策略，不引用 HTTP 命名中间件。

扫描防护可以为指定 ASN 增加少量风险分：

```yaml
scan_protection:
  enabled: true
  geo_asn_scores:
    64500: 5
```

请替换示例 ASN。需要启用全局 GeoIP 并配置 ASN 库；ASN 必须非零，每项分数为 1–10。仅在记录已有可疑行为时查询和加分，每个 IP 在观察窗口内最多加分一次；GeoIP 不设置 StrongSignal，单凭 ASN 不会触发封禁。普通入口检查先查已有 IP 状态，不逐请求查库。记录的探测事件包含可用的 `country` 与 `asn` 字段。

Service 由 app 统一管理，HTTP 策略、日志、scan 与 L4 共用已验证的数据库快照。无消费方的 HTTP 请求不挂载 GeoIP 查询状态；非可信直连连接复用按 Generation 失效的懒查询结果，可信代理按请求解析并缓存。启动完整校验一次，`-t` 使用独立的只读校验快照，普通配置热重载不整读或 Verify 数据库。

数据库热更新不会重新判定已建立的 TCP/SOCKS5 连接或 UDP 会话。SNI 直连保留对端地址；Forward/Connect 分发的 Stream 使用传入连接的 `RemoteAddr`，与 IP ACL 一致。该地址可能是协议层根据已验证的来源元数据构造的逻辑客户端地址；GeoIP 不另行解析隧道 HTTP 转发头。部署前请确认它代表真实客户端；若实际得到私网、回环或未知隧道出口地址，`on_unknown: deny` 会拒绝访问。

## 10. L7 按国家或 ASN 选择上游

在路由的 `match.rule` 中使用 `GeoCountry("CN")` 或 `GeoASN("13335")`。支持多个字符串参数，例如 `GeoCountry("CN", "HK")`；同一函数内多个值为 OR。国家代码不区分大小写，ASN 必须为非零 uint32 十进制字符串，不加 `AS` 前缀。规则可与路径、方法、`ClientIP()` 等条件组合，沿用现有路由优先级。

```yaml
site: regional.example.com
routes:
  - name: mainland
    priority: 200
    match:
      rule: 'GeoCountry("CN")'
    proxy: http://127.0.0.1:9001
  - name: selected-asn
    priority: 100
    match:
      rule: 'GeoASN("13335")'
    proxy: http://127.0.0.1:9002
/:
  proxy: http://127.0.0.1:9003
```

将示例后端替换为实际服务。CN 优先走 9001；其余已知 ASN 为 13335 的请求走 9002；其他及未知请求走 9003。需要全局启用 GeoIP，国家规则要求 `geoip.database`，ASN 规则要求 `geoip.asn_database`；缺失数据源会在配置校验阶段报错。数据库文件仍由启动或 `-t` 完整校验。

路由匹配不拒绝请求，没有 `on_unknown` 设置。私网、无效 IP、缺失记录或字段、查询不可用都属于未知，单独的地域条件不匹配；`!GeoCountry("CN")` 对未知结果仍不匹配，不能把未知当作已知国外。AND 中已知 false 优先于未知，OR 中已知 true 优先于未知。例如 `Path("/health") || GeoCountry("CN")` 可以通过独立的路径条件命中。请配置显式兜底路由，不要用取反表达式代替兜底。

国家与 ASN 条件、不同候选路由复用同次路由判断的首个懒查询结果；热更新不会在一次路由选择中混用不同代际。将便宜条件写在前面（如 `PathPrefix("/api") && GeoCountry("CN")`），短路时无需查库。未使用地域规则、日志或访问策略的请求不会因此挂载 GeoIP lookup。

`ClientIP()` 现在优先使用入口解析的真实客户端 IP，和 GeoIP 保持一致；没有入口元数据时回退到连接地址，不自行信任 XFF。位于 CDN/LB 后应正确配置 `real_ip.trusted_proxies`。Dashboard 路由解释中的 `client_ip` 也可以用于预演地域规则。

`geo_access` 仍是独立的访问控制：拒绝后不会尝试下一路由。如果需要“国内走 A，海外走 B”，不要继续在站点顶层挂载仅允许 CN 的 `geo_access`，否则海外请求仍会被拒绝。此分流能力仅用于 L7；L4 当前仍使用连接准入策略。

同一 URL 按地域返回不同内容时，请关闭该路径的 CDN 缓存，或由后端设置 `Cache-Control: private`。LiteGate 不会自动添加地域相关的 `Vary` 头，共享缓存可能把一个地域的响应返回给另一个地域。MCP `lookup_route` 可传入 `client_ip` 模拟地域路由；未传时，工具会提示结果依赖 GeoIP。
