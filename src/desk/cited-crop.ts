import { citationScale, registeredArea, type Selection } from "../records/regions.ts";
import records from "../records/sources.json" with { type: "json" };
import type { Crop } from "./DocumentPicker";
import { drawPage, type Source } from "./pdf.ts";

/** Render the same registered pixels for a live read or a local input check.
 * Coordinates always come from the source register, never from report JSON. */
export async function citedCrop(
  source: Source,
  selection: Selection,
  name: string,
  result: HTMLCanvasElement,
  signal: AbortSignal,
): Promise<Crop> {
  signal.throwIfAborted();
  if (source.sha256 !== records[selection.record].sha256) throw Error("Wrong issuer PDF");
  const { page, pageSize, boxes, frame } = registeredArea(selection);
  const [width, height] = frame;
  const original = document.createElement("canvas");
  try {
    await drawPage(source, page, 0, original, signal, citationScale);
    signal.throwIfAborted();
    if (original.width !== pageSize[0] || original.height !== pageSize[1])
      throw Error("Unexpected page dimensions");
    result.width = width;
    result.height = height;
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
    return {
      name,
      sha256: source.sha256,
      page,
      rotation: 0,
      pageSize: [original.width, original.height],
      box: boxes.at(-1) as Crop["box"],
      citation: selection,
      width,
      height,
      rgba: ctx.getImageData(0, 0, width, height).data,
    };
  } finally {
    original.width = original.height = 0;
  }
}
