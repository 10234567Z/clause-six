import { evaluate, type DecisionInput, type Tender, type Convention } from "../domain/index.ts";

// Verified transcriptions, not automated answers. See sources.json for originals and regions.
export const deadlines = { november: "2025-11-19", january: "2026-01-31" } as const;
export type Notice = keyof typeof deadlines;
export const notices = Object.keys(deadlines) as Notice[];
export const baseAmount = 3980000;
export const printedMillions = "3.98";
export const requirement = 4800000;
export const filingYear = 2022;
export const dateGap = (Date.parse(deadlines.january) - Date.parse(deadlines.november)) / 86400000;
export function barc(which: Notice, partialYears?: Convention): Tender {
  return {
    asOf: deadlines[which],
    annualUpliftPercent: 7,
    lookbackYears: 7,
    alternatives: [
      { count: 1, minimumRupees: requirement },
      { count: 2, minimumRupees: 3600000 },
      { count: 3, minimumRupees: 2400000 },
    ],
    ...(partialYears ? { partialYears } : {}),
  };
}
export function comparison(
  which: Notice,
  partialYears?: Convention,
  amount = baseAmount,
  date?: string,
): DecisionInput {
  return {
    tender: barc(which, partialYears),
    projects: [
      {
        id: "Molvan Approach Road",
        document: "Krishna Buildspace DRHP · PDF p. 238, row 4",
        certifiedGrossRupees: [amount],
        completionDates: date ? [date] : { year: filingYear },
      },
    ],
  };
}

export function valuation(which: Notice, date: string, convention: Convention, amount = baseAmount) {
  const input = comparison(which, convention, amount, date);
  const result = evaluate(input);
  if (result.status !== "accept") throw Error("Expected exactly one amount, day and convention");
  const v = result.proof[0].valuations[0];
  const days = BigInt(v.anniversaryDays);
  const elapsed = convention === "completed" ? 0n : BigInt(v.elapsedDays);
  const age = BigInt(v.completedYears) * days + elapsed;
  const numerator = BigInt(amount) * (100n * days + 7n * age);
  const paise = (numerator + days / 2n) / days;
  if (String(numerator / (100n * days)) !== v.adjustedRupees)
    throw Error("Rounded display and decision arithmetic disagree");
  return {
    date,
    convention,
    meets: result.meets,
    years: v.completedYears,
    days: Number(days),
    elapsed: Number(elapsed),
    paise: Number(paise),
    delta: Number(paise) - requirement * 100,
  };
}
