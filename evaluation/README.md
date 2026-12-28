# Patram Track 3 · reproduce the evaluation

Run commands from the repository root with Node.js ≥24.14.0 (`.nvmrc` selects 26).
The scripts use Node’s built-in TypeScript support. Neither path requires a web
build, browser or `npm ci`.

## Replay saved answers offline

```sh
npm run replay                         # all six sets, including the 368 decisions
npm run replay -- evidence public      # both TableVQA-Bench tasks
npm run replay -- evidence chart       # ChartQA and question types
npm run replay -- evidence stress      # one set, including the decision study
npm run replay -- evidence holdout     # 32 different synthetic works
npm run replay -- evidence filing      # amounts and years, also jointly by row
npm run replay -- evidence dates       # paired Goa selections and both first answers
node scripts/check-sources.ts          # separate, unscored case
```

The [archive manifest](../evidence/SHA256SUMS) covers all six scored sets.
The first runs recorded 576 responses on 288 image–question pairs on a
Ryzen 7 2700X with six Linux CPU threads. Model requests took 29,559.751 seconds
in total (about 8 h 13 min): 24,495.160 for first prompts and 5,064.591 for
second prompts. All second prompts and 48 first prompts reused an image prefix.
Count each request once. The paired views, joint filing rows, threshold sweeps
and downstream decisions reuse these same responses. Setup, scoring and
reviewer time are excluded. Machine load varied.

[The scorer](../scripts/score.ts) takes `[root] [scope]`. Use the literal `evidence`
for published replay. It needs `evidence/<scope>/predictions.jsonl` for each
selected set and **`evidence/scores.json` even for one set**. It checks each
selected response file against [SHA256SUMS](../evidence/SHA256SUMS), validates
its structure, task, image and prompt hashes, then recomputes the report from
the labels. [Answer files and benchmark prompt registers](../scripts/trials.ts)
must match their original SHA-256 fingerprints for both replay and fresh
scoring. Each token log probability must also be consistent with its top-two
gap and the model’s 100,278 output logits. Full replay compares the entire
report byte for byte; scoped replay compares the corresponding keys.
This checks scoring without Python, images, downloads or model execution.
To independently test decoding, use a fresh run or `--spot` below.

| Scope                        | What is scored                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------------- |
| [public](public/README.md)   | 52 TableVQA-Bench claims in 26 pairs and 20 integer answers                               |
| [chart](chart/README.md)     | 28 selected ChartQA questions, exact integers in displayed units                          |
| [stress](stress/README.md)   | Eight fictional works × four conditions; 368 correlated decisions on those same reads     |
| [holdout](holdout/README.md) | 32 different fictional works, one condition each; 30 visible and two erased targets       |
| [filing](filing/README.md)   | 22 supplied row crops from one filing; printed ₹ million and year, separately and jointly |
| [dates](dates/README.md)     | 40 Goa certificates; context and detail on the same printed completion date               |

The [Molvan and Tarapur walkthrough](records/README.md) checks 14 fields on
seven crops. Its three original PDFs and the held-out Molvan row are covered
there. `records` is outside `all`.

### What changed with the crop?

