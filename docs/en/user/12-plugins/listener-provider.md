# Listener provider plugins

A listener provider lets LiteGate obtain reliable TCP byte-stream listeners from a plugin, for example to accept connections on Tailscale or tsnet networks. The plugin is compiled into LiteGate; build it with `litegate build --with <plugin module>`.

## Configuration

Select a listener provider in `entrypoints`:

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

`mynetwork` must be a registered plugin type. `address` keeps the `host:port` form and is passed to the provider. `web`, `websecure` and any other named entrypoint can use a provider. Each entrypoint creates its own provider instance; if the plugin uses a node identity, state directory or other exclusive resource, give every entrypoint its own.

Without `listener`, the built-in TCP/Unix listeners are used. A provider cannot be combined with `interface_name`, `unix://` addresses or Unix options. Only TCP byte streams are supported, so a `websecure` entrypoint with a provider does not bind a local UDP/HTTP/3 listener. Changing the listener configuration of a running entrypoint whose address stays the same requires a restart. When the address changes, a reload opens the new listener before closing the old one, so the exclusive resources of the old and new instances must also be independent.

## Plugin interface

```go
type ListenerOptions struct {
    Network string // currently always tcp
    Address string // entrypoint.address
    DrainTimeout time.Duration // Drain budget after Close; defaults to 30 seconds.
}

type ListenerProvider interface {
    Listen(context.Context, ListenerOptions) (net.Listener, error)
}
```

Register with `plugin.RegisterListenerProvider("mynetwork", plugin.ExtensionRegistration[plugin.ListenerProvider]{Validate: validate, Factory: factory})`. Configuration arrives as `plugin.ExtensionConfig`. `Validate` should only check the configuration and not create nodes or listeners; the `-t` configuration check never calls the Factory or `Listen`. A plugin can register a `Kind: "listener"` manifest so `plugins list` and similar features can show it.

The Factory should honor cancellation of `Dependencies.Context` while it initializes; `Listen` should honor cancellation of its context and return an ordinary `net.Listener`. If initialization is cancelled or fails, the host releases the provider resources created so far. Once a listener is open, cancelling the caller's context does not stop the provider; background work should use `Dependencies.Context` rather than the context of the `Listen` call.

The listener's `Close` must unblock a pending `Accept` and must not close accepted connections. The plugin must deliver raw byte streams and not terminate TLS itself; LiteGate still handles PROXY protocol parsing, SNI routing, TLS and HTTP. If the underlying connection supports `CloseWrite` and `CloseRead`, the host wrapper forwards half-closes.

A provider can implement `plugin.ExtensionCloser` to release nodes and other resources. After the listener is closed, every pending `Accept` has returned and all accepted connections are closed, the host cancels the provider's `Dependencies.Context` and calls `Close`, which should honor the deadline of its context. The provider is also cleaned up when `Listen` returns an error, a nil listener or panics; when it returns both a listener and an error, that listener is closed too.

Plugin tests should cover cancelled initialization, cleanup after failures, `Close` unblocking `Accept`, connection draining and half-closes, and verify TLS, PROXY and SNI behavior through the provider.

Plugin entrypoints are tracked by name and may use the same port number as local entrypoints or other plugin entrypoints; local entrypoints remain subject to port uniqueness. Plugin entrypoints do not count as local TCP ports for dynamic port reservation or ECH local port checks.

Connection draining is bounded by `http.shutdown_grace`. The public `OpenListener` uses `ListenerOptions.DrainTimeout`, 30 seconds when unset. After listening stops, connections still open at the deadline are closed forcibly and the provider's resources are released; long-lived connections are never waited on indefinitely. The wrapper also passes through the underlying `SyscallConn`, returning `syscall.EINVAL` when it is unsupported; this does not guarantee the standard library takes a zero-copy path.
