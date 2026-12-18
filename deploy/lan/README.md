# `deploy/lan`

**Overview.** HTTPS for the home network: the proxy configuration used by
[`compose.lan.yml`](../compose.lan.yml).

## What's here

| Path | What it is |
| --- | --- |
| [Caddyfile](Caddyfile) | HTTPS on port 443 with a certificate from a local authority; port 80 redirects and hands out the authority's public certificate |
| [Caddyfile.mobile](Caddyfile.mobile) | Optional native-only host listener on TCP 8443, restricted to upload and receipt checks |

Run the native-only configuration directly on the host with an unprivileged user.
Set `DOCUHIVE_LAN_HOST` to the private IPv4 address on Wi-Fi and
`DOCUHIVE_LAN_SUBNET` to the actual directly connected IPv4 subnet in CIDR
notation. Publish a dedicated web proxy port at `127.0.0.1:19443:3000`.
Use a persistent private Caddy data directory and [export the pairing profile](../../apps/mobile/)
with `HTTPS_PORT=8443`. Keep router port forwarding off. The source-IP check
requires direct connections to this listener. Do not put a forwarding proxy in front.

## Extending

Keep it to proxying the web app. Follow the [local network guide](../../docs/setup/local-network.md).
