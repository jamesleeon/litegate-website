# Access Log (访问日志)

访问日志记录了通过 LiteGate 的每一个 HTTP(S) 请求。它是分析流量分布、定位接口报错和审计安全事件的核心数据源。

---

## 1. 启用配置

在 `config.yaml` 中全局定义访问日志的输出行为：

```yaml
log:
  format: json            # json 或 console —— 控制所有日志输出(含访问日志)
  access_log:
    enabled: true
    stdout: true          # 访问日志输出到控制台
    level: info           # none / error / warn / info / debug
    file_enabled: false   # 设为 true 后写入文件
    file: ""              # 可选；file_enabled=true 时默认 ./logs/access.log
    max_size: 100         # 可选；单日志文件最大大小 (MB)
    max_age: 7            # 可选；旧日志文件最大保留天数
    max_backups: 30       # 可选；最大保留的旧日志文件个数
    compress: true        # 可选；是否压缩旧日志文件 (gzip)
    routing_detail: false # 设为 true 输出详细的路由决策日志
```

---

## 2. 日志字段说明 (JSON 格式)

LiteGate 的访问日志包含丰富的路由元数据，方便下游大数据平台分析。

| 字段 | 说明 | 示例 |
| :--- | :--- | :--- |
| `time` | 请求完成的时间 | `2026-03-22T10:00:00Z` |
| `client_ip` | 客户端真实 IP | `1.2.3.4` |
| `method` | HTTP 方法 | `POST` |
| `path` | 请求路径 | `/api/v1/user` |
| `status` | HTTP 响应状态码 | `200` |
| `latency` | 网关处理总延迟 (ms) | `15.5` |
| `upstream` | 后端真实实例 IP | `10.0.0.5:8080` |
| `site` | 所属站点域名 | `api.example.com` |
| `route` | 匹配到的路由名称 | `user-service-route`|

---

## 3. 采集模式与性能

访问日志支持三种输出目标（`stdout` / `file` / `webhook`），可同时开启，均由后台执行 I/O；请求线程仍需完成字段提取、格式化和非阻塞入队。

| 输出目标 | 写入方式 | 对请求性能的影响 | 适用场景 |
| :--- | :--- | :--- | :--- |
| `webhook` | 异步批量 POST | 格式化、复制和入队 | 第三方集中分析、不落盘 |
| `file` | 后台缓冲写入及轮转 | 格式化和入队 | 本地保存、采集器读取 |
| `stdout` | 后台缓冲输出；console 格式逐条处理 | 格式化和入队 | 容器采集、开发调试 |

队列有界，队列满时丢弃日志以避免阻塞请求。仅需远程分析时可关闭 stdout 和文件，减少重复输出。

**两种推荐部署模式：**

1.  **集中式模式**：通过 `webhook` 将日志异步推送到第三方日志服务或 MQ 入口，再由消费者分析或落库。日志投递为尽力而为，队列满或发送失败时可能丢弃日志。

    ```yaml
    log:
      format: json
      access_log:
        enabled: true
        stdout: false       # 只向第三方发送
        file_enabled: false # 不写本地日志文件
        webhook:
          enabled: true
          url: http://<mq-ingress>/access-log  # 异步入队即返回的 MQ 入口
          batch_size: 100   # 每批最多条数，默认 100
          interval: 1s      # 批量发送间隔，默认 1s
    ```

2.  **文件模式**：后台缓冲写入本地文件并自带轮转清理，可由独立采集器读取。磁盘或采集器的容量仍需按日志量规划。

    **默认安全兜底**：开启 `file_enabled: true` 但未配置轮转参数时，网关默认在单文件达到 100MB 时切割，且仅保留最近 7 天历史日志，防止磁盘无限堆积。可按磁盘空间自定义：

    ```yaml
    log:
      access_log:
        file_enabled: true
        max_size: 100      # 可选；单日志文件最大大小 (单位: MB)
        max_age: 7         # 可选；旧日志文件最大保留天数 (若与 max_backups 均未配置，默认保留 7 天)
        max_backups: 30    # 可选；最多保留的历史归档日志文件个数
        compress: true     # 可选；是否将历史日志进行 gzip 压缩
    ```

---

## 4. 其他最佳实践

1.  **分流存储**: 使用文件模式时，建议将日志存储在单独的磁盘分区，以防因磁盘爆满影响系统运行。
2.  **优雅关闭**: 进程关闭时，网关会在停止接收请求后自动 Flush webhook 缓冲区，尽量减少日志丢失（集中式模式下日志投递本身为尽力而为，极端情况下仍可能丢弃）。
3.  **ELK 集成**: 文件模式下推荐配合 Filebeat 直接采集 JSON 格式日志到 Elasticsearch。


