# Patram 1.5 7B on Linux CPU

From the repository root, on **x86-64 Linux, AVX2 + FMA, CPython 3.14**
(standard GIL build, glibc ≥2.28), with `curl`, `sha256sum` and about 5 GB
free for the reader. Allow extra space under the dependency directory for
temporary builds and, for evaluation, in the cache for datasets and runs.
`--check` verifies host prerequisites without a download. It does not measure
free disk space or RAM. The pinned Zig wheel supplies the compiler and C headers.

## Read one tender field

For the [single-field command](../scripts/read-field.ts), use Node.js ≥24.14.0.
No npm install, benchmark dataset or browser is needed. Run once with network
access to install the native runtime and verify the checkpoint:

```sh
sh reader/native/setup.sh --check &&
sh reader/native/setup.sh &&
python3 -B reader/native/fetch.py
```

The example below reads the included [handwriting stress test](../public/stress/work-02-stress.png).
To test your own document, set `crop` to an image showing one completed work's
gross value **in rupees** with the heading and units. Use a permitted,
non-sensitive record. Never use real Aadhaar, PAN, bank or medical records. Use a regular
file (no final symlink), an opaque still PNG, JPEG or WebP up to 32 MiB and
20 million pixels. Export PNGs at 8 bits per channel or less to avoid
clipping 16-bit grayscale or losing alpha data. Crop first: the reader
resizes the entire image to one 378 × 378 view. For selecting regions in
a PDF, use the [desk](../docs/review.md).

```sh
node scripts/read-field.ts --help
crop=public/stress/work-02-stress.png
node scripts/read-field.ts gross "$crop"
```

