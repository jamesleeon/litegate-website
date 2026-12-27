# 将 v1 / Lite 站点配置迁移到 v2

`litegate config migrate` 批量把旧标准格式（顶层 `domain:`）和 Lite 格式转换为统一的 `site:` 格式。支持本地站点文件、Consul KV、LiteMesh KV，以及 KV 中已有的 `_release.json` 发布快照。

本版本继续兼容旧格式。可以先部署带迁移命令、支持 v2 的版本，在所有消费同一 KV 的实例都支持 v2 后迁移，确认加载成功，再升级到未来移除旧语法的版本。

## 预览与一键写入

在网关平时使用的工作目录执行，`config.yaml` 中的相对路径仍相对于当前工作目录。

```bash
# 自动选择当前配置使用的后端，只读取和校验
litegate config migrate --config config.yaml

# 全部校验通过后，备份并原位写入
litegate config migrate --config config.yaml --write
```

默认是只读预览，也可显式传 `--dry-run`。预览列出将转换的文件名/键名、原格式及数量，不输出配置正文。`--write` 与 `--dry-run` 不能同时使用。

自动选择遵循运行时优先级：启用 `roles.config_watch` 的 Consul，其次为 LiteMesh，否则为 `sites_dir`。需要指定后端时使用 `--source file|consul|litemesh`；KV 地址、令牌、命名空间和站点前缀读取主配置。显式指定 KV 后端时可以迁移尚未启用 `config_watch` 的配置。

```bash
# 本地目录（覆盖 sites_dir，并选择文件后端）
litegate config migrate --config config.yaml --sites ./sites --write

# 一个本地文件
litegate config migrate --config config.yaml --file ./sites/app.lite.yaml --write

# 当前主配置中的 Consul 或 LiteMesh
litegate config migrate --config config.yaml --source consul --write
litegate config migrate --config config.yaml --source litemesh --write

# 只迁移站点前缀下一个 KV 文档；不用填写完整前缀
litegate config migrate --config config.yaml --source consul --key app.yaml --write
```

未提供 `--config` 时读取 `LITEGATE_CONFIG`，否则读取 `config.yaml`。只有隐式默认主配置不存在且传入 `--sites` 或 `--file` 时，才使用默认全局配置；有全局资源、插件或凭据引用的站点应提供实际主配置，并使用与网关一致的插件二进制及运行环境。

## 校验与转换规则

- 批量范围是站点目录或 KV 站点前缀直属的 `.yaml` / `.yml` 文档。支持同一文件内多个 YAML 文档及 Lite 多域名映射，不递归扫描子目录；KV 中有无法支持的嵌套 YAML 键会报错，避免遗漏后仍报告成功。
- 已是 v2 的文档经过校验后保持原字节不变；重复执行不会再改写，也不会额外生成备份。本地隐藏文件默认跳过；KV 中以点开头的站点键仍参与迁移，与 KV 加载行为一致。
- 同目录/前缀的 `_shared.yaml` 或 `_shared.yml` 用于解析共享定义，并保持原样。两者不能同时存在。
- 转换保留路由顺序、优先级、命名 Service、middleware 顺序、传输配置及凭据引用。Lite 隐式启用 HTTPS 的行为会显式写为 `https: true`，避免与 v2 的默认值不同。Unix socket 和 FastCGI 地址按原配置保留。
- 旧配置省略或留空 `domain` 时，迁移采用实际加载入口的默认域名规则：文件及 KV 发布快照去掉 `.yaml` / `.yml` 后缀，逐键 KV 保留普通 YAML 后缀（只去掉 `.lite` / `.lite.yaml` / `.lite.yml`）。例如逐键 KV 的 `kv-nodomain.test.yaml` 迁移后仍写为 `site: kv-nodomain.test.yaml`；显式域名优先。
- 原配置和生成的 v2 都经过统一 Loader 校验，并比较有效配置。未知字段、无效配置或不能等价表达的写法会导致整批在写入前失败，错误指明相关文档。修正问题后重新执行。
- 迁移的未知字段检查比旧格式 KV 运行时加载更严格：运行时可能只记录警告，迁移会拒绝写入，需先清理这些字段。
- 转换后 YAML 会重新排版，原注释和锚点写法不保留；完整原文保存在备份里。配置文件名和 KV 键名保持不变，`.lite.yaml` 中的顶层 `site:` 会优先按 v2 识别。
- 输出采用 v2 完整写法，显式保留 `upstream_type: static`、`https: true` 等有效设置，因此通常比原 Lite 简写更长。

命令只转换站点语法，不转换主配置、Stream、服务发现标签或外部部署模板。如果文件/KV 由 Helm、GitOps、Dashboard 发布等系统管理，也需要更新其配置源，防止后续发布覆盖迁移结果。符号链接和 ConfigMap 文件挂载会拒绝原位迁移，应迁移其上游配置源。

## 备份与恢复

写入前输出 `Backup: <路径>/backup.json`。本地目录迁移默认保存在站点目录的同级 `.litegate-migrations` 中，KV 迁移默认保存在当前工作目录的 `.litegate-migrations` 中。可用 `--backup-dir /path/to/backups` 指定父目录，但不能放进正在迁移的站点目录。备份包含完整原配置，按凭据文件管理；支持权限的平台上，新备份目录和文件分别使用 `0700`、`0600`。

```bash
# 预览恢复；指定与迁移时相同的后端和站点目录
litegate config restore --config config.yaml --backup /path/to/backup.json

# 恢复原始文件或 KV 内容
litegate config restore --config config.yaml --backup /path/to/backup.json --write

# 如果迁移时显式指定了目录，恢复时也指定该目录
litegate config restore --config config.yaml --sites ./sites --backup /path/to/backup.json --write
```

恢复会核对后端身份与配置修订值。已经是原文的文档直接跳过；迁移后被人工修改的文档会阻止恢复，避免覆盖新改动。恢复也可以重复执行。

已有 KV 发布快照时，命令只修改快照内的站点，并通过一次 CAS 提交，保留 Stream 内容和未选中的站点，不改动已停用的旧独立键。逐键 KV 和本地文件按文档写入，整批不具备事务性；中途冲突或 I/O 失败时可能已经完成部分写入，命令返回非零退出码并给出备份位置。排除冲突后，可用该备份恢复已完成部分，或重新执行迁移完成剩余文档。

迁移期间暂停其他配置编辑/发布。KV 每次写入使用 CAS；本地文件写入前检查内容修订，但不能对任意外部文件编辑器提供跨进程事务保证。迁移完成后确认网关热加载状态及关键请求；离线 Loader 校验不连接业务上游，不能替代运行验证。
