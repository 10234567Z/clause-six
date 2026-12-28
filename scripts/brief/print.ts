import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { replay, type TableId } from "../analysis.ts";
import { publishedLocations, subsets, type Subset } from "../traces.ts";
import { sourceTraces } from "../source-traces.ts";
import { browserReports } from "../browser-reports.ts";
import { dateGap } from "../../src/records/case.ts";
import sources from "../../src/records/sources.json" with { type: "json" };
import { repository, site, model } from "../../src/site.ts";
import { minMargin, normalize } from "../../src/reading/protocol.ts";

const args = process.argv.slice(2);
const preview = args[0] === "--preview";
if (preview) args.shift();
if (args.length !== 1 || !args[0].endsWith(".pdf"))
  throw Error("Usage: node scripts/brief/print.ts [--preview] path/to/brief.pdf");

const labels = {
  rupees: "Stress · rupees",
  holdout: "Unseen · rupees",
  millions: "Filing · INR million",
  years: "Filing · year",
  dateContext: "Goa · context",
  dateDetail: "Goa · detail",
  dateAcross: "Goa · across crops",
  fact: "TableVQA · claims",
  number: "TableVQA · numbers",
  chart: "ChartQA · numbers",
} satisfies Record<TableId, string>;

function published() {
  const manifest = readFileSync("evidence/SHA256SUMS", "utf8").split("\n");
  const selected = subsets.filter((s) =>
    manifest.some((line) => line.endsWith(`  ${s}/predictions.jsonl`)),
  );
  if (!selected.length) throw Error("No published subsets");
  return selected;
}
const scopes = preview ? published() : subsets;
const { tables, extra } = preview ? replay(scopes) : replay();
const [november, january] = browserReports();
if (november.seconds !== january.seconds || november.seconds <= 0)
  throw Error("Expected both reports to use the same browser readings");
const elapsed = Math.round(november.seconds);
const browserTime = `${Math.floor(elapsed / 60)} min ${elapsed % 60} s`;
const lost = sourceTraces().find((r) => r.id === "january-three");
if (
  !lost ||
  lost.assessment.reason !== "disagree" ||
  lost.reads[0].text + "0" !== lost.checked ||
  lost.assessment.values[1] !== lost.checked
)
  throw Error("Revisit the lost-zero example");
const escape = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const link = (url: string, text: string) => `<a href="${url}">${text}</a>`;
const ref = (path: string, text: string) => link(`${repository}/blob/main/${path}`, text);
function response(scope: Subset, id: string) {
  const row = publishedLocations(scope).find((r) => r.id === id);
  if (!row) throw Error(`Missing response: ${id}`);
  return ref(`evidence/${scope}/predictions.jsonl#L${row.line}`, id);
}
const data = (path: string, mime: string) =>
  `data:${mime};base64,${readFileSync(path).toString("base64")}`;
const font = (name: string, style = "normal") =>
  `@font-face{font-family:${name};font-weight:100 900;font-style:${style};src:url(${data(
    `node_modules/@fontsource-variable/${name}/files/${name}-latin-wght-${style}.woff2`,
    "font/woff2",
  )})}`;
const header = `<header><img alt="" src="${data("public/mark.svg", "image/svg+xml")}"/>
  <b>Clause Six</b><small>${preview ? "Preview &nbsp; / &nbsp; " : ""}BharatGen Patram Innovision Hackathon &nbsp; / &nbsp; Track 3</small></header>`;
const footer = (n: number, links: string[]) =>
  `<footer>${links.join(" · ")}<small>0${n} / 02</small></footer>`;
const percent = (x: number | null) => (x === null ? "—" : `${Number((100 * x).toFixed(1))}%`);

const rows = (Object.keys(labels) as TableId[])
  .map((key) => {
    const t = tables[key];
    if (!t && preview) return "";
    if (!t) throw Error(`Missing table: ${key}`);
    const gate = t.examples[0].gate;
    const first = t.scores.find((r) => r.gate === "direct")!;
    const rule = t.scores.find((r) => r.gate === gate)!;
    const match = t.budget.find((r) => r.gate === gate)!;
    const expected = rule.accepted ? match.randomErrors : 0;
    if (expected === null) throw Error(`Missing random expectation: ${key}`);
    return `<tr><th>${labels[key]}</th><td>${rule.total}</td>
    <td>${first.accepted} / ${first.errors}</td><td>${gate}</td>
    <td>${rule.accepted}</td><td>${rule.errors}</td><td>${percent(rule.accuracy)}</td>
    <td>${percent(rule.manualShare)}</td>
    <td>${match.rankedErrors}</td><td>${expected.toFixed(2)}</td></tr>`;
  })
  .join("");

