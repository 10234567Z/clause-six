"use client";

import { useEffect, useState } from "react";
import { ArrowRight, Check, ScanText, SquareDashedMousePointer } from "lucide-react";
import { prompts } from "../reading/protocol";
import { day, money, prettySeconds } from "../ui/format";
import { Readings } from "../ui/Readings";
import { fieldsFor, registeredArea } from "../records/regions";
import { clipsMolvan } from "./selections";
import { DocumentPicker, type Crop } from "./DocumentPicker";
import { Model } from "./Model";
import { ValueInput } from "./ValueInput";
import {
  checkedReference,
  deskValue,
  handFields,
  isWork,
  liveProposal,
  questions,
  ruleKeys,
  type Cell,
  type Draft,
  type Field,
  type Target,
  type Work,
} from "./draft";
import { usePatram } from "./usePatram";
import type { Observation } from "./evidence";
import s from "./SourcePane.module.css";

const workFields: Field[] = ["gross", "completion", "year", "millions"];
function available(crop: Crop) {
  return crop.citation ? fieldsFor(crop.citation) : handFields(crop);
}
type Props = {
  works: Work[];
  rules: Draft["rules"];
  remember: (crop: Crop, field: Field, run?: Observation["run"]) => Observation;
  confirmLink: (target: Target, key: number) => boolean;
  onBusy: (busy: boolean) => void;
  onPending: (pending: number | "notice" | null) => void;
  onApply: (
    target: Target,
    key: number,
    cell: Cell,
    reference: string,
    observation: Observation,
    entered?: string,
  ) => boolean;
};
function display(field: Field, value: string) {
  if (questions[field].target === "gross" || questions[field].task === "threshold") return money(value);
  if (questions[field].task === "date") return day(value);
  return value + (field === "rate" ? "%" : "");
}