## 自定义访问日志模板

```yaml
log:
  format: json
  access_log:
    enabled: true
    stdout: true
    file_enabled: true
    file: ./logs/access.log
    template: '{client_ip} - [{timestamp}] "{method} {uri}" {status} {size_bytes} "{referer}" "{user_agent}" {cost_ms}'
```

`{uri}` 和 `{referer}` 中的 query 参数值默认写成 `REDACTED`（保留参数名），避免 token、OAuth code、API key 明文落盘。需要原样记录时在 `access_log` 下设置 `raw_query: true`。

`template` 统一控制访问日志的终端、文件和 Webhook 输出；留空沿用现有格式。运行日志继续由 `log.format` 控制，看板保留结构化数据。文件轮转、异步写入和日志级别过滤照常生效。

Webhook 未配置模板时发送内置 JSON 对象数组，`Content-Type: application/json`。JSON 对象模板同样发送 JSON 对象数组，但每条记录使用自定义字段；文本模板发送逐行文本，`Content-Type: text/plain; charset=utf-8`。`batch_size` 和 `interval` 对三种模式均生效。已有文本模板接收端若依赖原有固定 JSON Webhook，升级时请改用 JSON 模板或清空模板。

仅通过 Webhook 发送、不写文件和终端：

```yaml
log:
  access_log:
    enabled: true
    stdout: false
    file_enabled: false
    template: '{client_ip} {method} {path} {status} {size_bytes} {cost_ms} {trace_id}'
    webhook:
      enabled: true
      url: http://log-service/access-log
      batch_size: 100
      interval: 1s
```

第三方逐行解析请求体即可。模板字段的转义规则保持一致；投递为尽力而为，队列满或发送失败时可能丢失日志，不提供持久化重试。

### 自定义 JSON 对象与批量投递

将 `template` 写为 JSON 对象模板，会在启动时编译 JSON 结构。每条记录只生成配置的字段，程序负责 JSON 转义；Webhook 始终把记录组成标准 JSON 数组（即使只有一条），第三方解析一次 JSON 后遍历即可。

```yaml
log:
  access_log:
    enabled: true
    stdout: false
    file_enabled: false
    template: '{"timestamp":"{timestamp}","client_ip":"{client_ip}","method":"{method}","path":"{path}","status":{status},"size_bytes":{size_bytes},"cost_ms":{cost_ms},"trace_id":"{trace_id}","user_agent":"{user_agent}"}'
    webhook:
      enabled: true
      url: http://log-service/access-log
      batch_size: 100
      interval: 1s
```

`status`、`size_bytes`、`cost_ms` 和 `geo_asn` 作为完整占位值时输出数字（占位符加引号也保留数字类型）；嵌入较长字符串时仍为字符串。其他字段输出字符串，缺失字符串为空，JSON 时间戳使用 RFC3339Nano。支持嵌套对象、数组和常量；字段名必须固定。终端和文件每行输出一个 JSON 对象。文本模板行为保持不变。

例如，一批 100 条访问日志对应一次 POST 和一个包含 100 个对象的数组，不会变成 100 次 POST，也不会将每条 JSON 编码成字符串。低流量时 `interval` 会发送不足 100 条的批次。单个后台发送任务串行投递，有界队列满时丢弃，不会无限增加发送并发。

支持字段：`timestamp`、`client_ip`、`method`、`path`、`uri`（含查询参数）、`host`、`status`、`size_bytes`、`cost_ms`、`upstream`、`route`、`site`、`trace_id`、`referer`、`user_agent`。时间为现有结构化日志时间戳，耗时单位为毫秒，保留小数精度；空的 Referer 和 User-Agent 输出 `-`。缺失字段输出 `-`。字段值中的换行、控制字符、引号和反斜杠会转义，防止请求伪造额外日志行。模板必须为单行，未知字段或不完整占位符会在配置验证时报告错误。这是 LiteGate 的 `{字段}` 模板，不直接解析 Nginx `$变量` 格式。

日志级别、访问日志模板和输出目标在配置成功重载后生效。站点和路由均匹配时写入指定文件，其他路由使用匹配站点的文件，其余请求使用默认输出。

```yaml
log:
  access_log:
    enabled: true
    files:
      - site: example.com
        route: checkout
        file: ./logs/checkout.log
    client_ip: ip_mask
    request_headers: {X-Request-ID: keep}
    response_headers: {ETag: keep}
    cookies: {session: redact}
```

结构化日志可按名称选取请求头、响应头和 Cookie，分别设置 keep、redact 或 hash（使用进程级随机密钥的 HMAC-SHA256，同一进程内结果稳定，重启或跨节点后不同）。client_ip 还支持 ip_mask，保留 IPv4 /24 或 IPv6 /48 前缀。
