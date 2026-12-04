import json, sys, subprocess, numpy as np
from faster_whisper import WhisperModel
FF = r"C:/Users/LENOVO/AppData/Local/Programs/Python/Python312/Lib/site-packages/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe"
raw = subprocess.run([FF, "-loglevel", "error", "-i", sys.argv[1], "-ac", "1", "-ar", "16000", "-f", "s16le", "-"], capture_output=True).stdout
aud = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
m = WhisperModel("medium.en", device="cpu", compute_type="int8")
prompt = "SwiftGrid, OR-Tools, LightGBM, Koramangala, HSR, BTM, OpenStreetMap, Health Warriors, IIT Jammu, MNIT Jaipur."
segs, _ = m.transcribe(aud, word_timestamps=True, beam_size=5, initial_prompt=prompt, condition_on_previous_text=False)
out = []
for s in segs:
    out.append(dict(s=round(s.start, 2), e=round(s.end, 2), t=s.text, words=[dict(w=w.word, s=round(w.start, 2), e=round(w.end, 2)) for w in s.words]))
    print(f"{s.start:7.2f}-{s.end:7.2f} {s.text}", flush=True)
json.dump(out, open(sys.argv[2], "w"), indent=0)
