"""Reproduce two supplied selections per certificate, without consulting the date labels."""
import argparse
import csv
import json
import sys
from pathlib import Path

import pypdfium2 as pdf

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from sources import checksum, original

SOURCE = {
    "url": "https://static.goavidhansabha.gov.in/goalpub/docs/question_docs/file_42e82ea6-6080-468e-b5b6-50e177bbe0fd.pdf",
    "sha256": "e83bd7345ff7ef2f74ea793fe4aee15da031b8dedcc40d1eaec527c61031b07f",
}
QUESTION = "What is the actual date of completion of the work?"


def selections():
    with (HERE / "regions.csv").open() as fp:
        rows = list(csv.reader(fp))
    if rows.pop(0) != "page,left,top,right,bottom,x,y".split(","):
        raise ValueError("Missing region columns")
    if [int(r[0]) for r in rows] != [p for p in range(1, 42) if p != 10]:
        raise ValueError("Expected one entry per certificate")
    for row in rows:
        page, left, top, right, bottom, x, y = map(int, row)
        w, h = 360, min(164, bottom - top)
        l = max(left, min(x - w // 2, right - w))
        t = max(top, min(y - h // 2, bottom - h))
        if not (left <= l < x < l + w <= right and top <= t < y < t + h <= bottom):
            raise ValueError(f"Invalid selection on page {page}")
        yield page, {"context": (left, top, right, bottom), "detail": (l, t, l + w, t + h)}


def prepare(out, supplied):
    out.mkdir(mode=0o700, parents=True, exist_ok=True)
    inputs = []
    with pdf.PdfDocument(original("goa", SOURCE, supplied)) as doc:
        if len(doc) != 41:
            raise ValueError("Expected the 41-page Goa certificate bundle")
        for number, boxes in selections():
            page = doc[number - 1]
            bitmap = page.render(scale=1.6)
            image = bitmap.to_pil().convert("RGB")
            for view, box in boxes.items():
                if not (0 <= box[0] < box[2] <= image.width and 0 <= box[1] < box[3] <= image.height):
                    raise ValueError(f"Box outside page {number}")
                key = f"goa-{number:02}-{view}"
                path = out / f"{key}.png"
                image.crop(box).save(path)
                inputs.append(dict(id=key, task="date", question=QUESTION, image=path.name,
                                   sha256=checksum(path.read_bytes())))
            bitmap.close()
            page.close()
    if len({item["sha256"] for item in inputs}) != 80:
        raise ValueError("Expected 80 distinct crops")
    packed = "".join(json.dumps(item, separators=(",", ":")) + "\n" for item in inputs).encode()
    (out / "inputs.jsonl").write_bytes(packed)
    if packed != (HERE / "inputs.jsonl").read_bytes():
        raise ValueError("Reconstructed crops differ from the frozen certificate sample")
    print("40 certificates, 80 selections:", checksum(packed))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--supplied", type=Path, help="Directory containing goa.pdf")
    args = parser.parse_args()
    if args.out.resolve().is_relative_to(ROOT):
        parser.error("Keep certificate crops outside the repository")
    prepare(args.out, args.supplied)
