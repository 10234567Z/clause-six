import type { PDFDocumentProxy } from "pdfjs-dist";

const assets = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}/pdf/`;

export type Source = {
  sha256: string;
  pages: number;
  content: PDFDocumentProxy | ImageBitmap;
};

export class PickerError extends Error {}

function fileType(bytes: Uint8Array) {
  const starts = (...signature: number[]) => signature.every((v, i) => bytes[i] === v);
  const header = new TextDecoder().decode(bytes.subarray(0, 1024));
  if (
    starts(255, 216, 255) ||
    starts(137, 80, 78, 71, 13, 10, 26, 10) ||
    (header.startsWith("RIFF") && String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP")
  )
    return "image";
  if (header.includes("%PDF-")) return "pdf";
  throw new PickerError("Choose a PDF, PNG, JPEG or WebP file.");
}

export async function openFile(file: File, signal: AbortSignal): Promise<Source> {
  if (!file.size) throw new PickerError("This file is empty. Choose another copy.");
  if (file.size > 128 * 1024 ** 2)
    throw new PickerError("Choose a file under 128 MB or split the PDF.");
  const buffer = await file.arrayBuffer();
  signal.throwIfAborted();
  const data = new Uint8Array(buffer);
  const type = fileType(data);
  // PDF.js can transfer the buffer to its worker; hash the original bytes first.
  const sha256 = crypto.subtle
    ? Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("")
    : await (await import("hash-wasm")).sha256(data);
  signal.throwIfAborted();
  if (type === "image") {
    const content = await createImageBitmap(file);
    if (signal.aborted) content.close();
    signal.throwIfAborted();
    signal.addEventListener("abort", () => content.close(), { once: true });
    return { content, sha256, pages: 1 };
  }
  const pdf = await import("pdfjs-dist");
  signal.throwIfAborted();
  pdf.GlobalWorkerOptions.workerSrc = assets + "pdf.worker.min.mjs";
  const task = pdf.getDocument({
    data,
    cMapUrl: assets + "cmaps/",
    standardFontDataUrl: assets + "standard_fonts/",
    wasmUrl: assets + "wasm/",
    iccUrl: assets + "iccs/",
    cMapPacked: true,
  });
  const destroy = () => {
    void task.destroy().catch(() => {});
  };
  signal.addEventListener("abort", destroy, { once: true });
  try {
    const content = await task.promise;
    if (!content.numPages) throw new PickerError("This PDF has no pages.");
    return { content, sha256, pages: content.numPages };
  } catch (error) {
    if (!signal.aborted) {
      signal.removeEventListener("abort", destroy);
      destroy();
    }
    if (error instanceof Error && error.name === "PasswordException") {
      throw new PickerError("This PDF needs a password. Choose an unlocked copy.");
    }
    throw error;
  }
}

// Preserve image resolution and target 216 dpi for PDFs, bounding canvas memory.
function scaleFor(w: number, h: number, target: number) {
  const scale = Math.min(target, 8192 / Math.max(w, h), Math.sqrt(16_000_000 / (w * h)));
  if (!(scale * w >= 1 && scale * h >= 1)) throw new PickerError("This page has invalid dimensions.");
  return scale;
}

export async function drawPage(
  { content }: Source,
  pageNumber: number,
  rotation: number,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
  targetScale = 3,
) {
  if ("getPage" in content) {
    const page = await content.getPage(pageNumber);
    signal.throwIfAborted();
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({
      scale: scaleFor(base.width, base.height, targetScale),
      rotation: (page.rotate + rotation) % 360,
    });
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const task = page.render({ canvas, viewport });
    const cancel = () => task.cancel();
    signal.addEventListener("abort", cancel);
    try {
      await task.promise;
    } finally {
      signal.removeEventListener("abort", cancel);
      page.cleanup();
    }
    return;
  }

  const scale = scaleFor(content.width, content.height, 1);
  const w = Math.round(content.width * scale),
    h = Math.round(content.height * scale);
  canvas.width = rotation % 180 ? h : w;
  canvas.height = rotation % 180 ? w : h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(content, -w / 2, -h / 2, w, h);
}
