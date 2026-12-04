// Minimal Chrome DevTools Protocol driver: launch headless Chrome, screencast to JPEG frames, run scripted actions.
import { spawn } from "child_process";
import fs from "fs";
import path from "path";
const CHROME = "C:/Program Files/Google/Chrome/Application/chrome.exe";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function launch({ w = 1920, h = 1080, port = 9333 } = {}) {
  const prof = path.resolve(`rec/_prof${port}`);
  const proc = spawn(CHROME, [`--remote-debugging-port=${port}`, "--headless=new", `--user-data-dir=${prof}`, `--window-size=${w},${h}`, "--hide-scrollbars", "--force-device-scale-factor=1", "--autoplay-policy=no-user-gesture-required", "about:blank"], { stdio: "ignore" });
  let ver;
  for (let i = 0; i < 50; i++) { try { ver = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); if (ver.length) break; } catch {} await sleep(200); }
  const page = ver.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0; const pend = new Map(); const handlers = [];
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
    else if (m.method) handlers.forEach((h) => h(m));
  });
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Page.enable"); await send("Runtime.enable"); await send("DOM.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  const ev = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };
  const go = async (url) => { await send("Page.navigate", { url }); for (let i = 0; i < 100; i++) { await sleep(200); if ((await ev("document.readyState")) === "complete") break; } };
  const shot = async (file) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(file, Buffer.from(r.data, "base64")); };
  // click an element: by css or by visible text (smooth mouse move for realism)
  let mouse = [w / 2, h / 2];
  const where = (sel, text) => ev(`(()=>{let el=${text ? `[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.innerText.trim().includes(${JSON.stringify(text)}))` : `document.querySelector(${JSON.stringify(sel)})`}; if(!el) return null; el.scrollIntoView({block:'nearest'}); const b=el.getBoundingClientRect(); return [b.x+b.width/2,b.y+b.height/2];})()`);
  const move = async (x, y, ms = 600) => { const [x0, y0] = mouse; const n = Math.max(2, Math.round(ms / 16)); for (let i = 1; i <= n; i++) { const k = i / n, e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2; await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x0 + (x - x0) * e, y: y0 + (y - y0) * e }); await sleep(16); } mouse = [x, y]; };
  const click = async (sel, text, ms = 600) => { const p = await where(sel, text); if (!p) throw new Error("not found " + sel + " " + text); await move(p[0], p[1], ms); await send("Input.dispatchMouseEvent", { type: "mousePressed", x: p[0], y: p[1], button: "left", clickCount: 1 }); await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p[0], y: p[1], button: "left", clickCount: 1 }); };
  const upload = async (sel, file) => { const doc = await send("DOM.getDocument", { depth: -1, pierce: true }); const { nodeId } = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: sel }); await send("DOM.setFileInputFiles", { nodeId, files: [path.resolve(file)] }); };
  const wheel = async (dy, steps = 20) => { for (let i = 0; i < steps; i++) { await send("Input.dispatchMouseEvent", { type: "mouseWheel", x: mouse[0], y: mouse[1], deltaX: 0, deltaY: dy / steps }); await sleep(30); } };
  // screencast
  let frames = [], dir = null;
  handlers.push(async (m) => {
    if (m.method !== "Page.screencastFrame") return;
    const { data, metadata, sessionId } = m.params;
    if (dir) { const f = path.join(dir, `f${String(frames.length).padStart(5, "0")}.jpg`); fs.writeFileSync(f, Buffer.from(data, "base64")); frames.push([f, metadata.timestamp]); }
    send("Page.screencastFrameAck", { sessionId });
  });
  const startRec = async (d) => { fs.rmSync(d, { recursive: true, force: true }); fs.mkdirSync(d, { recursive: true }); dir = path.resolve(d); frames = [];
    await ev(`(()=>{if(document.getElementById("__tick"))return;const st=document.createElement("style");st.textContent="@keyframes __t{0%{background:#0a0f1a}50%{background:#0b101b}100%{background:#0a0f1a}}";document.head.appendChild(st);const d=document.createElement("div");d.id="__tick";d.style.cssText="position:fixed;right:0;bottom:0;width:3px;height:3px;z-index:99999;pointer-events:none;animation:__t 0.2s linear infinite";document.body.appendChild(d);})()`); await send("Page.startScreencast", { format: "jpeg", quality: 92, maxWidth: w, maxHeight: h, everyNthFrame: 1 }); };
  const stopRec = async (endPad = 0.2) => { await send("Page.stopScreencast"); const fr = frames; dir = null; const t1 = Date.now() / 1000; // concat list with real durations
    const lines = []; for (let i = 0; i < fr.length; i++) { const d = (i + 1 < fr.length ? fr[i + 1][1] : fr[i][1] + endPad) - fr[i][1]; lines.push(`file '${fr[i][0].split(path.sep).join("/")}'`, `duration ${Math.max(0.001, d).toFixed(4)}`); }
    if (fr.length) lines.push(`file '${fr[fr.length - 1][0].split(path.sep).join("/")}'`); return { list: lines.join("\n"), n: fr.length }; };
  const keep = setInterval(() => {}, 1000);
  const close = () => { clearInterval(keep); try { ws.close(); } catch {} proc.kill(); };
  return { send, ev, go, shot, click, move, upload, wheel, startRec, stopRec, close, where };
}
