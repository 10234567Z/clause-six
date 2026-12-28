"""Offline checks for smoke.py; no Pillow or model needed."""
from contextlib import redirect_stderr, redirect_stdout
import io
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import smoke


class SmokeTest(unittest.TestCase):
    def setUp(self):
        self.request = dict(id="0", max_tokens=8)
        self.reply = dict(id="0", text="482", tokens=2, prefix_cached=False,
                          token_margins=[2., 3.], token_logprobs=[-.25, -.125],
                          min_margin=2., mean_logprob=-.1875)

    def test_whole_answer(self):
        for value, text in [("482", " 482\n"), ("LIME", "lime")]:
            smoke.check_reply(dict(self.reply, text=text), self.request, value, False)
        for value, text in [("482", "1482"), ("LIME", "SLIME"), ("482", "482 5")]:
            with self.subTest(text=text), self.assertRaises(SystemExit):
                smoke.check_reply(dict(self.reply, text=text), self.request, value, False)

    def test_invalid_response(self):
        for change in [dict(truncated=True), dict(prefix_cached=True), dict(prefix_cached=0),
                       dict(min_margin=3.), dict(mean_logprob=-.125),
                       dict(token_margins=[-1., 1.], min_margin=-1.),
                       dict(token_margins=[1.]), dict(token_logprobs=[0., float("nan")]),
                       dict(token_margins=[float("inf"), 1.])]:
            with self.subTest(change=change), self.assertRaises(SystemExit):
                smoke.check_reply(dict(self.reply, **change), self.request, "482", False)
        with self.assertRaisesRegex(SystemExit, "truncation"):
            smoke.check_reply(self.reply, dict(self.request, max_tokens=2), "482", False)

    def test_repeat(self):
        repeat = dict(self.reply, prefix_cached=True)
        with redirect_stderr(io.StringIO()) as log:
            smoke.check_repeat(self.reply, repeat)
        report = json.loads(log.getvalue())
        self.assertEqual(report["prefix_cached"], [False, True])
        self.assertTrue(report["scores_identical"])
        for name in smoke.SCORES:
            repeat = dict(self.reply, prefix_cached=True)
            repeat[name] = [self.reply[name][0], self.reply[name][1] + .5]
            with redirect_stderr(io.StringIO()) as log, self.assertRaises(SystemExit):
                smoke.check_repeat(self.reply, repeat)
            self.assertEqual(json.loads(log.getvalue())["max_abs_diff"][name], .5)
        with self.assertRaisesRegex(SystemExit, "Non-finite"):
            smoke.check_repeat(dict(self.reply, token_margins=[1e308, 0.]),
                               dict(repeat, token_margins=[-1e308, 0.]))

    def test_extracted_worker_needs_only_read_access(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            script = root / "run.sh"
            replies = [
                dict(self.reply, id=str(i), text=text, prefix_cached=i in (1, 2))
                for i, text in enumerate(["482", "482", "482", "LIME"])
            ]
            script.write_text("".join(f"read -r q || exit 3\necho '{json.dumps(row)}'\n"
                                      for row in replies))
            script.chmod(0o600)
            with patch.object(smoke, "__file__", str(root / "smoke.py")), \
                    patch.object(smoke, "card"), redirect_stdout(io.StringIO()) as output, \
                    redirect_stderr(io.StringIO()):
                smoke.main()
                self.assertEqual([json.loads(line) for line in output.getvalue().splitlines()], replies)
                script.write_text(script.read_text() + "exit 1\n")
                with self.assertRaisesRegex(SystemExit, "exited unsuccessfully"):
                    smoke.main()


if __name__ == "__main__":
    unittest.main()
