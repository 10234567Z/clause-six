# Check issuer citations in Chromium

This opt-in review needs an existing, trusted local export, Playwright Chromium, and the three original issuer PDFs. Keep the files outside the site and repository. Name them `molvan.pdf`, `november.pdf`, and `january.pdf` in one private directory. The script checks each SHA-256 against [the source registry](../src/records/sources.json) before starting Chromium.

From the repository root, serve `npm run build:pages` with `npm run serve:pages`. In another terminal:

```sh
node scripts/browser-citations.ts /private/originals http://127.0.0.1:4173/clause-six/
```

The script uses one offline browser context and proxies static assets from the loopback export. The desk can check its local model cache size; no weights or inference are needed. Reports are read and deleted during the run. The script saves no screenshots or PDF copies.

It checks seven shortcuts and all 14 manual links, including their source hashes, page coordinates and normalized values. It hand-selects a clipped and a complete Molvan amount and tries a decimal shift. On both notices, it tests an unrelated page and checks that the deadline selection offers only the deadline. It cancels page and citation changes with text pending, tests a dropped zero in January’s three-work minimum, and verifies that mixing the two notices forces abstention. A complete November review should return `review`; replacing every term with January’s should return `accept`.

The test also opens the final download in the [read-only checker](review.md#check-a-saved-report-in-the-browser). It verifies the active January result, all 14 log entries, eight recorded readings and the original Molvan amount link. It first matches the superseded November notice by itself, then checks that choosing all three issuer PDFs yields three unique matches.
