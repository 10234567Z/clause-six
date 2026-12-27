"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import records from "../records/sources.json";
import { citationScale, registeredArea, type RecordId, type Selection } from "../records/regions";
import type { Crop } from "./DocumentPicker";
import { drawPage, type Source } from "./pdf";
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
    const original = document.createElement("canvas");
    const result = preview.current!;
    async function crop() {
      await drawPage(source, page, 0, original, ctrl.signal, citationScale);
      ctrl.signal.throwIfAborted();
      const ctx = result.getContext("2d", { willReadFrequently: true })!;
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, width, height);
      let top = Math.floor((height - boxes.reduce((sum, [, t, , b]) => sum + b - t, 0)) / 2);
      for (const [l, t, r, b] of boxes) {
        const w = r - l,
          h = b - t;
        if (l < 0 || t < 0 || r > original.width || b > original.height || w > width || top < 0)
          throw Error("Outside document");
        ctx.drawImage(original, l, t, w, h, Math.floor((width - w) / 2), top, w, h);
        top += h;
      }
      emit({
        name,
        sha256: source.sha256,
        page,
        rotation: 0,
        pageSize: [original.width, original.height],
        box: boxes.at(-1) as Crop["box"],
        citation: { record, region: index },
        width,
        height,
        rgba: ctx.getImageData(0, 0, width, height).data,
      });
      show("ready");
    }
    crop()
      .catch(() => {
        if (!ctrl.signal.aborted) {
          emit(null);
          show("failed");
        }
      })
      .finally(() => {
        original.width = original.height = 0;
      });
    return () => ctrl.abort();
  }, [source, record, index, name, boxes, width, height, page]);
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
