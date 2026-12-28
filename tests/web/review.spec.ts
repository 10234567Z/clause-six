import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

async function saveReport(page: Page) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save report" }).click();
  const download = await pending;
  const path = await download.path();
  const report = JSON.parse(await readFile(path, "utf8"));
  const output = execFileSync(process.execPath, ["scripts/check-report.ts", path], {
    encoding: "utf8",
  });
  expect(output).toContain(`Reproduced amount test: ${report.result.status}`);
  return report;
}

test("inspect the real disagreement and keep checked figures distinct from recorded and live reads", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("link", { name: "See Patram’s missed zero" }).click();
  const record = page.getByRole("region", { name: "A missing zero on page 3." });
  await expect(record).toBeInViewport();
  const active = record.getByLabel("Recorded field");
  await expect(active).toHaveValue("january-three");
  await expect(record).toContainText("The readings disagree");
  await expect(record.getByText("240000", { exact: true })).toBeVisible();
  await expect(record.getByText("24,00,000/-", { exact: true })).toBeVisible();
  await record.getByText("Prompts, timing and source area").click();
  await expect(record).toContainText("For 3 (Three) similar works");
  const raw = record.getByRole("link", { name: "First responses" });
  await expect(raw).toHaveAttribute("href", /records\/predictions\.jsonl#L12$/);
  await record.getByRole("button", { name: "Molvan filing" }).click();
  await expect(active).toHaveValue("molvan-value");
  await expect(record).toContainText("₹3.98 million");
  await active.selectOption("molvan-completion");
  await expect(record.getByText("2022", { exact: true })).toHaveCount(3);
  await record.getByText("Prompts, timing and source area").click();
  await expect(raw).toHaveAttribute("href", /records\/predictions\.jsonl#L2$/);
  await page.goto("review/?file=january");
  await page.getByText("Recorded Patram readings", { exact: true }).click();
  await expect(page.getByLabel("Recorded field")).toHaveValue("january-three");
  await page.getByText("Prompts, timing and source area").click();
  await expect(page.getByRole("link", { name: "First responses" })).toHaveAttribute(
    "href",
    /records\/predictions\.jsonl#L12$/,
  );
  await expect(page.locator("#rule-three")).toHaveValue("2400000");
  const report = await saveReport(page);
  expect(report.recorded).toHaveLength(8);
  expect(report.observations).toHaveLength(0);
  expect(
    report.recorded.find((r: { id: string }) => r.id === "january-three").assessment.reason,
  ).toEqual("disagree");
});

test("one day changes only the November result; assumptions and reset update the cutoff", async ({
  page,
}) => {
  await page.goto("./");
  await page.getByRole("link", { name: "See a real case" }).click();
  const calendar = page.getByRole("region", { name: "What changes in one day?" });
  const date = calendar.getByRole("slider", { name: /completion date/ });
  const above = calendar.getByText(/above ₹48 lakh/);
  await expect(date).toHaveAttribute("aria-valuetext", "9 Dec 2022");
  await expect(above).toHaveCount(2);
  await date.press("ArrowRight");
  await expect(date).toHaveAttribute("aria-valuetext", "10 Dec 2022");
  await expect(calendar.locator("section").filter({ hasText: "19 Nov 2025" })).toContainText(
    "below ₹48 lakh",
  );
  await expect(above).toHaveCount(1);
  await calendar.getByRole("combobox", { name: "Value before uplift" }).selectOption("3975000");
  await calendar.getByRole("button", { name: /Last day above · 1 Dec$/ }).click();
  await expect(above).toHaveCount(2);
  await calendar.getByRole("radio", { name: "Count only full years" }).check();
  await expect(above).toHaveCount(1);
  await calendar.getByRole("button", { name: /Last day above · 19 Nov/ }).click();
  await expect(above).toHaveCount(2);
  await calendar.getByRole("button", { name: "Reset" }).click();
  await expect(date).toHaveAttribute("aria-valuetext", "9 Dec 2022");
  await expect(calendar.getByRole("radio", { name: "Prorate by days" })).toBeChecked();
  await expect(calendar.getByRole("combobox")).toHaveValue("3980000");
});

test("an empty threshold needs confirmation before the desk can rule out that option", async ({
  page,
}) => {
  await page.goto("review/?file=january");
  const result = page.getByRole("region", { name: "Amount test" });
  const minimum = page.locator("#rule-one");
  await expect(result).toContainText("Meets the value test");
  await minimum.clear();
  await expect(result).toContainText("More evidence needed");
  const absent = page.getByRole("checkbox", { name: "1-work option absent from notice" });
  await absent.check();
  await expect(minimum).toBeDisabled();
  await expect(result).toContainText("Too few qualifying works");
  await expect(result).toContainText("Test not met");
  await expect(result.getByRole("status")).not.toContainText(/accept/i);
  await absent.uncheck();
  await minimum.fill("4800000");
  await expect(result).toContainText("Meets the value test");
  await page.locator("#work-1-count").selectOption("no");
  await expect(result).toContainText("All works excluded");
  const download = page.waitForEvent("download");
  const report = await saveReport(page);
  expect((await download).suggestedFilename()).toMatch(/-not-met\.json$/);
  expect(report.result).toMatchObject({ status: "accept", meets: false });
  expect(report.draft.omitted).toEqual([]);
  await page.locator("#work-1-completion").fill("2010");
  await page.locator("#work-1-count").selectOption("unclear");
  await page.getByRole("checkbox", { name: /each work is distinct/ }).check();
  await expect(result).toContainText("No qualifying work in the date window");
});

test("resolve a public file by keyboard and preserve the distinction between published and edited values", async ({
  page,
}) => {
  await page.goto("review/");
  const open = page.getByRole("button", { name: "Open public file" });
  const dialog = page.getByRole("dialog", { name: "Open a public file" });
  await open.press("Enter");
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await open.press("Enter");
  await dialog.getByRole("button", { name: /19 Nov 2025/ }).press("Enter");
  const result = page.getByRole("region", { name: "Amount test" });
  const status = result.getByRole("status");
  await expect(result).toBeFocused();
  await expect(status).toContainText("Check the completion date");
  await result.getByText("See what changes the result", { exact: false }).click();
  await expect(result.locator("dl > div").filter({ hasText: "20 Nov – 9 Dec 2022" })).toContainText(
    "Depends on partial years",
  );
  await expect(result).toContainText("prorating by day clears the minimum");
  await expect(result.getByText(/Work 1 · Example date:/)).toHaveCount(2);
  await expect(result).toContainText("Completion year only (2022): filing, p. 238");
  await result.getByRole("button", { name: "Check field" }).press("Enter");
  const completion = page.getByLabel("Completion date or year");
  await expect(completion).toBeFocused();
  await expect(completion).toHaveValue("2022");
  await completion.fill("31-02-2022");
  await expect(status).toContainText("More evidence needed");
  await completion.fill("09-12-2022");
  await expect(status).toContainText("Check the partial-year rule");
  await expect(result).not.toContainText("Example date:");
  await expect(result).toContainText("Completion: entered by hand");
  await result.getByRole("button", { name: "Check field" }).press("Enter");
  const convention = page.getByLabel("How to count a partial year");
  await expect(convention).toBeFocused();
  for (const [method, meets] of [
    ["completed", false],
    ["prorated", true],
  ] as const) {
    await convention.selectOption(method);
    await expect(status).toContainText(meets ? "Meets the value test" : "Below the required value");
    await expect(status).toContainText("The BARC notice leaves partial years unspecified.");
    const assumption = await saveReport(page);
    expect(assumption.result).toMatchObject({ status: "accept", meets });
    expect(assumption.draft.notice).toBe("november");
    expect(assumption.partialYearRule).toMatchObject({ convention: method, basis: "reviewer" });
    await page.emulateMedia({ media: "print" });
    await expect(result.getByText(assumption.partialYearRule.note, { exact: true })).toBeVisible();
    await page.emulateMedia({ media: "screen" });
  }
  await convention.selectOption("both");
  await expect(status).not.toContainText("Reviewer assumption");
  await completion.fill("10-12-2022");
  await expect(status).toContainText("Below the required value");
  await expect(result).toContainText("At ₹39,85,000, the result can change");
  await page.emulateMedia({ media: "print" });
  await expect(result.getByText(/The unrounded amount is unknown/)).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: "View result" }).press("Enter");
  await expect(result).toBeFocused();
  const report = await saveReport(page);
  expect(report.result).toMatchObject({ status: "accept", meets: false });
  expect(report.partialYearRule).toMatchObject({ convention: "both", basis: "unspecified" });
  expect(report.fieldSources["Work 1"].completionYearOnly).toBeNull();
  expect(report.draft.works[0]).toMatchObject({
    gross: { origin: { kind: "published", record: "molvan" } },
    completion: { text: "10-12-2022", origin: { kind: "manual" } },
  });
  expect(Object.keys(report.published).sort()).toEqual(["molvan", "november"]);
  expect(report.precisionChecks[0].sensitivity).toMatchObject({
    testRupees: "3985000",
    canChange: true,
  });
});

