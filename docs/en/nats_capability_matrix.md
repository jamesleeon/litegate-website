# NATS capabilities and responsibility boundaries

| Requirement | Mechanism and boundary |
|---|---|
| HTTP publishing | publish / NATS Action; route configuration owns authorization |
| HTTP request/reply | `request` mode, with a responder that implements the HTTP reply protocol |
| Online SSE | subscribe / Core NATS; resynchronize state after disconnect |
| Offline events | JetStream, trusted subscriber and ACKs; consumer state binds identity |
| Tenant subjects | Subscriptions accept trusted auth templates; publish variables need authorization |
| Replica ACKs | Shared ACK key of at least 32 bytes |
| IDS notifications | Optional online signals + Resync, not an offline queue |

The gateway does not embed NATS Server, implement application transactions or guarantee exactly-once business operations. Default single-message in-flight ACKs, buffer limits and slow-client disconnection affect throughput. Use current Action/SSE documents for parameters/error codes rather than an old sidecar design.

## Timeouts and retries

- `429`, and `503` with the result `no_responders`, mean that no backend ran the request. Retry with backoff.
- `503` with the result `unavailable` usually means that the request was refused before it was sent. Requests already sent at the moment of a disconnect are the exception, so keep the same idempotency key when retrying a write.
- After `504` the backend may have run the request. Retry a write only with its original idempotency key, or check its outcome first.
- `request` mode has no gateway deduplication, and each retry gets a new `LiteGate-Request-Id`. Send a business key in the body or an allowed header and deduplicate in the consumer.
- Total backoff should exceed `reconnect_wait` (1 second by default). `pkg/natspub` retries twice within at most 0.6 seconds by default; raise this with `natspub.WithRetry` to ride out a reconnect.
- `request_timeout` covers acquiring the NATS connection and waiting for the reply. `publish_timeout` covers acquiring a connection and the NATS operation, including Flush, PubAck, schedule cancellation, SSE setup or ACK.
- Core publish defaults to HTTP `202` after Flush. JetStream publish defaults to `202` after PubAck. Reuse the same idempotency key for retries of one JetStream operation within the stream's duplicate window.
- A scheduled publish with `jetstream.duplicate: true` confirms the original sequence. Its response omits `schedule.fire_at`. Custom templates expand `{{fire_at}}` to an empty string for duplicate acknowledgements. With an explicit `schedule.key_from`, keep the schedule key and use a new idempotency key to reschedule.
- JetStream idempotency is scoped to the site and route name, among other fields. Use application-level idempotency for retries that can span an upgrade from the older path-prefix scheme, a mixed-version rollout or a route rename.

Subject templates, `subject_from: auth.site` and `schedule.key_from: auth.site` encode a site name that falls outside the field's accepted format as `~` followed by the lowercase hexadecimal SHA-256 of the name's UTF-8 bytes. Each field preserves values it already accepts. For example, `subject_from` preserves the levels in `api.example.com`, while templates and schedule keys encode it as one token. Subject allowlists match the resolved subject. Scheduling and cancellation use the same site key.

The request metrics include `jetstream_ack`. A malformed responder message is classified as `bad_reply`. Unclassified upstream failures such as missing streams and publish permission denials use `error`.

## Related documentation and code

- [Deployment](nats_deployment_guide.md)
- [NATS events](user/04-actions/nats-events.md)
- [SSE](user/04-actions/nats-sse.md)
- [JWT](user/09-advanced/notify-jwt-integration.md)