The last command runs offline and rechecks the cached model before reading.
Compare with the [archived disagreement](../evidence/stress/predictions.jsonl#L8).
Use `millions` for a printed amount in ₹ million, `year` for a calendar year,
`completion` for a full completion date and `one`, `two` or `three` for the
minimum **per work** in the corresponding tender clause. `deadline` asks for
the last day to submit; `submissionEnd` asks for the date after “to” in a range.

**Output:** one JSON object on stdout, diagnostics on stderr. The two readings
use the desk's [field questions](../src/desk/draft.ts) and [routing rules](../src/reading/protocol.ts).
These are examples of the verdict fields from archived readings:

| `field`    | `status`  | `reason`     | `answer` | `deskValue` | Source                                                                |
| ---------- | --------- | ------------ | -------- | ----------- | --------------------------------------------------------------------- |
| `millions` | `accept`  | `agree`      | `"3.98"` | `"3980000"` | [Filing](../evidence/records/predictions.jsonl#L1)                    |
| `three`    | `review`  | `disagree`   | `null`   | `null`      | [January minimum](../evidence/records/predictions.jsonl#L12)          |
| `gross`    | `abstain` | `unreadable` | `null`   | `null`      | [Erased stress-test amount](../evidence/stress/predictions.jsonl#L20) |

`values` lists parsed alternatives. Check the original even on `accept`.
`deskValue` converts accepted amounts to whole rupees. The CLI makes no
comparison to registered PDF references, applies no values and issues no
tender decision. The [desk](../docs/review.md) handles those steps.
`imageSha256` covers the supplied file, `rgbSha256` the exact resized RGB
bytes and `promptHash` the JSON-encoded prompt pair in `queries`.
`reads` includes raw text, content-token gaps and log probabilities,
truncation, prefix reuse and per-read seconds excluding setup. Keep the
output private. An error exits nonzero with no verdict; a model abstention
exits successfully. Do not expose local file paths through a public service.

## Installation details

Keep the `&&` operators: a failed setup or model verification must stop
the launch. `setup.sh` installs hash-pinned
wheels and builds the AVX2 helper in `~/.cache/clause-six/reader` without
system installs. To override this path for setup and runtime, set `PATRAM_DEPS`
to a single absolute private path without a colon, outside the checkout.
The filesystem must permit execution of Zig during installation and loading
native libraries at runtime. Leave `PYTHONOPTIMIZE` and `PYTHONSAFEPATH`
unset. `sh reader/native/setup.sh --offline-check` verifies that this installation
can import the pinned reader packages and load `affine.so`.
`fetch.py` saves the weights in
`~/.cache/clause-six-model`. Use `python3 -B reader/native/fetch.py --offline` to verify
the cached files. Both fetch and run accept `--model /absolute/cache`.
Fetch needs write access for its file lock even offline. It checks the pinned
release manifest digest and every file's SHA-256.
It resumes interrupted downloads and never overwrites a mismatched final file.
Inference needs neither credentials nor network access. Use only trusted
model and dependency directories; run verification before launch.

## Protocol

For custom prompts, use the raw worker after setup. This example sends the
first gross-value prompt for the [clean version](../public/stress/work-02-clean.png)
of the same stress test. This interface returns individual readings without
the two-prompt field decision.

```sh
python3 -B reader/native/fetch.py --offline &&
node --input-type=module -e 'import { resolve } from "node:path";
  import { grossQuestion, prompts } from "./src/reading/protocol.ts";
  console.log(JSON.stringify({id: "work-02-clean", image: resolve("public/stress/work-02-clean.png"),
    ...prompts("rupees", grossQuestion)[0], confidence: true}))' |
  sh reader/native/run.sh
```

Keep one process open. Send one UTF-8 JSON object per line on stdin. Each
request returns one flushed JSON line on stdout, in order: `id`, `text`,
`tokens` (count of generated tokens excluding EOS), `seconds` (wall time including
preprocessing), or `id` and `error`. Invalid JSON gets a null ID. Use
string IDs, a local `image` path, a nonempty `prompt` and optional integer
`max_tokens` (default 32, range 1–256). Prompt including chat formatting
plus generation is capped at 512 tokens. Images are capped at 20 MP.
Treat paths as trusted service inputs: never expose arbitrary server paths
to a client. Serve one worker at a time on an 8 GB system.

On startup the worker emits a single `reader_environment` JSON line on
**stderr**. It records the configured threads, OS, architecture, CPU model,
Python and package versions, and SHA-256 of `affine.so`. Missing CPU model
or helper digest fields are `null`. Save stderr with new runs when comparing
machines. The archived predictions predate this logging and do not include
a per-run environment record.

Set `"confidence":true` on a request to also return `token_margins`
(top logit minus runner-up), `token_logprobs` (natural log probability
of the greedy token), `min_margin`, `mean_logprob`, and `prefix_cached`.
Both arrays exclude EOS; the summaries are null if no tokens were emitted.
These scores measure decoder preferences, not calibrated answer accuracy.

The model sees a square 378×378 RGB view with bilinear resizing. Crop to the
relevant section first for small text. `--resize 320` optionally caps the
input long edge before the fixed model resize; it does not reduce the
patch count. For the single-tile mode the global and local views coincide.
The vision tower runs once; its features occupy both sets of slots.
The worker keeps the most recent normalized page's attention state in
memory across requests. The cache key is SHA-256 of the resized RGB
pixels. Only BOS and the image tokens are reused; the next question
overwrites the text suffix and cannot attend to previous text.
Group questions by page; terminate the worker to
release its address space. `PATRAM_THREADS` controls BLAS and kernel
parallelism (default 6). No sampling, external OCR, or answer substitution.

## Implementation and sources

The checkpoint is [marutichintan/Patram1.5-7B-mlx-4bit at 9e18547](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/tree/9e18547c423aee9832f3c183c054848e1b052dc0),
an Apache-2.0 quantization of BharatGen's Patram1.5-7B, copyright 2026
BharatGen Technology Foundation. The cache includes the publisher's
`LICENSE` and `NOTICE`. No weights are distributed here. This independent
CPU implementation follows the architecture, tokenizer template, processing
and inference conventions published in that release (`patram_mlx.py`,
`processing_patram15.py`, `vision_ops_patram15.py`, model configs) and
[Transformers 4.57.1 YaRN](https://github.com/huggingface/transformers/blob/v4.57.1/src/transformers/modeling_rope_utils.py)
(Apache-2.0). No model-repository Python runs locally.

The reader memory-maps the three original safetensors shards and unpacks
MLX affine groups of 64 directly into bounded FP32 blocks for BLAS. Decode
fuses unpacking with matrix-vector multiplication. It implements the
vision transformer through layer 24, layers 24/18 feature pooling, adapter,
bidirectional visual prefix, 32-layer causal decoder with selective YaRN,
KV cache and greedy token selection. Pillow resizing, FP32 math and
single-tile processing can give different outputs from full multi-crop MLX.
Review model answers against the source.

Dependencies: [NumPy](https://numpy.org/) with [OpenBLAS](https://www.openblas.net/)
(BSD), [Pillow](https://python-pillow.org/) (HPND),
[Hugging Face Tokenizers](https://github.com/huggingface/tokenizers)
(Apache-2.0, local tokenizer API only); build tools
[pip](https://pip.pypa.io/) and [Zig](https://ziglang.org/) (MIT, with
bundled compiler components under their respective licenses).

The [installer hashes](native/setup.sh) select these x86-64 PyPI files.
The evaluation path also installs DuckDB and PDFium. The compiler is temporary.

```text
numpy-2.5.5-cp314-cp314-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl
pillow-13.0.0-cp314-cp314-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl
tokenizers-0.22.2-cp39-abi3-manylinux_2_17_x86_64.manylinux2014_x86_64.whl
duckdb-2.0.1-cp312-abi3-manylinux_2_27_x86_64.manylinux_2_28_x86_64.whl
pypdfium2-5.16.1-py3-none-manylinux_2_17_x86_64.manylinux2014_x86_64.whl
ziglang-0.14.1-py3-none-manylinux_2_12_x86_64.manylinux2010_x86_64.musllinux_1_1_x86_64.whl
```

## Test

Test the smoke checker without a model or installed packages:

```sh
python3 -Bs reader/native/test_smoke.py
```

After setup, test the startup record, field inputs and response checks
without loading the checkpoint:

```sh
PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}" python3 -Bs reader/native/test_environment.py
PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}" python3 -Bs reader/native/test_field.py
node --test tests/reading/field.test.ts
```

With DejaVu Sans Bold installed at the Ubuntu default path:

```sh
PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}" python3 -Bs reader/native/smoke.py
```

The test typesets two 320×320 cards in a temporary directory. It requires
the entire answer to match after trimming whitespace and ignoring case,
and rejects a response that exhausts its token budget. It checks prefix
reuse, finite token scores and both summaries. Repeating the first query
in the **same worker** must reproduce the exact text and scores; stderr
reports the largest absolute differences. Separate runs can differ slightly.

Measured on Ryzen 7 2700X, six WSL CPU threads, 7.8 GiB memory, default
settings, with other work on the host:

| Input                                           | Model text | Prefix reused | Seconds |
| ----------------------------------------------- | ---------- | ------------- | ------: |
| Room number                                     | `482`      | no            | 118.811 |
| Same pixels, different prompt and path          | `482`      | yes           |   8.232 |
| First question again                            | `482`      | yes           |   9.989 |
| Event code, original path with different pixels | `LIME`     | no            |  63.241 |

Peak RSS was 5,474,508 KiB including mapped weights. Repeating the first
question produced identical log probabilities and margins. These are two
simple typeset examples; timings vary with disk cache and CPU load.
