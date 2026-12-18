import { expect, test } from "@playwright/test";

test("chat deletion and scheduling reports and reminders", async ({ page }) => {
  test.skip(
    !process.env.DOCUHIVE_UI_TEST_PASSWORD,
    "Requires the isolated test API",
  );
  const login = await page.request.post("/api/auth/login", {
    headers: { "X-DocuHive-CSRF": "1" },
    data: {
      username: process.env.DOCUHIVE_UI_TEST_USER || "oa_browser",
      password: process.env.DOCUHIVE_UI_TEST_PASSWORD,
    },
  });
  expect(login.ok()).toBeTruthy();
  let present = true;
  await page.route("**/api/chat/sessions", (route) =>
    route.fulfill({
      json: {
        items: present
          ? [{ id: 7, title: "Work", filters: {}, local_only: true }]
          : [],
      },
    }),
  );
  await page.route("**/api/chat/sessions/7", (route) => {
    expect(route.request().method()).toBe("DELETE");
    present = false;
    return route.fulfill({ json: { ok: true } });
  });
  await page.route("**/api/chat/routes", (route) =>
    route.fulfill({
      json: { items: [], local_only_forced: true, local_available: true },
    }),
  );
  await page.goto("/ask");
  const trash = page.getByRole("button", { name: "Delete chat Work" });
  page.once("dialog", (d) => d.dismiss());
  await trash.click();
  await expect(trash).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await trash.click();
  await expect(trash).toHaveCount(0);
  expect(present).toBe(false);

  await page.route("**/api/analyses", (route) =>
    route.fulfill({
      json: {
        items: [
          { id: 2, name: "Budget", prompt: "Monthly expenses", filters: {} },
        ],
      },
    }),
  );
  for (const url of ["**/api/analyses/templates", "**/api/reminders"]) {
    await page.route(url, (route) => route.fulfill({ json: { items: [] } }));
  }
  let items: Record<string, unknown>[] = [];
  await page.route("**/api/chat/schedules", (route) => {
    if (route.request().method() === "POST") {
      const data = route.request().postDataJSON();
      items = [{ ...data, id: 4, next_at: "2035-02-01T10:00:00Z" }];
      return route.fulfill({ json: items[0] });
    }
    return route.fulfill({ json: { items } });
  });
  await page.route("**/api/chat/schedules/4", (route) => {
    expect(route.request().method()).toBe("DELETE");
    items = [];
    return route.fulfill({ json: { ok: true } });
  });
  for (const report of [false, true]) {
    await page.goto(report ? "/analyses" : "/reminders");
    const action = page.getByRole("button", {
      name: report ? "Schedule report" : "Schedule reminder",
    });
    await action.click();
    if (!report) await page.locator("input[name=label]").fill("Renew pass");
    await page.locator("input[name=start_local]").fill("2035-02-01T11:00");
    await page.locator("select[name=frequency]").selectOption("monthly");
    await action.click();
    await expect(page.getByText("Next run", { exact: false })).toBeVisible();
    expect(items[0]).toMatchObject({
      analysis_id: report ? 2 : null,
      frequency: "monthly",
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      ),
    ).toBeTruthy();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: /Cancel schedule for/ }).click();
    await expect(page.getByText("Next run", { exact: false })).toHaveCount(0);
  }
});
