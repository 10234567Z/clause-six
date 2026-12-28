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
  await originals.setInputFiles([
    { ...original, name: "renamed.png" },
    { ...original, name: "duplicate.png" },
  ]);
  await expect(page.getByText("1 of 1 original matched")).toBeVisible();
  const unrelated = await desk.evaluate(() => document.createElement("canvas").toDataURL());
  await originals.setInputFiles({
    ...original,
    buffer: Buffer.from(unrelated.split(",")[1], "base64"),
  });
  await expect(page.getByRole("main").getByRole("alert")).toContainText("1 file did not match");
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
