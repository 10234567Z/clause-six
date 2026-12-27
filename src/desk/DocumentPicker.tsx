"use client";

import { useEffect, useId, useRef, useState, type PointerEvent } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Crop as CropIcon,
  FileText,
  FolderOpen,
  Hand,
  LoaderCircle,
  LockKeyhole,
  Minus,
  Plus,
  RotateCw,
  X,
} from "lucide-react";
import { drawPage, openFile, PickerError, type Source } from "./pdf";
import { identify, type Selection } from "../records/regions";
import { CitedRegion, RegionChoices } from "./CitedRegion";
import styles from "./DocumentPicker.module.css";

export type Crop = {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  page: number;
  /** Clockwise user rotation after intrinsic file orientation. */
  rotation: number;
  name: string;
  sha256: string;
  box: [number, number, number, number];
  pageSize: [number, number];
  /** If present, box is the last (value) rectangle. The citation includes any extra heading. */
  citation?: Selection;
};
type Props = {
  onChange: (value: Crop | null, mode?: "adjust") => void;
  onEditing: (active: boolean) => void;
  disabled: boolean;
  canReplace: () => boolean;
};
type Box = Crop["box"];
type Grip = "nw" | "ne" | "se" | "sw";
type Drag = {
  id: number;
  x: number;
  y: number;
  mode: "draw" | "move" | "pan" | Grip;
  original: Box | null;
};

export function DocumentPicker({ onChange, onEditing, disabled, canReplace }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [item, setItem] = useState<{ file: File | null; id: number }>({ file: null, id: 0 });
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  function replace(file: File | null, message = "") {
    if (!canReplace()) return;
    onChange(null);
    setError(message);
    setItem((old) => ({ file, id: old.id + 1 }));
  }
  const browse = () => input.current?.click();
  return (
    <div className={styles.root}>
      <input
        hidden
        ref={input}
        type="file"
        disabled={disabled}
        accept="application/pdf,image/png,image/webp,image/jpeg,.pdf,.png,.jpg,.jpeg,.webp"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) replace(file);
        }}
      />
      {!item.file ? (
        <button
          type="button"
          disabled={disabled}
          className={styles.drop}
          data-over={dragging}
          onClick={browse}
          onDragOver={(e) => {
            e.preventDefault();
            if (!disabled) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (!disabled) {
              const files = e.dataTransfer.files;
              if (files.length === 1) replace(files[0]);
              else replace(null, "Drop one file at a time.");
            }
          }}
        >
          <span className={styles.folder}>
            <FolderOpen size={26} strokeWidth={1.7} />
          </span>
          <strong>Drop a document here</strong>
          <span>PDF or still PNG, JPEG or WebP · up to 128 MB</span>
          <span>Images: 40 megapixels, 12,000 px per side</span>
          <span className={styles.choose}>Choose file</span>
        </button>
      ) : (
        <>
          <div className={styles.file}>
            <FileText size={18} />
            <span title={item.file.name} dir="auto">
              {item.file.name}
            </span>
            <button type="button" disabled={disabled} onClick={browse}>
              Replace
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => replace(null)}
              aria-label="Remove document"
              title="Remove document"
            >
              <X />
            </button>
          </div>
          <Document key={item.id} file={item.file} {...{ disabled, onChange, onEditing, canReplace }} />
        </>
      )}
      {error && <ErrorText message={error} />}
      <div className={styles.private}>
        <LockKeyhole size={14} /> Your document stays on this device.
      </div>
    </div>
  );
}

function ErrorText({ message }: { message: string }) {
  return (
    <p className={styles.error} role="alert">
      {message}
    </p>
  );
}
function Loading({ label }: { label: string }) {
  return (
    <div role="status" className={styles.loading}>
      <LoaderCircle size={17} />
      {label}
    </div>
  );
}

