# Developer OA — Status

Update this file whenever a milestone or a contract item changes state (working agreement §10).

| Milestone | State | Updated | Notes |
|-----------|-------|---------|-------|
| OA-M0 Repo skeleton + contract stubs + CI | in progress | 2026-11-03 | Workspaces, exact contract models, stubs, CLI, health, CI and contributor tooling implemented; local build/checks passing, CI publication unverified. |
| OA-M1 OCR spike + gate | complete (waived) | 2026-11-04 | Owner waived the gate and chose the native core; real-document measurements move to the release gate ([record](../decisions/0001-ocr-gate.md)). |
| OA-M2 Platform (settings, overlay, DB, jobs, worker) | complete | 2026-11-04 | Settings/overlay/plugins, schema/migrations and jobs/worker/scheduler implemented; PostgreSQL concurrency, scheduler leadership and killed-worker lease recovery verified. |
| OA-M3 Ingest pipeline, vault, documents service | complete | 2026-11-04 | `vault init`, availability check, verified atomic writes, `meta.json`, `ingest.submit`, `ingest.process` (convert, OCR, thumbnail, vault, quarantine, retry), documents service and events implemented; real parity tests and a Tesseract + Gotenberg pipeline test pass on PostgreSQL. `vault rebuild` (drill: tables wiped, rebuilt document identical and searchable), `vault migrate`, `meta.schema.json`, tag and sender rename/merge implemented. |
| OA-M4 Auth, API, FTS + hybrid search | in progress | 2026-12-12 | Optional two-factor authentication, scoped tokens, visibility, document/chunk FTS, typo fallback and hybrid fusion implemented. Real search checks pass. Document API (list, detail, files, history, edit, bulk edit, trash/restore, upload, quarantine retry) implemented. Local 20k-document measurements are below. Target-host acceptance remains pending. |
| OA-M5 Web shell + document UI | in progress | 2026-12-12 | Shell, login, BFF, generated types, knowledge-base management, token settings, and the archive screens (documents, detail with preview/editing/provenance/history, search, upload, quarantine, trash, vocabulary, account, dashboard setup checklist) implemented and browser-tested against the real API, worker and OCR. Grouped navigation and compact mobile menu implemented. Reversible metadata edits, bulk undo and searchable notes are implemented. |
| OA-M6 PWA capture + consume folder | in progress | 2026-12-12 | Capture PWA/offline queue, token upload adapter and scanner polling implemented; production browser and PostgreSQL checks pass. Real intake/phone/NAS journeys pending. |
| OA-M7 Ops: compose, NAS, backups, drills | in progress | 2026-11-04 | Production images/Compose, library, backup timer and restore/upgrade tooling implemented and tested locally. NAS/host drills and three nightly backups pending. |
| OA-M8 Hardening + cloud profile | not started | 2026-11-03 | |

## Contract items provided (CL swaps fallbacks for these)
- [x] I1 skeleton, `contracts/models.py`, stub modules (2026-11-03; local model/contract checks pass)
- [x] I2 `config.load_yaml/prompt/plugins`, `db.session`, intel Alembic env, `jobs.*` (real PostgreSQL evidence, including worker kill/recovery)
- [x] I3 `documents.get/get_content/apply_metadata/iter_ids`, `document.*` events (2026-11-04; real parity tests on PostgreSQL)
- [x] I4 `ingest.submit/incoming_dir` (2026-11-04; real parity tests on PostgreSQL)
- [ ] I5 `auth.current_user/visible_docs`, `documents.get_for_user`, `search.hybrid/register_semantic`
- [ ] I6 web shell, BFF proxy (SSE verified), generated API client, slot placeholders

## Current integrations
- I7 uses the public taxonomy loader and defaults.
- I8 supports both document and chunk semantic registration; FTS-only remains available.
- I9 the intelligence pages and exported slot components are present; complete archive screens still await OA-M3.
- I10 chunk retrieval and `ChunkHit` are implemented, including source ranks and document links.
- I11 saved knowledge-base table and `kb.get(user, kb_id)` are implemented and tested.

