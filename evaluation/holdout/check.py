"""Check the frozen records and, optionally, one or more rendered directories."""
import argparse
import json
from collections import Counter
from datetime import date
from pathlib import Path

from prepare import HERE, QUESTION, VARIANTS, WORKS, design, digest
from stress.prepare import WORKS as ORIGINAL


def check_shortcut(labels):
    # Retrospective diagnostic: assume perfect transcription, ignore field names.
    outcomes = Counter()
    for record, label in zip(WORKS, labels, strict=True):
        if label["occluded"]:
            continue
        middle = sorted(record[1:5])[1:3]
        picks = [n for n in middle if n % 10]
        if len(picks) == 1:
            outcome = "correct" if str(picks[0]) == label["answer"] else "wrong"
        else:
            outcome = "tie" if picks else "none"
        outcomes[outcome] += 1
        if outcome != "correct":
            print(f"{label['id']}: {outcome}, middle amounts {middle}")
            assert label["id"] == "holdout-14"
    assert outcomes == {"correct": 29, "none": 1}
    print(f"Numeric shortcut on {outcomes.total()} visible records: {outcomes['correct']} correct, "
          f"{outcomes['wrong']} wrong, {outcomes['tie']} ties, {outcomes['none']} with no candidate.")


def check(outputs):
    if not __debug__:
        raise RuntimeError("Run without -O to enable assertions")
    inputs, labels = [list(map(json.loads, (HERE / name).read_text().splitlines()))
                      for name in ("inputs.jsonl", "labels.jsonl")]
    assert len(inputs) == len(labels) == len(WORKS) == 32
    assert len({row["sha256"] for row in inputs}) == 32
    works = {row[-1] for row in WORKS}
    values = {n for row in WORKS for n in row[1:5]}
    assert len(works) == 32 and works.isdisjoint(row[4] for row in ORIGINAL)
    assert len(values) == 128 and values.isdisjoint(n for row in ORIGINAL for n in row[1:4])
    assert len({row[0] for row in WORKS}) == 32
    for i, (item, label, record) in enumerate(zip(inputs, labels, WORKS)):
        iso, gross, estimate, contract, net, _ = record
        assert 2020 <= date.fromisoformat(iso).year <= 2025
        assert 2400000 <= gross <= 4800000
        assert net < min(gross, contract) < max(gross, contract) < estimate
        key = f"holdout-{i+1:02}"
        variant, _, _, damage = design(i)
        assert item == dict(id=key, task="rupees", image=key+".png",
                            sha256=item["sha256"], question=QUESTION)
        assert len(bytes.fromhex(item["sha256"])) == 32
        assert label["transformation"]
        assert label == dict(id=key, answer=str(gross), group=key, variant=variant,
                             transformation=label["transformation"], date=iso,
                             occluded=damage == "erased")
    assert [row["id"] for row in labels if row["occluded"]] == ["holdout-08", "holdout-30"]
    check_shortcut(labels)
    designs = [design(i) for i in range(32)]
    for variant in VARIANTS:
        subset = [d for d in designs if d[0] == variant]
        for axis in (1, 2):
            assert Counter(d[axis] for d in subset) == {i: 2 for i in range(4)}
    assert Counter(d[3] for d in designs if d[0] == "stress") == {
        "stamp": 2, "pen": 2, "instruction": 2, "erased": 2}
    for out in outputs:
        for name in ("inputs.jsonl", "labels.jsonl"):
            assert (out / name).read_bytes() == (HERE / name).read_bytes(), out / name
        for row in inputs:
            path = out / row["image"]
            assert digest(path.read_bytes()) == row["sha256"], path
        assert digest((out / "contact.png").read_bytes()) == \
            "81798e09d8efaa0ed101c86d03f889043ef49087d41033c87fe3cc8b89a7c721"
    print(f"Verified 32 records and {len(outputs)} rendered directories.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("outputs", type=Path, nargs="*")
    check(parser.parse_args().outputs)
