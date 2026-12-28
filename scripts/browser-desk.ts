/** Opt-in, from the repo root: node scripts/browser-desk.ts /private/molvan.pdf [trusted-site-base] [--crop-only]
 * Requires an exported site, Chromium and, unless checking only the crop, the
 * four original files in ~/.cache/clause-six-model.
 */
import { chromium, request, type BrowserContext, type Locator, type Page } from "@playwright/test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, realpathSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, resolve, sep } from "node:path";
import { resize } from "../reader/browser/image.ts";
import { files, repository, revision } from "../reader/browser/weights.ts";
import { deskValue, tenderRules } from "../src/desk/draft.ts";
import type { packet } from "../src/desk/evidence.ts";
import { assess, fieldGap, prompts } from "../src/reading/protocol.ts";
import { citationScale } from "../src/records/regions.ts";
import records from "../src/records/sources.json" with { type: "json" };
import { money } from "../src/ui/format.ts";
import { replayReport } from "./check-report.ts";
import { sha } from "./infer.ts";
import { sourceTraces } from "./source-traces.ts";

type Report = ReturnType<typeof packet>;
const started = performance.now();
const area = records.molvan.regions[0];
const checks = [
  { field: "millions", target: "gross", expected: "3980000" },
  { field: "year", target: "completion", expected: "2022" },
] as const;
const timeout = 30 * 60_000;

/** Optional private evidence for the browser run. Only specific controls
 * are captured. Exclude the document canvas and the selected PDF pixels. */
function proofDirectory(parent = process.env.CLAUSE_SIX_PROOF_DIR) {
  if (!parent) return null;
  assert(isAbsolute(parent), "Use an absolute path to a private directory");
  const dir = realpathSync(parent);
  const root = realpathSync(".");
  assert(dir !== root && !dir.startsWith(root + sep), "Keep browser evidence outside the checkout");
  const dest = mkdtempSync(join(dir, "browser-"));
  console.log("Private evidence:", dest);
  return dest;
}
const captures: Record<
  string,
  { sha256: string; width: number; height: number; controls: { label: string; box: number[] }[] }
> = {};
async function capture(name: string, panel: Locator) {
  if (!proof) return;
  const media = "canvas, img, iframe, video, object, embed";
  assert.equal(await panel.locator(media).count(), 0);
  await panel.scrollIntoViewIfNeeded();
  const controls = await panel.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return (
      Array.from(el.querySelectorAll("button, summary, select, input[id]"))
        // Chromium can report the expanded layout of a closed <details>.
        .filter((control) => control.checkVisibility() && control.getClientRects().length)
        .map((control) => {
          const { left, top, width, height } = control.getBoundingClientRect();
          const label =
            control.getAttribute("aria-label") ??
            (control instanceof HTMLInputElement
              ? control.id
              : control instanceof HTMLSelectElement
                ? control.selectedOptions[0]?.textContent
                : control.textContent);
          const box = [left - rect.left, top - rect.top, width, height].map((n) =>
            Math.round(n * window.devicePixelRatio),
          );
          return { label: label?.trim() ?? "", box };
        })
    );
  });
  // Also hide any media outside the panel that might overlap the control.
  const png = await panel.screenshot({
    animations: "disabled",
    caret: "hide",
    style: `${media} { visibility: hidden !important; }`,
  });
  captures[name] = {
    sha256: sha(png),
    width: png.readUInt32BE(16),
    height: png.readUInt32BE(20),
    controls,
  };
  writeFileSync(join(proof, name + ".png"), png, { flag: "wx", mode: 0o600 });
}

function log(message: string) {
  console.log(`[${((performance.now() - started) / 1000).toFixed(1)}s] ${message}`);
}

function inputs() {
  const args = process.argv.slice(2);
  const cropOnly = args.at(-1) === "--crop-only";
  if (cropOnly) args.pop();
  const [path, url = process.env.BASE || "http://127.0.0.1:4173/clause-six/", ...extra] = args;
  if (!path || extra.length)
    throw Error(
      "Usage: node scripts/browser-desk.ts /private/molvan.pdf [trusted-site-base] [--crop-only]",
    );
  const base = new URL(url);
  assert(!base.username && !base.password && !base.search && !base.hash, "Expected a clean site URL");
  assert(
    base.protocol === "https:" ||
      (base.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)),
    "Use HTTPS or local HTTP",
  );
  if (!base.pathname.endsWith("/")) base.pathname += "/";
  const pdf = statSync(path).isDirectory() ? resolve(path, "molvan.pdf") : resolve(path);
  assert.equal(sha(readFileSync(pdf)), records.molvan.sha256, "Wrong Molvan issuer PDF SHA-256");
  const model = cropOnly
    ? null
    : files.map(({ name, size }) => {
        const file = resolve(homedir(), ".cache/clause-six-model", name);
        assert.equal(statSync(file).size, size, `Wrong size: ${name}`);
        return file;
      });
  return { pdf, model, base };
}

