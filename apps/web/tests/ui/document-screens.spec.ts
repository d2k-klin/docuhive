import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("upload, documents, detail, search, quarantine, trash, vocabulary and settings", async ({
  page,
}) => {
  test.skip(
    !process.env.DOCUHIVE_UI_TEST_PASSWORD,
    "Requires a synthetic account in the isolated test API with a worker.",
  );
  // Allow the full 60-second storage wait plus navigation and accessibility scans.
  test.setTimeout(120_000);
  await page.goto("/login");
  await page
    .getByLabel("Username")
    .fill(process.env.DOCUHIVE_UI_TEST_USER || "oa_browser");
  await page
    .getByLabel("Password", { exact: true })
    .fill(process.env.DOCUHIVE_UI_TEST_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  const title = `Synthetic receipt ${Date.now()}`;
  await page.getByRole("link", { name: "Upload", exact: true }).first().click();
  await page.getByLabel("Category").selectOption("utilities/electricity");
  await page.getByLabel("Choose files to upload").setInputFiles({
    name: `${title}.txt`,
    mimeType: "text/plain",
    buffer: Buffer.from(`${title} from Stadtwerke Muster, total 84.20 EUR`),
  });
  await expect(page.getByText("Stored", { exact: true })).toBeVisible({
    timeout: 60_000,
  });

  await page.getByRole("link", { name: title }).click();
  await expect(
    page.getByRole("heading", { name: title, level: 1 }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByLabel("Sender").fill("Stadtwerke Muster");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("locked against the AI")).toBeVisible();

  await page.goto(`/search?q=${encodeURIComponent("Stadtwerke")}`);
  await expect(page.getByRole("link", { name: title })).toBeVisible();

  await page.getByRole("link", { name: title }).click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByText("Change undone.")).toBeVisible();
  await expect(
    page.getByText("Stadtwerke Muster", { exact: true }),
  ).toHaveCount(0);
  const marker = "ArchiveMemo" + Date.now();
  await page.getByLabel("New note").fill(marker);
  await page.getByRole("button", { name: "Add note" }).click();
  await expect(page.getByText(marker, { exact: true })).toBeVisible();
  await page.goto("/search?q=" + marker);
  await page.getByRole("link", { name: "Match in notes" }).click();
  await expect(page.getByText(marker, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit note" }).click();
  await page.getByLabel("Edit note").fill("Corrected note");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText("Corrected note", { exact: true })).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete note" }).click();
  await expect(page.getByText("No notes yet.")).toBeVisible();

  for (const [path, heading] of [
    ["/documents", "Documents"],
    ["/quarantine", "Quarantine"],
    ["/trash", "Trash"],
    ["/vocabulary", "Vocabulary"],
    ["/settings/account", "Settings"],
    ["/", "Your archive"],
  ]) {
    await page.goto(path);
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
});

test("upload distinguishes local queue, processing and storage", async ({
  page,
}) => {
  test.skip(
    !process.env.DOCUHIVE_UI_TEST_PASSWORD,
    "Requires the isolated API.",
  );
  const login = await page.request.post("/api/auth/login", {
    headers: { "X-DocuHive-CSRF": "1" },
    data: {
      username: process.env.DOCUHIVE_UI_TEST_USER || "oa_browser",
      password: process.env.DOCUHIVE_UI_TEST_PASSWORD,
    },
  });
  expect(login.ok()).toBeTruthy();
  const id = "01JCAAAAAAAAAAAAAAAAAAAAA0";
  let status = "staged";
  await page.route("**/api/upload?*", (route) =>
    route.fulfill({ status: 202, json: { document_id: id, status } }),
  );
  await page.route(`**/api/documents/${id}`, (route) =>
    route.fulfill({ json: { id, title: "Test receipt", status } }),
  );
  await page.goto("/upload");
  await page.getByLabel("Choose files to upload").setInputFiles({
    name: "Test receipt.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Synthetic receipt"),
  });
  await expect(page.getByText("Saved locally · queued for sync")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  status = "processing";
  await expect(page.getByText("Reading text…")).toBeVisible();
  status = "stored";
  await expect(page.getByText("Stored", { exact: true })).toBeVisible();
});
