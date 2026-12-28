import type {
  AmountBand,
  Check,
  Convention,
  Decision,
  DecisionInput,
  Valuation,
  Witness,
} from "./index.ts";
import { LIMITS, requireValid, validate } from "./validate.ts";

export { LIMITS };
type Case = ReturnType<typeof validate>;
type Work = Case["works"][number];
type Choice = { valuation: Valuation; amount: bigint };
type Axis = Pick<Check, "id" | "document" | "field"> & {
  values: (string | boolean)[];
  stride: number;
  intervals?: AmountBand[];
};

// ISO dates at UTC midnight. A Feb 29 anniversary falls on Feb 28 in
// non-leap years, including when shifting submission back for the window.
function shiftTime(date: string, years: number) {
  const year = Number(date.slice(0, 4)) + years;
  const shifted = Date.UTC(year, Number(date.slice(5, 7)) - 1, Number(date.slice(8)));
  return date.endsWith("-02-29") && new Date(shifted).getUTCMonth() === 2
    ? shifted - 86400000
    : shifted;
}

function age(date: string, asOf: string) {
  let completedYears = Number(asOf.slice(0, 4)) - Number(date.slice(0, 4));
  if (shiftTime(date, completedYears) > Date.parse(asOf)) completedYears--;
  const anniversary = shiftTime(date, completedYears);
  return {
    completedYears,
    elapsedDays: (Date.parse(asOf) - anniversary) / 86400000,
    anniversaryDays: (shiftTime(date, completedYears + 1) - anniversary) / 86400000,
  };
}

function ratio(span: ReturnType<typeof age>, basisPoints: bigint, convention: Convention) {
  const days = BigInt(span.anniversaryDays);
  const duration =
    BigInt(span.completedYears) * days + BigInt(convention === "prorated" ? span.elapsedDays : 0);
  const denominator = 10000n * days;
  return { numerator: denominator + basisPoints * duration, denominator };
}

// The outcome for an unknown positive integer amount changes only when a
// countable threshold is crossed. Reverse simple uplift and round UP. The
// union over dates and conventions partitions the full positive line exactly.
function intervals(work: Work, rule: Case, start: string) {
  const breaks = new Set([1n]);
  if (work.flags.includes(true))
    for (const date of work.dates) {
      if (date < start || date >= rule.asOf) continue;
      const span = age(date, rule.asOf);
      for (const convention of rule.conventions) {
        const { numerator, denominator } = ratio(span, rule.basisPoints, convention);
        for (const { minimum, count } of rule.alternatives) {
          if (count <= rule.works.length)
            breaks.add((minimum * denominator + numerator - 1n) / numerator);
        }
      }
    }
  return [...breaks].sort((a, b) => (a < b ? -1 : 1));
}

function band(amounts: bigint[], i: number): AmountBand {
  return {
    atLeast: String(amounts[i]),
    atMost: i + 1 < amounts.length ? String(amounts[i + 1] - 1n) : null,
  };
}

function factor(rule: Case, start: string, convention: Convention, completionDate: string) {
  const span = age(completionDate, rule.asOf);
  const inWindow = completionDate >= start && completionDate < rule.asOf;
  const { numerator, denominator } = ratio(span, rule.basisPoints, convention);
  return { span, completionDate, inWindow, numerator: inWindow ? numerator : 0n, denominator };
}

type Factor = ReturnType<typeof factor>;
function choice(work: Work, i: number, date: Factor, qualifies: boolean): Choice {
  const gross = work.amounts[i];
  // Floor only at the end; comparisons with whole-rupee minima are exact.
  const amount = qualifies ? (gross * date.numerator) / date.denominator : 0n;
  return {
    amount,
    valuation: {
      id: work.id,
      document: work.document,
      certifiedGrossRupees: String(gross),
      ...(work.open ? { band: band(work.amounts, i) } : {}),
      completionDate: date.completionDate,
      qualifies,
      inWindow: date.inWindow,
      ...date.span,
      adjustedRupees: amount ? String(amount) : null,
    },
  };
}

