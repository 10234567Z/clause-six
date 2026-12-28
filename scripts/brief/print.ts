import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { replay } from "../analysis.ts";
import { checkBrief, labels, resultRows, title } from "./check.ts";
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

function published() {
  const manifest = readFileSync("evidence/SHA256SUMS", "utf8").split("\n");
  const selected = subsets.filter((s) =>
    manifest.some((line) => line.endsWith(`  ${s}/predictions.jsonl`)),
  );
  if (!selected.length) throw Error("No published subsets");
  return selected;
}
const scopes = preview ? published() : subsets;
const { tables, extra, meanLog, requests } = preview ? replay(scopes) : replay();
const [november, january] = browserReports();
if (november.seconds !== january.seconds || november.seconds <= 0)
  throw Error("Expected both reports to use the same browser readings");
const elapsed = Math.round(november.seconds);
const browserTime = `${Math.floor(elapsed / 60)} min ${elapsed % 60} s`;
const readings = sourceTraces();
const lost = readings.find((r) => r.id === "january-three");
const offered = readings.filter((r) => r.assessment.status === "accept");
const weak = readings.filter((r) => r.assessment.reason === "weak");
if (
  !lost ||
  readings.length !== 14 ||
  offered.length !== 8 ||
  offered.some((r) => !r.matches) ||
  weak.length !== 5 ||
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
const rows = resultRows(tables, preview)
  .map(
    ([label, ...values]) =>
      `<tr><th>${escape(label)}</th>${values.map((value) => `<td>${escape(value)}</td>`).join("")}</tr>`,
  )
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
    <p>Agreement and ranking each kept ${pair.accepted} of ${first.total} (${shared} shared).
    <b>One error each, on different works.</b> ${link(`${site}/evaluation/#answer/holdout/0/${miss.id}`, "Both prompts")} read ${amount(miss.answer)} for ${amount(miss.expected)}.
    First prompts: ${first.seconds.toFixed(3)} s. Second: +${(pair.seconds - first.seconds).toFixed(3)} s.</p>`;
}

function filing() {
  const { millions, years } = tables;
  if (!millions || !years) return "";
  const pairs = extra.filingPairs!.filter((r) => r.gate === 0 || r.gate === "direct");
  const n = millions.examples.length;
  if (pairs.length !== 2 || pairs.some((r) => r.total !== n || r.accepted !== n || r.errors !== 0))
    throw Error("Revisit the filing comparison");
  return `<b>Filing:</b> first prompt and agreement got ${n}/${n} pairs right. Supplied cells, one layout, Molvan excluded.`;
}

function dates() {
  if (!tables.dateAcross) return "";
  const paired = tables.dateAcross.examples.find((row) => row.id === "goa-30");
  if (paired?.raw.join("/") !== "25-07-2024/20-05-2024" || paired.expected !== "2024-05-20")
    throw Error("Revisit the inspection and completion dates");
  return `<b>Goa:</b> a person located each close-up. Across crops pairs the first readings; its baseline uses context only.
    On ${link(`${site}/evaluation/#answer/dateAcross/2/${paired.id}`, "p. 30")}, context gave the inspection date, detail the completion date.`;
}

function sensitivity() {
  const sets = [meanLog.rupees, meanLog.holdout, meanLog.chart];
  if (sets.some((set) => !set)) return "";
  const pairs = sets.map((set) => set!.find((r) => r.gate === 0)!);
  if (pairs.some((r) => r.rankedErrors !== r.errors)) throw Error("Revisit the ranking comparison");
  return `${ref("evaluation/README.md#ranking-sensitivity", "Post hoc")}, mean token log probability tied agreement alone (errors/accepts: ${pairs.map((r, i) => `${["stress", "holdout", "ChartQA"][i]} ${r.errors}/${r.accepted}`).join(", ")}).`;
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
  const negative = extra.claims?.truth.false.find((r) => r.gate === minMargin);
  if (claims && (!negative || negative.accepted || negative.total !== 29))
    throw Error("Revisit the false claims");
  const comparison = claims
    ? `At ${claims.accepted} claims each, agreement made <b>${claims.errors} errors</b> vs ${claims.rankedErrors} for ranking. Gap ${minMargin} accepted none of ${negative!.total} false claims.`
    : "";
  return `<aside><h2>When can the reviewer stop?</h2>
    <p>January terms, verified dates, eight synthetic works: clean, skewed copy, blur and interference (handwriting and false instructions). One prompt made ${direct.errors} errors in ${direct.accepted} automatic decisions. After perfect checks of referred amounts, ${direct.total - direct.afterSupportedCorrect} of ${direct.total} files still had errors.</p>
    <p>Stop once no open amount can change the result. Averaged over all orders, <b>planned gap ${minMargin}</b> took
    ${planned.randomChecks} checks vs ${baseline.checks} exhaustive (${planned.accepted} automatic).
    <b>Retrospective agreement:</b> ${stop.randomChecks} vs ${all.checks} checks (${stop.accepted} vs ${all.accepted} automatic). Both made ${stop.errors} errors. We did not time reviewers.</p></aside>
    <div class="columns"><div>${holdout()}</div>
    <div><h3>Can both prompts be wrong?</h3>
    <p>${comparison} ${agreementError()} These samples are small.</p></div></div>
    ${tables.holdout ? `<p class="note choice"><b>Holdout limitation.</b> Given perfect transcriptions, a ${ref("evaluation/holdout/README.md", "shortcut")} using only rank and final digits identifies 29 of 30 visible targets without headings. We don’t know whether Patram used it.</p>` : ""}
    <p class="note choice">Gap ${minMargin} accepted ${strict.accepted}/${strict.total} stress amounts. We chose agreement for work values and years after stress, before follow-up.
    Next: test new issuers and scripts against manual review for errors and minutes per file.</p>`;
}

const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<title>${preview ? "Preview: " : ""}${title}</title>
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
<p>The missing zero affects only the three-work option. Of ${readings.length} case fields, all ${offered.length} proposals matched references. This mismatch and ${weak.length} matching pairs below the cutoff went to review.</p>
</aside>
<h2>One road, two deadlines, ${dateGap} days apart</h2>
<p>Both notices count similar work in seven years ending the day before submission: one at 48 lakh, two at 36 lakh each or three at 24 lakh each. Clause 5 includes materials the client charges to the contractor. Clause 6 adds 7% a year without compounding. Neither specifies partial years.</p>
<p>Krishna Buildspace reports INR 3.98 million for Molvan Approach Road, Surat (2022).
We test all 365 dates by whole anniversaries and daily proration. With a ${link(sources.molvan.url + "#page=27", "March year-end (p. 27)")}, the filing’s three-year reporting window may start in April 2022. Both results hold for Apr–Dec alone.</p>
<div class="columns dates">
<div><h3>19 Nov 2025 &nbsp; / &nbsp; Check the date</h3>
<p>A 19 November 2022 finish clears both ways. From 20 November to 9 December only proration clears. From 10 December both fall short.</p></div>
<div><h3>31 Jan 2026 &nbsp; / &nbsp; Year suffices</h3>
<p>Even the latest finish earns three years. Testing INR 5,000 below the rounded figure still gives 39.75 × 1.21 = 48.0975 lakh.</p></div></div>
<p class="note">Historical amount check only. The filing postdates November and ${link(sources.molvan.url + "#page=28", "rounds to two decimals (PDF pp. 28–29)")}. It establishes neither a bid nor certified value, similar scope or eligibility.</p>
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
<p>First only accepts each valid first answer. <b>Errors = wrong or unsupported accepts</b> (including guesses on erased fields). Accuracy = supported correct / accepted (— if none). Manual = review + abstention.</p>
<div class="matrix">
<div class="reserve"><table><thead><tr><th colspan="2">Native CPU</th><th>First only</th><th colspan="5">Two readings</th><th colspan="2">First-only errors</th></tr>
<tr><th>Field</th><th>N</th><th>Accept / err.</th><th>Gap</th><th>Accept</th><th>Err.</th><th>Acc.</th><th>Manual</th><th>Ranked</th><th>Random</th></tr></thead>
<tbody>${rows}</tbody></table></div>
<p class="note"><b>Gap 0</b> requires normalized agreement. <b>Gap ${minMargin}</b> also requires the top logit to beat the runner-up by at least ${minMargin} on every content token in both readings. The gap is uncalibrated.</p>
<p class="note"><b>Matched count.</b> Retrospectively keep as many valid first answers as the two readings accepted. Rank by minimum gap, highest first. Random = expected errors for a uniform subset of that size. ${sensitivity()}</p>
<p class="note">${filing()} ${dates()} TableVQA-Bench and ChartQA subsets. Do not pool.</p>
</div>
${study()}
<section><h3>Reproduce from the ${link(repository, "repository")} &nbsp; / &nbsp; Node 24.14+ &nbsp; / &nbsp; ${requests.pairs * 2} responses · ${(requests.totalMs / 3600000).toFixed(2)} model hours</h3>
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
  const urls = await checkBrief(bytes, tables, preview);
  for (const url of links) if (!urls.has(url)) throw Error(`Missing PDF link: ${url}`);
  writeFileSync(args[0], bytes);
  console.log(
    `${args[0]}: two A4 pages, ${urls.size} links, ${Object.keys(tables).length} result rows, ${reserve} px reserved; footer clearance ${clearance.join(" / ")} px`,
  );
} finally {
  await browser.close();
}
