# NATS integration deployment

Deploy the external NATS server, LiteGate NATS plugin configuration, then business consumers. Core NATS handles online publishing/subscription. Offline events need JetStream storage and business ACKs. NATS owns transport, the gateway owns HTTP entry and consumers own business processing.

`plugin_config` selects the plugin configuration file. Define connections under `plugins.nats.connections`. Site publish/subscribe and explicit NATS actions can use those connections and authenticated tenant subjects.

`request` mode without a responder returns HTTP `503` with the metric result `no_responders`. A connection problem, including an ongoing reconnect, returns `503` immediately and appears as `unavailable`. Requests rejected this way are not sent after the connection recovers. Exceeding `max_in_flight` returns `429` with the result `rejected`. A request body or encoded message that exceeds its size limit returns `413` with the result `too_large`. Allow room in NATS `max_payload` for message headers and JSON/Base64 overhead.

Pin actual deployment versions/artifacts instead of copying unverified latest version claims. Restrict credentials and monitoring ports. Test connectivity, request/reply, then SSE and ACK reconnection. Specialized guides define protocols, buffering/slow-consumer behavior and offline guarantees.

The mTLS client reads `tls_cert` and `tls_key` on each TLS handshake, including reconnects. Certificate rotation can reuse the configured file paths.

## NATS account permissions

This gateway account covers every mode for subjects under `demo.` and a stream named `DEMO`. Remove the groups you do not use.

```hocon
authorization {
  users = [
    {
      user: litegate
      password: $LITEGATE_NATS_PASSWORD
      permissions: {
        publish: { allow: [
        "demo.>",
        # stream.name lookup; create_if_absent; schedule cancellation
        "$JS.API.STREAM.INFO.DEMO", "$JS.API.STREAM.CREATE.DEMO", "$JS.API.STREAM.PURGE.DEMO",
        # Only for jetstream_subscribe / jetstream_ack
        "$JS.API.INFO", "$JS.API.CONSUMER.INFO.DEMO.*", "$JS.API.CONSUMER.CREATE.DEMO.>",
        "$JS.API.CONSUMER.DURABLE.CREATE.DEMO.*", "$JS.API.CONSUMER.MSG.NEXT.DEMO.*", "$JS.ACK.DEMO.>",
        "$JS.API.STREAM.INFO.KV_LITEGATE_EVENT_LEASES", "$JS.API.STREAM.CREATE.KV_LITEGATE_EVENT_LEASES",
        "$JS.API.DIRECT.GET.KV_LITEGATE_EVENT_LEASES.>", "$KV.LITEGATE_EVENT_LEASES.>"
        ] }
        # Business subjects are only needed here for mode: subscribe
        subscribe: { allow: ["_INBOX.>", "demo.>"] }
      }
    }
  ]
}
```

Do not quote `$LITEGATE_NATS_PASSWORD`: NATS treats a quoted value as the literal password. Supply the variable in the environment of the NATS process.

Without `$JS.API.STREAM.INFO.<stream>`, a route with `stream.name` fails intermittently: one publish waits for the whole `publish_timeout` and returns `504`, then publishes succeed for about five seconds.

## Minimal configuration

Unknown options at the top level of a NATS action, in `stream` and in `create_if_absent` are ignored with an `unknown nats option` warning in the load log. Unknown options in `sse`, `schedule` and `reliable` fail the load.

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
- Browser clients: `examples/nats-events/browser-client.js` (reliable events) and `examples/nats-events/notify-browser-client.js` (online signals)