function choices(work: Work, rule: Case, start: string, convention: Convention) {
  const result: Choice[] = [];
  const dates = work.dates.map((d) => factor(rule, start, convention, d));
  for (let i = 0; i < work.amounts.length; i++)
    for (const date of dates) for (const flag of work.flags) result.push(choice(work, i, date, flag));
  return result;
}

function witness(rule: Case, partialYears: Convention, selected: Choice[]): Witness {
  const alternatives = rule.alternatives.map(({ count, minimum }) => {
    const matchingIds = selected.filter((c) => c.amount >= minimum).map((c) => c.valuation.id);
    return { count, minimumRupees: String(minimum), matchingIds, meets: matchingIds.length >= count };
  });
  return {
    partialYears,
    valuations: selected.map((c) => c.valuation),
    alternatives,
    meets: alternatives.some((a) => a.meets),
  };
}

type Position = { qualifies: number; completionDates: number; certifiedGrossRupees: number };
type Dimension = keyof Position;

/** Find the least and most favourable day by the exact multiplier, including
 * zero outside the window. Ranking before flooring makes each chosen date
 * valid even when a different amount or inclusion flag is held fixed. */
function extremes(rule: Case, start: string, convention: Convention) {
  const dates = rule.works.map((w) => w.dates.map((d) => factor(rule, start, convention, d)));
  function end(maximum: boolean) {
    return rule.works.map((work, i): Position => {
      let index = 0;
      for (const [k, a] of dates[i].entries()) {
        const b = dates[i][index];
        const diff = a.numerator * b.denominator - b.numerator * a.denominator;
        if (maximum ? diff > 0n : diff < 0n) index = k;
      }
      return {
        qualifies: maximum ? work.flags.length - 1 : 0,
        completionDates: index,
        certifiedGrossRupees: maximum ? work.amounts.length - 1 : 0,
      };
    });
  }
  function at(i: number, position: Position) {
    const w = rule.works[i];
    return choice(
      w,
      position.certifiedGrossRupees,
      dates[i][position.completionDates],
      w.flags[position.qualifies],
    );
  }
  function select(points: Position[]) {
    return points.map((p, i) => at(i, p));
  }
  const low = end(false);
  const high = end(true);
  const minima = select(low);
  const maxima = select(high);
  return {
    convention,
    at,
    select,
    low,
    high,
    minima,
    maxima,
    weakest: witness(rule, convention, minima),
    strongest: witness(rule, convention, maxima),
  };
}

/** A year on just two works already gives over 130,000 possible date pairs.
 * No sampling: for a fixed convention the acceptance function is monotone
 * in each countable value, and independent fields attain both joint bounds.
 * When they differ, walk between them one field at a time. Every field
 * suggested here has a concrete pair of opposite outcomes. */
