import Link from "next/link";
import { FileCheck2, Plus, Scale, Trash2 } from "lucide-react";
import { experienceWindow } from "../domain/evaluate";
import { dateFromText, normalize } from "../reading/protocol";
import { deadlines, notices } from "../records/case";
import { day } from "../ui/format";
import { confirmSources, type SourceCheck } from "./source-checks";
import { ValueInput } from "./ValueInput";
import {
  amounts,
  emptyWork,
  insert,
  manual,
  needsIndependence,
  omitOption,
  tenderRules,
  updateWork,
  type Cell,
  type Draft,
  type Work,
  type RuleKey,
} from "./draft";
import s from "./Criteria.module.css";

function WorkNumber({ number }: { number?: number }) {
  return number ? <span className="sr"> · Work {number}</span> : null;
}

type Props = {
  draft: Draft;
  change: (draft: Draft) => void;
  checks: SourceCheck[];
  pending: number | "notice" | null;
};
function MatchSources({
  check,
  draft,
  change,
  work,
}: Pick<Props, "draft" | "change"> & { check?: SourceCheck; work?: number }) {
  if (!check) return null;
  return (
    <div className={s.match} data-confirmed={check.approved}>
      <strong>
        {check.workKey === null
          ? "Check the notice and revision"
          : check.documents.length === 1
            ? "Different selections on one page"
            : "Different source pages or files"}
      </strong>
      {check.documents.map(({ fields, sha256, name, page }) => (
        <p key={`${sha256}:${page}`}>
          {fields.join(", ")}: <bdi>{name}</bdi> · p. {page} · {sha256.slice(0, 10)}
        </p>
      ))}
      {check.documents.length === 1 && (
        <p>
          Check the {check.workKey === null ? "notice number" : "row or contract number"} for each
          selection in the source log.
        </p>
      )}
      {check.incompatible ? (
        <p>{check.reason}</p>
      ) : (
        <label className={s.tick}>
          <input
            type="checkbox"
            checked={check.approved}
            onChange={(e) => change(confirmSources(draft, check, e.target.checked))}
          />
          {check.workKey === null
            ? "I’ve verified that these terms apply to the same notice and revision."
            : "I’ve verified that these sources describe the same work."}
          <WorkNumber number={work} />
        </label>
      )}
    </div>
  );
}
export function Origin({ cell }: { cell: Cell }) {
  const origin = cell.origin;
  if (!origin) return null;
  if (origin.kind === "manual") return <span className={s.typed}>Entered by hand · no link</span>;
  if (origin.kind === "published")
    return (
      <Link
        className={s.origin}
        href={`/case/#source-${origin.record}`}
        target="_blank"
        rel="noreferrer"
      >
        Source: {origin.record === "molvan" ? "filing" : "BARC"}
      </Link>
    );
  const ref = `observation-${origin.ref}`;
  return (
    <a
      className={s.origin}
      href={`#${ref}`}
      onClick={() => {
        const details = document.getElementById(ref);
        if (details instanceof HTMLDetailsElement) details.open = true;
      }}
    >
      {origin.kind === "patram" ? "Patram" : origin.kind === "open" ? "Unreadable" : "Checked"} ·{" "}
      {origin.ref}
    </a>
  );
}
function linked(cell: Cell) {
  return cell.origin && cell.origin.kind !== "manual";
}
function LinkAdvice({ cells, work }: { cells: Cell[]; work?: number }) {
  if (!cells.some(linked)) return null;
  const mixed = cells.some((c) => c.origin?.kind === "manual");
  return (
    <p className={s.hint} id={`links-${work ?? "notice"}`}>
      {mixed
        ? "Source checks across pages and files cover linked fields only. Verify hand entries separately."
        : "Editing a linked value here removes its link and source checks."}{" "}
      To correct a reading, link a new transcription in Document reader.
    </p>
  );
}
function TextField({
  id,
  label,
  cell,
  onChange,
  type = "text",
  disabled = false,
  work,
}: {
  id: string;
  label: string;
  cell: Cell;
  onChange: (s: string) => void;
  type?: string;
  disabled?: boolean;
  work?: number;
}) {
  const date = type === "date" && dateFromText(cell.text);
  const descriptions = [date && `${id}-date`, linked(cell) && `links-${work ?? "notice"}`];
  return (
    <div className={s.field}>
      <label htmlFor={id}>
        {label}
        <WorkNumber number={work} />
      </label>
      <ValueInput
        {...{ id, type, onChange, disabled }}
        value={cell.text}
        describedBy={descriptions.filter(Boolean).join(" ")}
      />
      {date && (
        <time className={s.date} id={`${id}-date`} dateTime={date}>
          {day(date)}
        </time>
      )}
      <Origin cell={cell} />
    </div>
  );
}
export function Criteria({ draft, change, checks, pending }: Props) {
  const { rules, works } = draft;
  const deadline = dateFromText(rules.deadline.text);
  const years = normalize("years", rules.years.text);
  const eligible = deadline && years && experienceWindow(deadline, Number(years));
  function choose(notice: Draft["notice"]) {
    if (
      Object.values(rules).some((c) => c.text && c.origin?.kind !== "published") &&
      !window.confirm("Replace your current tender terms? Work records will stay.")
    )
      return;
    change({ ...draft, notice, rules: tenderRules(notice), omitted: [], convention: "both" });
  }
  function field(key: RuleKey, label: string, type = "text", disabled = false) {
    return (
      <TextField
        key={key}
        id={`rule-${key}`}
        label={label}
        type={type}
        disabled={disabled}
        cell={rules[key]}
        onChange={(v) => change(insert(draft, key, 0, manual(v)))}
      />
    );
  }
  function update(w: Work, patch: Parameters<typeof updateWork>[2]) {
    change(updateWork(draft, w.key, patch));
  }
  function add() {
    const key = draft.nextWorkKey;
    change({ ...draft, nextWorkKey: key + 1, works: [...works, emptyWork(key)], independent: false });
    requestAnimationFrame(() => document.getElementById(`ref-${key}`)?.focus());
  }
  return (
    <>
      <section className={s.block} id="tender" tabIndex={-1} aria-labelledby="tender-heading">
        <h2 id="tender-heading">
          <Scale size={22} /> Tender terms
        </h2>
        <div className={s.field}>
          <label htmlFor="notice">Notice</label>
          <select
            id="notice"
            value={draft.notice}
            onChange={(e) => choose(e.target.value as Draft["notice"])}
          >
            <option value="custom">Custom terms</option>
            {notices.map((n) => (
              <option key={n} value={n}>
                BARC Tarapur · {day(deadlines[n])}
              </option>
            ))}
          </select>
        </div>
        <div className={s.row}>
          {field("deadline", "Bid deadline", "date")}
          {field("years", "Lookback · years")}
          {field("rate", "Uplift · % a year")}
        </div>
        <p className={s.hint}>
          {eligible && (
            <>
              Completion window:{" "}
              <strong>
                {day(eligible.start)} to {day(eligible.end)}
              </strong>
              , inclusive.{" "}
            </>
          )}
          Enter 7 for a 7% annual increase. Enter 0 for no increase.
        </p>
        <fieldset>
          <legend>Minimum per work, in rupees</legend>
          <p>Enter each minimum. Mark an option absent only if the notice leaves it out.</p>
          <div className={`${s.row} ${s.amounts}`}>
            {amounts.map((key, i) => {
              const absent = draft.omitted.includes(key);
              return (
                <div key={key} className={s.minimum}>
                  {field(key, ["One work", "Two · each", "Three · each"][i], "text", absent)}
                  {!rules[key].text.trim() && (
                    <label className={s.tick}>
                      <input
                        type="checkbox"
                        checked={absent}
                        aria-label={`${i + 1}-work option absent from notice`}
                        onChange={(e) => change(omitOption(draft, key, e.target.checked))}
                      />
                      Absent
                    </label>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
        <LinkAdvice cells={Object.values(rules)} />
        <div className={s.field}>
          <label htmlFor="rule-convention">How to count a partial year</label>
          <select
            id="rule-convention"
            aria-describedby="convention-note"
            value={draft.convention}
            onChange={(e) => change({ ...draft, convention: e.target.value as Draft["convention"] })}
          >
            <option value="both">Unspecified · test both</option>
            <option value="completed">Completed years only</option>
            <option value="prorated">Prorate by days</option>
          </select>
          <p className={s.hint} id="convention-note">
            Proration uses the fraction of days elapsed between completion anniversaries.
          </p>
        </div>
        <MatchSources draft={draft} change={change} check={checks.find((c) => c.workKey === null)} />
        <details>
          <summary>Which tenders fit?</summary>
          <p>
            Use for a simple annual increase from completion to submission, a lookback ending the day
            before submission, and one, two or three qualifying works with a minimum per work. Each
            option is tested separately.
          </p>
          <p>
            Exclude joint ventures and duplicate contracts. Check any other formula, grouping, deadline
            amendment or eligibility condition separately with the issuer.
          </p>
        </details>
      </section>
      <section className={s.block} aria-labelledby="works-heading" id="works">
        <h2 id="works-heading">
          <FileCheck2 size={22} /> Completed work
        </h2>
        <p>
          Use the gross completed value, excluding estimates, orders and payments. Enter a day as
          DD-MM-YYYY (04/05 means 4 May). A year alone (YYYY) tests every day in that year. If any day
          falls after the deadline, get the exact date.
        </p>
        <p className={s.hint}>
          Check the notice’s definition of cost. Both BARC notices include government or client
          materials charged to the contractor and exclude materials supplied free (clause 5).
        </p>
        {works.map((w, i) => (
          <div key={w.key} className={s.work} role="group" aria-labelledby={`work-name-${w.key}`}>
            <div className={s.head}>
              <h3 id={`work-name-${w.key}`}>Work {i + 1}</h3>
              {works.length > 1 && (
                <button
                  type="button"
                  aria-label={`Remove work ${i + 1}`}
                  onClick={() => {
                    if (
                      (w.reference ||
                        w.gross.text ||
                        w.completion.text ||
                        w.open ||
                        pending === w.key) &&
                      !window.confirm(
                        `Remove work ${i + 1} from the amount test${pending === w.key ? " and discard its unlinked transcription" : ""}?`,
                      )
                    )
                      return;
                    change({
                      ...draft,
                      works: works.filter((v) => v !== w),
                      independent: draft.independent && w.count === "no",
                    });
                  }}
                >
                  <Trash2 size={15} /> Remove
                </button>
              )}
            </div>
            <div className={s.field}>
              <label htmlFor={`ref-${w.key}`}>
                Work name or document reference
                <WorkNumber number={i + 1} />
              </label>
              <ValueInput
                id={`ref-${w.key}`}
                value={w.reference}
                onChange={(reference) => update(w, { reference })}
                limit={256}
              />
            </div>
            <div className={s.pair}>
              <TextField
                id={`work-${i + 1}-gross`}
                label="Completed value · ₹"
                work={i + 1}
                cell={w.gross}
                disabled={w.open}
                onChange={(v) => update(w, { gross: manual(v) })}
              />
              <TextField
                id={`work-${i + 1}-completion`}
                label="Completion date or year"
                work={i + 1}
                cell={w.completion}
                onChange={(v) => update(w, { completion: manual(v) })}
              />
            </div>
            <LinkAdvice cells={[w.gross, w.completion]} work={i + 1} />
            <MatchSources
              draft={draft}
              change={change}
              work={i + 1}
              check={checks.find((c) => c.workKey === w.key)}
            />
            <label className={s.tick}>
              <input
                id={`work-${i + 1}-unreadable`}
                type="checkbox"
                checked={w.open}
                onChange={(e) => {
                  const open = e.target.checked;
                  if (
                    open &&
                    w.gross.text &&
                    !window.confirm(
                      "Remove the entered amount and test every positive whole-rupee value?",
                    )
                  )
                    return;
                  update(w, { open, gross: manual("") });
                }}
              />
              Amount unreadable · test every positive value
              <WorkNumber number={i + 1} />
            </label>
            {w.open && w.count !== "no" && (
              <p>
                The desk tests all positive whole rupees, including amounts above the highest minimum.
              </p>
            )}
            <div className={s.field}>
              <label htmlFor={`work-${i + 1}-count`}>
                Include this work?
                <WorkNumber number={i + 1} />
              </label>
              <select
                id={`work-${i + 1}-count`}
                value={w.count}
                onChange={(e) => update(w, { count: e.target.value as Work["count"] })}
              >
                <option value="yes">Yes · assume it qualifies</option>
                <option value="unclear">Unclear · test both ways</option>
                <option value="no">No · exclude it</option>
              </select>
              {w.count === "no" && (
                <p className={s.hint}>
                  Kept in the report. Its fields are optional and do not affect the value test.
                </p>
              )}
            </div>
          </div>
        ))}
        <details>
          <summary>Two records disagree</summary>
          <p>
            Separate possible amounts or exact dates with a semicolon (;). Enter up to eight
            alternatives per field. Only do this if the possibilities are exhaustive and independent. If
            other amounts may be correct, mark the value unreadable.
          </p>
        </details>
        <button
          className={`btn alt small ${s.add}`}
          type="button"
          onClick={add}
          disabled={works.length >= 64}
        >
          <Plus size={16} /> Add another work
        </button>
        {needsIndependence(draft) && (
          <label className={`${s.tick} ${s.confirm}`}>
            <input
              type="checkbox"
              checked={draft.independent}
              onChange={(e) => change({ ...draft, independent: e.target.checked })}
            />
            I’ve checked that each work is distinct among those that could count, and all listed
            possibilities for those works are complete and independent.
          </label>
        )}
      </section>
    </>
  );
}
