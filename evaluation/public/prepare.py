"""Rebuild the frozen Clause Six subset of TableVQA-Bench."""

import argparse
from collections import defaultdict
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory
from urllib.request import urlopen

import duckdb
from PIL import Image


SAMPLE = Path(__file__).with_name("sample.json")
EXCLUDED = {"nu-39", "nu-3297"}  # See README for the manual screen.


def source(spec, cache, task):
    parquet = spec["parquets"][task]
    filename, expected = parquet["file"], parquet["sha256"]
    path = cache / filename
    if path.exists():
        data = path.read_bytes()
    else:
        url = f"https://huggingface.co/datasets/{spec['dataset']}/resolve/{spec['revision']}/data/{filename}"
        with urlopen(url, timeout=120) as response:
            data = response.read()
    if sha256(data).hexdigest() != expected:
        raise ValueError(f"SHA-256 mismatch: {path}")
    if not path.exists():
        path.write_bytes(data)
    return path


def select(path, task):
    groups = defaultdict(list)
    rows = duckdb.read_parquet(str(path)).project("qa_id, image.bytes, question, gt").fetchall()
    if len(rows) != 250:
        raise ValueError(f"Unexpected row count for {task}")
    for key, image, question, answer in rows:
        if task == "number":
            if key in EXCLUDED or not re.fullmatch(r"[0-9]{1,4}", answer):
                continue
            with Image.open(BytesIO(image)) as table:
                if min(table.size) < 150 or max(table.size) > 1100 or table.height > 550:
                    continue
        groups[sha256(image).hexdigest()].append((key, image, question, answer))

    for digest in sorted(groups):
        group = sorted(groups[digest])
        if task == "fact":
            if len(group) == 2:
                for row in group:
                    yield digest, row
        else:
            yield digest, group[0]


def jsonl(rows):
    return b"".join((json.dumps(row, separators=(",", ":")) + "\n").encode() for row in rows)


def build(spec, cache):
    inputs, labels, images = [], [], {}
    for task in ("fact", "number"):
        selected = list(select(source(spec, cache, task), task))
        if task == "number":
            selected = selected[:20]
        for i, (digest, (key, image, question, answer)) in enumerate(selected):
            uid = f"{task}-{i:03d}"
            name = f"images/{digest}.jpg"
            if name not in images:
                with Image.open(BytesIO(image)) as table:
                    if table.format != "JPEG":
                        raise ValueError(f"Expected JPEG: {key}")
                    table.load()
                images[name] = image
            inputs.append(dict(id=uid, task=task, image=name, sha256=digest, question=question))
            labels.append(dict(id=uid, sourceId=key, answer=answer, group=digest))
    return jsonl(inputs), labels, images


def prepare(out, cache):
    spec = json.loads(SAMPLE.read_bytes())
    cache.mkdir(mode=0o700, parents=True, exist_ok=True)
    inputs, labels, images = build(spec, cache)
    if labels != spec["labels"] or sha256(inputs).hexdigest() != spec["inputsSha256"]:
        raise ValueError("Selection, inputs or labels differ from the frozen sample")

    out.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out.parent) as staging:
        root = Path(staging)
        (root / "images").mkdir()
        for name, data in images.items():
            (root / name).write_bytes(data)
        (root / "labels.jsonl").write_bytes(jsonl(labels))
        (root / "inputs.jsonl").write_bytes(inputs)
        root.rename(out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="absolute path to an empty or new directory")
    parser.add_argument("--cache", type=Path, help="directory for verified Parquet files")
    args = parser.parse_args()
    if not args.out.is_absolute() or (args.out.exists() and (not args.out.is_dir() or any(args.out.iterdir()))):
        parser.error("--out must be an absolute path to an empty or new directory")
    with TemporaryDirectory() as tmp:
        prepare(args.out, args.cache or Path(tmp))