// Only fetch static export assets. Never forward browser headers, bodies, queries or redirects.
function asset(url: URL, base: URL) {
  if (!url.href.startsWith(base.href)) return false;
  const path = url.pathname.slice(base.pathname.length);
  if (path === "cpu/read.js") return !url.search || url.search === "?v=2";
  if (url.search && !/^\?_rsc=[\w-]+$/.test(url.search)) return false;
  return (
    /^(review\/|mark\.svg|works\.svg|cpu\/(?:simd|fused)\.wasm)$/.test(path) ||
    /^_next\/static\/[\w./-]+\.(js|css|woff2?)$/.test(path) ||
    /^pdf\/(pdf\.worker\.min\.mjs|(?:cmaps|iccs|standard_fonts|wasm)\/[\w.-]+)$/.test(path) ||
    /^(?:(?:review|case|evaluation|demo)\/)?(?:index|__next[\w.-]*)\.txt$/.test(path)
  );
}

async function guard(context: BrowserContext, base: URL) {
  const client = await request.newContext();
  const errors: string[] = [];
  context.on("weberror", (event) => errors.push(`Page error: ${event.error().message.slice(0, 200)}`));
  await context.routeWebSocket("**/*", (socket) => {
    errors.push("Blocked WebSocket");
    return socket.close();
  });
  await context.route("**/*", async (route, req) => {
    const url = new URL(req.url());
    // A disconnected review never needs the speculative route probes Next
    // makes for links in the header. Keep the current page and its assets.
    if (
      req.method() === "HEAD" &&
      url.href.startsWith(base.href) &&
      /^(?:(?:case|evaluation|demo)\/)?$/.test(url.pathname.slice(base.pathname.length))
    )
      return route.abort("aborted");
    if (!["GET", "HEAD"].includes(req.method()) || !asset(url, base)) {
      const local = url.origin === base.origin ? ` ${url.pathname.slice(0, 120)}` : "";
      errors.push(`Blocked unexpected ${req.method()} (${req.resourceType()})${local}`);
      return route.abort();
    }
    url.search = "";
    try {
      const response = await client.fetch(url.href, { method: req.method(), maxRedirects: 0 });
      if (!response.ok()) throw Error(`HTTP ${response.status()}`);
      await route.fulfill({ response });
    } catch (err) {
      errors.push(`Static asset ${url.pathname}: ${String(err)}`);
      await route.abort();
    }
  });
  return { client, check: () => assert.equal(errors.length, 0, errors.join("\n")) };
}

async function selectArea(page: Page, pdf: string) {
  await page.locator('input[accept*="pdf"]').setInputFiles(pdf);
  await page.getByText("Original PDF verified").waitFor();
  await page.getByRole("button", { name: /Row 4 \+ headings/ }).click();
  const field = page.getByLabel("Field to read");
  await field.waitFor();
  await capture("filing", page.getByText("Original PDF verified").locator(".."));
  assert.deepEqual(
    await field.locator("option").evaluateAll((options) => options.map((o) => o.getAttribute("value"))),
    checks.map((c) => c.field),
  );
  const { width, height, pixels } = await page
    .locator("figure canvas")
    .evaluate((canvas: HTMLCanvasElement) => {
      const { width, height } = canvas;
      const rgba = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
      return { width, height, pixels: Array.from(rgba) };
    });
  assert.deepEqual([width, height], area.frame);
  const rgb = sha(Buffer.from(resize(new Uint8ClampedArray(pixels), width, height)));
  log(`PDF.js p.${area.page} ${width}×${height} PDF=${records.molvan.sha256} RGB=${rgb}`);
  return rgb;
}

async function waitForReader(page: Page, ready: string) {
  const error = page.locator("#model [role=alert]");
  await page.locator(ready).or(error).first().waitFor({ timeout });
  if (await error.isVisible()) throw Error(await error.innerText());
}

async function report(page: Page): Promise<Report> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save report" }).click(),
  ]);
  try {
    const data = replayReport(readFileSync(await download.path(), "utf8"));
    assert.equal(data.format, "clause-six/1");
    assert.equal(data.reader.repository, repository);
    assert.equal(data.reader.revision, revision);
    return data;
  } finally {
    await download.delete();
  }
}

