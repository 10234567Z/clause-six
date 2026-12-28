import { readFile } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

async function downloadReport(page: Page) {
  const pending = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save report" }).click();
  const file = await pending;
  return {
    name: file.suggestedFilename(),
    mimeType: "application/json",
    buffer: await readFile(await file.path()),
  };
}

async function openChecker(desk: Page) {
  const pending = desk.waitForEvent("popup");
  await desk.getByRole("link", { name: "Check saved report" }).click();
  const page = await pending;
  await expect(page).toHaveURL(/\/report\/$/);
  await expect(page.getByRole("heading", { name: "Check a saved report" })).toBeVisible();
  const requests: string[] = [];
  const base = new URL("../", page.url());
  await page.route(/^https?:/, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    // Next can issue HEAD checks for header links, or prefetch navigation text.
    const path = url.pathname.slice(base.pathname.length);
    const asset =
      /^(?:_next\/static\/[\w./-]+\.(?:js|css|woff2?)|(?:mark|works)\.svg|(?:(?:case|demo|evaluation|review|report)\/)?(?:index|__next[\w.-]*)\.txt)$/.test(
        path,
      );
    const probe =
      request.method() === "HEAD" && /^(?:(?:case|demo|evaluation|review|report)\/)?$/.test(path);
    if (
      !url.href.startsWith(base.href) ||
      (!probe && (!asset || request.method() !== "GET")) ||
      (url.search && !/^\?_rsc=[\w-]+$/.test(url.search)) ||
      url.href.includes("private-probe") ||
      request.postDataBuffer()
    ) {
      requests.push(`${request.method()} ${url.href}`);
      await route.abort();
    } else {
      await route.continue();
    }
  });
  return { page, requests };
}

async function loadReport(page: Page, file: Awaited<ReturnType<typeof downloadReport>>) {
  await page.locator("#saved-report").setInputFiles(file);
  await expect(page.getByText("Report is consistent")).toBeVisible();
  const result = page.locator("#result");
  await expect(result).toBeVisible();
  await expect(page.getByRole("button", { name: /Check field|Save report/ })).toHaveCount(0);
  return result;
}

