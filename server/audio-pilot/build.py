"""Build a bounded snapshot from catalog metadata. No audio is saved."""
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import urllib.request
from urllib.parse import urlsplit

for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
    os.environ[key] = "1"

import av
import numpy as np
import onnxruntime as ort
from ai_edge_litert.interpreter import Interpreter
from scipy.signal import resample_poly


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        raise ValueError("unexpected redirect")


def fetch(url):
    parsed = urlsplit(url)
    if parsed.scheme != "https" or parsed.netloc != "aac.saavncdn.com":
        raise ValueError("untrusted stream")
    maximum = 10 * 1024 * 1024
    with urllib.request.build_opener(NoRedirect).open(url, timeout=15) as response:
        data = response.read(maximum + 1)
    if len(data) > maximum:
        raise ValueError("oversize stream")
    return data


def weights(path, digest):
    with open(path, "rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != digest:
            raise ValueError("unexpected model digest")
    return str(path)


def unit(x):
    norm = np.linalg.norm(x)
    if not np.isfinite(norm) or norm < 1e-8:
        raise ValueError("invalid embedding")
    return x / norm


class Encoder:
    def __init__(self, root):
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = opts.inter_op_num_threads = 1
        self.clap = ort.InferenceSession(weights(root / "audio.onnx",
            "021dd4fb962b4ed20cc3a6730b09e0ccf9f9c49931047032118a3b64828513a6"), opts)
        self.yam = Interpreter(model_path=weights(root / "official.tflite",
            "141fba1cdaae842c816f28edc4937e8b4f0af4c8df21862ccc6b52dc567993c3"), num_threads=1)
        self.index = self.yam.get_input_details()[0]["index"]
        self.output = self.yam.get_output_details()[1]["index"]
        self.yam.resize_tensor_input(self.index, [160000])
        self.yam.allocate_tensors()
        # CLAP's 64 area-normalized Slaney filters from 50 Hz to 14 kHz.
        mel = np.linspace(.75, 15 + np.log(14) * 27 / np.log(6.4), 66)
        hz = np.where(mel < 15, mel * 200 / 3, 1000 * np.exp((mel - 15) * np.log(6.4) / 27))
        ramp = hz[:, None] - np.linspace(0, 24000, 513)
        diff = np.diff(hz)[:, None]
        triangles = np.maximum(0, np.minimum(-ramp[:-2] / diff[:-1], ramp[2:] / diff[1:]))
        self.bank = (triangles * 2 / (hz[2:] - hz[:-2])[:, None]).T
        self.window = np.hanning(1025)[:-1]

    def clip(self, x):
        if len(x) != 480000 or not np.isfinite(x).all() or np.max(np.abs(x)) < .001:
            raise ValueError("invalid audio")
        frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, 512, mode="reflect"), 1024)[::480]
        power = np.abs(np.fft.rfft(frames * self.window, axis=1)) ** 2
        features = (10 * np.log10(np.maximum(1e-10, power @ self.bank))).astype("f")
        clap = self.clap.run(None, {"input_features": features[None, None]})[0][0]
        self.yam.set_tensor(self.index, resample_poly(x, 1, 3))
        self.yam.invoke()
        return clap, self.yam.get_tensor(self.output).mean(0)

    def song(self, row):
        clips = []
        with av.open(io.BytesIO(fetch(row["url"])), format="mp4",
                     options={"enable_drefs": "0", "use_absolute_path": "0"}) as container:
            stream = container.streams.audio[0]
            stream.codec_context.thread_count = 1
            duration = float(stream.duration * stream.time_base)
            if not 12 <= duration <= 1200 or abs(duration - float(row["duration"])) > 8:
                raise ValueError("duration mismatch")
            for fraction in (.18, .50, .82):
                start = min(duration - 10.5, max(0, duration * fraction - 5))
                container.seek(int(start / stream.time_base), stream=stream)
                convert = av.AudioResampler(format="fltp", layout="mono", rate=48000)
                parts, size = [], 0
                for frame in container.decode(stream):
                    if frame.time < start:
                        continue
                    for block in convert.resample(frame):
                        parts.append(block.to_ndarray()[0])
                        size += block.samples
                    if size >= 480000:
                        break
                clips.append(self.clip(np.concatenate(parts)[:480000]))
        return unit(np.concatenate([unit(np.mean(group, axis=0)) for group in zip(*clips)]))


def neighbors(rows, vectors):
    matrix = np.stack(vectors)
    scores = np.clip(matrix @ matrix.T, -1, 1)
    result = {}
    for i, row in enumerate(rows):
        same = [j for j in np.argsort(-scores[i], kind="stable")
                if i != j and row["language"] != "unknown" and row["language"] == rows[j]["language"] and scores[i, j] >= .80]
        if same:
            result[row["id"]] = [[rows[j]["id"], round(float(scores[i, j]), 6)] for j in same[:30]]
    return {"version": 1, "songs": result}


def build(source, models, output):
    rows = json.loads(source.read_text())
    if not 2 <= len(rows) <= 1000 or len({r["id"] for r in rows}) != len(rows):
        raise ValueError("expected 2 to 1000 unique songs")
    encoder = Encoder(models)
    valid, vectors = [], []
    for row in rows:
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", row["id"]) or not row["language"]:
            raise ValueError("invalid catalog record")
        try:
            vector = encoder.song(row)
        except Exception as error:
            print("Skipped", row["id"], type(error).__name__, file=sys.stderr)
            continue
        valid.append(row)
        vectors.append(vector)
    if len(valid) < max(2, .8 * len(rows)):
        raise ValueError("insufficient coverage")
    snapshot = neighbors(valid, vectors)
    if not snapshot["songs"]:
        raise ValueError("no close neighbors")
    temp = output.with_suffix(".partial")
    temp.write_text(json.dumps(snapshot, separators=(",", ":")))
    temp.replace(output)
    print(f"{len(valid)}/{len(rows)} encoded, {len(snapshot['songs'])} seeds with neighbors")


if __name__ == "__main__":
    build(*map(Path, sys.argv[1:]))