function verifyRead(data: Report, i: number, rgb: string) {
  const row = data.observations[i];
  const { field, expected } = checks[i];
  const published = references[i];
  const { task, question } = published;
  assert(row && "pair" in row, `${field}: live observation missing`);
  assert.equal(row.id, i + 1);
  assert.equal(row.field, field);
  assert.equal(row.source.sha256, records.molvan.sha256);
  assert.equal(row.source.page, area.page);
  assert.deepEqual([row.source.width, row.source.height], area.frame);
  assert.deepEqual(row.source.citation, {
    record: "molvan",
    region: 0,
    ...area,
    scale: citationScale,
    renderer: "PDF.js",
  });
  assert.equal(row.rgbSha256, rgb);
  assert.equal(row.prefixCached, i === 1);
  assert.equal(row.task, task);
  assert.equal(row.question, question);
  assert.equal(row.minimumTokenGap, fieldGap(task));
  assert.deepEqual(row.prompts, prompts(task, question));
  const promptHash = sha(JSON.stringify(row.prompts));
  assert.equal(row.pair.length, 2);
  for (const read of row.pair) {
    assert.equal(read.tokens, read.margins?.length);
    assert.equal(read.margin, read.tokens ? Math.min(...read.margins!) : null);
  }
  const direct = assess(task, row.pair, "direct");
  const result = assess(task, row.pair);
  assert.deepEqual(row.assessment, result);
  const value = result.answer && deskValue(field, result.answer);
  assert.equal(row.source.issuer?.url, records.molvan.url);
  assert.equal(row.proposal.checked, expected);
  assert.equal(row.proposal.matches, value === null ? null : value === expected);
  assert.equal(row.proposal.canUse, result.status === "accept" && value === expected);
  const pair = row.pair.map((r) => r.text);
  log(
    `${field} ${row.kernel} ${row.seconds.toFixed(1)}s cached=${row.prefixCached} prompts=${promptHash}`,
  );
  log(
    JSON.stringify({
      field,
      pair,
      gaps: row.pair.map((r) => r.margin?.toFixed(3)),
      direct: direct.answer,
      publishedPDFium: published.reads.map((r) => r.text),
      status: result.status,
      reason: result.reason,
      value,
      expected,
    }),
  );
  return result.status === "accept" && value === expected;
}

async function readField(page: Page, i: number, rgb: string) {
  const { field, target, expected } = checks[i];
  const input = page.locator(`#work-1-${target}`);
  assert.equal(await input.inputValue(), "");
  await page.getByLabel("Field to read").selectOption(field);
  const options = page.getByLabel("Field to read").locator("../../..");
  await capture(`${field}-selection`, options);
  log(`Reading ${field}`);
  await page.getByRole("button", { name: "Read with Patram" }).click();
  const id = `#observation-${i + 1}`;
  if (proof) {
    const state = page.locator("#model [role=status]");
    const failedOrDone = page.locator(`#model [role=alert], ${id} > summary`);
    const stages = [
      ...(i === 0 ? ["Reading the selected pixels", "Building image context"] : []),
      "Reading the question · view 1/2",
      "Reading the question · view 2/2",
    ];
    for (const [index, title] of stages.entries()) {
      await state.filter({ hasText: title }).or(failedOrDone).first().waitFor({ timeout });
      if (await failedOrDone.count()) break;
      await capture(`${field}-stage-${index}`, page.locator("#model"));
    }
  }
  await waitForReader(page, `${id} > summary`);
  await capture(
    `${field}-answers`,
    page
      .locator('section[aria-labelledby="reader-heading"] > div[role=status]')
      .filter({ hasText: "Patram 1.5" }),
  );
  const data = await report(page);
  assert.equal(data.observations.length, i + 1);
  assert.deepEqual(data.observations[i].applications, []);
  const matches = verifyRead(data, i, rgb);
  const logEntry = page.locator(id);
  assert.deepEqual(await logEntry.locator("code").allTextContents(), [records.molvan.sha256, rgb]);
  const { task, question } = references[i];
  const contents = (await logEntry.textContent()) ?? "";
  for (const { prompt } of prompts(task, question)) assert(contents.includes(prompt));
  const use = page.getByRole("button", { name: /^Use / });
  const label = `Use ${field === "millions" ? money(expected) : expected}`;
  const offered = await use.allTextContents();
  if (!matches || offered.length !== 1 || offered[0].trim() !== label) {
    log(`${field}: left blank; expected "${label}", offered ${JSON.stringify(offered)}`);
    return false;
  }
  await page.getByRole("button", { name: label, exact: true }).click();
  assert.equal(await input.inputValue(), expected);
  assert.match((await logEntry.textContent()) ?? "", /Used proposal/);
  await capture(`${field}-applied`, page.locator("#works"));
  return true;
}

