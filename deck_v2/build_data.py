"""Write deck_v2/data.js from the engine's evaluation output, so every number on the slides comes from results.json."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ENG = HERE.parent / "swiftgrid" / "engine" / "data"

res = json.loads((ENG / "results.json").read_text(encoding="utf8"))
met = json.loads((ENG / "models" / "metrics.json").read_text(encoding="utf8"))
res.pop("runs", None)
out = "window.RES = " + json.dumps(res) + ";\nwindow.MET = " + json.dumps(met) + ";\n"
(HERE / "data.js").write_text(out, encoding="utf8")
print("data.js written, generated_at", res["generated_at"])
