"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, ArrowUpRight, BookOpen, FilePlus2, LockKeyhole } from "lucide-react";
import { Criteria } from "./Criteria";
import { SourceLog, SourcePane } from "./SourcePane";
import { Result } from "./Result";
import { decide, insert, isWork, openDraft, partialYearRule, type Draft } from "./draft";
import { packet, publicSources, fieldSources, type Observation, type Application } from "./evidence";
import { reconcile, sourceChecks } from "./source-checks";
import { precisionChecks } from "./precision";
import { deadlines, notices, type Notice } from "../records/case";
import { RecordedInDesk } from "../records/Recorded";
import type { PublicReading } from "../../scripts/source-traces";
import { day } from "../ui/format";
import s from "./Desk.module.css";

function go() {
  const result = document.getElementById("result");
  result?.scrollIntoView({ block: "start" });
  result?.focus({ preventScroll: true });
}
export function Desk({ readings }: { readings: PublicReading[] }) {
  // The static export cannot see the query string. An editable blank form
  // could lose the first keystroke or selection when a preset loads.
  const [initial, setInitial] = useState<Draft | null>(null);
  useEffect(() => {
    const file = new URLSearchParams(window.location.search).get("file");
    setInitial(file === "november" || file === "january" ? openDraft(file, true) : openDraft());
  }, []);
  if (!initial)
    return (
      <div className={`wrap ${s.desk}`}>
        <header className={s.head}>
          <div>
            <p className="kicker">Work experience &nbsp;/&nbsp; Amount test</p>
            <h1>Review desk</h1>
          </div>
        </header>
        <p role="status">Opening the review in this tab…</p>
        <noscript>Enable JavaScript to open records and calculate the amount test locally.</noscript>
      </div>
    );
  return <Review initial={initial} readings={readings} />;
}

