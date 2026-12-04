"""Original cinematic score, synthesised from scratch and locked to src/timeline.json.
A: dark drone + heartbeat + sparse piano (paper / pages / claims) → riser → IMPACT on "SwiftGrid"
B: 108 bpm electronic groove for the product acts   C: warm swell + hit for the close.
→ public/music/score.wav (stereo 44.1 kHz)."""
import json, wave
import numpy as np

SR = 44100
tl = json.load(open("src/timeline.json"))
sc = json.load(open("src/scenes.json"))
S = {s["key"]: s for s in tl["scenes"]}
T = tl["total"]
N = int(T * SR) + SR
L = np.zeros(N); R = np.zeros(N)
rng = np.random.default_rng(7)

def at(t): return int(t * SR)
def hz(m): return 440 * 2 ** ((m - 69) / 12)
def add(sig, t, pan=0.0, g=1.0):
    i = at(t); j = min(N, i + len(sig)); s = sig[: j - i] * g
    L[i:j] += s * (1 - pan) ** 0.5 * 0.8; R[i:j] += s * (1 + pan) ** 0.5 * 0.8
def env(n, a, d, sus=0.0, rel=None):
    a, d = int(a * SR), int(d * SR); e = np.ones(n) * sus
    e[:a] = np.linspace(0, 1, a) if a else 1
    e[a:a + d] = np.linspace(1, sus, min(d, max(0, n - a)))[: max(0, min(d, n - a))]
    if rel: r = int(rel * SR); e[-r:] *= np.linspace(1, 0, r)
    return e
def tt(n): return np.arange(n) / SR
def lp(x, a):  # one-pole low-pass, a in (0,1]
    y = np.empty_like(x); acc = 0.0
    av = np.broadcast_to(np.asarray(a, float), x.shape)
    for i in range(len(x)): acc += av[i] * (x[i] - acc); y[i] = acc
    return y

word_t = lambda key, pat, n=0: S[key]["start"] + [w for w in sc[key]["words"] if pat in w["w"]][n]["s"]
t_title = word_t("s3", "SwiftGrid")
t_asked = word_t("s2", "Today")
t_A_end = t_title - 0.05
t_B = S["s4"]["start"] - 0.5
t_C = S["s8"]["start"] + 8.4
t_end = S["s8"]["start"] + S["s8"]["dur"] + 0.15

# ---------------- A: drone (D minor), slow filter breathing
dA = t_A_end
n = at(dA); x = tt(n)
# soft warm pad: pure sines (D2, A2, D3, F3) with slow swells, no buzz
dr = sum(a * np.sin(2 * np.pi * hz(m) * x * (1 + dt)) for m, dt, a in [(38, 0, 0.9), (45, 0.0015, 0.5), (50, -0.001, 0.35), (53, 0.002, 0.18)]) / 2
breath = 0.6 + 0.4 * np.sin(2 * np.pi * x / 8.0 - 1.5)
dr *= breath * np.minimum(1, x / 4.0)
dr *= np.clip((dA - x) / 0.8, 0, 1)
add(dr, 0, g=0.3)

def heartbeat(t, g=1.0):
    for k, off in enumerate([0, 0.22]):
        m = at(0.35); y = tt(m)
        f = 55 * np.exp(-y * 9) + 38
        add(np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-y * 11) * (1 if k == 0 else 0.6), t + off, g=0.75 * g)
tb = S["s1"]["start"] + 3.2; period = 1.5
while tb < t_A_end - 0.4:
    accel = 1.0 if tb < t_asked else 0.7
    heartbeat(tb, 0.7 if tb < t_asked else 0.95); tb += period * accel

def piano(m, t, g=0.3, dur=3.0, pan=0.0):
    k = at(dur); y = tt(k)
    s = sum(np.sin(2 * np.pi * hz(m) * h * y) * np.exp(-y * (1.6 + h * 1.1)) / h for h in [1, 2, 3, 4])
    s *= np.minimum(1, y / 0.004)
    add(s, t, pan, g)
seq = [62, 65, 69, 67, 65, 62, 60, 57, 62, 65, 64, 62]
tp, i = 1.0, 0
while tp < t_asked:
    piano(seq[i % len(seq)], tp, 0.22, pan=[-.3, .3][i % 2]); piano(seq[i % len(seq)] + 12, tp + 0.01, 0.05)
    tp += 2.0 if tp < t_asked else 1.0; i += 1

# riser into silence
rl = t_A_end - t_asked; n = at(rl); y = tt(n)
noise = rng.standard_normal(n)
ris = noise * (y / rl) ** 2.2
ris = ris - lp(ris, 0.02 + 0.5 * (y / rl) ** 2)
tone = np.sin(2 * np.pi * np.cumsum(hz(50) * 2 ** (2 * y / rl)) / SR) * (y / rl) ** 1.5
add(ris * 0.5 + tone * 0.35, t_asked, g=0.55)

# IMPACT on "HopperEye"
n = at(4.5); y = tt(n)
boom = np.sin(2 * np.pi * np.cumsum(70 * np.exp(-y * 3) + 32) / SR) * np.exp(-y * 1.3)
burst = lp(rng.standard_normal(n), 0.25) * np.exp(-y * 6)
chord = sum(np.sin(2 * np.pi * hz(m) * y) for m in [38, 45, 50, 53, 57]) / 5 * np.exp(-y * 0.7) * np.minimum(1, y / 0.01)
add(boom * 1.0 + burst * 0.35 + chord * 0.45, t_title - 0.02, g=0.9)
# reverse swell into it
n = at(1.1); y = tt(n)
rev = lp(rng.standard_normal(n), 0.12) * (y / 1.1) ** 3
add(rev, t_title - 1.1, g=0.35)

