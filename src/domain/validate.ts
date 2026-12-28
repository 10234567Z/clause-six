import type { Convention, DecisionInput } from "./index.ts";

export const LIMITS = Object.freeze({
  projects: 64,
  alternatives: 16,
  readings: 8,
  /** Above this size use exact monotone bounds without the full priority ranking. */
  interpretations: 65536,
  moneyDigits: 30,
  lookbackYears: 100,
  annualUpliftPercent: 100,
});

export function requireValid(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(reason);
}

function record(value: unknown, required: string[], optional: string[], path: string) {
  requireValid(
    value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype,
    `Expected a plain record at ${path}`,
  );
  for (const key of required) requireValid(Object.hasOwn(value, key), `Missing ${path}.${key}`);
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)!;
    requireValid(
      typeof key === "string" &&
        (required.includes(key) || optional.includes(key)) &&
        descriptor.enumerable &&
        "value" in descriptor &&
        descriptor.value !== undefined,
      `Unsupported or incomplete field at ${path}`,
    );
  }
}

function list<T>(values: readonly T[], limit: number, path: string, minimum = 1): readonly T[] {
  requireValid(
    Array.isArray(values) &&
      values.length >= minimum &&
      values.length <= limit &&
      Object.getPrototypeOf(values) === Array.prototype &&
      Reflect.ownKeys(values).length === values.length + 1,
    `Expected ${minimum}–${limit} readings or entries at ${path}`,
  );
  for (let i = 0; i < values.length; i++) {
    requireValid(
      Object.getOwnPropertyDescriptor(values, i)?.value !== undefined,
      `Missing entry at ${path}`,
    );
  }
  return values;
}

function unique<T>(values: T[], path: string): T[] {
  requireValid(new Set(values).size === values.length, `Duplicate ${path}`);
  return values;
}

function label(value: string, path: string) {
  requireValid(
    typeof value === "string" &&
      value.length <= 256 &&
      value.trim() === value &&
      /[\p{L}\p{N}]/u.test(value) &&
      !/[\p{C}<>]/u.test(value),
    `Invalid ${path}`,
  );
  return value;
}

function money(value: unknown): bigint {
  if (typeof value === "number") {
    requireValid(
      Number.isSafeInteger(value) && value > 0,
      "Expected safe positive integer rupees or a digit string",
    );
  } else {
    requireValid(
      typeof value === "string" && value.length <= LIMITS.moneyDigits && /^[1-9]\d*$/.test(value),
      `Expected positive integer rupees (${LIMITS.moneyDigits} digits maximum)`,
    );
  }
  return BigInt(value);
}

function date(value: string): string {
  requireValid(
    typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      value >= "1900-01-01" &&
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value,
    "Expected a valid YYYY-MM-DD date from 1900 onward",
  );
  return value;
}

export function calendarDays(year: number) {
  requireValid(Number.isInteger(year) && year >= 1900 && year <= 9999, "Invalid completion year");
  const start = Date.UTC(year, 0, 1),
    end = Date.UTC(year + 1, 0, 1);
  return Array.from({ length: (end - start) / 86400000 }, (_, i) =>
    new Date(start + i * 86400000).toISOString().slice(0, 10),
  );
}

function completions(raw: DecisionInput["projects"][number]["completionDates"]) {
  requireValid(raw && typeof raw === "object", "Expected dates or a stated completion year");
  if ("year" in raw && !Array.isArray(raw)) {
    record(raw, ["year"], [], "completionDates");
    return calendarDays(raw.year);
  }
  return list(raw, LIMITS.readings, "completionDates").map(date);
}

export function validate(input: DecisionInput) {
  record(input, ["tender", "projects"], ["excludedIds"], "input");
  const { tender, projects } = input;
  record(
    tender,
    ["asOf", "lookbackYears", "annualUpliftPercent", "alternatives"],
    ["partialYears"],
    "tender",
  );
  const asOf = date(tender.asOf);
  const { lookbackYears, annualUpliftPercent: rate, partialYears } = tender;
  requireValid(
    Number.isInteger(lookbackYears) && lookbackYears >= 1 && lookbackYears <= LIMITS.lookbackYears,
    "Invalid lookbackYears",
  );
  requireValid(
    Number.isFinite(rate) &&
      rate >= 0 &&
      rate <= LIMITS.annualUpliftPercent &&
      /^\d+(\.\d{1,2})?$/.test(String(rate)),
    "Expected annualUpliftPercent from 0 to 100 with at most two decimal places",
  );
  const basisPoints = BigInt(Math.round(rate * 100));
  requireValid(
    partialYears === undefined || partialYears === "completed" || partialYears === "prorated",
    "Unsupported partialYears convention",
  );
  const alternatives = list(tender.alternatives, LIMITS.alternatives, "alternatives")
    .map((a) => {
      record(a, ["count", "minimumRupees"], [], "alternative");
      requireValid(Number.isSafeInteger(a.count) && a.count > 0, "Invalid work count");
      return { count: a.count, minimum: money(a.minimumRupees) };
    })
    .sort((a, b) => a.count - b.count);
  unique(
    alternatives.map((a) => a.count),
    "alternative count",
  );

  const excluded =
    input.excludedIds === undefined
      ? []
      : list(input.excludedIds, LIMITS.projects, "excludedIds").map((id) => label(id, "work ID"));
  const works = list(projects, LIMITS.projects - excluded.length, "projects", excluded.length ? 0 : 1)
    .map((p, i) => {
      record(
        p,
        ["id", "document", "certifiedGrossRupees", "completionDates"],
        ["qualifies"],
        `projects[${i}]`,
      );
      const id = label(p.id, "work ID");
      const document = label(p.document, "document reference");
      const open = p.certifiedGrossRupees === "unreadable";
      const amounts =
        p.certifiedGrossRupees === "unreadable"
          ? []
          : list(p.certifiedGrossRupees, LIMITS.readings, "certifiedGrossRupees").map(money);
      const dates = completions(p.completionDates);
      requireValid(
        dates.every((d) => d <= asOf),
        "Completion later than submission",
      );
      const flags = list(p.qualifies === undefined ? [true] : p.qualifies, 2, "qualifies");
      requireValid(
        flags.every((f) => typeof f === "boolean"),
        "Expected boolean qualifies readings",
      );
      return {
        id,
        document,
        open,
        amounts: unique(amounts, "amount reading").sort((a, b) => (a < b ? -1 : 1)),
        dates: unique(dates, "date reading").sort(),
        flags: unique([...flags], "qualification reading").sort(),
      };
    })
    .sort((a, b) => (a.id < b.id ? -1 : 1));
  const canonical = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ");
  unique([...works.map((w) => w.id), ...excluded].map(canonical), "work ID");
  unique(
    works.map((w) => canonical(w.document)),
    "document reference",
  );
  const conventions: Convention[] = partialYears ? [partialYears] : ["completed", "prorated"];
  return { asOf, lookbackYears, basisPoints, alternatives, works, conventions };
}
