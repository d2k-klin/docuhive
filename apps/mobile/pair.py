"""Export only the public identity of a DocuHive LAN server for a trusted transfer."""

import argparse
import base64
import hashlib
import ipaddress
import json
import ssl
import sys
from pathlib import Path


def pairing(ip: str, pem: str) -> dict[str, str]:
    host = ipaddress.IPv4Address(ip)
    if not any(
        host in ipaddress.ip_network(block)
        for block in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16")
    ):
        raise ValueError("Use the server's private Wi-Fi network IPv4 address.")
    if pem.count("-----BEGIN") != 1 or "PRIVATE KEY" in pem:
        raise ValueError("Supply only Caddy's public root certificate.")
    der = ssl.PEM_cert_to_DER_cert(pem.strip())
    if not der or len(der) > 8192:
        raise ValueError("Invalid root certificate size.")
    return {"address": str(host), "root": base64.b64encode(der).decode("ascii")}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("address")
    parser.add_argument("certificate", type=Path)
    parser.add_argument("--qr", type=Path, help="Save a QR image of the public profile")
    parser.add_argument("--port", type=int, choices=(443, 8443), default=443)
    args = parser.parse_args()
    profile = pairing(args.address, args.certificate.read_text(encoding="ascii"))
    digest = hashlib.sha256(base64.b64decode(profile["root"])).hexdigest()
    print(f"Root SHA-256 {digest}", file=sys.stderr)
    fields: dict[str, str | int] = dict(profile)
    if args.port != 443:
        fields["port"] = args.port
    payload = json.dumps(fields, separators=(",", ":"))
    if args.qr:
        import segno

        if len(payload) > 2000:
            parser.error("Use the JSON profile for a large certificate.")
        with args.qr.open("xb") as image:
            segno.make_qr(payload, error="m").save(image, kind="png", scale=8)
    print(payload)
