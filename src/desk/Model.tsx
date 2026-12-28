"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, Check, ChevronDown, Cpu, Download, FolderOpen, X } from "lucide-react";
import { files, repository, revision, totalBytes } from "../../reader/browser/weights";
import { repository as project } from "../site";
import type { usePatram } from "./usePatram";
import s from "./Model.module.css";

type Hook = ReturnType<typeof usePatram>;
const gb = (n: number) => (n / 1e9).toFixed(2) + " GB";
const labels = {
  download: "Downloading model files",
  verify: "Checking SHA-256",
  vision: "Reading the selected pixels",
  prefix: "Building image context",
  prompt: "Reading the question",
  decode: "Generating tokens",
};

function Progress({ reader }: { reader: Hook }) {
  const p = reader.progress;
  const reading = reader.state === "reading";
  const bytes = p && ["verify", "download"].includes(p.phase);
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const start = performance.now();
    const interval = window.setInterval(() => {
      setElapsed(Math.floor((performance.now() - start) / 1000));
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);
  return (
    <div className={s.running}>
      <div>
        <span role="status">
          {p
            ? `${labels[p.phase]}${p.phase === "prompt" || p.phase === "decode" ? ` · view ${p.index + 1}/2` : ""}`
            : reading
              ? "Preparing the selected pixels…"
              : "Opening model files…"}
        </span>
        <button type="button" onClick={reader.cancel}>
          <X size={15} /> Stop
        </button>
      </div>
      <progress value={p?.done} max={p?.total ?? 1} aria-label="Current stage" />
      <span className={s.elapsed} role="timer">
        {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, "0")} elapsed
      </span>
      {p && (
        <p>
          {bytes
            ? `${gb(p.done)} / ${gb(p.total)}`
            : p.phase === "decode"
              ? `${p.done} tokens · limit ${p.total}`
              : `Layer ${p.done} of ${p.total}`}
        </p>
      )}
      <p>
        {reading
          ? "Keep this page open. Stopping releases the reader."
          : reader.fromDisk
            ? "Keep the files available. If you stop, select all four files again."
            : p?.phase === "verify"
              ? "Checking the model files before opening the reader."
              : "A stopped shard download can resume on this device."}
      </p>
    </div>
  );
}
export function Model({
  reader,
  show,
  toggle,
}: {
  reader: Hook;
  show: boolean;
  toggle: (v: boolean) => void;
}) {
  const chooser = useRef<HTMLInputElement>(null);
  const ready = reader.state === "ready";
  const selected = reader.bytes === totalBytes;
  const currentCache = ready && !reader.fromDisk ? totalBytes : reader.bytes;
  const title = reader.busy
    ? reader.state === "reading"
      ? "Reading"
      : reader.state === "clearing"
        ? "Removing"
        : "Preparing"
    : ready
      ? "Ready"
      : selected
        ? "Cached"
        : "Set up";
  return (
    <div className={s.model} id="model">
      <button
        type="button"
        className={s.top}
        onClick={() => toggle(!show)}
        aria-expanded={show}
        aria-controls="model-details"
      >
        <Cpu size={19} />
        <strong>Patram 1.5</strong>
        <span>7B · 4-bit</span>
        <b>
          {ready && <Check size={15} />}
          {title}
          {!reader.busy && !ready && !selected && " reader"}
        </b>
        <ChevronDown size={17} />
      </button>
      {reader.state === "reading" || reader.state === "loading" ? (
        <Progress key={reader.state} reader={reader} />
      ) : null}
      {reader.error && (
        <p className={s.error} role="alert">
          {reader.error}
        </p>
      )}
      <div className={s.body} id="model-details" hidden={!show}>
        {ready ? (
          <p>
            Running locally from {reader.fromDisk ? "your selected files" : "verified browser storage"}.
            Your document stays on this device. Select an area and field, then click{" "}
            <strong>Read with Patram</strong>. The last resized image stays in memory for reuse. Close
            the reader to release it.
          </p>
        ) : (
          <>
            <p>
              Use a recent desktop browser with WebAssembly SIMD over HTTPS or localhost. Allow
              <strong> 816 MiB of RAM</strong> for the reader plus memory for the browser and document.
              CPU reads can take several minutes per field.
            </p>
            <p>
              In{" "}
              <a href={`${project}/tree/main/evidence/browser`} target="_blank" rel="noreferrer">
                three Chromium tests
              </a>
              , two fields took 23 min 30 s from a PDF with selected files. With a prepared image they
              took 8 minutes with browser storage and 17 minutes with selected files. Allow extra time
              for setup. The download and verification took about 9 minutes in one run. Times vary.
            </p>
            <p>
              <strong>Download:</strong> {gb(totalBytes)} from Hugging Face. Use a regular window with 5
              GB of free browser storage (OPFS). Private windows may run out of space. Keep only one
              reader open because it locks the cached files.
            </p>
            <p>
              <strong>Local files:</strong> Select all four files together to skip the download and
              browser storage. Select them again after closing the reader.
            </p>
            <p>
              Manual checks and the{" "}
              <a
                target="_blank"
                rel="noreferrer"
                href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/case/`}
              >
                public case
              </a>{" "}
              work without the download.
            </p>
          </>
        )}
        {currentCache === null && (
          <p className={s.cached}>Couldn’t check browser storage. You can still select local files.</p>
        )}
        {currentCache !== null && currentCache > 0 && (
          <p className={s.cached}>Model files in browser storage: {gb(currentCache)}.</p>
        )}
        {!reader.busy && (
          <div className={s.controls}>
            {ready ? (
              <button type="button" className="btn alt small" onClick={reader.cancel}>
                Close reader
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => reader.load(selected ? "cache" : "download")}
                >
                  {selected ? <Check size={16} /> : <Download size={16} />}
                  {selected
                    ? "Verify & open"
                    : reader.bytes
                      ? "Resume download"
                      : `Download ${gb(totalBytes)}`}
                </button>
                <input
                  ref={chooser}
                  type="file"
                  hidden
                  multiple
                  accept=".json,.safetensors"
                  onChange={(e) => {
                    const chosen = Array.from(e.target.files ?? []);
                    e.target.value = "";
                    if (chosen.length) reader.load(chosen);
                  }}
                />
                <button
                  type="button"
                  className="btn alt small"
                  onClick={() => chooser.current?.click()}
                >
                  <FolderOpen size={16} />
                  Select local files
                </button>
              </>
            )}
            {(currentCache === null || currentCache > 0 || (reader.error && !reader.fromDisk)) && (
              <button
                type="button"
                className={s.remove}
                onClick={() => {
                  if (
                    window.confirm(
                      ready && !reader.fromDisk
                        ? "Close the reader and remove the downloaded Patram files from this browser? Your own files stay on disk."
                        : "Remove the downloaded Patram files from this browser? Your own files stay on disk.",
                    )
                  )
                    reader.clear();
                }}
              >
                Remove cache
              </button>
            )}
          </div>
        )}
        <details>
          <summary>Which model files?</summary>
          <p>
            Select the tokenizer and all three original shards together. The reader checks all four
            SHA-256 fingerprints before use.
          </p>
          {files.map((f) => (
            <a
              key={f.name}
              href={`https://huggingface.co/${repository}/resolve/${revision}/${f.name}`}
              target="_blank"
              rel="noreferrer"
            >
              {f.name} <ArrowUpRight size={13} />
            </a>
          ))}
        </details>
      </div>
    </div>
  );
}
