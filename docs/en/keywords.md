# LiteGate keyword index

Search this page for feature terms, configuration fields, service tags, CLI options and MCP tools.

Scope: YAML tags from selected production schemas, deduplicated with source paths. Identically named fields can belong to different nesting levels. This is not a complete grammar for plugins, enum values, template variables or dynamic map keys. CLI entries cover statically extractable flag/fs declarations; consult the actual binary for commands and available tools.

[Feature list](features.md) · [CLI](user/01-getting-started/cli-reference.md) · [MCP](litegate_mcp_capability_matrix.md)

## Feature terms and aliases

| 分类 / Category | 关键字 / Keywords |
| --- | --- |
| Protocols | HTTP, HTTPS, HTTP/1.1, HTTP/2, HTTP/3, QUIC, TLS, SNI, ALPN, TCP, UDP, WebSocket, SSE, gRPC, h2c, Unix socket |
| Routing | site, routes, match, action, proxy, serve, spa, markdown, list, webdav, template, respond, redirect, status, rewrite, Host, Path, PathPrefix, Method, Header, Query, EntryPoint, Router, Service, Middleware |
| Traffic | round_robin, ip_hash, weighted, weighted_round_robin, p2c, least_conn, cookie, sticky, sessionPersistence, health_check, retry, timeout, circuit_breaker, rate_limit, bandwidth, compression, proxy_cache, failover, mirror |
| Certificates | ACME, HTTP-01, TLS-ALPN-01, DNS-01, On-Demand TLS, CA, mTLS, CSR, ECH, DDNS, A, AAAA, TXT, HTTPS record, libdns, aliyun, tencent, tencentcloud, cloudflare, CredKeeper, Sealed Secrets |
| Security | Basic Auth, API Key, JWT, JWKS, OIDC, OAuth2, PKCE, Forward Auth, Remote Auth, Authelia, Authentik, WAF, CSRF, CORS, IP, CIDR, GeoIP, IDS, tenant |
| Discovery | Consul, Litemesh, litedeploy, discovery, Docker, Swarm, Kubernetes, Nomad, Magic Ingress, Service, EndpointSlice, Ingress, IngressClass, GatewayClass, Gateway, HTTPRoute, GRPCRoute, TLSRoute, TCPRoute, UDPRoute, ReferenceGrant, BackendTLSPolicy, LiteGateTrafficPolicy, Helm, RBAC, Lease |
| Tunnels | Connect, Forward, Forward Proxy, HTTP CONNECT, SOCKS5, Token, ACL, NAT, TCP mapping |
| Events | NATS, JetStream, subject, Request-Reply, request, publish, jetstream_publish, subscribe, jetstream_subscribe, jetstream_ack, durable consumer, PubAck, ACK, Idempotency-Key, Nats-Msg-Id, Resync, notify |
| Operations | Dashboard, Prometheus, Grafana, access_log, Trace ID, MCP, SSE, reload, validate, publish, systemd, build, plugins list, plugins doctor, --with, --dns, NATS=0, PHP, FastCGI, MinIO, File Storage, KV, Config Source, Cert Issuer, Exporter, Template Function |

## Configuration fields

607 unique fields, sorted by name. Nesting, types and defaults:  [Site](user/03-configuration/site-config.md) / [Global](user/03-configuration/global-config.md) / [Stream](user/03-configuration/stream-config.md).

