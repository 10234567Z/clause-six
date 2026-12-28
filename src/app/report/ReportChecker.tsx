"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, CheckCircle2, Download, Files, FileSearch, LockKeyhole, X } from "lucide-react";
import wasm from "hash-wasm/dist/sha256.umd.min.js";
import { Origin } from "@/desk/Criteria";
import { downloadReport } from "@/desk/download";
import { needsIndependence, questions, ruleKeys, type Cell, type Target } from "@/desk/draft";
import { rebuildReport, reportLimit, ReportProblem } from "@/desk/replay";
import { customMillions } from "@/desk/precision";
import { Result } from "@/desk/Result";
import { SourceLog } from "@/desk/SourcePane";
import { dateFromText, rupees } from "@/reading/protocol";
import { deadlines } from "@/records/case";
import { RecordedInDesk } from "@/records/Recorded";
import records from "@/records/sources.json";
import { day, money, prettySeconds } from "@/ui/format";
import { ReviewLink } from "@/ui/Header";
import type { browserReports } from "../../../scripts/browser-reports";
import type { PublicReading } from "../../../scripts/source-traces";
import { InputCheck } from "./InputCheck";
import s from "./report.module.css";

type Replay = ReturnType<typeof rebuildReport>;
type Report = Replay["report"];
type BrowserRun = ReturnType<typeof browserReports>[number];

function originals(report: Report) {
  const docs = new Map<string, string>();
  for (const doc of Object.values(report.published)) docs.set(doc.sha256, doc.title);
  for (const { source } of report.observations) {
    if (!docs.has(source.sha256)) docs.set(source.sha256, source.issuer?.title ?? source.name);
  }
  return docs;
}

async function fingerprint(file: File, signal: AbortSignal) {
  if (!file.size || file.size > 128 * 1024 ** 2) throw Error();
  const hash = await wasm.createSHA256();
  // Hash only selected bytes, in order. Never open a PDF, decode an image
  // or follow a filename or URL supplied in a report.
  const chunk = 2 * 1024 ** 2;
  for (let offset = 0; offset < file.size; offset += chunk) {
    signal.throwIfAborted();
    const bytes = await file.slice(offset, offset + chunk).arrayBuffer();
    signal.throwIfAborted();
    if (bytes.byteLength !== Math.min(chunk, file.size - offset)) throw Error();
    hash.update(new Uint8Array(bytes));
  }
  return hash.digest("hex");
}

