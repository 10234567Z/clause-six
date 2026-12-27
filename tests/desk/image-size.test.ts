import assert from "node:assert/strict";
import test from "node:test";
import { imageSize } from "../../src/desk/image-size.ts";
import { drawPage, openFile, PickerError } from "../../src/desk/pdf.ts";

// 3 × 2 still images. The extended WebP includes an odd-length ALPH chunk.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAEElEQVQImWMQMgmDIAY4CwAjDAOpRQzEawAAAABJRU5ErkJggg==",
  "base64",
);
const jpeg = Buffer.from(
  "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/wAALCAACAAMBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAB//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AGH//2Q==",
  "base64",
);
const lossy = Buffer.from(
  "UklGRjQAAABXRUJQVlA4ICgAAACQAQCdASoDAAIAAUAmJYgCdLoAA5gA/vmo7+1Niqnnd+hRsol8wAAA",
  "base64",
);
const lossless = Buffer.from("UklGRh4AAABXRUJQVlA4TBEAAAAvAkAAAAdQmkrUqv+BiOh/AAA=", "base64");
const extended = Buffer.from(
  "UklGRlYAAABXRUJQVlA4WAoAAAAQAAAAAgAAAQAAQUxQSAcAAAAAgICAgICAAFZQOCAoAAAAkAEAnQEqAwACAAFAJiWIAnS6AAOYAP75qO/tTYqp53foUbKJfMAAAA==",
  "base64",
);

function change(bytes: Buffer, at: number, ...values: number[]) {
  const copy = Buffer.from(bytes);
  copy.set(values, at);
  return copy;
}

const frame = jpeg.indexOf(Buffer.from([255, 192]));
test("reads dimensions from still image headers, skipping JPEG fill and APP metadata", () => {
  const progressive = Buffer.concat([
    Buffer.from([255, 216, 255, 255, 225, 0, 5, 255, 192, 0]),
    change(jpeg, frame + 1, 194).subarray(2),
  ]);
  for (const bytes of [png, jpeg, progressive, lossy, lossless, extended]) {
    assert.deepEqual(imageSize(bytes), { width: 3, height: 2 });
  }
  assert.equal(imageSize(Buffer.from("GIF89a")), undefined);
  assert.equal(imageSize(Buffer.from("%PDF-1.7")), undefined);
});

function sizedPng(w: number, h: number) {
  const bytes = Buffer.from(png);
  bytes.writeUInt32BE(w, 16);
  bytes.writeUInt32BE(h, 20);
  return bytes;
}

function open(bytes: Buffer, signal = new AbortController().signal) {
  return openFile(new File([Uint8Array.from(bytes)], "scan.png", { type: "image/png" }), signal);
}

test("blocks malformed, animated, unsupported and oversized scans before decode", async () => {
  let attempts = 0;
  Object.defineProperty(globalThis, "createImageBitmap", {
    configurable: true,
    value: () => {
      attempts++;
      throw new Error();
    },
  });
  try {
    for (const bytes of [
      png.subarray(0, 20),
      sizedPng(0, 2),
      change(png, 12, 0),
      change(png, 37, ...Buffer.from("acTL")),
      jpeg.subarray(0, frame + 10),
      change(jpeg, 4, 0, 1),
      change(jpeg, frame + 1, 195),
      change(jpeg, frame + 1, 218),
      change(jpeg, frame + 5, 0, 0),
      lossy.subarray(0, 29),
      change(lossy, 23, 0),
      change(lossless, 20, 0),
      change(lossless, 24, 128),
      change(extended, 20, 2),
      change(extended, 24, 5),
      change(extended, 34, 255, 255, 255, 255),
      Buffer.from("GIF89a"),
    ]) {
      await assert.rejects(open(bytes), { name: "Error", message: /PNG, JPEG or WebP/ });
    }
    for (const bytes of [
      sizedPng(12001, 1),
      sizedPng(8000, 5001),
      sizedPng(0xffffffff, 1),
      change(jpeg, frame + 5, 255, 255),
      change(lossy, 26, 255, 63),
      change(lossless, 21, 255, 63),
    ])
      await assert.rejects(open(bytes), /Resize.*40 megapixels/);
    assert.equal(attempts, 0);
    await assert.rejects(open(png), (e) => e instanceof PickerError && e.message.includes("Export"));
    assert.equal(attempts, 1);
  } finally {
    Reflect.deleteProperty(globalThis, "createImageBitmap");
  }
});

test("accepts limit sizes and 600 dpi A4; preserves rotation, canvas scaling and cleanup", async () => {
  let closed = 0;
  Object.defineProperty(globalThis, "createImageBitmap", {
    configurable: true,
    value: async () => ({ width: 8000, height: 5000, close: () => closed++ }),
  });
  const controller = new AbortController();
  try {
    const source = await open(sizedPng(8000, 5000), controller.signal);
    await open(sizedPng(12000, 1000), controller.signal);
    await open(sizedPng(4961, 7016), controller.signal);
    const canvas = {
      getContext: () => ({ fillRect() {}, translate() {}, rotate() {}, drawImage() {} }),
    } as unknown as HTMLCanvasElement;
    await drawPage(source, 1, 90, canvas, controller.signal);
    assert.equal(canvas.width, 3162);
    assert.equal(canvas.height, 5060);
    controller.abort();
    assert.equal(closed, 3);
  } finally {
    Reflect.deleteProperty(globalThis, "createImageBitmap");
  }
});
