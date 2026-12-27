import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { checkKernel } from "../../reader/browser/kernel.ts";

const close = (a: number, b: number, eps = 2e-5) =>
  assert(Math.abs(a - b) <= eps, `Expected ${b}, got ${a}`);

for (const name of ["simd", "fused"]) {
  const binary = readFileSync(`public/cpu/${name}.wasm`);
  const options = { skip: !WebAssembly.validate(binary) };
  function setup() {
    const instance = new WebAssembly.Instance(new WebAssembly.Module(binary));
    assert(checkKernel(instance), "runtime arithmetic check");
    const op = instance.exports as Record<
      "attend" | "norm" | "gelu" | "gated" | "position" | "windows" | "pool",
      (...args: number[]) => void
    > & { memory: WebAssembly.Memory; __heap_base: WebAssembly.Global };
    op.memory.grow(320);
    const p = Number(op.__heap_base.value);
    const data = new Float32Array(op.memory.buffer, p);
    return { op, p, data };
  }
  test(`${name}: normalization in place, GELU and fused gated MLP match scalar math`, options, () => {
    const { op, p, data: x } = setup();
    const n = 1152;
    const w = new Uint16Array(op.memory.buffer, p + 16 * n, 2 * n);
    w.fill(0xbf00, 0, n);
    w.fill(0x4000, n);
    const raw = Array.from({ length: n }, (_, i) => Math.sin(i / 7.25) * 2 + 0.3);
    for (const centered of [true, false]) {
      x.set(raw);
      const mean = centered ? raw.reduce((s, v) => s + v, 0) / n : 0;
      const rms = Math.sqrt(raw.reduce((s, v) => s + (v - mean) ** 2, 0) / n + 1e-6);
      op.norm(p, p, 1, n, p + 16 * n, centered ? p + 18 * n : 0);
      raw.forEach((v, i) => close(x[i], (-0.5 * (v - mean)) / rms + (centered ? 2 : 0)));
    }
    const test = [1, 0, -1, 2.3, -6, 18, -15, 0.125, 7, -2, 3.2, -0.5, -0.001];
    x.set(test);
    op.gelu(p, test.length);
    test.forEach((v, i) =>
      close(x[i], v * 0.5 * (1 + Math.tanh(Math.sqrt(2 / Math.PI) * v * (1 + 0.044715 * v * v)))),
    );
    const size = 11008;
    for (let i = 0; i < size * 4; i++) x[i] = test[i % test.length];
    op.gated(p + 16 * size, p, p + 4 * size, 2, 2 * size);
    for (let i = 0; i < size * 2; i++) {
      const j = i >= size ? i + size : i;
      close(x[4 * size + i], (x[j] * x[j + size]) / (1 + Math.exp(-x[j + size])), 1e-4);
    }
  });

  test(`${name}: multi-head attention uses the correct pixel, BOS and question masks`, options, () => {
    const { op, p, data: x } = setup();
    const at = (i: number) => p + i * 4;
    for (const [mode, rows, context, dim] of [
      [0, 9, 9, 72],
      [1, 9, 9, 128],
      [2, 4, 11, 128],
      [2, 1, 412, 128],
      [0, 1, 729, 72],
    ]) {
      const heads = 2,
        width = heads * dim,
        base = rows * width,
        keys = 2 * base,
        values = keys + context * width;
      for (let i = base; i < values + context * width; i++)
        x[i] = Math.sin(i * 1.031) * 1.2 + Math.cos(i * 0.223);
      op.attend(p, at(base), at(keys), at(values), rows, context, heads, dim, mode);
      for (let r = 0; r < rows; r++)
        for (let h = 0; h < heads; h++) {
          const count = mode === 2 ? context - rows + r + 1 : mode === 1 && r === 0 ? 1 : context;
          const off = r * width + h * dim;
          const scores = Array.from({ length: count }, (_, j) => {
            let sum = 0;
            for (let d = 0; d < dim; d++) sum += x[base + off + d] * x[keys + j * width + h * dim + d];
            return sum / Math.sqrt(dim);
          });
          const high = Math.max(...scores),
            exps = scores.map((s) => Math.exp(s - high)),
            total = exps.reduce((s, v) => s + v, 0);
          for (let d = 0; d < dim; d++) {
            const y = exps.reduce((s, v, j) => s + v * x[values + j * width + h * dim + d], 0) / total;
            close(x[off + d], y);
          }
        }
    }
  });

  test(`${name}: edge pooling ignores padding, including the one-patch bottom corner`, options, () => {
    const { op, p, data: x } = setup();
    const at = (i: number) => p + i * 4;
    const length = 729 * 1152,
      mean = 2 * length,
      features = mean + 196 * 2304;
    for (let i = 0; i < length; i++) {
      x[i] = Math.floor(i / 1152);
      x[i + length] = -x[i];
    }
    x.fill(5000, features, features + 196 * 4 * 2304);
    op.windows(at(mean), at(features), p, at(length));
    for (const [slot, y] of [
      [0, 14],
      [13, 39.5],
      [182, 702.5],
      [195, 728],
    ]) {
      close(x[mean + slot * 2304], y);
      close(x[mean + slot * 2304 + 1152], -y);
    }
    const rows = 196 * 1152,
      q = rows,
      k = 2 * rows,
      v = 6 * rows;
    x.fill(0, q, v);
    for (let i = 0; i < 4 * rows; i++) x[v + i] = (Math.floor(i / 1152) % 4) + 1;
    op.pool(p, at(q), at(k), at(v));
    for (const [slot, y] of [
      [0, 2.5],
      [13, 1.5],
      [182, 1.5],
      [195, 1],
    ])
      close(x[slot * 1152 + 1151], y);
  });
}
