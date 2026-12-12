# `apps`

**Overview.** User-facing applications. The web app includes browser capture. The native apps support private Wi-Fi uploads.

## What's here

| Path | What it is |
| --- | --- |
| [`web/`](web/) | The DocuHive web app: Next.js App Router, TypeScript, Tailwind and shadcn/ui |
| [`mobile/`](mobile/) | Android and iPhone scanners, local pairing and signed file builds |

## Extending

Add a new JavaScript app as its own npm workspace under `apps/` and register it in the root `package.json`.
