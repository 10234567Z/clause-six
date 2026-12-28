"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import wasm from "hash-wasm/dist/sha256.umd.min.js";
import { citedCrop } from "@/desk/cited-crop";
import { openFile } from "@/desk/pdf";
import records from "@/records/sources.json";
import { repository } from "@/site";
import { resize } from "../../../reader/browser/image";
import s from "./report.module.css";

const filing = records.molvan;
const page = filing.regions[0].page;
const edge = 378;

/** Recreate the common image from a matched local PDF. The registered region,
 * expected file and two reading hashes are fixed when the site is built. */
function Preview({ file, expected }: { file: File; expected: string }) {
  const preview = useRef<HTMLCanvasElement>(null);
  const [digest, setDigest] = useState<string | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const canvas = preview.current!;
    async function render() {
      const source = await openFile(file, signal, filing.sha256);
      const crop = await citedCrop(
        source,
        { record: "molvan", region: 0 },
        file.name,
        document.createElement("canvas"),
        signal,
      );
      signal.throwIfAborted();
      const rgb = resize(crop.rgba, crop.width, crop.height);
      const hash = await wasm.sha256(rgb);
      signal.throwIfAborted();
      const ctx = canvas.getContext("2d")!;
      const image = ctx.createImageData(edge, edge);
      for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
        image.data[j] = rgb[i];
        image.data[j + 1] = rgb[i + 1];
        image.data[j + 2] = rgb[i + 2];
        image.data[j + 3] = 255;
      }
      ctx.putImageData(image, 0, 0);
      setDigest(hash);
    }
    setDigest(null);
    render()
      .catch(() => {
        if (!signal.aborted) setDigest("");
      })
      .finally(() => controller.abort()); // Release the PDF worker after the comparison.
    return () => {
      controller.abort();
      // A second matching file can replace the first while this panel stays
      // open. Erase the old bitmap before paint, even if the next read fails.
      canvas.width = edge;
    };
  }, [file]);
  return (
    <>
      <p role="status" className={digest === null || digest === expected ? undefined : s.error}>
        {digest === null ? (
          `Rendering page ${page} in this tab…`
        ) : !digest ? (
          "Couldn’t rebuild the image. Hide it, check your connection to the site and choose the original filing again."
        ) : digest === expected ? (
          <>
            <strong>Model input matches.</strong> These pixels have the same SHA-256 as both recorded
            readings. This checks the image only.
          </>
        ) : (
          <>
            <strong>Model input differs.</strong> The PDF matches, but your browser rendered different
            pixels. Inspect the row and headings in the original.{" "}
            <a
              href={`${repository}/blob/main/evidence/browser/README.md#same-pdf-different-pixels`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Compare browser results <ArrowUpRight size={14} />
            </a>
          </>
        )}
      </p>
      <canvas
        hidden={!digest}
        ref={preview}
        role="img"
        aria-label={`Rebuilt model input, page ${page}, row 4: completed value and year with column headings`}
        width={edge}
        height={edge}
      />
      {digest && (
        <p>
          Rebuilt RGB SHA-256 · <code>{digest}</code>
          {digest !== expected && (
            <>
              <br />
              Saved RGB SHA-256 · <code>{expected}</code>
            </>
          )}
        </p>
      )}
    </>
  );
}

export function InputCheck({ file, expected }: { file?: File; expected: string }) {
  const [show, setShow] = useState(false);
  return (
    <div id="model-input-check" className={`${s.compare} no-print`}>
      <h3>Check the pixels Patram read</h3>
      <p>
        Match the{" "}
        <a href={`${filing.url}#page=${page}`} target="_blank" rel="noreferrer">
          Krishna Buildspace filing <ArrowUpRight size={14} />
        </a>{" "}
        above. Rebuild row 4 and its headings as a {edge} × {edge} image in this tab. No model runs.
      </p>
      <button
        type="button"
        className="btn small alt"
        disabled={!file}
        aria-expanded={show}
        onClick={() => setShow(!show)}
      >
        {show ? "Hide input" : "Rebuild Patram input"}
      </button>
      {show && file && <Preview file={file} expected={expected} />}
    </div>
  );
}
