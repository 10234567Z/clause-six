import { Tokenizer } from "./tokenizer.ts";
import { files, Weights, type Source } from "./weights.ts";
import { patchify } from "./image.ts";
import type { Prompt, Reading } from "../../src/reading/protocol.ts";

const dim = 4096,
  vit = 1152,
  patches = 729,
  slots = 196;
const visual = [
  100257,
  100282,
  ...Array<number>(slots).fill(100280),
  100279,
  100278,
  ...Array.from({ length: 14 }, () => [...Array<number>(14).fill(100280), 100281]).flat(),
  100279,
];
const capacity = 608; // 411 image and BOS tokens, up to 197 further prompt + answer tokens.
const MiB = 1024 * 1024;
type Fn = (...args: number[]) => void;
type Kernel = { memory: WebAssembly.Memory; __heap_base: WebAssembly.Global } & Record<
  | "expand"
  | "accumulate"
  | "embedding"
  | "linear"
  | "norm"
  | "gelu"
  | "gated"
  | "attend"
  | "windows"
  | "pool"
  | "position",
  Fn
>;
export type Progress = (
  phase: "vision" | "prefix" | "prompt" | "decode",
  step: number,
  total: number,
) => void;

// YaRN applies to three layers of every four in this revision. Cos/sin share
// one row of 128 float32 values for reuse by all 32 heads.
function angles(out: Float32Array, scaled: boolean) {
  const bound = (rotations: number) =>
    (64 * Math.log(8192 / (2 * Math.PI * rotations))) / Math.log(500000);
  const low = Math.floor(bound(32)),
    high = Math.ceil(bound(1));
  for (let i = 0; i < 64; i++) {
    const ramp = Math.min(1, Math.max(0, (i - low) / (high - low)));
    const mult = scaled ? 1 - ramp + ramp / 8 : 1;
    const scale = scaled ? 1.2079441541679836 : 1;
    const frequency = Math.fround(500000 ** (-i / 64));
    for (let n = 0; n < capacity; n++) {
      const a = Math.fround(Math.fround(frequency * n) * mult);
      out[n * 128 + i] = scale * Math.cos(a);
      out[n * 128 + i + 64] = scale * Math.sin(a);
    }
  }
}

/** Single-document inference. Bytes enter only via authenticated checkpoint files or RGB pixels.
 * Scratch pointers are byte offsets into one fixed WebAssembly memory. */
export class Patram {
  private w: Weights;
  private vocab: Tokenizer;
  private op: Kernel;
  private heap: Uint8Array;
  private f: Float32Array;
  private scratch: number;
  private base: number;
  private tip: number;
  private kv: number;
  private trig: number[];
  private ready = false;
  private progress: Progress;

  // The worker reserves memory before opening files. Direct callers can still
  // construct the reader with a freshly instantiated kernel.
  static reserve(wasm: WebAssembly.Instance) {
    const memory = (wasm.exports as Kernel).memory;
    const remaining = 816 * MiB - memory.buffer.byteLength;
    if (remaining > 0) {
      try {
        memory.grow(remaining / 65536);
      } catch {
        throw Error(
          "Patram needs 816 MiB of WebAssembly memory. Close other tabs or try a desktop with more RAM.",
        );
      }
    }
    return memory;
  }

  constructor(wasm: WebAssembly.Instance, inputs: Source[], progress: Progress) {
    const memory = Patram.reserve(wasm);
    const json = new Uint8Array(files[0].size);
    inputs[0].read(json, 0);
    this.vocab = new Tokenizer(json);
    this.w = new Weights(inputs.slice(1));
    this.progress = progress;
    this.op = wasm.exports as Kernel;
    this.heap = new Uint8Array(memory.buffer);
    this.f = new Float32Array(memory.buffer);
    this.scratch = Number(this.op.__heap_base.value);
    this.tip = this.scratch + 54 * MiB;
    this.kv = this.alloc(32 * 2 * capacity * dim);
    this.trig = [this.alloc(128 * capacity), this.alloc(128 * capacity)];
    this.trig.forEach((ptr, i) => angles(this.view(ptr, 128 * capacity), i === 1));
    this.base = this.tip;
  }