function Originals({ docs, expected }: { docs: Map<string, string>; expected?: string }) {
  const [matched, match] = useState(new Set<string>());
  const [filing, setFiling] = useState<File>();
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function compare(files: File[]) {
    if (!files.length) return;
    request.current?.abort();
    const next = new AbortController();
    request.current = next;
    setBusy(true);
    warn("");
    const verified = new Set(matched);
    let failed = 0;
    let different = 0;
    let original: File | undefined;
    for (const file of files) {
      let digest: string;
      try {
        digest = await fingerprint(file, next.signal);
      } catch {
        if (next.signal.aborted) return;
        failed++;
        continue;
      }
      if (next.signal.aborted) return;
      if (docs.has(digest)) verified.add(digest);
      else different++;
      // Local JSON cannot opt into rendering. Only a known public report
      // can retain the matching issuer file until the next report or Clear.
      if (expected && digest === records.molvan.sha256) original = file;
    }
    match(verified);
    if (original) setFiling(original);
    const warnings = [];
    if (failed)
      warnings.push(
        `Could not check ${failed} ${failed === 1 ? "file" : "files"}. Choose readable, nonempty files up to 128 MiB each.`,
      );
    if (different)
      warnings.push(
        `${different} ${different === 1 ? "file" : "files"} did not match any original. Check for a different version or a saved copy with changed bytes.`,
      );
    warn(warnings.join(" "));
    setBusy(false);
  }
  return (
    <section className={s.panel} aria-labelledby="original-heading">
      <h2 id="original-heading">Original files</h2>
      {!docs.size ? (
        <p>No document links in this report. Verify the entries against the records by hand.</p>
      ) : (
        <>
          <p>
            Compare the SHA-256 of each file with the saved references, including earlier selections.
            Renamed copies count once.
          </p>
          <ul className={s.files}>
            {[...docs].map(([hash, title]) => (
              <li key={hash}>
                <strong>
                  <bdi>{title}</bdi>
                </strong>
                <span data-match={matched.has(hash)}>
                  {matched.has(hash) ? "Matched" : "Unchecked"}
                </span>
                <code>{hash}</code>
              </li>
            ))}
          </ul>
          <div className={s.actions}>
            <label className={`btn small alt no-print ${s.choose}`}>
              <Files size={17} /> Choose originals
              <input
                type="file"
                id="report-originals"
                multiple
                disabled={busy}
                aria-describedby="original-help"
                onChange={(event) => {
                  const files = Array.from(event.currentTarget.files ?? []);
                  event.currentTarget.value = "";
                  void compare(files);
                }}
              />
            </label>
            <strong role="status">
              {busy
                ? "Checking files…"
                : `${matched.size} of ${docs.size} ${docs.size === 1 ? "original" : "originals"} matched`}
            </strong>
          </div>
          {error && (
            <p role="alert" className={s.error}>
              {error}
            </p>
          )}
          <p id="original-help">
            Optional · up to 128 MiB each. A match confirms file bytes only. Inspect the actual fields
            and the reviewer’s choices separately.
          </p>
          {expected && <InputCheck file={filing} expected={expected} />}
        </>
      )}
    </section>
  );
}

function entry(key: Target, text: string) {
  if (!text.trim()) return "Missing";
  const { task } = questions[key];
  return text
    .split(";")
    .map((raw) => {
      if (task === "threshold" || task === "rupees") {
        const value = rupees(raw);
        if (value) return money(value);
      }
      if (task === "date") {
        const date = dateFromText(raw);
        if (date) return day(date);
      }
      return raw;
    })
    .join("; ");
}

function Field({ name, cell, note }: { name: Target; cell: Cell; note?: string }) {
  return (
    <div>
      <dt>{name === "completion" ? "Completion date or year" : questions[name].title}</dt>
      <dd>
        <bdi>{note ?? entry(name, cell.text)}</bdi>
        <Origin cell={cell} />
      </dd>
    </div>
  );
}

function Inputs({ report }: { report: Report }) {
  const { draft, sourceChecks, publicComparisons } = report;
  const confirmWorks = needsIndependence(draft, report.format);
  const manual = [
    ...Object.values(draft.rules),
    ...draft.works.flatMap((w) => [w.gross, w.completion]),
  ].some((cell) => cell.origin?.kind === "manual");
  return (
    <section className={s.panel} aria-labelledby="input-heading">
      <h2 id="input-heading">Inputs and sources</h2>
      {manual && (
        <p>
          Source checks across pages and files cover linked fields only. Verify hand entries separately.
        </p>
      )}
      <h3>Tender terms</h3>
      <p>
        {draft.notice === "custom"
          ? "Custom terms"
          : `${report.published[draft.notice].title} · ${report.published[draft.notice].reference}`}
      </p>
      <dl className={s.fields}>
        {ruleKeys.map((key) => (
          <Field
            key={key}
            name={key}
            cell={draft.rules[key]}
            note={draft.omitted.some((k) => k === key) ? "Marked absent" : undefined}
          />
        ))}
      </dl>
      <p>{report.partialYearRule.note}</p>
      {draft.works.map((work, index) => (
        <div key={work.key}>
          <h3>
            Work {index + 1} · <bdi>{work.reference || "No reference"}</bdi>
          </h3>
          <dl className={s.fields}>
            <Field
              name="gross"
              cell={work.gross}
              note={work.open ? "Unreadable · all positive whole rupees" : undefined}
            />
            <Field name="completion" cell={work.completion} />
            <div>
              <dt>Count this work</dt>
              <dd>{{ yes: "Yes", no: "No", unclear: "Uncertain" }[work.count]}</dd>
            </div>
          </dl>
          {publicComparisons
            .filter((r) => r.workKey === work.key)
            .map(({ note }) => (
              <p key={work.key}>{note}</p>
            ))}
        </div>
      ))}
      {(confirmWorks || sourceChecks.length > 0) && <h3>Reviewer confirmations</h3>}
      {confirmWorks && (
        <p>
          {report.format === "clause-six/2" && "For works that could count: "}
          Each work is distinct and the listed possibilities are complete and independent:{" "}
          {draft.independent ? "confirmed" : "unconfirmed"}.
        </p>
      )}
      {sourceChecks.map((check) => (
        <p key={check.id}>
          {check.workKey === null
            ? "Same notice and revision"
            : `Same work for both fields of Work ${draft.works.findIndex((w) => w.key === check.workKey) + 1}`}
          : {check.approved ? "confirmed." : check.reason}
        </p>
      ))}
    </section>
  );
}