test("custom two-work review checks both window edges and relinks a correction across pages", async ({
  page,
}) => {
  // Two pages of one work. Generate the file in the test browser only.
  await page.setContent(`<style>
    body { margin: 0 } p { margin: 0; text-align: center; line-height: 200px; break-after: page }
    </style><p>Test A · Completed (₹ million): 1.25</p><p>Test A · Completed: 28-02-2021</p>`);
  const buffer = await page.pdf({ width: "500px", height: "200px" });
  await page.goto("review/");
  const result = page.locator("#result");
  await expect(result).toHaveAttribute("data-status", "blank");
  await page.locator("#rule-deadline").fill("2024-02-29");
  await page.locator("#rule-years").fill("3");
  await expect(page.locator("#tender")).toContainText("28 Feb 2021 to 28 Feb 2024, inclusive");
  await page.locator("#rule-rate").fill("0");
  await page.getByLabel("1-work option absent from notice").check();
  await page.locator("#rule-two").fill("12,50,000");
  await page.getByLabel("3-work option absent from notice").check();
  await page.locator("#ref-1").fill("Test A");
  await page.locator('input[accept*="pdf"]').setInputFiles({
    name: "private-probe-two-pages.pdf",
    mimeType: "application/pdf",
    buffer,
  });
  await page.getByRole("group", { name: "Page 1 crop editor" }).press("Enter");
  const field = page.getByLabel("Field to read");
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  await field.selectOption("millions");
  await expect(page.getByText(/This assumes the figure is exact/)).toBeVisible();
  await entry.fill("1.25");
  await page.getByRole("button", { name: "Link ₹12,50,000" }).click();
  await expect(result).toContainText("The calculation treats ₹12,50,000 as exact");
  await page.getByRole("button", { name: "Next page" }).click();
  await page.getByRole("group", { name: "Page 2 crop editor" }).press("Enter");
  await field.selectOption("completion");
  await entry.fill("27-02-2021");
  await page.getByRole("button", { name: "Link 27 Feb 2021" }).click();
  const same = page.getByRole("checkbox", { name: /sources describe the same work/ });
  await expect(result).toContainText("Work 1: the amount and completion come from different pages");
  await same.check();
  await page.getByRole("button", { name: "Add another work" }).click();
  await page.locator("#ref-2").fill("Test B");
  await page.locator("#work-2-gross").fill("1250000");
  const second = page.locator("#work-2-completion");
  const distinct = page.getByRole("checkbox", { name: /each work is distinct/ });
  await second.fill("2024");
  await distinct.check();
  await expect(result).toContainText(
    "Work 2: 2024 includes days after the bid deadline of 29 Feb 2024",
  );
  const late = await downloadReport(page);
  const checked = await openChecker(page);
  const abstention = await loadReport(checked.page, late);
  await expect(abstention).toContainText("Work 2: 2024 includes days after");
  await second.fill("01-03-2024");
  await distinct.check();
  await expect(result).toContainText("Work 2: 1 Mar 2024 is after the bid deadline");
  await second.fill("28-02-2024");
  await distinct.check();
  await expect(result).toContainText("Too few qualifying works");

  const first = page.locator("#work-1-completion");
  await expect(first).toHaveAccessibleDescription(/removes its link and source checks/);
  await first.fill("28-02-2021");
  await expect(same).toHaveCount(0);
  await expect(distinct).not.toBeChecked();
  await expect(page.locator("#links-1")).toContainText("Verify hand entries separately");
  await expect(page.locator("#observation-2")).toContainText("Work 1 · Link replaced");
  await entry.fill("28-02-2021");
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Link 28 Feb 2021 · Work 1" }).click();
  await expect(same).not.toBeChecked();
  await same.check();
  await distinct.check();
  await expect(result).toContainText("Meets the value test");
  await second.fill("29-02-2024");
  await distinct.check();
  await expect(result).toContainText("Too few qualifying works");
  await second.fill("28-02-2024");
  await distinct.check();
  const file = await downloadReport(page);
  const saved = JSON.parse(file.buffer.toString());
  expect(saved.result).toMatchObject({
    status: "accept",
    meets: true,
    window: { start: "2021-02-28", end: "2024-02-28" },
  });
  expect(saved.observations[1].applications.map((a: { value: string }) => a.value)).toEqual([
    "2021-02-27",
    "2021-02-28",
  ]);
  expect(saved.sourceChecks).toMatchObject([{ workKey: 1, approved: true }]);
  expect(saved.precisionChecks).toEqual([]);
  const replay = await loadReport(checked.page, file);
  await expect(replay).toContainText("Meets the value test");
  await expect(replay).toContainText("Work 1 · Printed in ₹ million");
  await expect(checked.page.getByText("Same work for both fields of Work 1: confirmed.")).toBeVisible();
  await expect(checked.page.getByText(/Verify hand entries separately/)).toBeVisible();
  await checked.page.close();
  expect(checked.requests).toEqual([]);
});

test("exclude an unfinished work, replay the remaining decision and restore all checks", async ({
  page,
}) => {
  await page.goto("review/?file=november");
  const result = page.locator("#result");
  await page.getByRole("button", { name: "Add another work" }).click();
  await expect(result).toContainText("Work 2: add the work name");
  const count = page.locator("#work-1-count");
  await count.selectOption("no");
  await expect(result).toContainText("Work 2: add the work name");
  await page.locator("#work-2-count").selectOption("no");
  await expect(result).toContainText("All works excluded");
  await expect(result).not.toContainText("Printed precision");
  await count.selectOption("yes");
  await expect(result).toContainText("Check the completion date");
  await expect(result).toContainText("Excluded from the value test: Work 2");
  await expect(page.getByRole("checkbox", { name: /each work is distinct/ })).toHaveCount(0);
  const file = await downloadReport(page);
  const saved = JSON.parse(file.buffer.toString());
  expect(saved.input.excludedIds).toEqual(["Work 2"]);
  expect(saved.result.interpretations).toBe(730);
  const checked = await openChecker(page);
  const replay = await loadReport(checked.page, file);
  await expect(replay).toContainText("Excluded from the value test: Work 2");
  await expect(replay).toContainText("730 combinations");
  await checked.page.close();
  expect(checked.requests).toEqual([]);
  await page.locator("#work-2-count").selectOption("unclear");
  await expect(result).toContainText("Work 2: add the work name");
  await expect(page.getByRole("checkbox", { name: /each work is distinct/ })).toBeVisible();
});

