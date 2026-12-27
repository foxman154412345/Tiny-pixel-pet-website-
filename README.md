# Tiny Pixel Pet

A premium pixel-art desktop companion for Chrome. A tiny white-and-orange robot with a navy outline, glossy dark face screen, orange ear pods, antenna orb and chest button lives on every page — walking to your clicks, napping when ignored, and reacting when you pet or pick it up.

All artwork is generated procedurally as real pixel art (96×120 cells, 8 skins × 126 frames) and played back frame-by-frame on a `<canvas>` with nearest-neighbour scaling.

## Install in Brave (unpacked)

1. Open `brave://extensions` in Brave.
2. Turn on **Developer mode** (top-right toggle).
3. Click **Load unpacked** and select this folder: `C:\tiny pet bot`.
4. Open or refresh any normal web page. The pet starts in the bottom-right corner.
5. Click the puzzle-piece icon in Brave's toolbar and pin **Tiny Pixel Pet** so the settings icon is always one click away.

The same folder also loads in Chrome (`chrome://extensions`) and Edge (`edge://extensions`) — it is a standard Chromium MV3 extension.

After changing any files, press the reload icon on the extension card and refresh the page.

> Content scripts cannot run on `brave://`, `chrome://`, `edge://` pages, the Web Store, or other extensions' pages — that is a browser rule, not a bug. Local `file://` pages work once you enable **Allow access to file URLs** on the extension's details page in Brave.

## Using your pet

| Action | What happens |
| --- | --- |
| **Click anywhere on the page** | The pet turns through a side profile, waddles to your click, then turns back with a happy hop. |
| **Click the pet** | Happy reaction with a cute chirp. Three rhythmic pats within a few seconds build up to an excited, sparkling reaction. |
| **Double-click the pet** | Jump for joy. |
| **Hover over the pet** | Curious head-tilt after a short pause. Its eyes also follow your cursor while it is idle. |
| **Drag the pet** | Pick it up (dangling, wiggling drag pose), carry it anywhere, and drop it to see it land. |
| **Leave it alone** | It idles, blinks, looks around, sits down, waves or hops on its own, then falls asleep after 20 seconds with floating Z's. Click it or the page to wake it. |
| **Round sliders button above the pet** (appears as soon as your cursor gets near the pet, even while it sleeps) or the **toolbar icon** | Opens the Settings card. `Esc`, the × button, or clicking elsewhere closes it. |

The pet never blocks page interaction: only the sprite itself (and the open Settings card) accepts pointer events. Page clicks are observed passively, so links, buttons and forms still work normally.

## Settings card

- **Choose Skin** — eight themes, each with its own full 126-frame sprite sheet (not a CSS tint):
  - **Original four:** Classic (white & orange), Midnight (navy & gold), Blossom (pink) and Mint (green) — unchanged.
  - **Ice Blue** — frost white & glacier blue with a frost-crystal pin on the helmet.
  - **Ronaldo Edition** — black & gold with a centered gold 7, a small gold crown and no football.
  - **Halloween** — pumpkin orange & aubergine with a beveled witch hat, orange band and gold buckle.
  - **Christmas** — snow white, Santa red & evergreen with a fur-trimmed Santa hat, pompom and holly.
- **Enable Sounds** — Synthesized WebAudio chirps for petting, excited, jumping, curious, waking, sleeping and landing. No audio files are bundled and nothing plays until you interact with the page.
- **Auto Sleep** — Naps after 20 seconds without interaction. If it was sitting, it stands up first.
- **Size** — 40–80 px tall in 5 px steps (default 60 px; width is always 0.8 × height, preserving the 96×120 aspect ratio).
- **About** — Version, controls and a short description.

Settings are stored in `chrome.storage.sync` under the key `tinyPetSettings`, so they follow your Chrome profile and update live across open tabs. When Chrome storage is unavailable the extension falls back to `localStorage`.

## Animations

26 named animations, 126 frames per skin, all rendered at 96×120:

