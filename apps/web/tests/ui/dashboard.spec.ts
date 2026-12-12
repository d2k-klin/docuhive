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
  await expect(page.getByRole("progressbar")).toBeVisible();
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
