import records from "../records/sources.json" with { type: "json" };
import type { Observation } from "./evidence.ts";
import type { RuleKey } from "./draft.ts";

type Region = {
  sha256: string;
  page: number;
  rotation: number;
  pageSize: readonly number[];
  box: readonly number[];
};

const {
  sha256,
  regions: [first],
} = records.molvan;
// On this registered original, use the printed digits of 3.98. A hand
// selection may omit both the heading and the calendar year to its right.
const molvanAmount: Region = {
  sha256,
  page: first.page,
  pageSize: first.pageSize,
  rotation: 0,
  box: first.amountInk,
};
const molvanYear: Region = { ...molvanAmount, box: first.yearInk };

function unrotate({ pageSize, rotation, box }: Region) {
  let [width, height] = pageSize;
  let [l, t, r, b] = box;
  for (let degrees = rotation; degrees > 0; degrees -= 90) {
    [l, t, r, b] = [t, width - r, b, width - l];
    [width, height] = [height, width];
  }
  return { l: l / width, t: t / height, r: r / width, b: b / height };
}

/** The PDF shortcut and hand selection render at different scales. Compare
 * page fractions after reversing rotation. Require separate, specific crops
 * if one selection covers at least 90% of the other, even after renaming. */
function covers(a: Region, b: Region) {
  if (a.page !== b.page || a.sha256 !== b.sha256) return false;
  const x = unrotate(a),
    y = unrotate(b);
  const w = Math.min(x.r, y.r) - Math.max(x.l, y.l);
  const h = Math.min(x.b, y.b) - Math.max(x.t, y.t);
  const smaller = Math.min((x.r - x.l) * (x.b - x.t), (y.r - y.l) * (y.b - y.t));
  return w > 0 && h > 0 && w * h >= 0.9 * smaller;
}

/** Registration is directional: a tiny selection inside a single digit
 * cannot support the whole value. Any cut through it requires a new crop. */
function inkExtent(selection: Region, ink: Region) {
  if (selection.page !== ink.page || selection.sha256 !== ink.sha256) return "none";
  const x = unrotate(selection);
  const y = unrotate(ink);
  if (x.r <= y.l || x.l >= y.r || x.b <= y.t || x.t >= y.b) return "none";
  if (x.l <= y.l && x.r >= y.r && x.t <= y.t && x.b >= y.b) return "full";
  return "partial";
}

export function clipsMolvan(source: Region) {
  return [molvanAmount, molvanYear].some((ink) => inkExtent(source, ink) === "partial");
}

export function molvanFields(source: Region) {
  const fields: ("millions" | "year")[] = [];
  if (inkExtent(source, molvanAmount) === "full") fields.push("millions");
  if (inkExtent(source, molvanYear) === "full") fields.push("year");
  return fields;
}

/** A known notice may support several terms on one page. Offer only those
 * whose complete registered figures are in this hand-selected rectangle. */
export function noticeFields(source: Region) {
  const notice = [records.november, records.january].find((n) => n.sha256 === source.sha256);
  if (!notice) return null;
  const fields: RuleKey[] = [];
  for (const { page, pageSize, ink } of notice.regions) {
    if (page !== source.page) continue;
    for (const [key, box] of Object.entries(ink)) {
      const printed = { sha256: notice.sha256, page, pageSize, rotation: 0, box };
      if (inkExtent(source, printed) === "full") fields.push(key as RuleKey);
    }
  }
  return fields;
}

/** Compare only with previous works. A preset may legitimately be replaced
 * with a fresh read of that very same record on its own work. */
export function amountSelections() {
  const prior: Region[] = [];
  const matched = new Set<string>();
  return (molvan: boolean, ref?: number, observation?: Observation) => {
    const ids: string[] = [];
    const areas: Region[] = [];
    if (molvan) areas.push(molvanAmount);
    if (ref !== undefined) ids.push(`source:${ref}`);
    if (observation) {
      areas.push(observation.source);
      if (inkExtent(observation.source, molvanAmount) !== "none") areas.push(molvanAmount);
      if (observation.run?.rgbSha256) ids.push(`rgb:${observation.run.rgbSha256}`);
    }
    if (ids.some((key) => matched.has(key)) || areas.some((a) => prior.some((b) => covers(a, b))))
      return false;
    prior.push(...areas);
    for (const key of ids) matched.add(key);
    return true;
  };
}
