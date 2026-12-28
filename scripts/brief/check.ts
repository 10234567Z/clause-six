import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import type { Summary, TableId } from "../analysis.ts";
import { publishedLocations } from "../traces.ts";
import { repository as mlx, revision } from "../../reader/browser/weights.ts";
import sources from "../../src/records/sources.json" with { type: "json" };
import { model, repository, site } from "../../src/site.ts";
import { expectedErrors } from "../../src/ui/format.ts";

export const title = "Clause Six | Patram Innovision Hackathon · Track 3";
export const labels = {
  rupees: "Stress · rupees",
  holdout: "Holdout · rupees",
  millions: "Filing · INR million",
  years: "Filing · year",
  dateContext: "Goa · context",
  dateDetail: "Goa · detail",
  dateAcross: "Goa · across crops",
  fact: "TableVQA · claims",
  number: "TableVQA · numbers",
  chart: "ChartQA · numbers",
} satisfies Record<TableId, string>;

const percent = (x: number | null) => (x === null ? "—" : `${Number((100 * x).toFixed(1))}%`);
type Tables = Partial<Record<TableId, Summary>>;

export function resultRows(tables: Tables, preview = false) {
  return (Object.keys(labels) as TableId[]).flatMap((key) => {
    const t = tables[key];
    if (!t && preview) return [];
    if (!t) throw Error(`Missing table: ${key}`);
    const gate = t.examples[0].gate;
    const first = t.scores.find((r) => r.gate === "direct")!;
    const rule = t.scores.find((r) => r.gate === gate)!;
    const match = t.budget.find((r) => r.gate === gate)!;
    const expected = rule.accepted ? match.randomErrors : 0;
    if (expected === null) throw Error(`Missing random expectation: ${key}`);
    return [
      [
        labels[key],
        rule.total,
        `${first.accepted} / ${first.errors}`,
        gate,
        rule.accepted,
        rule.errors,
        percent(rule.accuracy),
        percent(rule.manualShare),
        match.rankedErrors,
        expectedErrors(expected),
      ].map(String),
    ];
  });
}

const ref = (path: string) => `${repository}/blob/main/${path}`;
function traceLink(scope: "records" | "stress" | "public", id: string) {
  const row = publishedLocations(scope).find((r) => r.id === id);
  if (!row) throw Error(`Missing published response: ${id}`);
  return ref(`evidence/${scope}/predictions.jsonl#L${row.line}`);
}

function requiredLinks(page: number, { rupees, holdout, number, chart, dateAcross }: Tables) {
  if (page === 1) {
    const links = [
      ...Object.values(sources).flatMap(({ url, regions }) =>
        regions.map(({ page }) => `${url}#page=${page}`),
      ),
      ...[27, 28].map((p) => `${sources.molvan.url}#page=${p}`),
      `${model}/tree/02bef1fe7f87ee19288aacca852a7314567e3d96`,
      `https://huggingface.co/${mlx}/tree/${revision}`,
      `${site}/report/#browser-run`,
      `${site}/case/`,
      ref("docs/model.md"),
      traceLink("records", "january-three"),
    ];
    if (rupees) links.push(traceLink("stress", "work-02-stress"));
    return links;
  }
  const links = [
    repository,
    `${site}/review/`,
    ...["README", "PROTOCOL", "FOLLOWUP", "MATCHED"].map((name) => ref(`evaluation/${name}.md`)),
    ref("evidence/scores.json"),
    ref("scripts/scoring.ts"),
  ];
  if (dateAcross) links.push(`${site}/evaluation/#answer/dateAcross/2/goa-30`);
  // The study (including its follow-up examples) appears only with stress results.
  if (rupees && number) links.push(traceLink("public", "number-013"));
  if (rupees && holdout) {
    const miss = holdout.scores.find((r) => r.gate === 0)?.failures[0];
    if (!miss) throw Error("Missing holdout agreement error");
    links.push(`${site}/evaluation/#answer/holdout/0/${miss}`, ref("evaluation/holdout/README.md"));
    if (chart) links.push(ref("evaluation/README.md#ranking-sensitivity"));
  }
  return links;
}

/** Check the delivered PDF against current replay, including every printed
 * result row. The preview is for the print command only. */
export async function checkBrief(bytes: Uint8Array, tables: Tables, preview = false) {
  const task = getDocument({ data: new Uint8Array(bytes) });
  try {
    const pdf = await task.promise;
    if (pdf.numPages !== 2) throw Error(`Expected two pages; got ${pdf.numPages}`);
    const { info } = await pdf.getMetadata();
    if ((info as { Title?: string }).Title !== (preview ? `Preview: ${title}` : title))
      throw Error("Unexpected brief title or preview");
    const urls = new Set<string>();
    for (const n of [1, 2]) {
      const sheet = await pdf.getPage(n);
      const { width, height } = sheet.getViewport({ scale: 1 });
      const text = (await sheet.getTextContent()).items.map((i) => ("str" in i ? i.str : "")).join("");
      const compact = text.replaceAll(/\s/g, "");
      if (
        Math.abs(width - 595) > 2 ||
        Math.abs(height - 842) > 2 ||
        compact.toLowerCase().includes("preview") !== preview
      )
        throw Error(`Unexpected format or preview label on page ${n}`);
      if (n === 1) {
        for (const value of ["240000", "24,00,000/-", "Molvan Approach Road", "Patram1.5-7B"])
          if (!compact.includes(value.replaceAll(" ", ""))) throw Error(`Missing ${value}`);
      } else {
        const command = preview
          ? "npm run replay -- evidence"
          : "npm run replay checks hashes and scores all six sets";
        if (!compact.includes(command.replaceAll(" ", "")))
          throw Error("Check brief replay instructions");
        const expected = resultRows(tables, preview)
          .map((cells) => cells.join(" "))
          .join("");
        if (!text.includes(expected)) throw Error("Printed results differ from the replayed table");
      }
      const pageUrls = new Set<string>();
      for (const a of await sheet.getAnnotations()) if (a.url) pageUrls.add(a.url);
      for (const url of requiredLinks(n, tables))
        if (!pageUrls.has(url)) throw Error(`Missing PDF link on page ${n}: ${url}`);
      for (const url of pageUrls) urls.add(url);
    }
    return urls;
  } finally {
    await task.destroy();
  }
}
