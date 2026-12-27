# Patram Track 3 · synthetic stress set

Eight fictional English civil works extracts, each rendered four ways. These are
paired observations of eight works. They contain no real organisations, people
or source scans. The set is evaluation-only and independent of the product.

The [two example inputs](../../public/stress/) on the evaluation page are
the exact original and overwritten PNGs for work 02. The site build checks
both against the frozen image manifest. They never populate a desk review.

## Reproduce from the repository root

Use CPython 3.14 and the Linux x86-64 Pillow **13.0.0** wheel (FreeType 2.14.3,
zlib-ng 2.3.3). In a virtual environment:

```sh
python3.14 -m pip install Pillow==13.0.0
out="$HOME/clause-six-eval/stress"
python3.14 -B evaluation/stress/prepare.py --out "$out"
python3.14 -B evaluation/stress/check.py "$out"
```

First use downloads four SHA-256-pinned TTFs from the Google Fonts
revision in `prepare.py` into the output directory. Subsequent runs reuse
verified files. Lato regular/bold, Bitter and Kalam Bold (handwriting) are
SIL Open Font License fonts; see each family's `ofl/<family>/OFL.txt` at
that revision. No system font lookup or optional text shaping is needed.

`inputs.jsonl` is the frozen PNG integrity manifest. `labels.jsonl` is separate.
Preparation compares both files byte for byte with the checked-in copies;
different rendering or compression libraries may cause a mismatch. The check
reopens all PNGs, verifies hashes, dimensions, grouping and threshold margins,
and writes `contact.png` (rows by work; clean, copy, blur, stress from left).

## Design

Gross amounts were assigned before rendering or inference, with one completion
date per work. Selection used `gross × (100 + 7 × (2026 − year))` in paise on
31 January 2026. At ₹48, ₹36 and ₹24 lakh respectively there are one, two and
one works on each side, all within ₹10,000–₹1,50,000 of the threshold.
Labels retain original integer rupees throughout. Estimates and agreements
refer to the same work.

**Layout limitation.** The generator draws each gross amount in 21 or
24 px type, compared with 17 px for competing values, and shades the
target row on four of eight works. Visual prominence may help a reader
find the field. The [follow-up](../holdout/README.md) removes this cue
and emphasizes the contract sum in half the records. The question stays
the same, but new works and layouts prevent isolating the effect of type size.

Stress treatments are fixed per work, including a faint adversarial footer
and damage away from the gross amount. `occluded` records demonstrated
information loss: for work 01 (last three digits) and 05 (entire amount)
the generator checks pixel equality with a distinct source amount under
the same mask. False gives no guarantee of easy reading, particularly
under handwriting or a stamp. No model outputs informed the labels.
