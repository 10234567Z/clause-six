# Does asking twice help at the same review budget?

This supplementary comparison was specified after the original 32 stress
images and the public case, before inspecting any benchmark or follow-up
answers. Keep the [original protocol](PROTOCOL.md) and [follow-up](FOLLOWUP.md)
unchanged. Nothing in this comparison selects a threshold or changes the desk.

Within each task, let **k** be the number of answers the two-prompt rule
accepted. Compare with two ways to accept exactly **k** using one prompt:

1. Keep only complete, parseable first answers. Sort them by the smallest
   content-token logit gap, largest first. Break exact ties in input order.
   Count the wrong or unsupported answers among the first **k**.
2. For a uniform random subset of size **k** from those same parseable first
   answers, the expected error count is **k × errors / parseable answers**.
   Compute this directly. There is no simulated draw.

Any two-prompt acceptance requires a valid first answer, so the comparison
is always possible. Both one-prompt alternatives return exactly as many
answers for manual work, counting abstentions too. Neither alternative sees
labels in making its selection. Using the observed **k** gives the single
readers the same batch budget retrospectively. It does not produce an online
confidence cutoff. Report each task and every threshold separately. At **k = 0**
there are no automatic answers and accepted accuracy is undefined.

An error is counted once even when an incorrect guess is also unsupported.
Include IDs of the wrong or unsupported selections from the sorted baseline
for inspection. Report model seconds independently: the equal budget is for
people, not compute. This analysis compares selection on the same answers;
it cannot establish a population error rate or measured human time savings.
