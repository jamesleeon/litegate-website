# 文件服务：复制配置即可启动

这套配置在一个 HTTP 端口上同时提供静态网站、目录下载页和只读 WebDAV，不需要域名、证书或后端服务。

下载两个文件，按下面的名称保存：

- [file-actions-config.yaml](file-actions-config.yaml) → `config.yaml`（监听器、配置目录）。
- [file-actions-site.yaml](file-actions-site.yaml) → `sites/files.yaml`（三个文件服务的规则）。

## 1. 准备目录和测试文件

在独立工作目录中运行 LiteGate；相对路径均以这个目录为基准，**不是以 YAML 所在目录为基准**。

```text
file-services/
├── config.yaml
├── sites/
│   └── files.yaml
├── streams/
├── www/
│   └── index.html
└── shared/
    └── hello.txt
```

Linux / macOS：

```sh
mkdir -p sites streams www shared
printf '<h1>LiteGate file services</h1>\n' > www/index.html
printf 'Hello from LiteGate\n' > shared/hello.txt
```

Windows PowerShell：

```powershell
New-Item -ItemType Directory -Force sites, streams, www, shared | Out-Null
Set-Content -Encoding utf8 www/index.html '<h1>LiteGate file services</h1>'
Set-Content -Encoding utf8 shared/hello.txt 'Hello from LiteGate'
```

这些命令准备目录和测试内容；两个 YAML 文件仍需按上面的名称保存。后续命令假设 `litegate` 在 PATH 中；否则使用 `./litegate` 或 `.\litegate.exe`。文章中的 `curl` 命令在 Windows PowerShell 中使用 `curl.exe`，避免调用同名别名。

## 2. 校验和启动

```sh
litegate -t -config ./config.yaml
litegate -config ./config.yaml
```

| 访问地址 | 结果 |
|---|---|
| `http://127.0.0.1:18080/static/` | 返回 `www/index.html` |
| `http://127.0.0.1:18080/files/` | 显示 `shared` 的 List / Grid 目录页 |
| `http://127.0.0.1:18080/files/hello.txt` | 下载或显示该文件 |
| `http://127.0.0.1:18080/dav/` | 浏览器显示只读 WebDAV 页面；DAV 客户端也连接此地址 |

`site: "0.0.0.0"` 表示匹配任意 Host，**不决定监听网卡**。要让局域网设备访问，将全局 YAML 的 `entrypoints.web.address` 改成服务器实际的局域网 IP 和端口，再把 URL 中的 `127.0.0.1` 换成该 IP。此示例公开读取所选目录，不开放匿名写入。

## 3. 改成自己的目录

直接编辑 `sites/files.yaml` 中的 `root`；Windows 路径建议写成 `D:/data/downloads`。目录需预先存在，LiteGate 进程需有读取权限；账号可写时，进程还必须有文件系统写权限。

| 想做什么 | 修改位置 |
|---|---|
| 换静态网站目录 | `/static.serve.root`，把构建产物放进去 |
| 换目录下载页的目录和标题 | `/files.list.root`、`title` |
| 换 WebDAV 共享目录 | `/dav.webdav.root` |
| 改 URL 前缀 | 改 `/static`、`/files`、`/dav` 这些路由键 |
| 只保留一种服务 | 删除不需要的完整路由块 |
| 账号控制上传、下载 | 使用下面的私有 WebDAV 配置 |

上表中的点号表示 YAML 层级，不是要新增名为 `/static.serve.root` 的字段。本例给 Serve/List 显式写出 `strip_prefix: true`：List 需要配置剥离前缀，Serve 默认也会使用匹配前缀。WebDAV 自动处理挂载前缀，不要再剥离一次。

## 4. WebDAV 账号读写

下载 [webdav-private-site.yaml](webdav-private-site.yaml)。先生成两个账号的密码哈希：

```sh
litegate -hash '替换为你的管理员密码'
litegate -hash '替换为你的只读账号密码'
```

把输出中的完整 bcrypt 哈希分别填入 `auth.users.admin` 和 `auth.users.reader`，再用该文件**替换** `sites/files.yaml`。`admin: rw` 可以读写，`reader: ro` 只能读取。客户端连接 `http://127.0.0.1:18080/dav/`，输入用户名和原始密码，不要输入哈希。

这是本机 HTTP 演示；对外部署账号认证时，按 [HTTPS 配置](../06-certificates/auto-cert.md) 设置 TLS 入口。不要把多份使用相同 `site` 的完整示例同时放入 `sites`；已有站点应合并所需路由，而不是再新增竞争站点。

## 5. 选择合适的动作

- [Serve](../04-actions/serve.md)：网站资源、默认首页、SPA、浏览器缓存及压缩。
- [List](../04-actions/list.md)：目录网页、搜索、排序、图片预览和下载；不提供上传、删除。
- [WebDAV](../04-actions/webdav.md)：DAV 客户端、文件管理界面、账号权限及上传、复制、移动、删除。
- [List + SSO](07-file-browser.md)：浏览器登录后浏览和下载。

List 页面构建、WebDAV PUT 缓冲复用和 PROPFIND 请求内根句柄复用由程序自动处理，**不需要新增性能开关或缓存参数**。浏览器缓存头与这些内部优化是两回事。
