"""One private crop, two native reads, and no network access."""
import hashlib
import io
import json
import os
import stat
import subprocess
import sys
import time
import warnings

import numpy as np
from PIL import Image, ImageOps

import fetch
import reader


MAX_BYTES = 32 * 1024 * 1024
FORMATS = ("PNG", "JPEG", "WEBP")


def parse_request(raw):
    request = json.loads(raw.decode("utf-8"))
    if not isinstance(request, dict) or request.keys() != {"image", "queries"}:
        raise ValueError
    path, queries = request["image"], request["queries"]
    if not isinstance(path, str) or not os.path.isabs(path):
        raise ValueError
    if not isinstance(queries, list) or len(queries) != 2:
        raise ValueError
    for query in queries:
        if not isinstance(query, dict) or query.keys() != {"prompt", "max_tokens"}:
            raise ValueError
        prompt, limit = query["prompt"], query["max_tokens"]
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 8192:
            raise ValueError
        if type(limit) is not int or not 1 <= limit <= 256:
            raise ValueError
    return path, queries


def check_opacity(page, data):
    if not page.has_transparency_data:
        return
    if page.format == "PNG" and page.mode == "L":
        # PNG tRNS uses the original sample depth. Pillow expands 2/4-bit grayscale to L.
        depth = data[24]  # IHDR bit depth
        key = page.info["transparency"]
        if depth in (2, 4):
            key *= 255 // ((1 << depth) - 1)
        if np.any(np.asarray(page) == key):
            raise ValueError
    elif page.convert("RGBA").getchannel("A").getextrema() != (255, 255):
        raise ValueError


def snapshot(path):
    # Check the opened descriptor, so replacing the path cannot bypass validation.
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_NOCTTY
    with os.fdopen(os.open(path, flags), "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= MAX_BYTES:
            raise ValueError
        data = stream.read(MAX_BYTES + 1)
        if len(data) != info.st_size:
            raise ValueError
    with Image.open(io.BytesIO(data), formats=FORMATS) as src:
        if (src.format not in FORMATS or getattr(src, "n_frames", 1) != 1
                or src.width * src.height > 20_000_000):
            raise ValueError
        # Check IHDR before an 8-bit conversion can clip grayscale values to
        # white or discard the low byte of a 16-bit alpha channel.
        if src.format == "PNG" and (data[12:16] != b"IHDR" or data[24] > 8):
            raise ValueError
        src.verify()
    # verify() does not decode the pixels. Exercise the native orientation and
    # conversion path and check used alpha values before RGB drops transparency.
    with Image.open(io.BytesIO(data), formats=FORMATS) as src:
        src.load()
        check_opacity(src, data)
        ImageOps.exif_transpose(src).convert("RGB")
    return data


def run(data, queries):
    model = reader.Reader(fetch.DEFAULT, resize=0)
    reader.log_environment(model.w)
    reads = []
    for i, query in enumerate(queries):
        start = time.monotonic()
        answer = model.read(io.BytesIO(data), query["prompt"], query["max_tokens"],
                            confidence=True)
        reads.append(dict(id=f"0-{i}", **answer, seconds=round(time.monotonic() - start, 3)))
    return dict(revision=fetch.REV, imageSha256=hashlib.sha256(data).hexdigest(),
                rgbSha256=model.last_image.hex(), reads=reads)


def main():
    # Neither decoder warnings nor subprocess errors should expose private input.
    error = "Invalid field request."
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            raw = sys.stdin.buffer.read(131073)
            if len(raw) > 131072:
                raise ValueError
            path, queries = parse_request(raw)
            error = "Check the crop: opaque still JPEG, WebP or ≤8-bit PNG, ≤20 MP and ≤32 MiB."
            data = snapshot(path)
            error = "Offline model verification failed."
            subprocess.run([sys.executable, "-B", "reader/native/fetch.py", "--offline"],
                           check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            error = "Native crop read failed."
            output = json.dumps(run(data, queries), allow_nan=False)
    except Exception:
        print(error, file=sys.stderr)
        return 1
    print(output)
    return 0


if __name__ == "__main__":
    sys.exit(main())
