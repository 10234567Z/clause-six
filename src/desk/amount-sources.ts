import records from "../records/sources.json" with { type: "json" };
import type { Observation } from "./evidence.ts";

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

/** Hand selections of the registered digits have the same units and
 * reference as the row shortcut. Other rows in the filing remain separate. */
export function molvanFields(source: Region) {
  const fields: ("millions" | "year")[] = [];
  if (covers(source, molvanAmount)) fields.push("millions");
  if (covers(source, molvanYear)) fields.push("year");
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
      if (covers(observation.source, molvanAmount)) areas.push(molvanAmount);
      if (observation.run?.rgbSha256) ids.push(`rgb:${observation.run.rgbSha256}`);
    }
    if (ids.some((key) => matched.has(key)) || areas.some((a) => prior.some((b) => covers(a, b))))
      return false;
    prior.push(...areas);
    for (const key of ids) matched.add(key);
    return true;
  };
}
