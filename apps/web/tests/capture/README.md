# `apps/web/tests/capture`

**Overview.** Browser checks for phone capture, including offline reloads against production
assets. The rest of the UI suite uses the development server for the control gallery.

With the Playwright WebKit and Chromium browsers installed, use
`DOCUHIVE_MOBILE_BROWSERS=1 npm exec --workspace apps/web -- playwright test --config playwright.capture.config.ts`
after a production build to include iPhone and Android emulation. Physical camera,
installation and background behavior still need checks on devices.

## What's here

| Path | What it is |
| --- | --- |
| [server.ts](server.ts) | Local HTTP fixture for synthetic sign-in and uploads across service worker reloads |
| [capture.spec.ts](capture.spec.ts) | Accessibility, page ordering, IndexedDB persistence, retries and offline recovery |

## Extending

Run `make test-capture`. API responses use synthetic fixtures; phone/NAS acceptance is separate.
