# Production Deployment Best Practices

## Health checks behind an SLB

Configure the load balancer to send `HEAD /readyz` to the gateway's business listener and accept status `200`. No site route is required; `dashboard.base_path` does not change this endpoint. HEAD returns the same status and representation headers as GET without a response body. Probe responses disable caching.

```bash
curl -I http://127.0.0.1:80/readyz
```

The endpoint returns `200` after initialization and application readiness gates pass, or `503` while unready or draining at shutdown, allowing the SLB to stop sending new requests. `/healthz` only indicates that the gateway can respond. Gateway readiness does not guarantee every business upstream is healthy. HTTPS probes must supply the TLS SNI required by the listener. Requests to Connect publication hosts may be handled by the published service first.

For an SLB fixed to `HEAD /`, LiteGate first selects a route using HEAD normally. Only when no route matches does it retry route selection using GET. Existing HEAD routes and path/request conditions remain effective, without changing the SLB or adding HEAD to each GET route. Only route selection uses GET: authentication, logs and proxy forwarding retain the original HEAD method, so the upstream must also support HEAD. Unknown hosts, unknown paths and unsatisfied conditions retain their 404 responses.

While LiteGate's default configurations prioritize ease of use out-of-the-box, high-concurrency, high-availability, and enterprise production environments require additional tuning and security hardening.

---

## 1. Performance Tuning

### OS-Level Kernel Adjustments (Linux)
To handle tens of thousands of concurrent connections at the edge layer, you must adjust the operating system's maximum file descriptor limits:

```bash
# Check and increase file descriptor limits temporarily or write to /etc/security/limits.conf
ulimit -n 65535
```

---

## 2. High-Availability (HA) Topologies

> [!IMPORTANT]
> **Single Point of Failure (SPOF) Rule**: Never run a single standalone gateway instance in high-load production environments.

### Recommended Topology: Active-Active Multi-Node Clustering (Litemesh)

```mermaid
graph TD
    Client([Client Traffic]) --> ALB[Application Load Balancer / SLB]
    ALB --> Gate1[LiteGate Instance A]
    ALB --> Gate2[LiteGate Instance B]
    
    Gate1 <--> LMesh[(Litemesh Distributed KV)]
    Gate2 <--> LMesh
    
    LMesh <--> Sync[Synchronize SSL Certificates & Routing Configs]
```

1. Deploy at least **2 or more LiteGate instances** across different availability zones.
2. Enable Litemesh integration. This ensures that SSL/TLS certificates and routing configurations are synchronized across the cluster in real-time.
3. Place a highly resilient carrier-grade Application Load Balancer (ALB / SLB) or hardware balancer in front of the LiteGate cluster to distribute ingress HTTP/HTTPS (port 80/443) traffic.

---

## 3. Security Hardening

### Administrative Protection
Change the default Dashboard administrative password to a strong Bcrypt password. Set up `ip_restriction` filters to restrict dashboard access to internal corporate VPNs or specific subnets.

### TLS Protocol Hardening
- Enforce full-site HTTPS redirects globally.
- Enable HTTP Strict Transport Security (HSTS) flags.
- Disable deprecated and vulnerable cipher suites and legacy protocols (such as SSL 3.0, TLS 1.0, and TLS 1.1). Force a minimum protocol version of TLS 1.2 or TLS 1.3.

---

## 4. Monitoring & Backup Routines

- **Telemetry**: Integrate Prometheus with the metrics scraper port (`:9091/metrics`).
- **Cold Backups**: Regularly backup your site configuration directory `sites/` and certificate private keys `certs/` (if local file storage is active) to offline locations.
- **Failures**: Set up automated SRE alerts for high CPU utilization, memory thresholds, high HTTP 5xx error rates, or database reachability issues.

---

## Further Reading
- [How to Activate Cluster Certificate Sharing](../06-certificates/auto-cert.md)

## Configuration lifecycle regression checks

Before deployment, exercise the full change cycle: load a valid configuration, submit a candidate containing an invalid document, verify the previous site remains active and no candidate document was partially published, then apply a repair and verify the old entry disappears. Cover file loading, directory scans, Consul and Litemesh content loading. Legacy hot-loading compatibility for unknown fields is retained; semantic errors are still rejected.

Site cleanup follows current source ownership. Replacing, renaming or deleting a file or KV entry removes only entries still owned by that source. It does not sweep other ports by hostname prefix, and delayed deletion events cannot remove entries taken over by another source. Removing the current owner does not automatically restore a previously overwritten source; reload that source explicitly.

Combination regressions should also cover authentication before cache hits, identity isolation and revocation, no automatic replay of failed POSTs, and SSE flushing/cancellation with cache, compression and retry enabled. These checks validate contracts between existing features rather than adding protocol support.

Single-file and KV Stream replacements validate every enabled entry before changing live state. An invalid enabled entry or an empty candidate retains the previous configuration. Renames remove the old source-owned Stream; deletion events do not infer unrelated Stream identities from filenames.
