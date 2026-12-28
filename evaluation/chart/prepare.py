"""Rebuild the screened ChartQA test sample without republishing charts or questions."""
import argparse
from hashlib import sha256
from io import BytesIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import urlopen

import duckdb
from PIL import Image

CHECKOUT = Path(__file__).resolve().parents[2]
REVISION = "af8b6f5c08c95085271561c2a3f9d15f2b5a9031"
SHA = "84889bae30aaf6e24ff899e1604221606c0b65e658b6c70a7d02c79f50fc87df"
PIXELS = "8779cdcd9a19740a3486f13ae629044d4a5241fba06f236ca490b425901631ea"
YEARS = (618, 620, 630, 664, 730, 744, 752, 764, 832, 898)
VALUES = (682, 922, 1250, 1270, 1276, 1338, 1341, 1351, 1355, 1365, 1372, 1446, 1522, 1531,
          1552, 1568, 1643, 1661)


def private_path(path, option):
    resolved = path.resolve()
    if not path.is_absolute() or resolved.is_relative_to(CHECKOUT):
        raise ValueError(f"{option} must be an absolute path outside the checkout")
    return resolved


def raw(cache, offline):
    cache = private_path(cache, "--cache")
    path = private_path(cache / "test.parquet", "--cache entry")
    if not offline:
        cache.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.exists():
        data = path.read_bytes()
    elif offline:
        raise ValueError(f"Missing cached Parquet in offline mode: {path}")
    else:
        url = f"https://huggingface.co/datasets/ahmed-masry/ChartQA/resolve/{REVISION}/data/test-00000-of-00001.parquet"
        with urlopen(url, timeout=160) as r:
            data = r.read(70_000_000)
    if sha256(data).hexdigest() != SHA:
        raise ValueError("ChartQA test Parquet changed")
    if not offline and not path.exists():
        path.write_bytes(data)
    return path


def prepare(out, cache, offline=False):
    out = private_path(out, "--out")
    if out.exists():
        raise ValueError("--out must be a new directory")
    parquet = raw(cache, offline)
    rows = duckdb.connect().execute(f"""
        SELECT file_row_number, imgname, query, label, type, image
        FROM read_parquet(?, file_row_number=true)
        WHERE file_row_number IN {YEARS + VALUES}
        ORDER BY file_row_number
    """, [str(parquet)]).fetchall()
    if len(rows) != 28 or sha256(b"".join(row[-1] for row in rows)).hexdigest() != PIXELS:
        raise ValueError("ChartQA selection changed")
    out.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out.parent) as tmp:
        root = Path(tmp)
        questions, labels = [], []
        for n, filename, question, answer, source, image in rows:
            key = f"chart-{n:04}"
            digest = sha256(image).hexdigest()
            with Image.open(BytesIO(image)) as img:
                if img.format != "PNG" or str(int(answer)) != answer:
                    raise ValueError(f"Unexpected ChartQA value: {key}")
                img.load()
            (root / f"{key}.png").write_bytes(image)
            questions.append(dict(id=key, task="chart", image=f"{key}.png", sha256=digest,
                                  question=question))
            labels.append(dict(id=key, sourceId=filename, answer=answer, group=digest,
                               variant="year" if n in YEARS else "quantity", origin=source))
        for name, records in [("inputs", questions), ("labels", labels)]:
            content = "".join(json.dumps(row, separators=(",", ":")) + "\n" for row in records).encode()
            if name == "labels" and content != Path(__file__).with_name("labels.jsonl").read_bytes():
                raise ValueError("ChartQA metadata changed")
            (root / f"{name}.jsonl").write_bytes(content)
        root.rename(out)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--cache", required=True, type=Path)
    parser.add_argument("--offline", action="store_true", help="require test.parquet in --cache")
    args = parser.parse_args()
    try:
        prepare(args.out, args.cache, args.offline)
    except ValueError as error:
        parser.error(str(error))