test("editing and removing an excluded work leaves confirmed active readings alone", async ({
  page,
}) => {
  await page.goto("review/?file=january");
  await page.getByRole("button", { name: "Add another work" }).click();
  await page.locator("#work-1-count").selectOption("unclear");
  const include = page.locator("#work-2-count");
  await include.selectOption("no");
  const confirm = page.getByRole("checkbox", { name: /each work is distinct/ });
  await confirm.check();
  const result = page.locator("#result");
  await expect(result).toHaveAttribute("data-status", "review");
  await page.locator("#ref-2").fill("Excluded contract");
  await page.locator("#work-2-completion").fill("2041");
  await expect(confirm).toBeChecked();
  const pixels = await page.evaluate(() => document.createElement("canvas").toDataURL().split(",")[1]);
  await page.locator('input[accept*="pdf"]').setInputFiles({
    name: "work.png",
    mimeType: "image/png",
    buffer: Buffer.from(pixels, "base64"),
  });
  await page.getByRole("group", { name: "Page 1 crop editor" }).press("Enter");
  await page.getByLabel("Apply to").selectOption("2");
  await expect(page.getByText("Work 2 is excluded.", { exact: false })).toBeVisible();
  await page.getByRole("textbox", { name: /Transcribe this selection/ }).fill("12345");
  await page.getByRole("button", { name: /Link ₹12,345/ }).click();
  await expect(confirm).toBeChecked();
  await expect(result).toHaveAttribute("data-status", "review");
  const file = await downloadReport(page);
  const checked = await openChecker(page);
  const replay = await loadReport(checked.page, file);
  await expect(replay).toHaveAttribute("data-status", "review");
  await expect(checked.page.locator("#observation-1")).toContainText("Excluded contract");
  await checked.page.close();
  expect(checked.requests).toEqual([]);
  await include.selectOption("yes");
  await expect(confirm).not.toBeChecked();
  await expect(result).toHaveAttribute("data-status", "abstain");
  await include.selectOption("no");
  await confirm.check();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Remove work 2" }).click();
  await expect(confirm).toBeChecked();
  await expect(result).toHaveAttribute("data-status", "review");
});

test("an early edit or file choice cannot be overwritten as the page starts", async ({ page }) => {
  for (const [path, loading] of [
    ["review/?file=january", "Opening the review in this tab…"],
    ["report/", "Opening the checker…"],
  ] as const) {
    const scripts = "**/_next/static/**/*.js";
    const gate = Promise.withResolvers<void>();
    await page.route(scripts, async (route) => {
      await gate.promise;
      await route.continue();
    });
    try {
      await page.goto(path, { waitUntil: "commit" });
      await expect(page.getByText(loading)).toBeVisible();
      await expect(page.locator("main input, main select")).toHaveCount(0);
    } finally {
      gate.resolve();
    }
    await expect(page.getByText(loading)).toHaveCount(0);
    await page.unroute(scripts);
    if (path === "report/") {
      await expect(page.locator("#saved-report")).toBeEnabled();
    } else {
      await expect(page.locator("#notice")).toHaveValue("january");
      await expect(page.locator("#ref-1")).toHaveValue("Molvan Approach Road");
      await page.locator("#ref-1").fill("Verified against the original");
      const file = await downloadReport(page);
      expect(JSON.parse(file.buffer.toString()).draft.works[0].reference).toBe(
        "Verified against the original",
      );
      await page.getByRole("button", { name: "I saved a copy" }).click();
    }
  }
});

test("clearing a pending private report cancels the read and protects the next public result", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const open = FileReader.prototype.readAsArrayBuffer;
    const abort = FileReader.prototype.abort;
    FileReader.prototype.readAsArrayBuffer = function (file) {
      // Delay the completion callback so a late read can race Clear report.
      const done = this.onload;
      this.onload = (event) => {
        document.body.dataset.waiting = "yes";
        window.addEventListener("finish-report", () => done?.call(this, event), { once: true });
      };
      open.call(this, file);
    };
    FileReader.prototype.abort = function () {
      document.body.dataset.cancelled = "yes";
      abort.call(this);
    };
  });
  await page.goto("report/");
  const picker = page.locator("#saved-report");
  await picker.setInputFiles("evidence/browser/november.json");
  await expect(picker).toBeDisabled();
  await expect(page.locator("body")).toHaveAttribute("data-waiting", "yes");
  await page.getByRole("button", { name: "Clear report" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-cancelled", "yes");
  await expect(picker).toBeFocused();
  await page.getByRole("button", { name: "31 Jan 2026" }).click();
  await expect(page.locator("#result")).toHaveAttribute("data-status", "accept");
  await page.evaluate(() => window.dispatchEvent(new Event("finish-report")));
  await expect(page.getByText(/Public browser run · Saved/)).toBeVisible();
  await expect(page.locator("#result")).toHaveAttribute("data-status", "accept");
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});

