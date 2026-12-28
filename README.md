# Clause Six

**Track 3 · Reviewing completed-work values in Indian public tenders with BharatGen Patram 1.5 7B**

[Live site](https://10234567z.github.io/clause-six/) · [Watch the demo (2:52)](https://10234567z.github.io/clause-six/demo/) · [Two-page brief](https://10234567z.github.io/clause-six/clause-six.pdf) · [Submission guide](docs/submission.md)

[Review desk](https://10234567z.github.io/clause-six/review/) · [Case study](https://10234567z.github.io/clause-six/case/) · [Report checker](https://10234567z.github.io/clause-six/report/) · [Evaluation and failures](https://10234567z.github.io/clause-six/evaluation/)

Krishna Buildspace reports **₹3.98 million** for Molvan Approach Road and gives only **2022** for completion. Does ₹39,80,000 reach a BARC Tarapur tender’s ₹48 lakh minimum after clause 6 adds 7% simple enhancement per year? For the November 2025 notice, even a single day can change the answer.

One missing zero can change the test itself. Asked twice for the January notice’s minimum per work under the three-work option, Patram returned `240000` and `24,00,000/-`. The first answer was ten times too small. [The recorded pair](evidence/records/predictions.jsonl#L12) went to review. The desk uses the independently checked **₹24,00,000**. This option does not affect Molvan’s one-work test.

## Try the public case

For a quick check of real model output, [replay the saved browser run](https://10234567z.github.io/clause-six/report/#browser-run). Choose a deadline, then inspect both **Source log** entries and example calculations from the 730 combinations checked. [Film transcript](https://10234567z.github.io/clause-six/demo/#transcript) · [Offline MP4](public/film/clause-six.mp4) · [English captions](public/film/clause-six.vtt)

The presets load checked figures immediately. You can do this without downloading a PDF or model.

1. In the **[Review desk](https://10234567z.github.io/clause-six/review/)**, choose **Open public file → BARC Tarapur · 19 Nov 2025**. Open **See what changes the result**. The year alone leaves both passing and failing dates possible.
2. Choose **Check field** above the calculations. Replace `2022` with `09-12-2022` and choose **View result**. Counting completed anniversaries and prorating by day give different answers.
3. Return to **Completed work → Completion date or year**. Enter `10-12-2022` and choose **View result**. Both methods fall short at the printed amount. These dates are hypothetical.
4. Use **Open public file → BARC Tarapur · 31 Jan 2026** and confirm clearing the edits. Every completion day in 2022 now clears the one-work minimum under both methods. Open **Show calculations** to check the arithmetic.

Check [the filing](https://www.sebi.gov.in/sebi_data/attachdocs/jan-2026/1767353409824_1050.pdf#page=238) (PDF p. 238, row 4) against the [November](https://www.barc.gov.in/tenders/tender335.pdf) and [January](https://www.barc.gov.in/tenders/tender13.pdf) notices (pp. 2–3). Both allow one work at ₹48 lakh, two at ₹36 lakh **each**, or three at ₹24 lakh **each**, within seven years. The filing [describes rounding to two decimals](https://www.sebi.gov.in/sebi_data/attachdocs/jan-2026/1767353409824_1050.pdf#page=29). The desk tests ±₹5,000 as a separate sensitivity check. The exact amount and rounding convention for ties are unknown.

**Scope:** These are separate notices with different work descriptions. This retrospective comparison assumes Molvan counts. The filing is dated 30 December 2025, after the November deadline. It establishes neither a bid nor a certified gross value. Verify the bidder, work similarity, certificates, distinct contracts and amendments separately. The desk checks only the amount test. It asks for review when plausible inputs change the outcome and abstains when evidence is insufficient. [Reviewer guide and report format](docs/review.md)

## How Patram reads a field

Use **New review → Choose file**. Select a region with its heading in a local PDF or image. On touchscreens, switch from **Pan** to **Select** first. Check **Field to read** and the units, then type a transcription and choose **Link**, or choose **Set up Patram to read**.

The [browser worker](reader/README-browser.md) runs on CPU with WebAssembly SIMD over HTTPS or localhost. Select the pinned tokenizer and three shards locally or download 4.56 GB from Hugging Face. Allow at least 5 GB of browser storage for the download.

On **Linux**, [set up the native reader](reader/README-native.md#read-one-tender-field) once, then run `node scripts/read-field.ts gross "$crop"` on a local image of a completed-work value in rupees. This prints one JSON object with the decision, both readings, token scores and image hashes. Use `node scripts/read-field.ts --help` for other fields and units. No benchmark download is needed.

Two prompts read the same 378 × 378 RGB selection. Both answers must parse completely and agree after normalization. Full dates and tender terms also require a minimum gap of 2 between the top two token logits. This threshold is uncalibrated. Both readings can repeat an error. **Check the row, digits and units before choosing Use.** Separate [calculation code](src/domain/) tests the supplied alternatives.

Both readers process documents locally. Downloads contact external hosts. Use only permitted records. **Save report** before leaving the desk; the JSON includes all tender and work entries, filenames, linked transcriptions and unused readings. Keep it private.

Choose **Check saved report** in the desk to open the read-only checker in another tab. Select the original JSON download to recalculate the decision and inspect its sources. You can also choose the original files to compare SHA-256 hashes locally. For a [fully offline check](docs/review.md#replay-a-saved-report-offline), run `node scripts/check-report.ts REPORT.json` from a matching checkout. The report is unsigned. Verify the selected fields and reviewer assumptions against the records.

## What the runs show

These [Linux CPU results](evidence/scores.json) count **accepted answers / total**, with errors among accepted answers in parentheses. Manual share counts reviews and abstentions. These figures measure the reading rule alone. The desk also checks registered references, and a reviewer must choose **Use** to apply any proposal. We did not time reviewers.

Each [`*ById` entry](evidence/scores.json#L227-L249) records the raw answers, rule, status and reason. **`accept`** proposes a value. **`review`** asks for a check because the evidence conflicts, is incomplete or falls below the cutoff. **`abstain`** means neither answer yielded a usable value.

| Sample                                                 | First prompt | Two prompts agree | Agree + gap ≥ 2 |
| ------------------------------------------------------ | -----------: | ----------------: | --------------: |
| [Synthetic · development](evaluation/stress/README.md) |    30/32 (4) |         26/32 (0) |        0/32 (—) |
| [Synthetic · new works](evaluation/holdout/README.md)  |    30/32 (5) |         24/32 (1) |        0/32 (—) |
| [Filing · ₹ million](evaluation/filing/README.md)      |    22/22 (0) |         22/22 (0) |       22/22 (0) |
| [Filing · year](evaluation/filing/README.md)           |    22/22 (0) |         22/22 (0) |       22/22 (0) |
| [Goa · paragraph](evaluation/dates/README.md)          |    40/40 (1) |         37/40 (0) |       23/40 (0) |
| [Goa · close-up](evaluation/dates/README.md)           |    36/40 (0) |         33/40 (0) |       16/40 (0) |
| [Goa · across crops](evaluation/dates/README.md)       |    40/40 (1) |         35/40 (0) |       15/40 (0) |
| [TableVQA-Bench claims](evaluation/public/README.md)   |   52/52 (15) |        46/52 (14) |        2/52 (0) |
| [TableVQA-Bench integers](evaluation/public/README.md) |    18/20 (9) |         12/20 (3) |        3/20 (0) |
| [ChartQA integers](evaluation/chart/README.md)         |    25/28 (8) |         22/28 (7) |        6/28 (0) |

The development run used eight fictional works four ways. It informed the [rule for amounts and years](evaluation/FOLLOWUP.md). At 26 accepted amounts, agreement made zero errors; ranking first answers by minimum token gap made one. Inspect a [handwritten overwrite](https://10234567z.github.io/clause-six/evaluation/#answer/rupees/0/work-02-stress) and an [erased value](https://10234567z.github.io/clause-six/evaluation/#answer/rupees/0/work-05-stress).

On **32 new works**, the first prompt got **25/30 accepted amounts right (83.3%)**, with 2/32 manual (6.25%). The fixed agreement rule got **23/24 right (95.8%)** and sent eight to a person (25%: seven reviews, one abstention). On [a stamped value](https://10234567z.github.io/clause-six/evaluation/#answer/holdout/0/holdout-02), both prompts read ₹34,72,456 instead of ₹34,72,156. Ranking one prompt at 24 accepts also made one error, [on a different work](https://10234567z.github.io/clause-six/evaluation/#answer/holdout/0/holdout-05). The [first responses](evidence/holdout/predictions.jsonl#L2-L5) include every token gap.

On all **22 other completed projects** in the Krishna Buildspace filing, the first prompt got both the printed amount and year right on every row. Agreement preserved all 22 pairs and added 718.440 model seconds. The supplied crops show just two cells and their headings, all from one layout. The test excludes Molvan and does not measure finding a row.

On **40 Goa completion records**, the first paragraph answer on [page 30](https://10234567z.github.io/clause-six/evaluation/#answer/dateAcross/2/goa-30) matched inspection (25 July) instead of completion (20 May). The close-up corrected this, but both prompts fell below the full-date cutoff. Across all 40, the close-up gained three correct automatic dates and lost ten at gap 2. Manual share rose from 42.5% to 60%. The across-crop test compares the first prompt on each view against the paragraph alone (62.5% manual at gap 2). Matched rankings also made zero errors at those counts. All three rows reuse one bundle; a person located the close-ups.

On table claims, agreement made **14 errors versus 10** for the same ranking at 46 accepted. The stricter rule caught [a shared error](https://10234567z.github.io/clause-six/evaluation/#answer/fact/2/fact-000) but sent 50 of 52 claims to a person. Both accepts were true claims; [all 29 false claims](evaluation/public/README.md) needed review. On ChartQA, the stricter rule and single-prompt ranking each made zero errors at six accepts. These [comparisons](evaluation/MATCHED.md) match manual counts; agreement needs a second prompt.

**Two limits on interpretation.** [Ranking by mean token log probability](evaluation/README.md#ranking-sensitivity) matched the error counts of agreement **without the gap cutoff** on development, holdout and ChartQA at the same acceptance counts. We checked this after seeing those results. On the [synthetic holdout](evaluation/holdout/README.md), a rule based only on the order and last digits of four perfectly transcribed numbers identifies 29 of 30 visible targets without reading a heading. We don’t know whether Patram used this shortcut.

**Separate, unscored public case.** On [14 fields from the filing and notices](evaluation/records/README.md#recorded-findings), the native reader proposed eight values. All eight matched the checked references. Six thresholds went to review: five matching pairs fell below the cutoff, and one pair disagreed by a factor of ten.

The [exported desk](evidence/browser/README.md) read the original filing with local model files in Chromium. Both prompts returned `3.98` and `2022` for their respective fields. Reading both fields took **23 min 30 s** after setup. [Replay the browser run](https://10234567z.github.io/clause-six/report/#browser-run) to inspect the two proposals and recalculate either decision without loading the model.

In two separate worker tests on a prepared PNG of that row, the same answers took about 8 minutes with browser storage and 17 minutes with selected files. Each path was timed once under different loads. Rendering and CPU arithmetic can change answers.

## Reproduce the evidence

From the repository root with Node.js ≥24.14.0 (`.nvmrc` selects 26), **replay offline** without installing packages, fetching images or loading weights:

```sh
npm run replay
node scripts/check-sources.ts
node --test tests/browser/recorded.test.ts
node scripts/check-report.ts evidence/browser/november.json
node scripts/check-report.ts evidence/browser/january.json
```

Replay verifies the six [archived response files](evidence/SHA256SUMS) and recomputes scores from labels. For a single set use, for example, `npm run replay -- evidence dates`. The 576 responses on 288 image–question pairs took 29,559.751 model seconds (about 8 h 13 min) on a Ryzen 7 2700X with six threads. This excludes setup, scoring and reviewer time. The [Goa run note](evaluation/dates/README.md#run-provenance) explains a duplicate launch blocked after scoring.

**Did the missing zero recur?** Yes. A [fresh offline run](evidence/recheck/README.md) on the same CPU repeated every case answer, including that error. Compare all 28 answers with `node scripts/check-sources.ts --compare evidence/recheck/records`. On Linux, `(cd evidence && sha256sum -c SHA256SUMS)` checks every file in the manifest, including the separate repeats and browser reports. The [v1.0.0 archives](https://github.com/10234567Z/clause-six/releases/tag/v1.0.0) contain the original case run; use this checkout for the additional comparison.

To run **fresh inference**, use x86-64 Linux with AVX2, FMA, glibc ≥2.28 and standard CPython 3.14 as `python3`. Allow about 5 GB for the reader, plus space for temporary builds, datasets and run directories. Check RAM and free disk space separately; `--check` measures neither.

```sh
npm run evaluate -- --check                       # host checks only, no downloads
```

Choose **one** inference command. The driver checks the selected inputs before fetching the checkpoint. Even a spot check needs the full model and preparation of the selected set, including all three case PDFs for `records`. The [evaluation guide](evaluation/README.md) explains how to verify images without inference, reuse inputs and run offline.

```sh
npm run evaluate -- --spot january-three records   # compare with the archived missing zero
npm run evaluate -- records                       # all 14 public case fields
npm run evaluate                                  # six scored sets, 576 answers; allow hours
```

For a completed scored run, [compare it with the archive](evaluation/README.md#compare-a-fresh-run-with-the-archive).
For example, `node scripts/compare-run.ts "$run" holdout` checks the 64 responses, every decision rule and the scores for the new synthetic works. Set `run` to the printed evaluation directory. Timing and token score differences are reported separately.

## Develop locally

Use a POSIX shell on Linux or WSL2 and Node.js ≥24.14.0. If your ZIP contains `RESTORE.md`, read it and run `node restore-film.mjs` from the extracted `clause-six` directory before building or testing the site. The reduced ZIP omits only the MP4. Restoration checks its byte length and SHA-256 and needs a filesystem that supports hard links. The offline evidence replay above works without the film.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000/). Run `npm run typecheck` and `npm test` for local checks. For the static export under `/clause-six/`:

```sh
npm run build:pages
npm run check:pages
npx playwright install --with-deps chromium
npm run test:web
```

Playwright’s system dependency installation can prompt for elevated privileges. The tests start and stop a local server. To browse the exported site yourself, run `npm run serve:pages`.

With the export running, use `npm run check:live -- --base http://127.0.0.1:4173/clause-six/` to compare every served file with `out/`. Omit `--base` to check the public site from the exact build that was deployed. For a release receipt, pass `--manifest FILE` with a JSON `sha256` object mapping each staged path to its lowercase digest. The empty `.nojekyll` marker is checked in the receipt only. The verifier never fetches paths supplied by a receipt.

| Directory                                                               | Contents                                                  |
| ----------------------------------------------------------------------- | --------------------------------------------------------- |
| [src/app](src/app/) · [src/desk](src/desk/)                             | Next.js pages, document selection, source log and reports |
| [src/records](src/records/) · [src/domain](src/domain/)                 | Public references, tender rules and calculations          |
| [src/reading](src/reading/) · [reader](reader/)                         | Prompts, parsing, browser and Linux CPU readers           |
| [evaluation](evaluation/) · [evidence](evidence/) · [scripts](scripts/) | Protocols, sample manifests, saved answers and scoring    |

## License and credits

Original Clause Six code is [MIT licensed](LICENSE). Both readers use [marutichintan’s 4-bit quantization](https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit) of [BharatGen Patram 1.5 7B](https://huggingface.co/bharatgenai/Patram1.5-7B), © 2026 BharatGen Technology Foundation, Apache 2.0. Clause Six is independent and ships no weights. See [checkpoint provenance](docs/model.md) and [third-party credits and terms](THIRD_PARTY.md) for the model, public records, datasets, fonts, film and libraries.
