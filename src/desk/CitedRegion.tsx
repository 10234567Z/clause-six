"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import records from "../records/sources.json";
import { registeredArea, type RecordId, type Selection } from "../records/regions";
import { citedCrop } from "./cited-crop";
import type { Crop } from "./DocumentPicker";
import type { Source } from "./pdf";
import s from "./DocumentPicker.module.css";

const labels = ["Bid deadline", "Clause 4", "Clause 6"];
export function RegionChoices({
  record,
  index,
  disabled,
  choose,
}: {
  record: RecordId;
  index: number | null;
  disabled: boolean;
  choose: (next: number | null) => void;
}) {
  const entry = records[record];
  return (
    <div className={s.cited}>
      <strong>
        <CheckCircle2 size={16} /> Original PDF verified
      </strong>
      <p>
        {entry.title}. Its file hash matches the case study. Choose a cited area or select a different
        part of the page.
      </p>
      <div>
        {entry.regions.map((r, i) => (
          <button
            type="button"
            key={i}
            aria-pressed={i === index}
            disabled={disabled}
            onClick={() => choose(i)}
          >
            {record === "molvan" ? "Row 4 + headings" : labels[i]} · p. {r.page}
          </button>
        ))}
        <button
          type="button"
          disabled={disabled}
          aria-pressed={index === null}
          onClick={() => choose(null)}
        >
          Select by hand
        </button>
      </div>
    </div>
  );
}

/** Only used when a locally selected PDF matches an original's SHA-256.
 * Rebuild the specified figure from that file. PDF.js and the evaluation
 * renderer (PDFium) may antialias text differently at the same scale. */
export function CitedRegion({
  source,
  selection,
  name,
  onChange,
}: {
  source: Source;
  selection: Selection;
  name: string;
  onChange: (crop: Crop | null) => void;
}) {
  const preview = useRef<HTMLCanvasElement>(null);
  const [state, show] = useState<"loading" | "ready" | "failed">("loading");
  const region = registeredArea(selection);
  const {
    page,
    location,
    boxes,
    frame: [width, height],
  } = region;
  const emit = useEffectEvent(onChange);
  const { record, region: index } = selection;
  useEffect(() => {
    const ctrl = new AbortController();
    citedCrop(source, { record, region: index }, name, preview.current!, ctrl.signal)
      .then((crop) => {
        if (ctrl.signal.aborted) return;
        emit(crop);
        show("ready");
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          emit(null);
          show("failed");
        }
      });
    return () => ctrl.abort();
  }, [source, record, index, name]);
  return (
    <figure className={s.preview}>
      <figcaption>
        Page {page} · {location}
      </figcaption>
      {state === "loading" && <p role="status">Reading page {page} from your file…</p>}
      {state === "failed" && <p role="alert">Couldn’t display this area. Select the field by hand.</p>}
      <canvas
        ref={preview}
        width={width}
        height={height}
        hidden={state !== "ready"}
        aria-label={location}
      />
      {state === "ready" && (
        <p>
          {boxes.length > 1 ? "Column headings and the selected row are placed together. " : ""}The
          browser’s rendering can differ slightly from the recorded run.
        </p>
      )}
    </figure>
  );
}
