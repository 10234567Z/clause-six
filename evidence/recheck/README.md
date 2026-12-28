# Repeating the reads

These are fresh calls to the same Patram 1.5 7B checkpoint on the same
Ryzen 7 2700X. The original [six scored sets](../../evaluation/README.md)
still contain 576 responses. The repeat runs contribute **zero** additional
observations to those scores. Repeating an answer says nothing about whether
it was right.

## Filing and two BARC notices

The [original](../records/predictions.jsonl) and [repeat](records/predictions.jsonl)
agree on all 28 raw answers and all 14 decisions. Eight proposals matched the
checked references. Six fields went to review. The most important disagreement
recurred on [line 12](records/predictions.jsonl#L12): the first answer dropped
a zero (`240000`), while the second returned `24,00,000/-`. That is the
January notice's minimum **per work under the three-work option**.

For the repeat we started from a clean
[checkout](https://github.com/10234567Z/clause-six/tree/04909936e6e07e2d1323d155d7ae3e12a5eaa67e),
blocked new network connections, checked the three local originals and
rebuilt the seven crops. The [registered input hashes](../../evaluation/records/inputs.jsonl)
and both prompts for every field matched. The native reader used six threads,
CPython 3.14.4 and Node.js 26.15.1. Across 103 content tokens the largest
absolute differences were about 0.00000125 in the top-two logit gap and
0.0000000405 in log probability. No status changed at any tested threshold.

The calls took 677.231 seconds originally and 3,615.026 seconds on the repeat.
Other builds and tests shared the machine during the repeat. Load was
uncontrolled. Neither run enters the benchmark timing.

Check the stored responses from the project root with Node.js ≥24.14.0:

```sh
node scripts/check-sources.ts --compare evidence/recheck/records
node --test tests/reading/recheck.test.ts
```

The first command checks raw answers, truncation and desk decisions. The test
also checks the [file digest](../SHA256SUMS), token counts, every rule and
the numerical differences above. For new inference use the
[case reproduction steps](../../evaluation/records/README.md#reproduce-the-inputs).
The [v1.1.1 archives](https://github.com/10234567Z/clause-six/releases/tag/v1.1.1)
include both the original case run and this repeat.

## Handwritten amount

The [earlier spot check](spot-work-02-stress.jsonl) repeated `24998741` and
`24,98,741` for `work-02-stress`. The two prompts disagreed in both runs.
See [the comparison and offline test](../../evaluation/README.md#observed-repeatability).
