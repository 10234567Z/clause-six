# Chromium reader checks

These files contain worker replies on **one public case row**, separate
from the Linux scores. They omit model weights and source pixels. The
case is a selected example. A match here cannot establish browser accuracy
on different inputs.

## Selected files

[`selected.json`](selected.json) is the unedited JSON array printed by
[`browser-smoke.ts` at `d1a9745`](https://github.com/10234567Z/clause-six/blob/d1a9745f0d01291bb88d8386ac3391660846d29f/scripts/browser-smoke.ts).
The worker and checks were unchanged from that revision. It opened the
four [pinned files](../../reader/browser/weights.ts) through `FileReaderSync`
in headless Chromium 161.0.8219.4, Linux under WSL2, Ryzen 7 2700X,
about 8 GiB of RAM, one worker. SHA-256 verification finished about
34 seconds after initialization. File reads, browser allocation, CPU load
and page cache pressure can all change timings.

| Question | First raw answer | Second raw answer | Image context | Total model seconds |
| --- | --- | --- | --- | ---: |
| `molvan-value` | `3.98` | `3.98` | Fresh | 655.514 |
| `molvan-completion` | `2022` | `2022` | Reused | 379.700 |

The first reply identifies the kernel. Each subsequent reply holds one
question and its two answers. Field time includes preparing the image
when necessary; individual answer times cover only text generation
including prompt processing. The second field still streams decoder
weights for both prompts. The two fields require different text and
token counts. Their time difference cannot isolate the effect of reuse.

The browser decoded the same [PDFium PNG](../../evaluation/records/inputs.jsonl)
as the [native run](../records/predictions.jsonl). Its 378 × 378 RGB hash
was `a89cd376a0c20cbaddfed2b8b2e7097299869009684ba2a94ac5267eda401b35`.
The **review desk** renders PDFs separately with PDF.js and can produce
different pixels. Follow the [browser guide](../../reader/README-browser.md#rebuild-and-verify)
to reproduce either path. From the repository root, check the archived
replies without loading any weights:

```sh
node --test tests/browser/recorded.test.ts
```
