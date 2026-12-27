// Reliable subscriber for `offline` / `jetstream_subscribe` routes.
//
//   const stop = subscribeReliable({ url: '/config/events', ackURL: '/config/ack', resync, handle });
//
// Delivery is at least once: `resync` and `handle` must be idempotent. An event is acknowledged
// only after `handle` resolves; if it rejects, the client reconnects and the gateway redelivers
// the event after ack_wait. Authentication uses the page's cookies.
//
// All connections share one queue, so a new connection's `resync` waits until the previous
// connection's `handle` has settled and can never be overwritten by it. Both callbacks receive
// an AbortSignal that fires when their connection is gone: pass it to fetch() so that a slow
// call does not delay recovery.
export function subscribeReliable({
  url,
  ackURL = url,         // shortcut routes accept the ACK on the subscription URL
  resync,               // async ({ signal }) => reload current state; runs on every connection
  handle,               // async (payload, { sequence, redelivered, signal }) => apply one event
  onError = console.error,
  onUnauthorized,       // () => send the user to the login page
}) {
  let stopped = false;
  let source;
  let abort;            // cancels work that belongs to the current connection
  let timer;
  let chain = Promise.resolve();

  function reconnect(session, err) {
    if (stopped || session !== source) return;
    onError(err);
    session.close();
    abort.abort();
    source = undefined;
    clearTimeout(timer);
    timer = setTimeout(connect, 2000 + Math.random() * 6000);
  }

  async function ack(token, signal) {
    const res = await fetch(ackURL, {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ack_token: token }),
      signal,
    });
    if (res.status === 401) {
      stop();
      onUnauthorized?.();
    }
    // 403 also means that the token expired; reconnecting obtains a new one.
    if (!res.ok) throw new Error(`acknowledgment failed: ${res.status}`);
  }

  function connect() {
    if (stopped) return;
    const session = new EventSource(url, { withCredentials: true });
    source = session;
    abort = new AbortController();
    const { signal } = abort;
    const enqueue = step => {
      chain = chain.then(() => (stopped || session !== source ? undefined : step()))
        .catch(err => reconnect(session, err));
    };

    session.addEventListener('ready', () => enqueue(() => resync({ signal })));
    session.addEventListener('message', event => enqueue(async () => {
      const { sequence, redelivered, ack_token: token, payload } = JSON.parse(event.data);
      await handle(payload, { sequence, redelivered, signal });
      if (!signal.aborted) await ack(token, signal);
    }));
    session.addEventListener('delivery-warning', event =>
      onError(new Error(`event skipped by the gateway: ${event.data}`)));
    // EventSource stops for good on a non-200 response and hides its status, so always
    // replace the session. If this keeps failing, check whether the login has expired.
    session.onerror = () => reconnect(session, new Error('event stream disconnected'));
  }

  function stop() {
    stopped = true;
    clearTimeout(timer);
    abort?.abort();
    source?.close();
    source = undefined;
  }

  connect();
  return stop;
}
