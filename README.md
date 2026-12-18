<a href="https://mr-d.dev"><img src="assets/brand/mr-d-art-9@2x.webp" alt="Mr. D holding a document checklist" align="right" width="170"></a>

# ⬡ DocuHive

> Point DocuHive at your inbox and scanner, and get a searchable archive on your own storage, with no folder wrangling.

[![Latest release](https://img.shields.io/github/v/release/d2k-klin/docuhive?label=release&color=365bdb)](https://github.com/d2k-klin/docuhive/releases/latest)
[![CI](https://github.com/d2k-klin/docuhive/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/d2k-klin/docuhive/actions/workflows/ci.yml)
[![Apache 2.0](https://img.shields.io/badge/license-Apache_2.0-536588)](LICENSE)
[![Runs locally](https://img.shields.io/badge/runs-locally-27785c)](docs/setup/ai-providers.md)
[![Production ready](https://img.shields.io/badge/status-production--ready-27785c)](#project-status)

**[Install on a home server](docs/setup/installation.md)** · **[Try it locally](#quick-start)** · **[Watch the 90-second tour](https://github.com/d2k-klin/docuhive/raw/main/docs/video.mp4)** · **[Docs](docs/README.md)**

<br clear="right">

![Illustrated example of DocuHive finding a July electricity bill, reporting its €84.20 total and citing the original PDF.](assets/invoice-lookup.svg)

## What DocuHive does

1. **Capture** PDFs, phone scans, scanner folders and attachments from Gmail, Outlook or IMAP. Set a size limit for each mailbox and skip email artwork.
2. **Read** scanned pages with OCR. DocuHive keeps the original files unchanged, including signed PDFs.
3. **Sort** invoices by issuer or month. Filter by tag, check suggested dates and amounts, and correct details in Review.
4. **Keep** your archive on a disk or NAS. If the vault disconnects, new files wait locally. See which originals match a verified backup.
5. **Find and ask** questions about your documents. Open a citation to check the source. DocuHive calculates totals from recorded amounts, separately for each currency.
6. **Remember** due dates, renewals and cancellation deadlines with notifications or a calendar feed.

Keyword search works without an AI provider. For AI features, [run a model locally or configure cloud access](docs/setup/ai-providers.md). Restricted documents stay on the local route.

## A look inside

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/dashboard-dark.png">
  <img src="assets/screenshots/dashboard-light.png" alt="DocuHive dashboard with live progress for email, OCR, sorting, extraction, search and backups, followed by recent files and a weekly activity chart." width="1280">
</picture>

*The dashboard uses fictional documents. Mail totals grow as the scan finds more messages. The backup bar shows the last verified snapshot.*

<details>
<summary><strong>See Ask and the AI settings</strong></summary>

### Ask your archive

Type your question or [use your voice](docs/user-guide.md#voice-in-ask). Narrow the search to a category, choose a model or keep a question local.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/ask-dark.png">
  <img src="assets/screenshots/ask-light.png" alt="Ask with suggested questions, category filters and the local-only switch." width="1280">
</picture>

### Choose where AI runs

![AI settings with provider selection, routing by task and sample usage counts.](assets/screenshots/ai-settings-dark.png)

[How we captured these screens with synthetic data](assets/screenshots/README.md)

</details>

Follow a fictional insurance letter from scan to reminder in the [video tour](docs/video.mp4) · [English captions](docs/video.vtt) · [Try the example](docs/user-guide.md#try-the-renewal-example)

## Quick start

For a development copy with sample files, install Python 3.12, [uv](https://docs.astral.sh/uv/), Node.js 22.12+, Docker Compose, Make and Gitleaks. Connect your intended storage before the first start.

```sh
git clone https://github.com/d2k-klin/docuhive.git
cd docuhive
make setup
docker compose -f deploy/compose.dev.yml up -d --wait
make db-upgrade
uv run docuhive user create admin --admin
make dev
```

Open [localhost:3000](http://localhost:3000), sign in as `admin` and follow the dashboard checklist. See [development setup](docs/setup/development.md) for OCR dependencies.

**Keeping real documents?** Use the [production installation guide](docs/setup/installation.md) and [test a restore](docs/setup/operations.md#nightly-backups) on your own host.

## Documentation

| I want to… | Start here |
| --- | --- |
| Set up a home archive | [Installation](docs/setup/installation.md) · [Local network](docs/setup/local-network.md) · [Remote access](docs/setup/remote-access.md) |
| Capture paperwork | [Email accounts](docs/setup/mail-accounts.md) · [Phone and scanner](docs/setup/mobile.md) · [Native apps](apps/mobile/README.md) |
| Use the archive | [User guide](docs/user-guide.md) · [Features](docs/FEATURES.md) · [Reminders](docs/setup/notifications.md) |
| Manage storage and privacy | [AI settings](docs/setup/ai-providers.md) · [Backups](docs/setup/operations.md) · [Upgrades](docs/setup/operations.md#upgrade-and-roll-back) |
| Extend DocuHive | [Architecture](docs/ARCHITECTURE.md) · [Example plugins](plugins-example/README.md) · [Build a plugin](plugins-example/BUILDING.md) |

**[All documentation](docs/README.md)** · [Changelog](CHANGELOG.md) · [Latest release](https://github.com/d2k-klin/docuhive/releases/latest)

## What you'll learn

Trace an answer from [hybrid search](docs/learn/09-hybrid-search.md) to a [Strands agent](services/docuhive/src/docuhive/agents/README.md). Explore how the [AI harness](docs/learn/05-privacy-routing.md) routes private data, how [background jobs](docs/learn/12-pipelines-and-jobs.md) retry, and how [evals](evals/README.md) check extraction quality.

[Learning path](docs/learn/README.md) · [Runnable examples](examples/learn/README.md)

## Project status

DocuHive is [production-ready for self-hosting](docs/decisions/0005-production-status.md). Check these parts of your setup before relying on them.

| Area | What to verify |
| --- | --- |
| Document quality | Try scans in your own languages. The [OCR tests](docs/decisions/0001-ocr-gate.md) use synthetic files. Check AI suggestions before automating. |
| Access and capture | Follow the [security checklist](docs/security-checklist.md). Test your own phone and scanner. Native apps have been exercised on an emulator and simulator. |
| Recovery | Verify your storage mount, scheduled backups and a restore on your hardware. |

## Contributing

Start with the [contributor guide](CONTRIBUTING.md) and [project conventions](.agents/skills/README.md). Use fictional documents in issues and tests. [Report vulnerabilities privately](SECURITY.md).

## License

The code is licensed under [Apache 2.0](LICENSE). See [third-party licenses](THIRD_PARTY.md) and the [separate terms for the Mr. D name and artwork](assets/brand/LICENSE.md).

---

Created by **[Mr. D](https://mr-d.dev)** · [ReelHive](https://github.com/d2k-klin/reelhive) · [SentryHive](https://github.com/d2k-klin/sentryhive) · [CostHive](https://github.com/d2k-klin/costhive)
