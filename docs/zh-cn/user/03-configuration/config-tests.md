# 路由用例测试与变更影响（`litegate test`）

`litegate -t` 只检查配置能否加载。`litegate test` 进一步回答：某个请求会命中哪条路由、能到哪些实例、会不会被拒绝；以及换成新配置后，哪些结果会变。

命令不启动网关，不访问后端、注册中心或 Redis，也不消耗限流额度。路由匹配、改写、JWT 身份投影、IDS 决策和实例筛选调用的是网关自身的代码。

## 快速开始

```yaml
# cases.yaml
instances: # 代替服务发现，列出该服务的全部实例
  orders:
    - {id: acme-1, port: 9001, metadata: {cluster: acme, version: v2}}
    - {id: shared-1, port: 9002, metadata: {cluster: shared, version: v1}}

tests:
  - name: acme 只访问自己的集群
    request:
      host: app.example.com
      path: /api/orders
      protocol: https
      identity: {tenant: acme}
    expect:
      route: orders-api
      instances: [acme-1]
      excluded: {shared-1: selector}
```

```bash
litegate test --config config.yaml cases.yaml
```

```text
PASS    acme 只访问自己的集群
        not checked: authentication (assumed to succeed for request.identity)

1 passed, 0 failed, 0 unknown
```

有用例失败或无法判断时，命令以非零状态退出，可直接用于 CI。可运行的完整样例见 `examples/ids-saas-routing/cases.yaml`。

## 参数

| 参数 | 说明 |
| --- | --- |
| `--config` | 要测试的主配置，默认 `config.yaml`；未指定时也接受 `LITEGATE_CONFIG` |
| `--workdir` | 配置中相对路径的起点，默认是主配置所在目录。网关实际从别的目录启动时需要指定 |
| `--baseline` | 旧的主配置；指定后比较两份配置 |
| `--baseline-workdir` | 旧配置的 `--workdir` |
| `--json` | 输出 JSON |
| `-v` | 显示每个用例的模拟结果、逐实例原因和加载告警 |

## 用例字段

未知字段会报错，避免拼错的断言被忽略。

**`instances`**：键为服务发现中的服务名，或 `命名空间/服务名`。每个实例可写 `id`、`address`（默认 `127.0.0.1`）、`port`、`metadata`、`tags`、`healthy`（默认 `true`）、`gray`；`id` 省略时为 `address:port`。配置里写死的静态上游不需要列出。

**`request`**

| 字段 | 说明 |
| --- | --- |
| `host` | 必填，非默认端口要带上 |
| `path` | 可带查询参数，默认 `/` |
| `method`、`headers`、`cookies` | 方法默认 `GET` |
| `protocol` | 如 `https`；站点开启 `force_https` 时，HTTP 请求的结果是 308 |
| `entrypoint` | 站点限定监听入口时需要 |
| `client_ip`、`remote_ip` | IP 或 GeoIP 条件需要。只有 `remote_ip` 属于可信代理时，转发头才会保留 |
| `identity` | 认证通过后的身份；省略表示匿名 |

`identity` 描述的是“认证已成功”，不校验 Token：

- JWT 路由：`tenant`、`subject` 会填入路由 `tenant_claim`、`subject_claim` 指定的声明，其他声明写在 `claims`。
- 其他认证方式：用 `headers` 写出认证成功后注入的请求头。
- 路由没有认证时会忽略 `identity`。直接在 `headers` 中写 `X-Tenant-ID` 会像真实请求一样被删除。

**`expect`**：只检查写出的字段。

| 字段 | 说明 |
| --- | --- |
| `site`、`route`、`path` | `path` 是改写后的路径与查询参数 |
| `outcome` | `forward`、`respond`、`reject`、`not_found`、`handled`（健康检查等内置端点，或文件等未模拟的动作） |
| `status` | 仅限网关自己返回的状态码；后端的状态码无法模拟 |
| `location` | 网关自己返回的 `Location` 响应头，不限于重定向；`""` 表示没有该响应头 |
| `selector`、`meta`、`meta_fallback` | 最终生效的硬条件、软偏好，以及软偏好是否回退 |
| `instances` | 候选实例的完整集合，顺序不限；`[]` 表示没有候选 |
| `excluded` | 实例被排除的原因 |

排除原因：`service_tag`、`registry_unhealthy`、`active_health`、`selector`、`route_tags`、`meta_preference`、`passive_ejected`、`gray_split`、`connect_offline`。

## `PASS`、`FAIL` 与 `UNKNOWN`

`UNKNOWN` 表示断言依赖无法模拟的步骤，例如：

- 服务没有列在 `instances` 中，或路由使用 `weighted` / `failover` 组合服务。
- 匿名请求遇到由外部服务决定结果的认证，或请求自带未经校验的 Token。
- 路由有 IP 限制，但用例没写 `client_ip`。
- 断言 `location`，但路由使用了插件中间件，或错误响应可能被 `error_pages` 替换。
- IDS Provider 没有声明支持模拟。内置 `js` 支持；自定义 Provider 见 [IDS Provider 插件开发](../../ids-provider-plugin-guide.md)。

以下中间件会真实执行：`headers`（含 `request_headers`、`response_headers`）、`strip_prefix`、`replace_path_regex`、`redirect_scheme`、`redirect_regex`、`ip_restriction`、`geo_access`、`cors`。

`not checked` 列出已配置但没有执行的步骤，如 WAF、限流和插件中间件。它们不影响用例结果，但可能改变真实请求。

测试也不覆盖：由服务标签或 KV 生成的站点、L4 Stream、负载均衡最终选中哪个实例、重试，以及运行中的健康和熔断状态。上线前仍需用真实请求验证关键路径。

## 比较两份配置

```bash
litegate test --baseline old/config.yaml --config new/config.yaml cases.yaml
```

两份配置要各有自己的目录，例如用 `git worktree` 检出旧版本。同一批用例分别在两边运行，旧配置在独立子进程中加载。此模式下 `expect` 可以省略；写出的断言只检查新配置。

```text
CHANGED acme 只访问自己的集群
        instances: [acme-1] -> [shared-1]
SAME    beta 使用共享集群

Cases: 1 changed, 1 same, 0 unknown
Changed files: sites/app.yaml (changed)
Route orders-api of app.example.com (changed): 2 case(s)
NOT VERIFIED route reports of app.example.com (added): no decided case reaches it
1 changed route(s) are not verified; add cases for them.
```

- 受影响的租户只来自你写的用例；没有用例的租户不会出现在结果里。
- `NOT VERIFIED` 是定义有变化、但没有用例覆盖的路由。
- `js` 策略脚本变化时，引用它的路由也算变化。
- 只改了站点级或全局设置时，路由列表可能为空，以 `Changed files` 为准。
- `SAME` 只表示模拟得到的结果相同。超时、重试、文件目录等未模拟的设置变化后，用例仍可能是 `SAME`；此时路由行会提示没有用例体现出差异。
- 网关自己返回的响应头或正文有变化时，只提示 `response` 不同，不输出内容。
- `CHANGED` 不影响退出状态。断言失败、断言无法判断，或任一侧无法比较时返回非零。
- 报告包含模拟结果（如路径、Selector、重定向目标），不输出配置文件内容。
