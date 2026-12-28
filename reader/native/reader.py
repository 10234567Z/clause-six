"""Single-image, single-crop Patram 1.5 CPU reader for the pinned MLX release."""
import argparse
import ctypes
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import math
import mmap
import os
from pathlib import Path
import platform
import sys
import time

import numpy as np
import PIL
from PIL import Image, ImageOps
import tokenizers
from tokenizers import Tokenizer

from fetch import DEFAULT, SHARDS


def bf16(x):
    return (x.astype(np.uint32) << 16).view(np.float32)


class Weights:
    def __init__(self, root):
        self.data = {}
        for name, size in zip(SHARDS, [1504522537, 1508633195, 1534851715]):
            with (root / name).open("rb") as f:
                if os.fstat(f.fileno()).st_size != size:
                    raise ValueError(f"Incomplete {name}; run fetch.py")
                view = mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ)
                length = int.from_bytes(f.read(8), "little")
                tensors = json.loads(f.read(length))
                tensors.pop("__metadata__", None)
                for key, info in tensors.items():
                    dtype = {"BF16": "<u2", "U32": "<u4"}[info["dtype"]]
                    start, end = info["data_offsets"]
                    a = np.ndarray(info["shape"], dtype, view, 8 + length + start)
                    if a.nbytes != end - start:
                        raise ValueError(f"Bad tensor {key}")
                    self.data[key] = a
        self.threads = int(os.environ["OPENBLAS_NUM_THREADS"])
        self.pool = ThreadPoolExecutor(self.threads)
        self.affine_path = Path(os.environ["PYTHONPATH"]) / "affine.so"
        self.kernel = ctypes.CDLL(str(self.affine_path)).affine
        self.kernel.argtypes = [ctypes.c_void_p] * 5 + [ctypes.c_int] * 3
        self.kernel.restype = None
        self.scratch = np.empty(4096 * 11008, np.float32)

    def array(self, key):
        return bf16(self.data["model." + key])

    def apply(self, p, out, x=None, start=0):
        w, s, b = [self.data[p + suffix][start:] for suffix in (".weight", ".scales", ".biases")]
        rows, groups = s.shape
        n = len(out)
        if (n > rows or b.shape != s.shape or w.shape != (rows, groups*8)
                or (w.itemsize, s.itemsize, b.itemsize) != (4, 2, 2)
                or out.dtype != np.float32 or not out.flags.c_contiguous
                or out.size != (n if x is not None else n*groups*64)):
            raise ValueError(f"Invalid affine dimensions for {p}")
        if x is not None:
            x = np.ascontiguousarray(x, np.float32)
            if x.size != groups * 64:
                raise ValueError("Invalid dot product length")
        args = (w.ctypes.data, s.ctypes.data, b.ctypes.data,
                None if x is None else x.ctypes.data, out.ctypes.data, groups)
        step = math.ceil(n / self.threads)
        if n < 512:
            self.kernel(*args, 0, n)
        else:
            jobs = [self.pool.submit(self.kernel, *args, i, min(n, i+step))
                    for i in range(0, n, step)]
            for job in jobs:
                job.result()

    def linear(self, x, key):
        p = "model." + key if key != "lm_head" else key
        w = self.data[p + ".weight"]
        if w.dtype == np.uint16:
            y = x @ bf16(w).T
        else:
            y = np.empty((len(x), len(w)), np.float32)
            if len(x) == 1:
                self.apply(p, y[0], x)
            else:
                cols = x.shape[1]
                step = self.scratch.size // cols
                for i in range(0, len(w), step):
                    rows = min(step, len(w)-i)
                    block = self.scratch[:rows*cols].reshape(rows, cols)
                    self.apply(p, block, start=i)
                    np.matmul(x, block.T, out=y[:, i:i+rows])
        if p + ".bias" in self.data:
            y += bf16(self.data[p + ".bias"])
        return y

    def embed(self, ids):
        p = "model.language_model.embed_tokens"
        out = np.empty((len(ids), 4096), np.float32)
        for token in set(ids):
            if token >= 100278:
                row = bf16(self.data[p + ".extra_weight"][token-100278])
            else:
                row = np.empty((1, 4096), np.float32)
                self.apply(p, row, start=token)
            out[np.asarray(ids) == token] = row
        return out

    def norm(self, x, p, center=False):
        if center:
            x = x - x.mean(-1, keepdims=True)
        y = x / np.sqrt((x*x).mean(-1, keepdims=True) + 1e-6)
        y *= self.array(p + ".weight")
        if center:
            y += self.array(p + ".bias")
        return y


def attention(q, k, v, mask=None):
    score = q @ k.swapaxes(-1, -2)
    score *= q.shape[-1] ** -0.5
    if mask is not None:
        score += mask
    score -= score.max(-1, keepdims=True)
    np.exp(score, out=score)
    score /= score.sum(-1, keepdims=True)
    return score @ v


def silu(x):
    with np.errstate(over="ignore"):
        return x / (1 + np.exp(-x))


