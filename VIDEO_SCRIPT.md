# SwiftGrid · CODERED'26 Round 1 video (about 2:15)

The brochure asks for "a video showcasing the proposed solution" with the Round 1 deck. This is that video.

**Audience:** the CODERED jury and MyStartupWave. They will watch many videos in a row, so the first 10 seconds must hook them. After that, every claim must show on screen.

**Style:** it follows the v2 deck. The background is the dark neon look. Doodles are hand-drawn rough.js circles and arrows with Caveat Brush notes. The colour code is the same everywhere: **coral = A · Baseline**, **lime = B · SwiftGrid**, **amber = store / stock**, **cyan = rider / live**, **violet = ML / forecast**. Use a fast, punchy cut for scenes 1–3, then a confident demo pace.

---

## How to record the voice
- Record **one audio file** (`voice.m4a` or `.mp3`) for the whole script. Leave **2–3 seconds of silence between scenes**.
- If you fumble a line, pause 2 seconds and say the **whole line again**. The editor keeps the last take.
- **Scenes 1–2:** slower and a little dramatic. Take full pauses at every "…".
- **Scenes 3–8:** your normal confident pace. Do not rush the numbers.
- A phone voice memo is fine. Use a quiet room with the fan off, and hold the phone a hand's length away.

**Pronunciation:** OR-Tools = "O-R tools" · LightGBM = "light G-B-M" · H3 = "H-three" · Koramangala = "Ko-ra-MUN-ga-la" · Ejipura = "EJ-ji-pura"

---

## Script

| # | Time | On screen | Say |
|---|---|---|---|
| 1 | 0:00–0:09 | **Cold open.** A phone mock-up on black shows a delivery app: "Arriving in **10:00**". The timer runs down fast to 0:00, keeps going into coral **+15 min late**, and the screen shakes once. A Caveat note scribbles on: *"sound familiar?"* | "Ten-minute delivery… … Except when it isn't." |
| 2 | 0:09–0:27 | **The problem.** The real Koramangala map (`deck_src/assets/map_story.png`) zooms in. A coral ring is drawn round **S1 · nearest · queue: 14 baskets**, then a lime ring round **S4 · 2.0 km · queue: 1**. The coral route draws itself to the customer, then the lime one. Note: *"nearest ≠ fastest!"* | "It's seven-thirty in Bengaluru. The nearest dark store has fourteen baskets waiting at the packing bench. One a little further away… is idle. Today's rule still picks the nearest. The order is late before the rider even moves." |
| 3 | 0:27–0:36 | **Title hit.** The 3D tilted map plate from deck slide 1 swings in with the store pins rising. **SwiftGrid** slams on, then the line *Dispatch on predicted time, not distance.* | "So we built SwiftGrid. It dispatches on predicted time… not distance." |
| 4 | 0:36–0:58 | **How it works.** The formula types on in mono: `ETA = max(pack-ready, rider-arrival) + handoff + road`, with each term lit in its colour. Then the four lever cards from slide 2 pop in one by one, each with a sketchy border drawing itself: core (lime), batching (cyan), repositioning (violet), stock-out recovery (amber). | "For every order, it scores every store-and-rider pair: pack queue, rider arrival, road time, all predicted by a LightGBM model. Then OR-Tools assigns all open orders together. It batches orders going the same way… moves idle riders before the surge… and when stock runs out, it substitutes instead of cancelling." |
| 5 | 0:58–1:30 | **Live demo (shots A–D below).** Mission Control in **Split** view. Coral "A · BASELINE" on the left, lime "B · SWIFTGRID" on the right. The KPI numbers tick apart. Clicks on **Rain** and **Rider shortage** get a doodle circle and a *"click!"* note. End on the decision drawer with its reason text highlighted. | "This is a live digital twin of Koramangala, HSR and BTM, on real OpenStreetMap roads. Left: today's nearest-store rule. Right: SwiftGrid. Same orders. Same riders. Same seed. Let's make it rain… and pull six riders off the road. SwiftGrid re-plans every order that hasn't been picked up… and every decision tells you why." |
| 6 | 1:30–1:44 | **Customer App (shot E).** Drop a pin, add milk + bread, place the order. The screen shows the quoted ETA and the line comparing it with what the nearest store would quote. A lime arrow points at that line. | "Customers get an honest ETA the moment they order… and the app shows which store we picked over the nearest one, and why." |
| 7 | 1:44–2:04 | **Proof.** The Evaluation Lab runs table (shot F) blurs back. The ablation waterfall from slide 5 animates bar by bar, coral **30.1** → lime **16.1**. Then three big counters: **−46%** avg delivery (rush), **−23%** cost per order, **< 10 ms** per decision. Last, a coral **OPEN** chip: *ETA error in a disrupted rush: 2.5 min.* | "Across five seeds of the evening rush, average delivery time drops from thirty minutes… to sixteen. Cost per order falls twenty-three percent. Each decision takes under ten milliseconds, even with almost fifteen hundred active orders. One target is still open: our ETA in a disrupted rush is off by two and a half minutes. Live re-quotes are next." |
| 8 | 2:04–2:18 | **Close.** A terminal types `docker compose up`; five green dots light up (web, api, engine, postgres, redis). The team card from slide 6 follows, with a scooter doodle riding across. End card: SwiftGrid logo, **Team Health_Warriors**, IIT Jammu · MNIT Jaipur, and CODERED'26. | "It runs offline, on one laptop, with one command. We're Team Health Warriors, from IIT Jammu and MNIT Jaipur. SwiftGrid: the nearest store isn't always the fastest… now you'll know which one is." |

