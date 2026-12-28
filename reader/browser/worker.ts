import { bytesOnDisk, clearDisk, openWeights } from "./cache.ts";
import { sha256 } from "hash-wasm";
import { resize } from "./image.ts";
import { Patram } from "./patram.ts";
import { openKernel } from "./kernel.ts";
import { prompts, type Pair } from "../../src/reading/protocol.ts";
import type { Request, Reply, LoadPhase } from "./messages.ts";
import type { Source } from "./weights.ts";

let sources: Source[] = [];
let model: Patram | undefined;
let pixels: Uint8Array | undefined;
let selected = false;
let index = 0,
  busy = false;
function post(message: Reply) {
  self.postMessage(message);
}
function progress(phase: LoadPhase, done: number, total: number) {
  post({ kind: "progress", phase, done, total, index });
}

function release() {
  for (const source of sources) source.close();
  sources = [];
  model = undefined;
  pixels = undefined;
  selected = false;
}

async function init({ files, download }: Extract<Request, { kind: "init" }>) {
  if (model) throw Error("Reader already open");
  const { kernel, instance } = await openKernel();
  Patram.reserve(instance);
  sources = await openWeights(progress, files, download === true);
  model = new Patram(instance, sources, progress);
  selected = !!files;
  post({ kind: "ready", kernel });
}

const size = () => bytesOnDisk().catch(() => null);

async function receive(data: Request) {
  // Size probes run independently of selected-file reads. A blocked storage
  // API must not shut down a local reader or report an empty cache.
  if (data.kind === "size") return post({ kind: "size", bytes: await size() });
  if (busy) throw Error("A Patram read is still running");
  busy = true;
  try {
    if (data.kind === "remove") {
      // Only an OPFS reader needs to release locks. A selected-file reader
      // can keep its verified sources and expensive image prefix either way.
      if (!selected) release();
      try {
        await clearDisk();
        post({ kind: "removal", ready: !!model, bytes: 0, error: "" });
      } catch (err) {
        const error = err instanceof Error ? err.message : "Could not remove the cached model.";
        post({ kind: "removal", ready: !!model, bytes: await size(), error });
      }
    } else if (data.kind === "init") {
      await init(data);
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
    release();
    const reason =
      err instanceof DOMException && err.name === "QuotaExceededError"
        ? "Browser storage is full. Free space and resume, or select local model files."
        : err instanceof Error
          ? err.message
          : "The reader could not load this page";
    post({ kind: "failure", reason });
  });
};
