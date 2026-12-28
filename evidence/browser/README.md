# Chromium reader checks

These files contain worker replies and desk reports on **one public case row**, separate
from the Linux scores. They omit model weights and source pixels. The
case is a selected example. A match here cannot establish browser accuracy
on different inputs.

## Two reports from one desk session

Open the [report checker](https://10234567z.github.io/clause-six/report/#browser-run)
and select either deadline. It recalculates a saved result locally. You can
also replay both files offline from the repository root with Node.js ≥24.14.0:

```sh
node scripts/check-report.ts evidence/browser/november.json
node scripts/check-report.ts evidence/browser/january.json
node --test tests/browser/recorded.test.ts
```

The [November report](november.json) and [January report](january.json)
preserve the JSON bytes from the exported review desk. Headless Chromium
161.0.8219.4 loaded the [original filing](../../evaluation/records/README.md),
verified its SHA-256 and rendered row 4 and its headings on PDF page 238
using PDF.js. The 275 × 210 selection became a 378 × 378 RGB image with
SHA-256 `274d8a5d3a333702c4eea85bca2ce55aa4db63bbcda43069a0e6084f1439406e`.
The reader used local model files and the fused WebAssembly kernel.
The offline browser context allowed only the static site through a loopback
proxy. No remote inference service or PDF text layer supplied these answers.

| Field | Prompt 1 | Prompt 2 | Minimum logit gaps | Image context | Seconds |
| --- | ---: | ---: | ---: | --- | ---: |
| Completed value · ₹ million | `3.98` | `3.98` | 8.448 / 6.777 | Fresh | 980.251 |
| Completion year | `2022` | `2022` | 6.443 / 6.014 | Reused | 429.916 |

Together the two requests took **1,410.167 seconds** (23 min 30 s), excluding
setup, PDF loading and UI actions. This was one run on the machine described
below with other work in progress. The [test](../../scripts/browser-desk.ts)
checked the proposals against the registered values, clicked **Use** for each
and switched notices without rereading the work. The two `observations`
arrays are identical. `applications` connects each proposal to Work 1.
`recorded` contains separate earlier Linux CPU responses to the case fields.
The tender rules come from the checked notices.

The [run receipt](desk.json) retains the browser version, model revision
and both report hashes from the completed test’s `verified.json`. It omits
the private screenshot inventory.

To repeat just the input preparation, choose a built-in report, match the
original filing under **Original files** and use **Rebuild Patram input**.
The checker [renders the registered area](../../src/desk/cited-crop.ts)
from the selected PDF and uses the [worker’s resize](../../reader/browser/image.ts).
It compares the RGB digest with both saved readings. Browser rendering
can vary. The [citation test](../../docs/citations-test.md) also reads back
the displayed RGB bytes and checks that digest independently.

Each report tests 365 calendar dates and two ways of handling partial years.
November needs the completion date. For the 20 days from 20 November through
9 December 2022, the reviewer must also clarify the partial-year rule.
January clears the amount test in all 730 cases. Neither result establishes
a bid or eligibility.

These unsigned exports allow an internal consistency check. To match the
originals, append the filing and the corresponding BARC notice as file paths
to the checker command. Verify the printed figures separately. The only local
filename in these reviewed exports is `molvan.pdf`. **Keep your own reports
private.** To repeat this session, follow [Verify the actual desk](../../reader/README-browser.md#verify-the-actual-desk).

## Same PDF, different pixels

We rebuilt the model input for both notices in each of three Playwright
engines on the same Linux host. Every original file matched. The two
reconstructions agreed within each engine, but only Chromium reproduced
the exact image used for the recorded readings.

| Headless engine | SHA-256 of the 378 × 378 RGB bytes (prefix) | Matches saved input |
| --- | --- | --- |
| Chromium 161.0.8219.4 | `274d8a5d3a33` | Yes |
| Firefox 162.0.1 | `ae25a473035d` | No |
| WebKit 27.2 | `239c386a19db` | No |

The [three JSON lines](renderers.jsonl) preserve the complete hashes read
from the displayed canvases. [Repeat the comparison](../../docs/citations-test.md#compare-the-same-input-across-browsers)
using the original PDFs and a trusted local export. This check ran no
inference. A changed digest says the pixels differ; it says nothing about
the size of that difference or the answer Patram would give.

## One crop, two storage paths

Both tests used the fused WebAssembly kernel in headless Chromium
161.0.8219.4 on Linux under WSL2, Ryzen 7 2700X, about 8 GiB of RAM,
one worker. Times are seconds. The setup column gives elapsed time to
the last hash progress message, rounded to the nearest second. The
final digest comparison and the reader’s Ready reply follow that
message. Each field time includes both questions and excludes setup.

| Model source | Setup | Value · fresh image | Year · reused image | Both fields |
| --- | ---: | ---: | ---: | ---: |
| Selected files | 34 | 655.514 | 379.700 | 1,035.213 |
| New browser download | 526 | 415.617 | 64.272 | 479.888 |

Totals use unrounded times. In both runs each prompt gave `3.98` for
the amount in millions of rupees and `2022` for the calendar year.
Every token gap matched across the two runs. These are single observations
under varying system load, network conditions and memory pressure. They
cannot isolate the effect of the storage method.

### Selected files

[`selected.json`](selected.json) is the unedited JSON array printed by
[`browser-smoke.ts` at `d1a9745`](https://github.com/10234567Z/clause-six/blob/d1a9745f0d01291bb88d8386ac3391660846d29f/scripts/browser-smoke.ts).
The worker and checks were unchanged from that revision. It opened the
four [pinned files](../../reader/browser/weights.ts) through `FileReaderSync`.
The [full log](selected.txt) retains the verification progress at 34 seconds
and the same [JSON array](selected.txt#L19-L90). That script logged only
the start of each decode phase. The later download script also logged
each generated token.

### Browser download

[`download.txt`](download.txt) is the complete output of
[`browser-smoke.ts --download`](https://github.com/10234567Z/clause-six/blob/f7cb5f8a2b57503cbab264a325fb9db9f7aea8ce/scripts/browser-smoke.ts)
with a fresh disk profile. The [progress log](download.txt#L1-L33) shows
the last download update at 518 seconds and all 4,555,146,544 bytes
fed to SHA-256 at 526 seconds. The worker uses a synchronous handle on the origin
private file system (OPFS). After the [two reads](download.txt#L34-L105),
a new worker [reopened and verified](download.txt#L106-L108) the files
with external downloads blocked. The removal succeeded and the worker
reported zero bytes. That version’s size check also returned zero for
inaccessible storage. The page and worker code were served on loopback.

### What to compare

The first reply identifies the kernel. Each subsequent reply holds one
question and its two answers. Field time includes preparing the image
when necessary; individual answer times cover only text generation
including prompt processing. The second field still streams decoder
weights for both prompts. The two fields require different text and
token counts. Their time difference cannot isolate the effect of reuse.

In these two worker tests the browser decoded the same [PDFium PNG](../../evaluation/records/inputs.jsonl)
as the [native run](../records/predictions.jsonl). Its 378 × 378 RGB hash
was `a89cd376a0c20cbaddfed2b8b2e7097299869009684ba2a94ac5267eda401b35`.
The PDF.js desk run above produced different pixels and token gaps but
the same text. The three timings cannot isolate rendering, storage or
system load. Follow the [browser guide](../../reader/README-browser.md#rebuild-and-verify)
to reproduce the worker tests.
