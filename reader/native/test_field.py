"""Offline field adapter tests; no model files or inference."""
from contextlib import redirect_stderr, redirect_stdout
import hashlib
import io
import json
import os
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch
import zlib

from PIL import Image
from PIL.PngImagePlugin import putchunk

import field


class FieldTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.path = Path(directory.name).resolve() / "private.crop"
        self.queries = [dict(prompt="first π", max_tokens=7), dict(prompt="second", max_tokens=9)]
        self.request = dict(image=str(self.path), queries=self.queries)
        self.verify = self.enterContext(patch("field.subprocess.run"))
        self.reader = self.enterContext(patch("field.reader.Reader"))
        self.log = self.enterContext(patch("field.reader.log_environment"))

    def invoke(self, raw=None):
        if raw is None:
            raw = json.dumps(self.request, ensure_ascii=False).encode()
        out, err = io.StringIO(), io.StringIO()
        with patch("sys.stdin", io.TextIOWrapper(io.BytesIO(raw))), \
                redirect_stdout(out), redirect_stderr(err):
            status = field.main()
        return status, out.getvalue(), err.getvalue()

    def reject(self, raw=None):
        status, out, err = self.invoke(raw)
        self.assertNotEqual(status, 0)
        self.assertEqual(out, "")
        self.assertEqual(len(err.splitlines()), 1)
        for sensitive in ("private", str(self.path), "first", "second", "0-0"):
            self.assertNotIn(sensitive, err)

    def test_invalid_input_before_verification(self):
        for raw in (b"\xff", b"{}{}", b"null", b"[]", b" " * 131073 + b"{}"):
            self.reject(raw)
        for change in (dict(image="relative"), dict(queries=self.queries[:1]),
                       dict(queries=[self.queries[0], dict(prompt="x", max_tokens=True)])):
            self.reject(json.dumps(self.request | change).encode())
        self.reject()  # absent
        self.path.symlink_to(Path(__file__).resolve())
        self.reject()
        self.path.unlink()
        os.mkfifo(self.path)
        self.reject()
        self.path.unlink()
        with self.path.open("wb") as stream:
            self.reject()
            stream.truncate(field.MAX_BYTES + 1)
            self.reject()
        self.verify.assert_not_called()
        self.reader.assert_not_called()

    def test_format_size_and_decode(self):
        image = Image.new("RGB", (32, 32))
        image.save(self.path, "GIF")
        self.reject()
        image.save(self.path, "PNG", save_all=True,
                   append_images=[Image.new("RGB", image.size, "red")])
        self.reject()
        Image.new("1", (5000, 4001)).save(self.path, "PNG")
        self.reject()
        image.save(self.path, "JPEG")
        self.path.write_bytes(self.path.read_bytes()[:-5])
        self.reject()
        self.verify.assert_not_called()
        self.reader.assert_not_called()

    def test_opacity(self):
        for fmt, mode in (("JPEG", "RGB"), ("PNG", "RGBA"), ("WEBP", "RGBA"), ("PNG", "LA")):
            with self.subTest(fmt=fmt, mode=mode):
                image = Image.new(mode, (3, 2), "white")
                image.save(self.path, fmt)
                self.assertEqual(field.snapshot(self.path), self.path.read_bytes())
                if "A" in mode:
                    image.putalpha(254)
                    image.save(self.path, fmt)
                    self.reject()
        palette = Image.new("P", (2, 2))
        palette.putpalette([0, 0, 0, 255, 255, 255])
        palette.save(self.path, "PNG", transparency=b"\xff\x00")
        self.assertEqual(field.snapshot(self.path), self.path.read_bytes())
        palette.putpixel((1, 1), 1)
        for transparency in (1, b"\xff\x80"):
            palette.save(self.path, "PNG", transparency=transparency)
            self.reject()
        self.verify.assert_not_called()

    def test_cache_failure(self):
        Image.new("RGB", (2, 2)).save(self.path, "PNG")
        self.verify.side_effect = subprocess.CalledProcessError(1, "private")
        self.reject()
        self.verify.assert_called_once()
        self.reader.assert_not_called()

    def write_png(self, depth, color_type, pixel, key=None):
        with self.path.open("wb") as stream:
            stream.write(b"\x89PNG\r\n\x1a\n")
            putchunk(stream, b"IHDR", struct.pack(">IIBBBBB", 1, 1, depth, color_type, 0, 0, 0))
            if key is not None:
                putchunk(stream, b"tRNS", key)
            putchunk(stream, b"IDAT", zlib.compress(b"\0" + pixel))
            putchunk(stream, b"IEND", b"")

    def test_grayscale_color_key(self):
        for depth, pixel, key in [(1, b"\x80", 1), (2, b"\x40", 1),
                                  (4, b"\x10", 1), (8, b"\x01", 1)]:
            self.write_png(depth, 0, pixel, struct.pack(">H", key))
            self.reject()
            self.write_png(depth, 0, pixel, struct.pack(">H", 0))
            self.assertEqual(field.snapshot(self.path), self.path.read_bytes())
        self.verify.assert_not_called()

    def test_16bit_images_need_explicit_conversion(self):
        self.write_png(16, 0, b"\x11\x80")
        self.reject()
        for color_type, color in [(4, bytes(range(2))), (6, bytes(range(6)))]:
            self.write_png(16, color_type, color + b"\xff\xfe")
            self.reject()
            self.write_png(16, color_type, color + b"\xff\xff")
            self.reject()
        key = bytes(range(6))
        self.write_png(16, 2, key, key)
        self.reject()
        self.verify.assert_not_called()

    def test_second_read_failure_does_not_leak_first(self):
        Image.new("RGB", (2, 2)).save(self.path, "PNG")
        self.reader.return_value.read.side_effect = [dict(text="private"), ValueError("private")]
        self.reject()

    def test_one_verified_snapshot_two_native_reads(self):
        Image.new("RGB", (3, 2), "blue").save(self.path, "PNG")
        data = self.path.read_bytes()
        self.verify.side_effect = lambda *a, **kw: self.path.write_bytes(b"replaced")
        model = self.reader.return_value
        model.last_image = bytes(range(32))
        answers = [dict(text="private", tokens=1, token_margins=[0.5], token_logprobs=[-0.1],
                        min_margin=0.5, mean_logprob=-0.1, prefix_cached=cached)
                   for cached in (False, True)]
        model.read.side_effect = answers
        with patch("field.time.monotonic", side_effect=[1, 2.1234, 3, 3.5559]):
            status, out, err = self.invoke()
        self.assertEqual((status, err), (0, ""))
        self.verify.assert_called_once_with(
            [sys.executable, "-B", "reader/native/fetch.py", "--offline"], check=True,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        self.reader.assert_called_once_with(field.fetch.DEFAULT, resize=0)
        self.log.assert_called_once_with(model.w)
        self.assertEqual(model.read.call_count, 2)
        for call, query in zip(model.read.call_args_list, self.queries):
            stream, prompt, limit = call.args
            self.assertIsInstance(stream, io.BytesIO)
            self.assertEqual(stream.read(), data)
            self.assertEqual(dict(prompt=prompt, max_tokens=limit), query)
            self.assertEqual(call.kwargs, {"confidence": True})
        self.assertEqual(json.loads(out), dict(
            revision=field.fetch.REV, imageSha256=hashlib.sha256(data).hexdigest(),
            rgbSha256=model.last_image.hex(),
            reads=[dict(answers[0], id="0-0", seconds=1.123),
                   dict(answers[1], id="0-1", seconds=0.556)]))


if __name__ == "__main__":
    unittest.main()
