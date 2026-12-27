# 路由优先级解析 (Routing Priority)

当一个域名下定义了多个路由（Routes）时，LiteGate 需要决定哪个路由最匹配当前的入站请求。

---

## 1. 核心原则

网关按下面的顺序检查路由，命中第一条就停止：

1. `priority` 更高的路由；
2. 精确路径（`=/login`）；
3. 没有路径前缀的条件路由，包括 `rule` 和带 `*` 的路径；
4. 前缀路由，**越长越优先**；
5. 站点兜底：顶层动作或 `/`。带条件且 `priority` 大于 0 的 `/` 按第 1 条排序。

注意第 3 条：``rule: "PathPrefix(`/api`)"`` 和 `/api/*` 会先于更长的前缀 `/api/v2` 匹配。只需要按前缀选路时，请使用 `/api`。完整规则见[路由语法](../03-configuration/routing-syntax.md#6-匹配顺序)。

### 示例场景：
- **路由 A**: `path_prefix: /`
- **路由 B**: `path_prefix: /api`
- **路由 C**: `path_prefix: /api/v1`

**匹配结果**：
1. 请求访问 `/index.html` ➡️ 匹配 **路由 A**。
2. 请求访问 `/api/status` ➡️ 匹配 **路由 B**（比 A 更具体）。
3. 请求访问 `/api/v1/user` ➡️ 匹配 **路由 C**（比 B 更具体）。

---

## 2. 顺序匹配规则 (List Order)

v2 拒绝重复的规范化匹配条件。同一路径需要按 method、header 等条件区分；复杂规则重叠时使用 priority 明确优先级。

```yaml
site: example.com
routes:
  - name: first-match
    match: {path_prefix: "/data", method: [GET]}
    respond: first-match
  - name: second-match
    match: {path_prefix: "/data", method: [POST]}
    respond: second-match
```

---

## 3. 过滤器冲突处理

如果路由使用了多种过滤器（如 `method` 加 `path_prefix`），网关会优先保障满足所有过滤条件的路由。

---

## 4. 最佳实践建议

1.  **分层定义**: 始终将最通用的路由（如 `/`）放在配置文件的最下方。
2.  **明确 Action**: 确保每个路由的 Action 逻辑清晰，避免因剥离前缀（strip_prefix）导致的转发路径错误。
3.  **命名规范**: 为每个路由设置有意义的 `name`，这在可观测性日志和 Dashboard 中非常有用。

---

## 下一步
如果你遇到了路由未生效的情况，可以查看 [调试指南](../11-troubleshooting/debugging.md)。