function Checked({
  replay: { report, rows },
  readings,
  publicRun,
}: {
  replay: Replay;
  readings: PublicReading[];
  publicRun?: BrowserRun;
}) {
  const recorded = new Set(report.recorded.map((r) => r.id));
  return (
    <div className={s.checked}>
      <div className={s.success}>
        <CheckCircle2 size={23} />
        <div>
          <strong role="status">Report is consistent</strong>
          <p>
            {publicRun ? "Public browser run · " : ""}Saved{" "}
            <time dateTime={report.createdAt}>
              {report.createdAt.slice(0, 19).replace("T", " ")} UTC
            </time>
            . The calculation and source links reproduce. This report is unsigned. It checks only the
            amount. Verify the records and eligibility separately.
          </p>
        </div>
      </div>
      <Result
        result={report.result}
        input={report.input}
        empty={false}
        precision={report.precisionChecks}
        conversions={customMillions(report.draft, rows)}
        partialYears={report.partialYearRule}
        links={report.fieldSources}
      />
      <div className={s.columns}>
        <Inputs report={report} />
        <div className={s.stack}>
          <Originals docs={originals(report)} expected={publicRun?.rgbSha256} />
          <SourceLog rows={rows} draft={report.draft} saved />
          <RecordedInDesk rows={readings.filter((r) => recorded.has(r.id))} />
        </div>
      </div>
    </div>
  );
}

