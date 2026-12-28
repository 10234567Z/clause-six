/** Opt in: node scripts/browser-citations.ts /private/originals [local-export-base] [--pixels ENGINE] */
import { chromium, expect, firefox, webkit, type Page } from "@playwright/test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import november from "../evidence/browser/november.json" with { type: "json" };
import { deskValue, isWork, questions, type Field } from "../src/desk/draft.ts";
import type { packet } from "../src/desk/evidence.ts";
import { citationScale, type RecordId } from "../src/records/regions.ts";
import records from "../src/records/sources.json" with { type: "json" };
import { replayReport } from "./check-report.ts";

type Report = ReturnType<typeof packet>;
const {
  values: { pixels },
  positionals,
} = parseArgs({
  options: { pixels: { type: "string" } },
  allowPositionals: true,
});
const [directory, url = process.env.BASE || "http://127.0.0.1:4173/clause-six/", ...extra] =
  positionals;
const engines = [chromium, firefox, webkit];
const target = engines.find((e) => e.name() === (pixels ?? "chromium"));
assert(
  target && directory && !extra.length,
  "Usage: node scripts/browser-citations.ts /private/originals [local-export-base] [--pixels chromium|firefox|webkit]",
);
const base = new URL(url);
assert(base.protocol === "http:" && ["127.0.0.1", "[::1]", "localhost"].includes(base.hostname));
assert(!base.username && !base.password && !base.search && !base.hash);
if (!base.pathname.endsWith("/")) base.pathname += "/";

const order = ["molvan", "november", "january"] as const;
const pdf = (id: RecordId) => resolve(directory, `${id}.pdf`);
for (const id of order) {
  const digest = createHash("sha256")
    .update(readFileSync(pdf(id)))
    .digest("hex");
  assert.equal(digest, records[id].sha256, `${id}: wrong issuer PDF`);
}

// Explicit expectations independent of the desk's field/region mapping.
const areas = [
  { label: "Bid deadline · p. 2", fields: ["submissionEnd"] },
  { label: "Clause 4 · p. 3", fields: ["one", "two", "three", "years"] },
  { label: "Clause 6 · p. 3", fields: ["rate"] },
] as const;
const filing = [{ label: "Row 4 + headings · p. 238", fields: ["millions", "year"] }] as const;
const values = {
  millions: "3.98",
  year: "2022",
  one: "4800000",
  two: "3600000",
  three: "2400000",
  years: "7",
  rate: "7",
};

async function report(page: Page, checkFiles = false): Promise<Report> {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save report" }).click(),
  ]);
  try {
    const path = await file.path();
    const data = replayReport(readFileSync(path, "utf8"));
    if (checkFiles) {
      const checker = await page.context().newPage();
      try {
        await checker.goto(new URL("report/", base).href, { waitUntil: "networkidle" });
        await checker.locator("#saved-report").setInputFiles(path);
        await expect(checker.getByText("Report is consistent")).toBeVisible();
        await expect(checker.locator("#model-input-check")).toHaveCount(0);
        await expect(checker.locator("#result")).toHaveAttribute("data-status", "accept");
        await expect(checker.locator('[id^="observation-"]')).toHaveCount(14);
        await expect(checker.getByLabel("Recorded field").locator("option")).toHaveCount(8);
        // This download includes the November links replaced by the January terms.
        const input = checker.locator("#report-originals");
        await input.setInputFiles(pdf("november"));
        await expect(checker.getByText("1 of 3 originals matched")).toBeVisible();
        await input.setInputFiles(order.map(pdf));
        await expect(checker.getByText("3 of 3 originals matched")).toBeVisible();
        await expect(checker.locator("#model-input-check")).toHaveCount(0);
        await expect(checker.getByRole("main").getByRole("alert")).toHaveCount(0);
        await checker.getByRole("link", { name: "Checked · 1", exact: true }).click();
        await expect(checker.locator("#observation-1")).toHaveJSProperty("open", true);
        await expect(checker.locator("#observation-1")).toContainText("₹39,80,000");
        await checker.getByRole("button", { name: "Clear report" }).click();
        await expect(checker.locator("#result")).toHaveCount(0);
        console.log("Replayed the saved report and matched all three issuer originals locally.");
      } finally {
        await checker.close();
      }
    }
    return data;
  } finally {
    await file.delete();
  }
}

