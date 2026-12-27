# NATS integration deployment

Deploy the external NATS server, LiteGate NATS plugin configuration, then business consumers. Core NATS handles online publishing/subscription. Offline events need JetStream storage and business ACKs. NATS owns transport, the gateway owns HTTP entry and consumers own business processing.

`plugin_config` selects the plugin configuration file. Define connections under `plugins.nats.connections`. Site publish/subscribe and explicit NATS actions can use those connections and authenticated tenant subjects.

`request` mode without a responder returns HTTP `503` with the metric result `no_responders`. A connection problem appears as `unavailable`. Exceeding `max_in_flight` returns `429` with the result `rejected`. A request body or encoded message that exceeds its size limit returns `413` with the result `too_large`. Allow room in NATS `max_payload` for message headers and JSON/Base64 overhead.

Pin actual deployment versions/artifacts instead of copying unverified latest version claims. Restrict credentials and monitoring ports. Test connectivity, request/reply, then SSE and ACK reconnection. Specialized guides define protocols, buffering/slow-consumer behavior and offline guarantees.

The mTLS client reads `tls_cert` and `tls_key` on each TLS handshake, including reconnects. Certificate rotation can reuse the configured file paths.

```yaml
plugin_config:
  path: plugin.yaml
  watch: true
```

```yaml
plugins:
  nats:
    connections:
      default:
        servers: nats://127.0.0.1:4222
```

```yaml
site: events.example.com
/events:
  subscribe: notify.orders
```

## Related documentation and code

- [Events contract](user/04-actions/nats-events.md)
- [SSE](user/04-actions/nats-sse.md)
- Examples (`examples/nats-events/demo/README.md`)
