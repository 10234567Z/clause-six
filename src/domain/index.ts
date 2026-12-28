/** Only the specified experience amount test on the submitted set of works. */
/** Positive safe integer, or 1–30 ASCII digits with no leading zeros.
 * Send digit strings directly from extraction to avoid JSON number rounding. */
export type Rupees = string | number;

export interface Tender {
  /** Submission date; uplift runs to this date, eligibility ends the day before. */
  asOf: string;
  /** Inclusive start is asOf shifted back this many years (Feb 29 clamps to Feb 28). */
  lookbackYears: number;
  /** Simple annual percentage, e.g. 7 for 7%; at most two decimal places. */
  annualUpliftPercent: number;
  alternatives: readonly { count: number; minimumRupees: Rupees }[];
  /** Omit to test both conventions when the clause is unclear. */
  partialYears?: Convention;
}

/** Completed anniversaries only, or add elapsed UTC days since the last
 * anniversary divided by the days between that anniversary and the next.
 * Both conventions clamp Feb 29 to Feb 28 in non-leap years. */
export type Convention = "completed" | "prorated";

/** Each list is exhaustive. Only use independent readings; narrow by replacing
 * a list with the verified singleton. Each ID must identify a distinct work,
 * and each document must be a unique reference (include page if necessary).
 * Exclude unresolved duplicate identities, joint ventures and correlated
 * evidence from automation; never reduce them to independent lists. */
export interface Project {
  id: string;
  document: string;
  /** "unreadable" keeps every positive whole-rupee amount open. Never interpret
   * an order, estimate, advance or payment as a certified gross value. */
  certifiedGrossRupees: readonly Rupees[] | "unreadable";
  /** An explicitly stated calendar year includes every day in that year. */
  completionDates: readonly string[] | { year: number };
  /** Omission asserts valid similar completed work. */
  qualifies?: readonly boolean[];
}

export interface DecisionInput {
  tender: Tender;
  projects: readonly Project[];
  /** Explicitly excluded works need no readings. A blank list of projects
   * is conclusive only if at least one exclusion has been recorded. */
  excludedIds?: readonly string[];
}

export interface Valuation {
  id: string;
  document: string;
  certifiedGrossRupees: string;
  /** When present, the numeric value above is the lower endpoint of a mathematical
   * interval, not a claimed document reading. Null upper limit means unbounded. */
  band?: AmountBand;
  completionDate: string;
  qualifies: boolean;
  inWindow: boolean;
  completedYears: number;
  elapsedDays: number;
  anniversaryDays: number;
  /** Floor to rupees after applying simple uplift; null if excluded. */
  adjustedRupees: string | null;
}

export interface AmountBand {
  atLeast: string;
  atMost: string | null;
}

export interface Witness {
  meets: boolean;
  partialYears: Convention;
  valuations: Valuation[];
  alternatives: { count: number; minimumRupees: string; matchingIds: string[]; meets: boolean }[];
}

export interface Check {
  id: string | null;
  document: string;
  field: "certifiedGrossRupees" | "completionDates" | "qualifies" | "partialYears";
  /** True if every possible resolution settles the test. A null outcome
   * means more checks are required after that particular resolution. */
  settles: boolean;
  outcomes: { value: string | boolean; meets: boolean | null; band?: AmountBand }[];
  /** When just one other field is unresolved, it alone decides the null outcomes. */
  followUp?: Pick<Check, "id" | "document" | "field">;
}

interface Evidence {
  window: { start: string; end: string };
  /** Number of date, inclusion, amount-band and convention combinations.
   * Counts above the safe integer range use exact decimal strings. */
  interpretations: number | string;
  /** Large products use attainable extremes and a single-field witness path. */
  bounded?: true;
  uncertainFields: number;
}

/** Accept means invariant. Proof lists weakest passes or strongest failures
 * per applicable convention. Review witnesses differ only at the chosen field. */
export type Decision =
  | { status: "abstain"; reason: string }
  | (Evidence & { status: "accept"; meets: boolean; proof: Witness[]; check: null })
  | (Evidence & { status: "review"; pass: Witness; fail: Witness; check: Check });

export { evaluate, LIMITS } from "./evaluate.ts";
export { calendarDays } from "./validate.ts";
