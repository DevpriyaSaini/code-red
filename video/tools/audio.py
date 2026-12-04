"""Cut Harsh's SwiftGrid voice take into scenes (keeping the LAST take of every repeated line),
shorten long pauses, gate noise in the pauses. Captions use the SCRIPT text, timed from the Whisper words.

    python tools/audio.py   -> public/voice/<scene>.wav, src/scenes.json
"""
import difflib
import json
import re
import subprocess
import wave
from pathlib import Path

import numpy as np

FF = "C:/Users/LENOVO/AppData/Local/Programs/Python/Python312/Lib/site-packages/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe"
ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "public" / "voice" / "voice.mp3"
TX = ROOT / "tools" / "tx.json"
SR = 48000
GAP = 0.35  # silence put between kept pieces of one scene

# scene: (key, [(start, end) pieces of the raw take], max pause kept, tempo)
# dropped fumbles: s7 "Our ETA is disrupted." (128.8-131.4);
#                  s8 first "the nearest store ... which one is, or I'll repeat this line" (151.0-160.6)
SCENES = [
    ("s1", [(7.6, 13.0)], 0.85, 1.00),
    ("s2", [(13.7, 30.95)], 0.70, 1.00),
    ("s3", [(31.6, 38.1)], 0.55, 1.00),
    ("s4", [(38.9, 65.4)], 0.40, 1.03),
    ("s5", [(66.3, 96.5)], 0.40, 1.03),
    ("s6", [(96.9, 106.0)], 0.40, 1.02),
    ("s7", [(106.4, 128.78), (131.45, 139.1)], 0.40, 1.02),
    ("s8", [(139.8, 148.6), (149.2, 150.5), (160.6, 163.5), (164.3, 166.9)], 0.50, 1.00),
]
SCRIPT = {
    "s1": "Ten-minute delivery. Except when it is not.",
    "s2": "It's seven-thirty in Bengaluru. The nearest dark store has fourteen baskets waiting at the packing bench. One a little further away is idle. Today's rule still picks the nearest. The order is late before the rider even moves.",
    "s3": "So we built SwiftGrid. It dispatches on predicted time, not distance.",
    "s4": "For every order, it scores every store-and-rider pair: pack queue, rider arrival, road time, all predicted by a LightGBM model. Then OR-Tools assigns all open orders together. It batches orders going the same way, moves idle riders before the surge, and when stock runs out, it substitutes instead of cancelling.",
    "s5": "This is a live digital twin of Koramangala, HSR and BTM, on real OpenStreetMap roads. Left: today's nearest-store rule. Right: SwiftGrid. Same orders. Same riders. Same seed. Let's make it rain, and pull six riders off the road. SwiftGrid re-plans every order that has not been picked up, and every decision tells you why.",
    "s6": "Customers get an honest ETA the moment they order, and the app shows which store we picked over the nearest one, and why.",
    "s7": "Across five seeds of the evening rush, average delivery time drops from thirty minutes to sixteen. Cost per order falls twenty-three percent. Each decision takes under ten milliseconds, even with almost fifteen hundred active orders. One target is still open: our ETA in a disrupted rush is off by two and a half minutes. Live re-quotes are next.",
    "s8": "It runs offline, on one laptop, with one command. We are Team Health Warriors, from IIT Jammu and MNIT Jaipur. SwiftGrid: the nearest store is not always the fastest. Now you'll know which one is.",
}
NUMW = {"ten": "10", "tenminute": "10", "seventhirty": "730", "fourteen": "14", "six": "6", "thirty": "30", "sixteen": "16",
        "twentythree": "23", "fifteen": "1500", "two": "2", "swiftgrid": "swift", "openstreetmap": "open", "lightgbm": "light"}


def norm(w):
    w = re.sub(r"[^a-z0-9]", "", w.lower())
    return NUMW.get(w, w)