test("a phone visitor can open the recorded browser run directly from the home page", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 660 });
  await page.goto("./");
  await page.getByRole("link", { name: "Replay a browser run" }).click();
  await expect(page).toHaveURL(/\/report\/#browser-run$/);
  await expect(page.getByRole("heading", { name: "Replay a browser run" })).toBeInViewport();
  await page.getByRole("button", { name: "19 Nov 2025" }).click();
  await expect(page.locator("#result")).toHaveAttribute("data-status", "review");
});

test("both public reports recalculate offline and download the exact saved desk bytes", async ({
  page,
}) => {
  await page.goto("case/");
  await page.getByRole("link", { name: "Replay a browser run" }).click();
  await expect(page).toHaveURL(/\/report\/#browser-run$/);
  const runs = page.getByRole("region", { name: "Replay a browser run" });
  await expect(runs).toContainText("23m 30s");
  await expect(runs.getByRole("button", { name: "19 Nov 2025" })).toBeEnabled();
  await page.evaluate(() => document.fonts.ready);
  await page.context().setOffline(true);
  await page.setViewportSize({ width: 360, height: 740 });
  for (const [notice, date, outcome] of [
    ["november", "19 Nov 2025", "review"],
    ["january", "31 Jan 2026", "accept"],
  ] as const) {
    const active = runs.getByRole("button", { name: date });
    await active.press("Enter");
    await expect(active).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Report is consistent")).toBeVisible();
    await expect(page.locator("#result")).toHaveAttribute("data-status", outcome);
    await expect(page.locator("#result summary")).toContainText("730 combinations");
    await expect(page.getByText("730 combinations", { exact: true })).toBeVisible();
    await expect(page.getByText("0 of 2 originals matched")).toBeVisible();
    const check = page.locator("#model-input-check");
    await expect(check.getByRole("button", { name: "Rebuild Patram input" })).toBeDisabled();
    await expect(check.locator("canvas")).toHaveCount(0);
    await expect(check.getByRole("link")).toHaveAttribute("href", /sebi\.gov\.in\/.*\.pdf#page=238$/);
    for (const [id, value, time] of [
      [1, "₹39,80,000", "16m 20s"],
      [2, "2022", "7m 9s"],
    ] as const) {
      const source = page.locator(`#observation-${id}`);
      await expect(source).toHaveJSProperty("open", false);
      await source.locator(":scope > summary").click();
      await expect(source).toContainText(`Used proposal → ${value}`);
      await expect(source).toContainText(`Prompts · ${time} on device`);
    }
    const pending = page.waitForEvent("download");
    await runs.getByRole("button", { name: "Download public report (JSON)" }).click();
    const file = await pending;
    expect(file.suggestedFilename()).toBe(`clause-six-${notice}.json`);
    const bytes = await readFile(await file.path());
    expect(bytes.equals(await readFile(`evidence/browser/${notice}.json`))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    await page.emulateMedia({ media: "print" });
    await expect(page.getByText("730 combinations", { exact: true })).toBeVisible();
    await expect(page.getByText("7m 9s on device · Image context reused")).toBeVisible();
    await expect(page.getByText("16m 20s on device · Fresh image context")).toBeVisible();
    await expect(runs).toBeHidden();
    await expect(check).toBeHidden();
    await page.emulateMedia({ media: "screen" });
  }
  await page.locator("#saved-report").setInputFiles("evidence/browser/november.json");
  await expect(page.locator("#result")).toHaveAttribute("data-status", "review");
  await expect(runs).toHaveCount(0);
  await expect(page.locator("#model-input-check")).toHaveCount(0);
  await expect(page.getByText("Download public report (JSON)")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear report" }).click();
  await expect(runs).toBeVisible();
  await expect(runs.getByRole("button", { pressed: true })).toHaveCount(0);
  await expect(page.locator("#result")).toHaveCount(0);
});

test.describe("narrow report checker", () => {
  test.use({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });

  test("November keeps the disputed dates accessible and clears the report", async ({ page: desk }) => {
    await desk.goto("review/?file=november");
    const file = await downloadReport(desk);
    const { page, requests } = await openChecker(desk);
    const result = await loadReport(page, file);
    await expect(result).toHaveAttribute("data-status", "review");
    await expect(result.getByRole("status")).toContainText("Check the completion date");
    await expect(page.getByText(/BARC\(T\)\/NRB\/INRPO\/TWMP-74\/2025\/301/)).toBeVisible();
    await result.getByText(/See what changes the result/).tap();
    const dates = result.locator("dl > div").filter({ hasText: "20 Nov – 9 Dec 2022" });
    await expect(dates).toBeVisible();
    await expect(dates).toContainText("Depends on partial years");
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
    const { violations } = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
      .analyze();
    expect(
      violations.map(({ id, nodes }) => ({
        id,
        issues: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
      })),
    ).toEqual([]);
    await page.getByRole("button", { name: "Clear report" }).tap();
    await expect(result).toHaveCount(0);
    await expect(page.getByText("Report is consistent")).toHaveCount(0);
    await expect(page.locator("#saved-report")).toHaveValue("");
    expect(requests).toEqual([]);
  });
});

test("January calculations disappear on a changed decision or reformatted JSON", async ({
  page: desk,
}) => {
  await desk.goto("review/?file=january");
  const reference = "https://private-probe.invalid/work";
  await desk.getByLabel("Work name or document reference").fill(reference);
  const file = await downloadReport(desk);
  const report = JSON.parse(file.buffer.toString());
  expect(report.result).toMatchObject({ status: "accept", meets: true });
  expect(report.draft.works[0].reference).toBe(reference);
  const reformatted = JSON.stringify(report);
  report.result.meets = false;
  const changed = JSON.stringify(report, null, 2) + "\n";
  const { page, requests } = await openChecker(desk);
  for (const invalid of [changed, reformatted]) {
    const result = await loadReport(page, file);
    await expect(result).toHaveAttribute("data-status", "accept");
    await expect(result.getByRole("status")).toContainText("Meets the value test");
    await result.getByText(/Show calculations/).click();
    await expect(result.getByText("₹48,15,800 adjusted").first()).toBeVisible();
    await expect(page.locator('[href*="private-probe"], [src*="private-probe"]')).toHaveCount(0);
    await page.locator("#saved-report").setInputFiles({ ...file, buffer: Buffer.from(invalid) });
    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toBeVisible();
    await expect(alert).not.toContainText("private-probe");
    await expect(result).toHaveCount(0);
    await expect(page.getByText("Report is consistent")).toHaveCount(0);
  }
  expect(requests).toEqual([]);
});

test("manual evidence matches renamed bytes once and rejects unrelated bytes with the same name", async ({
  page: desk,
}) => {
  await desk.goto("review/");
  const original = {
    name: "work.png",
    mimeType: "image/png",
    buffer: await readFile("public/stress/work-02-clean.png"),
  };
  await desk.locator('input[accept*="pdf"]').setInputFiles(original);
  await desk.getByRole("group", { name: "Page 1 crop editor" }).press("Enter");
  await desk.getByRole("textbox", { name: /Transcribe this selection/ }).fill("123456");
  await desk.getByRole("button", { name: "Link ₹1,23,456" }).click();
  const file = await downloadReport(desk);
  const { page, requests } = await openChecker(desk);
  await loadReport(page, file);
  await expect(page.locator("#observation-1")).not.toHaveAttribute("open");
  await page.emulateMedia({ media: "print" });
  await expect(
    page
      .locator("#observation-1")
      .getByText(/Current link/)
      .first(),
  ).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("link", { name: "Checked · 1" }).click();
  const log = page.locator("#observation-1");
  await expect(log).toContainText("Work 1 · Current link");
  await expect(log).toContainText("Label when linked: work.png · p. 1");
  const originals = page.locator("#report-originals");
  const alert = page.getByRole("main").getByRole("alert");
  await page.evaluate(() => {
    const slice = File.prototype.slice;
    File.prototype.slice = function (...args) {
      const chunk = slice.apply(this, args);
      if (this.name === "private-probe-unreadable.png") {
        chunk.arrayBuffer = async () => {
          throw new DOMException(this.name, "NotReadableError");
        };
      }
      return chunk;
    };
  });
  await originals.setInputFiles([
    { ...original, name: "private-probe-unreadable.png" },
    { ...original, name: "private-probe-renamed.png" },
    { ...original, name: "private-probe-empty.png", buffer: Buffer.alloc(0) },
    { ...original, name: "private-probe-other.png", buffer: Buffer.from("other bytes") },
  ]);
  await expect(page.getByText("1 of 1 original matched")).toBeVisible();
  await expect(alert).toContainText("Could not check 2 files");
  await expect(alert).toContainText("1 file did not match");
  await expect(alert).not.toContainText("private-probe");
  await expect(page.locator("#model-input-check")).toHaveCount(0);
  await originals.setInputFiles([
    { ...original, name: "renamed.png" },
    { ...original, name: "duplicate.png" },
  ]);
  await expect(page.getByText("1 of 1 original matched")).toBeVisible();
  await expect(alert).toHaveCount(0);
  const unrelated = await desk.evaluate(() => document.createElement("canvas").toDataURL());
  await originals.setInputFiles({
    ...original,
    buffer: Buffer.from(unrelated.split(",")[1], "base64"),
  });
  await expect(alert).toContainText("1 file did not match");
  await expect(page.getByText("1 of 1 original matched")).toBeVisible();
  await desk.getByLabel("Work name or document reference").fill("Renamed work");
  await desk.locator("#work-1-gross").fill("654321");
  await loadReport(page, await downloadReport(desk));
  await expect(page.getByRole("heading", { name: "Work 1 · Renamed work" })).toBeVisible();
  await log.locator("summary").click();
  await expect(log).toContainText("Work 1 · Link replaced");
  await expect(log).toContainText("Label when linked: work.png · p. 1");
  await expect(page.getByText("0 of 1 original matched")).toBeVisible();
  await desk.getByRole("button", { name: "Add another work" }).click();
  await desk.locator("#ref-2").fill("work.png · p. 1");
  desk.once("dialog", (dialog) => dialog.accept());
  await desk.getByRole("button", { name: "Remove work 1" }).click();
  await loadReport(page, await downloadReport(desk));
  await log.locator("summary").click();
  await expect(log).toContainText("Work removed");
  await expect(log).not.toContainText("Current link");
  expect(requests).toEqual([]);
});

test("a custom amount test separates the BARC sensitivity example and explains open bands", async ({
  page: desk,
}) => {
  await desk.goto("review/?file=november");
  await desk.getByLabel("How to count a partial year").selectOption("completed");
  await desk.locator("#work-1-completion").fill("19/11/2022");
  await desk.locator("#rule-one").fill("4816000");
  const { page, requests } = await openChecker(desk);
  const result = await loadReport(page, await downloadReport(desk));
  await expect(result).toHaveAttribute("data-status", "shortfall");
  await expect(page.getByText("Custom terms", { exact: true })).toBeVisible();
  await expect(result.getByRole("link", { name: /separate .* original BARC terms/ })).toBeVisible();
  await expect(result).toContainText("At ₹39,85,000, the result can change");
  await page.emulateMedia({ media: "print" });
  await expect(result.getByText("₹48,15,800 adjusted").first()).toBeVisible();
  await page.emulateMedia({ media: "screen" });
  desk.once("dialog", (dialog) => dialog.accept());
  await desk.locator("#work-1-unreadable").check();
  await loadReport(page, await downloadReport(desk));
  await expect(result).toHaveAttribute("data-status", "review");
  await result.getByText(/See what changes the result/).click();
  await expect(result.getByText(/every positive whole-rupee value/)).toBeVisible();
  await expect(page.getByText("Unreadable · all positive whole rupees")).toBeVisible();
  await desk.getByRole("button", { name: "Add another work" }).click();
  await loadReport(page, await downloadReport(desk));
  await expect(page.getByText(/complete and independent: unconfirmed/)).toBeVisible();
  expect(requests).toEqual([]);
});
