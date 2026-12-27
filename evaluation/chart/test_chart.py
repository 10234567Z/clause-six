from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from evaluation.chart import prepare


class ChartPreparationTests(unittest.TestCase):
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

    def test_cache_file_link_into_checkout(self):
        with TemporaryDirectory() as tmp, patch.object(prepare, "urlopen", side_effect=AssertionError):
            root = Path(tmp)
            (root / "test.parquet").symlink_to(prepare.CHECKOUT / "test.parquet")
            with self.assertRaisesRegex(ValueError, "--cache entry.*outside"):
                prepare.prepare(root / "out", root)

    def test_external_link_reaches_checksum_check(self):
        with TemporaryDirectory() as tmp, patch.object(prepare, "urlopen", side_effect=AssertionError):
            root = Path(tmp)
            (root / "cache").symlink_to(root, target_is_directory=True)
            (root / "test.parquet").write_bytes(b"corrupt")
            with self.assertRaisesRegex(ValueError, "Parquet changed"):
                prepare.prepare(root / "out", root / "cache")
            self.assertFalse((root / "out").exists())
