import { openNavigation } from "./navigation";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("saved views, custom fields, duplicates and storage health pages", async ({
  page,
}, testInfo) => {
  test.skip(
    !process.env.DOCUHIVE_UI_TEST_PASSWORD,
    "Requires a synthetic account in the isolated test API.",
  );
  const name = `QA view ${testInfo.project.name} ${Date.now()}`;
  await page.goto("/login");
  await page
    .getByLabel("Username")
    .fill(process.env.DOCUHIVE_UI_TEST_USER || "oa_browser");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.DOCUHIVE_UI_TEST_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  await openNavigation(page);
  await page.getByRole("link", { name: "Saved views", exact: true }).click();
  await page.getByRole("button", { name: "Create view", exact: true }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Electricity", { exact: true }).check();
  await page.getByRole("button", { name: "Save view", exact: true }).click();
  await openNavigation(page);
  const pinned = page
    .getByRole("navigation", { name: "Pinned views" })
    .getByRole("link", { name, exact: true });
  await expect(pinned).toBeVisible();
  await pinned.click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  for (const [link, heading] of [
    ["Custom fields", "Custom fields"],
    ["Duplicates", "Possible duplicates"],
  ]) {
    await openNavigation(page);
    await page.getByRole("link", { name: link, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: heading, level: 1 }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth > innerWidth,
      ),
    ).toBe(false);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  }

  await openNavigation(page);
  await page.getByRole("link", { name: "Saved views", exact: true }).click();
  await page
    .getByRole("button", { name: `Delete ${name}`, exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm delete", exact: true })
    .click();
  await expect(pinned).toHaveCount(0);
});

test("issuer groups, month filters and verified original coverage", async ({
  page,
}) => {
  test.skip(
    !process.env.DOCUHIVE_UI_TEST_PASSWORD,
    "Requires a synthetic account",
  );
  await page.route("**/api/documents/organized?*", async (route) => {
    const params = new URL(route.request().url()).searchParams;
    const items = [true, false]
      .map((covered, i) => ({
        id: String(i),
        title: covered ? "Power bill" : "Maintenance invoice",
        issuer: "Example Power",
        day: "2026-03-10",
        upload_date: false,
        document_type: "invoice",
        tags: ["utilities"],
        suggested: ["tags"],
        backed_up: covered,
        excerpt: "Electricity for March",
      }))
      .filter((item) => params.get("storage") !== "local" || !item.backed_up);
    await route.fulfill({
      json: {
        items,
        total: items.length,
        issuers: ["Example Power"],
        months: ["2026-03"],
        tags: ["utilities"],
        target: "WD",
        verified_at: "2026-03-11T12:00:00Z",
      },
    });
  });
  await page.goto("/login?next=%2Fdocuments");
  await page
    .getByLabel("Username")
    .fill(process.env.DOCUHIVE_UI_TEST_USER || "oa_browser");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.DOCUHIVE_UI_TEST_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("button", { name: "Invoices", exact: true }).click();
  const panel = page.getByRole("region", { name: "Organized documents" });
  await expect(
    panel.getByRole("heading", { name: "Example Power" }),
  ).toBeVisible();
  await expect(
    panel.getByText("Local + WD", { exact: true }).last(),
  ).toBeVisible();
  await panel.getByLabel("Group by").selectOption("month");
  await expect(
    panel.getByRole("heading", { name: "March 2026" }),
  ).toBeVisible();
  await panel.getByLabel("Month", { exact: true }).selectOption("2026-03");
  await panel.getByLabel("Backup", { exact: true }).selectOption("local");
  await expect(
    panel.getByRole("link", { name: "Maintenance invoice" }),
  ).toBeVisible();
  await expect(panel.getByRole("link", { name: "Power bill" })).toHaveCount(0);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  expect(
    (
      await new AxeBuilder({ page })
        .include("section[aria-label='Organized documents']")
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.getByRole("button", { name: "PDFs", exact: true }).click();
  await expect(panel.getByText("Electricity for March").first()).toBeVisible();
});