function Review({ initial, readings }: { initial: Draft; readings: PublicReading[] }) {
  const [draft, change] = useState(initial);
  const [session, newSession] = useState(0);
  const [rows, setRows] = useState<Observation[]>([]);
  const counter = useRef(0);
  const [exported, saved] = useState(false);
  const [dirty, edit] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<number | "notice" | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const empty =
    !rows.length &&
    !dirty &&
    draft.notice === "custom" &&
    !draft.works.some((w) => w.reference || w.gross.text || w.completion.text) &&
    !Object.values(draft.rules).some((c) => c.text);
  const { result, precision } = useMemo(() => {
    const decision = decide(draft, rows);
    return { result: decision.result, precision: precisionChecks(draft, rows, decision) };
  }, [draft, rows]);
  const checks = sourceChecks(draft, rows);
  const { comparisons, publicComparisons } = publicSources(draft, rows);
  useEffect(() => {
    if (!dirty && !busy && !pending) return;
    const unload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    // Client-side route changes do not fire beforeunload. Keep in-page
    // evidence links, downloads and requests to open a new tab untouched.
    const leave = (e: MouseEvent) => {
      if (e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      const link = e.target instanceof Element ? e.target.closest("a") : null;
      if (
        !link ||
        link.target === "_blank" ||
        link.hasAttribute("download") ||
        link.origin !== location.origin
      )
        return;
      if (link.pathname === location.pathname && link.search === location.search) return;
      if (!link.pathname.endsWith("/")) return; // A regular asset visit fires beforeunload.
      const message = busy
        ? "Leave the desk? The reader will stop and any unsaved review will be lost."
        : pending
          ? "Leave the desk? The unlinked transcription and any unsaved review will be lost."
          : "Leave the desk and discard your unsaved review? Save a report first if you need a copy.";
      if (!window.confirm(message)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", leave, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", leave, true);
    };
  }, [dirty, busy, pending]);
  function modify(next: Draft, linked?: Observation) {
    // A new manual link and its source-log entry are batched in the same render.
    const log = linked && !rows.some((r) => r.id === linked.id) ? [...rows, linked] : rows;
    change(reconcile(next, log));
    edit(true);
    saved(false);
  }
  function start(file?: Notice) {
    if (
      (dirty || busy || pending || rows.length > 0) &&
      !window.confirm(
        `${busy ? "Stop the reader and clear" : "Clear"} the open review, including its source log${pending ? " and unlinked transcription" : ""}? Save a report first if you need a copy.`,
      )
    )
      return;
    dialog.current?.close();
    change(openDraft(file, !!file));
    setRows([]);
    counter.current = 0;
    edit(false);
    saved(false);
    setBusy(false);
    setPending(null);
    newSession((s) => s + 1);
    const url = new URL(location.href);
    if (file) url.searchParams.set("file", file);
    else url.searchParams.delete("file");
    url.hash = "";
    window.history.replaceState(null, "", url);
    if (file) requestAnimationFrame(go);
  }
  function download() {
    const now = new Date().toISOString();
    const content = packet(draft, rows, now, readings);
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(content, null, 2) + "\n"], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    const outcome = result.status === "accept" ? (result.meets ? "met" : "not-met") : result.status;
    a.download = `clause-six-${now.slice(0, 10)}-${outcome}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    saved(true);
  }
  return (
    <div className={`wrap ${s.desk}`}>
      <header className={s.head}>
        <div>
          <p className="kicker">Work experience &nbsp;/&nbsp; Amount test</p>
          <h1>Review desk</h1>
        </div>
        <div className={s.actions}>
          <Link href="/report/" className="textlink" target="_blank" rel="noreferrer" prefetch={false}>
            Check saved report <ArrowUpRight size={16} />
          </Link>
          <button type="button" className="btn alt small" onClick={() => dialog.current?.showModal()}>
            <BookOpen size={17} /> Open public file
          </button>
          <button type="button" className="btn alt small" onClick={() => start()}>
            <FilePlus2 size={17} /> New review
          </button>
        </div>
      </header>
      <dialog className={s.dialog} ref={dialog} aria-labelledby="choose-title">
        <h2 id="choose-title">Open a public file</h2>
        <p>
          Compare the Molvan road disclosure with a BARC tender. Source-checked figures load
          immediately. You can change any value to test its effect.
        </p>
        {notices.map((n) => (
          <button type="button" key={n} onClick={() => start(n)}>
            <span>BARC Tarapur · {day(deadlines[n])}</span>
            <ArrowUpRight size={17} />
          </button>
        ))}
        <button type="button" onClick={() => dialog.current?.close()}>
          Cancel
        </button>
      </dialog>
      {publicComparisons.map(({ work, workKey, note }) => (
        <div className={s.public} key={workKey}>
          <strong>
            Public comparison · Molvan Approach Road{draft.works.length > 1 ? ` · ${work}` : ""}
          </strong>
          <p>
            {note} The filing cannot certify the work or establish a bid.{" "}
            <Link href="/case/#sources" target="_blank" rel="noreferrer">
              See original records
            </Link>
          </p>
        </div>
      ))}
      <Result
        empty={empty}
        result={result}
        precision={precision}
        partialYears={partialYearRule(draft)}
        download={download}
        links={fieldSources(draft, rows)}
      />
      {exported && (
        <div className={s.saved}>
          <p role="status">
            Report prepared. Check that the file downloaded. It includes filenames, linked values and
            previous readings. It excludes unlinked text and document pixels.
          </p>
          {dirty && (
            <button type="button" className="btn alt small" onClick={() => edit(false)}>
              I saved a copy
            </button>
          )}
        </div>
      )}
      <div className={s.columns}>
        <div className={s.stack}>
          <RecordedInDesk rows={readings.filter((r) => comparisons.has(r.selection.record))} />
          <SourcePane
            key={session}
            works={draft.works}
            rules={draft.rules}
            onBusy={setBusy}
            onPending={setPending}
            confirmLink={(target, key) => {
              const work = draft.works.find((w) => w.key === key);
              if (isWork(target) && !work) return false;
              const current = isWork(target) ? work?.[target] : draft.rules[target];
              const absent = draft.omitted.some((option) => option === target);
              if (!current?.text && !(target === "gross" && work?.open) && !absent) return true;
              return window.confirm(
                absent
                  ? "Restore this tender option and link the selected minimum?"
                  : "Replace the current field and its source link? Earlier readings stay in the source log.",
              );
            }}
            remember={(crop, field, run) => {
              const { rgba: _, ...source } = crop;
              const row: Observation = {
                id: ++counter.current,
                field,
                source,
                run,
                timestamp: new Date().toISOString(),
              };
              setRows((prev) => [...prev, row]);
              edit(true);
              saved(false);
              return row;
            }}
            onApply={(target, key, cell, ref, observation, entered) => {
              const w = draft.works.find((w) => w.key === key);
              const { origin } = cell;
              if (!origin || !("ref" in origin) || (isWork(target) && !w)) return false;
              const next = insert(draft, target, key, cell, ref);
              const application: Application = {
                timestamp: new Date().toISOString(),
                target,
                workKey: isWork(target) ? key : null,
                label: isWork(target) ? next.works.find((v) => v.key === key)!.reference : "Tender",
                method: origin.kind,
                ...(entered !== undefined ? { entered } : {}),
                value: origin.kind === "open" ? null : cell.text,
              };
              setRows((prev) =>
                prev.map((row) =>
                  row.id === origin.ref
                    ? { ...row, applications: [...(row.applications ?? []), application] }
                    : row,
                ),
              );
              modify(next, observation);
              return true;
            }}
          />
          <SourceLog rows={rows} draft={draft} />
          <div className={s.explain}>
            <h2>What the status means</h2>
            <p>
              <strong>Accept or Test not met</strong> · All supplied possibilities agree. The desk shows
              whether the works meet the value test or fall short.
            </p>
            <p>
              <strong>Review</strong> · A particular value could change the answer. Check the requested
              field and update it.
            </p>
            <p>
              <strong>Abstain</strong> · The evidence is incomplete, unsupported or too broad. Ask for a
              clearer record.
            </p>
            <Link href="/evaluation/" target="_blank" rel="noreferrer" className="textlink">
              How often the reader gets it wrong <ArrowUpRight size={15} />
            </Link>
          </div>
        </div>
        <div className={s.stack}>
          <Criteria draft={draft} change={modify} checks={checks} pending={pending} />
          <div className={s.complete}>
            <p>Results update as you type. Check every source before acting on the comparison.</p>
            <button type="button" className="btn" onClick={go}>
              View result <ArrowUp size={17} />
            </button>
          </div>
        </div>
      </div>
      <p className={s.privacy}>
        <LockKeyhole size={16} /> The review is held in this tab. Saved reports include filenames,
        linked values and earlier readings. Keep them private. The browser can cache the model.
      </p>
    </div>
  );
}
