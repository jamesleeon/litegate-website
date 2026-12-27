# 监听器提供者插件

监听器提供者允许 LiteGate 从插件获取可靠的 TCP 字节流监听器，例如接入 Tailscale、tsnet 等网络。插件需要编译进 LiteGate，可使用 `litegate build --with <插件模块>` 构建。

## 配置

在 `entrypoints` 中选择监听器提供者：

```yaml
entrypoints:
  web:
    address: ":8080"
    listener:
      type: mynetwork
      config:
        node: gateway
  websecure:
    address: ":8443"
    tls: true
    listener:
      type: mynetwork
      config:
        node: gateway-tls
```

`mynetwork` 必须是已注册的插件类型。`address` 仍使用 `host:port` 格式，并传给提供者。`web`、`websecure` 和其他命名入口均可选择提供者。每个入口创建独立的提供者实例；如果插件使用节点身份、状态目录或其他独占资源，应为各入口配置独立资源。

未设置 `listener` 时，继续使用内置 TCP/Unix 监听器。提供者不能与 `interface_name`、`unix://` 地址或 Unix 选项同时使用。目前只支持 TCP 字节流，配置提供者的 `websecure` 不会绑定本地 UDP/HTTP/3 监听器。运行中的入口在地址不变时修改监听器配置需要重启；地址变化时，重载会先创建新监听器，再关闭旧监听器，因此新旧实例的独占资源也必须彼此独立。

## 插件接口

```go
type ListenerOptions struct {
    Network string // 当前固定为 tcp
    Address string // entrypoint.address
    DrainTimeout time.Duration // Drain budget after Close; defaults to 30 seconds.
}

type ListenerProvider interface {
    Listen(context.Context, ListenerOptions) (net.Listener, error)
}
```

使用 `plugin.RegisterListenerProvider("mynetwork", plugin.ExtensionRegistration[plugin.ListenerProvider]{Validate: validate, Factory: factory})` 注册。配置通过 `plugin.ExtensionConfig` 传入。`Validate` 应仅校验配置，不创建节点或监听器；配置检查 `-t` 不会调用 Factory 或 Listen。插件可注册 `Kind: "listener"` 的 Manifest，供 `plugins list` 等功能展示。

Factory 初始化时应响应 `Dependencies.Context` 的取消；`Listen` 应响应传入 context 的取消，并返回普通 `net.Listener`。初始化取消或失败时，宿主释放已创建的提供者资源。成功打开后，调用方 context 的取消不会终止提供者；提供者的后台任务应使用 `Dependencies.Context`，不要长期绑定到 `Listen` 的调用 context。

监听器的 `Close` 必须解除阻塞中的 `Accept`，且不能关闭已接受的连接。插件必须提供原始字节流，不应自行终止 TLS；LiteGate 会继续执行 PROXY 协议解析、SNI 分流、TLS 和 HTTP 处理。若底层连接支持 `CloseWrite`、`CloseRead`，宿主包装器会转发半关闭操作。

提供者可实现 `plugin.ExtensionCloser` 释放节点等资源。宿主会在监听器关闭、所有进行中的 Accept 返回且已接受连接全部关闭后，取消提供者的 `Dependencies.Context` 并调用 `Close`。`Close` 应遵守传入 context 的截止时间。`Listen` 返回错误、空监听器或发生 panic 时，也会清理提供者；同时返回监听器和错误时，该监听器也会关闭。

插件测试应覆盖初始化取消、失败清理、关闭解除 Accept 阻塞、连接排空和半关闭，并验证经提供者接入后的 TLS、PROXY 和 SNI 行为。

插件入口按名称独立管理，可以与本机入口或其他插件入口使用同号端口；本机入口之间仍遵守端口唯一性约束。插件入口不会作为本机 TCP 端口参与动态端口预留和 ECH 的本机端口校验。

连接排空受 `http.shutdown_grace` 限制。公共 `OpenListener` 使用 `ListenerOptions.DrainTimeout`，未指定时为 30 秒。停止监听后，到期仍未结束的连接会被强制关闭，并释放提供者资源；不会无限等待长连接。包装器还会透传底层 `SyscallConn`，底层不支持时返回 `syscall.EINVAL`；这不保证标准库一定选择零拷贝路径。
