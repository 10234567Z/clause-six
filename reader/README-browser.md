# Patram 1.5 7B on browser CPU

Open **Patram 1.5** in the desk. Use a recent desktop browser over HTTPS or
localhost with dedicated workers and WebAssembly SIMD. Allow several minutes
per crop. The reader allocates 816 MiB of WebAssembly memory; the browser,
tokenizer and document need additional memory.

[Two worker runs on one prepared crop](../evidence/browser/README.md#one-crop-two-storage-paths) in
Chromium 161 on an 8 GiB Ryzen 7 2700X machine gave the same answers
and token gaps. With a new download, the last hash progress update came
at 526 seconds, then the first field took 415.6 seconds and the next 64.3.
With selected files, that update came at 34 seconds and the reads took
655.5 and 379.7 seconds. Other loads differed. Reusing the image skips the vision
and image-context work. Each question still processes both prompts and
streams decoder weights for each step.

The [exported desk](../evidence/browser/README.md#two-reports-from-one-desk-session)
also read the original filing via PDF.js with selected files. The two fields
took 980.251 and 429.916 seconds. Rendering changed the RGB hash and token
gaps. All three runs produced the same four answer strings.

- **Download 4.56 GB** fetches the model from Hugging Face. Allow at least
  5 GB of free browser storage. This mode needs the origin private file
  system (OPFS) with synchronous worker handles. Keep only one reader open:
  the handles lock the files. Stopped shard downloads can resume by byte
  range. If a proxy ignores byte ranges, select local files instead.
  Browser quotas and eviction vary by device and profile. Use a
  regular window: a private window can enforce a much smaller quota than
  the one reported to the page.
- **Select local files** opens all four files below together using
  `FileReaderSync`. This skips the model download and OPFS copy. Select
  the files again after closing the reader.

**Cached** reflects file sizes. **Verify & open** checks all four SHA-256
hashes without downloading weights. If files disappear or shrink, choose
**Download** or **Resume download** to fetch missing bytes. On a hash
mismatch, replace the affected local file and select all four again, or
for a corrupt browser copy choose **Remove cache** and download again.
If storage is inaccessible, the desk reports that it could not check the
cache. Removal checks for the directory again before confirming success.
It closes a reader using the browser cache to release its locks. A reader
using selected files stays open and keeps its image context.

**Stop** and **Close reader** terminate the worker. If the
worker script fails to respond within 30 seconds, retry after checking
the connection. The startup limit does not apply to model inference.

The site serves the worker and kernels. Model downloads omit credentials
and referrer; Hugging Face and its delivery hosts receive the file requests.
The worker processes the crop and questions locally. It sends no documents,
prompts or answers to an inference service.

## Checkpoint and sources

[BharatGen’s Patram1.5-7B at 02bef1f](https://huggingface.co/bharatgenai/Patram1.5-7B/tree/02bef1fe7f87ee19288aacca852a7314567e3d96)
is gated. Both readers use [marutichintan’s public MLX 4-bit release at 9e18547](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/tree/9e18547c423aee9832f3c183c054848e1b052dc0).
[weights.ts](browser/weights.ts) pins the full revision, sizes and hashes.

| File                               |             Bytes |
| ---------------------------------- | ----------------: |
| `tokenizer.json`                   |         7,139,097 |
| `model-00001-of-00003.safetensors` |     1,504,522,537 |
| `model-00002-of-00003.safetensors` |     1,508,633,195 |
| `model-00003-of-00003.safetensors` |     1,534,851,715 |
| **Total**                          | **4,555,146,544** |

The model is Apache-2.0, copyright 2026 BharatGen Technology Foundation.
Clause Six distributes no weights. Its original reader and kernels are
[MIT licensed](../LICENSE). See [sources and licenses](../THIRD_PARTY.md)
for the model NOTICE, hash-wasm and browser distribution terms.

## Following a read

[worker.ts](browser/worker.ts) runs [the TypeScript model](browser/patram.ts)
and [C kernels](browser/kernels.c) on one CPU worker. MLX describes the
checkpoint format. No Apple runtime, GPU, Python or native service is
required. The worker reads projections from disk as needed, unpacking
groups of 64 four-bit weights with BF16 scales and biases for FP32 math.

Progress counts bytes during download and verification, then layers and
generated tokens. The token limit is an upper bound.

1. A bilinear resize produces one 378×378 RGB tile. The vision tower runs
   25 layers. The adapter pools features from layers 24 and 18 for both
   global and local image slots.
2. The 32-layer decoder builds a 411-token visual prefix including BOS.
   The worker reuses it for byte-identical resized pixels. The remaining
   197 positions cover the formatted question and answer.
3. Each [prompt pair](../src/reading/protocol.ts) uses the same pixels.
   Each greedy read starts from the image prefix alone. The reported margin
   is the smallest gap between the top two token logits, excluding EOS.
   Check the answer against the crop; the margin is uncalibrated.
4. The desk proposes a gross rupee amount, printed million-rupee figure
   or calendar year when both complete readings match after normalization.
   Full dates and tender clauses also require every token gap to reach 2.
   See [why the operating rules differ](../evaluation/FOLLOWUP.md).
   Applying a proposal requires an explicit click. Both prompts can agree
   on the same wrong value.

Before opening any weights, the worker reserves the Wasm memory after testing GELU, layer normalization
and a 729-key attention head in the actual browser. It tries relaxed SIMD
(`fused.wasm`) and falls back to standard SIMD (`simd.wasm`) if validation
or the numerical checks fail. The build disables automatic contraction:
in the original Clang 21 fast-math build, a four-key attention test on
constant values returned −2.48 instead of 1. Only the explicit multiply-add
intrinsics may fuse. Image rendering and floating-point
rounding, including whether multiply-add instructions fuse, can change
margins and answers across browsers and CPUs. The [Linux reader](README-native.md)
uses Pillow, memory-mapped shards and multithreaded native math. The
[evaluation runner](../scripts/infer.ts) launches that reader. Its scores
and timings do not establish browser accuracy or speed.

## Rebuild and verify

From the repository root with Node ≥24.14.0:

```sh
npm ci
sh reader/browser/build.sh
npm run assets
npm run typecheck
npm test
```

The shell script needs Clang and wasm-ld 21 (`CC` selects the compiler).
It rebuilds both kernels in `public/cpu/`. Skip it when using the supplied
Wasm files. `npm run assets` bundles `read.js` and regenerates notices and
PDF assets. `npm run dev` and `npm run build` also run this step.

For a real Chromium read, use the [native setup prerequisites](README-native.md)
on Linux to prepare the private source crops and default model cache.
Playwright also needs the browser’s system libraries. On supported Linux
distributions missing those libraries, `npx playwright install --with-deps chromium`
installs both the browser and its dependencies. This requires administrative
access for system packages. Use it in place of the browser-only install below.

```sh
npx playwright install chromium &&
sh reader/native/setup.sh --evaluation &&
umask 077 &&
cache=${XDG_CACHE_HOME:-$HOME/.cache}/clause-six &&
mkdir -p "$cache" &&
records=$(mktemp -d "$cache/records.XXXXXXXX") &&
PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}" python3 -Bs scripts/sources.py --out "$records" &&
python3 -B reader/native/fetch.py &&
python3 -B reader/native/fetch.py --offline &&
node scripts/browser-smoke.ts "$records"
```

Keep the crops private. To repeat just the browser test, use the existing
verified directory as `"$records"`. Preparing crops again requires a new
path or an empty directory you own with mode `0700`, as created by `mktemp -d`.

`fetch.py --offline` checks the pinned release manifest and file hashes in
`~/.cache/clause-six-model`. [browser-smoke.ts](../scripts/browser-smoke.ts)
selects the four files there and exercises the worker’s own hash checks.
Append `--download` to the smoke command to exercise Hugging Face and OPFS,
allowing another 4.56 GB transfer. This uses a fresh disk profile under
`~/.cache`, checks the initial answers, reopens the cache in a new worker
with external downloads blocked and checks removal. The script deletes the
temporary profile on normal exit.

To save progress and replies together, redirect both streams to a
new private file:

```sh
log=$(mktemp "$cache/browser-download.XXXXXXXX")
node scripts/browser-smoke.ts "$records" --download >"$log" 2>&1
```

The smoke test verifies the frozen records manifest and crop hashes, serves
the bundle and one Molvan crop on loopback, then asks for the value and
completion year. It checks prefix reuse on the second request and token
margin consistency. It prints kernel, answers and timings before asserting
that the two proposals match the checked fields. Inspect any disagreement:
first responses can differ between implementations.

### Check download recovery without inference

With Playwright Chromium installed, choose one command from the repository root:

```sh
node scripts/browser-cache.ts
node scripts/browser-cache.ts --local
```

The default command makes anonymous live requests to Hugging Face for up to
two tokenizer transfers and two 64 MiB shard ranges. It does not fall back to
local files. A successful small range probe alone cannot establish that the
CDN will serve these ranges.

`--local` checks the sizes and SHA-256 hashes of `tokenizer.json` and the
entire first shard in `~/.cache/clause-six-model/` against `weights.ts`.
It streams those files over loopback, restricts worker connections to that
origin and compares each saved shard prefix with the verified source by
SHA-256. This tests recovery independently of CDN availability, redirects
and cross-origin headers.

Both commands use a temporary profile. They check missing files, verification
without download permission, zero quota and a Chromium storage limit. They
inject ignored and incorrect byte ranges, interrupt the first shard, resume
at the saved offset and check cache removal. Neither runs model inference.

### Verify the actual desk

From the repository root with Node.js ≥24.14.0, install dependencies and
Playwright Chromium (see [Linux dependencies](#rebuild-and-verify)), build
the Pages export and leave the server running:

```sh
npm ci &&
npx playwright install chromium &&
npm run build:pages &&
npm run serve:pages
```

In a second terminal at the repository root, replace `/private/molvan.pdf`
with the original [prospectus](https://www.sebi.gov.in/sebi_data/attachdocs/jan-2026/1767353409824_1050.pdf)
matching the registered SHA-256. Choose **one** command. The explicit local
URL overrides `BASE`.

**Crop only:** load page 238, verify the selection and open setup without weights.

```sh
node scripts/browser-desk.ts /private/molvan.pdf http://127.0.0.1:4173/clause-six/ --crop-only
```

**Full test:** run Patram with the four [pinned files](#checkpoint-and-sources)
in `~/.cache/clause-six-model/`, inspect the token scores, apply both matching
proposals, verify reuse and check both notice decisions in the downloaded reports.

```sh
node scripts/browser-desk.ts /private/molvan.pdf http://127.0.0.1:4173/clause-six/
```

The test uses an offline browser context and proxies only static assets
from the trusted export. By default it deletes its downloads. Set
`CLAUSE_SIX_PROOF_DIR` to an existing absolute directory outside the
checkout to retain control screenshots and the two private JSON reports
in a fresh subdirectory. These include the PDF filename and readings.
Reports can be written before the final checks finish. Require a successful
exit and `verified.json`, then compare both SHA-256 digests with its
`reports` entries. Keep the folder private. The published
[receipt](../evidence/browser/desk.json) retains only the browser version,
model revision and report hashes from the verified public case.

The [separate citation test](../docs/citations-test.md) exercises the
three originals without executing Patram.
