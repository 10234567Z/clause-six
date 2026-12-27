import { bytesOnDisk, clearDisk, openWeights } from "./cache.ts";
import { sha256 } from "hash-wasm";
import { resize } from "./image.ts";
import { Patram } from "./patram.ts";
import { prompts, type Pair } from "../../src/reading/protocol.ts";
import type { Request, Reply, LoadPhase } from "./messages.ts";
import type { Source } from "./weights.ts";

let sources: Source[] = [];
let model: Patram | undefined;
let pixels: Uint8Array | undefined;
let index = 0,
  busy = false;
function post(message: Reply) {
  self.postMessage(message);
}
function progress(phase: LoadPhase, done: number, total: number) {
  post({ kind: "progress", phase, done, total, index });
}

async function init(files?: File[]) {
  if (model) throw Error("Reader already open");
  let kernel = "fused";
  let wasm = await (await fetch("./fused.wasm")).arrayBuffer();
  if (!WebAssembly.validate(wasm)) {
    kernel = "simd";
    wasm = await (await fetch("./simd.wasm")).arrayBuffer();
  }
  if (!WebAssembly.validate(wasm)) throw Error("This browser needs WebAssembly SIMD support");
  const { instance } = await WebAssembly.instantiate(wasm);
  sources = await openWeights(progress, files);
  model = new Patram(instance, sources, progress);
  post({ kind: "ready", kernel });
}

async function receive(data: Request) {
  if (data.kind === "size") return post({ kind: "size", bytes: await bytesOnDisk() });
  if (busy) throw Error("A Patram read is still running");
  busy = true;
  try {
    if (data.kind === "remove") {
      for (const source of sources) source.close();
      sources = [];
      model = undefined;
      pixels = undefined;
      await clearDisk();
      post({ kind: "size", bytes: 0 });
    } else if (data.kind === "init") {
      await init(data.files);
    } else if (data.kind === "read") {
      if (!model) throw Error("Load the reader first");
      const t = performance.now();
      index = 0;
      const rgb = resize(data.rgba, data.width, data.height);
      const rgbSha256 = await sha256(rgb);
      // Prefix state contains only the fixed visual tokens. Reuse only for
      // byte-identical model inputs, including when reading a second column.
      const prefixCached = !!pixels && pixels.every((b, i) => b === rgb[i]);
      if (!prefixCached) {
        model.prepare(rgb);
        pixels = rgb;
      }
      const pairs: Pair[] = [];
      for (const { task, question } of data.fields) {
        const [a, b] = prompts(task, question);
        const first = model.generate(a);
        index++;
        const second = model.generate(b);
        index++;
        pairs.push([first, second]);
      }
      post({ kind: "result", pairs, prefixCached, rgbSha256, seconds: (performance.now() - t) / 1000 });
    }
  } finally {
    busy = false;
  }
}
self.onmessage = (event: MessageEvent<Request>) => {
  receive(event.data).catch((err) => {
    for (const source of sources) source.close();
    sources = [];
    model = undefined;
    pixels = undefined;
    const reason = err instanceof Error ? err.message : "The reader could not load this page";
    post({ kind: "failure", reason });
  });
};