function Document({ file, disabled, onChange, onEditing, canReplace }: Props & { file: File }) {
  const [source, setSource] = useState<Source>();
  const [error, setError] = useState("");
  const [page, setPage] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const [index, choose] = useState<number | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    openFile(file, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setSource(result);
      })
      .catch((reason) => {
        if (!controller.signal.aborted)
          setError(
            reason instanceof PickerError
              ? reason.message
              : "Couldn’t open this file. Check that it’s a valid PDF or image, then replace it.",
          );
      });
    return () => controller.abort();
  }, [file]);
  if (error) return <ErrorText message={error} />;
  if (!source) return <Loading label="Opening document…" />;
  const pages = source.pages;
  const record = identify(source.sha256);
  function go(next: number) {
    const bad = !Number.isInteger(next) || next < 1 || next > pages;
    setInvalid(bad);
    if (bad || next === page || disabled || !canReplace()) return;
    onChange(null);
    setPage(next);
    setRotation(0);
  }
  return (
    <>
      {record && (
        <RegionChoices
          record={record}
          index={index}
          disabled={disabled}
          choose={(next) => {
            if (next === index || !canReplace()) return;
            onChange(null);
            choose(next);
          }}
        />
      )}
      {record && index !== null ? (
        <CitedRegion
          key={index}
          source={source}
          selection={{ record, region: index }}
          name={file.name}
          onChange={onChange}
        />
      ) : (
        <>
          <div className={styles.nav}>
            {pages > 1 ? (
              <>
                <button
                  type="button"
                  aria-label="Previous page"
                  title="Previous page"
                  onClick={() => go(page - 1)}
                  disabled={disabled || page === 1}
                >
                  <ChevronLeft />
                </button>
                <label>
                  Page{" "}
                  <input
                    key={page}
                    disabled={disabled}
                    type="text"
                    inputMode="numeric"
                    defaultValue={page}
                    onFocus={(e) => e.currentTarget.select()}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === "Escape") {
                        e.preventDefault();
                        if (e.key === "Escape") e.currentTarget.value = String(page);
                        e.currentTarget.blur();
                      }
                    }}
                    onBlur={(e) => {
                      const value = e.target.value.trim();
                      go(/^\d+$/.test(value) ? Number(value) : NaN);
                      e.target.value = String(page);
                    }}
                  />
                </label>
                <span>of {pages}</span>
                <button
                  type="button"
                  aria-label="Next page"
                  title="Next page"
                  onClick={() => go(page + 1)}
                  disabled={disabled || page === pages}
                >
                  <ChevronRight />
                </button>
              </>
            ) : (
              <span>Page 1 of 1</span>
            )}
            <button
              type="button"
              className={styles.end}
              aria-label="Rotate page clockwise"
              title="Rotate page clockwise"
              disabled={disabled}
              onClick={() => {
                if (!canReplace()) return;
                onChange(null);
                setRotation((rotation + 90) % 360);
              }}
            >
              <RotateCw />
            </button>
          </div>
          {invalid && (
            <ErrorText message={`Enter a page from 1 to ${pages}. Still showing page ${page}.`} />
          )}
          <Editor
            key={`${page}:${rotation}`}
            {...{ source, page, rotation, disabled, onChange, onEditing, canReplace }}
            name={file.name}
          />
        </>
      )}
    </>
  );
}

const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));
function moved([l, t, r, b]: Box, dx: number, dy: number, w: number, h: number): Box {
  const x = clamp(l + dx, w - (r - l)),
    y = clamp(t + dy, h - (b - t));
  return [x, y, x + r - l, y + b - t];
}
function rectangle(x: number, y: number, u: number, v: number): Box {
  return [Math.min(x, u), Math.min(y, v), Math.max(x, u), Math.max(y, v)];
}
const levels = [100, 125, 150, 200, 250, 300, 400, 500];

