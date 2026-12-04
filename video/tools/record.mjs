// Record scripted clips of the local SwiftGrid portal -> rec/<name>.mp4 (1920x1080, 30 fps CFR)
// Shots follow code-red/VIDEO_SCRIPT.md: A split run, B rain, C rider shortage, D decision drawer, E customer order, F evaluation lab.
import { launch, sleep } from "./cdp.mjs";
import fs from "fs";
import { execFileSync } from "child_process";
const FF = "C:/Users/LENOVO/AppData/Local/Programs/Python/Python312/Lib/site-packages/imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v9.0.2.exe";
const APP = "http://localhost:3000";
const only = process.argv.slice(2);
const want = (n) => !only.length || only.some((o) => n.startsWith(o));

const b = await launch();
const clicks = {};
const encode = async (name) => {
  const { list, n } = await b.stopRec(0.5);
  fs.writeFileSync(`rec/_f_${name}/list.txt`, list);
  execFileSync(FF, ["-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", `rec/_f_${name}/list.txt`, "-vf", "fps=30,format=yuv420p", "-c:v", "libx264", "-crf", "16", "-preset", "medium", `rec/${name}.mp4`]);
  console.log(name, n, "frames");
};
// click by visible text and remember where (and when) the click landed, for cursor/doodle overlays in the edit
let t0 = 0;
const tap = async (name, sel, text, ms = 700) => {
  const p = await b.where(sel, text);
  await b.click(sel, text, ms);
  (clicks[name] ||= []).push({ text, x: Math.round(p[0]), y: Math.round(p[1]), t: +((Date.now() - t0) / 1000).toFixed(2) });
};
const start = async (name) => { await b.startRec(`rec/_f_${name}`); t0 = Date.now(); await sleep(300); };

if (want("A") || want("B") || want("C") || want("D")) {
  await b.go(APP + "/");
  await sleep(9000);
  await b.ev(`(()=>{const s=document.querySelector('select');s.value='evening_rush';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await b.move(1700, 980, 10);

  await start("A");
  await tap("A", "button", "Split"); await sleep(700);
  await tap("A", "button", "3D"); await sleep(900);
  await tap("A", "button", "120x"); await sleep(500);
  await tap("A", "button", "Start"); await sleep(15000);
  await b.move(560, 300, 1200); await sleep(2500);
  await encode("A");

  await start("B");
  await sleep(800);
  await tap("B", "button", "Rain"); await sleep(9000);
  await encode("B");

  await start("C");
  await sleep(800);
  await tap("C", "button", "Rider shortage"); await sleep(9000);
  await encode("C");

  await start("D");
  await sleep(600);
  const opened = await b.ev(`(()=>{const el=[...document.querySelectorAll('button,li,div')].filter(e=>e.children.length<8 && /ASSIGN/i.test(e.innerText||'') && /fastest|queue/i.test(e.innerText||'')).pop(); if(!el) return null; el.setAttribute('data-pick','1'); return true;})()`);
  if (opened) { await tap("D", "[data-pick='1']", null, 900); await sleep(5000); await b.ev(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))`); await sleep(1200); }
  else console.log("D: no decision row found");
  await encode("D");
}

if (want("E")) {
  await b.go(APP + "/order");
  await sleep(8000);
  await b.move(1500, 900, 10);
  await start("E");
  await sleep(600);
  // drop the pin between Koramangala (S1) and the busy core, then fill a basket
  await b.move(1010, 460, 900);
  await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 1010, y: 460, button: "left", clickCount: 1 });
  await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 1010, y: 460, button: "left", clickCount: 1 });
  (clicks.E ||= []).push({ text: "pin", x: 1010, y: 460, t: +((Date.now() - t0) / 1000).toFixed(2) });
  await sleep(1500);
  await b.ev(`[...document.querySelectorAll('button')].filter(e=>e.innerText.trim()==='ADD').forEach((e,i)=>e.setAttribute('data-add',i))`);
  for (const i of [0, 4, 8]) { await tap("E", `[data-add='${i}']`, null, 600); await sleep(500); }
  await sleep(800);
  const label = await b.ev(`(()=>{const e=[...document.querySelectorAll('button')].find(e=>/place|order|checkout|pay/i.test(e.innerText)&&e.offsetParent);return e?e.innerText.trim():null})()`);
  console.log("E: order button =", label);
  if (label) { await tap("E", "button", label, 800); }
  await sleep(10000);
  await encode("E");
}

if (want("F")) {
  await b.go(APP + "/evaluate");
  await sleep(7000);
  await b.move(1000, 600, 10);
  await start("F");
  await sleep(1500);
  await b.wheel(900, 60); await sleep(1500);
  await b.wheel(900, 60); await sleep(2500);
  await encode("F");
}

fs.writeFileSync("rec/clicks.json", JSON.stringify(clicks, null, 1));
b.close();
