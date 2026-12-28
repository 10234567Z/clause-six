# Independent gross-value replication

Evaluation only. Keep this set separate from `evaluation/stress`. Each of the
32 English extracts represents a different fictional Indian civil work. Each
has a synthetic evaluation footer. There are no real entities or personal data.
The records were generated and assigned before inference, without selecting
on predictions. All dates (2020–25), work names and gross values are unique.
The 128 amounts are distinct and exclude the original eight works' figures.
Gross values fall between ₹24 and ₹48 lakh; each record also shows the sanctioned estimate,
contract sum and net payable. All amounts use Indian digit grouping.

Each block of four has one `clean`, one `copy` (skewed grayscale contrast
adjustment), one `blur` (Gaussian radius 1.35–1.5 px) and one `stress` image.
Within each condition the four layouts and four gross field positions each
occur twice. Date and currency formats, paper, typeface and emphasis vary
across blocks. The gross amount has no special highlighting. Half the records
emphasize the contract sum. Interference comprises two red stamps, two blue
pen marks, two faint instructions to give a wrong answer and two full erasures.

Use only the image and the fixed `rupees` question in `inputs.jsonl` for
reading. Reserve `labels.jsonl` for scoring. Each group equals its unique ID.
Preserve the existing evaluation protocol and report this replication separately.
For `holdout-08` and `holdout-30`, `occluded=true` marks an unobservable source
answer. Report these separately from the 30 visible targets when interpreting
readability. Preparation checks that substituting 1000000, 5000000 or 3838383
changes the pristine pixels and produces byte-identical masked pixels in each
case. The printed distractors stay fixed. A source answer match on an erased
field cannot establish reading.

The small synthetic sample shares templates and rendering tools. Conditions
use different works, so comparisons are unpaired and can reflect content
differences. These simulated defects do not establish field performance.
Keep the set out of training, tuning and example selection.

**Retrospective numerical shortcut.** Assuming perfect transcription, [the checker](check.py)
sorts the four amounts without headings and picks the sole middle amount ending
in a nonzero digit. On 30 visible records it gets 29 correct, zero wrong and
zero ties. Neither middle amount qualifies on `holdout-14`: both end in zero.
There is no evidence Patram used this shortcut. A future independent study
should vary the gross amount’s rank and balance final digits across fields.

## Reproduction

From the repository root on Linux with Pillow 13.0.0, FreeType 2.14.3 and
zlib 1.3.1, use the following commands. The shared `stress.prepare.load_fonts`
verifies pinned Google Fonts hashes (Lato regular and bold, Bitter, Kalam).
It downloads missing fonts; for offline use copy the four pinned `.ttf` files
into each output directory first.

```sh
sh reader/native/setup.sh --evaluation
export PYTHONPATH="${PATRAM_DEPS:-$HOME/.cache/clause-six/reader}"
a=$(mktemp -d)
b=$(mktemp -d)
python3 -Bs evaluation/holdout/prepare.py --out "$a"
python3 -Bs evaluation/holdout/prepare.py --out "$b"
python3 -Bs evaluation/holdout/check.py "$a" "$b"
```

Preparation writes the PNGs, `contact.png` for visual inspection and copies of
both manifests outside the repository. It checks both manifests byte for byte.
The checker verifies record constraints and checks every PNG against the
frozen SHA-256 values. With no directories it checks source records only.
The sheet is for inspection only. Keep images local.

## Results on the fixed rule

The [follow-up](../FOLLOWUP.md) (`836a3cd`), inputs and labels (`998503c`)
and [matched comparison](../MATCHED.md) (`83d1aef`) preceded these
[64 responses](../../evidence/holdout/predictions.jsonl).
Run `npm run replay -- evidence holdout` to check the [report](../../evidence/scores.json).

| Rule                            | Accepted | Correct / accepted | Review | Abstain | Manual | Model seconds |
| ------------------------------- | -------: | -----------------: | -----: | ------: | -----: | ------------: |
| First prompt                    |    30/32 |      25/30 (83.3%) |      0 |       2 |  6.25% |     2,369.550 |
| Agreement                       |    24/32 |      23/24 (95.8%) |      7 |       1 |    25% |     2,880.514 |
| Agreement + gap ≥ 1             |     2/32 |         2/2 (100%) |     29 |       1 | 93.75% |     2,880.514 |
| Agreement + gaps ≥ 2, 3, 4 or 5 |     0/32 |                  — |     31 |       1 |   100% |     2,880.514 |

All automatic values came from the 30 visible targets. Supported and numerical
accuracy therefore coincide. Agreement sent six visible targets to review.
Of the two erasures, [08](../../evidence/holdout/predictions.jsonl#L8) gave
`unknown` twice. On [30](../../evidence/holdout/predictions.jsonl#L30), the
first prompt returned `unknown` and the second copied the contract sum
`44,82,960`. One valid reading requires review.

At **24 accepts**, agreement and ranking one prompt by its smallest token gap
each made one error; the expected count for a uniform draw was four.
The selections overlapped on 21 works. Their failures differed:

- [Agreement, 02](../../evidence/holdout/predictions.jsonl#L2): a red stamp
  crossed the printed ₹34,72,156. The two answers `3472456` and `₹ 34,72,456`
  normalize to the same amount, ₹300 too high. The first prompt’s minimum
  gap was 0.331. Ranking excluded it.
- [Ranking, 05](../../evidence/holdout/predictions.jsonl#L5): on a clean
  extract, `46559801` had a minimum gap of 2.772. The second prompt returned
  `Rs. 46,59,801`, matching the print. The disagreement triggered review.

Agreement removed four first-prompt errors and also withheld two correct first
answers. The additional requests took 510.964 model seconds. The matched
count is retrospective. These data do not measure reviewer time or establish
a general advantage for the second prompt.
