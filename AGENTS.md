# AGENTS.md — Tiny Pixel Pet

A short guide so any model can safely work in this repo within 2 minutes.

## 1. Quick Start (5 Things to Know)

1. **`content.js`, `sprites.js`, `sprites/*.png`, `icons/*.png`, and `tools/gen.exe` are GENERATED.** Never edit them by hand. Edit `tools/src/*.js` or `tools/*.cs` and run `tools\build.ps1`.
2. **JS-only changes are fast:** run `tools\build.ps1 -ContentOnly`. It joins all 7 files in `tools\src\` (sorted by name) into `content.js` inside one IIFE.
3. **Sprite/theme changes require Windows `.NET` `csc.exe`:** `tools\build.ps1` compiles `tools\*.cs` into `tools\gen.exe`, which generates `sprites/*.png`, `sprites.js` (including per-frame accessory anchor `fits`), and `icons/*.png`.
4. **No bundler, no npm, no network calls.** It is a plain Chromium MV3 extension (`storage` + `activeTab` only).
5. **Known trap:** `tools/src/02b-fx.js` is bundled into `content.js`, but nothing creates its canvas or calls its functions. Also `README.md` is outdated in several spots (lists only 3 `tools/src` files and describes Ronaldo Edition as black & gold instead of red/green/gold).

## 2. What This Project Is

A Chromium MV3 browser extension (Brave, Chrome, Edge) that places a pixel-art robot companion (96x120 cells, 8 skins, 26 animations, 126 frames/skin) on every web page. It walks to clicks, reacts to petting/double-clicks/drags/hovers, sleeps after 20s of quiet, plays synthesized WebAudio chirps (no audio files), and unlocks 14 wearable accessories stored locally and synced via `chrome.storage.sync`.

## 3. File Map

- `manifest.json` — **EDIT** — MV3 config (`storage`, `activeTab`, `background.js`, content scripts `sprites.js` + `content.js` on `<all_urls>` at `document_idle`, `web_accessible_resources: sprites/*.png`).
- `background.js` — **EDIT** — Relays toolbar icon click (`chrome.action.onClicked`) as `{ type: "TINY_PET_TOGGLE_PANEL" }`.
- `content.js` — **GENERATED** — Byte-for-byte concatenation of `tools/src/*.js` with `// ---- <file> ----` headers.
- `sprites.js` — **GENERATED** — `window.__TINY_PET_DATA__` (dimensions, `skins`, `order`, `animations`, `fits`).
- `sprites/*.png` — **GENERATED** — 8 atlases (`classic`, `midnight`, `blossom`, `mint`, `iceblue`, `ronaldo`, `halloween`, `christmas`), 12x11 grid of 96x120 cells.
- `icons/icon{16,32,48,128}.png` — **GENERATED** — Classic-head badge icon from `BuildIcons` in `tools/main.cs`.
- `tools/src/01-core.js` — **EDIT** — Constants, settings storage helpers, WebAudio `Sound`, `getSheet()`, frame `player`.
- `tools/src/02-behavior.js` — **EDIT** — State machine, idle/walk/sit/sleep/drag/pet logic, eye tracking, page/pointer/storage/runtime listeners, `applySettings()`.
- `tools/src/02b-fx.js` — **EDIT** (currently unwired/dead) — Particle & `SIUUU!` callout code. See Section 8.
- `tools/src/02c-accessories.js` — **EDIT** — 14-item `ACC_CATALOG`, 6 slots, pixel art (`ACC_PAL`/`ACC_ART`), persistence/merge, progress/unlocks, canvas overlay + preview renderers.
- `tools/src/03-ui.js` — **EDIT** — Shadow DOM CSS/HTML (`PET_CSS`, `PET_HTML`), `SKIN_NOTES`, settings panel, skin tiles, gear positioning, `boot()`.
- `tools/src/04-wardrobe.js` — **EDIT** — Wardrobe dialog CSS/HTML, accessory cards, unlock toast queue, animated preview loop.
- `tools/src/05-boot.js` — **EDIT** — Calls `boot();` and closes the IIFE.
- `tools/gen.cs` — **EDIT** — `Canvas`, `Mat`, `Skin`, SDF primitives, bevel lighting, tilt shear, PNG export.
- `tools/rig.cs` — **EDIT** — Original 4 skins (`BuildSkins`), faces (`DrawFace`), front/side/lying renderers.
- `tools/themes.cs` — **EDIT** — Added 4 skins (`BuildThemeSkins`) and `ThemeArt` hooks (snowflake, Ronaldo red/green/gold `7` + crown, witch hat, Santa hat, left-side sleep Z's).
- `tools/anims.cs` — **EDIT** — `FrameFit` builders, pose builders, all 26 animations (`BuildAnimations`).
- `tools/main.cs` — **EDIT** — Generator entry point: exports atlases (empty-cell guard `<150` px), `sprites.js`, icons, and optional preview strips.
- `tools/build.ps1` — **EDIT** — Compiles `tools/*.cs` -> `tools/gen.exe`, runs it, concatenates `tools/src/*.js` -> `content.js` (UTF-8 no BOM).
- `tools/gen.exe` — **GENERATED** — Compiled sprite generator binary.
- `tools/test/harness.html` — **EDIT** — Local fake page with `chrome.*` shim, screenshot scenarios, `test` suite, and `acctest` suite.
- `tools/test/shoot.ps1` — **EDIT** — Headless Chrome screenshot/test runner using `--virtual-time-budget`.
- `tools/test/snap.ps1` — **EDIT** — Real-time headless Chrome DevTools Protocol screenshot helper.
- `tools/test/e2e.ps1` — **EDIT** — Loads the real unpacked extension in headless Brave/Chrome against a live URL.
- `tools/measure.ps1` — **IGNORE** (dev helper) — Prints ASCII silhouette/row spans from reference images.
- `tools/test/eval_*.js` — **IGNORE** (dev snippets) — Ad-hoc CDP evaluation snippets.
- `tools/preview/`, `tools/refs/`, `tools/test/shots/` — **IGNORE** — Preview renders, art references, test screenshots (`tools/test/shots/_*.png` is gitignored).
- `tiny-pixel-pet-git.zip`, `tiny-pixel-pet-clean.bundle` — **IGNORE** — Old packed repo copies.
- `README.md` — **EDIT** (outdated) — User docs; check against code before trusting.

## 4. How It Works

**Startup & Isolation:** `05-boot.js` calls `boot()` (`03-ui.js`), which guards against duplicate `#tiny-pixel-pet-host`, attaches an `open` Shadow DOM with `all: initial` and `z-index: 2147483647`, sets `pointer-events: none` on the host (`auto` only on the pet canvas and open UI), and swallows UI events (`stopPropagation`) on the shadow root so clicks inside the pet UI do not leak to the page. Page clicks are observed passively on `document` in capture phase (`onDocClick`). `prefers-reduced-motion: reduce` disables eye tracking, hover curiosity, random idle antics, and CSS transitions.

**Main Loop:** `requestAnimationFrame(frame)` calls `tick(now)` (`02-behavior.js`), clamping `dt` to `<= 90` ms and skipping while `document.hidden`. A 40 ms `setInterval` safety net runs `tick()` if rAF is throttled. Each tick advances `player.advance(dt)`, calls `update(dt, now)`, places the canvas via `translate3d`, syncs `host.dataset.mode` / `host.dataset.anim`, and runs `drawPet()` (back accessories -> sprite frame -> front accessories).

**States (`mode`):** `idle`, `walk`, `react`, `sit`, `sleep`, `drag`.
- Page click (`onDocClick`, left button, no modifiers, not defaultPrevented, outside pet host) -> `requestWalk()` -> wakes/stands if needed -> `turn_right`/`turn_left` -> `walk_right`/`walk_left` (`WALK_SPEED = 92`) -> `turn_back_*` -> `happy` -> `idle`.
- Pet click (`onCanvasPointerUp`, drag dist² `<= 30`) -> `doPet()`: wakes/stands if needed, `< 330` ms gap = `jump` (double-click), 3 pats within `3400` ms = `excited`, otherwise `happy`.
- Pet drag (dist² `> 30`) -> `drag` -> release plays `land` -> `idle`.
- Pet hover (`480` ms timer while `idle`) -> `curious`.
- `idle` checks eye-tracking every `120` ms (`eye_left/right/up/down`), picks `randomIdle()` every `3.6–7.0` s (`look`, `curious`, `sit`, `greet`, `hop`), and sleeps after `AUTO_SLEEP_MS` (`20000` ms) when `autoSleep` is on.

**Saved Data:**
- `tinyPetSettings` (`STORAGE_KEY` in `01-core.js`): `{ skin, sound, autoSleep, size }` (`size` 40–80 step 5, default 60). Saved in `chrome.storage.sync`; falls back to `localStorage` only if sync is unavailable/errors.
- `tinyPetAccessories` (`ACC_STORAGE_KEY` in `02c-accessories.js`): `{ v: 1, unlocked: {id: true}, equipped: {slot: id}, stats: { pets, jumps, excited, walks, drops, sleeps, curious, skins: [] } }`. Always writes `localStorage` immediately and syncs to `chrome.storage.sync` (immediate for unlocks/equips, 650 ms debounce for stats). Loads merge via `accMerge()` (max stats, union skins/unlocked).

## 5. Build, Run and Test (Windows CMD)

```cmd
:: Fast rebuild after editing tools\src\*.js
powershell -NoProfile -ExecutionPolicy Bypass -File tools\build.ps1 -ContentOnly

:: Full rebuild after editing tools\*.cs (also overwrites tools\gen.exe, sprites\*, sprites.js, icons\*)
powershell -NoProfile -ExecutionPolicy Bypass -File tools\build.ps1

:: Full rebuild + 2x animation strips in tools\preview\
powershell -NoProfile -ExecutionPolicy Bypass -File tools\build.ps1 -Preview

:: Automated extension tests in headless Chrome (view tools\test\shots\test.png / acc-test.png)
powershell -NoProfile -ExecutionPolicy Bypass -File tools\test\shoot.ps1 -Scenario test -Budget 70000 -Size 760,700 -OutName test.png
powershell -NoProfile -ExecutionPolicy Bypass -File tools\test\shoot.ps1 -Scenario acctest -Budget 70000 -Size 760,700 -OutName acc-test.png

:: Real-time screenshot via Chrome DevTools Protocol
powershell -NoProfile -ExecutionPolicy Bypass -File tools\test\snap.ps1 -Scenario panel -Wait 1.5 -OutName panel_rt.png

:: Real unpacked extension test in headless Brave (or -Browser chrome)
powershell -NoProfile -ExecutionPolicy Bypass -File tools\test\e2e.ps1 -Url "https://example.com/" -Soak
```

**Load / Reload in Brave or Chrome:**
1. Open `brave://extensions` (or `chrome://extensions`), turn on **Developer mode**.
2. Click **Load unpacked** and select `C:\tiny pet bot`.
3. After any code change, click the extension's reload icon and refresh open tabs.
4. Note: content scripts cannot run on `brave://`, `chrome://`, `edge://`, or the Web Store. For local `file://` pages, enable **Allow access to file URLs** on the extension details page.

**Manual Test Checklist:**
- Pet appears bottom-right, starts `idle`, never blocks clicking page links/buttons.
- Click page -> turns, walks with side profile, turns back, hops happy.
- Click pet -> `happy`; 3 rhythmic pats -> `excited`; double-click -> `jump`; drag & drop -> `drag` then `land`.
- Hover near pet -> both gear and wardrobe buttons appear; toolbar icon also toggles Settings.
- Change skin, size, sound, auto-sleep; reload page and confirm settings persist.
- Wait 20s -> `sleep_intro` -> `sleep`; click to wake -> `wake_up`.
- Open Wardrobe, check progress bars, equip/unequip unlocked items across slots, reload to verify persistence.

## 6. Recipes

**Add a theme (skin):**
1. `tools/themes.cs`: add the `Skin` entry in `BuildThemeSkins()` and any art hooks in `ThemeArt` (check `SleepZOnLeft` if a right-side hat overlaps Z's).
2. `tools/main.cs`: append its id to `order` and label to `displayNames` (keep indices aligned).
3. `tools/src/03-ui.js`: add `SKIN_NOTES.<id>` and `.skin-prev--<id>` CSS in `PET_CSS`. Update the hardcoded count text in `.about-body` if desired.
4. `tools/test/harness.html`: update the hardcoded `data.skins.length === 8` and id-list assertion in the `test` scenario (and add scenario support if needed).
5. Run `tools\build.ps1 -Preview`, review `tools\preview\skins.png`, and test.

**Add an accessory:**
1. `tools/src/02c-accessories.js`: add an entry to `ACC_CATALOG` with a unique `id`, `slot` (`hat|face|neck|back|badge|fx`), `rarity`, `req`, and `cond` (`{ key, goal }`, `{ kind: "skins", goal }`, or `{ kind: "all", parts: [...] }`).
2. `tools/src/02c-accessories.js`: add palette to `ACC_PAL` and pixel grid to `ACC_ART`.
3. `tools/src/02c-accessories.js`: wire drawing into the slot handler (`drawAccessoriesBack`, `ACC_HAT_POS`/`accDrawHat`, `accDrawFacewear`, `accDrawNeck`, `accDrawBadge`, or `accDrawFx`) and `drawAccPreview()`. (If animated `fx` preview, also update `accPreviewTick()` in `04-wardrobe.js`.)
4. `tools/test/harness.html`: update hardcoded `14` card count and unlocked-count assertions in `acctest`.
5. Run `tools\build.ps1 -ContentOnly` and test `acctest`.

**Add an animation:**
1. `tools/anims.cs`: in `BuildAnimations(Skin s)`, add a `PetAnim` (`Name`, `Loop`) using `AddFront`, `AddSide`, or `AddLying` so `FrameFit` anchors are generated for accessories. (Keep total frame count fitting the `12`-column grid in `tools/main.cs`; rows auto-compute.)
2. `tools/src/02-behavior.js`: trigger it with `playAnim("<name>", { force: true, onEnd: ... })` or `playReact(...)`.
3. `tools/src/03-ui.js`: update animation count in `.about-body` if desired.
4. Run `tools\build.ps1 -Preview`, check `tools\preview\<name>.png`, and verify `sprites.js` lists it.

## 7. Code Style

Plain ES6 inside a single `"use strict"` IIFE, 2-space indent, semicolons, double quotes, ASCII comments, zero dependencies, and defensive `try/catch` around browser APIs. C# files target C# 5 (for .NET 4.x `csc.exe` — no string interpolation or `?.`). Example from `tools/src/01-core.js`:

```js
function readSettings(cb) {
  if (STORAGE) {
    try {
      STORAGE.get([STORAGE_KEY], (res) => {
        if (chrome.runtime && chrome.runtime.lastError) { cb(null); return; }
        cb((res && res[STORAGE_KEY]) || null);
      });
      return;
    } catch (e) { /* fall through to localStorage */ }
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    cb(raw ? JSON.parse(raw) : null);
  } catch (e) { cb(null); }
}
```

## 8. Known Problems and Fragile Parts

1. **Dead/broken `02b-fx.js` module:** concatenated into `content.js` (384 lines), but `fxCv`/`siuEl` are never created in `buildUi()`, none of `fxInit`/`fxUpdate`/`fxResize`/`fxBurst`/`fxCelebrate`/`fxSkinChanged`/`showSiuuuCallout` are called, `fxPush()` never initializes `life: 0` (so `p.life += s` would be `NaN`), `sprites.js` lacks `pfx`/`spark`/`spark2`/`accent`, and `siuuu` animation does not exist in `tools/anims.cs`.
2. **Missing sound patterns:** `02c-accessories.js` calls `Sound.play("equip")` and `Sound.play("unequip")`, which are missing from `PATTERNS` in `01-core.js` (silent no-op).
3. **Version mismatch:** `manifest.json` says `"2.0.0"`, while `01-core.js` sets `VERSION = "2.1.0"` (shown in About).
4. **Capture-phase page click listener:** `document.addEventListener("click", onDocClick, true)` runs before page handlers, so a page button/link calling `e.preventDefault()` still makes the pet walk over.
5. **Hardcoded UI/test counts & docs drift:** `SKIN_NOTES`, `.skin-prev--*`, `.about-body` ("26 animations and eight skins"), and `harness.html` assertions (`8` skins, exact id list, `14` accessories) must be updated manually. `README.md` is outdated (missing wardrobe/accessories, wrong Ronaldo description, lists only 3 `tools/src` files).
6. **Minor dead code:** `onDocPointerEnter` (`02-behavior.js`), `accUnlockedCount`/`accEquippedCount` (`02c-accessories.js`), and `window.__msg` comment in `harness.html`.
7. **Synthetic hover limitation:** `onDocPointerMove` ignores untrusted events (`!e.isTrusted`), so fake mousemove events will not reveal buttons; hover tests must trigger `pointerenter` on the canvas.
8. **Storage split:** `tinyPetSettings` writes to sync *or* `localStorage`; `tinyPetAccessories` writes to both. In `02c-accessories.js`, rapid `accStat` updates still touch `localStorage` immediately every call.

## 9. Not Confirmed

- Whether `tools\build.ps1`, `tools\gen.exe`, `shoot.ps1`, `snap.ps1`, and `e2e.ps1` currently pass (not run during docs pass; `csc.exe`, Brave, and Chrome x64 paths do exist).
- Whether `sprites/*.png` and `icons/*.png` match the current `tools/*.cs` source visually (images not opened; generator not run).
- Whether `tools/preview/*.png` and `tools/test/shots/*.png` reflect the latest code (images not opened).
- Whether `tools/test/eval_*.js` are still useful or leftover snippets (only headers read).
- Whether `02b-fx.js` was intentionally disconnected or left behind during a merge/rollback (check older commits with `git log -p -- tools/src/02b-fx.js`).
- Live browser behavior of toolbar icon toggle and cross-tab `chrome.storage.sync` updates (not run).

## 10. Working Rules

- One model works at a time.
- Do one step from `PLAN.md`, then stop.
- Change only what that step needs. Don't rewrite, rename or reformat working code, even if you'd do it differently.
- Never edit GENERATED files by hand. Edit the source, then rebuild.
- Ask before adding a library, a browser permission or anything that contacts the internet.
- The pet must never slow down, cover or break the page it's on.
- Never break saved user data. If its format has to change, handle the old format too.
- If the same fix fails twice, stop and explain the problem.
- Never delete files, or use `git push --force`, `git reset --hard`, `git clean` or `git restore`, unless the owner clearly asks.
- Never commit passwords, tokens, API keys or `.env` files.
- Never claim something works if you didn't test it.

## 11. Handoff Rules

**Starting:**
1. Run `git status`. If there are uncommitted changes, stop and tell the owner.
2. Run `git pull`.
3. Read `AGENTS.md`, `PLAN.md` if it exists, and the last 5 commits.
4. Say in 2 lines what you're about to do.

**Finishing:**
1. Rebuild if needed, and test.
2. In `PLAN.md`, tick the step and add: what changed, what was tested, what wasn't, and anything the next model should know.
3. If you learned something that makes `AGENTS.md` wrong or incomplete, fix that part.
4. Commit with a clear message and push to `main`.
5. Tell the owner in simple words how to check it in the browser.