function failure() {
  const example = tables.rupees?.examples.find((r) => r.id === "work-02-stress");
  if (!example) return "";
  if (example.reason !== "disagree" || example.values.includes(example.expected))
    throw Error("Revisit the stress example");
  return `<p class="note failure"><b>Why check the original?</b> On synthetic ${response("stress", example.id)},
    Patram returned ${example.raw.map(escape).join(" and ")}. The reference is ${escape(example.expected)}.
    Neither reading is right. An unresolved amount stays open to any positive whole-rupee value.</p>`;
}

function agreementError() {
  if (!tables.number) return "";
  const id = "number-013";
  const example = tables.number.examples.find((r) => r.id === id);
  const agreement = tables.number.scores.find((r) => r.gate === 0);
  if (
    example?.raw.join("/") !== "14/14" ||
    example.expected !== "16" ||
    !agreement?.failures.includes(id) ||
    example.gate !== minMargin ||
    example.status !== "review" ||
    example.reason !== "weak"
  )
    throw Error("Revisit the TableVQA agreement error");
  return `On ${response("public", id)}, both prompts gave 14 for 16. Gap ${minMargin} sent it to review.`;
}

function holdout() {
  const t = tables.holdout;
  if (!t) return "";
  const first = t.scores.find((r) => r.gate === "direct")!;
  const pair = t.scores.find((r) => r.gate === 0)!;
  const match = t.budget.find((r) => r.gate === 0)!;
  const ranked = t.examples
    .filter((r, i) => !t.traces[i].details[0].truncated && normalize("rupees", r.raw[0]) !== null)
    .sort((a, b) => b.margins[0]! - a.margins[0]!)
    .slice(0, pair.accepted);
  const shared = ranked.filter((r) => r.status === "accept").length;
  const miss = t.examples.find((r) => r.id === pair.failures[0]);
  if (
    !miss?.wrong ||
    !miss.answer ||
    miss.gate !== 0 ||
    pair.errors !== 1 ||
    match.rankedErrors !== 1 ||
    match.failures[0] === miss.id ||
    shared >= pair.accepted
  )
    throw Error("Revisit the holdout comparison");
  const amount = (s: string) => Number(s).toLocaleString("en-IN");
  return `<h3>What happened on new works?</h3>
    <p>On ${first.total} new synthetic works, agreement and ranking each accepted ${pair.accepted} (${shared} in common).
    <b>Each missed a different work.</b> ${link(`${site}/evaluation/#answer/holdout/0/${miss.id}`, "Both prompts")} read ${amount(miss.answer)} for ${amount(miss.expected)}.
    First prompts took ${first.seconds} model seconds; second prompts added ${(pair.seconds - first.seconds).toFixed(3)}.</p>`;
}

function study() {
  if (!extra.decisions || !tables.rupees) return "";
  const direct = extra.decisions.find((r) => r.gate === "direct")!;
  const all = extra.decisions.find((r) => r.gate === 0 && !r.targeted)!;
  const stop = extra.decisions.find((r) => r.gate === 0 && r.targeted)!;
  const planned = extra.decisions.find((r) => r.gate === minMargin && r.targeted)!;
  const baseline = extra.decisions.find((r) => r.gate === minMargin && !r.targeted)!;
  if (stop.errors !== all.errors || planned.accepted !== baseline.accepted)
    throw Error("Revisit the inspection comparison");
  const strict = tables.rupees.scores.find((r) => r.gate === minMargin)!;
  const claims = tables.fact?.budget.find((r) => r.gate === 0);
  const comparison = claims
    ? `At ${claims.accepted} claims each, agreement alone made <b>${claims.errors} errors</b> vs ${claims.rankedErrors} for ranking on partly different selections.`
    : "";
  return `<aside><h2>When can the reviewer stop?</h2>
    <p>We tested January’s thresholds with verified dates. In each of four image conditions the same eight synthetic stress works yielded 8 singles, 28 pairs and 56 triples.
    One prompt settled ${direct.accepted} of ${stop.total} correlated cases automatically (${direct.errors} errors).</p>
    <p>Assume perfect checks. Stop when no open amount can change the result. Across all orders, <b>planned gap ${minMargin}</b> averaged
    ${planned.randomChecks} checks vs ${baseline.checks} exhaustive (${planned.accepted} automatic).
    <b>Retrospective agreement:</b> checking all declines took ${all.checks} checks (${all.accepted} automatic).
    Early stopping averaged ${stop.randomChecks} checks (${stop.accepted} automatic). Both made ${stop.errors} errors. We did not time reviewers.</p></aside>
    <div class="columns"><div>${holdout()}</div>
    <div><h3>Can both prompts be wrong?</h3>
    <p>${comparison} ${agreementError()} Small samples and repeated layouts limit transfer.</p></div></div>
    <p class="note choice">Gap ${minMargin} accepted ${strict.accepted}/${strict.total} stress amounts. We chose agreement for work values and years after stress, before follow-up.
    Next: test new issuers and scripts against manual review for errors and minutes per file.</p>`;
}

const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<title>Clause Six | Patram Innovision Hackathon · Track 3</title>
<style>${font("newsreader")}${font("newsreader", "italic")}${font("hanken-grotesk")}
${readFileSync(new URL("./print.css", import.meta.url), "utf8")}</style>
<body><article>${header}
<main>
<h1>Which detail could<br><em>change the decision?</em></h1>
<p class="lead">In Indian public works tenders, a missing completion day can matter as much as a missing zero.
Clause Six shows a reviewer which fact to verify before accepting a contractor’s experience value.</p>
<aside class="dark">
<small>Unscored case &nbsp; / &nbsp; BARC Tarapur · January notice · page 3</small>
<h2>Patram dropped a zero.</h2>
<div class="trace"><div>First prompt<b>${escape(lost.reads[0].text)}</b></div>
<div>Second prompt<b>${escape(lost.reads[1].text)}</b></div>
<div>Checked minimum per work<b>INR ${Number(lost.checked).toLocaleString("en-IN")}</b></div></div>
<p>The first reading cuts the threshold tenfold for the three-work route. The two readings disagree after parsing Indian digit groups, so the desk sends the clause to review.</p>
</aside>
<h2>One road, two deadlines, ${dateGap} days apart</h2>
<p>Both notices require similar work in seven years: one worth 48 lakh, two worth 36 lakh each or three worth 24 lakh each. Clause 5 counts charged client materials and excludes free supplies. Clause 6 adds 7% a year without compounding. It leaves partial years open.</p>
<p>Krishna Buildspace reports INR 3.98 million for Molvan Approach Road in Surat, finished in 2022.
For one work at the printed amount, we test 365 dates under whole anniversaries and day proration. Starting in April, as the filing suggests, gives the same conclusions.</p>
<div class="columns dates">
<div><h3>19 Nov 2025 &nbsp; / &nbsp; Check the date</h3>
<p>A 19 November 2022 finish clears both ways. From 20 November to 9 December only proration clears. From 10 December both fall short.</p></div>
<div><h3>31 Jan 2026 &nbsp; / &nbsp; Year suffices</h3>
<p>Even the latest finish earns three years. Testing INR 5,000 below the rounded figure still gives 39.75 × 1.21 = 48.0975 lakh.</p></div></div>
<p class="note">Historical amount check only. The filing postdates November and rounds to two decimals. It establishes neither a bid nor certified value, similar scope or eligibility.</p>
<h2>From selected pixels to a review request</h2>
<div class="columns">
<div><p>${link(model + "/tree/02bef1fe7f87ee19288aacca852a7314567e3d96", "BharatGen Patram1.5-7B")} (02bef1f), via
${link("https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/tree/9e18547c423aee9832f3c183c054848e1b052dc0", "marutichintan’s MLX 4-bit release")} (9e18547), encodes a 378 × 378 crop.
Two greedy prompts share only the image context. Accept matching complete answers; full dates and clauses also need gap ${minMargin}. Abstain if neither parses. Send other cases to review.</p></div>
<div><p>Linux CPU tests use NumPy and AVX2. In ${link(site + "/report/#browser-run", "one Chromium run")}, WebAssembly read both Molvan fields locally in ${browserTime} after setup.
Rendering and arithmetic can change answers. A person chooses what to apply. Exact calculations flag inputs that can reverse the outcome.</p></div></div>
${failure()}
</main>
${footer(1, [link(sources.molvan.url + "#page=238", "Filing p. 238"), link(sources.november.url + "#page=2", "Nov. deadline"), link(sources.november.url + "#page=3", "Terms"), link(sources.january.url + "#page=2", "Jan. deadline"), link(sources.january.url + "#page=3", "Terms"), ref(`evidence/records/predictions.jsonl#L${lost.line}`, "Trace"), ref("docs/model.md", "Model"), link(site + "/case/", "Try the case")])}
</article>
<article class="results">${header}<main>
<h1>Which readings <em>slip through?</em></h1>
<p>Simulated routing. Accuracy = correct, supported / accepted (— if none). Guesses on erased fields count as errors. Manual = review + abstention. Reviewers still approve desk proposals.</p>
<div class="matrix">
<div class="reserve"><table><thead><tr><th colspan="2">Native CPU</th><th>First only</th><th colspan="5">Two readings</th><th colspan="2">First-only errors</th></tr>
<tr><th>Field</th><th>N</th><th>Accept / err.</th><th>Gap</th><th>Accept</th><th>Err.</th><th>Acc.</th><th>Manual</th><th>Ranked</th><th>Random</th></tr></thead>
<tbody>${rows}</tbody></table></div>
<p class="note"><b>Gap 0</b> requires normalized agreement. <b>Gap ${minMargin}</b> also requires the top logit to beat the runner-up by at least ${minMargin} on every content token in both readings. The gap is uncalibrated.</p>
<p class="note"><b>Matched budget.</b> Rank valid first answers by minimum gap, highest first. Match the two-reading accepted count retrospectively. Random gives expected errors for a uniform subset of that size (zero if empty).</p>
<p class="note"><b>Sampling.</b> Filing fields share rows. People locate Goa dates for detail crops. Across crops uses prompt one per view vs context alone. TableVQA-Bench (paired claims, short numbers) and ChartQA are subsets. Do not pool rows.</p>
</div>
${study()}
<section><h3>Reproduce from the ${link(repository, "repository")} &nbsp; / &nbsp; Node 24.14+</h3>
<p>Offline: ${preview ? `one set, <code>npm run replay -- evidence ${scopes[0]}</code>` : `<code>npm run replay</code> checks hashes and scores all six sets`}. Case: <code>node scripts/check-sources.ts</code>.<br>
Fresh ${ref("evaluation/README.md", "CPU run")}: <code>npm run evaluate</code> or check one item: <code>npm run evaluate -- --spot work-02-stress stress</code>.</p></section>
</main>${footer(2, [ref("evaluation/PROTOCOL.md", "Protocol"), ref("evaluation/FOLLOWUP.md", "Follow-up"), ref("evaluation/MATCHED.md", "Matched budget"), ref("evidence/scores.json", "Scores"), ref("scripts/scoring.ts", "Scorer"), link(site + "/review/", "Open desk")])}</article></body></html>`;

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ offline: true });
  await page.emulateMedia({ media: "print" });
  await page.setContent(html);
  const { links, clearance, reserve } = await page.evaluate(async (rowCount) => {
    await document.fonts.ready;
    if ([...document.fonts].some((font) => font.status !== "loaded")) throw Error("Font missing");
    const clearance = [];
    for (const article of document.querySelectorAll("article")) {
      const gap =
        article.clientHeight -
        parseFloat(getComputedStyle(article).paddingBottom) -
        article.querySelector("footer")!.offsetHeight -
        article.querySelector("main")!.getBoundingClientRect().bottom +
        article.getBoundingClientRect().top;
      if (gap < 6 || article.scrollWidth > article.clientWidth)
        throw Error(`Page overflow: ${gap}px to footer`);
      clearance.push(Math.floor(gap));
    }
    const table = document.querySelector("table")!;
    const reserve = table.parentElement!.clientHeight - table.getBoundingClientRect().height;
    const missing = rowCount - table.tBodies[0].rows.length;
    if (reserve < missing * table.tBodies[0].rows[0].getBoundingClientRect().height - 0.5)
      throw Error(`Insufficient space for ${missing} missing rows`);
    return { links: [...document.links].map((a) => a.href), clearance, reserve };
  }, Object.keys(labels).length);
  const bytes = await page.pdf({
    preferCSSPageSize: true,
    printBackground: true,
    displayHeaderFooter: false,
    tagged: true,
  });
  const task = getDocument({ data: new Uint8Array(bytes) });
  const pdf = await task.promise;
  if (pdf.numPages !== 2) throw Error(`Expected two pages; got ${pdf.numPages}`);
  const urls = new Set<string>();
  for (const n of [1, 2]) {
    const sheet = await pdf.getPage(n);
    const { width, height } = sheet.getViewport({ scale: 1 });
    const text = (await sheet.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join("");
    if (
      Math.abs(width - 595) > 2 ||
      Math.abs(height - 842) > 2 ||
      !text.includes(n === 1 ? lost.reads[0].text : "npm run replay")
    )
      throw Error(`Invalid dimensions or text on page ${n}`);
    for (const a of await sheet.getAnnotations()) if (a.url) urls.add(a.url);
  }
  for (const url of links) if (!urls.has(url)) throw Error(`Missing PDF link: ${url}`);
  await task.destroy();
  writeFileSync(args[0], bytes);
  console.log(
    `${args[0]}: two A4 pages, ${urls.size} links, ${Object.keys(tables).length} result rows, ${reserve} px reserved; footer clearance ${clearance.join(" / ")} px`,
  );
} finally {
  await browser.close();
}
