# Check issuer citations in a local browser

This opt-in review needs an existing, trusted local export, Playwright Chromium, and the three original issuer PDFs. Keep the files outside the site and repository. Name them `molvan.pdf`, `november.pdf`, and `january.pdf` in one private directory. The script checks each SHA-256 against [the source registry](../src/records/sources.json) before starting Chromium.

From the repository root, serve `npm run build:pages` with `npm run serve:pages`. In another terminal:

```sh
node scripts/browser-citations.ts /private/originals http://127.0.0.1:4173/clause-six/
```

The script uses one offline browser context and proxies static assets from the loopback export. The desk can check its local model cache size; no weights or inference are needed. Reports are read and deleted during the run. The script saves no screenshots or PDF copies.

It checks seven shortcuts and all 14 manual links, including their source hashes, page coordinates and normalized values. It hand-selects a clipped and a complete Molvan amount and tries a decimal shift. On both notices, it tests an unrelated page and checks that the deadline selection offers only the deadline. It cancels page and citation changes with text pending, tests a dropped zero in January’s three-work minimum, and verifies that mixing the two notices forces abstention. A complete November review should return `review`; replacing every term with January’s should return `accept`.

The test also opens the final download in the [read-only checker](review.md#check-a-saved-report-in-the-browser). It verifies the active January result, all 14 log entries, eight recorded readings and the original Molvan amount link. It first matches the superseded November notice by itself, then checks that choosing all three issuer PDFs yields three unique matches. The downloaded report must never offer the model input check, even after all three files match.

For each packaged public report, matching the BARC notice alone must leave **Rebuild Patram input** disabled. After matching the Molvan filing, the script requests the rebuild, checks the separate file and pixel statuses, and reads the displayed 378 × 378 canvas. It verifies every pixel is opaque and hashes the RGB bytes in the tab. Both runs use the same filing crop, so both digests must equal `observations[0].rgbSha256` in [the November evidence](../evidence/browser/november.json). Use the same Chromium version as the recorded run for this byte comparison. The script saves no pixel data. Switching to January must clear the November matches and preview; **Hide input** must remove the January preview while preserving its file matches.

After both genuine comparisons pass, the test simulates three interruptions inside the tab. A byte change after matching must prevent rendering and clear the old canvas. A changed corner pixel must produce a separate image warning with both hashes. Switching reports during a pending read must discard the old preview. These tests modify only temporary browser buffers and leave the PDFs and reports untouched.

## Compare the same input across browsers

After `npm ci`, install the Playwright engines you want to compare. On a supported Linux system missing browser libraries, the [system dependency option](../reader/README-browser.md#rebuild-and-verify) requires administrative access. Leave the local export running.

```sh
npx playwright install chromium firefox webkit
node scripts/browser-citations.ts /private/originals --pixels chromium
node scripts/browser-citations.ts /private/originals --pixels firefox
node scripts/browser-citations.ts /private/originals --pixels webkit
```

`--pixels` runs only the two built-in report reconstructions. Each command prints one JSON line with the engine, version, filing hash, the two independently read RGB hashes and whether they match the saved Chromium input. The original PDFs must match, both reconstructions must yield the same RGB bytes within that run and the on-screen comparison must show the correct result and hashes. A reported pixel difference is a valid measurement in this mode. Omit `--pixels` for the strict Chromium release check above.

All engines intercept page requests, proxy only allowed static resources from the trusted loopback export, and block service workers and WebSockets. Chromium and WebKit also use Playwright’s offline mode. Firefox rejects even intercepted navigation in that mode, so its comparison runs with the network setting enabled.

Rendering can depend on the browser, fonts and OS. This comparison runs no model. Different pixels alone cannot tell us whether Patram would give a different answer.
