# Clause Six · two-page technical brief

From the repository root use Node ≥24.14, the locked npm dependencies (`npm ci`)
and Playwright’s Chromium (`npx playwright install chromium`). Once installed,
printing is offline. Supply an existing destination directory.

```sh
node scripts/brief/print.ts path/to/clause-six.pdf
node scripts/brief/print.ts --preview path/to/preview.pdf
```

Final export requires `replay()` to verify all six published sets against the
complete report. Preview marks both pages and selects only sets published in
`evidence/SHA256SUMS`. Publish the complete predictions and matching score keys
before adding a set to the manifest. A mismatch fails closed. Preview leaves
space for missing rows and shows a scoped replay command for the first set.
Both modes verify the separate case with `sourceTraces()` and recalculate
the two [public desk reports](../../evidence/browser/README.md). Page one
shows their shared reading time once, rounded to the nearest second.

The holdout comparison uses the replayed first-prompt model seconds and the
increment to the two-prompt total for the entire batch. To count shared
selections, rank complete, parseable first answers by descending minimum
token gap, preserving input order for ties. Equal counts can hide different
errors. At zero accepts, accuracy is undefined (—) and the expected number
of random errors is zero. Inspection counts use the exact uniform average
over check orders, assuming perfect checks on the repeated stress works.

The generator embeds local fonts and the app mark. It checks page layout,
A4 dimensions, page count, extracted text and PDF link annotations before
writing. The [PDF check](check.ts) compares every printed table row with
replay. Previews have a distinct title and a visible label on both pages.
The site export requires the complete final document. The generator also
reports space above each footer and checks the table reserve
against the missing rows at the rendered row height. It does not visit
citation destinations or run the model.
