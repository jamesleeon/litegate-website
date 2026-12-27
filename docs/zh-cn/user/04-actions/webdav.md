# WebDAV：只读共享、账号读写和浏览器管理

WebDAV 用于文件下载、目录属性查询，以及有权限时的上传、创建目录、复制、移动、锁和删除。文件存储在本地目录，不支持把 `kv_mode` 当成文件存储；站点配置来自 KV 时，YAML 写法仍相同。

## 复制即可使用的只读共享

先按[文件服务快速开始](../cookbook/09-file-services.md)准备工作目录和全局 [config.yaml](../cookbook/file-actions-config.yaml)。下面是完整的 `sites/files.yaml`；先创建 `shared/hello.txt`。

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false                 # 本机 HTTP：http://127.0.0.1:18080/dav/。
/dav:
  # 自动使用 /dav 挂载前缀，不要再配置 strip_prefix 或 rewrite。
  webdav:
    root: ./shared           # 相对启动工作目录；Windows 可写 D:/data/shared。
    read_only: true          # 允许读取，拒绝 PUT、MKCOL、DELETE 等写入。
    web_ui: true             # 浏览器显示目录管理页面；纯 DAV 可设 false。
    browse: true             # 本例允许匿名浏览目录。
    direct_download: true    # 本例允许匿名下载文件。
    show_hidden: false       # 不公开 .env、.git 等隐藏内容。
```

```sh
litegate -t -config ./config.yaml
litegate -config ./config.yaml
curl -i http://127.0.0.1:18080/dav/hello.txt
curl -i -X PROPFIND -H 'Depth: 1' http://127.0.0.1:18080/dav/
```

浏览器打开 `/dav/` 会看到只读页面；DAV 客户端也填写同一个 URL。PROPFIND 正常返回 `207 Multi-Status`。未认证写入会被拒绝，可能是 401 或 403。

## 配置管理员可写、访客只读

下载带注释的完整文件：[webdav-private-site.yaml](../cookbook/webdav-private-site.yaml)。先生成密码哈希，再用该文件替换 `sites/files.yaml`，不要与上一份完整站点同时加载。

```sh
litegate -hash '你的管理员密码'
litegate -hash '你的只读账号密码'
```

对应 YAML 如下；必须将两个 `REPLACE_...` 替换成输出中的完整 bcrypt 哈希。客户端使用原始密码。

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false                   # 本机 HTTP；对外部署时配置 HTTPS。
/dav:
  webdav:
    root: ./shared
    web_ui: true
    show_hidden: false
    browse: false              # 不允许匿名浏览。
    direct_download: false     # 不允许匿名下载。
    read_only: true            # 默认只读，下面显式 rw 的 admin 可覆盖。
  auth:                        # 与 webdav 平级，不要嵌入 webdav 内。
    type: basic
    realm: File Services
    allow_anonymous: false
    users:
      admin: 'REPLACE_WITH_ADMIN_BCRYPT_HASH'
      reader: 'REPLACE_WITH_READER_BCRYPT_HASH'
    permissions:
      admin: rw                # 浏览、下载、上传、创建、复制、移动、删除。
      reader: ro               # 浏览和下载；写操作返回 403。
```

浏览器会提示输入账号密码，DAV 客户端选 Basic Auth。`read_only: true` 是默认权限；显式 `permissions.admin: rw` 可以覆盖它。要所有账号只读，将每个账号权限设为 `ro`。`permissions` 控制读写，不是登录账号白名单；只在 `users` 中定义允许登录的账号。进程自身也必须拥有目标目录的写权限。

例如，使用快速开始中已准备的 `shared/hello.txt` 上传和下载（Windows PowerShell 使用 `curl.exe`）：

```sh
curl -i -u admin -T ./shared/hello.txt http://127.0.0.1:18080/dav/uploaded.txt
curl -i -u reader http://127.0.0.1:18080/dav/uploaded.txt
curl -i -u admin -X DELETE http://127.0.0.1:18080/dav/uploaded.txt
```