  private alloc(count: number) {
    const start = this.tip;
    this.tip += Math.ceil(count / 4) * 16;
    if (this.tip > this.heap.length) throw Error("Patram working memory exhausted");
    return start;
  }
  private view(ptr: number, count: number) {
    return this.f.subarray(ptr / 4, ptr / 4 + count);
  }
  private linear(name: string, x: number, m: number, k: number, n: number, dst = this.alloc(m * n)) {
    const quant = this.w.has(name + ".scales");
    if (m > 792 || (m !== 1 && n % 4 !== 0) || (quant && k % 64 !== 0))
      throw Error("Unsupported matrix shape");
    // The output vocabulary matrix is read in sections during single-token decode.
    const step = m === 1 ? 16384 : n;
    for (let from = 0; from < n; from += step) {
      const count = Math.min(n - from, step);
      const w = this.scratch,
        s = w + count * k * (quant ? 0.5 : 2),
        z = s + (count * k) / 32,
        b = quant ? z + (count * k) / 32 : s;
      if (b + count * 2 > w + 54 * MiB) throw Error("Projection too large");
      this.w.load(
        this.heap,
        w,
        name + ".weight",
        quant ? "U32" : "BF16",
        quant ? k / 8 : k,
        count,
        from,
      );
      if (quant) {
        this.w.load(this.heap, s, name + ".scales", "BF16", k / 64, count, from);
        this.w.load(this.heap, z, name + ".biases", "BF16", k / 64, count, from);
      }
      const bias = this.w.has(name + ".bias")
        ? this.w.load(this.heap, b, name + ".bias", "BF16", 1, count, from)
        : 0;
      this.op.linear(dst + from * 4, x, m, k, count, w, quant ? s : 0, quant ? z : 0, bias);
    }
    return dst;
  }
  private norm(key: string, x: number, rows: number, width: number, out: number) {
    const w = this.w.load(this.heap, this.scratch, key + ".weight", "BF16", 1, width);
    const b = this.w.has(key + ".bias")
      ? this.w.load(this.heap, w + width * 2, key + ".bias", "BF16", 1, width)
      : 0;
    this.op.norm(out, x, rows, width, w, b);
    return out;
  }
  private embed(ids: number[]) {
    const name = "model.language_model.embed_tokens";
    const out = this.alloc(ids.length * dim),
      w = this.scratch;
    const seen = new Map<number, number>();
    for (const [i, id] of ids.entries()) {
      const row = out + i * dim * 4;
      const previous = seen.get(id);
      if (previous !== undefined) {
        this.heap.copyWithin(row, previous, previous + dim * 4);
      } else if (id >= 100278) {
        this.w.load(this.heap, w, name + ".extra_weight", "BF16", dim, 1, id - 100278);
        this.op.expand(row, w, dim);
      } else {
        this.w.load(this.heap, w, name + ".weight", "U32", dim / 8, 1, id);
        this.w.load(this.heap, w + 2048, name + ".scales", "BF16", 64, 1, id);
        this.w.load(this.heap, w + 2176, name + ".biases", "BF16", 64, 1, id);
        this.op.embedding(row, w, w + 2048, w + 2176);
      }
      seen.set(id, row);
    }
    return out;
  }

  private vision(rgb: Uint8Array) {
    const result = this.alloc(slots * dim),
      mark = this.tip;
    const tower = "model.vision_tower",
      length = patches * vit;
    const pixels = this.alloc(patches * 588);
    patchify(rgb, this.view(pixels, patches * 588));
    const x = this.linear(tower + ".patch_embedding", pixels, patches, 588, vit);
    const mid = this.alloc(length),
      z = this.alloc(length);
    this.w.load(this.heap, this.scratch, tower + ".positional_embedding", "BF16", vit, patches);
    this.op.expand(z, this.scratch, length);
    this.op.accumulate(x, z, length);
    for (let i = 0; i < 25; i++) {
      const layer = `${tower}.layers.${i}.`,
        a = layer + "self_attn.";
      const keep = this.tip;
      this.norm(layer + "norm1", x, patches, vit, z);
      const q = this.linear(a + "q_proj", z, patches, vit, vit);
      const k = this.linear(a + "k_proj", z, patches, vit, vit);
      const v = this.linear(a + "v_proj", z, patches, vit, vit);
      this.op.attend(z, q, k, v, patches, patches, 16, 72, 0);
      this.op.accumulate(x, this.linear(a + "o_proj", z, patches, vit, vit, q), length);
      this.tip = keep;
      this.norm(layer + "norm2", x, patches, vit, z);
      const h = this.linear(layer + "mlp.fc1", z, patches, vit, 4304);
      this.op.gelu(h, patches * 4304);
      this.op.accumulate(x, this.linear(layer + "mlp.fc2", h, patches, 4304, vit, z), length);
      this.tip = keep;
      if (i === 18) this.heap.copyWithin(mid, x, x + length * 4);
      this.progress("vision", i + 1, 25);
    }
    // Pool layers 24 and 18 in 2x2 windows, masking bottom and right padding.
    const pool = "model.adapter.pool_attn.";
    const mean = this.alloc(slots * 2304),
      data = this.alloc(slots * 4 * 2304);
    this.op.windows(mean, data, x, mid);
    const q = this.linear(pool + "q_proj", mean, slots, 2304, vit);
    const k = this.linear(pool + "k_proj", data, slots * 4, 2304, vit);
    const v = this.linear(pool + "v_proj", data, slots * 4, 2304, vit);
    this.op.pool(z, q, k, v);
    const pooled = this.linear(pool + "o_proj", z, slots, vit, vit);
    const p = "model.adapter.projector.";
    const up = this.linear(p + "up_proj", pooled, slots, vit, 11008);
    const gate = this.linear(p + "gate_proj", pooled, slots, vit, 11008);
    this.op.gated(up, up, gate, slots, 11008);
    this.linear(p + "down_proj", up, slots, 11008, dim, result);
    this.tip = mark;
    return result;
  }