def vision(w, image):
    # One full-page tile, fixed 27x27 grid, each patch stored HWC.
    x = np.asarray(image, np.float32) / 127.5 - 1
    x = x.reshape(27, 14, 27, 14, 3).transpose(0, 2, 1, 3, 4).reshape(729, 588)
    x = w.linear(x, "vision_tower.patch_embedding")
    x += w.array("vision_tower.positional_embedding")
    saved = {}
    for i in range(25):
        p = f"vision_tower.layers.{i}."
        z = w.norm(x, p + "norm1", center=True)
        q, k, v = [w.linear(z, p + "self_attn." + kind + "_proj")
                   .reshape(729, 16, 72).transpose(1, 0, 2) for kind in "qkv"]
        z = attention(q, k, v).transpose(1, 0, 2).reshape(729, 1152)
        x += w.linear(z, p + "self_attn.o_proj")
        z = w.linear(w.norm(x, p + "norm2", center=True), p + "mlp.fc1")
        z *= 0.5 * (1 + np.tanh(math.sqrt(2/math.pi) * z * (1 + 0.044715*z*z)))
        x += w.linear(z, p + "mlp.fc2")
        if i in (18, 24):
            saved[i] = x.copy()

    # Incomplete windows on bottom and right use masked keys and a valid-only mean.
    features = np.concatenate([saved[24], saved[18]], axis=1)
    grid = np.pad(np.arange(729).reshape(27, 27), ((0, 1), (0, 1)), constant_values=-1)
    indices = grid.reshape(14, 2, 14, 2).transpose(0, 2, 1, 3).reshape(196, 4)
    valid = indices >= 0
    windows = features[indices] * valid[..., None]
    mean = windows.sum(1) / valid.sum(1, dtype=np.float32)[:, None]
    p = "adapter.pool_attn."
    q, k, v = [w.linear(inp, p + kind + "_proj").reshape(196, -1, 16, 72)
               .transpose(0, 2, 1, 3) for kind, inp in zip("qkv", [mean] + [windows.reshape(-1, 2304)]*2)]
    mask = np.where(valid[:, None, None], 0, -np.inf).astype(np.float32)
    pooled = w.linear(attention(q, k, v, mask).reshape(196, 1152), p + "o_proj")
    p = "adapter.projector."
    gated = silu(w.linear(pooled, p + "gate_proj")) * w.linear(pooled, p + "up_proj")
    return w.linear(gated, p + "down_proj")


def rope(config, capacity):
    theta = config["rope_theta"]
    yarn = config["rope_scaling"]
    dims = np.arange(64, dtype=np.float32)
    inv = theta ** (-dims/64)

    def boundary(beta):
        rotations = yarn["original_max_position_embeddings"] / (2*math.pi*yarn[beta])
        return 64 * math.log(rotations, theta)

    lo, hi = math.floor(boundary("beta_fast")), math.ceil(boundary("beta_slow"))
    ramp = np.clip((dims-lo)/(hi-lo), 0, 1)
    angles = np.arange(capacity, dtype=np.float32)[:, None, None] * inv
    scaled = angles * (1-ramp+ramp/yarn["factor"])
    factor = yarn["attention_factor"]
    return [(np.cos(angles), np.sin(angles)), (factor*np.cos(scaled), factor*np.sin(scaled))]


def rotate(x, cos, sin):
    a, b = np.split(x.reshape(-1, 32, 128), 2, axis=-1)
    return np.concatenate((a*cos-b*sin, a*sin+b*cos), axis=-1).transpose(1, 0, 2)