The script is about 330 words, which runs to about 2:10–2:20 with the pauses.

---

## Screen recordings to capture (portal running with `docker compose up`)

Record at **1920×1080, 60 fps** (OBS or the Windows Game Bar). Use Chrome in full screen (F11) at 100 % zoom, with the bookmarks bar hidden. Start each shot 2 seconds before the first click and hold 2 seconds after the last one. Name the files `A.mp4`, `B.mp4` and so on.

| Shot | Page | What to do | Length |
|---|---|---|---|
| **A** | Mission Control | Scenario **Evening rush + disruptions**, seed **42**, speed **120×**, **Split** view, **3D** on. Click **Restart**, then let it run until the KPIs visibly separate (sim clock ~18:40). | 15 s |
| **B** | Mission Control | Click **Rain** under *Inject disruption*. Hold while the ETAs re-time. | 8 s |
| **C** | Mission Control | Click **Rider shortage (−6)**. Hold on the store-load bars and the decision feed. | 8 s |
| **D** | Mission Control | Click a fresh line in **SwiftGrid decisions** to open the decision drawer ("Nearest store … is also fastest / queue … min"). Hold 3 s, then close it. | 8 s |
| **E** | Customer App | Tap the map near HSR, add 2–3 items (milk, bread), set the location and place the order. Hold on the tracking screen showing the quote and the "Nearest store would quote" line. | 15 s |
| **F** | Evaluation Lab | Scroll slowly through the **Runs** table and the **Official targets** cards. Do not click *Run full evaluation*: it takes minutes. | 10 s |
| **G** | Terminal | In `swiftgrid/`, run `docker compose up` and let the five services come up. Crop to the green "healthy" lines. | 6 s |

Everything else (the phone countdown, the map rings, the formula, the waterfall, the counters and the end card) is built from the deck assets in the edit.

---

## Facts the script uses (all from `swiftgrid/engine/data/results.json` and the repo)
- **Zone:** Koramangala–HSR–BTM, Bengaluru; 4 stores (S1 Koramangala 5th Blk, S2 HSR Sector 2, S3 BTM 2nd Stage, S4 Ejipura); 40 riders; 300 SKUs; real OSM graph (6,848 nodes, 17,458 segments).
- **Demo scenario:** surge at 18:40, stock-out at S1 at 19:10, rain from 19:30, 6 riders log off at 20:00.
- **Evening rush, 5 seeds, A → B:**
  - avg delivery 30.3 → 16.4 min (−46 %)
  - on-time (≤15 min) 33 % → 50 %
  - cost per order ₹74 → ₹57 (−23 %)
  - cancelled 4.4 → 0
  - 23 % of orders batched
- **Full day (3,180 orders):** 21.3 → 10.6 min. ETA MAE is 1.15 min.
- **Latency:** p95 is 8.8 ms in the rush and 5.4 ms in the stress run (1,486 active orders), so "under ten milliseconds" holds for both.
- **Ablation (rush, 3 seeds):** 30.1 → 16.1 min. Global assignment (OR-Tools) gives the biggest single drop, −7.9 min.
- **Open target:** ETA MAE in the disrupted rush is 2.54 min against the < 2 min target.
- **Tests:** 6 engine + 22 API tests.

**Never say:**
- "deployed", "used by Blinkit/Zepto", "real company data"
- "guarantees 10 minutes"
- "AI decides everything"
- "100 % on time"

The numbers come from a seeded simulation, so say "in our twin" or "across five seeds" when it isn't obvious.