## Gate result (OA-M1)
- Decision: **GO, waived by the owner on 2026-11-04** ([gate record](../decisions/0001-ocr-gate.md)). No real-document measurements exist; they are required at the release gate.

## Knowledge-base work (2026-11-04)

- KB-M1: shared rank fusion, chunk retrieval, source ranks, URLs, pre-cutoff chunk cap
  and typo fallback implemented. FTS still computes chunk vectors until I13 lands.
  Document search keeps a document FTS path so unembedded documents remain searchable.
- KB-M2: core revision `0002_knowledge_bases`, typed CRUD/status, owner-only changes,
  caller-visible counts, validated filters, suggestions and filter choices implemented.
- KB-M6 OA portion: `/knowledge` manager and `/settings/tokens` implemented. Tokens
  support `kb:read`/`kb:ask` and a session-issued `local_consumer` flag. CL's retrieval,
  answer and MCP APIs, test panel and Ask chip remain outside this work. Setup-wizard
  integration awaits the main OA-M5 setup flow.
- Learning: note/example 09 and the in-app explanation are available.

## Current verification

- Full offline suite: **330 passed, 49 integration tests deselected, 1 expected
  failure**, **86% coverage**. The later focused run for the final suggestion
  validation and documentation/example checks also passes (**14 tests**).
- Complete OA integration suite: **32 passed** on the disposable PostgreSQL and
  Gotenberg stack. This includes the new migration, CRUD permissions, shared-base
  visibility, counts, pagination, stemming, typo retrieval, long-document
  diversification, worker kill/lease recovery, queue concurrency and conversion.
- Web logic: **6 passed**. Full real-API browser suite: **24 passed**, at 375/768/1280
  in light and dark, including axe, no-overflow checks, controls, sign-in/out,
  saved-scope create/edit/delete and token create/revoke. Screenshots were inspected.
- Global mypy: **105 source files passed**; Ruff and web ESLint passed. The normal
  Next.js production build (Turbopack) passes in the isolated web workspace with
  its own dependency copy and complete standalone tracing. Compiler IPC required
  local-port permission and clearing the earlier failed build cache. The active
  development server was left running.
- Import-linter keeps the OA boundary and shared-model leaf contracts. Its CL
  boundary fails on private `config.settings` imports in `ai/cli.py`, `mail/oauth.py`,
  `notify/__init__.py` and `notify/jobs.py`. These CL-owned files were not changed.
- The docs link check now excludes ignored temporary/private trees, so QA preview
  artifacts cannot fail the public-repository check. All public links pass.
- Current trixie worker image builds from the source archive and passes real OCR
  as UID 1000 with a read-only root and network disabled: `pdfa=True`, PDF/A part 2,
  all expected German test words present. This is **not** real-corpus gate evidence.
- Ghostscript 10.5.1 warns about multi-character ToUnicode mappings in complex
  scripts. The German smoke passes; broader script fidelity remains unverified.
- macOS `make` is currently blocked by the machine's unaccepted Xcode licence;
  the exact Docker build/run steps from `ocr-smoke` were run directly.

## Next dependency

The selected archive implementation (OA-M3), document workflows and deployment
acceptance remain dependent on the measured OA-M1 backend decision.

## Architecture documentation (2026-11-04)

- Added the handwritten architecture illustration to [the architecture guide](../ARCHITECTURE.md).
  The separate clean system map is used by the Mr.D technical article; both mark incomplete
  archive work and the in-progress KB management API/UI, with retrieve/Ask HTTP APIs and MCP
  still planned.
- Source review corrected API-streamed chat, separate embedding clients, database recovery
  scope, the mail-token key and the limits of the privacy audit constraint.
- Documentation link test: **1 passed** on a clean mirror of public repository files. The
  working-copy run finds four broken links in ignored `tmp/qa/readme-preview` artifacts.
- Mr.D source and generated article/assets updated locally; build and static checks pass
  (**64 pages, 187 files**). No commit, push, deployment or live-provider/hardware acceptance
  is claimed by this documentation work.

## Archive tools (2026-11-04)

Plan: [archive tools](../shared/archive-tools.md). Core revision `0003_archive_tools`.

