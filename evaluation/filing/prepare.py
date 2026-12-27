"""Rebuild the two relevant numeric columns of the completed-projects table."""
import argparse
import json
import sys
from pathlib import Path

import pypdfium2 as pdf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from sources import SOURCES, checksum, original, render

# PDFium (1.6 px/pt). Edges measured on the original grid, before inference.
# Keep blank continuation rows out. The first page includes the case row:
# check its location too, then exclude it from this sample entirely.
GRIDS = [
    (238, 149, [213, 255, 354, 451, 512, 573, 616, 714, 794, 836, 861]),
    (239, 75, [163, 225, 304, 347, 426, 469, 512, 554, 652, 732, 848, 872]),
    (240, 75, [200, 261, 323]),
]


def regions():
    row = 0
    for page, top, edges in GRIDS:
        for start, end in zip(edges, edges[1:]):
            row += 1
            boxes = [[689, top, 946, top + 66], [689, start - 1, 946, end + 4]]
            area = dict(page=page, boxes=boxes, frame=[275, 210])
            if row == 4:
                case = SOURCES["molvan"]["regions"][0]
                if not all(case[k] == v for k, v in area.items()):
                    raise ValueError("The excluded case row changed")
                continue
            yield row, area


def prepare(out, supplied):
    out.mkdir(mode=0o700, parents=True, exist_ok=True)
    entry = SOURCES["molvan"]
    data = original("molvan", entry, supplied)
    inputs = []
    with pdf.PdfDocument(data) as doc:
        for row, area in regions():
            crop = render(doc, area)
            image = f"filing-{row:02}.png"
            path = out / image
            crop.save(path)
            digest = checksum(path.read_bytes())
            for key, task, q in entry["regions"][0]["questions"]:
                inputs.append(dict(id=f"filing-{row:02}-{key}", task=task, question=q,
                                   image=image, sha256=digest))
    packed = "".join(json.dumps(item, separators=(",", ":")) + "\n" for item in inputs).encode()
    (out / "inputs.jsonl").write_bytes(packed)
    if packed != (HERE / "inputs.jsonl").read_bytes():
        raise ValueError("The reconstructed manifest differs from the frozen filing sample")
    print("22 crops, 44 questions:", checksum(packed))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--supplied", type=Path, help="Directory containing the original molvan.pdf")
    args = parser.parse_args()
    if args.out.resolve().is_relative_to(ROOT):
        parser.error("Keep source crops outside the repository")
    prepare(args.out, args.supplied)
