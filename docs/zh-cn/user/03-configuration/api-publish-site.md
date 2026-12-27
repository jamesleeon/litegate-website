# 通过 API 发布站点

第三方应用或部署平台可以把 YAML 原文放进 JSON 的 `content` 字段，调用 LiteGate 管理 API 创建、更新和删除站点。LiteGate 持续作为网关，代理后端业务并管理 HTTPS。

## 1. 准备网关和站点

在服务端 `config.yaml` 开启 Dashboard，设置自动化调用 Token，然后启动或重启 LiteGate：

```yaml
dashboard:
  enabled: true
  port: 9999
  token: "REPLACE_WITH_API_TOKEN"

auto_cert:
  enabled: true
  email: "ops@your-domain.com"
```

API 与 Dashboard 共用端口，请通过可信网络或 HTTPS 管理入口访问。`X-API-Key` 使用的是 `dashboard.token`，不是证书 Webhook 的 Token；这是管理权限，不应直接分发给互不信任的客户。

在调用方创建 UTF-8 文件 `customer-app.yaml`：

```yaml
site: https://app.your-domain.com
/:
  proxy: http://10.0.0.20:8080
```

将域名替换为你控制的真实域名，A/AAAA 记录指向 LiteGate 的对应公网地址，HTTP-01 验证需要公网 80 端口可达，业务 HTTPS 需要 443 可达。LiteGate 必须能访问上游 `10.0.0.20:8080`；这里的上游地址从网关所在网络解释。

## 2. `filename` 和 `content` 如何提交

```json
{
  "type": "site",
  "filename": "customer-app.yaml",
  "content": "site: https://app.your-domain.com\n/:\n  proxy: http://10.0.0.20:8080\n"
}
```

`filename` 是服务端配置制品的名称，不是客户端文件路径；相同名称用于更新同一制品。它支持 `.yaml` 和 `.yml`，不能包含目录、`..` 或路径分隔符。配置写入当前网关实际使用的本地文件、Consul 或 LiteMesh 后端。

`content` 是完整的 YAML 字符串，不是 URL 或文件名。JSON 解码会还原换行、缩进和引号；让 JSON 库读取文件后序列化即可，不要手工拼接 JSON、转义换行或把 YAML 转成一行。保存接口也接受 JSON 对象，但提交原始 YAML 更适合保留注释和原有表达。

## 3. 校验、预览和保存：完整 Python 示例

编辑已有配置时，可先 `GET /api/config/files?type=site` 列出文件，再 `GET /api/config/file?type=site&filename=customer-app.yaml` 读取 `data.content` 和 `data.revision`。将正文作为 YAML 编辑，版本可直接作为保存的 `expected_revision`；下面的流程使用预览返回的版本，同时检查变更差异。详细视图和响应约定见 [Dashboard API](../08-observability/dashboard-api.md)。

以下脚本只使用 Python 标准库。设置环境变量 `LITEGATE_API_URL`（如 `http://127.0.0.1:9999`）和 `LITEGATE_API_TOKEN`，与 YAML 文件一起运行。脚本不会自动发布共享草稿，避免把其他尚未审核的变更一并发布。

```python
import json
import os
from pathlib import Path
from urllib.request import Request, urlopen

base = os.environ["LITEGATE_API_URL"].rstrip("/")
token = os.environ["LITEGATE_API_TOKEN"]
filename = "customer-app.yaml"
content = Path(filename).read_text(encoding="utf-8")

def post(path, payload=None):
    request = Request(
        base + path,
        data=json.dumps(payload or {}, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json", "X-API-Key": token},
        method="POST",
    )
    with urlopen(request, timeout=60) as response:
        result = json.load(response)
    if result.get("success") is False:
        raise RuntimeError(result)
    return result

# 校验接口 HTTP 200 也可能返回 valid: false，必须检查正文。
candidate = {"kind": "site", "filename": filename, "content": content}
validation = post("/api/config/validate", candidate)
if not validation.get("valid"):
    raise RuntimeError(validation)

# 预览不落盘、不重载；revision 标识当前存储或草稿中的基线。
preview = post("/api/config/preview", candidate)
print("preview:", json.dumps(preview, ensure_ascii=False, indent=2))

# 基线已变化会返回 HTTP 409；应重新预览后决定，不能直接盲目重试。
saved = post("/api/save", {
    "type": "site", "filename": filename, "content": content,
    "expected_revision": preview["revision"],
})
print("saved:", json.dumps(saved, ensure_ascii=False, indent=2))
data = saved.get("data", {})
if data.get("requires_publish"):
    print("Draft requires review and publication:", data["draft_id"])
elif data.get("activation") != "applied":
    raise RuntimeError("Saved but not confirmed applied; inspect activation and runtime")
```

