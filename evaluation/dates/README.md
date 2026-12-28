# How much does the selected area matter?

Additional, paired transcription study fixed **before reading these certificates
with Patram**. The original [protocol](../PROTOCOL.md), [work-value
replication](../FOLLOWUP.md), [matched comparison](../MATCHED.md) and desk
rules remain unchanged. The case depends on an exact day that the filing
never gives. Here we ask how the same reader performs when the day is printed
on a real completion record.

## Source and reference

[Goa Legislative Assembly · electricity works, completion records](https://static.goavidhansabha.gov.in/goalpub/docs/question_docs/file_42e82ea6-6080-468e-b5b6-50e177bbe0fd.pdf)
· 41-page scanned bundle · SHA-256 `e83bd7345ff7ef2f74ea793fe4aee15da031b8dedcc40d1eaec527c61031b07f`.
Use **all 40** records. Pages 10 and 11 form one record, with the date on 11.
No electrical work in this sample enters a BARC civil-works calculation.

The reference is the actual completion date **as printed** in each document.
Use day-first local dates and compare exact calendar dates after the desk's
normalization. Ignore commencement, award, stipulated finish, extension,
inspection and issue dates. The [labels](labels.csv) were transcribed and
cross-checked visually on the original scans, separately from inference.
These are transcription targets, not a finding that the underlying dates are
true. In particular:

- Page 6 has a darkened day, read as 13. Page 39 is exceptionally faint.
- Pages 9 and 11 give a stipulated date as well as actual completion.
- On page 24 the body cites an order date later than the printed finish.
  Keep the finish as written; a reviewer should check the order reference.
- The [associated register](https://static.goavidhansabha.gov.in/goalpub/docs/question_docs/file_dbaa8644-c397-472b-ba03-0ea6a554b569.pdf#page=3)
  has different dates for the orders on certificate pages 17 and 18.
  Correct transcription alone cannot settle a conflict between records.

## Selections

The [regions](regions.csv) describe PDFium RGB at 1.6 pixels per point,
top-left origin, exclusive right and bottom edges. Each certificate has:

1. **Context**: a supplied paragraph or block including other dates.
2. **Detail**: a 360 × 164 pixel box around a supplied point on the date.
   Shift the box inside the context and cap the height to fit. No sharpening,
   text overlay or contrast correction. The smaller area can lose the label
   when a sentence crosses a line break.

The point supplies additional human location information. Both views contain
the target digits. This design measures reading after selection, and cannot
measure page search, end-to-end labour or the isolated effect of resolution.
The records come from a single bundle with recurring layouts. Count 40
paired observations, never 80 independent documents.

## Fixed analysis

Use the desk's exact **Completion date** question and its original two
prompts, first responses only. For each selection separately, report the
direct answer, agreement and complete 1–5 minimum token gap sweep, including
the existing full-date rule at 2. Compare accepted accuracy, errors, review,
abstention, manual share and seconds. Match manual load with the original
one-prompt ranking and expected random errors.

Also compare **two selections, same question**: require the first prompt on
context and the first prompt on detail to agree, with the same gap sweep.
This uses two separate image prefixes and is an evaluation comparison only.
Its baseline is the first context answer. Count the time of both first reads.
For each rule count correct automatic answers gained and lost from context to
detail on the same certificates. Report every failure; do not choose another
operating point from these results.

## Reproduce

From the repository root use `npm run evaluate -- dates`, or add
`--spot goa-11-context` before `dates` for a single selection. The [builder](prepare.py)
checks the issuer's PDF hash, then checks all 80 crops against the [manifest](inputs.jsonl)
without loading labels. To use a local copy, set `CLAUSE_SIX_RECORDS` to
an absolute directory containing the file named `goa.pdf`. See the
[full instructions](../README.md) for dependencies and offline operation.
Keep originals, page images and crops private.

## Results · 40 paired records

At the existing **gap 2**, context accepted **23** correct dates, detail
**16** and the two first reads together **15**. Moving from context to
detail gained 3 correct automatic answers and lost 10. Agreement alone
already sent the only wrong first answer to review. Ranking first answers
by minimum token gap also made no errors at the same manual loads.

**Across** compares the first reads on the two selections. Its first answer
is the context baseline again. Precision is correct / accepted; a dash means
nothing was accepted. Manual work includes both review and abstention.

| Selection | Rule  | Precision | Errors | Review | Abstain | Manual | Random errors |
| --------- | ----- | --------: | -----: | -----: | ------: | -----: | ------------: |
| Context   | First |     39/40 |      1 |      0 |       0 |     0% |             — |
|           | Agree |     37/37 |      0 |      3 |       0 |   7.5% |         0.925 |
|           | 1     |     31/31 |      0 |      9 |       0 |  22.5% |         0.775 |
|           | **2** |     23/23 |      0 |     17 |       0 |  42.5% |         0.575 |
|           | 3     |       5/5 |      0 |     35 |       0 |  87.5% |         0.125 |
|           | 4, 5  |         — |      0 |     40 |       0 |   100% |             0 |
| Detail    | First |     36/36 |      0 |      0 |       4 |    10% |             — |
|           | Agree |     33/33 |      0 |      3 |       4 |  17.5% |             0 |
|           | 1     |     29/29 |      0 |      7 |       4 |  27.5% |             0 |
|           | **2** |     16/16 |      0 |     20 |       4 |    60% |             0 |
|           | 3     |       3/3 |      0 |     33 |       4 |  92.5% |             0 |
|           | 4, 5  |         — |      0 |     36 |       4 |   100% |             0 |
| Across    | First |     39/40 |      1 |      0 |       0 |     0% |             — |
|           | Agree |     35/35 |      0 |      5 |       0 |  12.5% |         0.875 |
|           | 1     |     27/27 |      0 |     13 |       0 |  32.5% |         0.675 |
|           | **2** |     15/15 |      0 |     25 |       0 |  62.5% |         0.375 |
|           | 3     |       2/2 |      0 |     38 |       0 |    95% |          0.05 |
|           | 4     |       1/1 |      0 |     39 |       0 |  97.5% |         0.025 |
|           | 5     |         — |      0 |     40 |       0 |   100% |             0 |

For agreement and each gap, keep the same number of valid first answers
either by highest minimum gap (zero errors throughout) or uniformly at
random (expected errors in the last column). Across uses the context pool.

| Correct automatic dates · context to detail | First | Agree |   1 |   2 |   3 |   4 |   5 |
| ------------------------------------------- | ----: | ----: | --: | --: | --: | --: | --: |
| Gained                                      |     1 |     2 |   6 |   3 |   3 |   0 |   0 |
| Lost                                        |     4 |     6 |   8 |  10 |   5 |   0 |   0 |

## Check the dates

- [Page 30](https://static.goavidhansabha.gov.in/goalpub/docs/question_docs/file_42e82ea6-6080-468e-b5b6-50e177bbe0fd.pdf#page=30).
  The first [context answer](../../evidence/dates/predictions.jsonl#L57)
  matches inspection, 25/07/2024. Actual completion is **20/05/2024**.
  The second answer, `2005/2024`, is incomplete. Both
  [detail answers](../../evidence/dates/predictions.jsonl#L58) give the
  printed finish, but their minimum gaps (1.89 and 1.79) fall below 2.
- [Page 11](https://static.goavidhansabha.gov.in/goalpub/docs/question_docs/file_42e82ea6-6080-468e-b5b6-50e177bbe0fd.pdf#page=11).
  Both [context answers](../../evidence/dates/predictions.jsonl#L19)
  and the first [detail answer](../../evidence/dates/predictions.jsonl#L20)
  give actual completion, **30/04/2024**. The second detail answer matches
  the stipulated finish, 06/08/2023. Detail goes to review on disagreement.

The other context disagreements were incomplete second dates on pages 20
and 25. Detail returned `unknown` first on pages 1, 3, 4 and 25, and only
on the second prompt on pages 8 and 26.

## Replay and limits

Run `npm run replay -- evidence dates` from the repository root. This
checks the [80 saved rows](../../evidence/dates/predictions.jsonl) against
the [labels](labels.csv) and compares the recomputed results with the
[published scores](../../evidence/scores.json). No scans or inference needed.

| Model seconds · all 40 records |    First | Agreement or any gap |
| ------------------------------ | -------: | -------------------: |
| Context                        | 5114.974 |             6022.549 |
| Detail                         | 6326.732 |             7135.081 |
| Across                         | 5114.974 |            11441.706 |

Across reuses both first reads; do not add its time to the other rows.
System load varied during the run. These timings cannot isolate the cost
of changing the selection. The views repeat the same records from one
bundle, and detail has an extra human location clue. With only one wrong
first answer, the comparison gives little evidence about errors on other
records. The desk rule stays at 2.

### Run provenance

The [selections, labels and analysis plan](https://github.com/10234567Z/clause-six/tree/d5dcdc9/evaluation/dates)
precede this run. The [reader at launch](https://github.com/10234567Z/clause-six/blob/e98f123/reader/native/reader.py)
processed all 80 inputs in order on Linux, six CPU threads. The recorded
requests took 13,157.630 seconds, including 1,715.924 for second prompts.

We edited the launch script in place during inference. After writing the
scores, the shell read an additional copy of its final commands. The duplicate
benchmark invocation exited with an existing-output error **before starting
another reader**. We preserved the first file and matched all 80 IDs and
160 timings to the original log. Both the launch revision and current scorer
reproduced the same `dates-scores.json` bytes (SHA-256
`3e9ea1cb86a51e99cffc37039be8769a0d114e1da8022d8017a0f3bc83028916`).
The [driver](../../scripts/evaluate.sh) now parses its exit with the inference
commands. Use a separate, unchanged checkout for the duration of a run.
