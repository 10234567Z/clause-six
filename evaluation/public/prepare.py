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
CHECKOUT = Path(__file__).resolve().parents[2]
EXCLUDED = {"nu-39", "nu-3297"}  # See README for the manual screen.


def private_path(path, option):
    resolved = path.resolve()
    if not path.is_absolute() or resolved.is_relative_to(CHECKOUT):
        raise ValueError(f"{option} must be an absolute path outside the checkout")
    return resolved


def source(spec, cache, task, offline):
    parquet = spec["parquets"][task]
    filename, expected = parquet["file"], parquet["sha256"]
    path = private_path(cache / filename, "--cache entry")
    if path.exists():
        data = path.read_bytes()
    elif offline:
        raise ValueError(f"Missing cached Parquet in offline mode: {path}")
    else:
        url = f"https://huggingface.co/datasets/{spec['dataset']}/resolve/{spec['revision']}/data/{filename}"
        with urlopen(url, timeout=120) as response:
            data = response.read()
    if sha256(data).hexdigest() != expected:
        raise ValueError(f"SHA-256 mismatch: {path}")
    if not offline and not path.exists():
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


def build(spec, cache, offline):
    inputs, labels, images = [], [], {}
    for task in ("fact", "number"):
        selected = list(select(source(spec, cache, task, offline), task))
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


def prepare(out, cache, offline=False):
    out = private_path(out, "--out")
    cache = private_path(cache, "--cache")
    if out.exists() and (not out.is_dir() or any(out.iterdir())):
        raise ValueError("--out must be an empty or new directory")
    spec = json.loads(SAMPLE.read_bytes())
    # Check both entries before downloading either split.
    for parquet in spec["parquets"].values():
        private_path(cache / parquet["file"], "--cache entry")
    if not offline:
        cache.mkdir(mode=0o700, parents=True, exist_ok=True)
    inputs, labels, images = build(spec, cache, offline)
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
    parser.add_argument("--offline", action="store_true", help="require both Parquet files in --cache")
    args = parser.parse_args()
    if args.offline and args.cache is None:
        parser.error("--offline requires --cache")
    try:
        if args.cache is None:
            with TemporaryDirectory() as tmp:
                prepare(args.out, Path(tmp))
        else:
            prepare(args.out, args.cache, args.offline)
    except ValueError as error:
        parser.error(str(error))
