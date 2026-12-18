import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { openNavigation } from "./navigation";

test.beforeEach(async ({ page }) => {
  test.skip(
    !process.env.DOCUHIVE_UI_TEST_PASSWORD,
    "Requires a synthetic account in the isolated API.",
  );
  const login = await page.request.post("/api/auth/login", {
    headers: { "X-DocuHive-CSRF": "1" },
    data: {
      username: process.env.DOCUHIVE_UI_TEST_USER || "oa_browser",
      password: process.env.DOCUHIVE_UI_TEST_PASSWORD,
    },
  });
  expect(login.ok()).toBeTruthy();
});

test("archive activity, recent links, setup and compact navigation", async ({
  page,
}, info) => {
  const title = "Electricity statement";
  const recent = [
    title,
    "Home insurance renewal",
    "Train ticket",
    "Warranty certificate",
  ].map((name, i) => ({
    id: "01JCAAAAAAAAAAAAAAAAAAAAA" + i,
    title: name,
    correspondent: [
      "Example utility",
      "Example insurance",
      "Railway",
      "Example appliances",
    ][i],
    added_at: `2026-12-${String(12 - i).padStart(2, "0")}T10:00:00Z`,
  }));
  await page.route("**/api/documents/overview?*", (route) =>
    route.fulfill({
      json: {
        stored: 1247,
        processing: 2,
        quarantined: 1,
        daily: [3, 7, 2, 0, 8, 4, 6].map((count, i) => ({
          day: `2026-12-${String(6 + i).padStart(2, "0")}`,
          count,
        })),
        recent,
      },
    }),
  );
  await page.goto("/");
  await expect(page.getByText("30 added in the last 7 days")).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Quarantine 1/ }),
  ).toHaveAttribute("href", "/quarantine");
  await expect(
    page.getByRole("link", { name: new RegExp(title) }),
  ).toHaveAttribute("href", "/documents/" + recent[0].id);
  await expect(
    page.getByRole("progressbar", { name: "Required setup steps" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Check backups" })).toBeVisible();
  await expect(page.getByText("No upcoming deadlines.")).toBeVisible();
  await page.screenshot({
    path: info.outputPath("dashboard.png"),
    fullPage: true,
  });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "All checks" }).click();
  await expect(
    page.getByText("Document categories", { exact: false }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Show less" }).click();
  const compact = page.getByRole("button", { name: "Open menu" });
  if (page.viewportSize()!.width < 1024) await expect(compact).toBeVisible();
  else await expect(compact).toBeHidden();
  await openNavigation(page);
  await expect(page.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const close = page.getByRole("button", { name: "Close menu" });
  if (await close.isVisible()) {
    await close.press("Escape");
    await expect(page.getByRole("button", { name: "Open menu" })).toBeFocused();
  }
  await page.getByRole("searchbox").fill("electricity & gas");
  await page.getByRole("searchbox").press("Enter");
  await expect(page).toHaveURL(/\/search\?q=electricity\+%26\+gas/);
  await openNavigation(page);
  await expect(
    page.getByRole("link", { name: "Search", exact: true }),
  ).toHaveAttribute("aria-current", "page");
});

test("overview retries without presenting a failed request as an empty archive", async ({
  page,
}) => {
  let failed = true;
  await page.route("**/api/documents/overview?*", (route) =>
    failed
      ? route.fulfill({ status: 503 })
      : route.fulfill({
          json: {
            stored: 0,
            processing: 0,
            quarantined: 0,
            recent: [],
            daily: [],
          },
        }),
  );
  await page.goto("/");
  const alert = page.getByRole("alert").filter({ hasText: "archive overview" });
  await expect(alert).toBeVisible();
  await expect(page.getByText("No stored documents yet.")).toHaveCount(0);
  failed = false;
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("No stored documents yet.")).toBeVisible();
  await page.getByRole("link", { name: "Choose a file" }).click();
  await expect(page).toHaveURL(/\/upload$/);
});

test("failed setup checks keep known warnings visible and never claim completion", async ({
  page,
}) => {
  let failed = true;
  await page.route("**/api/ai/setup-status", (route) =>
    failed ? route.fulfill({ status: 503 }) : route.fulfill({ json: [] }),
  );
  await page.goto("/");
  const alert = page.getByRole("alert").filter({ hasText: "setup checks" });
  await expect(alert).toBeVisible();
  await expect(page.getByText("Everything required is done.")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Check backups" })).toBeVisible();
  failed = false;
  await alert.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Everything required is done.")).toBeVisible();
});

test("live progress distinguishes checked messages, queued tasks and verified copies", async ({
  page,
}, info) => {
  const mail = {
    id: 1,
    account_id: 1,
    provider: "gmail",
    status: "running",
    date_from: "2026-01-01",
    date_to: "2026-07-31",
    scanned: 600,
    candidates: 500,
    imported: 42,
    duplicates: 1,
    errors: 0,
    work: { done: 375, pending: 124, running: 1 },
  };
  const sources = {
    items: [
      {
        id: 1,
        provider: "gmail",
        status: "active",
        address: "sample@example.org",
        attachment_under_mb: 5,
      },
    ],
  };
  const recent = [
    "July electricity bill",
    "Home insurance renewal",
    "Bicycle warranty",
    "Rail ticket",
  ].map((title, i) => ({
    id: "01JCAAAAAAAAAAAAAAAAAAAAA" + i,
    title,
    correspondent: [
      "Example Power",
      "Home Insurance",
      "Example Bikes",
      "Regional Rail",
    ][i],
    added_at: "2026-07-31T10:00:00Z",
  }));
  const stage = (
    kind: string,
    finished: number,
    running: number,
    queued: number,
  ) => ({ kind, finished, running, queued, failed: 0, waiting: 0 });
  await page.route("**/api/documents/activity", (r) =>
    r.fulfill({
      json: {
        stages: [
          stage("ingest.process", 40, 1, 1),
          stage("ai.classify", 28, 2, 10),
          stage("ai.extract", 12, 1, 15),
          stage("index.embed", 10, 0, 2),
        ],
        target: "NAS",
        stored: 128,
        covered: 96,
        verified_at: "2026-07-31T08:00:00Z",
      },
    }),
  );
  await page.route("**/api/sources/backfills", (r) =>
    r.fulfill({ json: { items: [mail] } }),
  );
  await page.route("**/api/sources/accounts", (r) =>
    r.fulfill({ json: sources }),
  );
  await page.route("**/api/sources/messages?*", (r) =>
    r.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/*/setup-status", (r) =>
    r.fulfill({
      json: [
        {
          id: "vault",
          area: "vault",
          label: "Storage",
          status: "ok",
          required: true,
          message: "Ready",
        },
      ],
    }),
  );
  await page.route("**/api/reminders", (r) =>
    r.fulfill({ json: { items: [] } }),
  );
  await page.route("**/api/review/count", (r) =>
    r.fulfill({ json: { pending: 5 } }),
  );
  await page.route("**/api/documents/overview?*", (r) =>
    r.fulfill({
      json: {
        stored: 128,
        processing: 2,
        quarantined: 0,
        recent,
        daily: [3, 7, 2, 5, 8, 4, 6].map((count, i) => ({
          day: "2026-07-" + (25 + i),
          count,
        })),
      },
    }),
  );
  await page.goto("/");
  const progress = page.getByRole("progressbar", { name: /Gmail/ });
  await expect(progress).toHaveAttribute("aria-valuemax", "500");
  await expect(progress).toHaveAttribute("aria-valuenow", "375");
  await expect(
    page.getByRole("progressbar", { name: "Extracting details" }),
  ).toHaveAttribute("aria-valuemax", "28");
  await expect(page.getByText(/32 local only/)).toBeVisible();
  await expect(page.getByText(/Scanning in batches/)).toBeVisible();
  await expect(page.getByText("July electricity bill")).toBeVisible();
  await page.screenshot({ path: info.outputPath("activity.png") });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  expect(
    (await new AxeBuilder({ page }).include('[role="progressbar"]').analyze())
      .violations,
  ).toEqual([]);
  mail.status = "done";
  await page.goto("/sources");
  await expect(
    page.getByText("Finishing checks", { exact: true }),
  ).toBeVisible();
  await expect(progress).toHaveAttribute("aria-valuenow", "375");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
});