On the [same 40 Goa certificates](dates/README.md#results--40-paired-records),
the full-date rule kept 23 paragraph answers (42.5% manual) and 16 close-ups
(60% manual). The latter gained three correct automatic answers and lost ten.
Requiring the two first answers to agree at the same gap of 2 kept 15
(62.5% manual). None of these selections or the matched rankings had an error.
On [page 30](../evidence/dates/predictions.jsonl#L57-L58), the first paragraph
answer matched the inspection date instead of completion. The close-up
recovered the printed date twice, below the cutoff. The person selecting
the close-up supplied the location. Neither view tests finding a date on a page.
See [run provenance](dates/README.md#run-provenance) for the duplicate launch
rejected after scoring.

### Ranking sensitivity

`rankedErrors` uses the [planned matched comparison](MATCHED.md): among
complete, parseable first answers, prefer the largest minimum token gap.
`meanLogErrors` reranks those same answers using the **mean log probability**
of the emitted tokens in the first response. Include punctuation, exclude
the stop token, sort highest first and keep input order on ties. For the
comparison across Goa crops, both rankings use the paragraph alone.

We added this **retrospective** check after seeing results on five sets,
before opening the Goa answers. The [reader](../reader/native/reader.py)
already recorded the token log probabilities. The [scorer](../scripts/score.ts)
prints both error counts at each matched budget. To inspect the additional
failure IDs without downloading data, for example:

```sh
node --input-type=module -e 'import { replay } from "./scripts/analysis.ts";
  console.log(replay(["holdout"]).meanLog.holdout)'
```

At 26 development accepts, agreement and the mean each made zero errors;
the minimum gap made one. On ChartQA at 22 accepts the counts were seven,
seven and eight. On the holdout, both rankings missed `holdout-05` at
24 accepts. Agreement missed `holdout-02` instead. Switching scores can
also hurt: at six VWTQ_SYN accepts, the mean kept one error and the minimum
gap kept none. These comparisons use the observed acceptance count. They
leave the original `scores.json` format, evaluation rules and desk unchanged.

### Reading the stress decision table

The [simulation](../scripts/scoring.ts) supplies verified dates and keeps
accepted amounts fixed, including mistakes. Each declined amount can be any
positive whole-rupee value. With `targeted: false`, inspect every decline.
With `targeted: true`, stop as soon as all possible amounts give the same
pass/fail result. Otherwise reveal the original amount for the work the
engine requests (ties by work ID), then recalculate. Inspections assume
perfect access to the original, even for erased fields.

Each inspection counts again when the same work appears in another file.
The [368 calculations](../evidence/scores.json) reuse eight works. Here is
the cost of checking every declined amount versus stopping once settled:

| Reading rule                    | All declines | Stop · ID order | Stop · reverse | Stop · mean over all orders |
| ------------------------------- | -----------: | --------------: | -------------: | --------------------------: |
| Agreement + gap ≥2 (planned)    |          928 |             712 |            888 |                         806 |
| Agreement alone (retrospective) |          174 |             143 |            158 |                       150.5 |

`checks` uses ID order, `checkAll` counts all declines, `reversedChecks`
reverses IDs, and `randomChecks` averages every possible order within
each file before summing. At gap 2, all 32 amounts were declined.
Stopping early saved 122 of 928 checks (13.1%) on average.

**Why the order matters.** [Work 01](stress/labels.jsonl#L1-L4) is the only
work that clears ₹48 lakh on its own: ₹40,14,050 × 1.21 = ₹48,57,000.50.
ID order happens to check it first. Across four image conditions it appears
in 28 pairs and 84 triples. This saves 28 + 2 × 84 = **196 of the 216**
checks avoided in that order. The result says little about prioritizing
unseen work. No staff time was measured.

## Run Patram on CPU

Keep a dedicated checkout unchanged until scoring finishes. Use x86-64 Linux
with AVX2 and FMA, glibc ≥2.28, standard GIL CPython 3.14
as `python3`, `sh`, `curl`, `grep` and GNU coreutils (including `sha256sum`,
`mktemp` and `realpath -m/-e`). The pinned Zig wheel includes C headers. Allow about
5 GB for the [native reader](../reader/README-native.md) plus space for
builds, datasets and run directories. Use one worker at a time on an 8 GB
machine. `PATRAM_THREADS` defaults to 6. Leave `PYTHONOPTIMIZE` and
`PYTHONSAFEPATH` unset. `--check` verifies host prerequisites and access to
the nearest existing cache directories without downloads or installation.
It does not measure available RAM or disk space. Check free space on each
filesystem used for the model, dependencies, temporary builds, datasets and runs.

```sh
npm run evaluate -- --check
```

For a complete run:

```sh
npm run evaluate
```

This runs all six scored sets, 288 image/question pairs and 576 answers. Allow hours
on CPU. To run less, name one set, or pass `--spot` and one **archived** ID.
Use a separate invocation for each set if you want only some of them:

```sh
npm run evaluate -- stress
npm run evaluate -- --spot work-02-stress stress
npm run evaluate -- --spot january-three records
```

Choose IDs in the [first responses](../evidence/). A spot check verifies
the archived file hash and ID before setup or downloads. Before opening the
spot output or starting the reader, it checks the prepared field against the
archived row at the same position: ID, task, image hash and prompt hash.
Even **one** field needs the full model and preparation of its entire set.
`records` runs the unscored public case and requires all three issuer PDFs,
even for the single January question.

To test access to all three issuer PDFs before fetching weights, or to run
both the spot check and all 14 fields with one installation, first run:

```sh
npm run evaluate -- --prepare-only records
```

Replace the example path with the printed **New evaluation directory**:

```sh
run='/absolute/path/to/eval.XXXXXXXX' &&
python3 -B reader/native/fetch.py &&
npm run evaluate -- --prepared "$run" --spot january-three records &&
npm run evaluate -- --prepared "$run" records
```

Use the run root, without `/records`. The full run reads `january-three`
again and writes `predictions.jsonl` separately from the spot file.
Its summary compares accepted values with the checked references. For an
exit-code check against the archived answers and verdicts for **all 14**,
run `node scripts/check-sources.ts --compare "$run/records"` afterward.
Valid differences in timing or token scores alone do not fail this comparison.

A spot check reads the image twice with the specified
prompts and a fresh visual prefix. It writes `<scope>/spot-ID.jsonl` and
compares raw text, automatic answer, status and reason with the published
pair. A difference gives a nonzero exit. When text and token counts match,
it also prints the largest change in token gaps, if any tokens were emitted.
Wall time, prefix reuse and numerical differences alone do not determine
the verdict. CPU instructions, BLAS and thread
count can affect FP32 rounding and change a greedy choice, especially at
small gaps. A spot check fails on a changed answer even when the reference
score would be the same. No labels go into inference.

### Observed repeatability

The [full public case repeat](../evidence/recheck/README.md) reproduced
all 28 raw answers, including the missing zero. Both runs used the same
machine and the same seven crops. Neither contributes to the benchmark.

With a clean installation of the locked runtime
and reconstructed inputs, we reran `work-02-stress` offline on the same CPU.
The [new trace](../evidence/recheck/spot-work-02-stress.jsonl) and
[original](../evidence/stress/predictions.jsonl#L8) have the same image and
prompt hashes, answers (`24998741` and `24,98,741`), token counts and review
decision. The largest absolute difference across the eight token gaps was
about 0.00000137. The second run is a separate check; only the original
contributes to the scores. A repeat on one host cannot establish equivalence
across machines.

Check that comparison offline, including the verdict at every threshold:

```sh
node --test --test-name-pattern='independent spot run' tests/reading/report.test.ts
```

### How the driver runs

[The driver](../scripts/evaluate.sh) installs hash-pinned wheels, builds
`affine.so` and prints a fresh private run directory. It reconstructs and
checks all selected inputs (six scored sets by default) before fetching or
verifying the Patram 1.5 7B 4-bit checkpoint. `--prepare-only` does not
access the model cache or require write access to it. `--prepared` uses the installed runtime,
cached model and supplied run directory offline.

[Inference](../scripts/benchmark.ts) checks output paths, manifests, image
bytes and prompt pairs across the entire selection before running sets
serially. Each item gets two greedy prompts on the same
378 × 378 RGB view. Only the image prefix can be reused. Labels enter
scoring separately. Keep the run directory and any captured stdout and
stderr private. Logs can include local paths, field IDs, predictions and
reference comparisons. Set `umask 077` in the calling shell **before**
redirecting output; the driver’s own umask takes effect after redirection.

### Record a fresh spot check

From a clean Git checkout, keep these logs private alongside the run named in `stdout`:

If working from an extracted ZIP, replace `git rev-parse HEAD` below with
`printf '%s\n' "$revision"` after setting `revision` to the source commit
supplied with the archive. The reduced ZIP lists it in `RESTORE.md`.

```sh
(
  set -eu
  umask 077
  log=$(mktemp -d "$HOME/spot.XXXXXXXX")
  printf 'Private logs: %s\n' "$log"
  { date -u; git rev-parse HEAD; uname -srm; getconf GNU_LIBC_VERSION; node -v; } >"$log/host"
  rc=0
  PATRAM_THREADS=6 npm run evaluate -- --spot work-02-stress stress \
    >"$log/stdout" 2>"$log/stderr" || rc=$?
  printf '%s\n' "$rc" >"$log/status"
  grep -F '"event":"reader_environment"' "$log/stderr" || :
  exit "$rc"
)
```

Zero means the spot comparison passed. For nonzero status, check both logs
for a mismatch or an execution failure. Expect one [worker record](../reader/README-native.md#protocol)
after initialization; early failures may produce none. Compare CPU, configured
threads, Python and package versions and helper digest (`null` means unknown).
This record describes only this invocation. It cannot establish the environment
of earlier archived answers.

### Check already prepared inputs offline

From the repository root, set `run` to the private run root. These read-only
checks need only Node, the checkout and the selected inputs. They work while
a run is in progress and ignore any prediction files:

```sh
node scripts/spot.ts "$run" all       # 288 scored pairs, or replace all with one scope
node scripts/spot.ts "$run" records   # 14 separate case pairs, if prepared here
```

Omit the field ID to stay in verification mode. [Input verification](../scripts/infer.ts)
checks the full `inputs.jsonl` digest, each image and both generated requests
per field, including order and token limits. The reader uses those same
verified requests. The prompt hash is SHA-256 of UTF-8 `JSON.stringify(pair)`.

- `public` and `chart` use their existing per-ID `prompts.json` registers.
- For the other five scopes, [references.ts](../scripts/references.ts) pins
  SHA-256 of `JSON.stringify` applied to the ordered list of `[id, promptHash]`
  pairs. These are additional reproduction checks. The original input
  manifests already fixed the questions. The `stress`, `holdout`, `filing`
  and `records` prompt digests were added **after inference** and checked
  against the archived first responses. The `dates` digest was computed
  from its frozen inputs and protocol while inference was underway, without
  reading predictions. None of these five digests was a preregistration.

To compare the actual browser and native token sequences separately, see
[tokenizer verification](../docs/model.md#compare-tokenizers-without-running-the-model).

### Outputs and rescoring

Each full set gets `predictions.jsonl`. The run root gets `scores.json` for
all six sets or `<scope>-scores.json` for a single scored set. `records`
prints a comparison without scoring. To rescore without inference, set
`run` to the printed absolute path:

```sh
node scripts/score.ts "$run"           # writes scores.json
node scripts/score.ts "$run" chart     # writes chart-scores.json
```

For `score.ts`, any root other than literal `evidence` selects **write mode** and requires
a private directory outside the checkout with each selected set’s original
`inputs.jsonl` alongside its predictions.

### Compare a fresh run with the archive

Use the **New evaluation directory** printed by the driver. For example, after
`npm run evaluate -- holdout`, set `run` to the private directory containing
`holdout/` and run:

```sh
node scripts/compare-run.ts "$run" holdout
```

For a complete six-set run, omit `holdout`. The [comparison](../scripts/compare-run.ts)
is read-only. It validates the frozen input manifests and both sets of
predictions, then recomputes the results without using the fresh score file.
It rejects a link to the archived predictions. A separate copy alone cannot
prove that the model ran. To recheck the images too, run
`node scripts/spot.ts "$run" holdout` with the same scope.

The command exits nonzero for incomplete or invalid inputs or a difference in:

- raw text, emitted token count or possible truncation on either prompt;
- field decisions at **any** of the seven rules, including reasons, normalized
  values and the comparison across Goa crops;
- the set of answers kept at each matched budget, even if both rankings
  still have the same number of errors as before;
- untimed scores or reported failure lists, including the retrospective
  ranking and the downstream decision study. For ranked errors this includes
  their order, even if the selected set stays the same.

Check stderr for the field ID and prompt, affected rules or changed result
groups. Timings and maximum absolute changes in token gaps and log probabilities
are reported separately. Valid numeric drift that preserves all the results
above passes. Times must match the native reader’s millisecond precision.
The model time counts each recorded request once, including prefix reuse,
and excludes preparation, worker startup, scoring and reviewer time.

## Prepare once and run offline

```sh
npm run evaluate -- --prepare-only &&
python3 -B reader/native/fetch.py
```

The first command installs the native dependencies, reconstructs the samples
and verifies every input without loading Patram. The second downloads and
checks the weights. Keep the absolute run path printed by the first command.
Set `run` to that directory and, even after disconnecting, run:

```sh
npm run evaluate -- --prepared "$run"
```

This imports the installed NumPy, Pillow and tokenizers versions and loads
`affine.so` before checking the cached model. It then verifies inputs,
images and prompts and runs inference and scoring. A spot check can use the same directory:
`npm run evaluate -- --prepared "$run" --spot work-02-stress stress`.
For the unscored walkthrough, use `records` on both preparation and inference
commands. Do not reuse an output name. A complete second run requires a
fresh copy of the prepared inputs with no predictions.

### Recover an interrupted run

Wait for the old reader to exit. Each set starts with a fresh image context.
Keep the completed sets. Check each of them with `node scripts/score.ts "$run" SCOPE`
using its name in place of `SCOPE`. If a file is partial, move it aside in
the private run directory. Restart that entire set with `--prepared`, then run
any remaining sets individually. This avoids joining responses from different
sessions or counting a partial trace. For example, if only `dates` was interrupted:

```sh
backup=$(mktemp -d "$run/interrupted.XXXXXXXX") &&
mv "$run/dates/predictions.jsonl" "$backup/" &&
  npm run evaluate -- --prepared "$run" dates &&
  node scripts/score.ts "$run"
```

Skip the move if no `predictions.jsonl` was created. The final command needs
all six completed sets. Keep a record of any restarts when reporting your run.

## Caches

Use absolute private paths outside the checkout. Verifying weights needs write
access to the model cache for its lock even offline. New runs and downloaded inputs also need
writable directories. For each issuer set (`records`, `filing`, `dates`),
use a new output path or an empty directory you own with mode `0700`.
The standalone preparers check this before rendering. `mktemp -d` creates
a private directory. The driver uses
`cache=${XDG_CACHE_HOME:-$HOME/.cache}/clause-six` for `eval.XXXXXXXX` run
directories and Parquets. The dependency and model defaults are independent
of `XDG_CACHE_HOME`.

- **Runtime:** run `sh reader/native/setup.sh --evaluation` while online. Keep
  `${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}` including `affine.so`.
  Use a single path without a colon on a filesystem that permits execution.
  [Setup](../reader/native/setup.sh) pins [specific wheels](../reader/README-native.md#implementation-and-sources)
  for NumPy, Pillow, tokenizers, DuckDB, PDFium and the build tools.
- **Model:** populate `$HOME/.cache/clause-six-model` with
  `python3 -B reader/native/fetch.py`. Verify the complete cache offline with
  `python3 -B reader/native/fetch.py --offline`. The benchmark uses this default path.
- **Tables and charts:** put both original filenames from [sample.json](public/sample.json)
  in `$cache/parquets/` and the pinned [ChartQA test file](chart/prepare.py)
  at `$cache/chartqa/test.parquet`.
- **Issuer records:** `export CLAUSE_SIX_RECORDS=/absolute/path/to/pdfs` before
  running npm. A nonempty value disables issuer downloads for every selected
  set. Missing files stop preparation. A full run needs both `molvan.pdf`
  (`filing`) and `goa.pdf` (`dates`). For `records` use `molvan.pdf`,
  `november.pdf` and `january.pdf`. Run `unset CLAUSE_SIX_RECORDS` to restore
  downloads. Standalone Python scripts take `--supplied "$CLAUSE_SIX_RECORDS"`
  explicitly. Whole PDFs must match the
  [case register](../src/records/sources.json) and [certificate bundle](dates/README.md).
- **Fonts:** put `Lato-Regular.ttf`, `Lato-Bold.ttf`, `Bitter%5Bwght%5D.ttf`
  (literal percent signs) and `Kalam-Bold.ttf` from [the pinned revision](stress/prepare.py)
  in **each** of `$run/stress/` and `$run/holdout/` before preparation.

The standalone `public` and `chart` preparers take `--offline` with `--cache`.
For `stress` and `holdout`, `--offline` looks for fonts in `--out`. All four
stop on missing files instead of downloading them and still check each hash.
Omit `--offline` to allow downloads of missing files.

To reconstruct and verify all six sets offline without inference, use the
installed evaluation runtime and cached Parquets. Set `FONTS` to the directory
containing the four fonts and `CLAUSE_SIX_RECORDS` to the directory containing
both `molvan.pdf` and `goa.pdf`, then run:

```sh
set -eu
umask 077
cache=${XDG_CACHE_HOME:-$HOME/.cache}/clause-six
mkdir -p "$cache"
run=$(mktemp -d "$cache/eval.XXXXXXXX")
echo "$run"
export PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}"
python3 -Bs evaluation/public/prepare.py --offline --out "$run/public" --cache "$cache/parquets"
python3 -Bs evaluation/chart/prepare.py --offline --out "$run/chart" --cache "$cache/chartqa"
for name in stress holdout; do
  mkdir "$run/$name"
  for font in Lato-Regular.ttf Lato-Bold.ttf Bitter%5Bwght%5D.ttf Kalam-Bold.ttf; do
    cp "$FONTS/$font" "$run/$name/"
  done
  python3 -Bs "evaluation/$name/prepare.py" --offline --out "$run/$name"
  python3 -Bs "evaluation/$name/check.py" "$run/$name"
done
python3 -Bs evaluation/filing/prepare.py --out "$run/filing" --supplied "$CLAUSE_SIX_RECORDS"
python3 -Bs evaluation/dates/prepare.py --out "$run/dates" --supplied "$CLAUSE_SIX_RECORDS"
node scripts/spot.ts "$run" all
```

The final command runs the [read-only checks](#check-already-prepared-inputs-offline).
For one set, omit unrelated preparation steps and replace
`all` with its scope.

To test the four `--offline` flags with the same runtime and caches, run
`python3 -Bs evaluation/test_offline.py --cache "$cache" --fonts "$FONTS"`.
It blocks downloads, tests each missing or damaged file on temporary copies,
and compares the reconstructed files byte for byte with the default mode.

**Optional: run inference and scoring** with the cached model. For one set,
append its scope after `"$run"`.

```sh
npm run evaluate -- --prepared "$run"
```

## Trace a failure

- **Download or manifest mismatch:** check the named cache entry against
  its pinned digest. Replace only the bad file. For changed PNGs check the
  pinned Pillow/PDFium wheels and fonts. Keep the frozen manifests intact.
- **Reader stopped, incomplete or mismatched trace:** check stderr, free
  memory and the last item ID. [Inference](../scripts/infer.ts) creates
  predictions exclusively. Preserve partial files for diagnosis and restart
  in a fresh directory. [Trace checks](../scripts/traces.ts) enforce order,
  token budgets, margins and prefix reuse. For replay differences, check
  that code, labels, traces and report come from the same revision.
- **Unexpected score:** follow `failures` IDs into the report’s `*ById`
  entries (default gate) and original predictions. [Protocol code](../src/reading/protocol.ts)
  defines prompts, parsing and rejection of truncated answers. `direct` uses
  the first prompt; `0` requires normalized agreement; `1`–`5` also require
  that minimum logit gap on every content token in both answers. See the
  [original plan](PROTOCOL.md) and [follow-up](FOLLOWUP.md) for gate choices.
  [Scoring](../scripts/scoring.ts) counts wrong or unsupported accepts once
  in `errors`. `accuracy` uses accepted items only (`null` if none);
  `manualShare` includes both review and abstention. The report key
  `numericalAccuracy` counts exact matches after parsing, ignoring erasure.
  For the filing’s printed decimals, `624.2` and `624.20` differ. Keep
  the sets separate.
  The `*Budget` entries compare the same number of automatic answers
  [with one reading ranked by confidence](MATCHED.md).
