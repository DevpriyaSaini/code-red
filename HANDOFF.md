# SwiftGrid: handoff

Read this before you change anything. It covers what was submitted for Round 1, where each file lives, and how to rebuild the deck and the video.

- **Event:** CODERED'26 (E-Cell BMSIT&M), Track 06 Startup, MyStartupWave PS 02 "HyperSpeed Quick Commerce".
- **Team:** Health_Warriors. Devpriya Saini (lead), Harsh Agarwal, Harsh Mundra, Saad Haider.
- **Written:** 4 Dec 2026, by Harsh.

---

## 1. Status on 4 Dec 2026

| Item | State |
|---|---|
| Round 1 deck (on the prescribed template) | Done. `submission/CODERED26_SwiftGrid_Round1_v2.pdf` (also `.pptx`) |
| Fallback deck (plain template look) | Done. `submission/CODERED26_SwiftGrid_Round1_final.pdf` (also `.pptx`) |
| Round 1 video (2:19) | Done. **https://youtu.be/puUewtIr7XU** (Unlisted on Harsh's channel). Every slide of both decks links to it. |
| Portal (web + api + engine) | Working. See `README.md` and `swiftgrid/` |

**Upcoming dates:** Round 2 online pitch on 12–13 Dec, 24-hour offline sprint on 28–29 Dec, VentureX pitch on 30 Dec.

## 2. Rules

1. **This repo is public.** Never commit `.env` files, API keys, or personal media. The raw voice recording is kept out on purpose: `video/.gitignore` blocks `public/voice/`.
2. **The decks include a phone number and an email** (slide 6). They are there because the template asks for them. Do not add any other personal data.
3. **No overclaiming.** All numbers come from our seeded twin (`swiftgrid/engine/data/results.json`). Say "in our twin" or "across five seeds". Never say "deployed", "used by Blinkit/Zepto", "real company data", "guarantees 10 minutes" or "100 % on time".
4. **One target is still open:** ETA MAE in the disrupted rush is 2.54 min against the < 2 min target. Keep showing it as OPEN until it is fixed.
5. **Commits:** plain English, one commit per finished piece of work, under your own name. No AI attribution lines.

## 3. Where things are

```
submission/                 files that were submitted (deck PDF/PPTX, v2 and fallback)
deck_v2/                    source of the v2 deck
  deck.html                 6 slides (1920x1080), drawn on the official template backgrounds in bg/
  doodle.js                 "paper notes + tape" pass with rough.js: cut-paper cards, washi tape, ink arrows and notes
  build_data.py             writes data.js from swiftgrid/engine/data/results.json, so slide numbers are never typed by hand
  render.py                 PNG previews, and with --all the PDF + PPTX in deck_v2/out/ (clickable video link on every page)
  bg/*_clean.png            official template slides rendered by PowerPoint with the placeholder text removed
  *_neon.*.bak              the earlier neon-glow look, kept in case we want it back
deck_src/                   the first deck (python-pptx), plus fonts, map renders and portal screenshots used by deck_v2 and the video
VIDEO_SCRIPT.md             script, shot list and facts for the video
video/                      Remotion project that edits the video
  src/Video.tsx             the whole edit: 8 scenes, captions, doodles, cursor and clicks over the screen recordings
  src/scenes.json           voice words with timings per scene (output of tools/audio.py)
  src/timeline.json         when each scene starts (output of tools/timeline.py)
  tools/record.mjs          records portal clips A–F with headless Chrome (CDP screencast), and writes public/rec/clicks.json
  tools/tx.py               Whisper transcript of the raw voice -> tools/tx.json
  tools/audio.py            cuts the raw voice into scenes. Fumbled lines are dropped and the last take is kept; pause lengths and loudness are evened out
  tools/music.py            synthesises the background score to fit the timeline
swiftgrid/                  the product: web (Next.js :3000), api (Express + Socket.IO :4000), engine (FastAPI :8000)
```

## 4. Rebuild the deck

```
cd deck_v2
python build_data.py                  # only after results.json changes
python render.py s2 s5                # quick previews -> out/s2.png, out/s5.png
python render.py --all                # out/CODERED26_SwiftGrid_Round1_v2.pdf + .pptx
```
Needs Python with playwright (Chrome channel), pymupdf, python-pptx and pillow. On Windows, put `PYTHONIOENCODING=utf-8` in front of the command if printing fails. `deck_v2/out/` is git-ignored; copy the finished files into `submission/`.

The video link is set once, in `window.VIDEO_URL` near the end of `deck.html`.

## 5. Rebuild the video

The heavy inputs are not in git. Recreate them first:

1. **Screen clips:** run the portal (`cd swiftgrid && docker compose up`), then `cd video && node tools/record.mjs`. This writes `rec/A–F.mp4` and `rec/clicks.json`. Copy them to `public/rec/`.
2. **Art:** copy `deck_src/assets/map_story.png`, `deck_src/assets/map_persp.png`, `deck_src/shots/evaluate_full.png`, `deck_src/shots/order.png` and the rendered `deck_v2/out/s*.png` into `video/public/art/`.
3. **Voice:** put the raw take at `video/public/voice/voice.mp3`, then run `python tools/tx.py public/voice/voice.mp3 tools/tx.json` (needs faster-whisper, model medium.en). If the voice is re-recorded, update the `(start, end)` pieces in `SCENES` in `tools/audio.py` from the new transcript, keeping the last take of each repeated line. Then run `python tools/audio.py`.
4. `python tools/timeline.py`, then `python tools/music.py`.
5. `npm ci`, then `npx remotion studio` to preview, or `npx remotion render SwiftGrid out/SwiftGrid_CODERED26_Round1.mp4` to render. The render takes about 5 minutes on a laptop.

The scene times in `Video.tsx` come from the word timings, so small voice changes move the visuals with them. The clip cut points in scene 5 (`fromA`, `fromB`, …) are tied to the current recordings: re-check them if you re-record.

## 6. Next steps (Round 2 pitch, 12–13 Dec)

- Close the open target: live ETA re-quotes after a disruption, to bring the disrupted-rush ETA MAE under 2 min.
- Turn the deck into a 5–7 minute pitch. The video's scene order works as the story.
- Confirm the phone number on slide 6. It was filled in by a teammate and has not been checked.