export function SourcePane({ works, rules, remember, confirmLink, onBusy, onPending, onApply }: Props) {
  const reader = usePatram();
  const [setup, setSetup] = useState(false);
  const [crop, select] = useState<Crop | null>(null);
  const [field, setField] = useState<Field>("gross");
  const [record, choose] = useState(works[0].key);
  const [entry, type] = useState("");
  const [pending, setPending] = useState(false);
  const [current, setCurrent] = useState<Observation | null>(null);
  const [linked, setLinked] = useState(false);
  const workIndex = works.findIndex((w) => w.key === record);
  const missingWork = workIndex < 0 && isWork(questions[field].target);
  const { task, target, title } = questions[field];
  const destination = isWork(target) && works.length > 1 ? ` · Work ${workIndex + 1}` : "";
  const active = isWork(target) ? works[workIndex]?.[target] : rules[target];
  const origin = active?.origin;
  const applied = linked && origin && "ref" in origin && origin.ref === current?.id;
  const readingCheck = current?.run && liveProposal(current.source, field, current.run.pair);
  const proposal = readingCheck?.proposal;
  const accepted = proposal?.canUse ? proposal.value : null;
  const checked = deskValue(field, entry);
  const expected = crop ? checkedReference(crop, field) : null;
  const options = crop && available(crop);
  const blocked = options?.length === 0;
  const conflict = (value: string | null) => !!value && !!expected && value !== expected;
  const warning = expected && (
    <p role="alert">
      The checked field is {display(field, expected)}. Verify the original before linking. To test
      another value, edit it directly in {isWork(target) ? "Completed work" : "Tender terms"}.
    </p>
  );
  const reading = reader.state === "reading";
  function reset() {
    type("");
    setPending(false);
    setCurrent(null);
    setLinked(false);
  }
  useEffect(() => {
    if (missingWork) reset();
  }, [missingWork]);
  useEffect(() => onBusy(reader.busy), [reader.busy, onBusy]);
  useEffect(() => {
    onPending(pending ? (isWork(target) ? record : "notice") : null);
  }, [pending, target, record, onPending]);
  function discardEntry() {
    return !pending || window.confirm("Discard the unlinked transcription for this selection?");
  }
  function run() {
    if (!crop || blocked || missingWork) return;
    if (reader.state !== "ready") {
      setSetup(true);
      document.getElementById("model")?.scrollIntoView({ block: "center" });
      return;
    }
    if (!discardEntry()) return;
    reset();
    reader.read(crop, field, (result) => {
      setCurrent(remember(crop, field, result));
    });
  }
  function apply(kind: "patram" | "verified" | "open") {
    if (!crop || blocked || missingWork) return;
    const text = kind === "patram" ? accepted : kind === "verified" ? checked : "";
    // A completed model reading always has a log entry. A manual selection
    // only enters the report if the reviewer actually chooses to link it.
    if (
      text === null ||
      conflict(text) ||
      (kind !== "verified" && !discardEntry()) ||
      !confirmLink(target, record)
    )
      return;
    const obs = current ?? remember(crop, field);
    setCurrent(obs);
    const ref = `${crop.name} · p. ${crop.page}`
      .replace(/[\p{C}<>]/gu, "")
      .trim()
      .slice(0, 230);
    if (
      onApply(
        target,
        record,
        { text, origin: { kind, ref: obs.id } },
        ref,
        obs,
        kind === "verified" ? entry : undefined,
      )
    ) {
      setPending(false);
      if (kind !== "verified") type("");
      setLinked(true);
    }
  }
  return (
    <section aria-labelledby="reader-heading" className={s.panel}>
      <h2 id="reader-heading">
        <ScanText size={22} /> Document reader
      </h2>
      <p className={s.summary}>
        Select the part of a page that contains a value and its heading. Read it with Patram or link
        your own transcription.
      </p>
      <p className={s.safety}>
        Use permitted work records only. Exclude real Aadhaar, PAN, bank and medical records.
      </p>
      <DocumentPicker
        disabled={reading}
        canReplace={discardEntry}
        onChange={(value, mode) => {
          reset();
          const allowed = value && available(value);
          // A fresh region can have different headings and units. Only keep
          // the previous choice while moving or resizing the same rectangle.
          if (mode !== "adjust") setField(allowed?.[0] ?? "gross");
          else if (allowed?.length && !allowed.includes(field)) setField(allowed[0]);
          select(value);
        }}
      />
      {crop && blocked && (
        <div className={s.fields}>
          <p role="alert">
            {clipsMolvan(crop)
              ? "This selection cuts through the Molvan amount or year. Include the full value, choose Row 4 + headings, or select a different row."
              : "No complete registered term in this selection. Use Bid deadline on page 2 or Clause 4 or 6 on page 3, or select the full figure by hand."}
          </p>
        </div>
      )}
      {crop && !blocked && (
        <div className={s.fields}>
          <div className={s.selection}>
            <SquareDashedMousePointer size={16} /> Page {crop.page} · {crop.width} × {crop.height} px
          </div>
          <div className={s.row}>
            <label>
              Field to read
              <select
                disabled={reading}
                value={field}
                onChange={(e) => {
                  if (!discardEntry()) return;
                  reset();
                  setField(e.target.value as Field);
                }}
              >
                {options ? (
                  options.map((key) => (
                    <option key={key} value={key}>
                      {questions[key].title}
                    </option>
                  ))
                ) : (
                  <>
                    <optgroup label="Work record">
                      {workFields.map((key) => (
                        <option key={key} value={key}>
                          {questions[key].title}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Tender notice">
                      {ruleKeys.map((key) => (
                        <option key={key} value={key}>
                          {questions[key].title}
                        </option>
                      ))}
                    </optgroup>
                  </>
                )}
              </select>
            </label>
            {isWork(target) && (
              <label>
                Apply to
                <select
                  disabled={reading}
                  value={missingWork ? "" : record}
                  onChange={(e) => {
                    if (!discardEntry()) return;
                    if (
                      current?.run &&
                      !linked &&
                      !pending &&
                      !window.confirm(
                        "Switch works and clear this proposal? The reading stays in the source log.",
                      )
                    )
                      return;
                    reset();
                    choose(Number(e.target.value));
                  }}
                >
                  {missingWork && (
                    <option disabled value="">
                      Choose work
                    </option>
                  )}
                  {works.map((w, i) => (
                    <option key={w.key} value={w.key}>
                      Work {i + 1}
                      {w.reference ? ` · ${w.reference}` : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {missingWork && (
            <p role="alert">That work was removed. Choose a work before linking this field.</p>
          )}
          {!crop.citation && options && (
            <p>
              {isWork(target)
                ? expected
                  ? "This area covers the Molvan row. Select a smaller area for a different work."
                  : "This filing supplies work records. Use a notice for tender terms."
                : "This notice supplies tender terms. Use a completed-work record for an amount or date."}
            </p>
          )}
          {field === "millions" && (
            <p>
              Only for a column explicitly headed ₹ million. The desk converts the printed figure to
              whole rupees.
            </p>
          )}
          <button type="button" disabled={reader.busy || missingWork} className="btn" onClick={run}>
            <ScanText size={18} />
            {reading
              ? "Reading selection…"
              : reader.state === "ready"
                ? "Read with Patram"
                : reader.state === "loading"
                  ? "Preparing reader…"
                  : "Set up Patram to read"}
          </button>
        </div>
      )}
      <Model reader={reader} show={setup} toggle={setSetup} />
      {crop && !blocked && !reading && !missingWork && (
        <>
          {current?.run && (
            <div className={s.read} role="status">
              <div className={s.meta}>
                <strong>Patram 1.5</strong> · {prettySeconds(current.run.seconds)}
                {current.run.prefixCached ? " · reused image context" : ""}
              </div>
              <Readings task={task} pair={current.run.pair} conflict={proposal?.matches === false} />
              {proposal?.matches === false ? (
                warning
              ) : accepted ? (
                <>
                  <p>
                    Both prompts can repeat an error. Check the heading, units and value against the
                    original before using this answer.
                  </p>
                  <button className="btn small" type="button" onClick={() => apply("patram")}>
                    Use {display(field, accepted)}
                    {destination} <ArrowRight size={16} />
                  </button>
                </>
              ) : readingCheck?.assessment.answer ? (
                <p>A positive whole-rupee amount is required. Verify the units and value.</p>
              ) : null}
            </div>
          )}
          <div className={s.transcribe}>
            <label>
              {current?.run ? "Verify from the original" : "Transcribe this selection"}
              <span>
                {title}
                {task === "date" ? " · DD-MM-YYYY" : ""}
              </span>
              <ValueInput
                key={`${field}:${record}`}
                value={entry}
                limit={100}
                onChange={(text) => {
                  type(text);
                  setPending(!!text.trim());
                  setLinked(false);
                }}
              />
            </label>
            {conflict(checked)
              ? warning
              : pending && (
                  <p>
                    Link this text before changing the selection. Unlinked text stays out of the report.
                  </p>
                )}
            {entry && !checked && (
              <p role="alert">
                Check the format and units. Dates need a full year; amounts must be positive.
              </p>
            )}
            <div>
              <button
                className="btn small alt"
                type="button"
                disabled={!checked || conflict(checked)}
                onClick={() => apply("verified")}
              >
                {checked ? `Link ${display(field, checked)}` : "Link transcription"}
                {destination} <ArrowRight size={15} />
              </button>
              {target === "gross" && (
                <button className={s.unread} type="button" onClick={() => apply("open")}>
                  Mark amount unreadable{destination}
                </button>
              )}
            </div>
          </div>
          {applied && (
            <p className={s.applied} role="status">
              <Check size={16} />
              {origin.kind === "open" ? "Marked unreadable" : `${display(field, active.text)} applied`}
              {" · "}
              {isWork(target) ? `Work ${workIndex + 1}` : "Tender"} · source {origin.ref}
            </p>
          )}
        </>
      )}
    </section>
  );
}

export function SourceLog({ rows }: { rows: Observation[] }) {
  if (!rows.length) return null;
  return (
    <section className={s.log} aria-labelledby="log-heading">
      <h2 id="log-heading">
        Source log <span>{rows.length}</span>
      </h2>
      <p>
        Includes unused readings. Each linked field shows its source number. Changing a value by hand
        replaces that link.
      </p>
      {[...rows].reverse().map((r) => {
        const { title, task, question } = questions[r.field];
        const { source } = r;
        const proposal = r.run && liveProposal(source, r.field, r.run.pair).proposal;
        return (
          <details key={r.id} id={`observation-${r.id}`}>
            <summary>
              {r.id}. {title} · p. {source.page} · {r.run ? "Patram" : "Manual"}
            </summary>
            <p dir="auto">
              <strong>{source.name}</strong>
            </p>
            <p>
              Selection{" "}
              {source.citation
                ? registeredArea(source.citation)
                    .boxes.map((b) => `[${b.join(", ")}]`)
                    .join(" + ")
                : `[${source.box.join(", ")}]`}{" "}
              · page {source.pageSize.join(" × ")} px, rotated {source.rotation}°
            </p>
            <p>
              File SHA-256 · <code>{source.sha256}</code>
            </p>
            {r.applications?.map((a, i) => (
              <p key={i}>
                <bdi>{a.label}</bdi> ·{" "}
                {a.value === null ? (
                  "Marked unreadable"
                ) : (
                  <>
                    {a.method === "patram" ? (
                      "Used proposal"
                    ) : (
                      <>
                        Transcribed “<bdi>{a.entered}</bdi>”
                      </>
                    )}
                    {" → "}
                    {display(r.field, a.value)}
                  </>
                )}{" "}
                · <time dateTime={a.timestamp}>{a.timestamp.slice(11, 19)} UTC</time>
              </p>
            ))}
            {r.run && (
              <>
                <Readings pair={r.run.pair} task={task} conflict={proposal?.matches === false} />
                {proposal?.checked && (
                  <p>
                    Checked in the original: <strong>{display(r.field, proposal.checked)}</strong>.
                    {proposal.matches === false && " The model answer cannot be linked."}
                  </p>
                )}
                <p>
                  Model input SHA-256 · <code>{r.run.rgbSha256}</code>
                </p>
                <details>
                  <summary>Prompts · {prettySeconds(r.run.seconds)} on device</summary>
                  {prompts(task, question).map((q, i) => (
                    <p key={i}>
                      {i + 1}. {q.prompt}
                    </p>
                  ))}
                </details>
              </>
            )}
          </details>
        );
      })}
    </section>
  );
}
