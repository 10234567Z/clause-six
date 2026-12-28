import type { TableId } from "../../../scripts/analysis";
import type { Subset } from "../../../scripts/traces";
import records from "../../records/sources.json" with { type: "json" };

/** Keep the populations separate, including the second view of each certificate. */
export const catalog = {
  rupees: {
    title: "Rupees · original stress",
    description:
      "Eight synthetic work extracts, each rendered four ways. Two selections have deliberately erased digits. This set informed the change to the work-value rule.",
    study: "stress",
  },
  holdout: {
    title: "Rupees · new works",
    description:
      "32 new synthetic works, one image each. Two amounts were completely erased. The agreement rule was fixed before inference.",
    study: "holdout",
  },
  millions: {
    title: "Filing · ₹ million",
    description:
      "Exact printed decimal, including trailing zeros, on all 22 other numbered completed projects in the Krishna Buildspace filing. Row and headings supplied.",
    study: "filing",
  },
  years: {
    title: "Filing · completion year",
    description:
      "Four-digit year on the same 22 supplied rows. One issuer and one layout. Times measure the additional work after reading each amount, with image context already available.",
    study: "filing",
  },
  dateContext: {
    title: "Goa · paragraph",
    description:
      "Actual completion date in a supplied block of text on each of 40 electricity work records. Some blocks include other dates.",
    study: "dates",
  },
  dateDetail: {
    title: "Goa · close-up",
    description:
      "Same 40 printed dates. A person supplied a point on each date to locate the close-up. The smaller crop can lose the field label.",
    study: "dates",
  },
  dateAcross: {
    title: "Goa · both views",
    description:
      "Compare the first prompt on two selections of the same date. Direct uses only the paragraph. Agreement and gap rules use both the paragraph and the close-up, with two image passes.",
    study: "dates",
  },
  fact: {
    title: "VTabFact · claims",
    description:
      "52 statements on 26 tables from TableVQA-Bench. Both claims on each repeated table. The reference uses 1 for true and 0 for false.",
    study: "public",
  },
  number: {
    title: "VWTQ_SYN · integers",
    description:
      "20 selected compact tables from TableVQA-Bench. One question each, including lookup, counting and comparison. Exact integer match.",
    study: "public",
  },
  chart: {
    title: "ChartQA · integers",
    description:
      "28 hand-screened test questions on different charts. Exact integer match in the displayed units, stricter than relaxed ChartQA scoring.",
    study: "chart",
  },
} satisfies Record<TableId, { title: string; description: string; study: Subset }>;

export const order = Object.keys(catalog) as TableId[];

// The scorer carries each frozen label's PDF location through to example.source,
// including the paired Goa view. Queue positions change with the selected gate.
export function issuerLink(set: TableId, source?: string) {
  if (!source) return;
  const study = catalog[set].study;
  if (study === "filing") {
    const match = /^PDF p\. ([1-9]\d*), row ([1-9]\d*)$/.exec(source);
    if (!match) return;
    return {
      href: `${records.molvan.url}#page=${match[1]}`,
      label: `Krishna Buildspace filing (SEBI) · Original PDF page ${match[1]}, row ${match[2]}`,
    };
  }
  if (study === "dates") {
    const match = /^PDF p\. ([1-9]\d*)$/.exec(source);
    if (!match || match[1] === "10") return; // The completion date is on page 11.
    const bundle =
      "https://static.goavidhansabha.gov.in/goalpub/docs/question_docs/file_42e82ea6-6080-468e-b5b6-50e177bbe0fd.pdf";
    return {
      href: `${bundle}#page=${match[1]}`,
      label: `Goa Legislative Assembly · Original PDF page ${match[1]}`,
    };
  }
}

export function percent(value: number | null) {
  return value === null ? "—" : `${Number((100 * value).toFixed(1))}%`;
}

export function rule(gate: "direct" | number) {
  return gate === "direct" ? "Direct" : gate === 0 ? "Agreement" : `Gap ≥ ${gate}`;
}