async function publicInputs(page: Page) {
  await page.goto(new URL("report/", base).href, { waitUntil: "networkidle" });
  const files = page.locator("#report-originals");
  const matches = page.getByRole("status").filter({ hasText: "of 2 originals matched" });
  const check = page.locator("#model-input-check");
  const rebuild = check.getByRole("button", { name: "Rebuild Patram input" });
  const canvas = check.locator("canvas");
  const status = check.getByRole("status");
  const saved = november.observations[0].rgbSha256;
  const inputs: string[] = [];
  for (const [notice, date] of [
    ["november", "19 Nov 2025"],
    ["january", "31 Jan 2026"],
  ] as const) {
    await page.getByRole("button", { name: date, exact: true }).click();
    await expect(matches).toHaveText("0 of 2 originals matched");
    await expect(rebuild).toBeDisabled();
    await expect(canvas).toHaveCount(0);
    await expect(status).toHaveCount(0);

    await files.setInputFiles(pdf(notice));
    await expect(matches).toHaveText("1 of 2 originals matched");
    await expect(rebuild).toBeDisabled();
    await files.setInputFiles([pdf("molvan"), pdf(notice)]);
    await expect(matches).toHaveText("2 of 2 originals matched", { timeout: 30000 });
    await expect(rebuild).toBeEnabled();
    await expect(canvas).toHaveCount(0);
    await expect(status).toHaveCount(0);
    await rebuild.click();
    await expect(status).toContainText(/Model input (matches|differs)/, { timeout: 30000 });
    await expect(matches).toHaveText("2 of 2 originals matched");
    await expect(canvas).toBeVisible();
    await expect(canvas).toHaveJSProperty("width", 378);
    await expect(canvas).toHaveJSProperty("height", 378);
    // Read back the displayed pixels independently. Only the digest leaves the tab.
    const digest = await canvas.evaluate(async (c: HTMLCanvasElement) => {
      const ctx = c.getContext("2d");
      if (!ctx) throw Error("Missing input canvas context");
      const { data } = ctx.getImageData(0, 0, c.width, c.height);
      const rgb = new Uint8Array(c.width * c.height * 3);
      for (let i = 0, j = 0; i < data.length; i += 4) {
        if (data[i + 3] !== 255) throw Error("Expected opaque model input");
        rgb[j++] = data[i];
        rgb[j++] = data[i + 1];
        rgb[j++] = data[i + 2];
      }
      const hash = await crypto.subtle.digest("SHA-256", rgb);
      return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
    });
    const same = digest === saved;
    await expect(status).toContainText(same ? "Model input matches" : "Model input differs");
    await expect(check.locator("code")).toHaveText(same ? [digest] : [digest, saved]);
    // In comparison mode, a correctly reported renderer difference is a
    // measurement. The full Chromium release check still requires exact RGB.
    if (!pixels) assert.equal(digest, saved, `${notice}: displayed model input`);
    inputs.push(digest);
  }
  assert.equal(inputs[0], inputs[1], "The same filing region rendered inconsistently");
  if (pixels) return inputs;
  console.log("Verified the displayed Patram input against the saved RGB hash for both public runs.");

  // Test a file changing between the initial match (sliced reads) and the
  // full recheck. Modify only the test tab's temporary copy, never the file.
  const hide = check.getByRole("button", { name: "Hide input" });
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      File.prototype.arrayBuffer = read;
      const bytes = await read.call(this);
      new Uint8Array(bytes)[0] ^= 1;
      return bytes;
    };
  });
  await files.setInputFiles(pdf("molvan"));
  await expect(status).toContainText("Couldn’t rebuild", { timeout: 30000 });
  await expect(canvas).toBeHidden();
  assert(
    await canvas.evaluate((c: HTMLCanvasElement) =>
      c
        .getContext("2d")!
        .getImageData(0, 0, c.width, c.height)
        .data.every((byte) => byte === 0),
    ),
    "A failed rebuild retained the earlier pixels",
  );
  await hide.click();
  await expect(canvas).toHaveCount(0);
  await expect(matches).toHaveText("2 of 2 originals matched");

  // Simulate a renderer differing at a single corner pixel. Both hashes
  // should be available for comparison, without undoing the PDF match.
  await page.evaluate(([width, height]) => {
    const proto = CanvasRenderingContext2D.prototype;
    const read = proto.getImageData;
    proto.getImageData = function (...args) {
      const result = read.call(this, ...args);
      if (result.width === width && result.height === height) {
        proto.getImageData = read;
        result.data[0] = 0;
      }
      return result;
    };
  }, records.molvan.regions[0].frame);
  await rebuild.click();
  await expect(status).toContainText("Model input differs", { timeout: 30000 });
  await expect(status.getByRole("link", { name: "Compare browser results" })).toHaveAttribute(
    "href",
    /\/evidence\/browser\/README\.md#same-pdf-different-pixels$/,
  );
  await expect(matches).toHaveText("2 of 2 originals matched");
  await expect(canvas).toBeVisible();
  const hashes = await check.locator("code").allTextContents();
  assert.equal(hashes.length, 2);
  assert.equal(hashes[1], november.observations[0].rgbSha256);
  assert.notEqual(hashes[0], hashes[1]);
  await hide.click();

  // Hold the full file read until a different report has replaced the panel.
  await page.evaluate(() => {
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = async function () {
      File.prototype.arrayBuffer = read;
      const data = await read.call(this);
      document.body.dataset.waiting = "yes";
      await new Promise((resolve) => window.addEventListener("resume-read", resolve, { once: true }));
      return data;
    };
  });
  await rebuild.click();
  await expect(page.locator("body")).toHaveAttribute("data-waiting", "yes", { timeout: 30000 });
  await expect(status).toContainText("Rendering page 238");
  await page.getByRole("button", { name: "19 Nov 2025", exact: true }).click();
  await expect(matches).toHaveText("0 of 2 originals matched");
  await page.evaluate(() => window.dispatchEvent(new Event("resume-read")));
  await expect(rebuild).toBeDisabled();
  await expect(canvas).toHaveCount(0);
  await expect(status).toHaveCount(0);
  console.log("Verified changed file, differing pixels and cancellation during a report switch.");
}