`-u admin` / `-u reader` 让 curl 询问密码，不必把密码写入命令。上传可返回 201/204，删除成功返回 204。

## 浏览器表单登录（本地 SSO）

此例使用整个站点，登录/退出路径也由同一配置处理。先执行 `litegate -secret` 和 `litegate -hash '你的密码'`，替换密钥和哈希；仍保存为替代的 `sites/files.yaml`。

```yaml
site: "0.0.0.0"
entrypoints: [web]
https: false
webdav:
  root: ./shared
  web_ui: true
  browse: false
  direct_download: false
  show_hidden: false
  read_only: true
# auth 与 webdav 平级；浏览器走表单会话，DAV 客户端走同账号 Basic Auth。
auth:
  type: sso
  sso_enabled: true
  allow_anonymous: false
  secret: 'REPLACE_WITH_RANDOM_SECRET_AT_LEAST_32_BYTES'
  cookie_secure: false        # 本机 HTTP 才用 false；HTTPS 改为 true。
  cookie_same_site: lax
  session_ttl: 3600
  users:
    admin: 'REPLACE_WITH_ADMIN_BCRYPT_HASH'
  permissions:
    admin: rw
```

浏览器访问 `http://127.0.0.1:18080/` 后登录；此方案无需 OIDC Provider。DAV 客户端通常无法完成表单登录，应使用 `admin` 和原始密码的 Basic Auth。对接 Keycloak/Authentik 等外部服务见 [OIDC](../05-middleware/oidc.md)，其身份/权限配置不能直接等同于这里的本地账号。

## 字段速查与排查

| 位置/字段 | 意义 |
|---|---|
| `webdav.root` | 预先存在的本地共享目录 |
| `webdav.web_ui` | 是否为浏览器显示文件管理界面 |
| `webdav.browse` | 是否允许匿名浏览；不是账号写权限 |
| `webdav.direct_download` | 是否允许匿名文件下载 |
| `webdav.read_only` | 默认只读权限；有认证时显式账号 `rw` 可覆盖 |
| `auth.users` | 用户名到完整 bcrypt 哈希的映射 |
| `auth.permissions` | 对账号设置 `ro` 或 `rw`；JWT 按 `subject_claim`（默认 `sub`）的值匹配 |

`auth: {type: jwt}` 要求请求携带有效令牌，配置字段与普通路由相同。通过验证的用户默认只读，写入需设 `read_only: false`，或在 `permissions` 中给该用户 `rw`；令牌中没有用户标识时始终只读。只有显式配置 `allow_anonymous: true`（且未关闭 `browse`）或 `direct_download: true` 时，才允许不带令牌读取。携带无效令牌一律返回 401。

省略 auth 且不写 `read_only` 时默认匿名只读。确需匿名写入时必须显式设 `read_only: false`，这会开放所选目录的上传/删除能力；不要将前面的只读示例无意改成公共写入。

401 检查凭证；403 检查账号权限及文件系统权限；423 检查锁和 Lock-Token。不要将 WebDAV 路由限制为 GET/POST，它还需要 PROPFIND、PUT、MKCOL、COPY、MOVE、LOCK、UNLOCK、DELETE 等方法。前置代理须保留挂载前缀，并放行请求体与方法；上传大小/超时还取决于前置代理和磁盘，不能使用不存在的 `http.write_timeout` 字段。

默认阻止隐藏路径、路径遍历和越界符号链接。共享内容带 `Content-Security-Policy: sandbox`；上传 HTML/SVG 不应作为本站脚本执行。若开启 `render_markdown`，上传 Markdown 中的原始 HTML 作为文本处理。

WebDAV PUT 缓冲复用与 PROPFIND 请求内根句柄复用自动生效，没有额外 YAML 开关。对外账号访问请按 [HTTPS 配置](../06-certificates/auto-cert.md)设置 TLS 入口；本页的 HTTP 和 `cookie_secure: false` 用于本机演示。