- Vault health check (CLI, weekly job, admin API and `/settings/storage`), custom fields
  (`/settings/fields`, merged into live extraction, reminders and Ask), saved views (`/views`
  and pinned sidebar links), near-duplicate pairs (`/duplicates`, scanned after embedding) and
  filtered ZIP/CSV export are implemented.
- Evidence: the shared scenarios pass on the network-free store (**8 passed**) and on real
  PostgreSQL (**6 passed**); the core migration downgrades to `0002` and re-applies cleanly.
  A browser pass on synthetic data covered each page at desktop and 375 px, the pinned link,
  a real export through the web proxy and the decision buttons.
- Pending, because document intake (OA-M3) is not built: no real document has been checked,
  deduplicated or exported yet; the near-duplicate thresholds are untuned on real data.

## Production readiness phases 3 and 4 (2026-11-04)

- Capture: installable public shell, EXIF-aware 2400px image preparation, rotation/order,
  combined photos, persistent IndexedDB uploads, account isolation, cross-tab leases,
  backoff and retained rejected files. Only the capture shell/static assets are cached.
  The bounded multipart API authenticates personal upload tokens, guards against an
  account switch, and calls the shared ingest contract. Scanner polling persists its
  stability ledger and keeps source files until the stored original matches its checksum.
- Operations: pinned production Compose, standalone web Dockerfile, non-root/read-only
  services, loopback-only ingress, mount/HTTPS guides, managed library hardlinks with
  crash recovery, quiesced database/vault/staging backups, nightly timer, backup evidence
  and warnings, recovery drills, byte comparison and an upgrade helper.
- Real disposable PostgreSQL: **4 passed** for release upgrade, scanner retention/rejection
  and library hardlinks. The v0.1.0 schema upgrades twice with metadata, facts, password
  hashes and token scopes preserved. A separate DB avoided the concurrently used core DB.
- Browser: **30 capture checks passed**, across 375/768/1280 in light/dark, covering axe,
  order/rotation/combining, offline reopening/reconnect, queue leases, account isolation
  and rejected-byte retention. Production assets are required for offline hydration; the
  dedicated capture configuration tests those. Screenshots were inspected.
- Real restic 0.18.1 backup/restore passed on synthetic files. Writers restarted; restored
  document bytes, metadata, ownership, facts and staged input matched. See the
  [verification record](../decisions/0003-operations-verification.md).
- Final network-free suite: **357 passed**, **59 integration tests deselected**,
  **1 expected failure**, **87.44% coverage**. Existing shell/control-height browser
  checks also pass (**12**).
- Final source production build, TypeScript/ESLint, web unit tests (**8**), Ruff, mypy,
  ShellCheck and documentation links pass. The updated worker image passes real German
  OCR as UID 1000 with a read-only root and network disabled (PDF/A-2, no missing words).
- Initial backend/web production images built and ran. The backend rebuilt after fixes;
  a final web image rebuild stalled resolving its pinned Docker base and was stopped.
  Final web source was built and checked locally instead. This is not a published image.
- `make` is blocked by the host's unaccepted Xcode licence; direct equivalent commands
  supplied the evidence. The macOS/Colima database check used UID-owned tmpfs; Linux
  bind-mount ownership and actual NAS behaviour remain unverified.
- Pending: integrate the separately built phase-1 core (the current checkout still has
  intake/document stubs), physical phone/scanner/NAS journeys, vault-only rebuild and
  host-loss drills, NAS share ACLs and three consecutive successful nightly backups.
  No production data, real provider/mailbox or release GO is claimed.

## Shared categories, AI progress and document groups (2026-11-05)

