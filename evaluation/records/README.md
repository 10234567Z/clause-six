# The Molvan and Tarapur readings

The public case is a retrospective calculation, separate from all scored
benchmarks. It combines one reported completed value and calendar year with
two original deadlines and two sets of experience terms. No participation,
similarity of scope, certified value, award or subsequent deadline amendment
is assumed to be established by these documents.

## Reproduce the inputs

Start in the repository root on the [native reader platform](../../reader/README-native.md).
Use a private directory outside the repository. The extraction script checks
the SHA-256 of the **whole** original PDF before rendering any page.

```sh
sh reader/native/setup.sh --evaluation &&
export PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}" &&
run=$(mktemp -d) &&
python3 -Bs scripts/sources.py --out "$run/records" &&
cmp evaluation/records/inputs.jsonl "$run/records/inputs.jsonl" &&
node scripts/spot.ts "$run" records &&
python3 -B reader/native/fetch.py &&
node scripts/read-sources.ts "$run/records" &&
node scripts/check-sources.ts "$run/records"
```

The `&&` chain stops before inference if a source, prompt or checkpoint
fails verification. If the issuer changes a link, pass `--supplied /path/to/originals` to
`sources.py` with the matching `molvan.pdf`, `november.pdf` and `january.pdf`.
The [source register](../../src/records/sources.json) contains the issuer links,
reference numbers, page numbers, crop coordinates and hashes. Keep the
documents and page images private. The first-response file is created once
and cannot be overwritten by the inference script.

## What was read

PDFium renders pages at 1.6 pixels per point. Boxes use zero-based pixels
from top left, with exclusive right and bottom coordinates. Crops are placed
in the listed order, centred on white without rescaling. For the filing,
this places the two column headings over the cells of row 4, skipping other
rows. No text is transcribed into the image. The [manifest](inputs.jsonl)
lists the resulting seven PNG hashes and the fourteen field questions.
Two [prompts](../../src/reading/protocol.ts) are derived from each question.
Neither source values nor labels enter the reader.

For reference and duplicate checks, `amountInk` bounds the printed “3.98”
and `yearInk` bounds “2022” on p. 238 at 1.6 px/pt: `[744,459,771,471]`
and `[868,459,900,471]` on a 1348 × 953 page. These enclose the PDFium
character boxes. The desk compares page fractions after undoing rotation
so a hand crop of the same digits cannot bypass the reference or count as
a second project. The reader sees only the selected pixels. The shortcut
keeps the two original boxes listed in the register.

In the browser, choose an original PDF on the review desk. A fingerprint
match enables shortcuts to the same boxes. The desk uses PDF.js. Its text
rendering can differ from PDFium, even when the source file, page and
coordinates match. A local read records the hash of the actual 378 × 378
RGB model input, along with its answers and elapsed time.

## Independent reference

The amounts and dates in the comparison come from checking the originals.
They remain separate from the model answers:

- **Krishna Buildspace, PDF p. 238, printed p. 231, row 4.** The reported
  work-completed value is ₹3.98 million (₹39,80,000), year 2022. A calendar
  day is absent. The filing, dated 30 December 2025, postdates the November
  submission window. The table covers three fiscals and the six months
  ended September 2025. Fiscal years end in March (PDF p. 27), suggesting
  an April 2022 start. The full-year calculation conservatively includes
  all 365 dates; both November outcomes also occur in April–December.
  The filing describes rounding to two decimals (PDF pp. 28–29). The
  ±₹5,000 sensitivity test does not assume a rule for ties.
- **BARC Tarapur, both notices, PDF p. 2 item x and p. 3 clauses 4–6.**
  The original due dates are 19 November 2025 and 31 January 2026. Each
  requires ₹48 lakh for one work, ₹36 lakh each for two, or ₹24 lakh each
  for three. A seven-year window ends on the day before submission. The
  simple annual enhancement rate is 7%. The partial-year treatment is open.
  Clause 5 includes government or client materials except free supplies.
  It requires work in India, excludes joint ventures and defines similar
  work differently: November specifies miscellaneous civil work; January
  specifies any civil work.

The verifier prints both raw readings, the automatic status, the normalised
value where accepted and the checked reference. It never substitutes a
reference into a declined reading. See the [case calculations](../../src/records/case.ts)
and [source terms](../../THIRD_PARTY.md).

With no arguments, `node scripts/check-sources.ts` checks the archive. With
`"$run/records"` it checks the supplied trace. Both forms exit zero for a
valid trace, even if accepted answers differ from the checked references
or readings differ from the archive. The summary counts matches among
accepted answers only.

For a strict comparison after a fresh run, use:

```sh
node scripts/check-sources.ts --compare "$run/records"
```

This requires a separate predictions file. It exits nonzero for an invalid
trace or any difference in either raw answer, either truncation flag, or
the resulting status, reason or normalised answer. It reports the first
differing field and attributes. Timings and token scores must be valid but
need not match; score changes that alter a verdict still fail the comparison.

## Recorded findings

On the [first responses](../../evidence/records/predictions.jsonl), the desk
proposed eight values and all eight matched the reference: the reported
amount, calendar year, both deadlines, both lookbacks and both uplift rates.
The remaining six went to review. Five threshold pairs matched after
normalization but missed a gap of 2. In the sixth, `january-three`, one
prompt returned `240000` and the other `24,00,000/-`. The first value
would lower the three-work minimum by a factor of ten. We use the checked
₹24,00,000. That alternative cannot affect a one-work comparison.

Run `node scripts/check-sources.ts` to reproduce the status of every field
from the published trace. This case illustrates the process. It is a
selected example outside the evaluation sample.

In a [second offline run](../../evidence/recheck/README.md), the native
reader returned the same raw answers for all fourteen fields, including
the disagreement on the January threshold. To compare the two traces
without any model or PDF downloads:

```sh
node scripts/check-sources.ts --compare evidence/recheck/records
```