class Reader:
    def __init__(self, root, resize):
        self.w = Weights(root)
        self.resize = resize
        self.tokenizer = Tokenizer.from_file(str(root / "tokenizer.json"))
        config = json.loads((root / "config.json").read_text())["text_config"]
        self.visual = [100257, 100282] + [100280]*196 + [100279, 100278]
        self.visual += ([100280]*14 + [100281])*14 + [100279]
        capacity = len(self.visual) + 512
        self.trig = rope(config, capacity)
        self.scaled = set(config["rope_scaling_layers"])
        self.kv = np.empty((32, 2, 32, capacity, 128), np.float32)
        self.last_image = None

    def forward(self, x, offset, visual=False):
        # Only [:offset] is history. This call replaces [offset:end] and
        # never reads stale text beyond end, even for a shorter next prompt.
        w = self.w
        end = offset + len(x)
        if visual:
            mask = np.zeros((len(x), end), np.float32)
            mask[0, 1:] = -np.inf  # BOS alone stays causal.
        elif len(x) > 1:
            mask = np.triu(np.full((len(x), end), -np.inf, np.float32), offset+1)
        else:
            mask = None
        for i in range(32):
            p = f"language_model.layers.{i}."
            a = p + "self_attn."
            q, k, v = np.split(w.linear(x, a + "qkv_proj"), 3, axis=1)
            cs = [t[offset:end] for t in self.trig[i in self.scaled]]
            q = rotate(w.norm(q, a + "q_norm"), *cs)
            keys, values = self.kv[i, :, :, :end]
            keys[:, offset:] = rotate(w.norm(k, a + "k_norm"), *cs)
            values[:, offset:] = v.reshape(-1, 32, 128).transpose(1, 0, 2)
            z = attention(q, keys, values, mask).transpose(1, 0, 2).reshape(-1, 4096)
            x += w.norm(w.linear(z, a + "o_proj"), p + "post_attn_norm")
            up, gate = np.split(w.linear(x, p + "mlp.up_gate_proj"), 2, axis=1)
            x += w.norm(w.linear(up*silu(gate), p + "mlp.down_proj"), p + "post_mlp_norm")
        if not visual:
            logits = w.linear(w.norm(x[-1:], "language_model.norm"), "lm_head")
            if not np.isfinite(logits).all():
                raise ArithmeticError("Non-finite logits")
            return logits[0]

    def read(self, image, prompt, max_tokens=32, confidence=False):
        if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 8192:
            raise ValueError("Expected nonempty prompt up to 8192 characters")
        if type(max_tokens) is not int or not 1 <= max_tokens <= 256:
            raise ValueError("max_tokens must be an integer in 1..256")
        text = f"<|im_start|>user\n{prompt}<|im_end|>\n<|im_start|>assistant\n"
        ids = self.tokenizer.encode(text).ids
        if len(ids) + max_tokens > 512:
            raise ValueError("Prompt including template plus max_tokens exceeds 512 tokens")
        with Image.open(image) as src:
            if src.width * src.height > 20_000_000:
                raise ValueError("Image exceeds 20 megapixels")
            page = ImageOps.exif_transpose(src).convert("RGB")
            if self.resize:
                page.thumbnail((self.resize, self.resize), Image.Resampling.LANCZOS)
            page = page.resize((378, 378), Image.Resampling.BILINEAR)
        digest = hashlib.sha256(page.tobytes()).digest()
        cached = digest == self.last_image
        if not cached:
            self.last_image = None
            features = vision(self.w, page)
            x = self.w.embed(self.visual)
            x[np.asarray(self.visual) == 100280] += np.tile(features, (2, 1))
            self.forward(x, 0, visual=True)
            self.last_image = digest
        offset = len(self.visual)
        result = []
        gaps, logprobs = [], []
        for _ in range(max_tokens):
            logits = self.forward(self.w.embed(ids), offset)
            token = int(logits.argmax())
            if token in (100257, 100265):
                break
            if confidence:
                best = float(logits[token])
                gaps.append(best - float(np.partition(logits, -2)[-2]))
                logprobs.append(-math.log(np.exp(logits - best, dtype=np.float64).sum()))
            result.append(token)
            offset += len(ids)
            ids = [token]
        answer = dict(text=self.tokenizer.decode(result, skip_special_tokens=True), tokens=len(result))
        if confidence:
            answer.update(token_margins=gaps, token_logprobs=logprobs,
                          min_margin=min(gaps, default=None),
                          mean_logprob=sum(logprobs)/len(logprobs) if logprobs else None,
                          prefix_cached=cached)
        return answer


def log_environment(weights):
    cpu = digest = None
    try:
        with open("/proc/cpuinfo", encoding="utf-8", errors="replace") as info:
            for line in info:
                key, _, value = line.partition(":")
                if key.strip() == "model name" and value.strip():
                    cpu = value.strip()
                    break
    except OSError:
        pass
    try:
        digest = hashlib.sha256(weights.affine_path.read_bytes()).hexdigest()
    except OSError:
        pass
    record = dict(event="reader_environment", threads=weights.threads,
                  python=platform.python_version(), platform=platform.system(),
                  arch=platform.machine(), cpu_model=cpu, numpy=np.__version__,
                  pillow=PIL.__version__, tokenizers=tokenizers.__version__, affine_sha256=digest)
    print(json.dumps(record, separators=(",", ":")), file=sys.stderr, flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--model", type=Path, default=DEFAULT)
    parser.add_argument("--resize", type=int, default=0, help="optional input long-side cap before 378px view")
    args = parser.parse_args()
    reader = Reader(args.model, args.resize)
    log_environment(reader.w)
    for line in sys.stdin.buffer:
        request_id = None
        try:
            start = time.monotonic()
            request = json.loads(line)
            if not isinstance(request, dict) or not isinstance(request.get("id"), str):
                raise ValueError("Expected JSON object with string id")
            request_id = request["id"]
            if not isinstance(request.get("image"), str) or not Path(request["image"]).is_absolute():
                raise ValueError("Expected absolute image path")
            answer = reader.read(request["image"], request["prompt"], request.get("max_tokens", 32),
                                 request.get("confidence") is True)
            response = dict(id=request_id, **answer, seconds=round(time.monotonic()-start, 3))
        except Exception as exc:
            response = dict(id=request_id, error=str(exc))
        print(json.dumps(response), flush=True)


if __name__ == "__main__":
    main()
