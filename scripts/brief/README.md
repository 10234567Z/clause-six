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
Both modes verify the separate case with `sourceTraces()`.

The generator embeds local fonts and the app mark. It checks page layout,
A4 dimensions, page count, extracted text and PDF link annotations before
writing. It does not visit citation destinations or run the model.