test("replace a bad file, crop by keyboard and export manual evidence without pixels", async ({
  page,
}) => {
  // Also exercise the small, lazy SHA-256 fallback. Other picker tests
  // use Web Crypto in Chromium's secure loopback context.
  await page.addInitScript(() => Object.defineProperty(crypto, "subtle", { value: undefined }));
  await page.goto("review/");
  const choose = async (button: RegExp, name: string, buffer: Buffer) => {
    const pending = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: button }).click();
    const picker = await pending;
    await picker.setFiles({ name, mimeType: "image/png", buffer });
  };
  await choose(/Choose file/, "broken.png", Buffer.from("invalid"));
  await expect(page.getByRole("alert").filter({ hasText: /Choose a PDF/ })).toBeVisible();
  const encoded = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 600;
    canvas.height = 200;
    const ctx = canvas.getContext("2d")!;
    ctx.font = "20px sans-serif";
    ctx.fillText("Synthetic gross: 123456", 160, 106);
    return canvas.toDataURL().split(",")[1];
  });
  const buffer = Buffer.from(encoded, "base64");
  const sha256 = createHash("sha256").update(buffer).digest("hex");
  await choose(/^Replace$/, "internal.png", buffer);
  const editor = page.getByRole("group", { name: "Page 1 crop editor" });
  await editor.press("Enter");
  const size = page.getByText(/^\d+ × \d+ px$/);
  const [width, height] = (await size.innerText()).match(/\d+/g)!.map(Number);
  await editor.press("Shift+ArrowRight");
  await expect(size).toHaveText(`${width + 1} × ${height} px`);
  await editor.press("Escape");
  await expect(page.getByText("No area selected")).toBeVisible();
  await editor.press("Enter");
  await page.getByRole("textbox", { name: /Transcribe this selection/ }).fill("123456");
  await page.getByRole("button", { name: "Link ₹1,23,456" }).click();
  await page.getByRole("textbox", { name: /Transcribe this selection/ }).fill("1,23,450");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Link ₹1,23,450" }).click();
  await page.getByRole("button", { name: "Remove document" }).click();
  await page.getByRole("link", { name: "Checked · 1" }).click();
  await expect(page.getByText(sha256)).toBeVisible();
  await expect(page.getByText("1,23,450", { exact: true })).toBeVisible();
  const uses = page.locator("#observation-1 p").filter({ hasText: /Transcribed/ });
  await expect(uses.nth(0)).toContainText("Work 1 · Link replaced");
  await expect(uses.nth(1)).toContainText("Work 1 · Current link");
  const report = await saveReport(page);
  expect(report.observations).toEqual([
    {
      id: 1,
      timestamp: expect.any(String),
      field: "gross",
      method: "manual",
      applications: ["123456", "1,23,450"].map((entered) => ({
        timestamp: expect.any(String),
        target: "gross",
        workKey: 1,
        label: "internal.png · p. 1",
        method: "verified",
        entered,
        value: entered.replaceAll(",", ""),
      })),
      source: {
        name: "internal.png",
        sha256,
        page: 1,
        pageSize: [600, 200],
        rotation: 0,
        box: expect.any(Array),
        width,
        height,
      },
    },
  ]);
  expect(report.draft.works[0].gross).toEqual({ text: "123450", origin: { kind: "verified", ref: 1 } });
  expect(report.fieldSources["Work 1"].amount).toEqual({ kind: "verified", ref: 1 });
});

