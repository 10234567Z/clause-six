"""Check saved artefacts and make an inspection sheet, in manifest order."""
import json
import sys
from pathlib import Path

from PIL import Image, ImageOps

from prepare import HERE, digest


def check(out):
    def records(name):
        data = (out / name).read_bytes()
        assert data == (HERE / name).read_bytes()
        return [json.loads(line) for line in data.splitlines()]

    inputs, labels = records("inputs.jsonl"), records("labels.jsonl")
    assert len(inputs) == len(labels) == len({r["id"] for r in inputs}) == 32
    assert len({r["answer"] for r in labels}) == 8
    assert sum(r["occluded"] for r in labels) == 2
    sheet = Image.new("RGB", (1440, 2560), "#aaa9a7")
    for i, (item, label) in enumerate(zip(inputs, labels)):
        row, col = divmod(i, 4)
        assert item["id"] == label["id"] == f"work-{row+1:02}-{label['variant']}"
        assert label["variant"] == ("clean", "copy", "blur", "stress")[col]
        assert label["answer"] == labels[row*4]["answer"]
        assert label["date"] == labels[row*4]["date"]
        year = int(label["date"][:4])
        assert 2019 <= year <= 2025 and label["date"][4:] == "-01-31"
        target = (48, -36, 24, 36, -48, -24, 36, -36)[row]
        paise = int(label["answer"]) * (100 + 7*(2026-year))
        gap = paise - abs(target)*10_000_000
        assert gap*target > 0 and 1_000_000 <= abs(gap) <= 15_000_000
        path = out / item["image"]
        assert digest(path.read_bytes()) == item["sha256"]
        with Image.open(path) as im:
            assert 375 <= im.width <= 650 and im.height <= im.width <= 4*im.height/3
            sheet.paste(ImageOps.contain(im, (354, 314)), (360*col+3, 320*row+3))
    sheet.save(out / "contact.png")


if __name__ == "__main__":
    check(Path(sys.argv[1]))