export function ReportChecker({ readings, runs }: { readings: PublicReading[]; runs: BrowserRun[] }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  const [loaded, setLoaded] = useState<{ id: number; replay: Replay; run?: BrowserRun } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, warn] = useState("");
  const sequence = useRef(0);
  const picker = useRef<HTMLInputElement>(null);
  const reading = useRef<FileReader | null>(null);
  useEffect(
    () => () => {
      sequence.current++;
      reading.current?.abort();
    },
    [],
  );
  function clear() {
    sequence.current++;
    reading.current?.abort();
    reading.current = null;
    setLoaded(null);
    setBusy(false);
    warn("");
    if (picker.current) picker.current.value = "";
  }
  async function load(source: File | BrowserRun) {
    clear();
    const id = sequence.current;
    try {
      if (!(source instanceof File)) {
        setLoaded({ id, replay: rebuildReport(source.text, readings), run: source });
        return;
      }
      setBusy(true);
      if (!source.size || source.size > reportLimit)
        throw new ReportProblem("Choose a nonempty Clause Six report up to 32 MiB.");
      const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
        const reader = new FileReader();
        reading.current = reader;
        reader.onabort = reader.onerror = () => reject(reader.error);
        reader.onload = () => {
          if (reader.result instanceof ArrayBuffer && reader.result.byteLength === source.size)
            resolve(reader.result);
          else reject(new Error());
        };
        reader.readAsArrayBuffer(source);
      });
      if (id !== sequence.current) return;
      const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
      setLoaded({ id, replay: rebuildReport(text, readings) });
    } catch (error) {
      if (id === sequence.current)
        warn(
          error instanceof ReportProblem
            ? error.message
            : "Could not read the report. Choose the original JSON download.",
        );
    } finally {
      if (id === sequence.current) {
        reading.current = null;
        setBusy(false);
      }
    }
  }
  const active = loaded?.run;
  return (
    <div className={`wrap ${s.page}`}>
      <header>
        <p className="kicker">Clause Six &nbsp;/&nbsp; Read only</p>
        <h1 className="no-print">Check a saved report</h1>
        <p className="intro no-print">
          Recalculate the amount test from a Clause Six download. Check the readings behind each figure
          and match the original files without running Patram again.
        </p>
      </header>
      <div className={`${s.open} no-print`}>
        <div className={s.actions}>
          {ready ? (
            <label className={`btn ${s.choose}`}>
              <FileSearch size={19} /> {loaded ? "Choose another report" : "Choose report"}
              <input
                type="file"
                id="saved-report"
                ref={picker}
                accept=".json,application/json"
                disabled={busy}
                aria-describedby="report-help"
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (file) void load(file);
                }}
              />
            </label>
          ) : (
            <div>
              <span role="status">Opening the checker…</span>
              <noscript> Enable JavaScript to check a saved report locally.</noscript>
            </div>
          )}
          {(loaded || busy || error) && (
            <button
              className="textlink"
              type="button"
              onClick={() => {
                clear();
                requestAnimationFrame(() => picker.current?.focus());
              }}
            >
              <X size={16} /> Clear report
            </button>
          )}
          <span id="report-help">Original JSON download · up to 32 MiB</span>
        </div>
        {busy && <p role="status">Checking the report…</p>}
        {error && (
          <p className={s.error} role="alert">
            {error}
          </p>
        )}
        <p className={s.privacy}>
          <LockKeyhole size={16} /> Files stay in this tab. Keep reports private: they include
          filenames, entered values and previous readings.
        </p>
      </div>
      {!busy && (!loaded || active) && (
        <section id="browser-run" className={`${s.archive} no-print`} aria-labelledby="browser-heading">
          <div>
            <p className="kicker">Public reports &nbsp;/&nbsp; BARC Tarapur</p>
            <h2 id="browser-heading">Replay a browser run</h2>
            <p>
              Patram read Molvan’s value and year in {prettySeconds(runs[0].seconds)} after setup in
              Chromium. Recalculate either notice from the same saved readings. No model download.
            </p>
          </div>
          <div className={s.switch}>
            <div className={s.actions} role="group" aria-label="Public reports by deadline">
              {runs.map((run) => (
                <button
                  type="button"
                  key={run.notice}
                  disabled={!ready}
                  className={`btn small${active?.notice === run.notice ? "" : " alt"}`}
                  aria-pressed={active?.notice === run.notice}
                  onClick={() => void load(run)}
                >
                  {day(deadlines[run.notice])}
                </button>
              ))}
            </div>
            {active && (
              <button
                className="textlink"
                type="button"
                onClick={() => downloadReport(active.text, `clause-six-${active.notice}.json`)}
              >
                <Download size={16} /> Download public report (JSON)
              </button>
            )}
          </div>
        </section>
      )}
      {loaded ? (
        <Checked key={loaded.id} replay={loaded.replay} readings={readings} publicRun={active} />
      ) : (
        !busy && (
          <div className={s.guide}>
            <div>
              <h2>Where to find the file</h2>
              <p>
                In the review desk, choose <strong>Save report</strong> below the tender heading. Keep
                the original formatting so this check can compare every byte.
              </p>
              <ReviewLink className="textlink">
                Open review desk <ArrowUpRight size={16} />
              </ReviewLink>
            </div>
            <div>
              <h2>What a match means</h2>
              <p>
                A consistent report gives the same result from the saved inputs. It has no digital
                signature. Check who prepared it, what the documents say and whether the work qualifies.
              </p>
            </div>
          </div>
        )
      )}
    </div>
  );
}
