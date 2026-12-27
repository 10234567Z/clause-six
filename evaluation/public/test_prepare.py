from collections import defaultdict
from hashlib import sha256
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from evaluation.public import prepare


class PreparationTests(unittest.TestCase):
    def test_private_directories(self):
        self.assertEqual(prepare.CHECKOUT, Path(__file__).resolve().parents[2])
        with TemporaryDirectory() as tmp, patch.object(prepare, "urlopen", side_effect=AssertionError):
            root = Path(tmp)
            link = root / "link"
            link.symlink_to(prepare.CHECKOUT, target_is_directory=True)
            for path in (Path("relative"), prepare.CHECKOUT, link, link / "missing" / "child"):
                with self.subTest(path=path):
                    with self.assertRaisesRegex(ValueError, "--out.*outside"):
                        prepare.prepare(path, root / "cache")
                    with self.assertRaisesRegex(ValueError, "--cache.*outside"):
                        prepare.prepare(root / "output", path)
            self.assertEqual(list(root.iterdir()), [link])

    def test_second_cache_link_checked_before_first_download(self):
        filename = json.loads(prepare.SAMPLE.read_bytes())["parquets"]["number"]["file"]
        with TemporaryDirectory() as tmp, patch.object(prepare, "urlopen", side_effect=AssertionError):
            root = Path(tmp)
            (root / filename).symlink_to(prepare.CHECKOUT / filename)
            with self.assertRaisesRegex(ValueError, "--cache entry.*outside"):
                prepare.prepare(root / "out", root)

    def test_frozen_sample(self):
        rows = json.loads(prepare.SAMPLE.read_bytes())["labels"]
        self.assertEqual(len(rows), 72)
        self.assertEqual(len({row["sourceId"] for row in rows}), 72)
        facts = defaultdict(list)
        numbers = set()
        for i, row in enumerate(rows):
            self.assertEqual(set(row), {"id", "sourceId", "answer", "group"})
            self.assertRegex(row["group"], r"^[0-9a-f]{64}$")
            self.assertNotIn(row["sourceId"], prepare.EXCLUDED)
            if i < 52:
                self.assertEqual(row["id"], f"fact-{i:03d}")
                self.assertIn(row["answer"], {"0", "1"})
                facts[row["group"]].append(row["answer"])
            else:
                self.assertEqual(row["id"], f"number-{i - 52:03d}")
                self.assertRegex(row["answer"], r"^[0-9]{1,4}$")
                numbers.add(row["group"])
        self.assertEqual(len(facts), 26)
        self.assertTrue(all(len(pair) == 2 for pair in facts.values()))
        self.assertEqual(sum(a != b for a, b in facts.values()), 15)
        self.assertEqual(len(numbers - facts.keys()), 20)

    def test_bad_cache_fails_before_parsing(self):
        spec = json.loads(prepare.SAMPLE.read_bytes())
        with TemporaryDirectory() as tmp, patch.object(prepare, "urlopen") as fetch:
            cache = Path(tmp)
            (cache / spec["parquets"]["fact"]["file"]).write_bytes(b"corrupt")
            with self.assertRaisesRegex(ValueError, "SHA-256"):
                prepare.prepare(cache / "out", cache)
            fetch.assert_not_called()
            self.assertFalse((cache / "out").exists())

    @unittest.skipUnless(os.getenv("TABLEVQA_CACHE"), "set TABLEVQA_CACHE for offline rebuild")
    def test_rebuild(self):
        spec = json.loads(prepare.SAMPLE.read_bytes())
        with TemporaryDirectory() as tmp, patch.object(prepare, "urlopen", side_effect=AssertionError):
            out = Path(tmp) / "public"
            prepare.prepare(out, Path(os.environ["TABLEVQA_CACHE"]))
            inputs = (out / "inputs.jsonl").read_bytes()
            self.assertEqual(sha256(inputs).hexdigest(), spec["inputsSha256"])
            self.assertEqual((out / "labels.jsonl").read_bytes(), prepare.jsonl(spec["labels"]))
            self.assertEqual(len(list((out / "images").iterdir())), 46)
            for line, label in zip(inputs.splitlines(), spec["labels"], strict=True):
                row = json.loads(line)
                self.assertEqual(set(row), {"id", "image", "task", "sha256", "question"})
                self.assertEqual(row["id"], label["id"])
                self.assertEqual(row["sha256"], label["group"])
                self.assertEqual(sha256((out / row["image"]).read_bytes()).hexdigest(), row["sha256"])