function largeProduct(
  rule: Case,
  window: { start: string; end: string },
  count: bigint,
  uncertainFields: number,
): Decision {
  const evidence = {
    window,
    uncertainFields,
    bounded: true as const,
    interpretations: count > BigInt(Number.MAX_SAFE_INTEGER) ? String(count) : Number(count),
  };
  const sets = rule.conventions.map((c) => extremes(rule, window.start, c));
  if (sets.every((s) => s.weakest.meets))
    return {
      ...evidence,
      status: "accept",
      meets: true,
      proof: sets.map((s) => s.weakest),
      check: null,
    };
  if (sets.every((s) => !s.strongest.meets))
    return {
      ...evidence,
      status: "accept",
      meets: false,
      proof: sets.map((s) => s.strongest),
      check: null,
    };

  const active = sets.find((s) => !s.weakest.meets && s.strongest.meets);
  if (!active) {
    // Each convention by itself is decisive. Keep exactly the same inputs.
    const pass = sets.find((s) => s.weakest.meets)!;
    const fail = sets.find((s) => !s.strongest.meets)!;
    return {
      ...evidence,
      status: "review",
      pass: pass.weakest,
      fail: witness(rule, fail.convention, fail.select(pass.low)),
      check: {
        id: null,
        document: "Tender",
        field: "partialYears",
        settles: true,
        outcomes: sets.map((s) => ({ value: s.convention, meets: s.weakest.meets })),
      },
    };
  }
  const cursor = active.low.map((v) => ({ ...v }));
  const chosen = active.minima.slice();
  let fail = active.weakest;
  const fields: Dimension[] = ["qualifies", "completionDates", "certifiedGrossRupees"];
  for (const [i, w] of rule.works.entries()) {
    for (const field of fields) {
      if (cursor[i][field] === active.high[i][field]) continue;
      cursor[i][field] = active.high[i][field];
      chosen[i] = active.at(i, cursor[i]);
      const pass = witness(rule, active.convention, chosen);
      if (!pass.meets) {
        fail = pass;
        continue;
      }
      // For each possible resolution of the selected field, all other
      // dimensions stay free. The two restricted bounds are still attainable.
      const values =
        field === "qualifies" ? w.flags : field === "completionDates" ? w.dates : w.amounts.map(String);
      const outcomes = values.map((value, k) => {
        let always = true,
          never = true;
        for (const s of sets) {
          const lower = s.minima.slice(),
            upper = s.maxima.slice();
          lower[i] = s.at(i, { ...s.low[i], [field]: k });
          upper[i] = s.at(i, { ...s.high[i], [field]: k });
          always &&= witness(rule, s.convention, lower).meets;
          never &&= !witness(rule, s.convention, upper).meets;
        }
        return {
          value,
          meets: always ? true : never ? false : null,
          ...(w.open && field === "certifiedGrossRupees" ? { band: band(w.amounts, k) } : {}),
        };
      });
      return {
        ...evidence,
        status: "review",
        pass,
        fail,
        check: {
          field,
          id: w.id,
          document: w.document,
          settles: outcomes.every((o) => o.meets !== null),
          outcomes,
        },
      };
    }
  }
  throw Error("Unable to isolate a check");
}

// Mixed-radix indexing: changing only one field adds a multiple of its
// stride. A paired witness therefore isolates the requested check.
function prioritize(axes: Axis[], results: Uint8Array) {
  let best:
    { check: Check; pass: number; fail: number; fraction: number; influence: number } | undefined;
  for (const { id, document, field, values, stride, intervals } of axes) {
    const masks = values.map(() => 0);
    let flips = 0,
      pass = -1,
      fail = -1;
    for (let base = 0; base < results.length; base += stride * values.length) {
      for (let j = base; j < base + stride; j++) {
        let yes = 0;
        for (let k = 0; k < values.length; k++) {
          const index = j + stride * k;
          const result = results[index]!;
          masks[k] = masks[k]! | (1 << result);
          yes += result;
          if (pass < 0 && result !== results[j]) {
            pass = result ? index : j;
            fail = result ? j : index;
          }
        }
        flips += yes * (values.length - yes);
      }
    }
    if (!flips) continue;
    // Prefer a check that always settles, then the largest fraction of
    // conclusive readings, then the largest share of outcome-changing pairs.
    const fraction = masks.filter((m) => m !== 3).length / values.length;
    const influence = flips / (values.length - 1);
    if (
      best &&
      (fraction < best.fraction || (fraction === best.fraction && influence <= best.influence))
    )
      continue;
    const outcomes = values.map((value, i) => ({
      value,
      meets: masks[i] === 3 ? null : masks[i] === 2,
      ...(intervals ? { band: intervals[i] } : {}),
    }));
    best = {
      check: { id, document, field, settles: fraction === 1, outcomes },
      pass,
      fail,
      fraction,
      influence,
    };
  }
  // A nonconstant function on a Cartesian product changes on some edge.
  requireValid(best, "Unable to isolate a check");
  return best;
}

function withFollowUp(check: Check, axes: Axis[]): Check {
  if (check.settles || axes.length !== 2) return check;
  const other = axes.find((a) => a.id !== check.id || a.field !== check.field)!;
  const { id, document, field } = other;
  return { ...check, followUp: { id, document, field } };
}

