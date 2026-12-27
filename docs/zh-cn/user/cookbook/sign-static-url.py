#!/usr/bin/env python3
"""Create a LiteGate signed download URL using a secret environment variable."""
import argparse
import base64
import hashlib
import hmac
import os
import time
from urllib.parse import parse_qsl, quote_plus, urlencode, urlsplit, urlunsplit


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("url", help="Public URL, including the route prefix")
    parser.add_argument("--secret-env", default="LITEGATE_DOWNLOAD_SECRET")
    parser.add_argument("--ttl", type=int, default=3600, help="Lifetime in seconds (default 3600)")
    args = parser.parse_args()
    secret = os.environ.get(args.secret_env, "").encode("utf-8")
    if len(secret) < 32:
        parser.error("the secret environment variable must contain at least 32 UTF-8 bytes")
    if args.ttl <= 0:
        parser.error("--ttl must be positive")
    u = urlsplit(args.url)
    # Go url.Values.Encode sorts keys and preserves the order of repeated values.
    pairs = [(k, v) for k, v in parse_qsl(u.query, keep_blank_values=True) if k not in ("signature", "expires")]
    pairs.append(("expires", str(int(time.time()) + args.ttl)))
    pairs.sort(key=lambda pair: pair[0])
    query = urlencode(pairs, quote_via=quote_plus)
    path = u.path or "/"
    # Accept Unicode/spaces while preserving already escaped public URL paths.
    from urllib.parse import quote
    path = quote(path, safe="/%:@!$&'()*+,;=-._~")
    message = ("GET\n" + path + "\n" + query).encode("utf-8")
    signature = base64.urlsafe_b64encode(hmac.new(secret, message, hashlib.sha256).digest()).rstrip(b"=").decode("ascii")
    pairs.append(("signature", signature))
    pairs.sort(key=lambda pair: pair[0])
    print(urlunsplit((u.scheme, u.netloc, path, urlencode(pairs), u.fragment)))


if __name__ == "__main__":
    main()
