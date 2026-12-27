"""Fetch static data only. Never import or run files from the model repo."""
import argparse
import fcntl
import hashlib
import json
from pathlib import Path
import subprocess

REV = "9e18547c423aee9832f3c183c054848e1b052dc0"
BASE = f"https://huggingface.co/marutichintan/Patram1.5-7B-mlx-4bit/resolve/{REV}"
MANIFEST = "c5624599f3acb1b4be5e4ead19c7d93746507d1ec91723233077348a7a017af0"
SHARDS = [f"model-0000{i}-of-00003.safetensors" for i in range(1, 4)]
DEFAULT = Path.home() / ".cache/clause-six-model"


def fetch(path, digest, offline):
    source = path
    if not path.exists() and not offline:
        source = path.with_suffix(path.suffix + ".part")
        subprocess.run(["curl", "-fsSL", "--retry", "5", "-C", "-", "-o",
                        source, f"{BASE}/{path.name}"], check=True)
    with source.open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != digest:
            raise ValueError(f"SHA-256 mismatch for {source}; inspect and remove before retrying")
    if source != path:
        source.replace(path)
    print(digest, path.name, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, default=DEFAULT)
    parser.add_argument("--offline", action="store_true")
    args = parser.parse_args()
    root = args.model
    root.mkdir(exist_ok=True, parents=True, mode=0o700)
    with (root / ".fetch.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        manifest = root / "artifact-sha256.json"
        fetch(manifest, MANIFEST, args.offline)
        hashes = json.loads(manifest.read_text())
        for name in ["LICENSE", "NOTICE", "config.json", "processor_config.json",
                     "preprocessor_config.json", "generation_config.json", "tokenizer.json", *SHARDS]:
            fetch(root / name, hashes[name], args.offline)
