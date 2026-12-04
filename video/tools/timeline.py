"""Lay the voice scenes on one timeline (gap BEFORE each scene) -> src/timeline.json"""
import json

sc = json.load(open("src/scenes.json"))
ORDER = [("s1", 1.6), ("s2", 1.1), ("s3", 0.9), ("s4", 0.8), ("s5", 1.0), ("s6", 0.8), ("s7", 0.9), ("s8", 0.9)]
TAIL = 3.6
t, out = 0.0, []
for k, gap in ORDER:
    vis = t
    t += gap
    out.append(dict(key=k, vis=round(vis, 3), start=round(t, 3), dur=sc[k]["dur"]))
    t += sc[k]["dur"]
total = round(t + TAIL, 3)
json.dump(dict(total=total, scenes=out), open("src/timeline.json", "w"), indent=1)
for o in out:
    print(f'{o["key"]:4s} {o["start"]:7.2f} -> {o["start"] + o["dur"]:7.2f}')
print("total", total)
