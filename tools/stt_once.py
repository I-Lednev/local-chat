#!/usr/bin/env python3
import os
import sys
import wave

os.environ.setdefault("HF_HOME", "/opt/cleanlink/data/hf-cache")
os.environ.setdefault("HF_HUB_CACHE", "/opt/cleanlink/data/hf-cache/hub")

import numpy as np
from faster_whisper import WhisperModel


def main():
    if len(sys.argv) < 2:
        return 1
    path = sys.argv[1]
    model_name = sys.argv[2] if len(sys.argv) > 2 else "base"
    with wave.open(path, "rb") as w:
        raw = w.readframes(w.getnframes())
    audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    model = WhisperModel(model_name, device="cpu", compute_type="int8", cpu_threads=2)
    segments, _ = model.transcribe(audio, language="ru", vad_filter=True, beam_size=1)
    print(" ".join(s.text.strip() for s in segments))
    return 0


if __name__ == "__main__":
    sys.exit(main())