/** Both arguments must have passed the tender's date and lookback checks. */
export function experienceWindow(asOf: string, lookbackYears: number) {
  const start = new Date(shiftTime(asOf, -lookbackYears)).toISOString().slice(0, 10);
  return { start, end: new Date(Date.parse(asOf) - 86400000).toISOString().slice(0, 10) };
}

function decide(rule: Case): Decision {
  const { asOf, works, conventions } = rule;
  const window = experienceWindow(asOf, rule.lookbackYears);
  const { start } = window;
  const axes: Axis[] = [];
  let product = 1n;
  function add(
    id: string | null,
    document: string,
    field: Axis["field"],
    values: Axis["values"],
    intervals?: AmountBand[],
  ) {
    if (values.length === 1) return;
    // Strides are used only in the small-product branch.
    axes.push({ id, document, field, values, stride: Number(product), intervals });
    product *= BigInt(values.length);
  }
  const strides = works.map((work) => {
    if (work.open) work.amounts = intervals(work, rule, start);
    const { id, document, amounts, dates, flags } = work;
    const stride = Number(product);
    add(id, document, "qualifies", flags);
    add(id, document, "completionDates", dates);
    add(
      id,
      document,
      "certifiedGrossRupees",
      amounts.map(String),
      work.open ? amounts.map((_, i) => band(amounts, i)) : undefined,
    );
    return stride;
  });
  const perConvention = Number(product);
  if (
    !rule.basisPoints ||
    !works.some(
      (w) =>
        w.flags.includes(true) &&
        w.dates.some((d) => d >= start && d < asOf && age(d, asOf).elapsedDays),
    )
  )
    conventions.splice(1);
  add(null, "Tender", "partialYears", conventions);
  if (product > BigInt(LIMITS.interpretations)) {
    const result = largeProduct(rule, window, product, axes.length);
    return result.status === "review" ? { ...result, check: withFollowUp(result.check, axes) } : result;
  }
  const interpretations = Number(product);
  const evidence = { window, interpretations, uncertainFields: axes.length };
  const tables = conventions.map((c) => works.map((w) => choices(w, rule, start, c)));
  // Each alternative is monotone in each countable amount. For a fixed
  // convention the simultaneous minima and maxima are attainable because
  // the readings are independent. Keep one bounding proof per convention.
  const bounds = (maximum: boolean) =>
    tables.map((table, i) =>
      witness(
        rule,
        conventions[i]!,
        table.map((options) =>
          options.reduce((a, b) => ((maximum ? b.amount > a.amount : b.amount < a.amount) ? b : a)),
        ),
      ),
    );
  const weakest = bounds(false);
  if (weakest.every((w) => w.meets))
    return { ...evidence, status: "accept", meets: true, proof: weakest, check: null };
  const strongest = bounds(true);
  if (strongest.every((w) => !w.meets))
    return { ...evidence, status: "accept", meets: false, proof: strongest, check: null };

  const select = (index: number) =>
    tables[Math.floor(index / perConvention)]!.map(
      (options, i) => options[Math.floor(index / strides[i]!) % options.length]!,
    );
  const results = new Uint8Array(interpretations);
  for (let index = 0; index < interpretations; index++) {
    const selected = select(index);
    results[index] = Number(
      rule.alternatives.some(({ minimum, count }) => {
        let matches = 0;
        for (const c of selected) if (c.amount >= minimum && ++matches >= count) return true;
        return false;
      }),
    );
  }
  const { check, pass, fail } = prioritize(axes, results);
  const example = (index: number) =>
    witness(rule, conventions[Math.floor(index / perConvention)]!, select(index));
  return {
    ...evidence,
    status: "review",
    check: withFollowUp(check, axes),
    pass: example(pass),
    fail: example(fail),
  };
}

/** Accepts plain JSON data. Invalid, unsupported or unbounded inputs abstain. */
export function evaluate(input: DecisionInput): Decision {
  try {
    return decide(validate(input));
  } catch (error) {
    return { status: "abstain", reason: error instanceof Error ? error.message : "Invalid input" };
  }
}
