# Track 3 · Which Patram runs in Clause Six?

Both CPU readers use **marutichintan’s public 4-bit quantization of BharatGen Patram 1.5 7B**. Patram reads a selected image and answers field questions. The [review desk](review.md) requires a user action to apply a proposal. Separate code [calculates the public case](../src/records/case.ts) from checked values.

## Checkpoint provenance

- [BharatGen’s model card at `02bef1f`](https://huggingface.co/bharatgenai/Patram1.5-7B/blob/02bef1fe7f87ee19288aacca852a7314567e3d96/README.md) describes the 7.8B-parameter document model. Access to the original BF16 files is gated.
- The [quantizer’s card at `9e18547`](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/blob/9e18547c423aee9832f3c183c054848e1b052dc0/README.md) identifies [BharatGen revision `02bef1f`](https://huggingface.co/bharatgenai/Patram1.5-7B/tree/02bef1fe7f87ee19288aacca852a7314567e3d96) as its source. The [change log](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/blob/9e18547c423aee9832f3c183c054848e1b052dc0/MODIFICATIONS.md) reports preservation of the tokenizer and tensor names. The [conversion report](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/blob/9e18547c423aee9832f3c183c054848e1b052dc0/conversion_report.json) lists 262 quantized matrices. Clause Six uses those files without further training or conversion.
- The model carries the [Apache 2.0 license](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/blob/9e18547c423aee9832f3c183c054848e1b052dc0/LICENSE), copyright 2026 BharatGen Technology Foundation. See the [NOTICE and credits](../THIRD_PARTY.md#track-3-reader). Clause Six distributes its original reader code under [MIT](../LICENSE) and ships no weights.

### Verify the exact release

Compare the [publisher’s SHA-256 manifest](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/raw/9e18547c423aee9832f3c183c054848e1b052dc0/artifact-sha256.json) with [the four browser pins](../reader/browser/weights.ts). All four entries match. The manifest itself hashes to `c5624599f3acb1b4be5e4ead19c7d93746507d1ec91723233077348a7a017af0`, the digest in [fetch.py](../reader/native/fetch.py).

From the repository root on [Linux](../reader/README-native.md), these commands download and verify data without running inference. For an existing native cache, use just the second command.

```sh
python3 -B reader/native/fetch.py
python3 -B reader/native/fetch.py --offline
```

The native check covers the manifest, licenses, configs, tokenizer and three shards. Run it before launch; the native loader checks shard sizes and tensor layout. The [browser](../reader/browser/cache.ts) hashes the tokenizer and three shards (4,555,146,544 bytes total) on each open, including local selections. These checks establish byte identity with the derivative. The source revision is the quantizer’s attribution; the conversion from gated weights has not been independently reproduced here.

## From pixels to a field

1. **One tile.** The [published processor](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/blob/9e18547c423aee9832f3c183c054848e1b052dc0/preprocessor_config.json) allows up to 24 crops. Both readers bilinearly resize one supplied selection to 378 × 378 RGB, normalize each channel as `x / 127.5 − 1` and form a 27 × 27 grid of 14 × 14 patches. The [upstream helper](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/blob/9e18547c423aee9832f3c183c054848e1b052dc0/vision_ops_patram15.py#L20-L38) uses torchvision with `antialias=False`. Our native reader uses Pillow’s 8-bit bilinear filter. The [browser resizer](../reader/browser/image.ts) follows Pillow, widening the filter when shrinking an image. This difference can change the pixels of small digits. A single square tile can also distort wide rows.
2. **Vision and text.** The [configuration](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/blob/9e18547c423aee9832f3c183c054848e1b052dc0/config.json) selects layers −3 and −9 of 27. Both readers therefore stop after zero-based layer 24, pool features from 24 and 18 in masked 2 × 2 windows and reuse the same 196 vectors for global and local views. The 411-position prefix includes the beginning-of-sequence token and image delimiters. Image tokens attend bidirectionally. The 32-layer decoder uses selective YaRN scaling and causal text attention.
3. **Precision.** MLX specifies the weight format. The [native](../reader/native/affine.c) and [WebAssembly](../reader/browser/kernels.c) kernels unpack groups of 64 four-bit values as `q × scale + bias` with BF16 coefficients and FP32 computation. Norms, positional embeddings and some matrices remain BF16 on disk. Neither reader executes model-repository Python.
4. **Decoding.** Each [prompt](../src/reading/protocol.ts) starts from the image prefix alone. Greedy decoding stops at ID `100257` or `100265`, or at the task limit. Hitting the limit counts as truncated. The margin is the smallest top-two logit difference across emitted tokens, including punctuation and excluding the stop token. Empty output has a null margin. Native traces also record natural-log probabilities of selected tokens.

### Compare tokenizers without running the model

After [preparing inputs](../evaluation/README.md#prepare-once-and-run-offline), set `run` to the absolute private run root outside the checkout. The comparison works offline with Node, `python3`, the installed Python `tokenizers` package and `$HOME/.cache/clause-six-model/tokenizer.json`. Keep `PATRAM_DEPS` set if using a nondefault runtime. The script reads no weight shards and downloads nothing.

```sh
node scripts/check-prompts.ts "$run"          # six scored sets
node scripts/check-prompts.ts "$run" stress   # or just one prepared scope
node scripts/check-prompts.ts "$run" records  # separate case, if prepared here
```

The script first [checks the manifests, images and prompt hashes](../evaluation/README.md#check-already-prepared-inputs-offline), verifies the tokenizer against the [browser SHA-256 pin](../reader/browser/weights.ts), then compares every token in both formatted prompts for each question. The Python check uses the native chat template; the browser code inserts the delimiters itself. The native and browser tokenizers matched on all 576 scored prompts and, in a separate run with the `records` scope, all 28 case prompts. The largest sequence including its answer allowance required 95 of the browser’s 197 available positions. This comparison covers tokenization only.

## How far the evidence travels

The [evaluation runner](../scripts/infer.ts) uses [Linux CPU inference](../reader/native/reader.py): Pillow, Hugging Face Tokenizers, memory-mapped weights and multithreaded NumPy/AVX2. It allows 512 tokens for formatted prompt plus generation. The [browser worker](../reader/browser/worker.ts) uses [TypeScript BPE](../reader/browser/tokenizer.ts), [streamed projections](../reader/browser/patram.ts) and [Wasm SIMD](../reader/browser/kernel.ts), with 197 tokens available after the prefix. PDF.js and PDFium can render different pixels; [recorded PNG hashes and browser RGB hashes](../evaluation/records/README.md#what-was-read) cover different bytes. Even identical pixels can yield different logits and answers through rounding and kernel differences. Native scores and timings describe that runtime only. Neither the original benchmarks nor the quantizer’s focused unquantized checks establish accuracy here.

The [field rule](../evaluation/FOLLOWUP.md) requires two complete, parseable readings that agree after normalization. Full dates and tender terms also require both margins to reach 2. This gap is uncalibrated, and two prompts can repeat the same error. In the [unscored case trace](../evidence/records/predictions.jsonl#L12), `january-three` returned `240000` and `24,00,000/-`. The desk sent it to review. The [checked minimum](../evaluation/records/README.md#independent-reference) was ₹24,00,000, ten times the first answer.
