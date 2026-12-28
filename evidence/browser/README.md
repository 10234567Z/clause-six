# Chromium reader checks

These files contain worker replies on **one public case row**, separate
from the Linux scores. They omit model weights and source pixels. The
case is a selected example. A match here cannot establish browser accuracy
on different inputs.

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
