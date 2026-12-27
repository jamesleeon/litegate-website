# List：目录网页、预览和下载

`list` 显示目录中的文件，支持 List / Grid、搜索、排序、图片预览和下载。它不提供上传、重命名、删除；需要这些功能时用 [WebDAV](webdav.md)。

## 复制即可启动

先按[文件服务快速开始](../cookbook/09-file-services.md)准备目录和全局 [config.yaml](../cookbook/file-actions-config.yaml)。下面保存为 `sites/files.yaml`，在 `shared` 放一个 `hello.txt`。

```yaml
site: "0.0.0.0"            # 匹配任意 Host，监听仍由全局配置控制。
entrypoints: [web]         # 对应 config.yaml 的 entrypoints.web。
https: false              # 本机 HTTP：http://127.0.0.1:18080/。
list:
  root: ./shared          # 相对启动工作目录，不是相对 sites 目录。
  title: 文件下载          # 页面标题；不写时为 File List。
  show_hidden: false      # 不展示点文件/目录，也拒绝它们的下载直链。
```

```sh
litegate -t -config ./config.yaml
litegate -config ./config.yaml
curl -i http://127.0.0.1:18080/hello.txt
```

浏览器打开 `http://127.0.0.1:18080/` 显示目录。`list` 始终列目录，不会因为存在 `index.html` 就自动打开它。目录、图片原文件和下载都经过同一个路由。

## 挂载到 /files

以下是完整的替代站点文件。请求 `/files/hello.txt` 对应 `./shared/hello.txt`。

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
/files:
  strip_prefix: true      # 去掉 /files，否则会查找 shared/files/hello.txt。
  list:
    root: ./shared        # Windows 绝对路径可写 D:/data/downloads。
    title: 公共下载
    show_hidden: false
```

访问 `http://127.0.0.1:18080/files/`。不要把本页的多份完整示例同时放入 `sites`；选择一份，或把所需路由合并到已有站点。

## 登录后才能浏览、预览和下载

先执行 `litegate -secret` 生成独立会话密钥，再执行 `litegate -hash '你的密码'` 生成 bcrypt 哈希。替换下面两个 `REPLACE_...` 后保存为完整的 `sites/files.yaml`。

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
# 根级配置统一处理目录页、图片、下载及 /_auth/login、/_auth/logout。
auth:
  type: sso
  secret: 'REPLACE_WITH_RANDOM_SECRET_AT_LEAST_32_BYTES' # 粘贴 -secret 的输出。
  users:
    demo: 'REPLACE_WITH_BCRYPT_HASH' # 粘贴 -hash 输出，不能写原始密码。
  session_ttl: 3600             # 登录会话秒数。
  cookie_same_site: lax
  cookie_secure: false          # 仅本机 HTTP 示例；使用 HTTPS 时改为 true。
list:
  root: ./shared
  title: 私有文件
  show_hidden: false
```

访问 `http://127.0.0.1:18080/`，登录账号是 `demo`，密码是生成哈希时输入的原始密码。可下载配套的 [List + SSO 示例](../cookbook/07-file-browser.md)。如果改为子路径路由，认证也必须覆盖登录/退出路径；不要只保护目录页而遗漏文件下载路由。

## 字段和界面行为

| 字段 | 类型 | 默认 | 说明 |
|---|---|---|---|
| `root` | string | 必填 | 预先创建的本地目录；进程需有读取权限 |
| `title` | string | `File List` | 目录页面标题 |
| `show_hidden` | bool | `false` | 是否允许点文件/目录；开启后也可能被直链读取 |
| `strip_prefix` | bool 或 string | 不剥离 | 与 `list` 平级；`true` 使用匹配到的路由前缀 |

用 List / Grid 按钮切换布局。网格可预览 PNG、JPEG、GIF、WebP、AVIF、BMP、SVG；其他文件和目录显示图标。搜索和排序作用于当前目录，布局选择由浏览器保存。

点击图片打开页面内查看器，支持上一张/下一张、方向键、移动端滑动和 Esc 关闭；图片顺序跟随当前搜索和排序。图片原文件延迟加载，服务端不生成缩略图，因此大图片仍会传输原图。

目录页一次展示该目录的条目；没有需要开启的“高性能模式”、服务端分页参数或额外缓存开关。新版的线性页面构建自动生效；大量文件仍建议按子目录组织。路径遍历和越界符号链接不会获得 root 外的文件。


## JSON 列表和下载控制

支持 `list_format: json`、MIME、过期策略、Range 控制和签名下载。参见[完整 Web Server 食谱](../cookbook/10-web-server.md)和可复制 YAML。
