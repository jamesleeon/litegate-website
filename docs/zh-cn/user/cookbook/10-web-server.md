# 静态 Web Server 配置食谱

提供多首页、MIME、过期策略、JSON 目录列表和签名下载的完整配置，不包含图片处理。

1. 将 [web-server-config.yaml](web-server-config.yaml) 保存为 `config.yaml`，将 [web-server-site.yaml](web-server-site.yaml) 保存为 `sites/web-server.yaml`。建议在新目录使用，避免与已有兜底站点冲突。
2. 创建 `www`、`shared`、`sites`、`streams`；在 `www` 放入 `index.htm`，在 `shared` 放入 `hello.txt`。相对路径以 LiteGate 启动目录为准。
3. **启动 LiteGate 之前**设置密钥环境变量，然后检查并启动。

```powershell
$env:LITEGATE_DOWNLOAD_SECRET = python -c "import secrets; print(secrets.token_urlsafe(32))"
.\litegate.exe -t -config ./config.yaml
.\litegate.exe -config ./config.yaml
```

```sh
export LITEGATE_DOWNLOAD_SECRET="$(python3 -c 'import secrets; print(secrets.token_urlsafe(32))')"
./litegate -t -config ./config.yaml
./litegate -config ./config.yaml
```

请保存生成的密钥到服务运行环境。签名工具和 LiteGate 必须使用同一个值，不同站点使用不同密钥。密钥不足 32 个 UTF-8 字节或未设置时返回 503，不会放行未签名请求。

打开 `http://127.0.0.1:18080/static/` 查看首页；打开 `/api/files/` 获取 JSON 列表。下载 [sign-static-url.py](sign-static-url.py)，在有相同密钥环境变量的终端执行：

```sh
python sign-static-url.py http://127.0.0.1:18080/download/hello.txt --ttl 600
```

将输出的完整 URL 放入浏览器或 curl。没有签名、路径或查询参数被修改时返回 403；签名正确但已过期返回 410。GET、HEAD 共用签名，允许 Range 和条件请求。签名响应固定使用 `Cache-Control: private, no-store`。

必须对包含挂载前缀和全部查询参数的最终公开 URL 签名。签名后不能追加参数、改写路径或查询、改变路径的百分号编码。跳转后的地址需要重新签名，此示例用于直接下载文件。签名不绑定 Host，不同站点、根目录或无关挂载应使用不同密钥。

## 配置含义

| 配置 | 用法 |
|---|---|
| `indexes` | 有序首页列表，与旧 `index` 互斥；目录按顺序查找，SPA 回退使用根目录中第一个存在的普通首页文件 |
| `mime_types` | 当前路由的扩展名映射，键使用含点的小写扩展名；压缩文件仍使用原始资源类型 |
| `default_type` | 仅用于没有已注册 MIME 类型的扩展名；不转换文件内容或字符编码 |
| `expires: 24h` | 按响应时间计算过期日期；Go 时长语法，例如 `168h`，不能写 `7d` |
| `expires: modified 24h` | 在有 Last-Modified 时按文件修改时间计算；负时长表示立即过期 |
| `cache_control` | 显式值优先于 expires 自动生成的 Cache-Control；HTML、带哈希资源可配置不同路由 |
| `list_format: json` | 可用于 `list`，也可用于开启 `browse: true` 且没有首页的 `serve` |
| `max_ranges` | 省略保持原行为；`0` 禁用 Range；超过配置数量按正常条件请求规则返回完整文件 |
| `bandwidth.download_after` | 每次响应前 N 字节豁免当前层的 `download` 配额；不能绕过 `total_download` 或其他层配额 |

Expires 仅为 200/206/304 生成。JSON 返回当前目录数组，目录在前，再按文件名自然排序；字段为 `name`、`size`（字节）、`mod_time`（RFC3339）、`is_dir`。继续过滤隐藏文件和越界符号链接。JSON 列表不会自动生成签名下载链接。

本地列表没有分页；存储插件沿用最多 1000 项的限制，截断时增加 `X-Listing-Truncated: true`。

## 本地缓存参数

完整默认值见 [web-server-config.yaml](web-server-config.yaml) 的 `http.static_cache`。这是进程级本地文件缓存配置，省略时保留原默认值。热加载更新限制并使旧元数据缓存失效，正在传输的请求仍可完成。

| 参数 | 默认值 | 含义 |
|---|---|---|
| `metadata_ttl` | `10s` | 元数据及缓存根目录句柄有效期，`0s` 不复用 |
| `negative_ttl` | `2s` | 文件不存在的负缓存，`0s` 每次重新检查 |
| `metadata_entries` | `10000` | 元数据项数，16 的倍数，范围 16..1048576 |
| `content_entries` | `1024` | 文件内容项数，同上 |
| `small_file_size` | `32768` | 小文件内存缓存阈值，字节；`0` 关闭文件内容内存缓存 |
| `content_bytes` | `67108864` | 文件内容总字节预算，`0` 关闭内容缓存 |
| `idle_fds_per_file` | `64` | 每文件保留的空闲 FD，`0` 不保留 |
| `idle_fds_total` | `4096` | 进程空闲 FD 上限，主要用于 Linux |

字节参数范围 0..1 GiB，TTL 范围 0s..1h。默认策略保留既有 Range 和预压缩文件的 256 KiB 缓存优化；修改小文件阈值时应用新阈值。内容字节预算不包含压缩缓存、元数据或活跃请求缓冲区。存储插件继续使用独立的 `storage_meta_ttl`。
