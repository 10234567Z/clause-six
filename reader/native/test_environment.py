"""Worker startup logging without model weights or inference."""
from contextlib import redirect_stderr, redirect_stdout
import hashlib
import io
import json
from pathlib import Path
import unittest
from unittest.mock import patch

import reader


class EnvironmentTest(unittest.TestCase):
    def startup(self):
        out, err = io.StringIO(), io.StringIO()
        with patch.object(reader, "Reader") as worker, patch("sys.argv", ["reader.py"]), \
                patch("sys.stdin", io.TextIOWrapper(io.BytesIO())), \
                redirect_stdout(out), redirect_stderr(err):
            weights = worker.return_value.w
            weights.threads = 3
            weights.affine_path = Path(__file__)
            reader.main()
        self.assertEqual(out.getvalue(), "")
        self.assertEqual(len(err.getvalue().splitlines()), 1)
        self.assertNotIn(str(Path(__file__).resolve()), err.getvalue())
        record = json.loads(err.getvalue())
        self.assertEqual(set(record), {"event", "threads", "python", "platform", "arch",
                                       "cpu_model", "numpy", "pillow", "tokenizers", "affine_sha256"})
        self.assertEqual(record["event"], "reader_environment")
        self.assertEqual(record["threads"], 3)
        for key in ("python", "platform", "arch", "numpy", "pillow", "tokenizers"):
            self.assertTrue(record[key])
        return record

    def test_startup(self):
        info = io.StringIO("Serial : private\nmodel name\t: Test CPU\nmodel name : Second CPU\n")
        with patch("reader.open", return_value=info):
            record = self.startup()
        self.assertEqual(record["cpu_model"], "Test CPU")
        self.assertEqual(record["affine_sha256"], hashlib.sha256(Path(__file__).read_bytes()).hexdigest())

    def test_missing_metadata(self):
        with patch("reader.open", side_effect=FileNotFoundError), \
                patch.object(Path, "read_bytes", side_effect=PermissionError):
            record = self.startup()
        self.assertIsNone(record["cpu_model"])
        self.assertIsNone(record["affine_sha256"])


if __name__ == "__main__":
    unittest.main()