async function checkDecision(page: Page, notice: "november" | "january", used: boolean[]) {
  await page.locator("#notice").selectOption(notice);
  const data = await report(page);
  assert.deepEqual(data.draft.rules, tenderRules(notice));
  const linked = used.some(Boolean);
  assert.deepEqual(Object.keys(data.published).sort(), linked ? [notice, "molvan"].sort() : [notice]);
  assert.equal(data.published[notice].sha256, records[notice].sha256);
  if (linked) assert.equal(data.published.molvan.url, records.molvan.url);
  assert.equal(data.recorded.length, linked ? 8 : 6);
  assert.equal(data.recorded.filter((r) => r.selection.record === notice).length, 6);
  assert.equal(data.recorded.filter((r) => r.selection.record === "molvan").length, linked ? 2 : 0);
  assert.equal(data.observations.length, 2);
  for (const [i, { target, expected }] of checks.entries()) {
    const row = data.observations[i];
    const cell = data.draft.works[0][target];
    const origin = used[i] ? { kind: "patram", ref: i + 1 } : null;
    assert.deepEqual(cell.origin ?? null, origin);
    assert.deepEqual(data.fieldSources["Work 1"][i ? "completion" : "amount"], origin);
    assert.equal(cell.text, used[i] ? expected : "");
    assert.deepEqual(
      row.applications.map((a) => [a.method, a.target, a.value, a.workKey]),
      used[i] ? [["patram", target, expected, data.draft.works[0].key]] : [],
    );
  }
  const result = data.result;
  if (proof) {
    writeFileSync(join(proof, `${notice}.json`), JSON.stringify(data, null, 2) + "\n", {
      flag: "wx",
      mode: 0o600,
    });
    await capture(`${notice}-terms`, page.locator("#tender"));
    const details = page.locator("#result details").first();
    if (result.status !== "abstain" && (await details.evaluate((d) => (d as HTMLDetailsElement).open)))
      await details.locator("summary").first().click();
    await capture(`${notice}-result`, page.locator("#result"));
    if (result.status !== "abstain") {
      await details.locator("summary").first().click();
      await capture(`${notice}-calculations`, page.locator("#result"));
    }
  }
  assert.equal(await page.locator("#result").getAttribute("data-status"), result.status);
  log(
    `${notice}: ${result.status} · ${await page.locator("#result h2").innerText()} · ${
      result.status === "abstain" ? result.reason : `${result.interpretations} combinations`
    }`,
  );
  if (!used.every(Boolean)) assert.equal(result.status, "abstain");
  else if (notice === "november") {
    assert.equal(result.status, "review");
    assert.equal(result.check.field, "completionDates");
    assert(result.pass.meets && !result.fail.meets);
  } else {
    assert.equal(result.status, "accept");
    assert(result.meets);
  }
}

const { pdf, model, base } = inputs();
const proof = proofDirectory();
const references = sourceTraces().filter((r) => r.selection.record === "molvan");
for (const [i, { field, expected }] of checks.entries()) {
  assert.equal(references[i].field, field);
  assert.equal(deskValue(field, references[i].checked), expected);
}
const browser = await chromium.launch();
try {
  const context = await browser.newContext({
    serviceWorkers: "block",
    offline: true,
    ...(proof
      ? {
          deviceScaleFactor: 2,
          viewport: { width: 1360, height: 980 },
          reducedMotion: "reduce" as const,
        }
      : {}),
  });
  const { client, check } = await guard(context, base);
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(60_000);
    await page.goto(new URL("review/", base).href, { waitUntil: "networkidle" });
    check();
    const rgb = await selectArea(page, pdf);
    check();
    await page.getByRole("button", { name: "Set up Patram to read" }).click();
    await capture("setup", page.locator("#model"));
    if (model) {
      log(`Verifying local model ${revision}`);
      await page.locator("#model input[type=file]").setInputFiles(model);
      await waitForReader(page, '#model-details:has-text("Running locally from your selected files")');
      await capture("ready", page.locator("#model"));
      // Keep progress in view during both reads, with the setup instructions folded away.
      await page.locator("#model > button").click();
      assert(await page.locator("#model-details").isHidden());
      const used = [await readField(page, 0, rgb), await readField(page, 1, rgb)];
      await checkDecision(page, "november", used);
      await checkDecision(page, "january", used);
      assert(
        used.every(Boolean),
        "At least one live proposal failed verification; see diagnostics above",
      );
    }
  } finally {
    await client.dispose();
    check();
  }
} finally {
  await browser.close();
}
// Only a complete pass can produce this inventory, including the final
// network checks. Keep the report and selected controls outside the site.
if (proof) {
  const reports = model
    ? Object.fromEntries(
        ["november", "january"].map((id) => [id, sha(readFileSync(join(proof, `${id}.json`)))]),
      )
    : null;
  const result = { browser: browser.version(), model: model ? revision : null, reports, captures };
  writeFileSync(join(proof, "verified.json"), JSON.stringify(result, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
}
log(
  model
    ? "Verified two live proposals, source log, image reuse and both notice decisions."
    : "Verified the original area in the desk. No model executed.",
);
