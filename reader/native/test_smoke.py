"""Offline checks for smoke.py; no Pillow or model needed."""
from contextlib import redirect_stderr
import io
import json
import unittest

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


if __name__ == "__main__":
    unittest.main()