`expected_revision` 可省略，但省略后不保护并发覆盖；新文件预览返回 `revision: "missing"`，可以据此实现“仅当文件仍不存在时创建”。预览后的配置内容应保持不变，修改后重新校验和预览。

## 4. 是否需要显式发布

默认未开启 `dashboard.release_control.enabled`：保存后会尝试应用配置。不要只检查 HTTP 200 或 `success: true`，还要读取 `data.activation`：

| 值 | 含义和下一步 |
|---|---|
| `applied` | 当前实例已完成配置重载；仍需检查实际业务和证书 |
| `pending` | 已存储，等待重载或 KV watcher；检查运行时是否收敛 |
| `failed` | 已存储，但应用失败；检查 `data.message` 并修复配置 |
| `superseded` | 重载期间配置再次变化；重新读取或预览当前版本 |

开启发布控制后，保存返回 `data.requires_publish: true` 和 `data.draft_id`。当前草稿可能包含其他调用方的修改，先检查整个草稿和 diff，再发布。以下 Bash 示例需要 `curl`，`DRAFT_ID` 来自保存响应：

审核差异后，在 read 命令处粘贴同一次 diff 响应头中的 X-Release-Revision。该值覆盖整个草稿和线上站点、流配置。缺少版本号返回 HTTP 428，版本冲突返回 HTTP 409。冲突后请重新审核差异。MCP 的 publish_release 须传入 get_release_diff 返回的 revision。

```bash
curl --fail-with-body -H "X-API-Key: $LITEGATE_API_TOKEN" \
  "$LITEGATE_API_URL/api/releases/$DRAFT_ID"
curl --fail-with-body -X POST -H "X-API-Key: $LITEGATE_API_TOKEN" \
  "$LITEGATE_API_URL/api/releases/$DRAFT_ID/validate"
curl -i --fail-with-body -H "X-API-Key: $LITEGATE_API_TOKEN" \
  "$LITEGATE_API_URL/api/releases/$DRAFT_ID/diff"
# 检查上面的版本、校验报告和 diff 后执行：
read -r REVISION
curl --fail-with-body -X POST -H "X-API-Key: $LITEGATE_API_TOKEN" \
  -H "X-Release-Revision: $REVISION" \
  "$LITEGATE_API_URL/api/releases/$DRAFT_ID/publish"
```

校验请求成功不等于校验报告通过；发布内部会再次校验。多文件发布、历史和回滚见[配置发布控制面](../../release_control_guide.md)。

## 5. 确认生效、更新和删除

通过 `GET /api/routing` 检查当前路由，再访问 `https://app.your-domain.com/` 验证证书和后端响应。证书申请是异步过程，配置 `applied` 不代表证书已签发、DNS 已传播或所有集群节点已收敛；可结合网关日志和证书 Webhook 判断签发结果。

更新时修改本地 YAML，保持相同 `filename`，重新执行校验、预览和保存流程。删除请求为：

```json
{"type": "site", "filename": "customer-app.yaml"}
```

将其 POST 到 `/api/delete`；开启发布控制时仍需发布草稿。删除接口目前没有 `expected_revision` 条件保护，应协调并发删除与更新。删除站点不会替你删除客户 DNS 记录。

完整接口见 [Dashboard API](../08-observability/dashboard-api.md)。API 能力与后续改进见[与 Caddy 管理 API 对比](api-caddy-comparison.md)。
