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

## Reproduction

From the repository root on Linux with Pillow 13.0.0, FreeType 2.14.3 and
zlib 1.3.1, use the following commands. The shared `stress.prepare.load_fonts`
verifies pinned Google Fonts hashes (Lato regular and bold, Bitter, Kalam).
It downloads missing fonts; for offline use copy the four pinned `.ttf` files
into each output directory first.

```sh
reader/native/setup.sh --evaluation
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
