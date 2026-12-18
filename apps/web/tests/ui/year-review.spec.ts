import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("year review keeps source documents and unconfirmed moments out of the slides", async ({
  page,
}, info) => {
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
  let fail = true;
  let undated = 0;
  await page.route("**/api/documents/year-in-review?*", (route) => {
    if (fail) {
      return route.fulfill({ status: 503 });
    }
    const year = Number(
      new URL(route.request().url()).searchParams.get("year"),
    );
    const empty = year === 1998;
    const source = {
      id: "private-source",
      title: "Sensitive contract " + "x".repeat(90),
      day: `${year}-06-01`,
    };
    return route.fulfill({
      json: {
        year,
        through: `${year}-12-16`,
        monthly: empty
          ? Array(12).fill(0)
          : [1, 2, 4, 0, 4, 12, 5, 8, 2, 3, 7, 0],
        previous: 33,
        undated: empty ? 0 : undated,
        pages: empty ? 0 : 120,
        counted: empty ? 0 : 48,
        categories: empty ? 0 : 7,
        suggestions: empty
          ? {}
          : {
              home: [source],
              loan: [{ ...source, id: "loan" }],
              car: [{ ...source, id: "car" }],
            },
      },
    });
  });
  await page.goto("/year-in-review");
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  fail = false;
  await retry.click();
  await expect(page.getByText("Slide 1 of 4").first()).toBeVisible();
  await page.getByRole("checkbox", { name: "Bought a home" }).check();
  await page
    .getByLabel("Slide wording for Bought a home")
    .fill("Bought our first apartment");
  const notes = page.getByLabel("Your highlights");
  await notes.fill("a".repeat(81));
  await expect(
    page.getByRole("button", { name: "Download slides" }),
  ).toBeDisabled();
  await notes.fill("Moved in together\nCelebrated with the whole family");
  undated = 2;
  const refresh = page.getByRole("button", { name: "Refresh review" });
  fail = true;
  await refresh.click();
  await expect(page.getByText(/last successful version/)).toBeVisible();
  fail = false;
  await refresh.click();
  await expect(
    page.getByRole("link", { name: /Review missing dates/ }),
  ).toHaveAttribute("href", "/documents?missing=date");
  await expect(notes).toHaveValue(
    "Moved in together\nCelebrated with the whole family",
  );
  await expect(page.locator("main img")).toHaveCount(0);
  await page.getByLabel("Include Mr.D").click();
  await expect(page.locator("main img").first()).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Sensitive contract/ }).first(),
  ).toHaveAttribute("href", "/documents/private-source");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  await page.screenshot({
    path: info.outputPath("review.png"),
    fullPage: true,
  });
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.getByRole("button", { name: "Present", exact: true }).click();
  const player = page.getByRole("dialog");
  await page.keyboard.press("ArrowRight");
  await expect(player.getByText("Slide 2 of 7")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(player.getByText("June in focus")).toBeVisible();
  await page.keyboard.press("ArrowRight");
  await expect(player.getByText("Bought our first apartment")).toBeVisible();
  await page.keyboard.press("Escape");
  const result = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download slides" }).click();
  const file = info.outputPath("review.html");
  await (await result).saveAs(file);
  const html = await readFile(file, "utf8");
  expect(html).not.toMatch(
    /Sensitive contract|private-source|\/documents\/|Paid off a loan|Bought a car|<script/i,
  );
  expect(html).toContain("Moved in together");
  await page.getByRole("combobox", { name: "Year" }).selectOption("1998");
  await expect(
    page.getByText(/No stored documents for this year/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Present", exact: true }),
  ).toBeDisabled();
  await expect(notes).toHaveValue("");
  await page.context().setOffline(true);
  await page.goto(pathToFileURL(file).href);
  await expect(page.locator("article")).toHaveCount(7);
  expect(
    await page
      .locator("img")
      .first()
      .evaluate((img) => (img as HTMLImageElement).naturalWidth),
  ).toBeGreaterThan(0);
  await expect(page.getByText("Bought our first apartment")).toBeVisible();
});