async function review(page: Page) {
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const entry = page.getByRole("textbox", { name: /Transcribe this selection/ });
  const field = page.getByLabel("Field to read");
  const link = page.getByRole("button", { name: /^Link / });
  const dialogs: string[] = [];
  page.on("dialog", async (d) => {
    dialogs.push(d.message());
    if (d.message().startsWith("Replace the current field")) await d.accept();
    else await d.dismiss();
  });
  async function cancel(name: string, original: Field, text: string) {
    await entry.fill(text);
    await button(name).click();
    assert.match(dialogs.shift() ?? "", /Discard the unlinked transcription/);
    await expect(entry).toHaveValue(text);
    await expect(field).toHaveValue(original);
  }

  const expected: { record: RecordId; region: number; key: Field; entered: string }[] = [];
  for (const record of order) {
    const source = records[record];
    await page.locator('input[accept*="pdf"]').setInputFiles(pdf(record));
    await expect(page.getByText("Original PDF verified")).toBeVisible({ timeout: 30000 });
    await expect(page.getByText(`${source.title}. Its file hash matches`)).toBeVisible();
    if (record === "molvan") {
      const number = page.getByRole("textbox", { name: "Page", exact: true });
      await number.fill("238");
      await number.press("Enter");
      const editor = page.getByRole("group", { name: "Page 238 crop editor" });
      await editor.scrollIntoViewIfNeeded();
      const box = await editor.boundingBox();
      assert(box);
      // Hand-select the digits, omitting both headings and the year. The
      // picker renders at a different scale than the registered row.
      const point = (x: number, y: number) =>
        page.mouse.move(box.x + (x / 1348) * box.width, box.y + (y / 953) * box.height);
      await point(710, 465);
      await page.mouse.down();
      await point(800, 495);
      await page.mouse.up();
      await expect(page.getByText(/cuts through the Molvan amount/)).toBeVisible();
      await expect(field).toHaveCount(0);
      await expect(entry).toHaveCount(0);
      // Clear the clipped box so its resize handles won't intercept the new drag.
      await editor.press("Escape");
      await expect(button("Clear selection")).toBeDisabled();
      await point(710, 450);
      await page.mouse.down();
      await point(800, 495);
      await page.mouse.up();
      await expect(field).toHaveValue("millions");
      await expect(field.locator("option")).toHaveCount(1);
      await entry.fill("39.8");
      await expect(link).toBeDisabled();
      await expect(page.getByText(/The checked field is ₹39,80,000/)).toBeVisible();
      await entry.fill("3.98");
      await expect(link).toBeEnabled();
      await entry.fill("");
    }
    if (record !== "molvan") {
      const editor = page.getByRole("group", { name: "Page 1 crop editor" });
      await editor.press("Enter");
      await expect(page.getByText(/No complete registered term/)).toBeVisible();
      await expect(field).toHaveCount(0);
      await expect(entry).toHaveCount(0);
      await button("Next page").click();
      const dates = page.getByRole("group", { name: "Page 2 crop editor" });
      await dates.evaluate((el) => el.scrollIntoView({ block: "start" }));
      const box = await dates.boundingBox();
      assert(box);
      const point = (x: number, y: number) =>
        page.mouse.move(box.x + (x / 953) * box.width, box.y + (y / 1348) * box.height);
      await point(618, 42);
      await page.mouse.down();
      await point(880, 114);
      await page.mouse.up();
      await expect(field).toHaveValue("deadline");
      await expect(field.locator("option")).toHaveCount(1);
      await cancel("Next page", "deadline", record === "november" ? "19-11-2025" : "31-01-2026");
      await expect(dates).toBeVisible();
      await expect(page.getByRole("textbox", { name: "Page", exact: true })).toHaveValue("2");
      await entry.fill("");
    }
    const shortcuts = record === "molvan" ? filing : areas;
    assert.equal(shortcuts.length, source.regions.length);
    for (const [region, { label, fields }] of shortcuts.entries()) {
      const area = source.regions[region];
      await button(label).click();
      await expect(button(label)).toHaveAttribute("aria-pressed", "true");
      const canvas = page.locator("figure canvas");
      await expect(canvas).toBeVisible({ timeout: 30000 });
      await expect(canvas).toHaveAttribute("aria-label", area.location);
      assert.deepEqual(
        await canvas.evaluate((c: HTMLCanvasElement) => [c.width, c.height]),
        area.frame,
      );
      await expect(field).toHaveValue(fields[0]);
      assert.deepEqual(
        await field.locator("option").evaluateAll((opts) => opts.map((o) => o.getAttribute("value"))),
        fields,
      );
      for (const key of fields) {
        await field.selectOption(key);
        const entered =
          key === "submissionEnd" ? (record === "november" ? "19-11-2025" : "31-01-2026") : values[key];
        if (record === "january" && key === "three") {
          await cancel(areas[2].label, key, "240000");
          await expect(button(label)).toHaveAttribute("aria-pressed", "true");
          await expect(link).toBeDisabled();
          await expect(page.getByText(/The checked field is/)).toBeVisible();
          await expect(page.locator("#rule-three")).toHaveValue("2400000");
        }
        await entry.fill(entered);
        await expect(link).toBeEnabled();
        await link.click();
        if (record === "january") assert.match(dialogs.shift() ?? "", /Replace the current field/);
        expected.push({ record, region, key, entered });
        if (record === "january" && key === "submissionEnd") {
          const mixed = await report(page);
          assert.equal(mixed.sourceChecks.length, 1);
          const [check] = mixed.sourceChecks;
          assert(check.incompatible && !check.approved);
          assert.match(check.reason, /different tenders/);
          assert.deepEqual(mixed.result, { status: "abstain", reason: check.reason });
          assert.equal(mixed.input, null);
          await expect(page.locator("#result")).toHaveAttribute("data-status", "abstain");
          await expect(page.locator("#tender").getByText(check.reason)).toBeVisible();
          await expect(page.getByRole("checkbox", { name: /same notice and revision/ })).toHaveCount(0);
        }
      }
    }
    const data = await report(page, record === "january");
    assert.equal(data.observations.length, expected.length);
    assert.deepEqual(Object.keys(data.published).sort(), [...new Set(["molvan", record])].sort());
    assert.equal(data.published.molvan.url, records.molvan.url);
    assert.equal(data.published[record].url, source.url);
    assert.equal(data.recorded.length, record === "molvan" ? 2 : 8);
    assert.equal(data.publicComparisons.length, 1);
    assert.doesNotMatch(data.publicComparisons[0].note, /Hypothetical/);
    await expect(page.getByText("Public comparison · Molvan Approach Road")).toBeVisible();
    await expect(page.getByLabel("Recorded field").locator("option")).toHaveCount(data.recorded.length);
    for (const [i, { record: id, region, key, entered }] of expected.entries()) {
      const row = data.observations[i];
      const area = records[id].regions[region];
      assert("method" in row && row.method === "manual");
      assert.equal(row.field, key);
      assert.equal(row.source.sha256, records[id].sha256);
      assert.equal(row.source.issuer?.url, records[id].url);
      assert.equal(row.source.page, area.page);
      assert.deepEqual(row.source.box, area.boxes.at(-1));
      assert.deepEqual(row.source.citation, {
        record: id,
        region,
        ...area,
        scale: citationScale,
        renderer: "PDF.js",
      });
      const { target } = questions[key];
      const value = deskValue(key, entered);
      assert(value);
      assert.deepEqual(
        row.applications.map((a) => [a.target, a.method, a.entered, a.value]),
        [[target, "verified", entered, value]],
      );
      if (id === record || isWork(target)) {
        const cell = isWork(target) ? data.draft.works[0][target] : data.draft.rules[target];
        assert.deepEqual(cell, { text: value, origin: { kind: "verified", ref: row.id } });
      }
    }
    assert.deepEqual(data.sourceChecks, []);
    if (record !== "molvan")
      assert.equal(data.result.status, record === "november" ? "review" : "accept");
    assert.deepEqual(dialogs, []);
    await button("Remove document").click();
    console.log(
      `${record}: verified shortcuts, manual links and report (${expected.length} total fields)`,
    );
  }
}

