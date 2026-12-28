import {
  ArrowDown,
  CheckCircle2,
  ChevronDown,
  Download,
  FileSearch,
  Printer,
  TriangleAlert,
} from "lucide-react";
import type { AmountBand, Check, Decision, DecisionInput, Witness } from "../domain/index";
import type { Origin, partialYearRule } from "./draft";
import type { fieldSources } from "./evidence";
import type { customMillions, precisionChecks } from "./precision";
import { day, digits, money } from "../ui/format";
import { Status } from "../ui/Status";
import s from "./Result.module.css";

export const fieldTitle = {
  certifiedGrossRupees: "the completed value",
  completionDates: "the completion date",
  qualifies: "whether this work counts",
  partialYears: "the partial-year rule",
};
function focus(check: Check) {
  const suffix = {
    certifiedGrossRupees: "gross",
    completionDates: "completion",
    qualifies: "count",
    partialYears: "",
  }[check.field];
  const key = check.id ? `work-${check.id.slice(5)}-${suffix}` : "rule-convention";
  const element = document.getElementById(key);
  const field =
    element instanceof HTMLInputElement && element.disabled
      ? document.getElementById(key.replace(/gross$/, "unreadable"))
      : element;
  field?.scrollIntoView({ block: "center" });
  field?.focus({ preventScroll: true });
}
function band(v: AmountBand) {
  if (v.atMost === null) return `At least ${money(v.atLeast)}`;
  if (v.atLeast === "1") return `Up to ${money(v.atMost)}`;
  if (v.atLeast === v.atMost) return money(v.atLeast);
  return `${money(v.atLeast)} – ${money(v.atMost)}`;
}
type Outcome = Check["outcomes"][number];
function options({ field, outcomes }: Check) {
  if (field === "completionDates" && outcomes.length > 8) {
    // The domain emits a dense year only for an explicitly stated year.
    const groups: { from: string; to: string; meets: boolean | null }[] = [];
    for (const x of outcomes) {
      const prev = groups.at(-1);
      if (prev?.meets === x.meets) prev!.to = String(x.value);
      else groups.push({ from: String(x.value), to: String(x.value), meets: x.meets });
    }
    return groups.map((g) => ({
      label: g.from === g.to ? day(g.from) : `${day(g.from, false)} – ${day(g.to)}`,
      meets: g.meets,
    }));
  }
  if (field === "certifiedGrossRupees" && outcomes.every((v) => v.band)) {
    const groups: { range: AmountBand; meets: boolean | null }[] = [];
    for (const { band: range, meets } of outcomes) {
      const prev = groups.at(-1);
      if (prev && prev.meets === meets) prev.range.atMost = range!.atMost;
      else groups.push({ range: { ...range! }, meets });
    }
    return groups.map((g) => ({ label: band(g.range), meets: g.meets }));
  }
  const human = (o: Outcome) => {
    if (o.band) return band(o.band);
    if (field === "completionDates") return day(String(o.value));
    if (field === "partialYears") return o.value === "prorated" ? "Prorate by days" : "Full years only";
    if (field === "qualifies") return o.value ? "Include work" : "Exclude work";
    return money(String(o.value));
  };
  return outcomes.map((o) => ({ label: human(o), meets: o.meets }));
}
function Outcomes({ check, saved }: { check: Check; saved: boolean }) {
  const rows = options(check);
  const next = check.followUp;
  const dependsOnRule = next?.field === "partialYears";
  const unresolved = dependsOnRule
    ? "Depends on partial years"
    : next
      ? `${next.id} · Check ${fieldTitle[next.field]}`
      : "More checks needed";
  return (
    <div className={s.outcomes}>
      <h3>
        {check.id ?? "Tender"} · {check.document}
      </h3>
      <p>
        {check.settles
          ? "Checking this field settles the result."
          : dependsOnRule
            ? "Where the partial-year rule matters, prorating by day clears the minimum. Counting only full years falls short."
            : saved
              ? "Some answers need another check. Verify the supporting records before relying on this result."
              : "Some answers need another check. Update this field and the desk will recalculate."}
      </p>
      <dl>
        {rows.map((r, i) => (
          <div key={i}>
            <dt>{r.label}</dt>
            <dd data-result={String(r.meets)}>
              {r.meets === null ? unresolved : r.meets ? "Meets minimum" : "Falls short"}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
type Links = ReturnType<typeof fieldSources>;
function provenance(origin: Origin | null, doc: Links[string]["amountDocument"]) {
  if (!origin) return "open";
  if (origin.kind === "manual") return "entered by hand";
  if (origin.kind === "published") return "filing, p. 238";
  return `${origin.kind === "patram" ? "Patram" : origin.kind === "open" ? "unreadable" : "checked"} · source ${origin.ref}${doc ? ` · ${doc.name} · p. ${doc.page}` : ""}`;
}
function Proof({ witness: w, links }: { witness: Witness; links: Links }) {
  return (
    <section className={s.proof}>
      <div className={s.proofHead}>
        <h3>{w.meets ? "Meets a minimum" : "Falls short"}</h3>
        <span>{w.partialYears === "completed" ? "Completed years" : "Prorated"}</span>
      </div>
      {w.valuations.map((v) => (
        <div key={v.id} className={s.step}>
          <strong>
            {v.id} · {links[v.id].completionYearOnly && "Example date: "}
            {day(v.completionDate)}
          </strong>
          <p>{v.document}</p>
          <p>
            Amount: <bdi>{provenance(links[v.id].amount, links[v.id].amountDocument)}</bdi>.{" "}
            {links[v.id].completionYearOnly
              ? `Completion year only (${links[v.id].completionYearOnly}): `
              : "Completion: "}
            <bdi>{provenance(links[v.id].completion, links[v.id].completionDocument)}</bdi>.
          </p>
          {v.band && (
            <p>Open amount · {band(v.band)}. Using the lower endpoint for this calculation.</p>
          )}
          {v.adjustedRupees === null ? (
            <p>{!v.inWindow ? "Outside the date window" : "Excluded from the test"}</p>
          ) : (
            <>
              <p>
                {money(v.certifiedGrossRupees)} · {v.completedYears} full{" "}
                {v.completedYears === 1 ? "year" : "years"}
                {w.partialYears === "prorated" && ` + ${v.elapsedDays}/${v.anniversaryDays} year`}
              </p>
              <b>{money(v.adjustedRupees)} adjusted</b>
            </>
          )}
        </div>
      ))}
      <div className={s.options}>
        {w.alternatives.map((a) => (
          <div key={a.count}>
            <span>
              {a.count} × {money(a.minimumRupees)}
            </span>
            <span data-result={a.meets}>
              {a.matchingIds.length} of {a.count} needed {a.meets ? "✓" : ""}
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}

function explain(reason: string, input: DecisionInput | null) {
  // Leave the engine's saved reason intact for byte-for-byte replay.
  if (reason === "Completion later than submission" && input) {
    const { asOf } = input.tender;
    for (const { id, completionDates: dates } of input.projects) {
      if ("year" in dates) {
        if (`${dates.year}-12-31` > asOf)
          return `${id}: ${dates.year} includes days after the bid deadline of ${day(asOf)}. Check the year or obtain the exact completion date.`;
      } else {
        const late = dates.find((d) => d > asOf);
        if (late)
          return `${id}: ${day(late)} is after the bid deadline of ${day(asOf)}. Verify the completion date.`;
      }
    }
  }
  if (reason.startsWith("Duplicate document"))
    return "Two work references match. Verify identity and count each work once.";
  if (reason.includes("readings or entries"))
    return "Use up to eight independent readings per field. Separate them with semicolons.";
  if (reason.startsWith("Duplicate"))
    return "The same reading appears twice. Keep each possibility once.";
  return reason;
}
function shortfall(proof: Witness[], links: Links) {
  const all = proof.flatMap((w) => w.valuations);
  // An out-of-window work contributes zero either way. A proof can break
  // that tie by excluding it even when the reviewer left inclusion open.
  if (Object.values(links).every((w) => w.inclusion === "no")) return "All works excluded";
  if (all.every((v) => !v.inWindow || !v.qualifies)) return "No qualifying work in the date window";
  if (
    proof.every((w) =>
      w.alternatives.every(
        (a) => a.count > w.valuations.filter((v) => v.inWindow && v.qualifies).length,
      ),
    )
  )
    return "Too few qualifying works";
  return "Below the required value";
}
export function Result({
  result,
  input,
  empty,
  download,
  links,
  precision,
  conversions,
  partialYears,
}: {
  result: Decision;
  input: DecisionInput | null;
  empty: boolean;
  download?: () => void;
  links: Links;
  precision: ReturnType<typeof precisionChecks>;
  conversions: ReturnType<typeof customMillions>;
  partialYears: ReturnType<typeof partialYearRule>;
}) {
  const review = result.status === "review";
  const valid = result.status !== "abstain";
  const excluded = Object.keys(links).filter((id) => links[id].inclusion === "no");
  const openAmounts =
    valid &&
    (review ? [result.pass, result.fail] : result.proof).some((w) => w.valuations.some((v) => v.band));
  const failed = result.status === "accept" && !result.meets;
  const title = empty
    ? "Start a value check"
    : !valid
      ? "More evidence needed"
      : review
        ? `Check ${fieldTitle[result.check.field]}`
        : result.meets
          ? "Meets the value test"
          : shortfall(result.proof, links);
  const kind = empty ? "blank" : failed ? "shortfall" : result.status;
  const Icon = empty
    ? FileSearch
    : !valid
      ? TriangleAlert
      : review
        ? FileSearch
        : result.meets
          ? CheckCircle2
          : TriangleAlert;
  return (
    <section id="result" tabIndex={-1} className={s.result} aria-label="Amount test" data-status={kind}>
      <div className={s.overview}>
        <div className={s.signal}>
          <Icon size={24} />
        </div>
        <div className={s.context} role="status" aria-atomic="true">
          <div className={s.title}>
            {!empty &&
              (failed ? <span className={s.fail}>Test not met</span> : <Status kind={result.status} />)}
            <h2>{title}</h2>
          </div>
          {empty ? (
            <p>Use the document reader below or type in the tender terms and a completed work.</p>
          ) : !valid ? (
            <p>{explain(result.reason, input)}</p>
          ) : review ? (
            <p>
              {result.check.id ?? "Tender"} · {result.check.document}. The possible readings give
              different results.
            </p>
          ) : (
            <p>
              {result.bounded
                ? "The weakest and strongest possible cases give the same result."
                : result.interpretations !== 1
                  ? `The result holds across all ${digits(result.interpretations)} combinations tested.`
                  : "The entered values give a single result."}{" "}
              This covers the amount only.
            </p>
          )}
          {partialYears.basis === "reviewer" && (
            <p>
              <strong>{partialYears.note}</strong>
            </p>
          )}
          {excluded.length > 0 && <p>Excluded from the value test: {excluded.join(", ")}.</p>}
        </div>
        {empty && download && (
          <div className={s.controls}>
            <a href="#tender" className="btn alt small">
              Enter values manually <ArrowDown size={16} />
            </a>
          </div>
        )}
        {!empty && download && (
          <div className={s.controls}>
            {review && (
              <button type="button" className="btn small" onClick={() => focus(result.check)}>
                Check field <ArrowDown size={16} />
              </button>
            )}
            <button type="button" className="btn alt small" onClick={download}>
              <Download size={16} /> Save report
            </button>
          </div>
        )}
      </div>
      {precision.map(({ work, printedMillions, usedRupees, sensitivity }) => (
        <p className={s.precision} data-sensitive={sensitivity?.canChange} key={work}>
          <strong>{work} · Printed precision. </strong>
          The Molvan filing gives ₹{printedMillions} million. We use {money(usedRupees)}. The unrounded
          amount is unknown.{" "}
          {sensitivity?.canChange ? (
            <strong>
              At {money(sensitivity.testRupees)}, the result can change. Verify the certified value.
            </strong>
          ) : sensitivity?.canChange === false ? (
            "The result holds at ±₹5,000."
          ) : null}{" "}
          <a
            href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/case/#calendar`}
            target="_blank"
            rel="noreferrer"
          >
            See the separate ±₹5,000 example for the original BARC terms
          </a>
          .
        </p>
      ))}
      {conversions.map(({ work, usedRupees }) => (
        <p className={s.precision} key={work}>
          <strong>{work} · Printed in ₹ million. </strong>
          The calculation treats {money(usedRupees)} as exact. The source may round the figure. Verify
          the certified amount in rupees.
        </p>
      ))}
      {valid && (
        <details className={s.details} key={kind}>
          <summary>
            <ChevronDown size={17} className="no-print" />
            <span className="no-print">
              {review ? "See what changes the result" : "Show calculations"}
            </span>
            <span className={s.count}>
              {result.bounded
                ? `${result.uncertainFields} uncertain fields`
                : `${digits(result.interpretations)} ${result.interpretations === 1 ? "combination" : "combinations"}`}
            </span>
          </summary>
          <div className={s.detailBody}>
            {openAmounts && (
              <p>
                Each unreadable amount covers every positive whole-rupee value. We group values into
                bands that give the same result and count combinations of bands, dates and other
                choices.
              </p>
            )}
            {review && <Outcomes check={result.check} saved={!download} />}
            {result.bounded && (
              <p>
                The desk bounds every combination using the lowest and highest possible adjusted values
                for each work, including every day of a reported year.
                {review &&
                  " It shows one field that can change the result. Other checks may also matter."}
              </p>
            )}
            <div className={s.proofs}>
              {(review ? [result.pass, result.fail] : result.proof).map((w, i) => (
                <Proof key={i} witness={w} links={links} />
              ))}
            </div>
            <p>
              {review
                ? "These two examples differ only in the requested field."
                : result.meets
                  ? "The lowest countable values still meet a minimum."
                  : result.proof.every((w) =>
                        w.alternatives.every(
                          (a) => a.count > w.valuations.filter((v) => v.inWindow && v.qualifies).length,
                        ),
                      )
                    ? "There are too few countable works to meet any option, whatever their value."
                    : "No combination of the supplied readings reaches a minimum."}{" "}
              Window: {day(result.window.start)} to {day(result.window.end)}, inclusive. Adjusted values
              are shown rounded down to whole rupees.
            </p>
            <p>
              Simple uplift = gross value × annual percentage × years ÷ 100. Proration adds elapsed days
              since the last anniversary divided by days between anniversaries. Do not infer an actual
              date or amount from a possible combination.
            </p>
            <button className="textlink" type="button" onClick={() => window.print()}>
              <Printer size={16} />
              Print review
            </button>
          </div>
        </details>
      )}
    </section>
  );
}
