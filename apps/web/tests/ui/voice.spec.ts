import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("voice turns use the text session and only local speech", async ({
  page,
}, info) => {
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
  await page.addInitScript(() => {
    const state = {
      available: "downloadable",
      starts: 0,
      reads: [] as string[],
      remoteOnly: false,
      aborts: 0,
      cancels: 0,
    };
    class Mic {
      static async available(opts: { processLocally: boolean }) {
        return opts.processLocally ? state.available : "unavailable";
      }
      static async install(opts: { processLocally: boolean }) {
        if (opts.processLocally) state.available = "available";
        return true;
      }
      processLocally = false;
      start() {
        if (!this.processLocally) throw Error("Non-local speech");
        state.starts++;
        Object.assign(window, { mic: this });
      }
      abort() {
        state.aborts++;
      }
    }
    const synthesis = {
      getVoices: () => [
        { lang: "en-US", localService: false },
        ...(state.remoteOnly ? [] : [{ lang: "en-US", localService: true }]),
      ],
      speak: (u: { text: string; voice: { localService: boolean } }) => {
        state.reads.push(u.voice.localService ? u.text : "REMOTE");
      },
      cancel: () => {
        state.cancels++;
      },
    };
    Object.defineProperty(window, "speechSynthesis", { value: synthesis });
    Object.assign(window, {
      state,
      SpeechRecognition: Mic,
      SpeechSynthesisUtterance: class {
        constructor(public text: string) {}
      },
    });
  });
  const session = { id: 71, local_only: true, filters: {}, route: null };
  const calls: string[] = [];
  await page.route("**/api/chat/sessions", (route) =>
    route.fulfill({
      json: route.request().method() === "POST" ? session : { items: [] },
    }),
  );
  await page.route("**/api/chat/routes", (route) =>
    route.fulfill({
      json: { items: [], local_only_forced: true, local_available: true },
    }),
  );
  await page.route("**/api/chat/sessions/71/messages", async (route) => {
    const body = route.request().postDataJSON();
    expect(Object.keys(body)).toEqual(["content"]);
    calls.push(body.content);
    const end =
      calls.length === 3
        ? ""
        : 'event: done\ndata: {"message_id":12,"local":true}\n\n';
    await route.fulfill({
      contentType: "text/event-stream",
      body:
        'event: token\ndata: {"text":"**Example** [doc:01JCAAAAAAAAAAAAAAAAAAAAA1]"}\n\n' +
        end,
    });
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const say = async (text: string, final = true) =>
    page.evaluate(
      ([transcript, isFinal]) => {
        const mic = (
          window as unknown as { mic: { onresult(e: unknown): void } }
        ).mic;
        mic.onresult({ results: [{ 0: { transcript }, isFinal }] });
      },
      [text, final],
    );
  const state = () =>
    page.evaluate(
      () =>
        (
          window as unknown as {
            state: {
              reads: string[];
              starts: number;
              aborts: number;
              cancels: number;
            };
          }
        ).state,
    );
  const draft = page.getByRole("textbox", { name: "Your question" });
  await page.goto("/ask");
  await expect(draft).toBeVisible();
  const viewport = page.viewportSize()!;
  const question = await draft.boundingBox();
  expect(question!.width).toBeGreaterThan(viewport.width < 640 ? 180 : 360);
  const title = await page
    .getByRole("heading", { name: "Ask", exact: true })
    .boundingBox();
  const main = await page.getByRole("main").boundingBox();
  expect(title!.x - main!.x).toBe(viewport.width < 768 ? 16 : 24);
  await button("Voice chat").click();
  await button("Talk").click();
  await button("Download language").click();
  expect((await state()).starts).toBe(0);
  await button("Talk").click();
  await expect(page.getByText("Listening…")).toBeVisible();
  await say("Interim", false);
  expect(calls).toEqual([]);
  await page.keyboard.press("Escape");
  await say("late result");
  expect(calls).toEqual([]);
  await button("Talk").click();
  await expect(page.getByText("Listening…")).toBeVisible();
  await say("Show the invoice");
  await expect(button("Stop reading")).toBeVisible();
  expect((await state()).reads).toEqual(["Example"]);
  expect(calls).toEqual(["Show the invoice"]);
  await expect(
    page.getByRole("link", { name: "Document", exact: true }),
  ).toBeVisible();
  await button("Stop reading").click();
  expect((await state()).cancels).toBe(1);
  await draft.fill("Existing");
  await expect(button("Talk")).toBeDisabled();
  await button("Dictate").click();
  await expect(page.getByText("Listening…")).toBeVisible();
  await say("question");
  await expect(draft).toHaveValue("Existing question");
  expect(calls).toHaveLength(1);
  await draft.press("Enter");
  await expect(page.getByRole("button", { name: "Read aloud" })).toHaveCount(2);
  expect((await state()).reads).toEqual(["Example"]);
  await page.screenshot({ path: info.outputPath("voice.png"), fullPage: true });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth > innerWidth,
    ),
  ).toBe(false);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await button("Talk").click();
  await expect(page.getByText("Listening…")).toBeVisible();
  await say("Another question");
  await expect(
    page.getByText("Stopped before the answer was finished."),
  ).toBeVisible();
  expect((await state()).reads).toEqual(["Example"]);
  await button("Talk").click();
  await expect(page.getByText("Listening…")).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { mic: { onerror(e: unknown): void } }).mic.onerror({
      error: "not-allowed",
    }),
  );
  await expect(page.getByText(/Microphone unavailable/)).toBeVisible();
  await page.evaluate(() =>
    Object.assign((window as unknown as { state: object }).state, {
      available: "unavailable",
      remoteOnly: true,
    }),
  );
  await page.getByRole("button", { name: "Read aloud" }).first().click();
  await expect(page.getByText(/No local voice/)).toBeVisible();
  await button("Talk").click();
  await expect(page.getByText(/On-device speech is unavailable/)).toBeVisible();
  await expect(draft).toBeEditable();
  expect((await state()).reads).toEqual(["Example"]);
});