const browser = await target.launch();
try {
  // Firefox rejects the navigation before Playwright can fulfill an
  // intercepted request when offline. Keep the same loopback allowlist,
  // no redirects, no service workers and no WebSockets on all three.
  const context = await browser.newContext({ offline: target !== firefox, serviceWorkers: "block" });
  const errors: string[] = [];
  context.on("weberror", (e) => errors.push(e.error().message));
  await context.routeWebSocket("**/*", (socket) => {
    errors.push("Unexpected WebSocket");
    return socket.close();
  });
  // Only proxy static files from the loopback export. Never forward browser data or redirects.
  await context.route("**/*", async (route, req) => {
    const url = new URL(req.url());
    const path = url.pathname.slice(base.pathname.length);
    if (url.href.startsWith(base.href) && req.method() === "HEAD") return route.abort("aborted");
    // The desk starts read.js to check local cache size. No inference kernels or weights.
    if (
      !url.href.startsWith(base.href) ||
      req.method() !== "GET" ||
      !/^(?:review\/|report\/|cpu\/read\.js|(?:mark|works)\.svg|_next\/static\/[\w./-]+\.(?:js|css|woff2?)|pdf\/[\w./-]+|(?:(?:review|report|demo|case|evaluation)\/)?(?:index|__next[\w.-]*)\.txt)$/.test(
        path,
      )
    ) {
      errors.push(
        `Unexpected ${req.method()} (${req.resourceType()}) ${url.origin === base.origin ? path : "external"}`,
      );
      return route.abort();
    }
    url.search = "";
    const response = await context.request.get(url.href, { maxRedirects: 0 });
    if (!response.ok()) errors.push(`${path}: HTTP ${response.status()}`);
    await route.fulfill({ response });
    await response.dispose();
  });
  if (!pixels) {
    const page = await context.newPage();
    await page.goto(new URL("review/", base).href, { waitUntil: "networkidle" });
    await review(page);
  }
  // The desk deliberately protects unconfirmed downloads on navigation.
  const inputs = await publicInputs(await context.newPage());
  await context.unrouteAll({ behavior: "wait" });
  assert.deepEqual(errors, []);
  if (inputs) {
    console.log(
      JSON.stringify({
        engine: target.name(),
        version: browser.version(),
        pdfSha256: records.molvan.sha256,
        november: inputs[0],
        january: inputs[1],
        matches: inputs[0] === november.observations[0].rgbSha256,
      }),
    );
  }
} finally {
  await browser.close();
}
