# Evaluation plan

Frozen before the scored runs. Keep the first response of the fixed Patram 1.5 7B 4-bit checkpoint
to each of the two prompts in [`src/reading/protocol.ts`](../src/reading/protocol.ts). Greedy decoding,
one 378 px view and its identical single crop, no conversation history. Adjacent questions may reuse
only image-prefix computation. Both prompts receive the same pixels. No OCR side channel, judge
model, table markup, answer choices from labels, training or example-specific retries.

## Answer-level tests

Report the following three sets separately:

- [VTabFact](public/README.md): 52 claims, both questions on every table used twice. Truth labels
  are 0/1. Also count pairs with two correct automatic answers, split by equal vs opposite truth.
- [VWTQ_SYN](public/README.md): 20 compact numeric questions on 20 different tables, exact integer
  match after normalization. These are a selected subset of TableVQA-Bench.
- [Gross value](stress/README.md): 32 images of eight labelled works across four conditions.
  Compare integer rupees with the original before damage. Any exact answer automatically accepted
  on the two proven erased fields counts as unsupported even if it matches the original by chance.

Compare the first prompt alone, two-prompt agreement, and agreement with a minimum logit gap of
**2** on every generated content token in both answers. Also show the curve at gaps 1, 3, 4 and 5.
The gap is the difference between the largest and second-largest logits. It is an uncalibrated
signal. A truncated answer is invalid. No valid reading means abstain; disagreement, just one valid
reading of two or insufficient margin means review. The direct baseline accepts one valid reading.

For each row report total, accepted, wrong accepts, accuracy among accepted (undefined at zero
accepts), coverage, review, abstention and **review + abstention** as the full manual queue.
Both wrong acceptances and declines stay in the denominator. Report elapsed model time. Do not
pool the tasks or claim independence across questions on shared images.

## Experience decisions

Use every nonempty subset of up to three of the eight works within a single condition: 8 singles,
28 pairs and 56 triples, repeated across the four conditions. These are 368 correlated calculations
on 32 reads of eight underlying works, **not 368 new documents**. Give every method the same
verified completion dates and BARC amount rule. This isolates the consequence of reading the
wrong amount. It does not measure extraction of dates, similarity, certification or legal scope.
Check against independent arithmetic on the original gross values.

Compare using one reading per field, requiring agreement for every field, requiring the gap of 2
for every field, and using the same gap with a decision test. For the last method leave every
declined amount open across all positive integer values. Accept only if no possible value for any
open amount changes the answer. Otherwise ask for a source check. To count fields inspected, reveal
an original at each request and recalculate. Compare with inspecting every declined field and with
all orders of inspection, stopping once invariant. This simulation assumes perfect human checks.
It cannot establish time savings, deployment safety or a population error rate.

For decision support, use two additional pixel-identical originals for the completely
erased amount in work 05 (₹10 lakh and ₹50 lakh). At its completion date these cross all
three thresholds. If they produce different answers, any automatic decision on that
visible input is unsupported. For work 01, every possible three-digit suffix already
clears the one-work amount. An exact transcription of the obscured digits is still
unsupported. Errors are the union of wrong and unsupported acceptances.

The separately sourced Indian public record walkthrough is excluded from these scores.

### Reporting checks

The decision engine breaks equal priorities by work ID. The eight January-anniversary
works give open amounts symmetric threshold choices. Report the original order, reversed IDs
and the uniform average over all inspection orders. Use the uniform average to describe
the effect of stopping early; an advantage from the original ID order cannot establish
better prioritization. After simulated checks, report both numerical matches and
supported matches. A pivotal erased amount remains unsupported until the original is checked.
These checks refine reporting only; they do not change any question, prompt, gate or label.

### Additional public benchmark · frozen separately before its first run

[ChartQA test](chart/README.md) measures transfer to a different layout. Report the 28
screened integer questions separately, with year and quantity breakdowns. Both chart
prompts explicitly request displayed units. Keep the same greedy decoding, 12-token
numeric budget, exact normalization, agreement rule and entire gap sweep. This addition
does not change the original three tests or determine their operating point.
