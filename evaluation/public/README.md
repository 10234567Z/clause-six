# Clause Six: public table subset

This is a reproducible **72-question subset** of TableVQA-Bench for paired claim
verification and short numeric answers. It has 46 distinct table images. The
selection favors repeated tables and compact numeric examples; results apply
only to this subset. No model outputs were used for selection.

## Measured results

`npm run replay -- evidence public` verifies the [144 first responses](../../evidence/public/predictions.jsonl)
and recomputes the [report](../../evidence/scores.json). The frozen gap of 2
accepted **2/52 claims** and **3/20 integers**, all correct. This left
50 claims and 17 integers for manual work, including one abstention. The
single prompt with the highest minimum gaps kept the same counts with the
same zero errors. There is little evidence for generalization from five
accepted answers.

| Task | Rule | Accepted | Errors | Manual | Ranked errors at the same count |
| --- | --- | ---: | ---: | ---: | ---: |
| VTabFact | Direct | 52 | 15 | 0 | — |
| | Agreement | 46 | 14 | 6 | 10 |
| | Agreement + gap 1 | 25 | 3 | 27 | 1 |
| | Agreement + gap 2 | 2 | 0 | 50 | 0 |
| VWTQ_SYN | Direct | 18 | 9 | 2 | — |
| | Agreement | 12 | 3 | 8 | 3 |
| | Agreement + gap 1 | 6 | 0 | 14 | 0 |
| | Agreement + gap 2 | 3 | 0 | 17 | 0 |

Agreement alone missed 14 wrong claims, including 13 false positives.
It accepted both claims on 10 of the 15 opposite-label tables; both answers
were correct on just four of those ten. The single-prompt ranking made four
fewer individual errors at the same manual count. The second prompt raised
total claim-reading time from 1,958.517 to 2,539.087 seconds in this run.
The first-prompt total includes 1,686.834 seconds on the first claim
about each table and 271.683 on the second, which reused the image context.
Reuse applied to 22/29 false claims and 4/23 true claims. These totals
measure the paired run; comparing latency by truth label would confound
the label with the order of the questions.

**Ordering bias, checked after inference.** In `qa_id` order, all 15 pairs
with opposite labels put true first. Guessing true then false on every
table would get 41/52 correct (30 on opposite pairs, 11 on same-label
pairs), exceeding the direct prompt’s 37/52. This shortcut requires the
pair order; Patram gets a single claim and pixels, without IDs or previous
answers. It shows why this selection cannot support a broad accuracy claim.

| Reference | Direct: accepted / errors | Agreement | Gap 1 | Gap 2 |
| --- | ---: | ---: | ---: | ---: |
| True (23) | 23 / 2 | 22 / 1 | 17 / 0 | 2 / 0 |
| False (29) | 29 / 13 | 24 / 13 | 8 / 3 | 0 / 0 |

No false claim was accepted at gap 2, so accepted accuracy for that class is
undefined. Replay prints this [diagnostic](../../scripts/scoring.ts) separately.
The sample, prompts, gates and original score file are unchanged.

The three integer errors shared by both prompts were checked against the
prepared images. They cover three different operations:

- `number-009` (count): four instead of five second-place finishes.
- `number-013` (subtraction): fourteen instead of 258 − 242 = 16.
- `number-017` (maximum): 2004 with six medals instead of 2008 with seven.

The labels are unchanged. These are observations about the outputs; the
traces cannot isolate a misread cell from a reasoning error. See
[matched budgets](../MATCHED.md) for ranking, tie breaks and uniform random
selection. The extra thresholds are comparisons only.

## Prepare privately

From the repository root, in a virtual environment (tested on Linux with
Python 3.14.4):

```sh
umask 077
cache=${XDG_CACHE_HOME:-$HOME/.cache}/clause-six/parquets
python -m pip install duckdb==2.0.1 Pillow==13.0.0
python -B evaluation/public/prepare.py --out "$HOME/clause-six-eval/public" --cache "$cache"
TABLEVQA_CACHE="$cache" python -B -m unittest discover -s evaluation/public -v
```

