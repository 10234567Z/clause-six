import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Tokenizer } from "../../reader/browser/tokenizer.ts";
import { files } from "../../reader/browser/weights.ts";
import { prompts } from "../../src/reading/protocol.ts";
import { createHash } from "node:crypto";

const path = join(homedir(), ".cache/clause-six-model/tokenizer.json");
test(
  "browser BPE matches the Python tokenizer on dates, Indian digits and the generation template",
  { skip: !existsSync(path) },
  () => {
    const bytes = readFileSync(path);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), files[0].sha);
    const vocab = new Tokenizer(bytes);
    for (const token of JSON.parse(bytes.toString("utf8")).added_tokens)
      assert.throws(
        () => prompts("fact", `Question with ${token.content} in the text.`),
        /Invalid field/,
      );
    assert.deepEqual(
      vocab.prompt("What is the value of the completed work? Reply with a number only."),
      [
        100264, 882, 198, 3923, 374, 279, 907, 315, 279, 8308, 990, 30, 18321, 449, 264, 1396, 1193, 13,
        100265, 198, 100264, 78191, 198,
      ],
    );
    assert.deepEqual(vocab.encode("₹3,98,000.00"), [16275, 117, 18, 11, 3264, 11, 931, 13, 410]);
    assert.deepEqual(vocab.encode("01/03/2022"), [1721, 14, 2839, 14, 2366, 17]);
    assert.equal(vocab.decode([3305, 16]), "\ufeff1");
    assert.equal(vocab.decode([100264, 3305, 3305, 16]), "\ufeff\ufeff1");
    assert.deepEqual(
      vocab.encode("३० मार्च २०२५"),
      [
        12906, 102, 12906, 99, 92317, 32511, 108, 31584, 248, 220, 12906, 101, 12906, 99, 12906, 101,
        12906, 104,
      ],
    );
    for (const text of [
      "₹ 3.98 million",
      "01/03/2022",
      "३० मार्च २०२५",
      "Check the three-project threshold.\nWhy?",
    ])
      assert.equal(vocab.decode(vocab.encode(text)), text);
  },
);

for (const kind of ["simd", "fused"]) {
  const binary = readFileSync(`public/cpu/${kind}.wasm`);
  test(
    `${kind}: blocked matrix products match scalar affine Q4, BF16 and decode`,
    { skip: !WebAssembly.validate(binary) },
    async () => {
      const { instance } = await WebAssembly.instantiate(binary);
      const e = instance.exports;
      const heap = e.memory as WebAssembly.Memory;
      heap.grow(128);
      const f = new Float32Array(heap.buffer);
      const half = new Uint16Array(heap.buffer);
      const bytes = new Uint8Array(heap.buffer);
      const linear = e.linear as CallableFunction;
      const offset = 2000000,
        x = 2700000,
        w = 3200000,
        scales = 3800000,
        z = 4000000,
        bias = 4100000;
      for (const [m, k, n, bf] of [
        [1, 128, 147, 0],
        [9, 192, 68, 0],
        [25, 256, 132, 0],
        [17, 588, 212, 1],
        [190, 64, 12, 0],
      ]) {
        for (let i = 0; i < m * k; i++) f[x / 4 + i] = ((i % 23) - 11) / 8;
        for (let i = 0; i < k * n; i++) {
          if (bf) half[w / 2 + i] = i % 9 === 0 ? 0xc000 : 0x3f00;
          else bytes[w + (i >> 1)] = (i >> 1) * 19 + 207;
        }
        for (let i = 0; i < (n * k) / 64; i++) {
          half[scales / 2 + i] = i % 2 ? 0x3e80 : 0x3e00;
          half[z / 2 + i] = i % 3 ? 0xbf80 : 0xbf00;
        }
        for (let j = 0; j < n; j++) half[bias / 2 + j] = 0x3f80;
        linear(offset, x, m, k, n, w, bf ? 0 : scales, bf ? 0 : z, bias);
        for (let i = 0; i < m; i++)
          for (let j = 0; j < n; j++) {
            let expected = 1;
            for (let a = 0; a < k; a++) {
              const ix = j * k + a;
              const g = ix >> 6;
              const nibble = (bytes[w + (ix >> 1)] >> (4 * (ix % 2))) & 15;
              expected +=
                f[x / 4 + i * k + a] *
                (bf ? (ix % 9 === 0 ? -2 : 0.5) : nibble * (g % 2 ? 0.25 : 0.125) - (g % 3 ? 1 : 0.5));
            }
            assert.equal(f[offset / 4 + i * n + j], expected);
          }
      }
    },
  );
}
