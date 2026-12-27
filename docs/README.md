# LiteGate 文档 / Documentation

[中文文档](zh-cn/README.md) · [English documentation](en/README.md)

## 中文

用户手册介绍当前代码的安装、配置、部署与插件开发。1.0 之前配置格式和插件 API 可能变化，升级前请阅读[更新记录](../CHANGELOG.md)。

示例中的域名、地址和凭据仅用于演示，请替换为自己的配置。不要提交真实密码、Token、证书私钥或运行数据。

Docker 部署请参阅 [Docker 指南](../deploy/docker/README.md)，CI 和发布设置请参阅[工作流说明](../.github/CI.md)。部分其他示例尚未迁入，文中以路径说明保留引用。

维护时同步更新中英文版本。标有 `GENERATED FILE` 的配置手册应修改 `internal/configdocs/docs/` 中的源文件，再执行 `go generate ./internal/configdocs/...`。

证书服务 API、远程 DNS 证书服务和监听器提供者三篇指南目前仅有中文版本，其余迁入主题具有对应的中英文路径。

## English

The guides cover installation, configuration, deployment and plugin development for the current code. Configuration and plugin APIs may change before 1.0; read the [changelog](../CHANGELOG.md) before upgrading.

Example domains, addresses and credentials are illustrative. Never commit real passwords, tokens, certificate private keys or runtime data.

See the [Docker guide](../deploy/docker/README.md) and [CI and release setup](../.github/CI.md). Some other examples have not yet been migrated; their paths remain as references.

Update both language editions together. For manuals marked `GENERATED FILE`, edit sources in `internal/configdocs/docs/` and run `go generate ./internal/configdocs/...`.

The certificate service API, remote DNS certificate service and listener provider guides currently have Chinese editions only. Other migrated topics have matching language paths.

## 检查 / Checks

```sh
python scripts/check_docs.py --sync
go run ./tools/doccheck
```

官网源码位于 `website/`，部署配置位于 `deploy/website/site.yaml`。修改 `docs/` 后运行同步检查，再提交文档和官网镜像。

Website sources are in `website/`; deployment configuration is in `deploy/website/site.yaml`. After editing `docs/`, sync the website mirrors and commit both copies.
