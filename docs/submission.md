# Clause Six · Track 3 objective: Zero silent errors

[Site](https://10234567z.github.io/clause-six/) · [Review desk](https://10234567z.github.io/clause-six/review/) · [Demo](https://10234567z.github.io/clause-six/demo/) · [Two-page brief](https://10234567z.github.io/clause-six/clause-six.pdf) · [Browser reports](https://10234567z.github.io/clause-six/report/#browser-run) · [Evaluation](https://10234567z.github.io/clause-six/evaluation/) · [GitHub](https://github.com/10234567Z/clause-six)

**Which figure should a tender reviewer check first?** Clause Six shows when a disputed amount or completion date can change whether past work meets an Indian public tender’s value threshold.

[Watch the 2:52 film](https://10234567z.github.io/clause-six/demo/) or [read the transcript](https://10234567z.github.io/clause-six/demo/#transcript). The film compresses the wait for local inference. Download the [MP4](https://10234567z.github.io/clause-six/film/clause-six.mp4) and [English captions](https://10234567z.github.io/clause-six/film/clause-six.vtt) for offline viewing.

For BARC Tarapur’s [January notice](https://www.barc.gov.in/tenders/tender13.pdf#page=3), Patram read the minimum per work under the **three-work option** as [`240000` and `24,00,000/-`](https://github.com/10234567Z/clause-six/blob/main/evidence/records/predictions.jsonl#L12). The first answer dropped a zero. The disagreement triggered review. The preset uses the independently checked ₹24 lakh per work. This error affects only the three-work option.

On **32 new synthetic works**, requiring agreement reduced wrong proposals from **five to one**. Accepted accuracy rose from **25/30 (83.3%) to 23/24 (95.8%)**, while review or abstention rose from **2/32 (6.25%) to 8/32 (25%)**. Ranking a single prompt at the same accepted count also made one error, on a different work. These are simulated routing outcomes. Applying a proposal in the desk requires choosing **Use**.

## Try the one-work test

In the desk, choose **Open public file → BARC Tarapur · 19 Nov 2025**. This separate [historical comparison](https://10234567z.github.io/clause-six/case/) uses checked figures and needs no model download. Krishna Buildspace’s [filing, row 4](https://www.sebi.gov.in/sebi_data/attachdocs/jan-2026/1767353409824_1050.pdf#page=238) gives ₹3.98 million and only **2022** for Molvan Approach Road. Does 7% simple annual enhancement bring it to ₹48 lakh?

1. Expand **See what changes the result**, then choose **Check field** above it. Replace `2022` with `09-12-2022` and choose **View result**. Counting full anniversaries and prorating by day give different answers under the [November notice](https://www.barc.gov.in/tenders/tender335.pdf#page=3).
2. Return to **Completed work → Completion date or year**. Enter `10-12-2022` and choose **View result**. Both methods fall short at the printed value. At ₹39,85,000, daily proration clears the minimum; full years still fall short. Both dates and this ₹5,000 increase are hypothetical. The certified amount is unknown.
3. Choose **Open public file → BARC Tarapur · 31 Jan 2026**. Confirm clearing the edited review, then expand **Show calculations**. Every 2022 date clears the minimum under both methods.

The filing postdates November’s deadline. This assumes Molvan counts and establishes no bid. Verify certified gross value, similarity, distinct contracts and amendments separately.

## Inspect the actual browser run

In [Replay a browser run](https://10234567z.github.io/clause-six/report/#browser-run), choose a deadline and expand both **Source log** entries. In one [Chromium session](https://github.com/10234567Z/clause-six/blob/main/evidence/browser/README.md), Patram read the filing with local weights. Both prompts returned `3.98` for the printed value and `2022` for the year. The reads took **23 min 30 s** after setup. Switching the checked notice reused both readings. The checker recalculates 730 alternatives per notice without running the model again.

Use **Download public report (JSON)** to save the selected report. Both reports are unsigned. In the replay, use **Choose originals** to compare local PDFs by SHA-256. Matching the filing enables **Rebuild Patram input** to compare the resized pixels with the saved hash. Browser rendering can vary.

## Reviewing your own records

In the desk, choose **New review → Choose file**. Select a value and its heading in a local PDF or image. On touchscreens, switch from **Pan** to **Select** first. Check **Field to read** and the units. Enter a transcription and choose **Link**, or choose **Set up Patram to read** to run [marutichintan’s 4-bit quantization of BharatGen Patram 1.5 7B](https://github.com/10234567Z/clause-six/blob/main/docs/model.md) on browser CPU (4.56 GB download or local weights).

After setup, choose **Read with Patram** for each field. The [two prompts](https://github.com/10234567Z/clause-six/blob/main/src/reading/protocol.ts) must agree after parsing. Full dates and tender terms also require a minimum token logit gap of 2, an uncalibrated cutoff. Conflicts need review; two unreadable answers trigger abstention. Check the row, digits and units before choosing **Use**.

[Separate calculations](https://github.com/10234567Z/clause-six/tree/main/src/domain) test alternatives. Documents stay local. Keep exported JSON private: it includes filenames and unused readings.

For a single cropped image on Linux, [set up the CPU reader](https://github.com/10234567Z/clause-six/blob/main/reader/README-native.md#read-one-tender-field) and run `node scripts/read-field.ts gross "$crop"` for a gross amount in rupees. The command prints one JSON decision with the raw answers. Use `--help` for other fields. Keep real Aadhaar, PAN, bank and medical records out of both readers.

## What slipped through

On [14 unscored case fields](https://github.com/10234567Z/clause-six/blob/main/evaluation/records/README.md#recorded-findings), all eight proposed values matched checked references. Six thresholds needed review: the missing zero and five matching pairs below the confidence cutoff.

On the synthetic holdout, [both prompts](https://10234567z.github.io/clause-six/evaluation/#answer/holdout/0/holdout-02) misread ₹34,72,156 as ₹34,72,456. Agreement sent seven works for review and abstained on one. Ranking first answers instead missed [this work](https://github.com/10234567Z/clause-six/blob/main/evidence/holdout/predictions.jsonl#L5).

[Linux CPU scores](https://github.com/10234567Z/clause-six/blob/main/evidence/scores.json#L227-L249) simulate routing. Each `*ById` entry records `accept` (propose a value), `review` (check the evidence) or `abstain` (no usable answer). Manual counts reviews and abstentions. The [matched control](https://github.com/10234567Z/clause-six/blob/main/evaluation/MATCHED.md) ranks valid first answers by minimum token gap, accepting the same count retrospectively. A second prompt adds computation.

| Sample                   | Rule               | Accepted | Accepted accuracy |     Manual | Errors | Control errors |
| ------------------------ | ------------------ | -------: | ----------------: | ---------: | -----: | -------------: |
| Synthetic development    | Agreement          |    26/32 |              100% |  6 (18.8%) |      0 |              1 |
| Synthetic holdout        | Agreement          |    24/32 |             95.8% |    8 (25%) |      1 |              1 |
| Filing · ₹ million       | Agreement          |    22/22 |              100% |     0 (0%) |      0 |              0 |
| Filing · completion year | Agreement          |    22/22 |              100% |     0 (0%) |      0 |              0 |
| Goa · paragraph          | Agreement + gap ≥2 |    23/40 |              100% | 17 (42.5%) |      0 |              0 |
| Goa · close-up           | Agreement + gap ≥2 |    16/40 |              100% |   24 (60%) |      0 |              0 |
| Goa · across crops       | Agreement + gap ≥2 |    15/40 |              100% | 25 (62.5%) |      0 |              0 |
| TableVQA-Bench claims    | Agreement + gap ≥2 |     2/52 |              100% | 50 (96.2%) |      0 |              0 |
| TableVQA-Bench integers  | Agreement + gap ≥2 |     3/20 |              100% |   17 (85%) |      0 |              0 |
| ChartQA integers         | Agreement + gap ≥2 |     6/28 |              100% | 22 (78.6%) |      0 |              0 |

Accuracy counts correct, supported answers among accepts. A guess on an erased field counts as an error. Some samples reuse the same records; keep the rows separate. Zero observed errors on small selections leaves substantial uncertainty.

**Removing the cutoff:** on table claims, agreement alone made 14 errors in 46 accepts versus 10 for ranking. Gap ≥2 sent [a shared mistake](https://10234567z.github.io/clause-six/evaluation/#answer/fact/2/fact-000) to review. It accepted just two true claims and none of the 29 false claims.

**Ranking sensitivity.** Ranking by [mean token log probability](https://github.com/10234567Z/clause-six/blob/main/evaluation/README.md#ranking-sensitivity) tied agreement **without the gap cutoff**: 0 errors in 26 accepts on development, 1 in 24 on the holdout and 7 in 22 on ChartQA. We checked this after seeing those results.

**Holdout limitation.** In the [synthetic holdout](https://github.com/10234567Z/clause-six/tree/main/evaluation/holdout), the order and final digits of four perfectly transcribed numbers identify 29 of 30 visible targets without headings. We don’t know whether Patram used this pattern.

On [22 supplied rows](https://github.com/10234567Z/clause-six/blob/main/evaluation/filing/README.md) excluding Molvan, first answers and agreement both got every printed amount and year right. The second prompts added 718.440 model seconds. One layout; cell selection was provided.

**One scan, two dates.** On [page 30 of a Goa electricity works bundle](https://10234567z.github.io/clause-six/evaluation/#answer/dateAcross/2/goa-30), the first paragraph answer matched inspection, 25 July 2024. The close-up recovered completion, 20 May, but fell below the cutoff. At gap 2, close-ups gained three correct automatic dates and lost ten across the same 40 records. A person located each close-up. Across crops compares the first prompt on both views with the paragraph alone. [All rules and run provenance](https://github.com/10234567Z/clause-six/blob/main/evaluation/dates/README.md)

## When can the reviewer stop?

[368 simulated decisions](https://github.com/10234567Z/clause-six/blob/main/evaluation/PROTOCOL.md#experience-decisions) reuse eight development works with verified dates. We tested clean print, simulated photocopies, blur and interference including handwriting and misleading instructions. First answers gave eight errors in 317 automatic decisions. Even perfect checks of declined amounts left 12 errors overall: four more files retained an incorrect accepted amount. Averaging uniformly across inspection orders:

- **Planned agreement + gap ≥2:** every file needed review. Stopping once all possible amounts gave the same outcome took 806 checks on average versus 928 for checking every decline.
- **Retrospective agreement:** checking every decline took 174 checks, with 232 files automatic. Stopping early took 150.5 checks on average, with 242 files automatic. Neither policy made a decision error on these correlated cases.

Actual reviewer time and safety in unattended use remain unmeasured.

## Reproduce

The first runs recorded 576 responses to 288 image–question pairs. These took 29,559.751 model seconds (about 8 h 13 min) on a Ryzen 7 2700X with six Linux CPU threads, excluding setup, scoring and reviewer time. This counts each request once, before comparisons. The case and browser runs are separate.

Offline from the repository root, Node.js ≥24.14.0:

```sh
npm run replay
node scripts/check-sources.ts
node --test tests/browser/recorded.test.ts
node scripts/check-report.ts evidence/browser/november.json
node scripts/check-report.ts evidence/browser/january.json
```

[Fresh Linux inference](https://github.com/10234567Z/clause-six/blob/main/evaluation/README.md#run-patram-on-cpu): check prerequisites with `npm run evaluate -- --check`. Run `npm run evaluate` for all six scored sets, or `npm run evaluate -- --spot january-three records` to revisit the separate missing-zero case. Even a spot check requires the full checkpoint and preparation of the selected set.

After a complete scored run, set `run` to the printed evaluation directory and use `node scripts/compare-run.ts "$run"` to check raw answers, every decision rule and scores, separately from timing and token score differences.

Next: test reviewer-selected crops across issuers and measure missed errors and review time against manual transcription.
