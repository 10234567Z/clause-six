import assert from "node:assert/strict";
import test from "node:test";
import { Patram } from "../../reader/browser/patram.ts";

test("an inadequate Wasm ceiling fails before downloading model weights", () => {
  const memory = new WebAssembly.Memory({ initial: 2, maximum: 4 });
  const instance = { exports: { memory } } as WebAssembly.Instance;
  assert.throws(() => Patram.reserve(instance), /816 MiB/);
  assert.equal(memory.buffer.byteLength, 2 * 65536);
});
