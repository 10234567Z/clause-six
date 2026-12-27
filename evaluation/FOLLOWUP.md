# What happens on unseen work amounts?

This extension was planned **after** the first 32-image stress run
([first responses](../evidence/stress/predictions.jsonl), commit `53e08a9`).
It leaves the [original comparisons](PROTOCOL.md), prompts, decoder, answers
and gap sweep intact. The problem we saw: the minimum over every emitted
token, including currency and punctuation, was too restrictive. At gap 2
the reader returned no automatic gross values. Agreement without the gap
accepted 26 of 32 with no errors on those eight works. This is a development
finding. Both answers come from one model and can share an error.

## Fixed comparison before reading either new set

1. First prompt alone.
2. **Agreement**: require both outputs to parse completely and match after
   the original normalization. Use this for the proposed transcription of a
   gross rupee amount, a printed million-rupee value or a completion year.
   Record all token gaps. A single valid reading or a disagreement still
   requires review. If neither reading parses, abstain.
3. The original agreement plus minimum token gap of 2. Keep this for
   tender clauses, full dates and the more varied public benchmark tasks.
   Show the same 1–5 sweep on each set. Do not choose a different threshold
   from the follow-up scores.

No answer goes into a work record without a user action. A proposal
does not establish that a value is certified, the right row was chosen,
or that the work is eligible. Never use year-only evidence to invent a day.

## Samples

- **New stress extracts:** 32 previously unused fictional works and values.
  Eight per condition: clean, photocopy, blur, interference. Each work is
  observed once. Include two deliberately erased gross amounts. An
  automatic answer to either is unsupported even on a numerical match.
  Each condition has different works, so changes between conditions
  cannot isolate the effect of damage. Use the original rupee question.
- **Published completed projects:** all remaining numbered completed
  projects in the Krishna Buildspace filing, PDF pp. 238–240. Exclude
  Molvan (row 4), blank continuation cells and the separate ongoing-projects
  table. Ask both of the original Molvan questions on each row's printed
  amount and year columns with their headings. Score exact decimal text
  after the original parser and exact four-digit year separately. Report
  joint acceptance and joint correctness on the same row. Coordinates are
  provided, not detected. One issuer and one shared layout limit transfer.

Publish manifests, labels and input hashes before running either set.
Report supported accuracy among accepted answers, numerical accuracy,
coverage, review, abstention, total manual share, errors and runtime.
Keep all samples separate. The three-document case remains unscored.

## Exploratory arithmetic

For the original 368 correlated calculations, also apply the existing
stop-when-invariant policy to **agreement**. Compare its automatic errors,
coverage and inspection count with requiring every field to agree. Keep
the original four decision rows and both ID orders and average random order.
This is a retrospective analysis of the same eight works. It cannot
establish performance on independent tender applications.