test("a new document starts in rupees and removing a work never redirects a pending transcription", async ({
  page,
}) => {
  await page.goto("review/");
  const png = await page.evaluate(() => {
    const c = document.createElement("canvas");
    return c.toDataURL().split(",")[1];
  });
  const select = async (name: string) => {
    await page
      .locator('input[accept*="pdf"]')
      .setInputFiles({ name, mimeType: "image/png", buffer: Buffer.from(png, "base64") });
    await page.getByRole("group", { name: "Page 1 crop editor" }).press("Enter");
  };
  await select("a.png");
  const task = page.getByLabel("Field to read");
  await task.selectOption("millions");
  await select("b.png");
  await expect(task).toHaveValue("gross");
  const add = page.getByRole("button", { name: "Add another work" });
  await add.click();
  const work = page.getByLabel("Apply to");
  await work.selectOption("2");
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await entry.fill("3980000");
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("button", { name: "Remove work 2" }).click();
  await expect(entry).toHaveValue("3980000");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Remove work 2" }).click();
  await expect(page.getByText(/That work was removed/)).toBeVisible();
  await expect(entry).toHaveCount(0);
  await add.click();
  await expect(work).toHaveValue("");
  await work.selectOption("3");
  await expect(entry).toHaveValue("");
  await expect(page.locator("#work-1-gross")).toHaveValue("");
});