If you already used `sh reader/native/setup.sh --evaluation`, skip the pip
step and use `python3 -Bs` with
`export PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}"`.

Use a new or empty output directory. Both `--out` and any supplied `--cache`
must be **absolute paths outside the checkout**. The builder resolves symlinks
and checks the individual Parquet paths too. Keep the cache and outputs
private. `--cache` names a directory containing the
original Parquet filenames in `sample.json`. Missing files are fetched from
the pinned Hugging Face revision; omit `--cache` to use a temporary download
directory. A corrupt cache entry aborts the run; remove that entry to fetch
again. Tests without `TABLEVQA_CACHE` skip the full offline rebuild.

Both downloaded and cached files must match the published Git LFS SHA-256
values before DuckDB reads them. Preparation checks the recomputed labels
(including image digests) and the exact input JSONL SHA-256 against
`sample.json` before publishing the local directory. Pillow reads image sizes
and decodes the selected images for validation. No images are re-encoded.

- `inputs.jsonl`: `id`, `task` (`fact` or `number`), `image` relative to the
  output directory, `sha256` of the JPEG, and verbatim `question`.
- `images/`: one original JPEG per image digest, shared by both claims of a pair.
- `labels.jsonl`: matching `id`, original `sourceId` (`qa_id`), `answer`
  (original `gt` string, `1` true / `0` false for claims), and `group`
  (SHA-256 of the original image bytes). Keep labels and the public sample
  manifest out of inference. This script performs no prompting or scoring.

## Sampling and review

Order each split by lowercase hex SHA-256 of embedded image bytes, then
lexicographically by `qa_id`. Assign zero-based IDs within each task.

1. **VTabFact**: 250 rows, 224 byte-distinct images. Exclude 198 singleton
   images. Keep both claims on every remaining image, without filtering by
   answer or size. Of 26 pairs, 15 have opposite labels and 11 agree.
2. **VWTQ_SYN**: 250 rows. Require `gt` to match `[0-9]{1,4}` in full,
   shorter edge ≥150 px, longer edge ≤1100 px, and height ≤550 px. This
   yields 26 rows on 23 images. Exclude `nu-39` (injury note in the table)
   and `nu-3297` (would require inferring gender from names). Take the
   first eligible question per image, then the first 20 images in hash order.
   The tasks include counting, comparison and lookup. Original ambiguities
   and potentially imperfect gold answers are preserved.

The selected questions and table images were screened manually for real
Aadhaar, PAN, medical and banking records. None were identified. A stadium
name containing “Bank” and a public coin catalogue are unrelated to personal
banking. The screen covers this frozen selection only. A changed sample
requires a new review. Neither VWTQ nor FinTabNetQA is downloaded.

## Attribution

Yoonsik Kim, Moonbin Yim and Ka Yeon Song (2024),
[TableVQA-Bench: A Visual Question Answering Benchmark on Multiple Table Domains](https://arxiv.org/abs/2404.19205).
The [dataset card](https://huggingface.co/datasets/terryoo/TableVQA-Bench/blob/17e291af2b1cbc9340509a0412a6f1c05b0a76b5/README.md)
declares [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
The [pinned files](https://huggingface.co/datasets/terryoo/TableVQA-Bench/tree/17e291af2b1cbc9340509a0412a6f1c05b0a76b5/data)
derive for these splits from [TabFact](https://github.com/wenhuchen/Table-Fact-Checking)
and [WikiTableQuestions](https://ppasupat.github.io/WikiTableQuestions/).
This repository publishes a selected, reordered label manifest with new
IDs and checksums. It omits the question text, table contents and images.
The `license` field in `sample.json` records the **benchmark card** declaration.
The [TabFact dataset](https://tabfact.github.io/about.html) states CC BY 4.0.
Panupong Pasupat and Percy Liang’s [WikiTableQuestions](https://github.com/ppasupat/WikiTableQuestions/blob/master/LICENSE)
uses [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). To the
extent the VWTQ_SYN portion of the label manifest adapts covered material,
it is shared under CC BY-SA 4.0. Check the rights for underlying Wikipedia
content before redistribution. See [sources and licenses](../../THIRD_PARTY.md).
