# Routing Priority

When multiple Routes are defined under a single domain name, LiteGate needs to determine which route matches the current inbound request best.

---

## 1. Core Principle

The gateway checks routes in this order and stops at the first match:

1. Routes with a higher `priority`.
2. Exact paths (`=/login`).
3. Conditional routes without a path prefix, including `rule` and paths containing `*`.
4. Prefix routes, **longest first**.
5. The site fallback: the top-level action or `/`. A `/` route with conditions and a `priority` above 0 is sorted under item 1.

Note item 3: ``rule: "PathPrefix(`/api`)"`` and `/api/*` match before the longer prefix `/api/v2`. Use `/api` when you only need prefix routing. See [Routing Syntax](../03-configuration/routing-syntax.md#6-matching-order) for the full rules.

### Example Scenario:
- **Route A**: `path_prefix: /`
- **Route B**: `path_prefix: /api`
- **Route C**: `path_prefix: /api/v1`

**Resolution Results**:
- A request to `/index.html` ➡️ Matches **Route A**.
- A request to `/api/status` ➡️ Matches **Route B** (which is more specific than A).
- A request to `/api/v1/user` ➡️ Matches **Route C** (which is more specific than B).

---

## 2. Order of Match Attempt (List Order)

v2 rejects duplicate normalized matches. Distinguish routes sharing a prefix by method or header conditions; use priority for overlapping complex rules.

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

## 3. Multiple Filter Conflict Resolution

If a route uses multiple request filters (e.g., combining both `method` and `path_prefix`), the gateway prioritizes the route that satisfies all filter conditions.

---

## 4. Best Practice Tips

1.  **Hierarchical Definition**: Always place the most generic routes (like `/`) at the bottom of the configuration file.
2.  **Clear Actions**: Ensure the logic inside each route's Action is clear. Avoid errors caused by stripping path prefixes (`strip_prefix`).
3.  **Naming Convention**: Assign a meaningful `name` to each route. This is highly useful in observability logs and the Admin Dashboard.

---

## Next Steps
If you experience routes not taking effect as expected, please see: [Debugging Guide](../11-troubleshooting/debugging.md).
