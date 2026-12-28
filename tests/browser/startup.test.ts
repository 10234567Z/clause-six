import assert from "node:assert/strict";
import test from "node:test";
import { Patram } from "../../reader/browser/patram.ts";
import { bytesOnDisk, clearDisk, openWeights } from "../../reader/browser/cache.ts";
import { files } from "../../reader/browser/weights.ts";

test("an inadequate Wasm ceiling fails before downloading model weights", () => {
  const memory = new WebAssembly.Memory({ initial: 2, maximum: 4 });
  const instance = { exports: { memory } } as WebAssembly.Instance;
  assert.throws(() => Patram.reserve(instance), /816 MiB/);
  assert.equal(memory.buffer.byteLength, 2 * 65536);
});

test("a cache-only open never fetches, repairs or creates incomplete model files", async (t) => {
  const original = Object.getOwnPropertyDescriptor(navigator, "storage");
  t.after(() => {
    if (original) Object.defineProperty(navigator, "storage", original);
    else Reflect.deleteProperty(navigator, "storage");
  });
  const requests = t.mock.method(globalThis, "fetch", async () => {
    throw new DOMException("unexpected fetch", "QuotaExceededError");
  });
  const closed = t.mock.fn();
  const missing = new DOMException("missing", "NotFoundError");
  let status = "absent";
  const storage = {
    async getDirectory() {
      return {
        async getDirectoryHandle(_name: string, { create }: { create: boolean }) {
          assert.equal(create, false);
          if (status === "absent") throw missing;
          return {
            async getFileHandle(name: string, { create }: { create: boolean }) {
              assert.equal(name, files[0].name);
              assert.equal(create, false);
              if (status === "missing") throw missing;
              return {
                async createSyncAccessHandle() {
                  return {
                    getSize: () => files[0].size + (status === "short" ? -1 : 1),
                    close: closed,
                  };
                },
              };
            },
          };
        },
      };
    },
  };
  Object.defineProperty(navigator, "storage", { configurable: true, value: storage });
  for (status of ["absent", "missing", "short", "oversized"])
    await assert.rejects(openWeights(assert.fail), /cached model is missing or incomplete/);
  assert.equal(requests.mock.callCount(), 0);
  assert.equal(closed.mock.callCount(), 2);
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
