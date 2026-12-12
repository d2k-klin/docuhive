import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Each viewport needs its own disposable account. Never retain enrollment material.
test.use({ trace: "off", screenshot: "off", video: "off" });

function authenticator(secret: string) {
  const bits = Array.from(secret, (c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((x) => parseInt(x, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  return String(
    (mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}

test("optional authenticator setup, recovery login and turn off", async ({
  page,
}, info) => {
  const prefix = process.env.DOCUHIVE_UI_FACTOR_PREFIX;
  const password = process.env.DOCUHIVE_UI_TEST_PASSWORD;
  test.skip(
    !prefix || !password,
    "Needs dedicated disposable accounts per project.",
  );
  async function login() {
    await page.goto("/login");
    await page.getByLabel("Username").fill(prefix + info.project.name);
    await page.getByLabel("Password", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
  }
  const main = page.getByRole("navigation", { name: "Main navigation" });
  const signOut = page.getByRole("button", { name: "Sign out", exact: true });
  await login();
  await expect(main).toBeVisible();
  await page.goto("/settings/account");
  await page.getByRole("button", { name: "Set up authenticator" }).click();
  await page.getByLabel("Confirm your password").fill(password!);
  await page.getByRole("button", { name: "Show setup code" }).click();
  await expect(
    page.getByRole("img", { name: "Authenticator setup QR code" }),
  ).toBeVisible();
  await page.getByText("Enter a key instead").click();
  const secret = await page.locator("details code").innerText();
  const recovery = await page.locator("ul.font-mono li").allTextContents();
  expect(recovery.length).toBe(8);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  expect(
    (await new AxeBuilder({ page }).analyze()).violations.map((v) => v.id),
  ).toEqual([]);
  await page
    .getByRole("checkbox", { name: "I saved my recovery codes" })
    .check();
  await page.getByLabel(/Enter the six-digit code/).fill(authenticator(secret));
  await page
    .getByRole("button", { name: "Enable two-factor authentication" })
    .click();
  await expect(page.getByText(/Recovery codes left: 8/)).toBeVisible();
  await signOut.click();
  await expect(page).toHaveURL(/login/);
  await login();
  await page.getByLabel("Authenticator or recovery code").fill(recovery[0]);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(main).toBeVisible();
  await page.goto("/settings/account");
  await expect(page.getByText(/Recovery codes left: 7/)).toBeVisible();
  await page
    .getByRole("button", { name: "Turn off two-factor authentication" })
    .click();
  await page.getByLabel("Confirm your password").fill(password!);
  await page.getByLabel("Authenticator or recovery code").fill(recovery[1]);
  await page.getByRole("button", { name: "Confirm turn off" }).click();
  await expect(page.getByText("Off · Optional")).toBeVisible();
  await signOut.click();
  await expect(page).toHaveURL(/login/);
  await login();
  await expect(main).toBeVisible();
});
