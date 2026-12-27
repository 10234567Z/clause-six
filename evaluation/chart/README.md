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

`npm run evaluate` obtains a pinned 69 MB Parquet file, verifies the SHA-256 before
opening it, and writes the questions and embedded images to private storage.
To prepare separately with the same dependencies as the table sample:

```sh
python3 evaluation/chart/prepare.py --out "$HOME/clause-six-eval/chart" \
  --cache "$HOME/.cache/clause-six/chartqa"
python3 -m unittest discover -s evaluation/chart -v
```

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
