"""End-to-end check on two locally typeset cards. Calls the real JSONL CLI."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFont


def card(path, label, value):
    page = Image.new("RGB", (320, 320), "white")
    draw = ImageDraw.Draw(page)
    draw.rectangle((8, 8, 312, 312), outline="black", width=2)
    for text, y, size in [(label, 90, 31), (value, 190, 67)]:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", size)
        draw.text((160, y), text, fill="black", anchor="mm", font=font)
    page.save(path)


def main():
    with TemporaryDirectory() as tmp, subprocess.Popen(
        [Path(__file__).resolve().with_name("run.sh")],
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
            results.append(reply.get("text"))
            if reply["id"] != str(i) or value not in reply.get("text", ""):
                raise SystemExit(f"Expected {value} in response {i}")
            if reply["prefix_cached"] != (i in (1, 2)):
                raise SystemExit("Incorrect prefix cache hit/miss")
            if len(reply["token_margins"]) != reply["tokens"] or len(reply["token_logprobs"]) != reply["tokens"]:
                raise SystemExit("Unexpected confidence lengths")
        if results[0] != results[2]:
            raise SystemExit("Repeated inference differed")


if __name__ == "__main__":
    main()
