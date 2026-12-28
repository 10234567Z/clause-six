"""End-to-end check on two locally typeset cards. Calls the real JSONL CLI."""
import json
import math
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

SCORES = ("token_margins", "token_logprobs")


def card(path, label, value):
    from PIL import Image, ImageDraw, ImageFont

    page = Image.new("RGB", (320, 320), "white")
    draw = ImageDraw.Draw(page)
    draw.rectangle((8, 8, 312, 312), outline="black", width=2)
    for text, y, size in [(label, 90, 31), (value, 190, 67)]:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", size)
        draw.text((160, y), text, fill="black", anchor="mm", font=font)
    page.save(path)


def check_reply(reply, request, value, cached):
    tag = f"Response {request['id']}"
    if reply.get("id") != request["id"] or "error" in reply:
        raise SystemExit(f"{tag}: unexpected id or worker error")
    text = reply.get("text")
    if not isinstance(text, str) or text.strip().casefold() != value.casefold():
        raise SystemExit(f"{tag}: expected {value!r}, got {text!r}")
    if reply.get("prefix_cached") is not cached:
        raise SystemExit(f"{tag}: expected prefix_cached={cached}")
    # EOS is excluded from tokens. At the limit we never observed EOS.
    count = reply.get("tokens")
    if (type(count) is not int or not 0 < count < request["max_tokens"]
            or reply.get("truncated", False) is not False):
        raise SystemExit(f"{tag}: invalid token count or possible truncation")
    for name in SCORES:
        scores = reply.get(name)
        if not isinstance(scores, list) or len(scores) != count:
            raise SystemExit(f"{tag}: expected {count} entries in {name}")
        if not all(type(x) in (int, float) and math.isfinite(x) for x in scores):
            raise SystemExit(f"{tag}: invalid or non-finite {name}")
    gaps, logprobs = reply["token_margins"], reply["token_logprobs"]
    if (min(gaps) < 0 or max(logprobs) > 0 or reply.get("min_margin") != min(gaps)
            or reply.get("mean_logprob") != sum(logprobs) / count):
        raise SystemExit(f"{tag}: inconsistent token scores")


def check_repeat(first, repeat):
    if first["text"] != repeat["text"] or first["tokens"] != repeat["tokens"]:
        raise SystemExit("Repeated inference differed in text or token count")
    differences = {}
    for name in SCORES:
        delta = max(abs(a - b) for a, b in zip(first[name], repeat[name], strict=True))
        if not math.isfinite(delta):
            raise SystemExit(f"Non-finite repeated {name} difference")
        differences[name] = delta
    identical = not any(differences.values())
    report = dict(event="smoke_repeat", scores_identical=identical,
                  max_abs_diff=differences,
                  prefix_cached=[first["prefix_cached"], repeat["prefix_cached"]])
    print(json.dumps(report), file=sys.stderr, flush=True)
    if not identical:
        raise SystemExit("Repeated inference differed in token scores")


def main():
    # Some archive extractors discard executable permission bits.
    with TemporaryDirectory() as tmp, subprocess.Popen(
        ["sh", Path(__file__).resolve().with_name("run.sh")],
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
    ) as proc:
        room = ("ROOM NUMBER", "482", "What is the room number? Answer with the value only.")
        tests = [room, ("ROOM NUMBER", "482", "Read the number."), room,
                 ("EVENT CODE", "LIME", "What is the event code? Answer with the value only.")]
        results = []
        for i, (label, value, prompt) in enumerate(tests):
            path = Path(tmp) / ("other.png" if i == 1 else "page.png")
            card(path, label, value)
            request = dict(id=str(i), image=str(path), prompt=prompt, max_tokens=8, confidence=True)
            print(json.dumps(request), file=proc.stdin, flush=True)
            reply = json.loads(proc.stdout.readline())
            print(json.dumps(reply), flush=True)
            check_reply(reply, request, value, i in (1, 2))
            results.append(reply)
        check_repeat(results[0], results[2])
        proc.stdin.close()
        if proc.wait() != 0:
            raise SystemExit("Reader exited unsuccessfully")


if __name__ == "__main__":
    main()
