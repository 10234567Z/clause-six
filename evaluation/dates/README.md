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
