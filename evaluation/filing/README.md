# Reported work values and years

Domain-specific transcription check, planned in [the follow-up](../FOLLOWUP.md).
Source: Krishna Buildspace Limited, draft red herring prospectus dated
30 December 2025, **Completed Projects**, PDF pp. 238–240 (printed pp. 231–233),
[SEBI](https://www.sebi.gov.in/sebi_data/attachdocs/jan-2026/1767353409824_1050.pdf#page=238)
and [NSE](https://archives.nseindia.com/corporate/Registration_31122025203549_KrishnaBuildspaceLimitedDRHP.pdf#page=238).
These are copies of the same document. Check its SHA-256 against the
[register](../../src/records/sources.json).

**All 22 non-case rows** of this one completed-projects table. The 23rd,
Molvan (row 4), is reserved for the [walkthrough](../records/README.md).
For each row, supply the two column headings followed by that row’s two
numeric cells. Use the original pixels at 1.6 pixels per point, centred
on white with no text overlay. The same two field questions, two prompts
each, and preprocessing as for Molvan apply. The selection is provided to
the reader. The test does not assess finding the correct cells on a page.

The [reference file](labels.csv) is a manual transcription from the
numbered rows. Score the **printed** decimal figure in ₹ million, including
trailing zeros, and the calendar year, plus the two together by row. Record
both raw answers and the manual queue. A correct transcription says nothing
about certification or eligibility. All rows share one issuer and layout.
Keep this small set separate from the public benchmark results.

The reader processes the amount first on each row. Its first prompt pays
for the image context that is then reused for the second prompt and the
year. The time reported for the year is incremental. Joint times sum both
fields' requests before rounding: two first prompts per row for Direct,
all four prompts for the other rules.

`npm run evaluate` reconstructs the views in private storage. To inspect them
separately after [native setup](../../reader/README-native.md):

```sh
reader/native/setup.sh --evaluation
export PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}"
python3 -Bs evaluation/filing/prepare.py --out "$HOME/.cache/clause-six/filing"
```

Add `--supplied /path/to/directory` to use a matching local `molvan.pdf`.
The script checks the full file hash, renders only the three specified pages
in memory, saves only the two columns and compares the input manifest byte
for byte. No other fields from the filing are used. Do not redistribute
the PDF or page images.
