# 大文件传输与请求体保护

`rate_limit` 限制请求次数；`bandwidth` 限制上传、下载的字节速率。普通代理和文件响应保持流式处理，不会把整个文件放进内存。

全局配置（`config.yaml`）：

```yaml
http:
  max_request_body_size: 67108864 # 默认 64MiB；0 表示不限大小
  body_buffer_budget: 67108864   # 默认 64MiB；0 使用默认预算
  bandwidth:
    total_upload: 20971520       # 当前进程所有路由合计 20MiB/s
    total_download: 52428800     # 当前进程所有路由合计 50MiB/s
```

站点配置：

```yaml
site: files.example.com
max_request_body_size: 1048576 # 站点默认 1MiB
bandwidth:
  total_download: 20971520    # 本站所有路由合计 20MiB/s

/upload:
  max_request_body_size: 4294967296 # 本路由允许 4GiB；显式 0 表示不限大小
  bandwidth:
    key: ip
    upload: 2097152               # 同一 IP 的并发上传合计 2MiB/s
    download: 4194304             # 同一 IP 的并发下载合计 4MiB/s
    total_upload: 10485760        # 本路由所有客户合计 10MiB/s
  limit_conn: 4
  limit_conn_key: ip
  proxy: http://127.0.0.1:8080

/:
  serve: ./public
```

所有速率使用整数，单位为 **字节/秒**，0 关闭该项限制。`key` 默认 `ip`，采用 LiteGate 已解析的可信客户端 IP，不直接相信客户端提交的转发头；`global` 让 `upload` / `download` 在该配置层所有请求之间共享。每个方向独立计量。同一 IP 的多个连接共享额度；IP 相同的 NAT 用户也共享额度。

全局、站点、路由额度同时生效。站点层额度跨该站点所有路由共享，路由层跨该路由所有连接共享。采用令牌桶，初始突发最多 32KiB（低于 32KiB/s 时最多一秒额度）；不能把它理解成每一毫秒都严格匀速。等待会响应请求取消和截止时间。限速增加传输时长，代理超时需要与文件大小和速率匹配；结合 `limit_conn` 限制长时间占用的请求。

请求体大小按“路由显式值 → 站点正数值 → 全局值”选择。站点的 0 继承全局；路由的显式 0 覆盖为不限大小。已知长度超限时不读取 Body，立即返回 413；chunked、未知长度请求在读取过程中按实际字节数限制。流式上传超限前的部分数据可能已经到达后端，后端需要自行保证失败上传的清理和提交原子性。响应已经开始发送后才发生的超限无法改写先前的状态码。

重试缓存只读取已知长度且小于 1MiB 的请求；大文件和未知长度请求保持流式转发，跳过重试和镜像。`disable_chunked` 需要缓存，仍限制为 2MiB，不适用于大文件上传。命名镜像中间件有独立的 4MiB 上限。

`body_buffer_budget` 是当前进程代理重试、`disable_chunked` 和命名镜像缓存的共享预算，按读取上限的三倍预留，覆盖缓冲区增长。异步重放或镜像完成后才释放预留。预算不足时跳过可选的重试缓存或镜像；必须缓存的 `disable_chunked` 返回 503。该预算不是整个进程的 RSS 上限，连接缓冲区、IDS、响应缓存和插件仍有各自的资源开销。

带宽限速适用于普通 HTTP 上传、代理响应、静态文件及缓存命中响应；下载按压缩后 HTTP Body 的字节数计量，不包括 TLS、HTTP 头等协议开销。WebSocket、CONNECT 和其他劫持连接的隧道数据不在本功能范围内。第一版额度仅在本实例共享，多实例不会共享带宽额度。

限速状态在路由重建后复用。空闲客户键五分钟后回收，当前进程最多保留 10,000 个客户键和 4,096 个配置层；达到容量上限返回 503 和 `Retry-After: 60`，避免无界增长。

升级后默认的 64MiB 请求体上限会影响未设置上限的大上传接口，请为这些路由显式配置合适的大小。


`bandwidth.download_after`（字节，默认 0）允许每次响应的前 N 字节豁免当前层的 `download` 配额；`total_download` 仍对所有字节生效。参见[下载配置食谱](../cookbook/10-web-server.md)。
