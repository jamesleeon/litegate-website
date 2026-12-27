# Event notifications (Notify)

Approvals, ticket alerts, finished jobs, configuration changes: almost every business application has to notify its users. Teams usually build this on MQTT or WebSocket and manage connections, offline messages and permissions themselves. LiteGate does it in the gateway: your backend sends one HTTP POST, and the gateway delivers it to the people who should receive it.

**When it arrives, and whether it is acknowledged**

| Need | Configuration | Result |
|---|---|---|
| Live alerts; a missed one is covered by reloading | No `offline` | Online users receive it at once. Nothing is replayed, so reload current state on every connection |
| Must survive being offline and be acknowledged | Publish `offline: true`, subscribe `offline: auth.subscriber` | Kept for 7 days by default and delivered in order. The next message follows the acknowledgment; unacknowledged messages are delivered again |

**Who receives it** is decided by the subject. On the subscriber side, `{auth.tenant}` and `{auth.subscriber}` come only from identity the gateway has verified.

| Recipient | Publish | Subscribe |
|---|---|---|
| One user | `notify.user.{body.tenant_id}.{body.user_id}` | `notify.user.{auth.tenant}.{auth.subscriber}` |
| A whole tenant | `notify.tenant.{body.tenant_id}` | `notify.tenant.{auth.tenant}` |
| Every signed-in user | `notify.all` | `notify.all` |

Complete configuration for offline delivery to one user:

```yaml
site: https://app.example.com
/notify:                                  # called by your backend, internal network only
  ip_restriction: { allow_ips: [10.0.0.0/8] }
  publish: notify.user.{body.tenant_id}.{body.user_id}
  offline: true
/events:                                  # browsers subscribe, identified by the JWT you already issue
  auth:
    type: jwt
    secret: env://APP_JWT_SECRET
    token_from: [cookie:lg_token]
    subject_claim: user_id
    tenant_claim: tenant_id
  subscribe: notify.user.{auth.tenant}.{auth.subscriber}
  offline: auth.subscriber
```

```bash
curl -X POST https://app.example.com/notify -H "Content-Type: application/json" \
  -d '{"tenant_id":"acme","user_id":"u1","type":"order.approved","key":"SO-1001"}'
```

In the browser, use [browser-client.js](../../../../examples/nats-events/browser-client.js); in Go, use `pkg/eventclient`. Both handle connecting, reconnecting and acknowledging. You need a [NATS server](../../nats_deployment_guide.md), with JetStream enabled for offline messages.

Before you use offline delivery:

- Messages are kept from a user's first subscription onward, not before it.
- A user has one active offline subscription at a time; a new tab takes over from the old one. Use live notifications when every tab must receive the message.
- Handlers must be idempotent. A message received but not acknowledged before a disconnect is delivered again after `ack_wait` (1 minute by default), and later messages wait for it.
- With several gateway nodes, point `notify.ack_secret_ref` at one shared secret. Otherwise an acknowledgment that reaches another node returns 403. See [JWT integration](notify-jwt-integration.md).
- Acknowledgment is one message at a time, which suits business notifications. It does not suit chat, telemetry or other high-rate or two-way traffic.
- Anyone who can call the publish route can choose the recipient, so expose it only to trusted backends.

## How it works

LiteGate's NATS plugin connects to an external NATS server; it does not embed one. Online notifications use Core NATS and SSE, with business-state resynchronization after reconnect. Offline delivery uses JetStream, stable business identity and explicit ACKs. Replay follows consumer state from the first subscription onward.

Use offline: auth.subscriber with an identity established by authentication. Tenant-isolated subjects use {auth.tenant}. Publishing may additionally use body/header/query templates; application authorization must control the publisher's ability to select tenants. Replicas share an ACK key of at least 32 bytes, distinct from the JWT signing key.

IDS NotifySubscriber provides optional online invalidation signals and Resync, not an offline business queue. Applications implement ACK handling, retries and business deduplication according to the actual contract. Delivery is not an exactly-once business-operation guarantee.

## Related documentation and code

- [SSE](../04-actions/nats-sse.md)
- [NATS events](../04-actions/nats-events.md)
- [JWT integration](notify-jwt-integration.md)