test("cancelled links stay private and two different sources need a work identity check", async ({
  page,
}) => {
  await page.goto("review/");
  await page.locator("#notice").selectOption("january");
  async function select(name: string, label: string) {
    const pixels = await page.evaluate((text) => {
      const c = document.createElement("canvas");
      const ctx = c.getContext("2d")!;
      ctx.font = "16px sans-serif";
      ctx.fillText(text, 25, 75);
      return c.toDataURL().split(",")[1];
    }, label);
    await page
      .locator('input[accept*="pdf"]')
      .setInputFiles({ name, mimeType: "image/png", buffer: Buffer.from(pixels, "base64") });
    await page.getByRole("group", { name: "Page 1 crop editor" }).press("Enter");
  }
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await select("amount.png", "Test amount: 5000000");
  await entry.fill("5000000");
  await page.getByRole("button", { name: "Link ₹50,00,000" }).click();
  await select("cancelled.png", "Test amount: 1000");
  await entry.fill("1000");
  page.once("dialog", (d) => d.dismiss());
  await page.getByRole("button", { name: "Link ₹1,000" }).click();
  await expect(entry).toHaveValue("1000");
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toMatch(/without the unlinked transcription/);
    await dialog.accept();
  });
  const initial = await saveReport(page);
  expect(initial.observations).toHaveLength(1);
  expect(JSON.stringify(initial)).not.toContain("cancelled.png");
  await expect(entry).toHaveValue("1000");
  page.once("dialog", (d) => d.accept());
  await select("completion.png", "Test completion: 2022");
  await page.getByLabel("Field to read").selectOption("year");
  await entry.fill("2022");
  await page.getByRole("button", { name: "Link 2022" }).click();
  const result = page.locator("#result");
  await expect(result).toContainText("different pages or files");
  const confirmed = page.getByRole("checkbox", { name: /these sources describe the same work/ });
  await confirmed.check();
  await expect(result).toContainText("Meets the value test");
  await result.locator("summary").click();
  await expect(result).toContainText("amount.png");
  await expect(result).toContainText("completion.png");
  const report = await saveReport(page);
  expect(report.sourceChecks[0].approved).toBe(true);
  expect(report.observations.map((o: { id: number }) => o.id)).toEqual([1, 2]);
  await page.locator("#ref-1").fill("Another contract");
  await expect(confirmed).not.toBeChecked();
  await expect(result).toHaveAttribute("data-status", "abstain");
  await confirmed.check();
  await confirmed.uncheck();
  await expect(result).toHaveAttribute("data-status", "abstain");
});

