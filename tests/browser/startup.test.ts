import assert from "node:assert/strict";
import test from "node:test";
import { Patram } from "../../reader/browser/patram.ts";
import { bytesOnDisk, clearDisk } from "../../reader/browser/cache.ts";
import { files } from "../../reader/browser/weights.ts";

test("an inadequate Wasm ceiling fails before downloading model weights", () => {
  const memory = new WebAssembly.Memory({ initial: 2, maximum: 4 });
  const instance = { exports: { memory } } as WebAssembly.Instance;
  assert.throws(() => Patram.reserve(instance), /816 MiB/);
  assert.equal(memory.buffer.byteLength, 2 * 65536);
});

test("only missing entries count as absent and removal checks the directory again", async () => {
  const original = Object.getOwnPropertyDescriptor(navigator, "storage");
  const missing = new DOMException("missing", "NotFoundError");
  const denied = new DOMException("blocked", "NotAllowedError");
  let mode = "empty";
  const root = {
    async getDirectoryHandle() {
      if (mode === "empty") throw missing;
      if (mode === "denied") throw denied;
      return {
        async getFileHandle(name: string) {
          if (name !== files[0].name) throw missing;
          return {
            async getFile() {
              if (mode === "unreadable") throw denied;
              return { size: files[0].size + Number(mode === "oversized") };
            },
          };
        },
      };
    },
    async removeEntry() {
      if (mode === "empty") throw missing;
      if (mode === "partial") mode = "empty";
    },
  };
  try {
    Object.defineProperty(navigator, "storage", {
      configurable: true,
      value: {
        async getDirectory() {
          if (mode === "no root") throw missing;
          return root;
        },
      },
    });
    assert.equal(await bytesOnDisk(), 0);
    await clearDisk();
    mode = "no root";
    await assert.rejects(bytesOnDisk, missing);
    await assert.rejects(clearDisk, missing);
    mode = "denied";
    await assert.rejects(bytesOnDisk, denied);
    await assert.rejects(clearDisk, denied);
    mode = "unreadable";
    await assert.rejects(bytesOnDisk, denied);
    mode = "oversized";
    await assert.rejects(bytesOnDisk, /too large/);
    await assert.rejects(clearDisk, /confirm cache removal/);
    mode = "partial";
    assert.equal(await bytesOnDisk(), files[0].size);
    await clearDisk();
    assert.equal(await bytesOnDisk(), 0);
  } finally {
    if (original) Object.defineProperty(navigator, "storage", original);
    else Reflect.deleteProperty(navigator, "storage");
  }
});
