"""Exercise the four standalone preparers with the installed evaluation runtime."""

import argparse
from contextlib import redirect_stderr
from hashlib import sha256
from io import StringIO
import json
from pathlib import Path
import runpy
import shutil
import sys
from tempfile import TemporaryDirectory
from unittest.mock import patch

HERE = Path(__file__).resolve().parent


def invoke(scope, out, *options, error_text=None):
    script = HERE / scope / "prepare.py"
    argv = [str(script), "--out", str(out), *map(str, options)]
    stderr = StringIO()
    with patch.object(sys, "argv", argv), redirect_stderr(stderr):
        try:
            runpy.run_path(str(script), run_name="__main__")
        except SystemExit as error:
            assert error_text and error.code == 2 and error_text in stderr.getvalue(), stderr.getvalue()
        else:
            assert error_text is None, f"{scope} should have failed: {error_text}"


def snapshot(root):
    return {p.relative_to(root): sha256(p.read_bytes()).digest()
            for p in root.rglob("*") if p.is_file()}


def check(scope, source, files):
    with TemporaryDirectory() as tmp:
        root = Path(tmp)
        out = root / "offline"
        default = root / "default"
        synthetic = scope in ("stress", "holdout")
        cache = out if synthetic else root / "cache"
        cache.mkdir()
        options = [] if synthetic else ["--cache", cache]
        if scope == "public":
            invoke(scope, out, "--offline", error_text="--offline requires --cache")
        for name in files:
            shutil.copyfile(source / name, cache / name)
        before = snapshot(cache)
        for name in files:
            path = cache / name
            path.rename(root / name)
            invoke(scope, out, "--offline", *options, error_text=f"offline mode: {path}")
            path.write_bytes(b"damaged")
            mismatch = {
                "public": "SHA-256 mismatch",
                "chart": "ChartQA test Parquet changed",
            }.get(scope, "Font mismatch")
            invoke(scope, out, "--offline", *options, error_text=mismatch)
            assert path.read_bytes() == b"damaged"
            assert not (out / "inputs.jsonl").exists()
            path.unlink()
            (root / name).rename(path)
        if synthetic:
            shutil.copytree(cache, default)
        invoke(scope, out, "--offline", *options)
        invoke(scope, default, *options)
        assert snapshot(out) == snapshot(default)
        for name, digest in before.items():
            assert sha256((cache / name).read_bytes()).digest() == digest
        print(f"{scope}: missing and damaged files rejected, identical outputs, sources unchanged")


if __name__ == "__main__":
    if not __debug__:
        sys.exit("Enable Python assertions: unset PYTHONOPTIMIZE")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", required=True, type=Path, help="parent of parquets and chartqa")
    parser.add_argument("--fonts", required=True, type=Path)
    args = parser.parse_args()
    sample = json.loads((HERE / "public/sample.json").read_bytes())
    with patch("urllib.request.urlopen", side_effect=AssertionError("Unexpected download")):
        from stress.prepare import FONTS

        check("public", args.cache / "parquets", [p["file"] for p in sample["parquets"].values()])
        check("chart", args.cache / "chartqa", ["test.parquet"])
        for scope in ("stress", "holdout"):
            check(scope, args.fonts, [Path(key).name for key, _ in FONTS.values()])