test("edits stay protected until the reviewer confirms the report reached disk", async ({ page }) => {
  await page.goto("review/?file=november");
  await expect(page.locator("#work-1-completion")).toHaveValue("2022");
  await page.locator("#work-1-completion").fill("10-12-2022");
  const link = page
    .getByRole("navigation", { name: "Primary" })
    .getByRole("link", { name: "Case study" });
  const warnings: string[] = [];
  page.on("dialog", async (dialog) => {
    warnings.push(dialog.type());
    await dialog.dismiss();
  });
  await link.click();
  expect(warnings).toEqual(["beforeunload"]);
  await expect(page.locator("#work-1-completion")).toHaveValue("10-12-2022");
  await saveReport(page);
  await link.click();
  expect(warnings).toEqual(["beforeunload", "beforeunload"]);
  await page.getByRole("button", { name: "I saved a copy" }).click();
  await link.click();
  await expect(page.getByRole("slider")).toBeVisible();
  expect(warnings).toHaveLength(2);
});

test("in-page links and new tabs preserve edits; leaving via an asset or brand warns once", async ({
  page,
}) => {
  await page.goto("review/?file=november");
  const input = page.locator("#work-1-completion");
  await input.fill("10-12-2022");
  const warnings: string[] = [];
  page.on("dialog", async (dialog) => {
    warnings.push(dialog.type());
    if (warnings.length === 1) await dialog.dismiss();
    else await dialog.accept();
  });
  await page.getByRole("navigation", { name: "Primary" }).getByText("Review desk").click();
  await expect(page).toHaveURL(/#content$/);
  const opened = page.waitForEvent("popup");
  await page.getByRole("link", { name: "Check saved report" }).click();
  const checker = await opened;
  await expect(checker).toHaveURL(/\/report\/$/);
  await checker.close();
  expect(warnings).toEqual([]);
  await page.getByRole("link", { name: "Software licences" }).click();
  expect(warnings).toEqual(["beforeunload"]);
  await expect(input).toHaveValue("10-12-2022");
  const home = new URL("../", page.url()).href;
  await page.getByRole("banner").getByRole("link", { name: "Clause Six home" }).click();
  await expect(page).toHaveURL(home);
  expect(warnings).toEqual(["beforeunload", "beforeunload"]);
});

test("a busy reader alone guards navigation until stopped", async ({ page }) => {
  // Hold setup open without loading any model files.
  await page.route("**/cpu/read.js*", (route) =>
    route.fulfill({ contentType: "application/javascript", body: "self.onmessage = () => {};" }),
  );
  await page.goto("review/");
  const model = page.locator("#model");
  await model.getByRole("button", { name: /Patram 1.5/ }).click();
  await model.locator("input[type=file]").setInputFiles({
    name: "tokenizer.json",
    mimeType: "application/json",
    buffer: Buffer.alloc(0),
  });
  const stop = model.getByRole("button", { name: "Stop" });
  await expect(stop).toBeVisible();
  const warnings: string[] = [];
  page.on("dialog", async (dialog) => {
    warnings.push(dialog.type());
    await dialog.dismiss();
  });
  const link = page.getByRole("navigation", { name: "Footer" }).getByText("Source documents");
  await link.click();
  expect(warnings).toEqual(["beforeunload"]);
  await stop.click();
  await link.click();
  await expect(page).toHaveURL(/\/case\/#sources$/);
  expect(warnings).toHaveLength(1);
});

test("browser Back from a desk opened through the site protects the in-memory review", async ({
  page,
}) => {
  await page.goto("case/");
  await page.locator("#november").getByRole("link", { name: "Open in desk" }).click();
  const input = page.locator("#work-1-completion");
  await expect(input).toHaveValue("2022");
  await input.click();
  await input.fill("10-12-2022");
  const leaving = page.waitForEvent("dialog");
  await page.evaluate(() => history.back());
  const dialog = await leaving;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await expect(input).toHaveValue("10-12-2022");
  await expect(page.locator("#result")).toContainText("Below the required value");
});

test("browser Forward after returning to the desk protects newly edited work", async ({ page }) => {
  await page.goto("review/?file=november");
  const input = page.locator("#work-1-completion");
  await expect(input).toHaveValue("2022");
  const warnings: string[] = [];
  page.on("dialog", async (dialog) => {
    warnings.push(dialog.type());
    await dialog.dismiss();
  });
  await page.getByRole("navigation", { name: "Primary" }).getByText("Case study").click();
  await expect(page.getByRole("slider")).toBeVisible();
  await page.goBack();
  await expect(input).toHaveValue("2022");
  await input.click();
  await input.fill("10-12-2022");
  expect(warnings).toEqual([]);
  await page.evaluate(() => history.forward());
  await expect.poll(() => warnings.length > 0 || page.url().endsWith("/case/")).toBe(true);
  expect(warnings).toEqual(["beforeunload"]);
  await expect(input).toHaveValue("10-12-2022");
  await expect(page.locator("#result")).toContainText("Below the required value");
});

test("save asks before omitting a pending transcription and keeps it available", async ({ page }) => {
  await page.goto("review/?file=november");
  await page.locator("#work-1-completion").fill("10-12-2022");
  const pixels = await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
  await page.locator('input[accept*="pdf"]').setInputFiles({
    name: "work.png",
    mimeType: "image/png",
    buffer: Buffer.from(pixels, "base64"),
  });
  await page.getByRole("group", { name: "Page 1 crop editor" }).press("Enter");
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await entry.fill("4512300");
  const warnings: string[] = [];
  let downloads = 0;
  page.on("download", () => downloads++);
  page.on("dialog", async (dialog) => {
    warnings.push(dialog.message());
    if (warnings.length === 2) await dialog.accept();
    else await dialog.dismiss();
  });
  await page.getByRole("button", { name: "Save report" }).click();
  expect(warnings).toEqual([expect.stringMatching(/without the unlinked transcription/i)]);
  expect(downloads).toBe(0);
  await expect(page.getByText(/Report prepared/)).toHaveCount(0);
  await expect(entry).toHaveValue("4512300");
  const report = await saveReport(page);
  expect(warnings).toHaveLength(2);
  expect(downloads).toBe(1);
  expect(report.observations).toEqual([]);
  expect(report.draft.works[0].gross.text).toBe("3980000");
  expect(report.draft.works[0].completion.text).toBe("10-12-2022");
  const message = page.getByText(/Report prepared/);
  await expect(message).toContainText("all tender and work entries, including hand edits");
  await expect(message).toContainText("pending reader transcription are omitted");
  expect(JSON.stringify(report)).not.toContain("4512300");
  await page.getByRole("button", { name: "I saved a copy" }).click();
  await expect(entry).toHaveValue("4512300");
  await page.getByRole("navigation", { name: "Footer" }).getByText("Source documents").click();
  expect(warnings).toHaveLength(3);
  await expect(entry).toHaveValue("4512300");
});

test("reset protects the unlinked text and still offers a blank new review", async ({ page }) => {
  await page.goto("review/");
  const pixels = await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
  await page.locator('input[accept*="pdf"]').setInputFiles({
    name: "work.png",
    mimeType: "image/png",
    buffer: Buffer.from(pixels, "base64"),
  });
  await page.getByRole("group", { name: "Page 1 crop editor" }).press("Enter");
  const input = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await input.fill("4512300");
  const reset = page.getByRole("button", { name: "New review" });
  page.once("dialog", (dialog) => dialog.dismiss());
  await reset.click();
  await expect(input).toHaveValue("4512300");
  page.once("dialog", (dialog) => dialog.accept());
  await reset.click();
  await expect(input).toHaveCount(0);
  await expect(page.locator("#result")).toHaveAttribute("data-status", "blank");
});

test("crop edits, replacement and rotation guard an unfinished transcription", async ({ page }) => {
  await page.goto("review/");
  const png = await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
  const choose = (name: string) =>
    page.locator('input[accept*="pdf"]').setInputFiles({
      name,
      mimeType: "image/png",
      buffer: Buffer.from(png, "base64"),
    });
  await choose("first.png");
  const box = page.getByRole("group", { name: "Page 1 crop editor" });
  await box.press("Enter");
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await entry.fill("95502");
  for (const attempt of [
    () => box.press("ArrowLeft"),
    () => box.press("Shift+ArrowUp"),
    () => box.press("Escape"),
    async () => {
      await box.hover({ position: { x: 10, y: 10 } });
      const bounds = (await box.boundingBox())!;
      await page.mouse.down();
      await page.mouse.move(bounds.x + 55, bounds.y + 30);
      await page.mouse.up();
    },
    () => page.getByRole("button", { name: "Clear selection" }).click(),
    () => page.getByRole("button", { name: "Use whole image" }).click(),
    () => page.getByRole("button", { name: "Rotate page clockwise" }).click(),
    () => choose("second.png"),
  ]) {
    const dismissed = page.waitForEvent("dialog").then(async (d) => {
      expect(d.message()).toMatch(/unlinked transcription/);
      await d.dismiss();
    });
    await Promise.all([attempt(), dismissed]);
    await expect(entry).toHaveValue("95502");
    await expect(page.getByText("first.png")).toBeVisible();
  }
  page.once("dialog", (d) => d.accept());
  await box.press("ArrowRight");
  await expect(entry).toHaveValue("");
});

test("a pasted column cannot become one amount or truncate the last possible reading", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("review/?file=january");
  const minimum = page.locator("#rule-three");
  await expect(minimum).toHaveValue("2400000");
  const paste = async (input: typeof minimum, text: string) => {
    await input.selectText();
    await page.evaluate((v) => navigator.clipboard.writeText(v), text);
    await input.press("Control+v");
  };
  for (const mixed of ["24\n0000", "24\t0000", "240000\r\n2400000"]) {
    await paste(minimum, mixed);
    await expect(page.getByRole("alert").filter({ hasText: "Paste a single line" })).toBeVisible();
    await expect(minimum).toHaveValue("2400000");
  }
  await paste(minimum, "24,00,000");
  await expect(minimum).toHaveValue("24,00,000");
  const input = page.locator("#work-1-gross");
  const large = Array.from({ length: 7 }, (_, i) =>
    BigInt(String(i + 1).repeat(30)).toLocaleString("en-IN"),
  );
  const values = [...large, "5000000"].join("; ");
  expect(values.length).toBeGreaterThan(320);
  await paste(input, values);
  await expect(input).toHaveValue(values);
  await page.getByRole("checkbox", { name: /each work is distinct/ }).check();
  await expect(page.locator("#result")).toContainText("Meets the value test");
  await paste(input, "1".repeat(1025));
  await expect(input).toHaveValue(values);
  await expect(page.getByRole("alert").filter({ hasText: "1024 characters" })).toBeVisible();
  const png = await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
  await page
    .locator('input[accept*="pdf"]')
    .setInputFiles({ name: "paste.png", mimeType: "image/png", buffer: Buffer.from(png, "base64") });
  await page.getByRole("group", { name: "Page 1 crop editor" }).press("Enter");
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await paste(entry, "39\n80000");
  await expect(entry).toHaveValue("");
  await expect(page.getByRole("button", { name: "Link transcription" })).toBeDisabled();
});