  private forward(x: number, rows: number, offset: number) {
    const mark = this.tip;
    if (offset + rows > capacity || rows < 1) throw Error("Request exceeds the browser context");
    for (let i = 0; i < 32; i++) {
      const p = `model.language_model.layers.${i}.`,
        attn = p + "self_attn.";
      const qkv = this.linear(attn + "qkv_proj", x, rows, dim, 3 * dim);
      const q = this.alloc(rows * dim);
      const k = this.kv + 2 * i * capacity * dim * 4,
        v = k + capacity * dim * 4;
      const qnorm = this.w.load(this.heap, this.scratch, attn + "q_norm.weight", "BF16", 1, dim);
      const knorm = this.w.load(this.heap, qnorm + 2 * dim, attn + "k_norm.weight", "BF16", 1, dim);
      this.op.position(
        q,
        k + offset * dim * 4,
        v + offset * dim * 4,
        qkv,
        this.trig[i % 4 === 3 ? 0 : 1] + offset * 128 * 4,
        qnorm,
        knorm,
        rows,
      );
      this.op.attend(qkv, q, k, v, rows, offset + rows, 32, 128, offset === 0 ? 1 : 2);
      this.linear(attn + "o_proj", qkv, rows, dim, dim, q);
      this.op.accumulate(x, this.norm(p + "post_attn_norm", q, rows, dim, q), rows * dim);
      this.tip = mark;
      const up = this.linear(p + "mlp.up_gate_proj", x, rows, dim, 22016);
      const gated = this.alloc(rows * 11008);
      this.op.gated(gated, up, up + 11008 * 4, rows, 22016);
      this.linear(p + "mlp.down_proj", gated, rows, 11008, dim, up);
      this.op.accumulate(x, this.norm(p + "post_mlp_norm", up, rows, dim, up), rows * dim);
      this.tip = mark;
      if (offset === 0 || rows > 1) this.progress(offset === 0 ? "prefix" : "prompt", i + 1, 32);
    }
  }
  prepare(rgb: Uint8Array) {
    this.ready = false;
    this.tip = this.base;
    const features = this.vision(rgb);
    const x = this.embed(visual);
    let patch = 0;
    for (const [i, id] of visual.entries()) {
      if (id === 100280)
        this.op.accumulate(x + i * dim * 4, features + (patch++ % slots) * dim * 4, dim);
    }
    this.forward(x, visual.length, 0);
    this.ready = true;
  }
  generate({ prompt, max_tokens }: Prompt): Reading {
    if (!this.ready) throw Error("Read a page first");
    const start = performance.now();
    let ids = this.vocab.prompt(prompt);
    let offset = visual.length;
    if (offset + ids.length + max_tokens > capacity)
      throw Error("Shorten the question for this reader");
    const output: number[] = [];
    const margins: number[] = [];
    let margin: number | null = null;
    for (let i = 0; i < max_tokens; i++) {
      // Reset to the image prefix. No answer or question text survives as context.
      this.tip = this.base;
      const x = this.embed(ids);
      this.forward(x, ids.length, offset);
      offset += ids.length;
      const last = x + (ids.length - 1) * dim * 4;
      this.norm("model.language_model.norm", last, 1, dim, last);
      const logits = this.view(this.linear("lm_head", last, 1, dim, 100278), 100278);
      let high = -Infinity,
        runner = -Infinity,
        id = -1;
      for (let j = 0; j < logits.length; j++) {
        const v = logits[j];
        if (!Number.isFinite(v)) throw Error("Non-finite Patram output");
        if (v > high) {
          runner = high;
          high = v;
          id = j;
        } else if (v > runner) runner = v;
      }
      if (id === 100257 || id === 100265) break;
      margin = Math.min(margin ?? Infinity, high - runner);
      margins.push(high - runner);
      ids = [id];
      output.push(id);
      this.progress("decode", i + 1, max_tokens);
    }
    return {
      text: this.vocab.decode(output),
      tokens: output.length,
      margin,
      margins,
      truncated: output.length === max_tokens,
      seconds: (performance.now() - start) / 1000,
    };
  }
}
