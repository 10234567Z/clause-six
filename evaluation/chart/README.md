# ChartQA · transfer to chart labels

Independent test of year identification and numerical lookup outside the table benchmark.
This is a hand-screened sample of **28 of 2,500** test questions, one per PNG.
It is deliberately small and selected for integer answers supported by visible chart
labels. It includes 10 year questions and 18 quantities, 12 human-written
and 16 augmented questions. It is neither random nor representative of Indian tenders.
All 10 year questions are human-written. Of the 18 quantity questions, 2 are
human-written and 16 are augmented. Differences between groups can reflect
question authorship as well as the type of answer requested.

The zero-based physical Parquet row numbers in `prepare.py` and label hashes in
`labels.jsonl` freeze the selection before inference. We screened for legible printed
values or years, unit consistency and a single integer target. Exclusions include
estimated quantities, ambiguous questions and sensitive records. Questions, images
and labels are unchanged. Values use the units printed on the chart; e.g. a plotted
figure in millions stays in millions. Use **exact integer** accuracy, stricter than the
relaxed ChartQA convention. This is not a leaderboard score. Neither model outputs nor
confidence scores were used to select these examples.

## Measured results

`npm run replay -- evidence chart` checks the [56 recorded responses](../../evidence/chart/predictions.jsonl)
and recomputes [the report](../../evidence/scores.json). The first prompt took
1,884.918 model seconds across 28 charts. The second added 464.028 seconds
with the image context already available.

| Rule              | Accepted | Errors | Review | Abstain | Errors with one ranked prompt at the same count |
| ----------------- | -------: | -----: | -----: | ------: | ----------------------------------------------: |
| First prompt      |       25 |      8 |      0 |       3 |                                               8 |
| Agreement         |       22 |      7 |      4 |       2 |                                               8 |
| Agreement + gap 1 |       10 |      0 |     16 |       2 |                                               0 |
| Agreement + gap 2 |        6 |      0 |     20 |       2 |                                               0 |

The fixed gap of 2 accepted only **one of ten years** and **five of eighteen
quantities**. Ranking first answers by minimum token gap [at the same
count](../MATCHED.md) also made zero errors. The extra prompt showed no
advantage at that coverage. The sweep includes gaps 1–5; no rule was changed.

Agreement alone accepted eight years. Four were off by exactly one year:
both readings gave [2009, 2013 and 2008](../../evidence/chart/predictions.jsonl#L6-L8)
for 2008, 2012 and 2007, and [2016](../../evidence/chart/predictions.jsonl#L11)
for 2017. Two abstentions illustrate different failure modes: both readings
gave [`41 856`](../../evidence/chart/predictions.jsonl#L5) for `41856`,
which the frozen integer parser rejects because of the internal space, and
[`58.4`](../../evidence/chart/predictions.jsonl#L9) when the question called
for a year. The first lost a usable number to formatting; the second supplied
the wrong kind of answer.

## Prepare the images

`npm run evaluate -- --prepare-only chart` obtains a pinned 69 MB Parquet file,
verifies its SHA-256 before opening it and writes the questions and embedded
images to private storage without fetching weights or running inference.
To prepare separately from the repository root, use a virtual environment
(tested on Linux with Python 3.14.4):

```sh
umask 077
cache=${XDG_CACHE_HOME:-$HOME/.cache}/clause-six/chartqa
python -m pip install duckdb==2.0.1 Pillow==13.0.0
python -B evaluation/chart/prepare.py --out "$HOME/clause-six-eval/chart" --cache "$cache"
CHARTQA_CACHE="$cache" python -B -m unittest discover -s evaluation/chart -v
```

If you already used `sh reader/native/setup.sh --evaluation`, skip the pip
step and use `python3 -Bs` with
`export PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}"`.
The offline reconstruction test runs only when `CHARTQA_CACHE` is set.

Use a new output directory. Both `--out` and `--cache` must be **absolute
paths outside the checkout**. The builder resolves symlinks and checks
`test.parquet` itself too. Keep the cache and outputs private.

## Attribution

Ahmed Masry, Do Long, Jia Qing Tan, Shafiq Joty, Enamul Hoque (2022).
[ChartQA: A Benchmark for Question Answering about Charts with Visual and Logical Reasoning](https://doi.org/10.18653/v1/2022.findings-acl.177).
[Test split and card](https://huggingface.co/datasets/ahmed-masry/ChartQA/tree/af8b6f5c08c95085271561c2a3f9d15f2b5a9031)
declare GPL-3.0 for the dataset. That declaration alone does not establish
redistribution rights for the underlying charts, which bear Statista credits
in this sample. The public `labels.jsonl` contains factual answer numbers,
identifiers, checksums and grouping metadata. We publish the sampling recipe
and omit chart images and question text. Retain attribution and check the
applicable dataset and source terms before sharing downloaded material.
See [sources and licenses](../../THIRD_PARTY.md).
