import { readFileSync } from "node:fs";
import { fieldGap } from "../src/reading/protocol.ts";
import { trials } from "./trials.ts";
import { subsets, type Subset } from "./traces.ts";
import {
  type FieldTrial,
  type Trial,
  field,
  sweep,
  equalBudget,
  factPairs,
  claimOrder,
  filingPairs,
  dateViews,
  decisionStudy,
} from "./scoring.ts";

function summarize(rows: FieldTrial[]) {
  const examples = rows.map((t) => {
    const gate = fieldGap(t.task);
    return {
      id: t.id,
      gate,
      source: t.label.sourceId ?? t.label.transformation,
      expected: t.label.answer,
      raw: t.reads.map((r) => r.text),
      margins: t.reads.map((r) => r.margin),
      ...field(t, gate),
    };
  });
  // Supply the web inspector with the remaining fields needed to assess
  // each answer at a chosen gate. Keep the published JSON format stable.
  const traces = rows.map(({ task, reads, label }) => {
    const info = (r: FieldTrial["reads"][number]) => ({
      seconds: r.seconds,
      tokens: r.tokens,
      truncated: r.truncated,
      cached: r.prefixCached,
    });
    return {
      task,
      erased: label.occluded === true,
      details: [info(reads[0]), info(reads[1])] as const,
    };
  });
  return { scores: sweep(rows), budget: equalBudget(rows), examples, traces };
}
export type Summary = ReturnType<typeof summarize>;
export type TableId =
  | "fact"
  | "number"
  | "chart"
  | "rupees"
  | "holdout"
  | "millions"
  | "years"
  | "dateContext"
  | "dateDetail"
  | "dateAcross";

/** Count the original requests once, before splitting by task or pairing
 * two first answers across crops. The native reader logs seconds to three decimals. */
function requestTotals(batches: ReadonlyMap<Subset, Trial[]>) {
  let pairs = 0;
  let firstMs = 0;
  let secondMs = 0;
  let reused = 0;
  for (const rows of batches.values()) {
    for (const { reads } of rows) {
      const [first, second] = reads;
      pairs++;
      firstMs += Math.round(first.seconds * 1000);
      secondMs += Math.round(second.seconds * 1000);
      if (first.prefixCached) reused++;
    }
  }
  const totalMs = firstMs + secondMs;
  if (!Number.isSafeInteger(totalMs)) throw Error("Unsafe total model time in milliseconds");
  return { pairs, reused, firstMs, secondMs, totalMs };
}

function byCondition(items: Trial[]) {
  return Object.fromEntries(
    [...Map.groupBy(items, (i) => i.label.variant!)].map(([k, rows]) => [k, sweep(rows)]),
  );
}

/** Shared by the offline scorer and static site. Load only requested first
 * responses; the original flat report format is also used for scoped replay. */
export function analyze(root: string, scopes: readonly Subset[]) {
  if (
    !Array.isArray(scopes) ||
    !scopes.length ||
    new Set(scopes).size !== scopes.length ||
    [...scopes].some((scope) => !subsets.includes(scope))
  )
    throw Error("Select one or more distinct evaluation scopes: " + subsets.join(", "));
  const tables: Partial<Record<TableId, Summary>> = {};
  const fields = new Map<TableId, FieldTrial[]>();
  // Recompute this post-hoc comparison on replay. Keep it out of the frozen
  // scores, the field rules and the selection of any threshold.
  const meanLog: Partial<Record<TableId, ReturnType<typeof equalBudget>>> = {};
  const extra: {
    pairs?: ReturnType<typeof factPairs>;
    claims?: ReturnType<typeof claimOrder>;
    chartGroups?: Record<string, ReturnType<typeof sweep>>;
    conditions?: ReturnType<typeof byCondition>;
    holdoutConditions?: ReturnType<typeof byCondition>;
    holdoutVisible?: ReturnType<typeof sweep>;
    holdoutErased?: ReturnType<typeof sweep>;
    decisions?: ReturnType<typeof decisionStudy>;
    filingPairs?: ReturnType<typeof filingPairs>;
    dateChanges?: ReturnType<typeof dateViews>["changes"];
  } = {};
  const data: Record<string, unknown> = {};
  function add(name: TableId, rows: FieldTrial[]) {
    fields.set(name, rows);
    const table = summarize(rows);
    tables[name] = table;
    meanLog[name] = equalBudget(rows, "meanLogprob");
    data[name] = table.scores;
    data[name + "Budget"] = table.budget;
    data[name + "ById"] = table.examples;
  }
  function record<K extends keyof typeof extra>(key: K, value: (typeof extra)[K]) {
    extra[key] = value;
    data[key] = value;
  }
  const batches = new Map(scopes.map((name) => [name, trials(root, name)]));
  const requests = requestTotals(batches);
  const items = batches.get("public");
  if (items) {
    const facts = items.filter((i) => i.task === "fact");
    add("fact", facts);
    add(
      "number",
      items.filter((i) => i.task === "number"),
    );
    record("pairs", factPairs(facts));
    // Diagnostic shown on replay, outside the frozen report and gate selection.
    extra.claims = claimOrder(facts);
  }
  const chart = batches.get("chart");
  if (chart) {
    add("chart", chart);
    record(
      "chartGroups",
      Object.fromEntries(
        ["year", "quantity"].map((k) => [k, sweep(chart.filter((i) => i.label.variant === k))]),
      ),
    );
  }
  const stress = batches.get("stress");
  if (stress) {
    add("rupees", stress);
    record("conditions", byCondition(stress));
    record("decisions", decisionStudy(stress));
  }
  const holdout = batches.get("holdout");
  if (holdout) {
    add("holdout", holdout);
    record("holdoutConditions", byCondition(holdout));
    record("holdoutVisible", sweep(holdout.filter((i) => !i.label.occluded)));
    record("holdoutErased", sweep(holdout.filter((i) => i.label.occluded)));
  }
  const filing = batches.get("filing");
  if (filing) {
    add(
      "millions",
      filing.filter((t) => t.task === "decimal"),
    );
    add(
      "years",
      filing.filter((t) => t.task === "year"),
    );
    record("filingPairs", filingPairs(filing));
  }
  const dates = batches.get("dates");
  if (dates) {
    const { context, detail, across, changes } = dateViews(dates);
    add("dateContext", context);
    add("dateDetail", detail);
    add("dateAcross", across);
    record("dateChanges", changes);
  }
  return { data, tables, extra, meanLog, fields, requests };
}

export const serialize = (data: Record<string, unknown>) => JSON.stringify(data, null, 2) + "\n";

/** Never display numbers from an unchecked report. For one set compare only
 * its own keys so the other sets do not have to be read from disk. */
export function replay(scopes: readonly Subset[] = subsets) {
  const result = analyze("evidence", scopes);
  const published = readFileSync("evidence/scores.json", "utf8");
  const all = JSON.parse(published);
  const expected = subsets.every((s) => scopes.includes(s))
    ? published
    : serialize(Object.fromEntries(Object.keys(result.data).map((k) => [k, all[k]])));
  if (serialize(result.data) !== expected) throw Error("Replay differs from the published scores");
  return result;
}