# ---------------- B: groove 112 bpm (i-VI-III-VII in D minor)
bpm = 108; beat = 60 / bpm
prog = [(38, [62, 65, 69]), (34, [58, 62, 65]), (41, [65, 69, 72]), (36, [60, 64, 67])]
tb = t_B; k = 0
while tb < t_C:
    bar = k // 4; root, ch = prog[bar // 2 % 4][0], prog[bar // 2 % 4][1]
    # kick
    m = at(0.3); y = tt(m)
    add(np.sin(2 * np.pi * np.cumsum(120 * np.exp(-y * 30) + 45) / SR) * np.exp(-y * 14), tb, g=0.55)
    # hat on offbeat
    m = at(0.06); y = tt(m); hh = rng.standard_normal(m); hh = hh - lp(hh, 0.6)
    add(hh * np.exp(-y * 70), tb + beat / 2, pan=0.25, g=0.12)
    # bass (8ths)
    for e in range(2):
        m = at(beat / 2 * 0.9); y = tt(m)
        s = np.sign(np.sin(2 * np.pi * hz(root) * y)) * 0.5 + np.sin(2 * np.pi * hz(root) * y)
        add(lp(s, 0.08) * env(m, 0.005, 0.2, 0.6, 0.02), tb + e * beat / 2, g=0.22)
    # arp 16ths
    for e in range(4):
        m = at(beat / 4 * 0.9); y = tt(m)
        note = ch[(k * 4 + e) % 3] + (12 if (k * 4 + e) % 8 >= 6 else 0)
        s = np.sin(2 * np.pi * hz(note) * y) + 0.3 * np.sin(2 * np.pi * hz(note) * 2 * y)
        add(s * np.exp(-y * 18), tb + e * beat / 4, pan=[-.4, .4][e % 2], g=0.09)
    # pad per 2 bars
    if k % 8 == 0:
        m = at(beat * 8); y = tt(m)
        pad = sum(np.sin(2 * np.pi * hz(nn) * y * (1 + d)) for nn in ch for d in (0, 0.004)) / 6
        add(pad * env(m, 0.6, 0.1, 1, 0.8), tb, g=0.13)
    tb += beat; k += 1
# soft fade in of the groove
fi = at(t_B); fl = at(1.2)
for arr in (L, R): arr[fi:fi + fl] *= np.linspace(0.2, 1, fl)

# ---------------- C: warm close (F – C – Dm – Bb), swell, final hit
chords = [[53, 57, 60, 65], [48, 55, 60, 64], [50, 57, 62, 65], [46, 53, 58, 62]]
dur_c = (t_end - t_C)
seg = dur_c / 4
for j, ch in enumerate(chords):
    m = at(seg + 1.5); y = tt(m)
    pad = sum(np.sin(2 * np.pi * hz(nn) * y * (1 + d)) for nn in ch for d in (0, 0.003, -0.003)) / 12
    add(pad * env(m, 0.5, 0.1, 1, 1.4), t_C + j * seg, g=0.5)
    add(np.sin(2 * np.pi * hz(ch[0] - 12) * y) * env(m, 0.3, 0.1, 1, 1.4), t_C + j * seg, g=0.18)
    piano(ch[-1] + 12, t_C + j * seg + 0.05, 0.12)
# end hit + tail
n = at(4.0); y = tt(n)
hit = np.sin(2 * np.pi * np.cumsum(60 * np.exp(-y * 4) + 36) / SR) * np.exp(-y * 1.6)
bell = sum(np.sin(2 * np.pi * hz(m) * y) * np.exp(-y * 1.2) for m in [74, 77, 81, 86]) / 4
add(hit * 0.8 + bell * 0.3, t_end, g=0.8)

# ---------------- simple stereo reverb (feedback delays) + master
def verb(x, delays=(0.031, 0.043, 0.057, 0.071), fb=0.55):
    y = np.zeros_like(x)
    for d in delays:
        k = int(d * SR); buf = x.copy()
        for _ in range(6):
            buf = np.concatenate([np.zeros(k), buf[:-k]]) * fb; y += buf
    return y / len(delays)
L2 = L + 0.35 * verb(L); R2 = R + 0.35 * verb(R, (0.029, 0.047, 0.053, 0.067))
mx = max(np.abs(L2).max(), np.abs(R2).max())
L2, R2 = np.tanh(L2 / mx * 1.4) * 0.85, np.tanh(R2 / mx * 1.4) * 0.85
fo = at(T - 1.0)
for arr in (L2, R2): arr[fo:] *= np.linspace(1, 0, len(arr) - fo)
st = np.stack([L2, R2], 1)[: at(T)]
with wave.open("public/music/score.wav", "wb") as w:
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes((st * 32767).astype(np.int16).tobytes())
json.dump(dict(title=t_title, B=t_B, C=t_C, end=t_end, A_end=t_A_end), open("src/music_marks.json", "w"), indent=1)
print("score", T, "title hit", round(t_title, 2), "groove", round(t_B, 2), "close", round(t_C, 2), "end hit", round(t_end, 2))