function Editor({
  source,
  page,
  rotation,
  name,
  onChange,
  onEditing,
  disabled,
  canReplace,
}: Props & { source: Source; page: number; rotation: number; name: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [size, setSize] = useState<[number, number]>([0, 0]);
  const [w, h] = size;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [box, setBox] = useState<Box | null>(null);
  const [preview, setPreview] = useState<Box | null>(null);
  const outline = preview ?? box;
  const [zoom, setZoom] = useState(0);
  const [pan, setPan] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  const helpId = useId();
  const selectionId = useId();
  useEffect(() => {
    const controller = new AbortController();
    const el = canvas.current!;
    drawPage(source, page, rotation, el, controller.signal)
      .then(() => {
        if (!controller.signal.aborted) setSize([el.width, el.height]);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError(`Couldn’t display page ${page}. Try another page or replace the file.`);
      });
    return () => {
      controller.abort();
      el.width = el.height = 0;
    };
  }, [source, page, rotation]);

  // A drag only previews the next rectangle. Keep the linked pixels and any
  // reading intact until a different, usable selection has been confirmed.
  function cancelDrag() {
    drag.current = null;
    setPreview(null);
    onEditing(false);
  }
  function commit(next: Box | null, mode?: "adjust") {
    cancelDrag();
    setNotice("");
    if (next && box && next.every((v, i) => v === box[i])) return false;
    if (next) {
      const [left, top, right, bottom] = next;
      const width = right - left,
        height = bottom - top;
      if (width < 2 || height < 2) {
        setNotice("Drag a larger rectangle around the field.");
        return false;
      }
      if (!canReplace()) return false;
      let rgba: Uint8ClampedArray;
      try {
        rgba = canvas.current!.getContext("2d")!.getImageData(left, top, width, height).data;
      } catch {
        setNotice("Couldn’t read these pixels. Try a smaller selection.");
        return false;
      }
      setBox(next);
      onChange(
        { rgba, width, height, page, rotation, name, sha256: source.sha256, box: next, pageSize: size },
        mode,
      );
      return true;
    }
    if (!box || !canReplace()) return false;
    setBox(null);
    onChange(null);
    return true;
  }
  function point(e: PointerEvent) {
    const rect = canvas.current!.getBoundingClientRect();
    return [
      clamp(Math.round(((e.clientX - rect.left) * w) / rect.width), w),
      clamp(Math.round(((e.clientY - rect.top) * h) / rect.height), h),
    ];
  }
  function start(e: PointerEvent<HTMLDivElement>) {
    if (disabled || drag.current || e.button !== 0 || !e.isPrimary) return;
    // Native touch scrolling can continue from the document to the outer page.
    if (pan && e.pointerType === "touch") return;
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    if (pan) {
      drag.current = {
        id: e.pointerId,
        mode: "pan",
        x: e.clientX + scroll.current!.scrollLeft,
        y: e.clientY + scroll.current!.scrollTop,
        original: box,
      };
      return;
    }
    const [x, y] = point(e);
    const mode = ((e.target as HTMLElement).dataset.mode as Drag["mode"]) || "draw";
    drag.current = { id: e.pointerId, x, y, mode, original: box };
    setNotice("");
    onEditing(true);
  }
  function update(e: PointerEvent, end = false) {
    const d = drag.current;
    if (!d || e.pointerId !== d.id || disabled) return;
    if (d.mode === "pan") {
      scroll.current!.scrollTo(d.x - e.clientX, d.y - e.clientY);
      if (end) drag.current = null;
      return;
    }
    const [x, y] = point(e);
    let next = rectangle(d.x, d.y, x, y);
    if (d.original && d.mode !== "draw") {
      const [l, t, r, b] = d.original;
      const west = d.mode.includes("w"),
        north = d.mode.includes("n");
      next =
        d.mode === "move"
          ? moved(d.original, x - d.x, y - d.y, w, h)
          : rectangle(
              west ? r : l,
              north ? b : t,
              clamp((west ? l : r) + x - d.x, w),
              clamp((north ? t : b) + y - d.y, h),
            );
    }
    if (end) commit(next, d.mode === "draw" ? undefined : "adjust");
    else setPreview(next);
  }
  function magnify(index: number) {
    const frame = scroll.current!;
    const rect = canvas.current!.getBoundingClientRect();
    const x = box
      ? (box[0] + box[2]) / (2 * w)
      : (frame.scrollLeft + Math.min(frame.clientWidth, rect.width) / 2) / rect.width;
    const y = box
      ? (box[1] + box[3]) / (2 * h)
      : (frame.scrollTop + Math.min(frame.clientHeight, rect.height) / 2) / rect.height;
    setZoom(index);
    requestAnimationFrame(() => {
      const el = canvas.current;
      if (el)
        frame.scrollTo(
          el.clientWidth * x - frame.clientWidth / 2,
          el.clientHeight * y - frame.clientHeight / 2,
        );
    });
  }
  if (error) return <ErrorText message={error} />;
  return (
    <>
      {!w && <Loading label={`Rendering page ${page}…`} />}
      <div hidden={!w}>
        <p className={styles.tip}>
          {pan
            ? "Scroll the page or drag to pan. Choose Select area to crop."
            : "Drag tightly around one field, including its heading."}
        </p>
        <div className={styles.tools}>
          <button
            type="button"
            aria-label="Select area"
            title="Select area"
            aria-pressed={!pan}
            disabled={disabled}
            onClick={() => setPan(false)}
          >
            <CropIcon />
            <span>Select</span>
          </button>
          <button
            type="button"
            aria-label="Pan page"
            title="Pan page"
            aria-pressed={pan}
            disabled={disabled}
            onClick={() => setPan(true)}
          >
            <Hand />
            <span>Pan</span>
          </button>
          <button
            type="button"
            aria-label="Zoom out"
            title="Zoom out"
            disabled={zoom === 0}
            className={styles.end}
            onClick={() => magnify(zoom - 1)}
          >
            <Minus />
          </button>
          <button
            type="button"
            aria-label={`Fit page width · ${levels[zoom]}%`}
            title="Fit width"
            onClick={() => magnify(0)}
          >
            {levels[zoom]}%
          </button>
          <button
            type="button"
            aria-label="Zoom in"
            title="Zoom in"
            disabled={zoom === levels.length - 1}
            onClick={() => magnify(zoom + 1)}
          >
            <Plus />
          </button>
        </div>
        <div ref={scroll} className={styles.viewport}>
          <div
            role="group"
            tabIndex={disabled ? -1 : 0}
            aria-label={`Page ${page} crop editor`}
            aria-describedby={`${helpId} ${selectionId}`}
            data-pan={pan}
            data-disabled={disabled}
            className={styles.stage}
            style={{ width: `${levels[zoom]}%` }}
            onPointerDown={start}
            onPointerMove={(e) => update(e)}
            onPointerUp={(e) => update(e, true)}
            onLostPointerCapture={(e) => {
              if (drag.current?.id === e.pointerId) cancelDrag();
            }}
            onPointerCancel={(e) => {
              if (drag.current?.id === e.pointerId) cancelDrag();
            }}
            onKeyDown={(e) => {
              if (disabled) return;
              if (e.key === "Escape") {
                e.preventDefault();
                if (drag.current && drag.current.mode !== "pan") cancelDrag();
                else commit(null);
                return;
              }
              if (drag.current) return;
              if (e.key === "Enter" && !box && !pan) {
                e.preventDefault();
                const rect = canvas.current!.getBoundingClientRect();
                const frame = scroll.current!;
                const pw = Math.min(w, (frame.clientWidth * w) / rect.width),
                  ph = Math.min(h, (frame.clientHeight * h) / rect.height);
                const x = (frame.scrollLeft * w) / rect.width,
                  y = (frame.scrollTop * h) / rect.height;
                commit([
                  Math.floor(x + pw * 0.2),
                  Math.floor(y + ph * 0.4),
                  clamp(Math.ceil(x + pw * 0.8), w),
                  clamp(Math.ceil(y + ph * 0.6), h),
                ]);
                return;
              }
              if (!box || pan || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key))
                return;
              e.preventDefault();
              const step = e.altKey ? 10 : 1;
              const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
              const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
              const [l, t, r, b] = box;
              const next: Box = e.shiftKey
                ? [l, t, Math.max(l + 2, clamp(r + dx, w)), Math.max(t + 2, clamp(b + dy, h))]
                : moved(box, dx, dy, w, h);
              if (!commit(next, "adjust")) return;
              const frame = scroll.current!;
              const rect = canvas.current!.getBoundingClientRect();
              const bounds = frame.getBoundingClientRect();
              const x =
                rect.left + (rect.width * next[dx < 0 && !e.shiftKey ? 0 : 2]) / w - bounds.left;
              const y = rect.top + (rect.height * next[dy < 0 && !e.shiftKey ? 1 : 3]) / h - bounds.top;
              frame.scrollBy(
                dx ? x - clamp(x - 8, frame.clientWidth - 16) - 8 : 0,
                dy ? y - clamp(y - 8, frame.clientHeight - 16) - 8 : 0,
              );
            }}
          >
            <canvas
              ref={canvas}
              role="img"
              aria-label={`Page ${page}, ${w} by ${h} pixels, rotated ${rotation} degrees. Use the original to verify the text.`}
            />
            {outline && (
              <div
                data-mode="move"
                className={styles.selection}
                style={{
                  left: `${(outline[0] / w) * 100}%`,
                  top: `${(outline[1] / h) * 100}%`,
                  width: `${((outline[2] - outline[0]) / w) * 100}%`,
                  height: `${((outline[3] - outline[1]) / h) * 100}%`,
                }}
              >
                {["nw", "ne", "se", "sw"].map((mode) => (
                  <span key={mode} data-mode={mode} />
                ))}
              </div>
            )}
          </div>
        </div>
        <span className="sr" id={selectionId} aria-live="polite" aria-atomic="true">
          {box
            ? `Selection: ${box[2] - box[0]} by ${box[3] - box[1]} pixels. Left ${box[0]}, top ${box[1]}.`
            : "No selection."}
        </span>
        <div className={styles.status}>
          <span>
            {outline
              ? `${outline[2] - outline[0]} × ${outline[3] - outline[1]} px`
              : pan
                ? "Drag to pan"
                : "No area selected"}
          </span>
          {!("getPage" in source.content) && (
            <button type="button" disabled={disabled} onClick={() => commit([0, 0, w, h])}>
              Use whole image
            </button>
          )}
          <button type="button" disabled={!box || disabled} onClick={() => commit(null)}>
            Clear selection
          </button>
        </div>
        {notice && <ErrorText message={notice} />}
        <details className={styles.keys}>
          <summary>Keyboard controls</summary>
          <p id={helpId}>
            Focus the page in select mode. Enter starts a selection. Arrow keys move it; Shift + arrows
            resize it. Hold Alt for 10 px steps. Esc clears.
          </p>
        </details>
      </div>
    </>
  );
}
