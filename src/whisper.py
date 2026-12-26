"""One local dictation, 16 kHz PCM on stdin, JSON result on stdout."""
import os
import sys
import json
from pathlib import Path

sys.path.insert(0, sys.argv[1])
os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
from faster_whisper import WhisperModel
import numpy as np

home = Path.home()
cached = home / ".cache/huggingface/hub/models--Systran--faster-whisper-small"
path = Path(os.environ.get("MEETING_WHISPER_MODEL") or cached / "snapshots" / (cached / "refs/main").read_text().strip())
if not all((path / f).is_file() for f in ("model.bin", "tokenizer.json", "config.json")):
    raise FileNotFoundError("Missing local model")
model = WhisperModel(str(path), device="cpu", compute_type="int8", cpu_threads=min(4,os.cpu_count() or 2),local_files_only=True)
audio = np.frombuffer(sys.stdin.buffer.read(), dtype="<i2").astype(np.float32) / 32768
result = ""
if len(audio) >= 2400 and np.abs(audio).max() >= 0.003:
    segments, _ = model.transcribe(audio, language="ar", beam_size=3, task="transcribe",
        vad_filter=True, vad_parameters=dict(min_silence_duration_ms=650,speech_pad_ms=350),
        condition_on_previous_text=False)
    result = " ".join(seg.text.strip() for seg in segments).strip()
print(json.dumps({"final":result},ensure_ascii=True),flush=True)