- `idle` — breathing bob, antenna sway, blink
- `eye_left`, `eye_right`, `eye_up`, `eye_down` — cursor eye-tracking loops
- `look` — glances left, blinks, then glances right and back
- `curious` — head tilt left/right with wide eyes and ear twitch
- `happy`, `greet` (wave), `excited` (sparkles), `hop`, `jump`, `land`
- `drag` — dangling, swaying loop with worried face and shadow hidden
- `sit_down`, `sit`, `stand_up`
- `sleep_intro`, `sleep` (lying on the floor, breathing, glowing antenna, floating Z's), `wake_up`
- `turn_right`, `turn_left` — front → quarter → three-quarter → side
- `turn_back_right`, `turn_back_left` — side → front again
- `walk_right`, `walk_left` — 6-frame side walk cycle with bob, arm swing and motion lines

Turning is drawn as real three-quarter/side artwork (shifted screen, narrowed body, re-posed feet and arms) rather than a CSS flip.

## Project layout

```
manifest.json          MV3 manifest (storage + activeTab, service worker action, content scripts)
background.js          Relays toolbar icon clicks to the active tab
sprites.js             Generated animation metadata (window.__TINY_PET_DATA__)
content.js             Generated single-file content script (UI + behaviour)
sprites/               classic, midnight, blossom, mint, iceblue, ronaldo, halloween and christmas (12×11 frame atlases)
icons/                 icon16/32/48/128.png
tools/
  gen.cs               SDF pixel-art renderer, palette ramps, bevel lighting, PNG export
  rig.cs               Robot rigs, faces, front/side/lying renderers
  themes.cs            Added-theme skins and integrated pixel-art accessories
  anims.cs             All pose builders and animation definitions
  main.cs              Sheet/icon/metadata exporter + previews
  build.ps1            Compiles the generator, exports sprites, concatenates content script
  src/                 01-core.js, 02-behavior.js, 03-ui.js (hand-written content script sources)
  preview/             Generated animation preview strips (not shipped to pages)
  test/                Local harness, screenshots, automated test and headless helpers
```

No Node.js or Python is required. The generator is C# 5 compiled with the `csc.exe` that ships with Windows/.NET Framework 4.x.

## Rebuilding

From `C:\tiny pet bot` in PowerShell:

```powershell
# Recompile the C# generator, re-export all sheets/icons/metadata, rebuild content.js
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\build.ps1

# Same, plus 2× animation preview strips in tools\preview
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\build.ps1 -Preview

# Only concatenate tools\src\*.js into content.js (fast, after JS edits)
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\build.ps1 -ContentOnly
```

### Visual tests

`tools/test/harness.html` is a fake web page that loads the built extension files with a tiny `chrome.*` shim.

```powershell
# Automated interaction test (headless Chrome, virtual time); view tools\test\shots\test.png
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\test\shoot.ps1 -Scenario test -Budget 70000 -Size 760,700 -OutName test.png

# Real-time state screenshots through the DevTools protocol
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\test\snap.ps1 -Scenario panel -Wait 1.5 -OutName panel_rt.png

# REAL extension loaded into headless Brave/Chrome, exercising a live page (walk, pat, drag, sleep, wake)
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\test\e2e.ps1 -Url "https://example.com/" -Soak
powershell -NoProfile -ExecutionPolicy Bypass -File .\tools\test\e2e.ps1 -Url "https://www.google.com/search?q=test&hl=en" -Ua "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36" -ClickAtMouse -ClickX 320 -ClickY 155 -Timeline 14
```

Scenarios: `idle`, `panel`, `about`, `walk`, `arrive`, `pet`, `excited`, `jump`, `curious`, `drag`, `sleep`, `mint`, `midnight`, `iceblue`, `ronaldo`, `halloween`, `christmas`, `test`.

The automated test covers: host/shadow creation, sprite drawing, click → happy, pet-streak → excited, double-click → jump, click-to-walk with side cycle and arrival, drag/land, Settings open/close (button, gear, Escape), panel staying on-screen, sound and auto-sleep toggles, skin switching, size slider, storage save, auto-sleep onset, sleep loop and waking.

## Notes & limits

- **Reduced motion:** with `prefers-reduced-motion: reduce`, cursor eye-tracking, hover curiosity and random idle antics are skipped and CSS transitions are disabled; direct interactions (click-to-walk, petting, dragging) still work.
- **Other browsers:** built for Chromium MV3; tested in Chrome and designed for Brave and Edge, which accept the same unpacked folder. If Brave Shields blocks anything (unlikely — the extension makes no network requests), the pet is bundled locally so it keeps working.
- **Sound:** browsers only allow audio after a user gesture, so the first chirp happens on your first click or drag.
- **Updates:** after editing sources, reload the extension and refresh already-open tabs so the new content script is injected.
- **Sprite changes:** edit `tools/rig.cs`, `tools/themes.cs` or `tools/anims.cs`, run `tools\build.ps1 -Preview`, review `tools\preview\*.png`, then reload the extension.
- **Permissions:** `storage` (sync settings) and `activeTab` (send the toolbar-click message to the current tab). No network requests, analytics or remote code.
