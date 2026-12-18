# `apps/web/tests/ui`

**Overview.** Playwright checks for the shell, the sign-in flow and the control-height rule from the design system.

## What's here

| Path | What it is |
| --- | --- |
| [`schedules.spec.ts`](schedules.spec.ts) | Chat deletion and report and reminder scheduling |
| [`archive-tools.spec.ts`](archive-tools.spec.ts) | Saved view create, pin and delete, plus the custom fields and duplicates pages, with responsive and accessibility checks |
| [`auth-flow.spec.ts`](auth-flow.spec.ts) | Sign-in and sign-out flow |
| [`dashboard.spec.ts`](dashboard.spec.ts) | Activity chart, recent files, setup, retry, keyboard navigation and search |
| [`navigation.ts`](navigation.ts) | Opens the compact menu when a journey needs a navigation link |
| [`controls.spec.ts`](controls.spec.ts) | Every control has the same height |
| [`knowledge.spec.ts`](knowledge.spec.ts) | Real saved-scope CRUD and token lifecycle, with responsive and accessibility checks |
| [`shell.spec.ts`](shell.spec.ts) | The app shell renders and navigates |
| [`voice.spec.ts`](voice.spec.ts) | Simulated local recognition, automatic replies, dictation, cancellation and unavailable voices |
| [`year-review.spec.ts`](year-review.spec.ts) | Source review, slide navigation and offline export privacy |
| [`two-factor.spec.ts`](two-factor.spec.ts) | Optional authenticator and recovery journey. Requires disposable accounts named with `DOCUHIVE_UI_FACTOR_PREFIX` followed by the project name, each using `DOCUHIVE_UI_TEST_PASSWORD`. Tracing is disabled. |

## Extending

Add new controls to `/dev/ui` so `controls.spec.ts` covers them.

`sources.spec.ts` checks provider sign-in, app-password login failures and retries, explicit history imports, custom servers, missing setup, accessibility and responsive layout. It uses synthetic source responses and requires the same isolated test login as the other authenticated journeys.

`organisation.spec.ts` covers shared category selection and custom categories, Finance month/quarter groups and saved views, and queued/running/review/applied AI status with synthetic responses, accessibility and responsive screenshots.
