"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import type { Summary, TableId } from "../../../scripts/analysis";
import { assess } from "@/reading/protocol";
import { expectedErrors, prettySeconds } from "@/ui/format";
import { repository } from "@/site";
import { catalog, issuerLink, percent, rule } from "./catalog";
import s from "./explorer.module.css";

export type FieldSet = Summary & {
  id: TableId;
  title: string;
  description: string;
  anchors: string[];
};

type Score = FieldSet["scores"][number];
type Gate = Score["gate"];
type Selection = { set: FieldSet; gate: Gate; linkedIndex?: number; visit: number };

function answerId(set: FieldSet, gate: Gate, field: string) {
  return `answer/${set.id}/${gate}/${encodeURIComponent(field)}`;
}

const segments = [
  ["Correct", s.correct],
  ["Error", s.error],
  ["Review", s.review],
  ["Abstain", s.abstain],
];

export function FieldExplorer({ sets }: { sets: FieldSet[] }) {
  const [{ set, gate, linkedIndex, visit }, choose] = useState<Selection>(() => ({
    set: sets[0],
    gate: sets[0].examples[0].gate,
    visit: 0,
  }));
  const select = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    function openAnswer() {
      const hash = window.location.hash;
      const [prefix, id, rule] = hash.split("/");
      if (prefix !== "#answer") return;
      const set = sets.find((item) => item.id === id);
      const score = set?.scores.find((row) => String(row.gate) === rule);
      if (!set || !score) return;
      const linkedIndex = set.examples.findIndex(
        (item) => `#${answerId(set, score.gate, item.id)}` === hash,
      );
      if (linkedIndex < 0) return;
      // A return visit must reset the queue even if the set and gate are unchanged.
      choose(({ visit }) => ({ set, gate: score.gate, linkedIndex, visit: visit + 1 }));
    }
    // Choosing another field does not update the URL. Clicking an answer
    // link with the current hash must restore its field even without hashchange.
    function revisit(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element && event.target.closest('a[href^="#answer/"]');
      if (link && link.getAttribute("href") === window.location.hash) {
        event.preventDefault();
        openAnswer();
      }
    }
    openAnswer();
    window.addEventListener("hashchange", openAnswer);
    document.addEventListener("click", revisit);
    return () => {
      window.removeEventListener("hashchange", openAnswer);
      document.removeEventListener("click", revisit);
    };
  }, [sets]);

  function chooseSet(next: FieldSet) {
    // The overview always advertises the default rule, even when revisiting
    // the same task after inspecting another threshold.
    choose({ set: next, gate: next.examples[0].gate, visit: visit + 1 });
  }
  return (
    <>
      {sets.length > 1 && (
        <div className={s.overview}>
          <div className={s.scroll} tabIndex={0} role="region" aria-label="Default field results">
            <table className={s.overviewTable}>
              <caption className="sr">
                Choose a task to inspect all first responses and thresholds. Errors count wrong or
                unsupported automatic answers once.
              </caption>
              <thead>
                <tr>
                  <th scope="col">Task</th>
                  <th scope="col">Rule</th>
                  <th scope="col">Accepted</th>
                  <th scope="col">Errors</th>
                  <th scope="col">Accuracy</th>
                  <th scope="col">Manual</th>
                  <th scope="col">Direct errors</th>
                </tr>
              </thead>
              <tbody>
                {sets.map((item) => {
                  const score = item.scores.find((r) => r.gate === item.examples[0].gate)!;
                  const direct = item.scores[0];
                  return (
                    <tr key={item.id}>
                      <th scope="row">
                        <button
                          type="button"
                          onClick={() => {
                            chooseSet(item);
                            select.current?.focus({ preventScroll: true });
                            document.getElementById("explore")?.scrollIntoView({ block: "start" });
                          }}
                        >
                          {item.title} <ArrowDownRight size={15} />
                        </button>
                      </th>
                      <td>{rule(score.gate)}</td>
                      <td>
                        {score.accepted} / {score.total}
                      </td>
                      <td className={score.errors ? s.negative : undefined}>{score.errors}</td>
                      <td>{percent(score.accuracy)}</td>
                      <td>{percent(score.manualShare)}</td>
                      <td>
                        {direct.errors} / {direct.accepted}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p>
            Choose a task to inspect it below. Direct errors are out of parseable first answers. The Goa
            comparison across views uses the paragraph as its baseline. A dash means no answers were
            accepted.
          </p>
        </div>
      )}
      <section id="explore" className={s.explorer} aria-label="Field explorer">
        <div className={s.header}>
          <label>
            Field set
            <select
              ref={select}
              value={set.id}
              onChange={(event) => chooseSet(sets[event.target.selectedIndex])}
            >
              {sets.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
          <p>
            <strong>
              {set.examples.length} fields · Default: {rule(set.examples[0].gate)}
            </strong>
            {set.description}{" "}
            <a
              href={`${repository}/tree/main/evaluation/${catalog[set.id].study}`}
              target="_blank"
              rel="noreferrer"
            >
              Sampling notes
            </a>
          </p>
        </div>
        <Comparison
          key={set.id}
          set={set}
          gate={gate}
          select={(gate) => choose({ set, gate, visit })}
          linkedIndex={linkedIndex}
          visit={visit}
        />
      </section>
    </>
  );
}

function Tradeoff({ set, active }: { set: FieldSet; active: Score }) {
  const defined = set.scores.filter((r) => r.accuracy !== null);
  const missing = set.scores.filter((r) => r.accuracy === null);
  const x = (share: number | null) => {
    if (share === null) throw Error("Missing manual share");
    return 50 + 288 * share;
  };
  const y = (accuracy: number) => 148 - 128 * accuracy;
  const selected = active.accuracy !== null;
  return (
    <figure className={s.plot}>
      <svg viewBox="0 0 364 200" aria-hidden="true">
        {[0, 0.25, 0.5, 0.75, 1].map((v) => (
          <g key={v}>
            <path d={`M50 ${y(v)}H338M${x(v)} 20V148`} stroke="var(--line)" strokeWidth="0.8" />
            <text x={39} y={y(v) + 4} textAnchor="end">
              {percent(v)}
            </text>
            <text x={x(v)} y={169} textAnchor="middle">
              {percent(v)}
            </text>
          </g>
        ))}
        <text x={194} y={193} textAnchor="middle">
          Manual share
        </text>
        {selected && (
          <path
            d={`M50 ${y(active.accuracy!)}H${x(active.manualShare)}V148`}
            fill="none"
            stroke="var(--orange)"
            strokeDasharray="3 3"
          />
        )}
        {defined.map((row) => (
          <circle
            key={row.gate}
            cx={x(row.manualShare)}
            cy={y(row.accuracy!)}
            r={4.5}
            fill="var(--green)"
            stroke="var(--white)"
            strokeWidth={1.2}
          />
        ))}
        {selected && (
          <circle
            cx={x(active.manualShare)}
            cy={y(active.accuracy!)}
            r={7.5}
            strokeWidth={2}
            stroke="var(--orange)"
            fill="none"
          />
        )}
      </svg>
      <figcaption>
        <span className="eyeline">{rule(active.gate)}</span>
        <h3>Accepted accuracy vs. manual share</h3>
        <p>
          {selected ? (
            <>
              <b>
                {active.accepted - active.errors} of {active.accepted}
              </b>{" "}
              accepted answers were correct and supported ({percent(active.accuracy)}). Exact answer
              match alone: {percent(active.numericalAccuracy)}.
            </>
          ) : (
            "Accuracy is undefined: every field needs a person."
          )}{" "}
          The manual queue covers{" "}
          <b>
            {active.review + active.abstain} of {active.total}
          </b>{" "}
          fields ({percent(active.manualShare)}).
        </p>
        <p>
          Each dot is one rule with at least one acceptance. Equal results overlap.
          {missing.length > 0 &&
            ` ${missing.length} ${missing.length === 1 ? "rule had" : "rules had"} no coverage.`}
        </p>
      </figcaption>
    </figure>
  );
}

function Comparison({
  set,
  gate,
  select,
  linkedIndex,
  visit,
}: Selection & { select: (gate: Gate) => void }) {
  const group = useId();
  const score = set.scores.find((row) => row.gate === gate)!;
  const across = set.id === "dateAcross";
  return (
    <>
      <Tradeoff set={set} active={score} />
      <div className={s.legend}>
        {segments.map(([name, style]) => (
          <span key={name}>
            <i className={style} />
            {name}
          </span>
        ))}
      </div>
      <p className={s.hint}>Scroll across for manual load and matched error counts →</p>
      <div className={s.scroll} tabIndex={0} role="region" aria-label="Gate comparison">
        <table className={s.table}>
          <caption className="sr">
            Select a gate to inspect {set.title}. Accuracy is among accepted fields. A dash means
            unavailable.
          </caption>
          <thead>
            <tr>
              {[
                "Gate",
                "Accept",
                "Errors",
                "Accuracy",
                "Review",
                "Abstain",
                "Manual",
                "Rank errors",
                "Random errors",
              ].map((title) => (
                <th key={title} scope="col">
                  {title}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {set.scores.map((row) => {
              const budget = set.budget.find((item) => item.gate === row.gate);
              const counts = [row.accepted - row.errors, row.errors, row.review, row.abstain];
              return (
                <tr key={row.gate} className={row.gate === gate ? s.selected : undefined}>
                  <th scope="row">
                    <label>
                      <span>
                        <input
                          type="radio"
                          name={group}
                          checked={row.gate === gate}
                          onChange={() => select(row.gate)}
                        />
                        {rule(row.gate)}
                      </span>
                      <span className={s.bar} aria-hidden="true">
                        {segments.map(([name, style], index) => (
                          <i key={name} className={style} style={{ flex: counts[index] }} />
                        ))}
                      </span>
                    </label>
                  </th>
                  <td>{row.accepted}</td>
                  <td className={row.errors ? s.negative : undefined}>{row.errors}</td>
                  <td>{percent(row.accuracy)}</td>
                  <td>{row.review}</td>
                  <td>{row.abstain}</td>
                  <td>{percent(row.manualShare)}</td>
                  <td>{budget?.rankedErrors ?? "—"}</td>
                  <td>{expectedErrors(budget?.randomErrors)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className={s.notes}>
        <p>
          <strong>Accuracy</strong> counts correct, supported answers among accepted fields. A dash
          means no estimate. Manual work includes reviews and abstentions.
        </p>
        <p>
          <strong>At the same accepted count,</strong> rank keeps the largest first-read gaps; random
          gives expected errors from sampling valid first reads uniformly.
          {across && " Both crops use the first prompt. Direct, rank and random use the context crop."}
        </p>
      </div>
      <p role="status" className={s.summary}>
        <strong>{rule(gate)}</strong>
        <span>
          {score.accepted} of {score.total} accepted ({percent(score.coverage)})
        </span>
        <span>
          {score.review + score.abstain} manual ({score.review} review + {score.abstain} abstain)
        </span>
        <span>
          {score.accepted
            ? `${score.errors} ${score.errors === 1 ? "error" : "errors"} (${score.wrong} wrong, ${score.unsupported} unsupported${score.wrong && score.unsupported ? "; may overlap" : ""})`
            : "No accepted answers to assess"}
        </span>
        <span>Model time · {prettySeconds(score.seconds)}</span>
      </p>
      <Examples key={`${gate}/${visit}`} set={set} score={score} linkedIndex={linkedIndex} />
    </>
  );
}

const feedback = {
  agree: "Both complete readings agree.",
  disagree: "The two readings disagree.",
  weak: "At least one answer token falls below the chosen minimum gap.",
  incomplete: "Only one complete reading is usable.",
  unreadable: "No complete, parseable reading.",
  direct: "Using the first reading alone.",
};

function Examples({ set, score, linkedIndex }: { set: FieldSet; score: Score; linkedIndex?: number }) {
  const across = set.id === "dateAcross";
  const examples = set.examples.map((item, i) => {
    const { task, erased, details } = set.traces[i];
    const view = (n: 0 | 1) => ({ ...details[n], text: item.raw[n], margin: item.margins[n] });
    const active = assess(task, [view(0), view(1)], score.gate);
    return { item, active, erased, details, anchor: set.anchors[i] };
  });
  const ranked = set.budget.find((item) => item.gate === score.gate);
  const failures = new Set(score.failures);
  const rankFailures = new Set(ranked?.failures);
  const groups = [
    { name: `${rule(score.gate)} errors`, rows: examples.filter(({ item }) => failures.has(item.id)) },
    {
      name: across ? "Crop disagreements" : "Prompt disagreements",
      rows: examples.filter(({ item }) => item.reason === "disagree"),
    },
    ...(ranked
      ? [{ name: "Rank errors", rows: examples.filter(({ item }) => rankFailures.has(item.id)) }]
      : []),
    {
      name: `${rule(score.gate)} reviews`,
      rows: examples.filter(({ active }) => active.status === "review"),
    },
    {
      name: `${rule(score.gate)} abstentions`,
      rows: examples.filter(({ active }) => active.status === "abstain"),
    },
    { name: "All fields", rows: examples },
  ];
  const [filter, setFilter] = useState(
    linkedIndex === undefined ? groups.findIndex((group) => group.rows.length) : groups.length - 1,
  );
  const [index, setIndex] = useState(linkedIndex ?? 0);
  const inspector = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (linkedIndex === undefined) return;
    inspector.current?.querySelector("h3")?.focus({ preventScroll: true });
    inspector.current?.scrollIntoView({ block: "start" });
  }, [linkedIndex]);
  const rows = groups[filter].rows;
  const row = rows[index];
  const item = row?.item;
  const issuer = issuerLink(set.id, item?.source);
  const labels = across ? ["Context crop", "Detail crop"] : ["First prompt", "Second prompt"];
  // Keep the static page's anchor until openAnswer takes over. A second
  // native jump at window load can move keyboard focus back out of the controls.
  const anchor = linkedIndex === undefined && item ? answerId(set, score.gate, item.id) : undefined;
  return (
    <div className={s.inspector} ref={inspector} id={anchor}>
      <div className={s.controls}>
        <h3 tabIndex={-1}>Raw answers</h3>
        <label>
          <span className="sr">Show fields</span>
          <select
            value={filter}
            onChange={(event) => {
              setFilter(Number(event.target.value));
              setIndex(0);
            }}
          >
            {groups.map((group, i) => (
              <option key={group.name} value={i}>
                {group.name} ({group.rows.length})
              </option>
            ))}
          </select>
        </label>
        {item && (
          <label>
            <span className="sr">Field ID</span>
            <select value={index} onChange={(event) => setIndex(Number(event.target.value))}>
              {rows.map(({ item }, i) => (
                <option key={item.id} value={i}>
                  {item.id}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div aria-live="polite" aria-atomic="true">
        {item ? (
          <>
            <p className={s.source}>
              <strong>{item.id}</strong> · {set.title}
              {!issuer && item.source && ` · ${item.source}`}
              {rankFailures.has(item.id) && <b className={s.negative}> · Rank error</b>}
              {issuer && (
                <a
                  className={`textlink ${s.issuer}`}
                  href={issuer.href}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span>{issuer.label}</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                  <span className="sr"> (opens in a new tab)</span>
                </a>
              )}
            </p>
            <dl className={s.answers}>
              {labels.map((label, i) => {
                const detail = row.details[i];
                return (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>
                      <code>{JSON.stringify(item.raw[i])}</code>Gap {item.margins[i]?.toFixed(3) ?? "—"}
                      {detail.truncated && " · cut off"}
                      <br />
                      {prettySeconds(detail.seconds)} · {detail.cached ? "reused image" : "fresh image"}
                    </dd>
                  </div>
                );
              })}
              <div>
                <dt>Expected</dt>
                <dd>
                  <code>{item.expected}</code>
                </dd>
              </div>
              <div>
                <dt>
                  {rule(score.gate)} · {row.active.status}
                </dt>
                <dd>
                  <code>{row.active.answer ?? "—"}</code>
                  {row.active.answer !== null &&
                    (row.active.answer === item.expected ? (
                      "Matches the reference"
                    ) : (
                      <b className={s.negative}>Wrong answer</b>
                    ))}
                </dd>
              </div>
            </dl>
            <div className={s.verdict}>
              <p>
                {feedback[row.active.reason]}{" "}
                {row.erased && "Erased digits: any automatic value is unsupported."}
              </p>
              <div className={s.links}>
                <a className="textlink" href={`#${answerId(set, score.gate, item.id)}`}>
                  Link to this answer
                </a>
                <a
                  className="textlink"
                  href={`${repository}/blob/main/evidence/${catalog[set.id].study}/predictions.jsonl${row.anchor}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Token scores <ArrowUpRight size={14} />
                </a>
              </div>
            </div>
          </>
        ) : (
          <p>No fields match this filter.</p>
        )}
      </div>
    </div>
  );
}