- Added public runtime JSON preferences through the existing settings table and a read-only document-job progress accessor. No database migration or new dependency is needed.
- Documents now supports complete previous-month/quarter shortcuts, category descendants and saving the current group to the sidebar. Date filters share the printed-date/upload-date fallback across document lists, search and saved views. Upload and metadata category pickers use enabled choices while preserving existing assignments.
- AI progress is visible in uploads, document lists, saved views and the existing intelligence detail panel. The detail panel is now mounted in the document screen. Corrected description-list markup and notice contrast found by axe during the new journeys.
- Evidence: **362 service tests passed**, **68 integration tests deselected**; **10 web unit tests**, **4 learning-example tests**, and **30 browser checks** passed. Browser checks cover 375/768/1280 in light/dark, axe, no overflow and shared control dimensions. ESLint, TypeScript, focused mypy and Ruff pass. The 40-case FakeModel classification gate passes for the oracle fixture; the deliberately noisy fixture fails as expected. Changed documentation has **118 valid relative links**.
- Both Docker images build. The local Colima API, both workers and web were rebuilt and restarted with the new images. HTTP health, served feature bundles and backend source hashes match this workspace. Existing mounts, seven documents and two users are preserved. A read-only live PostgreSQL check confirms the category loader, date grouping SQL and seven `needs_review` statuses.
- Pending: real-provider quality for newly chosen custom categories and target-hardware acceptance. Existing documents were not automatically reclassified. The full documentation checker still has the previously recorded unrelated worktree-cache link failures; changed documentation links pass.

## Archive dashboard and navigation, 0.10.0 (2026-12-12)

- Added search and upload shortcuts, seven local calendar days of additions, recent files, shared setup status, an illustrated sign-in screen and keyboard-accessible mobile navigation. The overview reuses document visibility and limits intake counts to the signed-in owner. No database migration is needed.
- Reproduced a stale session update during concurrent sign-out. The PostgreSQL regression test now observes a 401 after revocation. Fixed two plugin tests whose hard-coded reminder dates had passed and updated the filelock dependency after an audit finding.
- The combined service suite passed 723 tests at 89.09% coverage before the sign-out fix. After that change, all 577 offline tests and all 27 PostgreSQL authentication and archive tests passed, including the new regression. Both dependency audits, the production build, 10 web unit tests and 30 capture tests passed.
- All 96 browser tests and 24 production dashboard and shell checks passed at 375, 768 and 1280 pixels in light and dark modes. Separate runs resolved timeouts seen under concurrent test load without changing the assertions. Tests used a synthetic account, a local API and worker, and chart fixtures for consistent screenshots.
- Remaining acceptance work includes real-document OCR measurement, the 20,000-document search benchmark, physical phone capture, live provider and NAS backup/restore drills. The [v1 acceptance gate](../Developer-QA/reports/v1-acceptance.md) stays open.

## Optional authentication and document editing (2026-12-12)

- Core migration `0012_account_edits` adds nullable encrypted TOTP state, recovery code hashes and audit fields for undo. Sign-in remains password-only until the user completes enrollment. Management needs the current password and a signed-in browser. Enrollment and removal revoke other sessions. API tokens retain their scopes.
- A single audit entry now covers sharing, edits and prior lock state. Undo checks ownership, ordering, current values and holds under the document row lock. Notes follow document visibility, are included in vault rebuilds and are searchable locally. Search now honors the requested full-text or hybrid mode.
- The combined service suite passed 735 tests at 88.95% coverage with 8 separate system tests deselected. Five focused PostgreSQL checks also passed for photo OCR, recovery of notes on vault rebuild, holds, visibility and search. Inputs were synthetic. The local worker used Tesseract and Gotenberg. A live local Ollama check through the harness selected the expected invoice attachment with Qwen3 4B. BGE-M3 returned 1,024-dimensional embeddings.
- Production build, type and lint checks and 10 web unit tests passed. Of 96 production browser scenarios, 95 passed in the full run. One 375 px dark-mode upload timed out with the other suites running and passed separately with the same assertions. All six development control checks passed.
- WebKit rejected direct File writes to IndexedDB in the isolated browser. The queue now falls back to storing bytes with file metadata. All 40 capture checks passed using a synthetic local HTTP fixture, including iPhone WebKit and Android Chromium emulation. These checks cover reloading offline, retrying after reconnect, upload order and account isolation.
- Search on a disposable local PostgreSQL VM with 20,000 synthetic documents and 20,000 BGE-M3 title vectors used five queries repeated 20 times per mode after warm-up. Isolated p95 was 319.8 ms for full-text search and 333.0 ms for hybrid search. With browser and integration suites running concurrently, p95 was 443.1 ms and 517.2 ms respectively. Hybrid exceeded the 500 ms target under contention. Measurements cover the search service with live local query embeddings, excluding HTTP, rendering and full-document vector indexing.
- The previous real-device, target NAS, private OCR corpus and cloud-provider acceptance items remain open. No user archive was accessed or upgraded.