def load():
    raw = subprocess.run([FF, "-loglevel", "error", "-i", str(SRC), "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"], capture_output=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768


def speech_mask(a):
    hop = int(SR * 0.01)
    n = len(a) // hop
    rms = np.sqrt((a[: n * hop].reshape(n, hop) ** 2).mean(1)) + 1e-9
    db = 20 * np.log10(rms)
    thr = max(np.percentile(db, 15) + 9, db.max() - 42)
    m = db > thr
    k = m.copy()
    for s in range(1, 13):
        k[s:] |= m[:-s]
    for s in range(1, 5):
        k[:-s] |= m[s:]
    return k, hop


def align(key, ws):
    """Script tokens get Whisper timings where the words match; the rest are interpolated."""
    toks = SCRIPT[key].split()
    a = [norm(t) for t in toks]
    b = [norm(w["w"]) for w in ws]
    times = [None] * len(toks)
    for blk in difflib.SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks():
        for k in range(blk.size):
            times[blk.a + k] = (ws[blk.b + k]["s"], ws[blk.b + k]["e"])
    t0, t1 = ws[0]["s"], ws[-1]["e"]
    i = 0
    while i < len(toks):
        if times[i] is not None:
            i += 1
            continue
        j = i
        while j < len(toks) and times[j] is None:
            j += 1
        lo = times[i - 1][1] if i else t0
        hi = times[j][0] if j < len(toks) else t1
        step = (hi - lo) / (j - i)
        for k in range(i, j):
            times[k] = (lo + step * (k - i), lo + step * (k - i + 1))
        i = j
    return [dict(w=t, s=s, e=e) for t, (s, e) in zip(toks, times)]


def main():
    A = load()
    tx = json.load(open(TX))
    # whisper sometimes swallows words at segment joins; extra windows re-transcribed by hand go here
    allw = [dict(w=w["w"].strip(), s=w["s"], e=w["e"]) for s in tx for w in s["words"]]
    allw = [w for w in allw if not (24.0 < w["s"] < 28.5)] + [
        dict(w=w, s=s, e=s + 0.3) for w, s in [("Today's", 24.98), ("rule", 25.62), ("still", 25.84), ("picks", 26.48), ("the", 27.10), ("nearest.", 27.34), ("The", 28.24), ("order", 28.38), ("is", 28.60), ("late", 28.86)]
    ]
    allw.sort(key=lambda w: w["s"])
    (ROOT / "public" / "voice").mkdir(parents=True, exist_ok=True)
    out = {}
    for key, pcs, cap, tempo in SCENES:
        gapn = int(GAP * SR)
        seg = np.concatenate([np.concatenate([A[int(p0 * SR): int(p1 * SR)], np.zeros(gapn, np.float32)]) for p0, p1 in pcs])[:-gapn]
        offs, acc = [], 0.0
        for p0, p1 in pcs:
            offs.append((p0, p1, acc))
            acc += p1 - p0 + GAP
        sw = [dict(w=w["w"], s=w["s"] - p0 + o, e=w["e"] - p0 + o) for w in allw for p0, p1, o in offs if p0 <= w["s"] < p1]

        sp, hop = speech_mask(seg)
        g = np.repeat(np.where(sp, 1.0, 0.06), hop)
        g = np.concatenate([g, np.full(len(seg) - len(g), g[-1] if len(g) else 1.0)])
        ker = np.ones(int(0.02 * SR)) / int(0.02 * SR)
        seg = seg * np.convolve(g, ker, mode="same")
        idx = np.where(sp)[0]
        first, last = idx[0], idx[-1]
        keep, capf = [], int(cap / 0.01)
        run0, cur0 = None, max(0, first - 4)
        for j in range(cur0, min(len(sp), last + 8)):
            if not sp[j] and run0 is None:
                run0 = j
            if sp[j] and run0 is not None:
                if j - run0 > capf:
                    keep.append((cur0, run0 + capf // 2))
                    cur0 = j - capf // 2
                run0 = None
        keep.append((cur0, min(len(sp), last + 8)))
        parts = [(p0 * hop, p1 * hop) for p0, p1 in keep]
        xf = int(0.008 * SR)
        pieces = [seg[p0:p1].copy() for p0, p1 in parts]
        y = pieces[0]
        for pc in pieces[1:]:
            r = np.linspace(0, 1, xf)
            y = np.concatenate([y[:-xf], y[-xf:] * (1 - r) + pc[:xf] * r, pc[xf:]])

        def mp(t):
            t = t * SR
            acc = 0
            for k, (p0, p1) in enumerate(parts):
                if t < p0:
                    return acc / SR
                if t <= p1:
                    return (acc + t - p0) / SR
                acc += p1 - p0 - (xf if k else 0)
            return acc / SR

        tmp = ROOT / "public" / "voice" / f"_{key}.wav"
        with wave.open(str(tmp), "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes((np.clip(y, -1, 1) * 32767).astype(np.int16).tobytes())
        af = f"atempo={tempo}," if tempo != 1 else ""
        dur = len(y) / SR / tempo
        subprocess.run([FF, "-loglevel", "error", "-y", "-i", str(tmp), "-af",
                        f"{af}highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11,alimiter=limit=0.89,afade=t=in:d=0.02,afade=t=out:st={max(0, dur - 0.06):.3f}:d=0.06",
                        "-ar", str(SR), str(ROOT / "public" / "voice" / f"{key}.wav")], check=True)
        tmp.unlink()
        cw = align(key, sw)
        ws = [dict(w=w["w"], s=round(mp(w["s"]) / tempo, 3), e=round(mp(w["e"]) / tempo, 3)) for w in cw]
        out[key] = dict(dur=round(dur, 3), words=ws)
        print(f"{key}: {len(seg) / SR:5.2f}s -> {dur:5.2f}s | " + " ".join(f"{w['w']}@{w['s']:.1f}" for w in ws))
    json.dump(out, open(ROOT / "src" / "scenes.json", "w"), indent=1)
    print("total speech", round(sum(v["dur"] for v in out.values()), 2))


if __name__ == "__main__":
    main()
