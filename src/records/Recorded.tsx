"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronDown, FileCheck2, ScanText } from "lucide-react";
import type { PublicReading } from "../../scripts/source-traces";
import { questions } from "../desk/draft";
import { prompts } from "../reading/protocol";
import { repository } from "../site";
import { Readings } from "../ui/Readings";
import { day, money, prettySeconds } from "../ui/format";
import { registeredArea, type RecordId } from "./regions";
import sources from "./sources.json";
import s from "./Recorded.module.css";

const titles = {
  molvan: "Molvan filing",
  november: "November notice",
  january: "January notice",
};

function reference({ task, checked }: PublicReading) {
  switch (task) {
    case "threshold":
      return money(checked);
    case "decimal":
      return `₹${checked} million`;
    case "date":
      return day(checked);
    case "rate":
      return `${checked}%`;
    case "years":
      return `${checked} years`;
    default:
      return checked;
  }
}

function Transcript({ row }: { row: PublicReading }) {
  const { selection, question, task, reads, sha256, matches } = row;
  const region = registeredArea(selection);
  const source = sources[selection.record];
  return (
    <div className={s.transcript}>
      <div className={s.checked}>
        <span>
          <FileCheck2 size={17} /> Checked in the PDF
        </span>
        <strong>{reference(row)}</strong>
        <a href={`${source.url}#page=${region.page}`} target="_blank" rel="noreferrer">
          p. {region.page} <ArrowUpRight size={14} />
        </a>
      </div>
      <div className={s.label}>
        Patram 1.5 <span>Recorded · Linux CPU</span>
      </div>
      <Readings task={task} pair={reads} />
      {matches === false && (
        <p className={s.error} role="alert">
          The accepted answer differs from the source. The comparison uses the checked value.
        </p>
      )}
      <details className={s.method}>
        <summary>Prompts, timing and source area</summary>
        <p>
          {source.title} · {region.location}.
        </p>
        <p>
          {region.boxes.map((b) => `[${b.join(", ")}]`).join(" + ")} · {region.frame.join(" × ")} px on
          white.
        </p>
        <p>
          PNG SHA-256 <code>{sha256}</code>
        </p>
        {prompts(task, question).map(({ prompt }, i) => (
          <div key={i}>
            <strong>
              Reading {i + 1} · {prettySeconds(reads[i].seconds)}
              {reads[i].prefixCached ? " · reused image context" : ""}
            </strong>
            <p>{prompt}</p>
          </div>
        ))}
        <a
          href={`${repository}/blob/main/evidence/records/predictions.jsonl#L${row.line}`}
          target="_blank"
          rel="noreferrer"
        >
          First responses <ArrowUpRight size={14} />
        </a>
      </details>
    </div>
  );
}

function Inspect({ rows, compact = false }: { rows: PublicReading[]; compact?: boolean }) {
  const first = (items: PublicReading[]) =>
    items.find((r) => r.assessment.reason === "disagree") ?? items[0];
  const [id, select] = useState(first(rows).id);
  const row = rows.find((r) => r.id === id) ?? rows[0];
  const records = [...new Set(rows.map((r) => r.selection.record))];
  const record = row.selection.record;
  const options = (record: RecordId) =>
    rows
      .filter((r) => r.selection.record === record)
      .map((r) => (
        <option key={r.id} value={r.id}>
          {compact ? `${titles[record]} · ` : ""}
          {questions[r.field].title}
        </option>
      ));
  return (
    <div className={s.inspect}>
      {!compact && (
        <div className={s.switches} role="group" aria-label="Source document">
          {records.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={r === record}
              onClick={() => select(first(rows.filter((v) => v.selection.record === r)).id)}
            >
              {titles[r]}
            </button>
          ))}
        </div>
      )}
      <label>
        Recorded field
        <select value={row.id} onChange={(e) => select(e.target.value)}>
          {compact
            ? records.map((r) => (
                <optgroup key={r} label={titles[r]}>
                  {options(r)}
                </optgroup>
              ))
            : options(record)}
        </select>
      </label>
      <Transcript row={row} key={row.id} />
    </div>
  );
}

export function Recorded({ rows }: { rows: PublicReading[] }) {
  const accepted = rows.filter((r) => r.assessment.status === "accept");
  const matches = accepted.filter((r) => r.matches).length;
  const review = rows.filter((r) => r.assessment.status === "review").length;
  return (
    <section id="readings" className={s.section} aria-labelledby="recorded-title">
      <div>
        <p className="kicker">Document reader</p>
        <h2 id="recorded-title">A missing zero on page 3.</h2>
        <p>
          The January notice requires ₹24 lakh each for three works. Patram’s first reading was ₹2.4
          lakh. A second prompt on the same pixels gave ₹24 lakh. The disagreement sent the field to
          review.
        </p>
        <p>
          Inspect both answers for every field. The comparison uses figures checked against the PDFs.
        </p>
        <dl className={s.counts}>
          <div>
            <dt>Accepted</dt>
            <dd>{accepted.length}</dd>
          </div>
          <div>
            <dt>For review</dt>
            <dd>{review}</dd>
          </div>
          <div>
            <dt>Abstained</dt>
            <dd>{rows.length - accepted.length - review}</dd>
          </div>
        </dl>
        <p>
          {accepted.length > 0
            ? `${matches} of ${accepted.length} accepted values match the checked figures. `
            : ""}
          The other five referrals had matching values but low token gaps. These {rows.length} fields
          are separate from the benchmark scores.
        </p>
        <div className="actions">
          <a
            className="textlink"
            href={`${repository}/tree/main/evaluation/records`}
            target="_blank"
            rel="noreferrer"
          >
            Reproduce the readings <ArrowUpRight size={16} />
          </a>
          <Link className="textlink" href="/report/#browser-run">
            Replay a browser run <ArrowUpRight size={16} />
          </Link>
        </div>
      </div>
      <Inspect rows={rows} />
    </section>
  );
}

export function RecordedInDesk({ rows }: { rows: PublicReading[] }) {
  if (!rows.length) return null;
  return (
    <details className={`${s.desk} no-print`}>
      <summary>
        <ScanText size={21} />
        <span>Recorded Patram readings</span>
        <ChevronDown size={18} />
      </summary>
      <p>
        These earlier Linux runs show the registered fields. Public presets use the checked figures.
        Your own selections and readings appear in the source log.
      </p>
      <Inspect rows={rows} compact />
    </details>
  );
}