## Native mobile capture (2026-12-12)

- Separate Android and iPhone apps in [apps/mobile](../../apps/mobile/). They use the existing upload-only token contract, direct Wi-Fi and an app-specific LAN trust anchor. No change to the API, worker or PWA.
- The release APK targets API 37. Its signature verified and it installed on a clean Android 17 AOSP emulator. Virtual camera, high contrast, draft recovery after process restart, profile import, two-page reorder, PDF import and duplicate messaging were exercised. A temporary loopback HTTPS fixture verified synthetic credentials, private multipart intake, single-file requests and a combined two-page request. Wi-Fi off and a trusted issuer with an incorrect server IP both blocked upload.
- Java and Swift policy tests, Swift 6 macOS transport type-check, Swift source parsing and Xcode project plist validation passed. Nine focused documentation, intake, storage and image-combination checks passed.
- Xcode 27.2 built the Release simulator app after the VisionKit delegate conformance was isolated to the main actor. It launched on an iPhone 17 Pro simulator running iOS 26.3.1. The empty screen and a restored synthetic two-page draft were checked in light and dark appearances respectively. All four Swift sources also type-checked for arm64 iPhoneOS with the iOS 17 deployment target.
- The device archive stopped because Xcode has no development team selected. No valid signing identity or local provisioning profile was found. Signed IPA export, physical phones, Wi-Fi changes mid-transfer, real proxy and end-to-end vault acceptance remain pending.

## Native capture build 10001 (2026-12-12)