| Keyword | Source |
| --- | --- |
| `accept` | [internal/config/types.go](../../internal/config/types.go) |
| `access_log` | [internal/config/types.go](../../internal/config/types.go) |
| `acme_ca_cert` | [internal/config/types.go](../../internal/config/types.go) |
| `acme_engine` | [internal/config/types.go](../../internal/config/types.go) |
| `acme_headers` | [internal/config/types.go](../../internal/config/types.go) |
| `acme_profile` | [internal/config/types.go](../../internal/config/types.go) |
| `acme_url` | [internal/config/types.go](../../internal/config/types.go) |
| `action` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `add` | [internal/loader/types.go](../../internal/loader/types.go) |
| `addr` | [internal/config/types.go](../../internal/config/types.go) |
| `address` | [internal/config/types.go](../../internal/config/types.go) |
| `addrs` | [internal/config/types.go](../../internal/config/types.go) |
| `advertise_addr` | [internal/config/types.go](../../internal/config/types.go) |
| `advertise_port` | [internal/config/types.go](../../internal/config/types.go) |
| `agent_addr` | [internal/config/types.go](../../internal/config/types.go) |
| `agent_socket` | [internal/config/docker.go](../../internal/config/docker.go) |
| `allow_anonymous` | [internal/loader/types.go](../../internal/loader/types.go) |
| `allow_browse` | [internal/loader/types.go](../../internal/loader/types.go) |
| `allow_credentials` | [internal/loader/types.go](../../internal/loader/types.go) |
| `allow_insecure_ask` | [internal/config/types.go](../../internal/config/types.go) |
| `allow_ips` | [internal/config/types.go](../../internal/config/types.go) |
| `allow_private` | [internal/loader/types.go](../../internal/loader/types.go) |
| `allow_tag_override` | [internal/loader/types.go](../../internal/loader/types.go) |
| `allowed_cert_domains` | [internal/config/types.go](../../internal/config/types.go) |
| `allowed_destinations` | [internal/loader/types.go](../../internal/loader/types.go) |
| `allowed_domains` | [internal/config/types.go](../../internal/config/types.go) |
| `allowed_headers` | [internal/loader/types.go](../../internal/loader/types.go) |
| `allowed_methods` | [internal/loader/types.go](../../internal/loader/types.go) |
| `allowed_origins` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `allowed_patterns` | [internal/config/types.go](../../internal/config/types.go) |
| `allowed_ports` | [internal/config/types.go](../../internal/config/types.go) |
| `allowed_redirect_hosts` | [internal/config/types.go](../../internal/config/types.go) |
| `allowed_signing_algs` | [internal/config/types.go](../../internal/config/types.go) |
| `alpn` | [internal/config/types.go](../../internal/config/types.go) |
| `api_server_url` | [internal/config/types.go](../../internal/config/types.go) |
| `ask` | [internal/config/types.go](../../internal/config/types.go) |
| `ask_ca` | [internal/config/types.go](../../internal/config/types.go) |
| `audience` | [internal/loader/types.go](../../internal/loader/types.go) |
| `auth` | [internal/loader/types.go](../../internal/loader/types.go) |
| `auth_mode` | [internal/config/types.go](../../internal/config/types.go) |
| `auth_params` | [internal/config/types.go](../../internal/config/types.go) |
| `auth_providers` | [internal/config/types.go](../../internal/config/types.go) |
| `auth_url` | [internal/config/types.go](../../internal/config/types.go) |
| `auto_cert` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `auto_service_host_sync` | [internal/config/types.go](../../internal/config/types.go) |
| `backend` | [internal/config/types.go](../../internal/config/types.go) |
| `backends` | [internal/loader/types.go](../../internal/loader/types.go) |
| `bandwidth` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `base_domain` | [internal/config/types.go](../../internal/config/types.go) |
| `base_ejection_time` | [internal/config/types.go](../../internal/config/types.go) |
| `base_url` | [internal/config/types.go](../../internal/config/types.go) |
| `batch_size` | [internal/config/types.go](../../internal/config/types.go) |
| `block_direct_ip` | [internal/config/types.go](../../internal/config/types.go) |
| `block_duration` | [internal/config/types.go](../../internal/config/types.go) |
| `block_mode` | [internal/loader/types.go](../../internal/loader/types.go) |
| `body` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `body_buffer_budget` | [internal/config/types.go](../../internal/config/types.go) |
| `bootstrap_dns` | [internal/config/types.go](../../internal/config/types.go) |
| `browse` | [internal/loader/types.go](../../internal/loader/types.go) |
| `ca_file` | [internal/config/docker.go](../../internal/config/docker.go) · [internal/config/types.go](../../internal/config/types.go) |
| `ca_provider` | [internal/config/types.go](../../internal/config/types.go) |
| `ca_providers` | [internal/config/types.go](../../internal/config/types.go) |
| `cache` | [internal/config/types.go](../../internal/config/types.go) |
| `cache_control` | [internal/loader/types.go](../../internal/loader/types.go) |
| `cache_tags` | [internal/loader/types.go](../../internal/loader/types.go) |
| `callback_path` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `canonical_upstream_type` | [internal/loader/types.go](../../internal/loader/types.go) |
| `catalogs` | [internal/config/types.go](../../internal/config/types.go) |
| `cert_file` | [internal/config/docker.go](../../internal/config/docker.go) · [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `cert_prefix` | [internal/config/types.go](../../internal/config/types.go) |
| `cert_storage` | [internal/config/types.go](../../internal/config/types.go) |
| `certs_dir` | [internal/config/types.go](../../internal/config/types.go) |
| `challenge` | [internal/config/types.go](../../internal/config/types.go) |
| `check_interval` | [internal/config/types.go](../../internal/config/types.go) |
| `cipher_suites` | [internal/config/resources.go](../../internal/config/resources.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `circuit_breaker` | [internal/loader/types.go](../../internal/loader/types.go) |
| `client` | [internal/config/types.go](../../internal/config/types.go) |
| `client_auth` | [internal/config/resources.go](../../internal/config/resources.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `client_ca_file` | [internal/config/resources.go](../../internal/config/resources.go) · [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `client_cert_file` | [internal/config/types.go](../../internal/config/types.go) |
| `client_crl_file` | [internal/config/resources.go](../../internal/config/resources.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `client_id` | [internal/config/types.go](../../internal/config/types.go) |
| `client_ip` | [internal/loader/types.go](../../internal/loader/types.go) |
| `client_key_file` | [internal/config/types.go](../../internal/config/types.go) |
| `client_secret` | [internal/config/types.go](../../internal/config/types.go) |
| `clientcertificate` | [internal/config/resources.go](../../internal/config/resources.go) |
| `clock_skew` | [internal/config/types.go](../../internal/config/types.go) |
| `compress` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `config` | [internal/config/ingress.go](../../internal/config/ingress.go) · [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `config_prefix` | [internal/config/types.go](../../internal/config/types.go) |
| `config_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `connect` | [internal/config/types.go](../../internal/config/types.go) |
| `connect_override` | [internal/loader/types.go](../../internal/loader/types.go) |
| `connect_publish` | [internal/loader/types.go](../../internal/loader/types.go) |
| `connect_timeout` | [internal/config/docker.go](../../internal/config/docker.go) |
| `consecutive_failures` | [internal/config/types.go](../../internal/config/types.go) |
| `constraints` | [internal/config/types.go](../../internal/config/types.go) |
| `consul` | [internal/config/types.go](../../internal/config/types.go) |
| `content_bytes` | [internal/config/static_cache.go](../../internal/config/static_cache.go) |
| `content_entries` | [internal/config/static_cache.go](../../internal/config/static_cache.go) |
| `content_type` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `controller_name` | [internal/config/types.go](../../internal/config/types.go) |
| `cookie_same_site` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `cookie_secret` | [internal/config/types.go](../../internal/config/types.go) |
| `cookie_secure` | [internal/loader/types.go](../../internal/loader/types.go) |
| `cors` | [internal/loader/types.go](../../internal/loader/types.go) |
| `critical_action` | [internal/config/types.go](../../internal/config/types.go) |
| `dashboard` | [internal/config/types.go](../../internal/config/types.go) |
| `datacenter` | [internal/config/types.go](../../internal/config/types.go) |
| `db` | [internal/config/types.go](../../internal/config/types.go) |
| `ddns` | [internal/config/types.go](../../internal/config/types.go) |
| `default` | [internal/config/types.go](../../internal/config/types.go) |
| `default_challenge` | [internal/config/types.go](../../internal/config/types.go) |
| `default_domain` | [internal/config/types.go](../../internal/config/types.go) |
| `default_https` | [internal/config/types.go](../../internal/config/types.go) |
| `default_redirect_back` | [internal/loader/types.go](../../internal/loader/types.go) |
| `default_server_ip` | [internal/config/types.go](../../internal/config/types.go) |
| `default_type` | [internal/loader/types.go](../../internal/loader/types.go) |
| `defaults` | [internal/loader/types.go](../../internal/loader/types.go) |
| `denied_destinations` | [internal/loader/types.go](../../internal/loader/types.go) |
| `deny_ips` | [internal/config/types.go](../../internal/config/types.go) |
| `deny_scripts` | [internal/loader/types.go](../../internal/loader/types.go) |
| `deny_tech` | [internal/config/types.go](../../internal/config/types.go) |
| `description` | [internal/loader/types.go](../../internal/loader/types.go) |
| `dial_timeout` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `dialtimeout` | [internal/config/resources.go](../../internal/config/resources.go) |
| `dir` | [internal/config/types.go](../../internal/config/types.go) |
| `direct_download` | [internal/loader/types.go](../../internal/loader/types.go) |
| `disable_chunked` | [internal/loader/types.go](../../internal/loader/types.go) |
| `disable_gateway_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_grpc_route_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_http2` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_httproute_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_ingress_class_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_ingress_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_namespace_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_reference_grant_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_secret_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_service_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_tcp_route_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_tls_route_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `disable_trace_id` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `disable_udp_route_watch` | [internal/config/types.go](../../internal/config/types.go) |
| `discard_body` | [internal/loader/types.go](../../internal/loader/types.go) |
| `dispatch_queue` | [internal/config/types.go](../../internal/config/types.go) |
| `dns_provider` | [internal/config/types.go](../../internal/config/types.go) |
| `dns_providers` | [internal/config/types.go](../../internal/config/types.go) |
| `dns_registration` | [internal/config/types.go](../../internal/config/types.go) |
| `dns_transport` | [internal/config/types.go](../../internal/config/types.go) |
| `dns_update` | [internal/config/types.go](../../internal/config/types.go) |
| `domain` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `domains` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `download` | [internal/config/bandwidth.go](../../internal/config/bandwidth.go) |
| `download_after` | [internal/config/bandwidth.go](../../internal/config/bandwidth.go) |
| `drain_delay` | [internal/config/types.go](../../internal/config/types.go) |
| `drain_delay_ms` | [internal/config/types.go](../../internal/config/types.go) |
| `eab_hmac` | [internal/config/types.go](../../internal/config/types.go) |
| `eab_kid` | [internal/config/types.go](../../internal/config/types.go) |
| `ech` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `ejection_reset_time` | [internal/config/types.go](../../internal/config/types.go) |
| `email` | [internal/config/types.go](../../internal/config/types.go) |
| `enable_leader_election` | [internal/config/types.go](../../internal/config/types.go) |
| `enable_tracing` | [internal/loader/types.go](../../internal/loader/types.go) |
| `enabled` | [internal/config/resources.go](../../internal/config/resources.go) · [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `endpoint` | [internal/config/types.go](../../internal/config/types.go) |
| `enforce` | [internal/loader/types.go](../../internal/loader/types.go) |
| `entrypoints` | [internal/config/ingress.go](../../internal/config/ingress.go) · [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `error_pages` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `exclude_domains` | [internal/config/types.go](../../internal/config/types.go) |
| `expected_spiffe_ids` | [internal/loader/types.go](../../internal/loader/types.go) |
| `expires` | [internal/loader/types.go](../../internal/loader/types.go) |
| `exposed_headers` | [internal/loader/types.go](../../internal/loader/types.go) |
| `ext` | [internal/loader/types.go](../../internal/loader/types.go) |
| `extension_plugins` | [internal/config/types.go](../../internal/config/types.go) |
| `fail_mode` | [internal/config/types.go](../../internal/config/types.go) |
| `fail_policy` | [internal/loader/types.go](../../internal/loader/types.go) |
| `fail_threshold` | [internal/config/types.go](../../internal/config/types.go) |
| `failure_ratio` | [internal/loader/types.go](../../internal/loader/types.go) |
| `failure_status_codes` | [internal/loader/types.go](../../internal/loader/types.go) |
| `fallback` | [internal/loader/types.go](../../internal/loader/types.go) |
| `fastcgi_extensions` | [internal/loader/types.go](../../internal/loader/types.go) |
| `fastcgi_idle_timeout` | [internal/loader/types.go](../../internal/loader/types.go) |
| `fastcgi_keep_conn` | [internal/loader/types.go](../../internal/loader/types.go) |
| `fastcgi_max_idle_conns` | [internal/loader/types.go](../../internal/loader/types.go) |
| `fastcgi_params` | [internal/loader/types.go](../../internal/loader/types.go) |
| `fastcgi_root` | [internal/loader/types.go](../../internal/loader/types.go) |
| `fastcgi_split_path` | [internal/loader/types.go](../../internal/loader/types.go) |
| `fetch_json` | [internal/loader/types.go](../../internal/loader/types.go) |
| `file` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `file_enabled` | [internal/config/types.go](../../internal/config/types.go) |
| `flush_interval` | [internal/loader/types.go](../../internal/loader/types.go) |
| `forbidden_paths` | [internal/config/types.go](../../internal/config/types.go) |
| `force_https` | [internal/loader/types.go](../../internal/loader/types.go) |
| `format` | [internal/config/types.go](../../internal/config/types.go) |
| `forward` | [internal/loader/types.go](../../internal/loader/types.go) |
| `forward_headers` | [internal/loader/types.go](../../internal/loader/types.go) |
| `gateway_class` | [internal/config/types.go](../../internal/config/types.go) |
| `gc_percent` | [internal/config/runtime.go](../../internal/config/runtime.go) |
| `geo_access` | [internal/loader/types.go](../../internal/loader/types.go) |
| `geo_asn_scores` | [internal/config/types.go](../../internal/config/types.go) |
| `geoip` | [internal/config/types.go](../../internal/config/types.go) |
| `global_rules` | [internal/config/types.go](../../internal/config/types.go) |
| `gray_weight` | [internal/loader/types.go](../../internal/loader/types.go) |
| `group` | [internal/config/types.go](../../internal/config/types.go) |
| `groups` | [internal/config/types.go](../../internal/config/types.go) |
| `handle` | [internal/config/types.go](../../internal/config/types.go) |
| `handle_response` | [internal/loader/types.go](../../internal/loader/types.go) |
| `handshake_timeout` | [internal/loader/types.go](../../internal/loader/types.go) |
| `header` | [internal/loader/types.go](../../internal/loader/types.go) |
| `header_projection` | [internal/loader/types.go](../../internal/loader/types.go) |
| `headers` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `health` | [internal/config/types.go](../../internal/config/types.go) |
| `health_check` | [internal/loader/types.go](../../internal/loader/types.go) |
| `heartbeat_interval` | [internal/config/types.go](../../internal/config/types.go) |
| `history_file` | [internal/config/types.go](../../internal/config/types.go) |
| `host` | [internal/loader/types.go](../../internal/loader/types.go) |
| `hostname` | [internal/config/types.go](../../internal/config/types.go) |
| `hostnames` | [internal/loader/types.go](../../internal/loader/types.go) |
| `htmx_trigger` | [internal/loader/types.go](../../internal/loader/types.go) |
| `http` | [internal/config/types.go](../../internal/config/types.go) |
| `https_port` | [internal/config/types.go](../../internal/config/types.go) |
| `id` | [internal/config/types.go](../../internal/config/types.go) |
| `idle_fds_per_file` | [internal/config/static_cache.go](../../internal/config/static_cache.go) |
| `idle_fds_total` | [internal/config/static_cache.go](../../internal/config/static_cache.go) |
| `idle_timeout` | [internal/loader/types.go](../../internal/loader/types.go) |
| `idleconntimeout` | [internal/config/resources.go](../../internal/config/resources.go) |
| `ids` | [internal/loader/types.go](../../internal/loader/types.go) |
| `ignore_status_codes` | [internal/loader/types.go](../../internal/loader/types.go) |
| `index` | [internal/loader/types.go](../../internal/loader/types.go) |
| `indexes` | [internal/loader/types.go](../../internal/loader/types.go) |
| `ingress_class` | [internal/config/types.go](../../internal/config/types.go) |
| `ingress_plugins` | [internal/config/types.go](../../internal/config/types.go) |
| `inject_claims` | [internal/loader/types.go](../../internal/loader/types.go) |
| `insecure_skip_verify` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `insecureskipverify` | [internal/config/resources.go](../../internal/config/resources.go) |
| `inspect` | [internal/config/types.go](../../internal/config/types.go) |
| `interface_name` | [internal/config/types.go](../../internal/config/types.go) |
| `internal` | [internal/loader/types.go](../../internal/loader/types.go) |
| `interval` | [internal/config/types.go](../../internal/config/types.go) |
| `introspection_interval` | [internal/config/types.go](../../internal/config/types.go) |
| `introspection_url` | [internal/config/types.go](../../internal/config/types.go) |
| `invalidate_cache` | [internal/loader/types.go](../../internal/loader/types.go) |
| `invalidate_proxy_cache` | [internal/loader/types.go](../../internal/loader/types.go) |
| `ip` | [internal/config/types.go](../../internal/config/types.go) |
| `ip_restriction` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `ipv4` | [internal/config/types.go](../../internal/config/types.go) |
| `ipv4_sources` | [internal/config/types.go](../../internal/config/types.go) |
| `ipv6` | [internal/config/types.go](../../internal/config/types.go) |
| `ipv6_sources` | [internal/config/types.go](../../internal/config/types.go) |
| `is_default_ingress_class` | [internal/config/types.go](../../internal/config/types.go) |
| `issuer` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `jwks_url` | [internal/loader/types.go](../../internal/loader/types.go) |
| `jwt_auth_url` | [internal/config/types.go](../../internal/config/types.go) |
| `k8s` | [internal/config/types.go](../../internal/config/types.go) |
| `keep_versions` | [internal/loader/types.go](../../internal/loader/types.go) |
| `key` | [internal/config/bandwidth.go](../../internal/config/bandwidth.go) · [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `key_algorithm` | [internal/config/types.go](../../internal/config/types.go) |
| `key_curve` | [internal/config/types.go](../../internal/config/types.go) |
| `key_file` | [internal/config/docker.go](../../internal/config/docker.go) · [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `key_prefix` | [internal/config/types.go](../../internal/config/types.go) |
| `key_size` | [internal/config/types.go](../../internal/config/types.go) |
| `keys` | [internal/config/types.go](../../internal/config/types.go) |
| `known_hosts_file` | [internal/config/docker.go](../../internal/config/docker.go) |
| `kube_context` | [internal/config/types.go](../../internal/config/types.go) |
| `kubeconfig` | [internal/config/types.go](../../internal/config/types.go) |
| `kv` | [internal/config/types.go](../../internal/config/types.go) |
| `kv_key` | [internal/loader/types.go](../../internal/loader/types.go) |
| `kv_mode` | [internal/loader/types.go](../../internal/loader/types.go) |
| `kv_prefix` | [internal/config/types.go](../../internal/config/types.go) |
| `kv_provider` | [internal/loader/types.go](../../internal/loader/types.go) |
| `kv_ttl` | [internal/config/types.go](../../internal/config/types.go) |
| `label_selector` | [internal/config/types.go](../../internal/config/types.go) |
| `lb_policy` | [internal/loader/types.go](../../internal/loader/types.go) |
| `leader_identity` | [internal/config/types.go](../../internal/config/types.go) |
| `leader_lease_name` | [internal/config/types.go](../../internal/config/types.go) |
| `leader_lease_namespace` | [internal/config/types.go](../../internal/config/types.go) |
| `level` | [internal/config/types.go](../../internal/config/types.go) |
| `levels` | [internal/config/types.go](../../internal/config/types.go) |
| `limit_conn` | [internal/loader/types.go](../../internal/loader/types.go) |
| `limit_conn_key` | [internal/loader/types.go](../../internal/loader/types.go) |
| `list_format` | [internal/loader/types.go](../../internal/loader/types.go) |
| `listen` | [internal/loader/types.go](../../internal/loader/types.go) |
| `listen_backlog` | [internal/config/types.go](../../internal/config/types.go) |
| `litedeploy` | [internal/config/types.go](../../internal/config/types.go) |
| `litemesh` | [internal/config/types.go](../../internal/config/types.go) |
| `local_ca` | [internal/config/types.go](../../internal/config/types.go) |
| `local_ca_domains` | [internal/config/types.go](../../internal/config/types.go) |
| `local_ca_trust` | [internal/config/types.go](../../internal/config/types.go) |
| `local_ttl` | [internal/config/types.go](../../internal/config/types.go) |
| `location` | [internal/loader/types.go](../../internal/loader/types.go) |
| `log` | [internal/config/types.go](../../internal/config/types.go) |
| `log_level` | [internal/loader/types.go](../../internal/loader/types.go) |
| `login_failure_limit` | [internal/config/types.go](../../internal/config/types.go) |
| `markdown_template` | [internal/loader/types.go](../../internal/loader/types.go) |
| `match` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `max_404_attempts` | [internal/config/types.go](../../internal/config/types.go) |
| `max_age` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `max_backups` | [internal/config/types.go](../../internal/config/types.go) |
| `max_body_size` | [internal/loader/types.go](../../internal/loader/types.go) |
| `max_certs_per_day` | [internal/config/types.go](../../internal/config/types.go) |
| `max_certs_per_hour` | [internal/config/types.go](../../internal/config/types.go) |
| `max_concurrency` | [internal/loader/types.go](../../internal/loader/types.go) |
| `max_concurrent_probes` | [internal/config/types.go](../../internal/config/types.go) |
| `max_concurrent_sessions` | [internal/config/types.go](../../internal/config/types.go) |
| `max_connections` | [internal/config/types.go](../../internal/config/types.go) |
| `max_ejection_time` | [internal/config/types.go](../../internal/config/types.go) |
| `max_object_bytes` | [internal/config/types.go](../../internal/config/types.go) |
| `max_pending` | [internal/config/types.go](../../internal/config/types.go) |
| `max_ranges` | [internal/loader/types.go](../../internal/loader/types.go) |
| `max_registrations_per_minute` | [internal/config/types.go](../../internal/config/types.go) |
| `max_request_body_size` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `max_requests` | [internal/loader/types.go](../../internal/loader/types.go) |
| `max_retries` | [internal/config/types.go](../../internal/config/types.go) |
| `max_sessions` | [internal/loader/types.go](../../internal/loader/types.go) |
| `max_sites` | [internal/config/types.go](../../internal/config/types.go) |
| `max_size` | [internal/config/types.go](../../internal/config/types.go) |
| `max_version` | [internal/config/resources.go](../../internal/config/resources.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `maxconnsperhost` | [internal/config/resources.go](../../internal/config/resources.go) |
| `maxidleconnsperhost` | [internal/config/resources.go](../../internal/config/resources.go) |
| `mcp` | [internal/config/types.go](../../internal/config/types.go) |
| `md5_auth_url` | [internal/config/types.go](../../internal/config/types.go) |
| `me_allowed_ips` | [internal/config/types.go](../../internal/config/types.go) |
| `memory_limit` | [internal/config/runtime.go](../../internal/config/runtime.go) |
| `meta` | [internal/config/types.go](../../internal/config/types.go) |
| `metadata_entries` | [internal/config/static_cache.go](../../internal/config/static_cache.go) |
| `metadata_ttl` | [internal/config/static_cache.go](../../internal/config/static_cache.go) |
| `method` | [internal/loader/types.go](../../internal/loader/types.go) |
| `metrics` | [internal/config/types.go](../../internal/config/types.go) |
| `middlewares` | [internal/config/resources.go](../../internal/config/resources.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `mime_types` | [internal/loader/types.go](../../internal/loader/types.go) |
| `min_idle_conns` | [internal/config/types.go](../../internal/config/types.go) |
| `min_version` | [internal/config/resources.go](../../internal/config/resources.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `minimum_requests` | [internal/loader/types.go](../../internal/loader/types.go) |
| `mirror` | [internal/loader/types.go](../../internal/loader/types.go) |
| `mode` | [internal/config/types.go](../../internal/config/types.go) |
| `mtls` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `mtls_port` | [internal/config/types.go](../../internal/config/types.go) |
| `name` | [internal/config/ingress.go](../../internal/config/ingress.go) · [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `namespace` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `negative_ttl` | [internal/config/static_cache.go](../../internal/config/static_cache.go) |
| `network_mode` | [internal/config/types.go](../../internal/config/types.go) |
| `node_id` | [internal/config/types.go](../../internal/config/types.go) |
| `node_name` | [internal/config/types.go](../../internal/config/types.go) |
| `not_found_file` | [internal/loader/types.go](../../internal/loader/types.go) |
| `notify_url` | [internal/config/types.go](../../internal/config/types.go) |
| `observation_period` | [internal/config/types.go](../../internal/config/types.go) |
| `oidc_security` | [internal/config/types.go](../../internal/config/types.go) |
| `on_demand` | [internal/config/types.go](../../internal/config/types.go) |
| `on_error` | [internal/loader/types.go](../../internal/loader/types.go) |
| `on_no_sni` | [internal/config/types.go](../../internal/config/types.go) |
| `on_non_tls` | [internal/config/types.go](../../internal/config/types.go) |
| `on_success` | [internal/loader/types.go](../../internal/loader/types.go) |
| `open_duration` | [internal/loader/types.go](../../internal/loader/types.go) |
| `options` | [internal/loader/types.go](../../internal/loader/types.go) |
| `passive_failure_status` | [internal/loader/types.go](../../internal/loader/types.go) |
| `passive_health` | [internal/config/types.go](../../internal/config/types.go) |
| `passthrough` | [internal/loader/types.go](../../internal/loader/types.go) |
| `password` | [internal/config/types.go](../../internal/config/types.go) |
| `password_env` | [internal/config/docker.go](../../internal/config/docker.go) |
| `path` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `path_contains` | [internal/config/types.go](../../internal/config/types.go) |
| `path_exact` | [internal/config/types.go](../../internal/config/types.go) |
| `path_ignore_case` | [internal/loader/types.go](../../internal/loader/types.go) |
| `path_ingress` | [internal/config/types.go](../../internal/config/types.go) |
| `path_prefix` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `path_prefix_ignore_case` | [internal/loader/types.go](../../internal/loader/types.go) |
| `pattern` | [internal/loader/types.go](../../internal/loader/types.go) |
| `peers` | [internal/config/types.go](../../internal/config/types.go) |
| `per_ip_pending` | [internal/config/types.go](../../internal/config/types.go) |
| `percent` | [internal/loader/types.go](../../internal/loader/types.go) |
| `permissions` | [internal/loader/types.go](../../internal/loader/types.go) |
| `php_runtime` | [internal/loader/types.go](../../internal/loader/types.go) |
| `plugin_config` | [internal/config/types.go](../../internal/config/types.go) |
| `plugin_filters` | [internal/loader/types.go](../../internal/loader/types.go) |
| `plugin_handler` | [internal/loader/types.go](../../internal/loader/types.go) |
| `policy_source` | [internal/config/types.go](../../internal/config/types.go) |
| `pool` | [internal/loader/types.go](../../internal/loader/types.go) |
| `pool_scope` | [internal/loader/types.go](../../internal/loader/types.go) |
| `pool_size` | [internal/config/types.go](../../internal/config/types.go) |
| `pool_tag` | [internal/loader/types.go](../../internal/loader/types.go) |
| `port` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `port_name` | [internal/loader/types.go](../../internal/loader/types.go) |
| `pprof` | [internal/config/types.go](../../internal/config/types.go) |
| `precompressed` | [internal/loader/types.go](../../internal/loader/types.go) |
| `prefer_h2` | [internal/loader/types.go](../../internal/loader/types.go) |
| `prepend_prefix` | [internal/loader/types.go](../../internal/loader/types.go) |
| `priority` | [internal/loader/types.go](../../internal/loader/types.go) |
| `private_key_file` | [internal/config/docker.go](../../internal/config/docker.go) |
| `probe_interval` | [internal/config/types.go](../../internal/config/types.go) |
| `probe_path` | [internal/config/types.go](../../internal/config/types.go) |
| `probe_timeout` | [internal/config/types.go](../../internal/config/types.go) |
| `propagation_dns` | [internal/config/types.go](../../internal/config/types.go) |
| `properties` | [internal/config/resources.go](../../internal/config/resources.go) |
| `proto` | [internal/loader/types.go](../../internal/loader/types.go) |
| `protocol` | [internal/loader/types.go](../../internal/loader/types.go) |
| `provider` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `provider_config` | [internal/config/types.go](../../internal/config/types.go) |
| `providers` | [internal/config/types.go](../../internal/config/types.go) |
| `proxy` | [internal/config/types.go](../../internal/config/types.go) |
| `proxy_cache` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `proxy_cache_key` | [internal/loader/types.go](../../internal/loader/types.go) |
| `proxy_cache_max_entries` | [internal/config/types.go](../../internal/config/types.go) |
| `proxy_cache_ttl` | [internal/loader/types.go](../../internal/loader/types.go) |
| `proxy_protocol` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `proxy_protocol_udp_each_packet` | [internal/loader/types.go](../../internal/loader/types.go) |
| `proxy_protocol_version` | [internal/loader/types.go](../../internal/loader/types.go) |
| `public_name` | [internal/config/types.go](../../internal/config/types.go) |
| `public_url` | [internal/config/types.go](../../internal/config/types.go) |
| `publish_sites` | [internal/config/types.go](../../internal/config/types.go) |
| `publish_status_address` | [internal/config/types.go](../../internal/config/types.go) |
| `publish_streams` | [internal/config/types.go](../../internal/config/types.go) |
| `query` | [internal/loader/types.go](../../internal/loader/types.go) |
| `rate_limit` | [internal/loader/types.go](../../internal/loader/types.go) |
| `rate_limit_algorithm` | [internal/loader/types.go](../../internal/loader/types.go) |
| `rate_limit_key` | [internal/loader/types.go](../../internal/loader/types.go) |
| `rate_limit_policy` | [internal/loader/types.go](../../internal/loader/types.go) |
| `rate_limit_window` | [internal/loader/types.go](../../internal/loader/types.go) |
| `read_only` | [internal/loader/types.go](../../internal/loader/types.go) |
| `read_timeout` | [internal/config/types.go](../../internal/config/types.go) |
| `real_ip` | [internal/config/types.go](../../internal/config/types.go) |
| `realm` | [internal/loader/types.go](../../internal/loader/types.go) |
| `reason` | [internal/config/types.go](../../internal/config/types.go) |
| `record_ttl` | [internal/config/types.go](../../internal/config/types.go) |
| `redis` | [internal/config/types.go](../../internal/config/types.go) |
| `redis_timeout` | [internal/config/types.go](../../internal/config/types.go) |
| `refresh_allowed_ips` | [internal/config/types.go](../../internal/config/types.go) |
| `registration_debounce` | [internal/config/types.go](../../internal/config/types.go) |
| `release_control` | [internal/config/types.go](../../internal/config/types.go) |
| `remote` | [internal/config/types.go](../../internal/config/types.go) |
| `remote_auth` | [internal/loader/types.go](../../internal/loader/types.go) |
| `remotes` | [internal/config/types.go](../../internal/config/types.go) |
| `remove` | [internal/loader/types.go](../../internal/loader/types.go) |
| `rename` | [internal/loader/types.go](../../internal/loader/types.go) |
| `render_markdown` | [internal/loader/types.go](../../internal/loader/types.go) |
| `renew_days` | [internal/config/types.go](../../internal/config/types.go) |
| `require_secure_cookie` | [internal/config/types.go](../../internal/config/types.go) |
| `required` | [internal/config/types.go](../../internal/config/types.go) |
| `res_headers` | [internal/loader/types.go](../../internal/loader/types.go) |
| `reserved_domains` | [internal/config/types.go](../../internal/config/types.go) |
| `resolve_via` | [internal/config/types.go](../../internal/config/types.go) |
| `resolver` | [internal/loader/types.go](../../internal/loader/types.go) |
| `resolvers` | [internal/config/types.go](../../internal/config/types.go) |
| `resources` | [internal/config/types.go](../../internal/config/types.go) |
| `respond` | [internal/loader/types.go](../../internal/loader/types.go) |
| `response_filters` | [internal/loader/types.go](../../internal/loader/types.go) |
| `response_header_replacements` | [internal/loader/types.go](../../internal/loader/types.go) |
| `response_header_timeout` | [internal/config/types.go](../../internal/config/types.go) |
| `response_hook` | [internal/loader/types.go](../../internal/loader/types.go) |
| `responseheadertimeout` | [internal/config/resources.go](../../internal/config/resources.go) |
| `retry` | [internal/loader/types.go](../../internal/loader/types.go) |
| `retry_initial_interval` | [internal/loader/types.go](../../internal/loader/types.go) |
| `retry_methods` | [internal/loader/types.go](../../internal/loader/types.go) |
| `retry_on_status` | [internal/loader/types.go](../../internal/loader/types.go) |
| `rewrite` | [internal/loader/types.go](../../internal/loader/types.go) |
| `roles` | [internal/config/types.go](../../internal/config/types.go) |
| `root` | [internal/loader/types.go](../../internal/loader/types.go) |
| `root_ca` | [internal/loader/types.go](../../internal/loader/types.go) |
| `rootca` | [internal/config/resources.go](../../internal/config/resources.go) |
| `rootca_file` | [internal/config/resources.go](../../internal/config/resources.go) |
| `route_meta` | [internal/loader/types.go](../../internal/loader/types.go) |
| `route_selector` | [internal/loader/types.go](../../internal/loader/types.go) |
| `route_tags_header` | [internal/loader/types.go](../../internal/loader/types.go) |
| `routes` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `routing_detail` | [internal/config/types.go](../../internal/config/types.go) |
| `rule` | [internal/loader/types.go](../../internal/loader/types.go) |
| `rules` | [internal/config/types.go](../../internal/config/types.go) |
| `runtime` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `saas_template_site` | [internal/config/types.go](../../internal/config/types.go) |
| `sample_ratio` | [internal/config/types.go](../../internal/config/types.go) |
| `scan_protection` | [internal/config/types.go](../../internal/config/types.go) |
| `scopes` | [internal/config/types.go](../../internal/config/types.go) |
| `score` | [internal/config/types.go](../../internal/config/types.go) |
| `secret` | [internal/loader/types.go](../../internal/loader/types.go) |
| `secret_env` | [internal/loader/types.go](../../internal/loader/types.go) |
| `secret_token` | [internal/config/types.go](../../internal/config/types.go) |
| `selector_merge_policy` | [internal/loader/types.go](../../internal/loader/types.go) |
| `selector_trusted_clients` | [internal/config/types.go](../../internal/config/types.go) |
| `self_service` | [internal/config/types.go](../../internal/config/types.go) |
| `sensitivity` | [internal/loader/types.go](../../internal/loader/types.go) |
| `server` | [internal/config/types.go](../../internal/config/types.go) |
| `server_engine` | [internal/config/types.go](../../internal/config/types.go) |
| `servername` | [internal/config/resources.go](../../internal/config/resources.go) |
| `serverstransports` | [internal/config/resources.go](../../internal/config/resources.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `service` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `service_discovery` | [internal/config/types.go](../../internal/config/types.go) |
| `service_label_selector` | [internal/config/types.go](../../internal/config/types.go) |
| `service_name` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `service_port` | [internal/loader/types.go](../../internal/loader/types.go) |
| `service_ref` | [internal/loader/types.go](../../internal/loader/types.go) |
| `service_register` | [internal/config/types.go](../../internal/config/types.go) |
| `service_registration` | [internal/config/types.go](../../internal/config/types.go) |
| `service_tag` | [internal/loader/types.go](../../internal/loader/types.go) |
| `services` | [internal/loader/types.go](../../internal/loader/types.go) |
| `session_ttl` | [internal/loader/types.go](../../internal/loader/types.go) |
| `sessions` | [internal/config/types.go](../../internal/config/types.go) |
| `set` | [internal/loader/types.go](../../internal/loader/types.go) |
| `show_hidden` | [internal/loader/types.go](../../internal/loader/types.go) |
| `show_instances` | [internal/loader/types.go](../../internal/loader/types.go) |
| `shutdown_grace` | [internal/config/types.go](../../internal/config/types.go) |
| `sign_method` | [internal/loader/types.go](../../internal/loader/types.go) |
| `signed_url` | [internal/loader/types.go](../../internal/loader/types.go) |
| `site_policies` | [internal/config/types.go](../../internal/config/types.go) |
| `sites_dir` | [internal/config/types.go](../../internal/config/types.go) |
| `slow_threshold` | [internal/loader/types.go](../../internal/loader/types.go) |
| `slow_threshold_ms` | [internal/loader/types.go](../../internal/loader/types.go) |
| `small_file_size` | [internal/config/static_cache.go](../../internal/config/static_cache.go) |
| `sni` | [internal/config/types.go](../../internal/config/types.go) |
| `sni_regex` | [internal/config/types.go](../../internal/config/types.go) |
| `socket_path` | [internal/config/types.go](../../internal/config/types.go) |
| `socks5` | [internal/loader/types.go](../../internal/loader/types.go) |
| `spa` | [internal/loader/types.go](../../internal/loader/types.go) |
| `spiffe_id` | [internal/config/types.go](../../internal/config/types.go) |
| `ssh` | [internal/config/types.go](../../internal/config/types.go) |
| `sso_enabled` | [internal/loader/types.go](../../internal/loader/types.go) |
| `stale_while_revalidate` | [internal/config/types.go](../../internal/config/types.go) |
| `state_file` | [internal/config/types.go](../../internal/config/types.go) |
| `static_cache` | [internal/config/types.go](../../internal/config/types.go) |
| `static_path` | [internal/loader/types.go](../../internal/loader/types.go) |
| `status` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `stdout` | [internal/config/types.go](../../internal/config/types.go) |
| `sticky_bypass` | [internal/loader/types.go](../../internal/loader/types.go) |
| `sticky_cookie` | [internal/loader/types.go](../../internal/loader/types.go) |
| `sticky_cookie_name` | [internal/loader/types.go](../../internal/loader/types.go) |
| `sticky_cookie_ttl` | [internal/loader/types.go](../../internal/loader/types.go) |
| `sticky_key` | [internal/config/types.go](../../internal/config/types.go) |
| `storage` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `storage_meta_ttl` | [internal/loader/types.go](../../internal/loader/types.go) |
| `storage_secret` | [internal/config/types.go](../../internal/config/types.go) |
| `store_dir` | [internal/config/types.go](../../internal/config/types.go) |
| `strategy` | [internal/loader/types.go](../../internal/loader/types.go) |
| `stream` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `stream_ip_restriction` | [internal/config/types.go](../../internal/config/types.go) |
| `stream_prefix` | [internal/config/types.go](../../internal/config/types.go) |
| `streams_dir` | [internal/config/types.go](../../internal/config/types.go) |
| `strip_prefix` | [internal/loader/types.go](../../internal/loader/types.go) |
| `subject_claim` | [internal/loader/types.go](../../internal/loader/types.go) |
| `swarm_auto_detect` | [internal/config/types.go](../../internal/config/types.go) |
| `swarm_mode` | [internal/config/types.go](../../internal/config/types.go) |
| `swarm_network` | [internal/config/types.go](../../internal/config/types.go) |
| `swarm_reconcile_interval` | [internal/config/types.go](../../internal/config/types.go) |
| `sync_a` | [internal/config/types.go](../../internal/config/types.go) |
| `sync_aaaa` | [internal/config/types.go](../../internal/config/types.go) |
| `tag_entrypoints` | [internal/config/types.go](../../internal/config/types.go) |
| `tags` | [internal/config/types.go](../../internal/config/types.go) |
| `target` | [internal/loader/types.go](../../internal/loader/types.go) |
| `tech_profiles` | [internal/config/types.go](../../internal/config/types.go) |
| `template` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `template_csp` | [internal/loader/types.go](../../internal/loader/types.go) |
| `template_debug` | [internal/loader/types.go](../../internal/loader/types.go) |
| `template_fragment` | [internal/loader/types.go](../../internal/loader/types.go) |
| `template_kv_mode` | [internal/loader/types.go](../../internal/loader/types.go) |
| `template_kv_namespace` | [internal/loader/types.go](../../internal/loader/types.go) |
| `template_kv_prefix` | [internal/loader/types.go](../../internal/loader/types.go) |
| `template_kv_provider` | [internal/loader/types.go](../../internal/loader/types.go) |
| `template_production` | [internal/loader/types.go](../../internal/loader/types.go) |
| `template_root` | [internal/loader/types.go](../../internal/loader/types.go) |
| `tenant_claim` | [internal/loader/types.go](../../internal/loader/types.go) |
| `theme` | [internal/config/types.go](../../internal/config/types.go) |
| `timeout` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `title` | [internal/loader/types.go](../../internal/loader/types.go) |
| `tls` | [internal/config/resources.go](../../internal/config/resources.go) · [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `tls_routes` | [internal/loader/types.go](../../internal/loader/types.go) |
| `tlshandshaketimeout` | [internal/config/resources.go](../../internal/config/resources.go) |
| `tlsoptions` | [internal/config/resources.go](../../internal/config/resources.go) |
| `token` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `token_allowed_ips` | [internal/config/types.go](../../internal/config/types.go) |
| `token_endpoint_enabled` | [internal/config/types.go](../../internal/config/types.go) |
| `token_file` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `token_from` | [internal/loader/types.go](../../internal/loader/types.go) |
| `token_one_shot` | [internal/config/types.go](../../internal/config/types.go) |
| `token_url` | [internal/config/types.go](../../internal/config/types.go) |
| `total_download` | [internal/config/bandwidth.go](../../internal/config/bandwidth.go) |
| `total_upload` | [internal/config/bandwidth.go](../../internal/config/bandwidth.go) |
| `tracing` | [internal/config/types.go](../../internal/config/types.go) |
| `transport_policy` | [internal/loader/types.go](../../internal/loader/types.go) |
| `trip_threshold` | [internal/loader/types.go](../../internal/loader/types.go) |
| `trust_incoming_sampled` | [internal/config/types.go](../../internal/config/types.go) |
| `trusted` | [internal/config/types.go](../../internal/config/types.go) |
| `trusted_proxies` | [internal/config/types.go](../../internal/config/types.go) |
| `try_files` | [internal/loader/types.go](../../internal/loader/types.go) |
| `ttl` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `type` | [internal/config/ingress.go](../../internal/config/ingress.go) · [internal/config/resources.go](../../internal/config/resources.go) · [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `unix` | [internal/config/types.go](../../internal/config/types.go) |
| `upload` | [internal/config/bandwidth.go](../../internal/config/bandwidth.go) |
| `upstream` | [internal/loader/types.go](../../internal/loader/types.go) |
| `upstream_buffer_size` | [internal/config/types.go](../../internal/config/types.go) |
| `upstream_client` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `upstream_transport` | [internal/loader/types.go](../../internal/loader/types.go) |
| `upstream_transport_shards` | [internal/config/types.go](../../internal/config/types.go) |
| `upstream_type` | [internal/loader/types.go](../../internal/loader/types.go) |
| `url` | [internal/config/types.go](../../internal/config/types.go) · [internal/loader/types.go](../../internal/loader/types.go) |
| `use_staging` | [internal/config/types.go](../../internal/config/types.go) |
| `user_info_url` | [internal/config/types.go](../../internal/config/types.go) |
| `username` | [internal/config/types.go](../../internal/config/types.go) |
| `users` | [internal/loader/types.go](../../internal/loader/types.go) |
| `waf` | [internal/loader/types.go](../../internal/loader/types.go) |
| `watch` | [internal/config/types.go](../../internal/config/types.go) |
| `web_ui` | [internal/loader/types.go](../../internal/loader/types.go) |
| `webhook` | [internal/config/types.go](../../internal/config/types.go) |
| `webhook_include_key` | [internal/config/types.go](../../internal/config/types.go) |
| `webhook_token` | [internal/config/types.go](../../internal/config/types.go) |
| `webhook_url` | [internal/config/types.go](../../internal/config/types.go) |
| `weight` | [internal/loader/types.go](../../internal/loader/types.go) |
| `window_seconds` | [internal/loader/types.go](../../internal/loader/types.go) |
| `workload_service_id` | [internal/config/types.go](../../internal/config/types.go) |
| `workload_token` | [internal/config/types.go](../../internal/config/types.go) |
| `write_timeout` | [internal/config/types.go](../../internal/config/types.go) |
| `xff_mode` | [internal/loader/types.go](../../internal/loader/types.go) |

## Service tags

[Tag Reference](user/03-configuration/tag-reference.md) · [Tag DSL](user/03-configuration/tag-dsl.md)

Property names below follow the reference sections. Open the reference for full prefixes, value types and constraints.

### Shortcut

`litegate.http.host`, `litegate.http.path`, `litegate.http.path_prefix`, `litegate.http.strip_path`

### Defaults

`routers.<name>.entrypoints`, `routers.<name>.service`, `services.<name>.discovery.name`

### EntryPoint

`address`, `protocols`, `tls.enabled`

### TCP Router

`entrypoints`, `service`, `match.sni`, `tls.enabled`, `tls.passthrough`

### TCP Service

`loadbalancer.server.port`

### UDP Router

`entrypoints`, `service`

### UDP Service

`loadbalancer.server.port`

### HTTP Router

`tls.enabled`, `tls.options`, `entrypoints`, `rule`, `priority`, `middlewares`, `service`, `match.hosts`, `match.path`, `match.path_prefix`, `match.pathprefix`, `match.methods`, `match.headers.<header>`, `match.query.<param>`, `ids.provider`, `ids.response_hook.enabled`, `ids.response_hook.timeout`, `ids.response_hook.max_concurrency`, `ids.response_hook.fail_policy`, `ids.selector_merge_policy`, `ids.operation`, `ids.failpolicy`, `ids.allowedheaders`, `ids.options.<key>`, `observability.accesslogs`, `observability.tracing`, `observability.status.enabled`, `observability.status.path`, `observability.status.showinstances`

### HTTP Service

`retry.initialinterval`, `weighted.sticky.cookie.name`, `weighted.sticky.cookie.ttl`, `weighted.sticky.cookie.secure`, `weighted.sticky.cookie.httponly`, `weighted.sticky.cookie.samesite`, `weighted.sticky.cookie.path`, `weighted.sticky.cookie.domain`, `weighted.services.<slot>.name`, `weighted.services.<slot>.weight`, `failover.service`, `failover.fallback`, `discovery.name`, `discovery.selector.match.<key>`, `discovery.selector.meta.<key>`, `timeout`, `loadbalancer.strategy`, `loadbalancer.server.port`, `loadbalancer.server.scheme`, `loadbalancer.serverstransport`, `healthcheck.enabled`, `healthcheck.timeout`, `healthcheck.protocol`, `healthcheck.grpcservice`, `healthcheck.healthythreshold`, `healthcheck.unhealthythreshold`, `healthcheck.initialready`, `retry.onstatus`, `retry.methods`, `loadbalancer.sticky.cookie.name`, `loadbalancer.sticky.cookie.ttl`, `loadbalancer.sticky.cookie.secure`, `loadbalancer.sticky.cookie.httponly`, `loadbalancer.sticky.cookie.samesite`, `loadbalancer.sticky.cookie.path`, `loadbalancer.sticky.cookie.domain`, `healthcheck.path`, `healthcheck.interval`, `healthcheck.status`, `healthcheck.body`, `retry.attempts`, `circuitbreaker.strategy`, `circuitbreaker.window`, `circuitbreaker.minimumrequests`, `circuitbreaker.slowthresholdms`, `circuitbreaker.failureratio`, `circuitbreaker.enabled`, `circuitbreaker.timeout`, `circuitbreaker.maxrequests`, `circuitbreaker.tripthreshold`

### ServersTransport

`tls.servername`, `tls.rootca`, `dialtimeout`, `tlshandshaketimeout`, `responseheadertimeout`, `idleconntimeout`, `maxidleconnsperhost`, `maxconnsperhost`, `tls.enabled`, `tls.insecureskipverify`, `tls.clientcertificate`

### Other tags

`litegate.swarm.lbswarm`, `litegate.enable`, `litegate.docker.network`, `litegate.docker.usehostport`, `litegate.instance.labels.<key>`, `litegate.instance.meta.<key>`, `litegate.instance.weight`, `litegate.instance.gray`, `litegate.instance.version`, `litegate.instance.debugheaders`, `litegate[.<group>].tcp.port / udp.port`, `litegate[.<group>].tcp.tls.enabled / auto_cert / domains / cert_file / key_file / min_version`

## MCP tools

66 tools (source registrations; availability depends on build):

`bind_domain_to_service`, `create_forward_site`, `create_proxy_site`, `create_static_site`, `create_status_site`, `create_stream_proxy`, `create_template_site`, `delete_site_config`, `delete_stream_config`, `detect_environment`, `enable_apikey_for_site`, `enable_jwt_for_site`, `enable_oidc_for_site`, `explain_missing_inputs`, `explain_tag`, `export_lite_config`, `generate_connect_token`, `generate_forward_token`, `generate_systemd_unit`, `get_config_guide`, `get_connect_status`, `get_gateway_config`, `get_gateway_config_schema`, `get_gateway_status`, `get_goroutine_profile`, `get_kv`, `get_recent_errors`, `get_recent_requests`, `get_release_detail`, `get_release_diff`, `get_service_detail`, `get_service_tag_templates`, `get_site_config`, `get_stream_config`, `get_stream_config_schema`, `get_tag_dsl_guide`, `get_tag_reference`, `inspect_certificate`, `inspect_on_demand_tls`, `list_active_tunnels`, `list_certificates_status`, `list_kv`, `list_plugins`, `list_releases`, `list_services`, `list_sites`, `list_streams`, `lookup_route`, `preview_config_change`, `preview_service_tags`, `publish_release`, `reload_gateway`, `request_certificate`, `rollback_last_change`, `rollback_release`, `save_gateway_config`, `save_site_config`, `save_stream_config`, `set_kv`, `test_upstream`, `validate_draft`, `validate_gateway_config`, `validate_site_config`, `validate_stream_config`, `verify_site`, `verify_stream`

## CLI flags

| Flag | Source |
| --- | --- |
| `-addr` | [pkg/litegate/healthcheck_cmd.go](../../pkg/litegate/healthcheck_cmd.go) |
| `-allow` | [pkg/litegate/publish_cmd.go](../../pkg/litegate/publish_cmd.go) |
| `-allow-lan-listen` | [pkg/litegate/forward_cmd.go](../../pkg/litegate/forward_cmd.go) |
| `-cert-file` | [pkg/litegate/connect_cmd.go](../../pkg/litegate/connect_cmd.go) |
| `-config` | [pkg/litegate/forward_cmd.go](../../pkg/litegate/forward_cmd.go) · [pkg/litegate/healthcheck_cmd.go](../../pkg/litegate/healthcheck_cmd.go) · pkg/litegate/mcp_cmd.go (`pkg/litegate/mcp_cmd.go`) · [pkg/litegate/publish_cmd.go](../../pkg/litegate/publish_cmd.go) · [pkg/litegate/run.go](../../pkg/litegate/run.go) · [pkg/litegate/systemd_cmd.go](../../pkg/litegate/systemd_cmd.go) |
| `-consul-addr` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-consul-config-key` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-consul-token` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-description` | [pkg/litegate/systemd_cmd.go](../../pkg/litegate/systemd_cmd.go) |
| `-domain` | [pkg/litegate/connect_cmd.go](../../pkg/litegate/connect_cmd.go) · [pkg/litegate/publish_cmd.go](../../pkg/litegate/publish_cmd.go) |
| `-dry-run` | [pkg/litegate/publish_cmd.go](../../pkg/litegate/publish_cmd.go) |
| `-enable-metrics` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-enable-pprof` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-entrypoints` | [pkg/litegate/publish_cmd.go](../../pkg/litegate/publish_cmd.go) |
| `-example` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-exec` | [pkg/litegate/systemd_cmd.go](../../pkg/litegate/systemd_cmd.go) |
| `-export-lite` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-force` | [pkg/litegate/secret_cmd.go](../../pkg/litegate/secret_cmd.go) |
| `-gen-secret` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-group` | [pkg/litegate/systemd_cmd.go](../../pkg/litegate/systemd_cmd.go) |
| `-hash` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-hashfile` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-hello` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-host-header` | [pkg/litegate/connect_cmd.go](../../pkg/litegate/connect_cmd.go) |
| `-init` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-key` | [pkg/litegate/secret_cmd.go](../../pkg/litegate/secret_cmd.go) |
| `-key-file` | [pkg/litegate/connect_cmd.go](../../pkg/litegate/connect_cmd.go) |
| `-litemesh-addr` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-litemesh-config-key` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-litemesh-namespace` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-litemesh-token` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-local` | [pkg/litegate/forward_cmd.go](../../pkg/litegate/forward_cmd.go) |
| `-log-level` | pkg/litegate/mcp_cmd.go (`pkg/litegate/mcp_cmd.go`) · [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-max-connections` | [pkg/litegate/connect_cmd.go](../../pkg/litegate/connect_cmd.go) |
| `-metrics-addr` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-name` | [pkg/litegate/connect_cmd.go](../../pkg/litegate/connect_cmd.go) · [pkg/litegate/systemd_cmd.go](../../pkg/litegate/systemd_cmd.go) |
| `-output` | [pkg/litegate/connect_cmd.go](../../pkg/litegate/connect_cmd.go) · [pkg/litegate/forward_cmd.go](../../pkg/litegate/forward_cmd.go) · [pkg/litegate/secret_cmd.go](../../pkg/litegate/secret_cmd.go) |
| `-pprof-addr` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-print` | [pkg/litegate/systemd_cmd.go](../../pkg/litegate/systemd_cmd.go) |
| `-pubkey` | [pkg/litegate/secret_cmd.go](../../pkg/litegate/secret_cmd.go) |
| `-remote` | [pkg/litegate/connect_cmd.go](../../pkg/litegate/connect_cmd.go) · [pkg/litegate/forward_cmd.go](../../pkg/litegate/forward_cmd.go) |
| `-secret` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-sessions` | [pkg/litegate/connect_cmd.go](../../pkg/litegate/connect_cmd.go) |
| `-sync-litemesh` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-t` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-target` | [pkg/litegate/forward_cmd.go](../../pkg/litegate/forward_cmd.go) |
| `-timeout` | [pkg/litegate/healthcheck_cmd.go](../../pkg/litegate/healthcheck_cmd.go) |
| `-token-file` | [pkg/litegate/connect_cmd.go](../../pkg/litegate/connect_cmd.go) · [pkg/litegate/forward_cmd.go](../../pkg/litegate/forward_cmd.go) · [pkg/litegate/publish_cmd.go](../../pkg/litegate/publish_cmd.go) |
| `-transport` | [pkg/litegate/forward_cmd.go](../../pkg/litegate/forward_cmd.go) |
| `-upstream` | [pkg/litegate/connect_cmd.go](../../pkg/litegate/connect_cmd.go) · [pkg/litegate/publish_cmd.go](../../pkg/litegate/publish_cmd.go) |
| `-user` | [pkg/litegate/systemd_cmd.go](../../pkg/litegate/systemd_cmd.go) |
| `-version` | [pkg/litegate/run.go](../../pkg/litegate/run.go) |
| `-workdir` | [pkg/litegate/systemd_cmd.go](../../pkg/litegate/systemd_cmd.go) |

## Regeneration

`python scripts/generate_feature_keywords.py`

The generator updates keyword indexes only. Maintain the feature lists separately.
