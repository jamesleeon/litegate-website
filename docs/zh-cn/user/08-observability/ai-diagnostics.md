# 用 AI 诊断运行中的网关

网关出问题时（网站打不开、证书异常、上游连不上），可以让 AI 通过 MCP 直接读取网关的运行状态来排查。给 AI 用的是**只读的诊断 Token**，AI 只能看，不能改配置。

## 1. 配置诊断 Token

```yaml
mcp:
  enabled: true
  port: 8080
  token: "replace-with-a-random-admin-secret"        # admin：完全权限，自己保留
  diagnose_token: "replace-with-a-random-diag-secret" # 只读诊断：给 AI 用
```

- 两个 Token 都用足够长的随机值，且不能相同。修改后重载配置即可生效，旧 Token 立即失效。
- 至少要配一个 Token；一个都没配时，所有 MCP（SSE）连接都会被拒绝。
- 诊断 Token 只能调用诊断类工具：`diagnose_site`、`test_connection`、`get_gateway_status`、`get_recent_requests`、`get_recent_errors`、`list_certificates_status`、`list_active_tunnels`、`get_connect_status`。它不能读取完整配置，也不能保存、删除、发布、重载或回滚配置。
- 需要更细的权限时，可以用 `access_tokens` 列表，`permission` 取 `diagnose`、`configure` 或 `admin`。`configure` 可以读配置、校验和预览变更，但不能保存。

MCP 仅通过运行中网关的 SSE 入口提供，所有客户端都需要 Token。诊断数据来自所连接的网关实例；请先用 `test_connection` 确认实例与权限。

## 2. 连接地址

- 直连：`http://<网关 IP 或域名>:<mcp.port>/sse`，不需要配置 `public_url`。
- 通过网关转发：`http(s)://<网关域名>/mcp/sse`，同样使用诊断 Token。
- 只有当反向代理改了路径时，才需要配置 `mcp.public_url`，让 SSE 返回的消息地址与客户端看到的一致。

MCP 监听本身是明文 HTTP，Token 会随每个请求发送。暴露到公网时，建议放在 HTTPS 反向代理后面，或者限制来源 IP。

Dashboard 右上角的 **Connect AI Tools** 会显示当前的连接地址、诊断 Token 是否已配置，以及可以直接复制的客户端配置。

## 3. 配置 AI 客户端

大多数支持 SSE 的 MCP 客户端都使用类似的配置：

```json
{
  "url": "http://203.0.113.10:8080/sse",
  "transport": "sse",
  "headers": {
    "Authorization": "Bearer <mcp.diagnose_token>"
  }
}
```

连上之后，先让 AI 调用 `test_connection`，把返回的实例 ID 和 Dashboard 里 "Gateway identity" 显示的对比一下，确认连的是同一个网关。然后直接提问，例如："为什么 example.com 打不开？" AI 会调用：

```json
{"name":"diagnose_site","arguments":{"domain":"example.com","path":"/api","method":"GET"}}
```

## 4. 诊断结果怎么看

`diagnose_site` 返回固定结构：`instance`、`collected_at`、`configuration`、`scope`、`findings`、`evidence`、`uncertainty`。每条结论都标注可信度：`confirmed`（已确认）、`suspected`（怀疑）或 `insufficient`（证据不足），并引用对应的证据。

- 请求记录只覆盖本进程保留的最近已完成请求（最多返回 20 条），没有记录不代表没有流量。
- 错误最多关联 5 条，按 trace ID 匹配，不相关的全局错误不计入。
- 路由模拟只使用传入的方法和路径，不带请求头、查询参数、客户端 IP，真实请求可能命中别的路由。
- 上游 TCP 探测只针对已配置的上游地址，每秒最多一次，超时 2 秒。TCP 连通不代表应用健康。
- `verify_http: true` 会额外发起一次不带认证的 GET 请求，可能和失败的客户端请求表现不同。
- 证书只看本机的证书元数据；按需签发或外部 TLS 终止的情况可能查不到。
- 采集期间配置可能变化，结论中的配置指纹来自当前 loader，不是独立验证的发布版本。