- The new [mobile receipt contract](../shared/contracts.md#native-capture-receipts) supersedes the first native upload flow. An upload-only token and a receipt bound to that token, owner, document, status and digest allow a fresh vault check without granting archive access. No extra migration is needed for receipts. This checkout also contains the separate account migration described above.
- Both platforms keep several offline drafts and a persistent foreground queue, support retry, show history and distinguish stored, quarantined and trashed duplicates. Clearing requires confirmation, a new stored result and matching local bytes. Optional features include device authentication, token-free pairing QR, document details and expected page count. Image quality, repeat-page hints and Android corner suggestions are heuristic.
- All 587 non-integration tests passed with loopback access for the local NAS fixture. One unrelated plugin test generated a blocked DNS warning. A separate disposable PostgreSQL test processed two synthetic pages with real OCR, verified ordered originals and the archive PDF, and confirmed the same stored document ID on repeat submission. The focused service cases cover receipt tampering, scope and owner isolation, missing and corrupt files, quarantine and trash. OpenAPI generation, web type checks, Java and Swift policy tests and the arm64 iPhoneOS type check passed.
- The signed Android 17 emulator upgrade retained a synthetic PDF from build 10000. A queued upload survived a force-stop. An HTTPS fixture changed a stored duplicate to trash at the final check. The app retained the file until a fresh stored response and explicit clearance. A generated public pairing QR round-tripped offline through ZXing. The Release simulator app launched on an iPhone 17 Pro simulator with light and dark views and a restored draft. A signed IPA remains blocked by missing team, identity and provisioning.
- The local image `docuhive-mobile:0.10.0-10001` exposed both routes in an isolated container. The running deployment was left unchanged and still needs an upgrade and LAN HTTPS setup. The Python license check passed. The root npm production-only checker found no workspace packages. A separate check covering 505 installed non-private packages, including every direct web runtime dependency, passed the AGPL filter.
- Physical Android and iPhone acceptance remains open. Test camera edges, warnings, QR, app lock, network permissions, Wi-Fi loss during upload, retry and duplicate handling through the actual proxy and vault with synthetic documents before relying on this build.

## Release 0.11.0 (2026-12-12)

- Regenerated the API schema and web types. The local non-integration suite passed 587 tests with one blocked DNS warning from the plugin test. The production web build, 10 web unit tests, lint, type checks and 40 capture scenarios passed.
- Native build 11001 passed Java and Swift policy tests. The signed Android APK verified with the expected version and checksum. The iPhone Release simulator build succeeded. The host has no valid Apple signing identity, so the iPhone client is distributed as source. Phone and NAS acceptance remain open.
- Refreshed the 90-second tour with synthetic documents, the quieter instrumental, release wording and 39 English subtitle cues. Decoding verified 2,700 frames at 30 fps, stereo audio and a selectable subtitle track.

## Mobile prototype build 11002 and local deployment (2026-12-12)

- Both native apps now support explicit HTTPS 8443 profiles while retaining the default 443 pairing and queue binding. The dedicated host listener restricts requests to the configured private interface, source subnet, two mobile paths and POST with a bearer header. It leaves the browser on loopback. The pairing QR contains no token.
- The release APK installed and launched on the Android 17 emulator with the previous signer. SwiftUI history initially displayed an empty list for four saved entries. Capturing the current entries when presenting the sheet fixed the simulator case. Android views were rendered by a separate network-disabled preview package. The iPhone simulator used the release app and test-triggered sheets with synthetic data. Device SDK type checks passed.
- A web build exhausted the shared Docker VM's memory. After cancelling it, moved the deployment to a dedicated VM. Both the original API and the other service affected by memory pressure recovered. Rehearsed the core and intelligence migrations in isolation. Verified storage and exact duplicates for a synthetic JPEG and PDF using the 0.11.0 stack over the actual host TLS listener, including invalid proof and revoked token rejection.
- Stopped the old deployment, verified the final private backup, restored it into the new deployment and compared document states, user, job, token and note counts. Verified all stored original checksums. Confirmed production authentication, live route restrictions and service health. The previous installation remains stopped for recovery. No test uploads were left in the live archive.
- Physical phone pairing, camera quality, biometrics, real Wi-Fi transitions and iPhone installation remain pending. No valid signing identity was available. Login startup is configured but a reboot has not been tested.

## Year in review (2026-12-16)

- Added a visibility-filtered annual archive report and a local presentation editor. Milestones require confirmation. The exported slides contain no source links or unselected suggestions.
- Local checks passed with 598 Python tests, 10 web unit tests, lint, type checks and the production build. The standard browser run passed 12 shell and 30 capture tests and skipped 96 account-dependent cases.
- The focused browser run passed six year-review scenarios with a synthetic session and fixture data at 375, 768 and 1280 pixels in light and dark modes. Checked accessibility, keyboard presentation, source exclusion and offline loading. Chromium printed the example as seven PDF pages. The PostgreSQL scenario is included for integration CI.
- Patch 0.12.1 packages the exact presenting pose with the web workspace after the separate system-test image failed to resolve the root-level asset. The brand parity check, docs links, type checks, lint and all six focused browser checks passed with the packaged artwork. The annual report integration test also passed against disposable PostgreSQL.

## Laptop storage queue (2026-12-18)

- A registered vault can be absent at development startup. Tagged uploads and incoming mail use persistent local staging. Vault writes check identity on the open directory and defer on disconnect, including during a copy. Upload shows when documents are queued locally.
- Tested missing, invalid and wrong vault markers, an interrupted copy and a write failure with synthetic files. The PostgreSQL restart test submitted an email-source file while the vault directory was disconnected, confirmed zero attempts spent, then used a fresh process to store and checksum the file after reconnection with one stored event. The test advanced the next retry time. A physical NAS outage and laptop sleep drill remain pending.
- Six authenticated upload status checks passed with synthetic responses across 375, 768 and 1280 pixels in light and dark. The production web build, 10 web unit tests, 12 standard UI checks, 30 capture checks and worker OCR smoke test passed. The standard UI run skipped 108 account-dependent cases. The focused run used an isolated login for 42 checks including Sources, upload states and control alignment.
- Final regression run passed 608 non-integration Python tests and 19 PostgreSQL integration tests for migration, ingestion and job handling. Ruff, mypy, ESLint, TypeScript and documentation links passed.

## Document organization and import recovery (2026-12-18)

- Added issuer and month views, scoped PDF excerpts, pending suggestions and verified original coverage. The inventory is optional and matched against the registered vault and original hashes.
- Passed 615 offline Python tests, Ruff, mypy, ESLint, TypeScript, 10 web unit tests and six synthetic invoice and backup browser checks with axe across three widths and two color schemes.
- An isolated worker preserved signed PDF bytes and extracted text. Four simultaneous synthetic triage requests completed through a local Ollama model. No schema change is required.

## Dated invoice lookup (2026-12-18)

- The invoice collection also identifies numbered invoice headings on receipts. It exposes the existing type and leaves confirmed fields untouched.
- Verified a cited amount through the streaming chat API with a synthetic receipt, a private document and a deleted document. Scoped and ambiguous lookups are covered separately.

## Live progress and repository overview (2026-12-18)

- Added scoped task counts and verified coverage to the dashboard. Sources distinguishes a finished scan from pending message checks. No schema change.
- Verified counts for private files, failed and deferred tasks, scoped import IDs and checksum coverage. Passed six focused browser checks in the development and production builds, including progress-bar accessibility and phone-width overflow. The full UI command passed 12 standard checks and 30 capture checks, with 120 account-dependent cases skipped. The README uses production screenshots with synthetic data.

## Voice, filing inbox and review refresh (2026-12-18)

- The shared missing-field filter covers documents, saved views and search. Tests cover permissions, corrected dates, source intersections and optional tags. No schema migration is required.
- The production Ask build recognized a generated question through a Chrome on-device speech pack, sent one text message, rendered the synthetic response with its citation and completed local speech synthesis. The test supplied an audio track and muted output. Physical microphone and speaker performance remain unverified.
- Passed 622 offline Python tests and 10 web unit tests. The standard UI command passed 12 checks and 30 capture checks, with 132 account-dependent cases skipped. Another 18 targeted runs on an isolated fixture covered Voice, Filing inbox and Year in review at three widths and two themes, including accessibility checks.

## Monthly reports and schedules (0.17)

Verified the archive query, owner-scoped chat deletion and scheduling controls with synthetic data.
The offline suite passed 634 Python and 10 web tests. Five PostgreSQL integration tests passed,
including dispatch after downtime and schedule removal with an analysis. The browser test passed
at 375, 768 and 1280 pixels in light and dark themes. Type and lint checks passed.
No live notification channel was used in these tests.

## Mail date controls (0.17.1)

Verified custom dates on an existing connection, same-day imports, overlap notice and calendar
presets in the synthetic mailbox. All 36 Sources browser checks passed across three sizes and
two themes. The 34 mail tests passed, including the IMAP midnight and partial-day boundaries.

## Responsive archive and dependency refresh (1.0.0)

The layout audit used 35 routes with synthetic content at 375, 768, 1024, 1280, 1440
and 1920 CSS pixels. Light and dark at the four smaller widths yielded 350 observations
in total, with no page overflow or uncaught browser errors. The mail setup endpoint
returned successfully with a connected synthetic account. The production web build,
lint, web unit tests and dependency audits passed on the updated lockfiles.
The authenticated suite passed 156 web tests and 30 capture tests. All seven new
recovery cases passed and every critical module cleared 95% coverage. The web
license check covers 79 production package entries. npm reported zero advisories
after a clean install including development dependencies. Android and Swift policy
tests passed in an export of the committed native sources.
The release workflow waits for checks on the actual main commit before publishing.
See the [manual checks register](../Developer-QA/manual-checks.md) for all eleven
outstanding checks. Browser simulations do not establish device or hardware acceptance.

## Mobile capture 1.0.1 (build 1000003)

The Java and Swift policy suites passed, including legacy profile handling and
explicit port selection. The Android package passed signature verification with
the published certificate. The Release build launched on an iPhone simulator.
A separate test build opened history with all four synthetic entries visible.
Hardware checks and signed iPhone distribution remain pending.

The proxy test used a temporary authority, a loopback listener and a synthetic
upstream. Both mobile POST routes succeeded. Four requests with an unsupported
method, missing authorization or unrelated paths returned 404. The upstream
received no browser cookies or CSRF header. The client received no Set-Cookie.
The backend suite passed 803 tests with 90.09% coverage on the isolated stack.
