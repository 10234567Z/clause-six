# Clause Six: public table subset

This is a reproducible **72-question subset** of TableVQA-Bench for paired claim
verification and short numeric answers. It has 46 distinct table images. The
selection favors repeated tables and compact numeric examples; results apply
only to this subset. No model outputs were used for selection.

## Prepare privately

From the repository root, in a virtual environment (tested on Linux with
Python 3.14.4):

```sh
python -m pip install duckdb==2.0.1 Pillow==13.0.0
python evaluation/public/prepare.py --out "$HOME/clause-six-eval/public" \
  --cache "$HOME/.cache/clause-six/tablevqa"
TABLEVQA_CACHE="$HOME/.cache/clause-six/tablevqa" python -m unittest discover -s evaluation/public -v
```

Use a new or empty **absolute** output directory outside the repository. Keep
the cache and outputs private. `--cache` names a directory containing the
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
Respect applicable upstream rights when using the original data.
