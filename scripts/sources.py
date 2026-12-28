"""Fetch and check the cited originals. Render only the targeted, non-personal document regions."""
import argparse
import hashlib
import json
import os
from pathlib import Path
from urllib.request import Request, urlopen

from PIL import Image
import pypdfium2 as pdf

ROOT = Path(__file__).resolve().parents[1]
SOURCES = json.loads((ROOT / "src/records/sources.json").read_text())


def checksum(data):
    return hashlib.sha256(data).hexdigest()


def original(name, entry, supplied):
    if supplied:
        data = (supplied / f"{name}.pdf").read_bytes()
    else:
        urls = [entry["url"]]
        if "alternate" in entry:
            urls.append(entry["alternate"])
        for url in urls:
            try:
                with urlopen(Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=60) as r:
                    data = r.read(32_000_000)
                if checksum(data) == entry["sha256"]:
                    return data
            except OSError as exc:
                print(name, exc)
        raise ValueError(f"Could not get pinned {name}.pdf. Check the issuer or use --supplied.")
    if checksum(data) != entry["sha256"]:
        raise ValueError(f"Source changed: {name}")
    return data


def render(doc, region):
    page = doc[region["page"] - 1]
    bitmap = page.render(scale=1.6)
    rgb = bitmap.to_pil().convert("RGB")
    parts = [rgb.crop(box) for box in region["boxes"]]
    out = Image.new("RGB", region["frame"], "white")
    top = (out.height - sum(p.height for p in parts)) // 2
    for part in parts:
        out.paste(part, ((out.width - part.width) // 2, top))
        top += part.height
    bitmap.close()
    page.close()
    return out


def output_directory(out):
    directory = out.resolve()
    if not out.is_absolute() or directory.is_relative_to(ROOT):
        raise ValueError("Use an absolute directory outside the repository for source crops")
    if directory.exists() and not directory.is_dir():
        raise ValueError("Use a new or empty directory for source crops")
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    if os.name == "posix":
        info = directory.stat()
        if info.st_uid != os.geteuid() or info.st_mode & 0o077:
            raise ValueError("Use a private --out directory you own (mode 0700); create one with mktemp -d")
    if any(directory.iterdir()):
        raise ValueError("Use a new or empty directory for source crops")
    return directory


def prepare(out, supplied):
    out = output_directory(out)
    inputs = []
    for name, entry in SOURCES.items():
        data = original(name, entry, supplied)
        with pdf.PdfDocument(data) as doc:
            for i, region in enumerate(entry["regions"]):
                image = render(doc, region)
                dest = out / f"{name}-{i}.png"
                image.save(dest)
                digest = checksum(dest.read_bytes())
                for key, task, question in region["questions"]:
                    inputs.append(dict(id=f"{name}-{key}", task=task, question=question,
                                       image=dest.name, sha256=digest))
                print(name, region["page"], dest.name, digest)
        del data
    (out / "inputs.jsonl").write_text("".join(json.dumps(x) + "\n" for x in inputs))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--supplied", type=Path, help="Use original files molvan.pdf, november.pdf, january.pdf")
    args = parser.parse_args()
    prepare(args.out, args.supplied)
