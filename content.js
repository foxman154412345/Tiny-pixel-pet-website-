// ---- 01-core.js ----
/* Tiny Pixel Pet — content script
 * A hand-built pixel-art companion that lives on every page.
 * Generated from tools/src/*.js by tools/build.ps1 — edit those files, not this one.
 */
(() => {
  "use strict";

  const DATA = window.__TINY_PET_DATA__;
  if (!DATA) return;

  // ---------------------------------------------------------------------------
  // Constants & settings
  // ---------------------------------------------------------------------------
  const VERSION = "2.1.0";
  const ART_W = DATA.cellW, ART_H = DATA.cellH, ASPECT = ART_W / ART_H;
  const SIZE_MIN = 40, SIZE_MAX = 80, SIZE_STEP = 5, SIZE_DEFAULT = 60;
  const AUTO_SLEEP_MS = 20000;
  const WALK_SPEED = 92;
  const STORAGE_KEY = "tinyPetSettings";
  const ACC_STORAGE_KEY = "tinyPetAccessories";
  const DEFAULT_SETTINGS = { skin: "classic", sound: true, autoSleep: true, size: SIZE_DEFAULT };

  const SKINS = {};
  DATA.skins.forEach((s) => { SKINS[s.id] = s; });

  const REDUCED = typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const HAS_CHROME = typeof chrome !== "undefined" && chrome && chrome.runtime &&
    typeof chrome.runtime.getURL === "function";
  const STORAGE = (typeof chrome !== "undefined" && chrome && chrome.storage && chrome.storage.sync)
    ? chrome.storage.sync : null;

  const assetUrl = (p) => (HAS_CHROME ? chrome.runtime.getURL(p) : p);
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);

  function normalizeSettings(raw) {
    const s = Object.assign({}, DEFAULT_SETTINGS);
    if (raw && typeof raw === "object") {
      if (SKINS[raw.skin]) s.skin = raw.skin;
      if (typeof raw.sound === "boolean") s.sound = raw.sound;
      if (typeof raw.autoSleep === "boolean") s.autoSleep = raw.autoSleep;
      if (typeof raw.size === "number" && isFinite(raw.size)) {
        const snapped = Math.round(raw.size / SIZE_STEP) * SIZE_STEP;
        s.size = clamp(snapped, SIZE_MIN, SIZE_MAX);
      }
    }
    return s;
  }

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

  function saveSettings(s) {
    const plain = { skin: s.skin, sound: s.sound, autoSleep: s.autoSleep, size: s.size };
    if (STORAGE) {
      try {
        STORAGE.set({ [STORAGE_KEY]: plain }, () => { void (chrome.runtime && chrome.runtime.lastError); });
        return;
      } catch (e) { /* fall through */ }
    }
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify(plain)); } catch (e) { /* ignore */ }
  }

  // ---------------------------------------------------------------------------
  // Sound — tiny synthesized chirps, no audio files needed
  // ---------------------------------------------------------------------------
  const Sound = (() => {
    let ctx = null;
    let unlocked = false; // true only after a real page gesture (click / pointerdown)

    function unlock() {
      unlocked = true;
      if (!ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try { ctx = new AC(); } catch (e) { ctx = null; return; }
      }
      if (ctx.state === "suspended") {
        try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* ignore */ }
      }
    }

    function tone(c, delay, f0, f1, dur, type, gain) {
      const t0 = c.currentTime + delay;
      const osc = c.createOscillator();
      const g = c.createGain();
      osc.type = type || "triangle";
      osc.frequency.setValueAtTime(f0, t0);
      if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(gain, t0 + Math.min(0.014, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(c.destination);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    }

    const PATTERNS = {
      pet: [[0, 680, 790, 0.07, "triangle", 0.11], [0.075, 900, 1030, 0.09, "triangle", 0.1]],
      greet: [[0, 520, 610, 0.07, "triangle", 0.09], [0.08, 650, 760, 0.07, "triangle", 0.09], [0.16, 820, 980, 0.11, "triangle", 0.1]],
      excited: [[0, 587, 620, 0.075, "triangle", 0.11], [0.08, 740, 780, 0.075, "triangle", 0.11], [0.16, 880, 920, 0.075, "triangle", 0.11], [0.24, 1175, 1230, 0.13, "triangle", 0.12], [0.39, 1568, 1600, 0.16, "sine", 0.08]],
      jump: [[0, 420, 900, 0.13, "triangle", 0.11], [0.14, 900, 620, 0.14, "triangle", 0.09]],
      curious: [[0, 500, 660, 0.13, "triangle", 0.085], [0.15, 620, 790, 0.16, "sine", 0.085]],
      wake: [[0, 380, 560, 0.16, "sine", 0.08], [0.17, 600, 780, 0.15, "triangle", 0.085]],
      sleep: [[0, 540, 430, 0.26, "sine", 0.075], [0.27, 430, 330, 0.32, "sine", 0.065]],
      drop: [[0, 240, 130, 0.11, "triangle", 0.12], [0.09, 560, 660, 0.09, "triangle", 0.085]],
      unlock: [[0, 660, 660, 0.08, "triangle", 0.085], [0.09, 880, 880, 0.08, "triangle", 0.085], [0.18, 1100, 1320, 0.16, "triangle", 0.09], [0.3, 1760, 1760, 0.2, "sine", 0.055]],
      ui: [[0, 760, 760, 0.035, "triangle", 0.055]]
    };

    function play(name) {
      // Never create or resume audio without a user gesture: browsers log
      // "AudioContext was not allowed to start" errors otherwise (even for
      // ambient sounds like falling asleep). Stay silent until unlocked.
      if (!settings.sound || !unlocked || !ctx) return;
      const c = ctx;
      const pattern = PATTERNS[name];
      if (!pattern) return;
      try {
        if (c.state === "suspended") {
          const p = c.resume();
          if (p && p.then) p.then(() => { try { schedule(c, pattern); } catch (e) { /* ignore */ } }, () => {});
          return;
        }
        schedule(c, pattern);
      } catch (e) { /* audio is best-effort */ }
    }

    function schedule(c, pattern) {
      for (let i = 0; i < pattern.length; i++) {
        const n = pattern[i];
        tone(c, n[0], n[1], n[2], n[3], n[4], n[5]);
      }
    }

    return { play, unlock };
  })();

  // ---------------------------------------------------------------------------
  // Sprite sheets & frame player
  // ---------------------------------------------------------------------------
  const sheets = {};

  function getSheet(id) {
    if (!sheets[id]) {
      const img = new Image();
      const rec = { img, ready: false, failed: false, promise: null };
      rec.promise = new Promise((resolve) => {
        img.onload = () => { rec.ready = true; resolve(rec); };
        img.onerror = () => { rec.failed = true; resolve(rec); };
      });
      img.decoding = "async";
      img.src = assetUrl(SKINS[id].sheet);
      sheets[id] = rec;
    }
    return sheets[id];
  }

  // Shared current-animation state, advanced once per rAF tick.
  const player = {
    anim: "idle",
    frames: DATA.animations.idle.frames,
    loop: DATA.animations.idle.loop,
    idx: 0,
    elapsed: 0,
    speed: 1,
    done: false,
    onEnd: null,

    play(name, opts) {
      const def = DATA.animations[name];
      if (!def) return;
      opts = opts || {};
      if (!opts.force && this.anim === name && def.loop) { this.speed = opts.speed || 1; return; }
      this.anim = name;
      this.frames = def.frames;
      this.loop = def.loop;
      this.idx = 0;
      this.elapsed = 0;
      this.speed = opts.speed || 1;
      this.done = false;
      this.onEnd = opts.onEnd || null;
    },

    advance(dt) {
      if (!this.frames) return;
      this.elapsed += dt * this.speed;
      let guard = 0;
      while (guard++ < 12) {
        if (this.idx >= this.frames.length) break;
        const dur = this.frames[this.idx][2];
        if (this.elapsed < dur) break;
        if (this.idx < this.frames.length - 1) {
          this.elapsed -= dur;
          this.idx++;
        } else if (this.loop) {
          this.elapsed %= dur;
          this.idx = 0;
        } else {
          this.elapsed = dur;
          if (!this.done) {
            this.done = true;
            const cb = this.onEnd;
            this.onEnd = null;
            if (cb) cb();
          }
          break;
        }
      }
    }
  };

// ---- 02-behavior.js ----

  // ---------------------------------------------------------------------------
  // Pet state
  // ---------------------------------------------------------------------------
  let settings = normalizeSettings(null);
  let x = 0, y = 0, w = 48, h = 60;
  let mode = "idle";            // idle | walk | react | sit | sleep | drag
  let facing = 0;               // 0 front, 1 right, -1 left
  let walkTarget = null;
  let wantDir = 1;
  let walkPhase = "";           // moving | turning | arrived | petting | landing | sitting | standing | ...
  let pending = null;           // callback to run after stand_up / wake_up
  let sitUntil = 0;
  let nextIdleAt = 0;
  let lastInteract = 0;
  let petStreak = 0, petStreakStart = 0, lastPetAt = -1e9;
  let eyeBucket = "idle";
  let lastEyeCheck = 0;
  let panelOpen = false;
  let isHovering = false, isGearHover = false, isNearMouse = false, nearTimer = 0, hoverTimer = 0;
  let dragCtx = null;
  let lastPlacedKey = "";
  const pointer = { x: -9999, y: -9999, inside: false, lastMove: -1e9 };

  function applySize() {
    h = settings.size;
    w = Math.round(h * ASPECT * 100) / 100;
    canvas.style.width = w + "px";
    canvas.style.height = h + "px";
  }

  function clampGround(tx, ty) {
    const minX = w / 2 + 4;
    const maxX = Math.max(minX, window.innerWidth - w / 2 - 4);
    const minY = h + 6;
    const maxY = Math.max(minY, window.innerHeight - 4);
    return { x: clamp(tx, minX, maxX), y: clamp(ty, minY, maxY) };
  }

  function keepInView() {
    const t = clampGround(x, y);
    x = t.x; y = t.y;
  }

  function placePet(force) {
    const key = Math.round(x) + "," + Math.round(y);
    if (!force && key === lastPlacedKey) { positionGear(); return; }
    lastPlacedKey = key;
    canvas.style.transform = "translate3d(" + Math.round(x - w / 2) + "px," + Math.round(y - h) + "px,0)";
    positionGear();
  }

  function drawPet() {
    const rec = sheets[settings.skin];
    if (!rec || !rec.ready) return;
    const f = player.frames && player.frames[player.idx];
    if (!f) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, ART_W, ART_H);
    drawAccessoriesBack(ctx);
    ctx.drawImage(rec.img, f[0], f[1], ART_W, ART_H, 0, 0, ART_W, ART_H);
    drawAccessoriesFront(ctx);
  }

  function playAnim(name, opts) {
    player.play(name, opts);
    syncState();
  }

  function syncState() {
    if (host.dataset.mode !== mode) host.dataset.mode = mode;
    if (host.dataset.anim !== player.anim) host.dataset.anim = player.anim;
  }

  function sideName(dir) { return dir > 0 ? "right" : "left"; }

  // ---------------------------------------------------------------------------
  // Idle, reactions, sitting, sleeping
  // ---------------------------------------------------------------------------
  function goIdle(restart) {
    mode = "idle";
    facing = 0;
    walkTarget = null;
    walkPhase = "";
    pending = null;
    sitUntil = 0;
    if (restart !== false) {
      eyeBucket = "idle";
      lastEyeCheck = 0;
      playAnim("idle", { force: true });
    }
    nextIdleAt = performance.now() + rand(3600, 7000);
  }

  function finishReact(phase) {
    return () => { if (mode === "react" && walkPhase === phase) goIdle(true); };
  }

  function playReact(anim, phase, sound) {
    pending = null;
    mode = "react";
    facing = 0;
    walkTarget = null;
    satReset();
    walkPhase = phase;
    eyeBucket = "idle";
    playAnim(anim, { force: true, onEnd: finishReact(phase) });
    if (sound) Sound.play(sound);
  }

  function satReset() { sitUntil = 0; }

  function startSit() {
    pending = null;
    mode = "sit";
    facing = 0;
    walkTarget = null;
    satReset();
    walkPhase = "sitting";
    eyeBucket = "idle";
    playAnim("sit_down", {
      force: true,
      onEnd: () => {
        if (mode !== "sit") return;
        playAnim("sit", { force: true });
        sitUntil = performance.now() + rand(3600, 6400);
      }
    });
  }

  function interruptSit(then) {
    if (mode !== "sit") { if (then) then(); return; }
    pending = then || null;
    mode = "react";
    faceFrontAndReset();
    walkPhase = "standing";
    playAnim("stand_up", {
      force: true,
      onEnd: () => {
        const f = pending;
        pending = null;
        facing = 0;
        if (f) f(); else goIdle(true);
      }
    });
  }

  function faceFrontAndReset() {
    facing = 0;
    walkTarget = null;
    satReset();
    eyeBucket = "idle";
    clearTimeout(hoverTimer);
  }

  function startSleep() {
    if (mode === "sleep" || mode === "drag" || dragCtx) return;
    clearTimeout(hoverTimer);
    pending = null;
    mode = "sleep";
    faceFrontAndReset();
    walkPhase = "sleeping";
    satReset();
    petStreak = 0;
    accStat("sleeps");
    playAnim("sleep_intro", {
      force: true,
      onEnd: () => { if (mode === "sleep") playAnim("sleep", { force: true }); }
    });
    Sound.play("sleep");
  }

  function wakeUp(then) {
    if (mode !== "sleep") { if (then) then(); return; }
    pending = then || null;
    clearTimeout(hoverTimer);
    mode = "react";
    faceFrontAndReset();
    walkPhase = "waking";
    playAnim("wake_up", {
      force: true,
      onEnd: () => {
        const f = pending;
        pending = null;
        facing = 0;
        if (f) f(); else goIdle(true);
      }
    });
    Sound.play("wake");
  }

  function playLook() { playReact("look", "react"); }
  function playCurious() { playReact("curious", "react", "curious"); }
  function playGreet() { playReact("greet", "react", "greet"); }
  function playHop() { playReact("hop", "react", "jump"); }

  function randomIdle() {
    const r = Math.random();
    if (r < 0.17) playLook();
    else if (r < 0.42) playCurious();
    else if (r < 0.62) startSit();
    else if (r < 0.78) playGreet();
    else if (r < 0.94) playHop();
    else nextIdleAt = performance.now() + rand(1800, 3200);
  }

  // ---------------------------------------------------------------------------
  // Petting, jumping, excited reactions
  // ---------------------------------------------------------------------------
  function doPet() {
    const now = performance.now();
    lastInteract = now;
    clearTimeout(hoverTimer);
    if (mode === "sleep") { wakeUp(() => doPet()); return; }
    if (mode === "sit") { interruptSit(() => doPet()); return; }
    accStat("pets");

    // Two quick clicks = jump. Three rhythmic pats within ~3.4s = excited.
    if (now - lastPetAt < 330) {
      petStreak = 0;
      lastPetAt = -1e9;
      accStat("jumps");
      playReact("jump", "petting", "jump");
      return;
    }
    if (petStreak === 0 || now - petStreakStart > 3400) { petStreak = 0; petStreakStart = now; }
    lastPetAt = now;
    petStreak++;
    if (petStreak >= 3) {
      petStreak = 0;
      petStreakStart = now;
      accStat("excited");
      playReact("excited", "petting", "excited");
    } else {
      playReact("happy", "petting", "pet");
    }
  }

  // ---------------------------------------------------------------------------
  // Walking
  // ---------------------------------------------------------------------------
  function routeToTarget() {
    if (mode !== "walk" || !walkTarget) return;
    const wantSide = sideName(wantDir);
    if (facing === wantDir) {
      walkPhase = "moving";
      if (player.anim !== "walk_" + wantSide) playAnim("walk_" + wantSide, { force: true, speed: skinSpeedMult() });
      return;
    }
    walkPhase = "turning";
    if (facing !== 0) {
      // We are showing the wrong side profile: come back through the front first.
      const curSide = sideName(facing);
      facing = 0;
      playAnim("turn_back_" + curSide, {
        force: true,
        speed: 1.45,
        onEnd: () => { if (mode === "walk") routeToTarget(); }
      });
      return;
    }
    const turnDir = wantDir;
    playAnim("turn_" + wantSide, {
      force: true,
      speed: 1.35,
      onEnd: () => {
        if (mode !== "walk") return;
        facing = turnDir;
        routeToTarget();
      }
    });
  }

  function startWalkTo(target) {
    const t = clampGround(target.x, target.y);
    const dx = t.x - x, dy = t.y - y;
    if (Math.hypot(dx, dy) < 10) { goIdle(true); return; }
    pending = null;
    mode = "walk";
    walkTarget = t;
    wantDir = dx >= 0 ? 1 : -1;
    walkPhase = "";
    eyeBucket = "idle";
    routeToTarget();
  }

  function retargetWalk(target) {
    const t = clampGround(target.x, target.y);
    walkTarget = t;
    const nd = t.x >= x ? 1 : -1;
    if (nd !== wantDir) {
      wantDir = nd;
      if (walkPhase === "moving") routeToTarget();
    }
  }

  function requestWalk(target) {
    if (dragCtx) return;
    Sound.unlock();
    lastInteract = performance.now();
    clearTimeout(hoverTimer);
    petStreak = 0;
    if (panelOpen) closePanel();
    if (wardrobeOpen) closeWardrobe();
    if (mode === "sleep") { wakeUp(() => startWalkTo(target)); return; }
    if (mode === "sit") { interruptSit(() => startWalkTo(target)); return; }
    if (mode === "walk") { retargetWalk(target); return; }
    walkPhase = "";
    startWalkTo(target);
  }

  function skinSpeedMult() {
    return settings.skin === "mbappe" ? 1.55 : 1;
  }

  function updateWalk(dt) {
    if (walkPhase !== "moving" || !walkTarget) return;
    const dx = walkTarget.x - x, dy = walkTarget.y - y;
    const dist = Math.hypot(dx, dy);
    const spd = WALK_SPEED * (0.8 + 0.2 * (settings.size / SIZE_DEFAULT)) * skinSpeedMult();
    const step = spd * dt / 1000;
    if (dist <= step + 0.5) {
      x = walkTarget.x;
      y = walkTarget.y;
      arrive();
      return;
    }
    x += dx / dist * step;
    y += dy / dist * step;
  }

  function arrive() {
    accStat("walks");
    const arrivedDir = facing;
    mode = "react";
    walkPhase = "arrived";
    walkTarget = null;
    pending = null;
    const settle = () => {
      if (mode === "react" && walkPhase === "arrived") goIdle(true);
    };
    if (arrivedDir === 0) {
      playAnim("happy", { force: true, onEnd: settle });
      return;
    }
    playAnim("turn_back_" + sideName(arrivedDir), {
      force: true,
      speed: 1.45,
      onEnd: () => {
        if (mode !== "react" || walkPhase !== "arrived") return;
        facing = 0;
        playAnim("happy", { force: true, onEnd: settle });
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Eye tracking (idle only)
  // ---------------------------------------------------------------------------
  function computeEyeBucket(now) {
    if (REDUCED || !pointer.inside) return "idle";
    if (now - pointer.lastMove > 1700) return "idle";
    const px = x, py = y - h * 0.62;
    const dx = pointer.x - px, dy = pointer.y - py;
    const dist = Math.hypot(dx, dy);
    if (dist < 36 || dist > 820) return "idle";
    const ax = Math.abs(dx), ay = Math.abs(dy);
    if (ay > ax * 1.05) return dy < 0 ? "up" : "down";
    return dx < 0 ? "left" : "right";
  }

  // ---------------------------------------------------------------------------
  // Per-frame update
  // ---------------------------------------------------------------------------
  function update(dt, now) {
    if (mode === "walk") {
      if (walkPhase === "moving") updateWalk(dt);
    } else if (mode === "sit") {
      if (player.anim === "sit" && sitUntil && now >= sitUntil) interruptSit(null);
    } else if (mode === "idle") {
      if (settings.autoSleep && !panelOpen && !wardrobeOpen && !dragCtx && now - lastInteract > AUTO_SLEEP_MS) {
        startSleep();
      } else {
        if (now - lastEyeCheck > 120) {
          lastEyeCheck = now;
          const b = computeEyeBucket(now);
          if (b !== eyeBucket) {
            eyeBucket = b;
            playAnim(b === "idle" ? "idle" : "eye_" + b, { force: true });
          }
        }
        if (!REDUCED && !panelOpen && !wardrobeOpen && !dragCtx && now >= nextIdleAt) randomIdle();
      }
    }
    player.advance(dt);
    placePet(false);
    syncState();
  }

  let lastTick = 0;

  function tick(now) {
    if (document.hidden) { lastTick = 0; return; }
    if (!lastTick) {
      lastTick = now;
      placePet(false);
      drawPet();
      return;
    }
    let dt = now - lastTick;
    if (dt <= 0) return;
    lastTick = now;
    if (dt > 90) dt = 90; // clamp big jumps after stalls so motion stays smooth
    update(dt, now);
    drawPet();
  }

  function frame() {
    requestAnimationFrame(frame);
    tick(performance.now());
  }

  // ---------------------------------------------------------------------------
  // Hover & drag interactions
  // ---------------------------------------------------------------------------
  function onPetEnter() {
    isHovering = true;
    refreshNear();
    if (REDUCED) return;
    clearTimeout(hoverTimer);
    hoverTimer = setTimeout(() => {
      if (!isHovering || dragCtx || panelOpen || wardrobeOpen) return;
      if (mode !== "idle") return;
      if (performance.now() - lastInteract < 700) return;
      playReact("curious", "curious", "curious");
      accStat("curious");
    }, 480);
  }

  function onPetLeave() {
    isHovering = false;
    clearTimeout(hoverTimer);
    refreshNear();
  }

  function onGearEnter() { isGearHover = true; clearTimeout(hoverTimer); refreshNear(); }
  function onGearLeave() { isGearHover = false; refreshNear(); }

  function onCanvasPointerDown(e) {
    if (dragCtx) return;
    if (typeof e.button === "number" && e.button !== 0) return;
    Sound.unlock();
    clearTimeout(hoverTimer);
    try { e.preventDefault(); } catch (_) { /* ignore */ }
    lastInteract = performance.now();
    dragCtx = {
      pointerId: e.pointerId,
      startX: e.clientX, startY: e.clientY,
      offsetX: e.clientX - x, offsetY: e.clientY - y,
      active: false
    };
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  }

  function onCanvasPointerMove(e) {
    if (!dragCtx || e.pointerId !== dragCtx.pointerId) return;
    if (!dragCtx.active) {
      const dx = e.clientX - dragCtx.startX, dy = e.clientY - dragCtx.startY;
      if (dx * dx + dy * dy > 30) beginDrag();
    }
    if (dragCtx && dragCtx.active) {
      x = clamp(e.clientX - dragCtx.offsetX, w * 0.25, Math.max(w * 0.25, window.innerWidth - w * 0.25));
      y = clamp(e.clientY - dragCtx.offsetY, h * 0.55, window.innerHeight + h * 0.15);
      lastInteract = performance.now();
      placePet(false);
    }
  }

  function beginDrag() {
    if (!dragCtx) return;
    dragCtx.active = true;
    pending = null;
    mode = "drag";
    faceFrontAndReset();
    walkPhase = "dragging";
    petStreak = 0;
    satReset();
    if (panelOpen) closePanel();
    if (wardrobeOpen) closeWardrobe();
    playAnim("drag", { force: true });
    canvas.classList.add("dragging");
  }

  function finishDrag() {
    canvas.classList.remove("dragging");
    accStat("drops");
    const t = clampGround(x, y);
    x = t.x; y = t.y;
    pending = null;
    mode = "react";
    facing = 0;
    walkTarget = null;
    walkPhase = "landing";
    eyeBucket = "idle";
    playAnim("land", {
      force: true,
      onEnd: () => { if (mode === "react" && walkPhase === "landing") goIdle(true); }
    });
    lastInteract = performance.now();
    Sound.play("drop");
    placePet(true);
  }

  function onCanvasPointerUp(e) {
    if (!dragCtx || e.pointerId !== dragCtx.pointerId) return;
    const wasActive = dragCtx.active;
    dragCtx = null;
    try { canvas.releasePointerCapture(e.pointerId); } catch (_) { /* ignore */ }
    if (wasActive) finishDrag();
    else doPet();
  }

  function onCanvasPointerCancel(e) {
    if (!dragCtx || e.pointerId !== dragCtx.pointerId) return;
    const wasActive = dragCtx.active;
    dragCtx = null;
    canvas.classList.remove("dragging");
    if (wasActive) finishDrag();
  }

  // ---------------------------------------------------------------------------
  // Page-level listeners
  // ---------------------------------------------------------------------------
  function isFromPet(e) {
    const path = e.composedPath ? e.composedPath() : [];
    return path.indexOf(host) !== -1;
  }

  function onDocClick(e) {
    if (e.defaultPrevented) return;
    if (typeof e.button === "number" && e.button !== 0) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (isFromPet(e)) return;
    requestWalk({ x: e.clientX, y: e.clientY });
  }

  function onDocPointerDown(e) {
    if (!isFromPet(e)) {
      if (wardrobeOpen) closeWardrobe();
      if (panelOpen) closePanel();
    }
  }

  // The gear button should appear as soon as the cursor gets close to the pet,
  // not only when it lands exactly on the canvas (which also breaks if the pet
  // walks under a resting cursor). Driven from page-level pointermove.
  function pointerNearPet(px, py) {
    const pad = 16;
    const r = canvas.getBoundingClientRect();
    if (px >= r.left - pad && px <= r.right + pad && py >= r.top - pad && py <= r.bottom + pad) return true;
    const g = gearBtn.getBoundingClientRect();
    if (px >= g.left - 10 && px <= g.right + 10 && py >= g.top - 10 && py <= g.bottom + 10) return true;
    if (wardrobeBtn) {
      const wb = wardrobeBtn.getBoundingClientRect();
      if (px >= wb.left - 10 && px <= wb.right + 10 && py >= wb.top - 10 && py <= wb.bottom + 10) return true;
    }
    return false;
  }

  function onDocPointerMove(e) {
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    pointer.inside = true;
    pointer.lastMove = performance.now();
    if (!e.isTrusted) return;
    const nearNow = pointerNearPet(e.clientX, e.clientY);
    let changed = false;
    if (!nearNow && isHovering) { isHovering = false; clearTimeout(hoverTimer); changed = true; }
    if (nearNow !== isNearMouse) { isNearMouse = nearNow; changed = true; }
    if (changed) refreshNear();
  }

  function onDocPointerLeave() {
    pointer.inside = false;
    clearTimeout(hoverTimer);
    isHovering = false;
    isGearHover = false;
    isNearMouse = false;
    refreshNear();
  }
  function onDocPointerEnter(e) { pointer.inside = true; pointer.x = e.clientX; pointer.y = e.clientY; }

  function onDocKeyDown(e) {
    if (e.key !== "Escape" && e.key !== "Esc") return;
    if (wardrobeOpen) {
      e.preventDefault();
      e.stopPropagation();
      closeWardrobe();
      return;
    }
    if (panelOpen) {
      e.preventDefault();
      e.stopPropagation();
      closePanel();
    }
  }

  function onWindowResize() {
    keepInView();
    placePet(true);
    if (panelOpen) positionPanel();
    if (wardrobeOpen) positionWardrobe();
    positionToast();
  }

  function onStorageChanged(changes, area) {
    if (area !== "sync") return;
    if (changes[ACC_STORAGE_KEY]) accOnExternalChange(changes[ACC_STORAGE_KEY].newValue);
    if (changes[STORAGE_KEY]) applySettings(normalizeSettings(changes[STORAGE_KEY].newValue), { persist: false, external: true });
  }

  function onRuntimeMessage(msg, sender, sendResponse) {
    if (msg && msg.type === "TINY_PET_TOGGLE_PANEL") {
      togglePanel();
      try { sendResponse({ ok: true, open: panelOpen }); } catch (_) { /* ignore */ }
    }
  }

  // ---------------------------------------------------------------------------
  // Settings
  // ---------------------------------------------------------------------------
  function applySettings(next, opts) {
    opts = opts || {};
    const prev = settings;
    settings = next;
    const skinChanged = prev.skin !== settings.skin;
    const sizeChanged = prev.size !== settings.size;
    const autoOff = prev.autoSleep && !settings.autoSleep;
    const autoOn = !prev.autoSleep && settings.autoSleep;

    applySize();
    keepInView();
    if (skinChanged || sizeChanged || !opts.init) placePet(true);
    if (skinChanged) {
      accSeeSkin(settings.skin);
      getSheet(settings.skin).promise.then(() => { drawPet(); });
    }
    if (autoOff && mode === "sleep" && !opts.init) wakeUp(null);
    if (!opts.init && (!opts.external || autoOn)) lastInteract = performance.now();
    if (opts.persist !== false) saveSettings(settings);
    if (panel) syncPanel();
  }

  function changeSetting(key, value) {
    const next = Object.assign({}, settings);
    next[key] = value;
    applySettings(normalizeSettings(next), {});
  }

// ---- 02b-fx.js ----

  // ---------------------------------------------------------------------------
  // Theme particles, celebration bursts & SIUUU callout
  // (lightweight canvas layer inside the shadow root, pointer-events: none)
  // ---------------------------------------------------------------------------
  let fxCv = null, fxCtx = null;
  let fxW = 0, fxH = 0, fxDpr = 1, fxDirty = false;
  const fxParts = [];
  let fxEmitAt = 0;

  let siuEl = null, siuTimer = 0, siuVisible = false;

  const FX_RATE = {
    sparks: 150, motes: 190, hearts: 330, sparkles: 170, stars: 250, snow: 125,
    embers: 115, orbit: 120, confetti: 140, spooky: 170, festive: 120, bolts: 260
  };
  const FX_AMBIENT_CAP = 44;
  const FX_HARD_CAP = 120;

  const FX_HEART = [".X.X.", "XXXXX", ".XXX.", "..X.."];
  const FX_BAT_A = ["X.....X", "XX.X.XX", "XXXoXXX", ".XX.XX."];
  const FX_BAT_B = [".X...X.", "XXX.XXX", "XXXoXXX", ".XX.XX."];
  const FX_BOLT = ["..XX", ".XX.", "XXX.", ".XX.", ".XX.", "..XX", "..X."];

  function fxPush(p) {
    if (fxParts.length >= FX_HARD_CAP) fxParts.splice(0, fxParts.length - FX_HARD_CAP + 1);
    fxParts.push(p);
  }

  function fxInit() {
    if (!fxCv) return;
    fxCtx = fxCv.getContext("2d");
    fxResize();
    fxEmitAt = performance.now() + 250;
  }

  function fxResize() {
    if (!fxCv) return;
    fxDpr = Math.min(2, window.devicePixelRatio || 1);
    fxW = Math.max(1, window.innerWidth);
    fxH = Math.max(1, window.innerHeight);
    fxCv.width = Math.round(fxW * fxDpr);
    fxCv.height = Math.round(fxH * fxDpr);
    fxCv.style.width = fxW + "px";
    fxCv.style.height = fxH + "px";
    for (let i = fxParts.length - 1; i >= 0; i--) if (fxParts[i].anchor) fxParts.splice(i, 1);
    fxDirty = true;
  }

  function fxPick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }

  // ---- ambient emitter (one particle per call; called on a themed cadence) ----
  function fxAmbient(sk) {
    if (fxParts.length >= FX_AMBIENT_CAP) return;
    const pfx = sk.pfx;
    const c1 = sk.spark || "#FFC13D", c2 = sk.spark2 || "#FFF0A6";
    const acc = sk.accent || c1;
    const r = Math.random();
    let p;

    if (pfx === "sparks") {
      const side = r < 0.5 ? -1 : 1;
      fxPush({ kind: r < 0.28 ? "plus" : "dot", x: x + side * rand(w * 0.16, w * 0.58), y: y - rand(h * 0.12, h * 0.92),
        vx: rand(-9, 9), vy: rand(-42, -18), g: 10, ttl: rand(0.6, 1.1), size: rand(2, 3),
        color: r < 0.6 ? c1 : c2, color2: "#FFFFFF", phase: rand(0, 6.28), twinkle: rand(8, 13), fadeIn: 0.12 });
    } else if (pfx === "motes") {
      fxPush({ kind: r < 0.26 ? "plus" : "dot", x: x + rand(-w * 0.62, w * 0.62), y: y - rand(h * 0.16, h * 1.05),
        vx: rand(-5, 5), vy: rand(-20, -8), g: -2, ttl: rand(1.3, 2.4), size: rand(2, 3.4),
        color: r < 0.55 ? c1 : acc, color2: c2, alpha: rand(0.45, 0.9), sway: rand(6, 14), swayF: rand(2, 3.4),
        phase: rand(0, 6.28), twinkle: rand(5, 9), fadeIn: 0.3 });
    } else if (pfx === "hearts") {
      fxPush({ kind: "heart", x: x + rand(-w * 0.5, w * 0.5), y: y - rand(h * 0.12, h * 0.88),
        vx: rand(-7, 7), vy: rand(-34, -18), g: -3, ttl: rand(1.5, 2.5), size: r < 0.3 ? 3 : 2,
        color: fxPick([c1, acc, "#FF9EC4", "#FFB6D5", "#FFE4F0"]), alpha: 0.95,
        sway: rand(8, 16), swayF: rand(2.2, 3.4), phase: rand(0, 6.28), fadeIn: 0.25 });
    } else if (pfx === "sparkles") {
      fxPush({ kind: r < 0.72 ? "plus" : "dot", x: x + rand(-w * 0.62, w * 0.62), y: y - rand(h * 0.12, h * 0.95),
        vx: rand(-6, 6), vy: rand(-26, -8), g: 0, ttl: rand(0.6, 1.15), size: rand(2, 4.2),
        color: r < 0.65 ? acc : c1, color2: "#FFFFFF", twinkle: rand(14, 22), phase: rand(0, 6.28), fadeIn: 0.12 });
    } else if (pfx === "stars") {
      fxPush({ kind: r < 0.68 ? "star" : "dot", x: x + rand(-w * 0.64, w * 0.64), y: y - rand(h * 0.12, h * 0.98),
        vx: rand(-6, 6), vy: rand(-22, -8), g: 0, ttl: rand(0.9, 1.7), size: rand(2, 3.7),
        color: r < 0.58 ? c1 : c2, color2: "#FFFFFF", twinkle: rand(10, 16), phase: rand(0, 6.28), fadeIn: 0.16 });
    } else if (pfx === "snow") {
      fxPush({ kind: "flake", x: x + rand(-w * 0.8, w * 0.8), y: (y - h) - rand(6, 26),
        vx: rand(-5, 5), vy: rand(18, 34), g: 0, ttl: rand(2.2, 3.4), size: rand(2, 3.2),
        color: fxPick([c1, "#FFFFFF", "#DDF5FF", acc]), color2: "#FFFFFF", alpha: rand(0.7, 1),
        sway: rand(8, 16), swayF: rand(1.6, 2.6), phase: rand(0, 6.28), fadeIn: 0.2 });
    } else if (pfx === "embers") {
      fxPush({ kind: r < 0.38 ? "plus" : "dot", x: x + rand(-w * 0.56, w * 0.56), y: y - rand(h * 0.08, h * 0.86),
        vx: rand(-11, 11), vy: rand(-54, -24), g: -6, ttl: rand(0.55, 1.05), size: rand(2, 3.2),
        color: fxPick([c1, c2, acc, "#FF5A44"]), color2: "#FFF3C8", twinkle: rand(10, 16), phase: rand(0, 6.28), fadeIn: 0.1 });
    } else if (pfx === "orbit") {
      if (r < 0.72) {
        fxPush({ kind: "orbit", anchor: true, ang: rand(0, 6.28), rx: w * 0.62 + rand(-2, 10), ry: h * 0.34 + rand(-3, 8),
          spin: (r < 0.36 ? -1 : 1) * rand(1.5, 2.4), ttl: rand(1.8, 3.0), size: rand(2, 3.6),
          color: r < 0.4 ? c1 : c2, color2: "#FFFFFF", alpha: rand(0.7, 1), phase: rand(0, 6.28), twinkle: rand(9, 14), fadeIn: 0.28 });
      } else {
        fxPush({ kind: "dot", x: x + rand(-w * 0.7, w * 0.7), y: y - rand(h * 0.15, h * 1.0),
          vx: rand(-8, 8), vy: rand(-16, -4), g: 0, ttl: rand(0.9, 1.6), size: rand(2, 3),
          color: fxPick([c1, c2, "#FFFFFF", acc]), alpha: rand(0.55, 0.95), fadeIn: 0.25 });
      }
    } else if (pfx === "confetti") {
      fxPush({ kind: "confetti", x: x + rand(-w * 0.62, w * 0.62), y: y - rand(h * 0.06, h * 0.96),
        vx: rand(-15, 15), vy: rand(-44, -14), g: 38, ttl: rand(1.2, 2.2), size: rand(2.5, 4.5),
        color: fxPick([c1, c2, "#FFFFFF", acc, "#C9A227"]), alpha: 0.95,
        sway: rand(10, 20), swayF: rand(3, 5), phase: rand(0, 6.28), spin: rand(4, 9), fadeIn: 0.15 });
    } else if (pfx === "spooky") {
      if (r < 0.14) {
        fxPush({ kind: "bat", x: x + rand(-w * 0.72, w * 0.72), y: y - rand(h * 0.42, h * 0.95),
          vx: (r < 0.07 ? -1 : 1) * rand(12, 22), vy: rand(-8, 2), g: 0, ttl: rand(2.2, 3.2), size: 2,
          color: "#5B3F9E", color2: "#FF9A3A", phase: rand(0, 6.28), sway: rand(6, 12), swayF: rand(3, 4.5), fadeIn: 0.2 });
      } else if (r < 0.72) {
        fxPush({ kind: "dot", x: x + rand(-w * 0.58, w * 0.58), y: y - rand(h * 0.1, h * 0.95),
          vx: rand(-6, 6), vy: rand(-22, -9), g: -2, ttl: rand(1.1, 1.9), size: rand(3, 5),
          color: r < 0.5 ? "#B57CFF" : "#8C5CE0", alpha: rand(0.3, 0.55), sway: rand(8, 15), swayF: rand(2.2, 3.6),
          phase: rand(0, 6.28), fadeIn: 0.3 });
      } else {
        fxPush({ kind: r < 0.3 ? "plus" : "dot", x: x + rand(-w * 0.58, w * 0.58), y: y - rand(h * 0.12, h * 0.9),
          vx: rand(-8, 8), vy: rand(-36, -16), g: 6, ttl: rand(0.7, 1.2), size: rand(2, 3.2),
          color: fxPick([c1, c2, acc]), color2: "#FFF3C8", twinkle: rand(9, 14), phase: rand(0, 6.28), fadeIn: 0.1 });
      }
    } else if (pfx === "festive") {
      if (r < 0.58) {
        fxPush({ kind: "flake", x: x + rand(-w * 0.8, w * 0.8), y: (y - h) - rand(6, 26),
          vx: rand(-5, 5), vy: rand(18, 34), g: 0, ttl: rand(2.2, 3.4), size: rand(2, 3.2),
          color: fxPick(["#FFFFFF", "#F4FAFF", "#FFE6E0", "#D8ECFF"]), color2: "#FFFFFF", alpha: rand(0.75, 1),
          sway: rand(8, 16), swayF: rand(1.6, 2.6), phase: rand(0, 6.28), fadeIn: 0.2 });
      } else if (r < 0.86) {
        fxPush({ kind: "confetti", x: x + rand(-w * 0.6, w * 0.6), y: y - rand(h * 0.15, h * 0.95),
          vx: rand(-14, 14), vy: rand(-38, -14), g: 30, ttl: rand(1.1, 1.9), size: rand(2.5, 4),
          color: fxPick([c1, "#FFFFFF", "#FFD24A", "#2FA968", acc]), alpha: 0.95,
          sway: rand(8, 16), swayF: rand(3, 4.6), phase: rand(0, 6.28), spin: rand(4, 8), fadeIn: 0.15 });
      } else {
        fxPush({ kind: "plus", x: x + rand(-w * 0.6, w * 0.6), y: y - rand(h * 0.15, h * 0.95),
          vx: rand(-6, 6), vy: rand(-24, -10), g: 0, ttl: rand(0.7, 1.2), size: rand(2, 3.4),
          color: fxPick([c2, "#FFD24A", "#FFFFFF"]), color2: "#FFFFFF", twinkle: rand(12, 18), phase: rand(0, 6.28), fadeIn: 0.12 });
      }
    } else if (pfx === "bolts") {
      if (r < 0.55) {
        fxPush({ kind: "bolt", x: x + (r < 0.28 ? -1 : 1) * rand(w * 0.3, w * 0.68), y: y - rand(h * 0.22, h * 0.96),
          vx: rand(-4, 4), vy: rand(-16, -4), g: 0, ttl: rand(0.2, 0.46), size: r < 0.2 ? 2 : 1,
          color: fxPick(["#4FF0FF", "#E6FFFF", "#2CE1F6"]), flip: r < 0.4 ? -1 : 1, phase: rand(0, 6.28), fadeIn: 0.02 });
      } else {
        fxPush({ kind: r < 0.7 ? "dot" : "plus", x: x + rand(-w * 0.62, w * 0.62), y: y - rand(h * 0.14, h * 0.95),
          vx: rand(-8, 8), vy: rand(-30, -12), g: 0, ttl: rand(0.4, 0.8), size: rand(2, 3),
          color: r < 0.5 ? c1 : c2, color2: "#FFFFFF", twinkle: rand(16, 24), phase: rand(0, 6.28), fadeIn: 0.06 });
      }
    }
  }

  // ---- burst helper ----
  function fxBurstAt(cx, cy, count, sk, spread) {
    const pfx = sk.pfx;
    const pal = [sk.spark || "#FFC13D", sk.spark2 || "#FFF0A6", sk.accent || "#FFB32C", "#FFFFFF"];
    for (let i = 0; i < count; i++) {
      let kind;
      if (pfx === "hearts") kind = Math.random() < 0.68 ? "heart" : "plus";
      else if (pfx === "snow" || pfx === "festive") kind = Math.random() < 0.65 ? "flake" : "confetti";
      else if (pfx === "confetti") kind = Math.random() < 0.7 ? "confetti" : "plus";
      else if (pfx === "stars" || pfx === "orbit" || pfx === "sparkles") kind = Math.random() < 0.7 ? "star" : "dot";
      else if (pfx === "bolts") kind = Math.random() < 0.35 ? "bolt" : "plus";
      else kind = Math.random() < 0.5 ? "plus" : "dot";
      const ang = rand(0, Math.PI * 2);
      const spd = rand(0.35, 1) * (spread || 105);
      fxPush({
        kind: kind,
        x: cx + Math.cos(ang) * rand(0, w * 0.28),
        y: cy + Math.sin(ang) * rand(0, h * 0.2) - h * 0.25 * Math.random(),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - rand(10, 46),
        g: kind === "confetti" || kind === "heart" || kind === "flake" ? 62 : 34,
        ttl: rand(0.6, 1.15),
        size: kind === "heart" ? 2 : kind === "confetti" ? rand(3, 5) : kind === "flake" ? rand(2, 3.4) : rand(2, 3.8),
        color: kind === "flake" ? fxPick(["#FFFFFF", "#DDF5FF", sk.spark || "#FFFFFF"]) : fxPick(pal),
        color2: "#FFFFFF",
        alpha: 1,
        phase: rand(0, 6.28),
        twinkle: rand(14, 22),
        spin: rand(4, 9),
        flip: Math.random() < 0.5 ? -1 : 1,
        fadeIn: 0.04
      });
    }
  }

  const FX_BURST_COUNTS = { happy: 8, excited: 15, siuuu: 12, greet: 6, curious: 5, look: 2, hop: 6, jump: 7, land: 4 };

  function fxBurst(anim) {
    if (REDUCED || !fxCtx) return;
    const sk = SKINS[settings.skin] || DATA.skins[0];
    const cx = x, cy = y - h * 0.56;
    fxBurstAt(cx, cy, FX_BURST_COUNTS[anim] || 4, sk, anim === "excited" || anim === "siuuu" ? 125 : 95);
  }

  function fxCelebrate() {
    if (REDUCED || !fxCtx) return;
    const cx = x, cy = y - h * 0.62;
    const golds = ["#FFD24A", "#FFF2B0", "#FFFFFF", "#F2B21E", "#E5A100", "#FFE27A"];
    for (let i = 0; i < 30; i++) {
      fxPush({
        kind: i % 5 === 0 ? "star" : "confetti",
        x: cx + rand(-w * 0.34, w * 0.34),
        y: cy + rand(-h * 0.25, h * 0.2),
        vx: rand(-105, 105),
        vy: rand(-165, -55),
        g: 175,
        ttl: rand(0.9, 1.65),
        size: i % 5 === 0 ? rand(2.4, 3.6) : rand(3, 5.5),
        color: fxPick(golds),
        color2: "#FFFFFF",
        alpha: 1,
        phase: rand(0, 6.28),
        spin: rand(5, 11),
        twinkle: rand(16, 24),
        fadeIn: 0.03
      });
    }
  }

  // ---- SIUUU! callout ----
  function showSiuuuCallout() {
    if (!siuEl) return;
    siuVisible = true;
    clearTimeout(siuTimer);
    siuEl.classList.add("show");
    positionSiuuu();
    siuTimer = setTimeout(() => {
      siuVisible = false;
      if (siuEl) siuEl.classList.remove("show", "below");
    }, 1650);
  }

  function hideSiuuuCallout() {
    clearTimeout(siuTimer);
    siuVisible = false;
    if (siuEl) siuEl.classList.remove("show", "below");
  }

  function positionSiuuu() {
    if (!siuEl || !siuVisible) return;
    const below = y - h - 42 < 4;
    const left = clamp(x, 52, Math.max(52, window.innerWidth - 52));
    const top = below ? Math.min(window.innerHeight - 10, y + 14) : Math.max(30, y - h - 6);
    siuEl.style.left = Math.round(left) + "px";
    siuEl.style.top = Math.round(top) + "px";
    siuEl.classList.toggle("below", below);
  }

  // Called from applySettings whenever the active theme changes.
  function fxSkinChanged(animate) {
    hideSiuuuCallout();
    fxParts.length = 0;
    fxDirty = true;
    fxEmitAt = performance.now() + 140;
    if (animate && !REDUCED && fxCtx) {
      const sk = SKINS[settings.skin] || DATA.skins[0];
      fxBurstAt(x, y - h * 0.55, 12, sk, 95);
    }
  }

  // ---- per-frame simulation + drawing ----
  function fxUpdate(dt, now) {
    if (!fxCtx) return;
    const sk = SKINS[settings.skin] || DATA.skins[0];
    if (!REDUCED) {
      const base = FX_RATE[sk.pfx] || 160;
      const sleepMul = mode === "sleep" ? 2.2 : 1;
      if (now >= fxEmitAt) {
        fxEmitAt = now + base * sleepMul * rand(0.75, 1.3);
        fxAmbient(sk);
      }
    }

    const s = dt / 1000;
    for (let i = fxParts.length - 1; i >= 0; i--) {
      const p = fxParts[i];
      p.life += s;
      if (p.life >= p.ttl) { fxParts.splice(i, 1); continue; }
      if (p.anchor) {
        p.ang += p.spin * s;
        p.x = x + Math.cos(p.ang) * p.rx;
        p.y = (y - h * 0.5) + Math.sin(p.ang) * p.ry;
        continue;
      }
      if (p.g) p.vy += p.g * s;
      const sway = p.sway ? Math.sin(p.life * p.swayF + p.phase) * p.sway : 0;
      p.x += (p.vx + sway) * s;
      p.y += p.vy * s;
    }

    const c = fxCtx;
    if (fxParts.length) {
      c.setTransform(fxDpr, 0, 0, fxDpr, 0, 0);
      c.clearRect(0, 0, fxW, fxH);
      for (let i = 0; i < fxParts.length; i++) fxDrawPart(c, fxParts[i]);
      c.globalAlpha = 1;
      fxDirty = true;
    } else if (fxDirty) {
      c.setTransform(fxDpr, 0, 0, fxDpr, 0, 0);
      c.clearRect(0, 0, fxW, fxH);
      fxDirty = false;
    }
    if (siuVisible) positionSiuuu();
  }

  function fxGlyph(c, px, py, rows, cs, color, color2, flip) {
    const hgt = rows.length, wid = rows[0].length;
    const ox = Math.round(px - (wid * cs) / 2), oy = Math.round(py - (hgt * cs) / 2);
    c.fillStyle = color;
    for (let r = 0; r < hgt; r++) {
      const row = rows[r];
      for (let q = 0; q < wid; q++) {
        const ch = row.charAt(q);
        if (ch === ".") continue;
        if (ch === "o" && color2) c.fillStyle = color2;
        else if (c.fillStyle !== color) c.fillStyle = color;
        const col = flip ? (wid - 1 - q) : q;
        c.fillRect(ox + col * cs, oy + r * cs, cs, cs);
      }
    }
    c.fillStyle = color;
  }

  function fxDrawPart(c, p) {
    const t = p.life / p.ttl;
    const fi = p.fadeIn == null ? Math.min(0.16, p.ttl * 0.25) : p.fadeIn;
    const fo = Math.min(p.ttl * 0.45, 0.35);
    let a = (p.alpha == null ? 1 : p.alpha) * Math.min(1, fi > 0 ? p.life / fi : 1, fo > 0 ? (p.ttl - p.life) / fo : 1);
    if (p.kind === "bolt") a *= 0.55 + 0.45 * Math.abs(Math.sin(p.life * 46 + p.phase));
    a = clamp(a, 0, 1);
    if (a <= 0.012) return;
    c.globalAlpha = a;

    const px = Math.round(p.x), py = Math.round(p.y);
    const kind = p.kind;

    if (kind === "dot") {
      const sz = Math.max(2, Math.round(p.size));
      c.fillStyle = p.color;
      c.fillRect(px - Math.floor(sz / 2), py - Math.floor(sz / 2), sz, sz);
      if (p.color2 && sz >= 4) {
        c.fillStyle = p.color2;
        c.fillRect(px - Math.floor(sz / 2) + 1, py - Math.floor(sz / 2) + 1, sz - 2, sz - 2);
      }
    } else if (kind === "plus" || kind === "star" || kind === "flake" || kind === "orbit") {
      const k = Math.max(1, Math.round(p.size * (0.68 + 0.32 * Math.sin(p.phase + p.life * (p.twinkle || 10)))));
      c.fillStyle = p.color;
      c.fillRect(px - k, py - 1, k * 2, 2);
      c.fillRect(px - 1, py - k, 2, k * 2);
      if (kind === "flake") {
        const d = Math.max(1, Math.round(k * 0.72));
        c.fillRect(px - d - 1, py - d - 1, 2, 2);
        c.fillRect(px + d - 1, py - d - 1, 2, 2);
        c.fillRect(px - d - 1, py + d - 1, 2, 2);
        c.fillRect(px + d - 1, py + d - 1, 2, 2);
      } else if (kind === "star" && k >= 3) {
        const d = k - 1;
        c.fillStyle = p.color2 || p.color;
        c.fillRect(px - d, py - d, 1, 1);
        c.fillRect(px + d, py - d, 1, 1);
        c.fillRect(px - d, py + d, 1, 1);
        c.fillRect(px + d, py + d, 1, 1);
      }
      if (p.color2) {
        c.fillStyle = p.color2;
        c.fillRect(px - 1, py - 1, 2, 2);
      }
    } else if (kind === "heart") {
      const cs = p.size >= 3 ? 3 : 2;
      fxGlyph(c, px, py, FX_HEART, cs, p.color, p.color2, false);
    } else if (kind === "confetti") {
      const ph = (p.phase || 0) + p.life * (p.spin || 6);
      const fw = Math.max(1, Math.round(p.size * (0.35 + 0.65 * Math.abs(Math.cos(ph)))));
      const fh = Math.max(2, Math.round(p.size));
      c.fillStyle = p.color;
      c.fillRect(px - Math.floor(fw / 2), py - Math.floor(fh / 2), fw, fh);
    } else if (kind === "bolt") {
      fxGlyph(c, px, py, FX_BOLT, p.size >= 2 ? 2 : 1, p.color, null, p.flip < 0);
    } else if (kind === "bat") {
      const frame = (Math.floor(p.life * 9 + p.phase) % 2) === 0 ? FX_BAT_A : FX_BAT_B;
      fxGlyph(c, px, py, frame, 2, p.color, p.color2, p.vx < 0);
    }
  }

// ---- 02c-accessories.js ----

  // ---------------------------------------------------------------------------
  // Unlockable accessories: catalog, progress, persistence & pixel-art overlay
  // ---------------------------------------------------------------------------
  const ACC_SLOTS = ["hat", "face", "neck", "back", "badge", "fx"];
  const ACC_SLOT_LABEL = { hat: "Hat", face: "Eyewear", neck: "Neckwear", back: "Back", badge: "Badge", fx: "Effect" };
  const ACC_RARITY_LABEL = { common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic", legendary: "Legendary" };
  const ACC_STAT_KEYS = ["pets", "jumps", "excited", "walks", "drops", "sleeps", "curious"];
  const ACC_OUTLINE = "#20254a";

  // Each accessory belongs to one slot, so exactly one item per slot can be
  // worn at a time (hats, eyewear, neckwear, back, badge and effects mix freely).
  const ACC_CATALOG = [
    { id: "party", name: "Party Hat", slot: "hat", rarity: "common", req: "Pet your pet 30 times", cond: { key: "pets", goal: 30 } },
    { id: "beanie", name: "Cozy Beanie", slot: "hat", rarity: "uncommon", req: "Let your pet nap 4 times", cond: { key: "sleeps", goal: 4 } },
    { id: "wizard", name: "Wizard Hat", slot: "hat", rarity: "rare", req: "Pick up and gently drop your pet 8 times", cond: { key: "drops", goal: 8 } },
    { id: "crown", name: "Royal Crown", slot: "hat", rarity: "legendary", req: "Reach 180 total pats", cond: { key: "pets", goal: 180 } },
    { id: "round_glasses", name: "Round Glasses", slot: "face", rarity: "common", req: "Try on 4 different skins", cond: { kind: "skins", goal: 4 } },
    { id: "sunglasses", name: "Pixel Sunglasses", slot: "face", rarity: "rare", req: "Reach 6 excited celebrations", cond: { key: "excited", goal: 6 } },
    { id: "bow", name: "Cute Bow", slot: "neck", rarity: "common", req: "Walk your pet to 6 page clicks", cond: { key: "walks", goal: 6 } },
    { id: "scarf", name: "Cozy Scarf", slot: "neck", rarity: "uncommon", req: "Walk your pet to 16 page clicks", cond: { key: "walks", goal: 16 } },
    { id: "wings", name: "Little Wings", slot: "back", rarity: "epic", req: "Make your pet jump 20 times", cond: { key: "jumps", goal: 20 } },
    { id: "star", name: "Gold Star", slot: "badge", rarity: "common", req: "Make your pet jump 5 times", cond: { key: "jumps", goal: 5 } },
    { id: "football", name: "Football Badge", slot: "badge", rarity: "rare", req: "Reach 10 excited celebrations", cond: { key: "excited", goal: 10 } },
    { id: "medal", name: "All-Rounder Medal", slot: "badge", rarity: "legendary", req: "75 pats, 12 walks, 3 naps, 5 excited cheers and 6 gentle drops", cond: { kind: "all", parts: [{ key: "pets", goal: 75 }, { key: "walks", goal: 12 }, { key: "sleeps", goal: 3 }, { key: "excited", goal: 5 }, { key: "drops", goal: 6 }] } },
    { id: "sparkles", name: "Sparkles", slot: "fx", rarity: "rare", req: "Reach 90 total pats", cond: { key: "pets", goal: 90 } },
    { id: "float_stars", name: "Floating Stars", slot: "fx", rarity: "epic", req: "Let your pet get curious 12 times (hover nearby)", cond: { key: "curious", goal: 12 } }
  ];
  const ACC_BY_ID = {};
  ACC_CATALOG.forEach((a, i) => { a.index = i; ACC_BY_ID[a.id] = a; });

  // ---- Palette & pixel grids (rows of single-character cells) ----
  const ACC_PAL = {
    gold: { W: "#fff6c7", Y: "#ffd24a", y: "#f0a91f", o: "#b96f0a", R: "#ff5f6d", B: "#58b7ff", G: "#5fd68a" },
    party: { B: "#3f8cff", C: "#9fd0ff", D: "#2b63d6", W: "#f6f9ff", Y: "#ffd24a", y: "#e59a1c", p: "#fff4b8" },
    wizard: { P: "#7a4bd1", p: "#a27cf0", V: "#4b2a96", O: "#ff9f2e", o: "#d9741a", Y: "#ffd24a", S: "#ffe58a" },
    beanie: { B: "#3f7fe8", L: "#6fa7ff", D: "#2756b8", C: "#f2f5ff" },
    round: { k: "#262b52", g: "rgba(170,225,255,0.30)", w: "rgba(255,255,255,0.85)" },
    shades: { k: "#07080f", B: "#151929", H: "#56618f", w: "rgba(255,255,255,0.75)" },
    bow: { P: "#ff7fb4", p: "#ffc4de", D: "#d9508c", K: "#9c2e62" },
    scarf: { C: "#fff1d6", c: "#e3c59b", R: "#e2463b", r: "#ff7b70", Y: "#ffd24a", y: "#e0a028" },
    wings: { W: "#fffdf4", w: "#e4ecf8" },
    star: { W: "#fffbe0", Y: "#ffd24a", y: "#f0a91f", o: "#b96f0a" },
    football: { W: "#ffffff", w: "#c9d4e8", K: "#1b1f33", g: "#8fa0bf" },
    medal: { B: "#3b7be0", b: "#78aaff", Y: "#ffd24a", W: "#fff3b8", y: "#e2a01f", o: "#a35f08" },
    fx: { X: "#ffd24a", H: "#fff4b8" }
  };

  const ACC_ART = {
    crown: { pal: "gold", rows: [
      "..Y....Y....Y.",
      "..Y....Y....Y.",
      ".YY...YYY...YY",
      ".YY...YYY...YY",
      "YYY..YYYY..YYY",
      "YYY..YYYY..YYY",
      "WYYWYYWYYWYYWY",
      "YRYYYBYYYRYYYG",
      "yyyyyyyyyyyyyy"
    ] },
    party: { pal: "party", rows: [
      ".....pWp.....",
      ".....YYY.....",
      "......D......",
      ".....BDW.....",
      "....BBDWW....",
      "...BBDWWWW...",
      "..BBBDWWWWW..",
      ".BBBDDWWWWWW.",
      "WYYYWYYYWYYYW",
      "yyyyyyyyyyyyy"
    ] },
    wizard: { pal: "wizard", rows: [
      "..........pp........",
      ".........pPP........",
      ".........pSPV.......",
      "........pPPPV.......",
      ".......pPPSPV.......",
      "......pPPPPPV.......",
      ".....pPPPSPPV.......",
      "...oOOOOOOYYOOOO....",
      "..pPPPPPPPPPPPPPV...",
      "pPPPPPPPPPPPPPPPPPPV",
      ".VVVVVVVVVVVVVVVVVV."
    ] },
    beanie: { pal: "beanie", rows: [
      ".......DDD.......",
      ".....DDLLLDD.....",
      "....DLLBLLLDD....",
      "...DLLBBLLLDDD...",
      "..DLLBBBLLLLDDD..",
      "..DLBBBLLLLLDDD..",
      ".DLLBBBLLLLLLDDD.",
      "CCCCCCCCCCCCCCCCC",
      "BLBBBLBBBLBBBLBBB",
      "BBDBBBDBBBDBBBDBB",
      "DDDDDDDDDDDDDDDDD"
    ] },
    lensRound: { pal: "round", rows: [
      "..kkkk..",
      ".kggggk.",
      "kgwwgggk",
      "kgwggggk",
      "kggggggk",
      ".kggggk.",
      "..kkkk.."
    ] },
    lensShade: { pal: "shades", rows: [
      "kkkkkkkkk",
      "kHHBBBBBk",
      "kHBBBBBBk",
      "kBBBBBBBk",
      "kBBBBBBBk",
      ".kkkkkkk."
    ] },
    bow: { pal: "bow", rows: [
      "PP.........PP",
      "PPPP.....PPPP",
      "PPpPPDKDPPpPP",
      "PPpPPpKpPPpPP",
      "PPpPPDKDPPpPP",
      "PPPP.....PPPP",
      "PP.........PP"
    ] },
    scarf: { pal: "scarf", rows: [
      ".cCCCCCCCCCCCCCCCCCCCCCCCc.",
      "cCCCCCCCCCCCCCCCCCCCCCCCCCc",
      "CCCRRRCCCRRRCCCRRRCCCRRRCCC",
      "CCCRrRCCCRRRCCCRRRCCCRrRCCC",
      "cCCCCCCCCCCCCCCCCCCCCCCCCCc",
      ".ccccccccccccccccccccccccc.",
      "..cRRRRRRRc................",
      "..cYYYYYYYc................",
      "..cRRRRRRRc................",
      "..cCCCCCCCc................",
      "..cYcYcYcYc................"
    ] },
    wings: { pal: "wings", rows: [
      ".........WW.",
      ".......WWWW.",
      ".....WWWWWW.",
      "...WWWWWWWw.",
      "..WWWWWWWWw.",
      ".WWWWWWWWWw.",
      ".WWWWWWWWWw.",
      "WWWWWWWWWWw.",
      "WWWWWWWWWww.",
      "WWWWWWWWww..",
      "WWWW.WWWw...",
      "WWW...WW....",
      "WW.....W...."
    ] },
    star: { pal: "star", rows: [
      "....W....",
      "...WWY...",
      "YYYYYYYYY",
      ".YYYYYYY.",
      "..YYyYY..",
      "..YYyYY..",
      ".YY.y.YY.",
      ".YY...YY.",
      ".y.....y."
    ] },
    football: { pal: "football", rows: [
      "...WWW...",
      ".WWwWwWW.",
      "WWwKKKwwW",
      "KWWwKwwWK",
      "wWWKKKWWw",
      "wWWKKKWWw",
      "WwWWKWWwW",
      ".WWwWwWW.",
      "..wwWWw.."
    ] },
    medal: { pal: "medal", rows: [
      ".bB....Bb.",
      ".BB....BB.",
      "..Bb..Bb..",
      "..BB..BB..",
      "...BBBB...",
      "...YYYY...",
      ".YWYYYYYY.",
      "YWYYYYYyyY",
      "YYYYooYYyY",
      "YYooooooYY",
      "YYYooooYyY",
      "YYooYYooYY",
      ".yyYYYYyy."
    ] },
    star5: { pal: null, rows: [
      "..X..",
      ".XHX.",
      "XXXXX",
      ".XXX.",
      ".X.X."
    ] }
  };

  // ---- State & persistence ----
  function accBlank() {
    return {
      v: 1,
      unlocked: {},
      equipped: {},
      stats: { pets: 0, jumps: 0, excited: 0, walks: 0, drops: 0, sleeps: 0, curious: 0, skins: [] }
    };
  }
  let accState = accBlank();
  let accSaveTimer = 0;
  let accHadLocal = false;

  function accPlain() {
    const unlocked = {};
    ACC_CATALOG.forEach((a) => { if (accState.unlocked[a.id]) unlocked[a.id] = true; });
    const equipped = {};
    ACC_SLOTS.forEach((s) => {
      const id = accState.equipped[s];
      if (id && ACC_BY_ID[id] && ACC_BY_ID[id].slot === s && unlocked[id]) equipped[s] = id;
    });
    const stats = {};
    ACC_STAT_KEYS.forEach((k) => { stats[k] = Math.max(0, Math.floor(accState.stats[k] || 0)); });
    stats.skins = accState.stats.skins.slice();
    return { v: 1, unlocked, equipped, stats };
  }

  function accNormalize(raw) {
    const st = accBlank();
    if (!raw || typeof raw !== "object") return st;
    const rs = raw.stats && typeof raw.stats === "object" ? raw.stats : {};
    ACC_STAT_KEYS.forEach((k) => {
      const n = Number(rs[k]);
      st.stats[k] = isFinite(n) && n > 0 ? Math.floor(n) : 0;
    });
    if (Array.isArray(rs.skins)) {
      rs.skins.forEach((id) => { if (SKINS[id] && st.stats.skins.indexOf(id) === -1) st.stats.skins.push(id); });
    }
    const ru = raw.unlocked;
    if (ru && typeof ru === "object") {
      ACC_CATALOG.forEach((a) => { if (ru[a.id]) st.unlocked[a.id] = true; });
    } else if (Array.isArray(ru)) {
      ru.forEach((id) => { if (ACC_BY_ID[id]) st.unlocked[id] = true; });
    }
    ACC_CATALOG.forEach((a) => {
      if (st.unlocked[a.id]) return;
      const c = a.cond;
      if (c.kind === "skins") { if (st.stats.skins.length >= c.goal) st.unlocked[a.id] = true; }
      else if (c.kind === "all") { if (c.parts.every((p) => (st.stats[p.key] || 0) >= p.goal)) st.unlocked[a.id] = true; }
      else if ((st.stats[c.key] || 0) >= c.goal) st.unlocked[a.id] = true;
    });
    const re = raw.equipped && typeof raw.equipped === "object" ? raw.equipped : {};
    ACC_SLOTS.forEach((s) => {
      const id = re[s];
      if (typeof id === "string" && ACC_BY_ID[id] && ACC_BY_ID[id].slot === s && st.unlocked[id]) st.equipped[s] = id;
    });
    return st;
  }

  function accWriteLocal() {
    try { window.localStorage.setItem(ACC_STORAGE_KEY, JSON.stringify(accPlain())); } catch (e) { /* ignore */ }
  }

  function accPushSync() {
    if (!STORAGE) return;
    try {
      STORAGE.set({ [ACC_STORAGE_KEY]: accPlain() }, () => {
        try { void (chrome.runtime && chrome.runtime.lastError); } catch (e) { /* ignore */ }
      });
    } catch (e) { /* storage is best effort */ }
  }

  // Writes straight to localStorage and debounces the sync write so rapid
  // petting never burns chrome.storage.sync write quotas. Unlocks/equips flush
  // immediately.
  function accSave(immediate) {
    accWriteLocal();
    if (!STORAGE) return;
    if (immediate) {
      clearTimeout(accSaveTimer);
      accSaveTimer = 0;
      accPushSync();
    } else if (!accSaveTimer) {
      accSaveTimer = setTimeout(() => { accSaveTimer = 0; accPushSync(); }, 650);
    }
  }

  function accMerge(a, b, preferB) {
    const out = accBlank();
    ACC_STAT_KEYS.forEach((k) => { out.stats[k] = Math.max(a.stats[k] || 0, b.stats[k] || 0); });
    a.stats.skins.forEach((id) => { if (out.stats.skins.indexOf(id) === -1) out.stats.skins.push(id); });
    b.stats.skins.forEach((id) => { if (out.stats.skins.indexOf(id) === -1) out.stats.skins.push(id); });
    ACC_CATALOG.forEach((it) => { if (a.unlocked[it.id] || b.unlocked[it.id]) out.unlocked[it.id] = true; });
    ACC_SLOTS.forEach((s) => {
      if (preferB) { if (b.equipped[s]) out.equipped[s] = b.equipped[s]; }
      else out.equipped[s] = b.equipped[s] || a.equipped[s];
    });
    return out;
  }

  function accInit() {
    let local = null;
    try {
      const raw = window.localStorage.getItem(ACC_STORAGE_KEY);
      if (raw) local = JSON.parse(raw);
    } catch (e) { local = null; }
    accHadLocal = !!(local && typeof local === "object");
    accState = accNormalize(local);
    afterAccChange();
    if (STORAGE) {
      try {
        STORAGE.get([ACC_STORAGE_KEY], (res) => {
          try { if (chrome.runtime && chrome.runtime.lastError) return; } catch (e) { /* ignore */ }
          const raw = res && res[ACC_STORAGE_KEY];
          if (!raw || typeof raw !== "object") {
            if (accHadLocal) accPushSync();
            return;
          }
          accState = accMerge(accState, accNormalize(raw), false);
          accWriteLocal();
          afterAccChange();
        });
      } catch (e) { /* ignore */ }
    }
  }

  // Another tab or the sync backend changed the stored profile.
  function accOnExternalChange(raw) {
    if (raw == null) return;
    accState = accMerge(accState, accNormalize(raw), true);
    accWriteLocal();
    afterAccChange();
  }

  // ---- Progress & unlocking ----
  function accProgress(item) {
    const c = item.cond;
    if (c.kind === "skins") {
      const have = Math.min(c.goal, accState.stats.skins.length);
      return { have, goal: c.goal, done: have >= c.goal, pct: have / c.goal, text: have + "/" + c.goal };
    }
    if (c.kind === "all") {
      let met = 0, sum = 0;
      c.parts.forEach((p) => {
        const h = Math.min(p.goal, accState.stats[p.key] || 0);
        if (h >= p.goal) met++;
        sum += h / p.goal;
      });
      return { have: met, goal: c.parts.length, done: met === c.parts.length, pct: sum / c.parts.length, text: met + "/" + c.parts.length + " goals" };
    }
    const have = Math.min(c.goal, accState.stats[c.key] || 0);
    return { have, goal: c.goal, done: have >= c.goal, pct: have / c.goal, text: have + "/" + c.goal };
  }

  function accPersistProgress() {
    const fresh = [];
    ACC_CATALOG.forEach((item) => {
      if (!accState.unlocked[item.id] && accProgress(item).done) {
        accState.unlocked[item.id] = true;
        fresh.push(item);
      }
    });
    if (fresh.length) {
      accSave(true);
      Sound.play("unlock");
      if (typeof showUnlockToasts === "function") showUnlockToasts(fresh);
      if (typeof markWardrobeNew === "function") markWardrobeNew();
    } else {
      accSave(false);
    }
    if (typeof syncWardrobe === "function") syncWardrobe();
  }

  // Interaction counters (hooked from the existing pet behaviour).
  function accStat(key, n) {
    if (ACC_STAT_KEYS.indexOf(key) === -1) return;
    accState.stats[key] = (accState.stats[key] || 0) + (n == null ? 1 : n);
    accPersistProgress();
  }

  function accSeeSkin(id) {
    if (!SKINS[id]) return;
    if (accState.stats.skins.indexOf(id) !== -1) return;
    accState.stats.skins.push(id);
    accPersistProgress();
  }

  function accUnlockedCount() {
    let n = 0;
    ACC_CATALOG.forEach((a) => { if (accState.unlocked[a.id]) n++; });
    return n;
  }

  function accEquippedCount() {
    let n = 0;
    ACC_SLOTS.forEach((s) => { if (accState.equipped[s]) n++; });
    return n;
  }

  // Equip / unequip / swap within a slot. Returns "locked" | "equipped" | "swapped" | "unequipped".
  function accEquip(id) {
    const item = ACC_BY_ID[id];
    if (!item) return null;
    if (!accState.unlocked[id]) return "locked";
    const cur = accState.equipped[item.slot] || null;
    let res;
    if (cur === id) {
      delete accState.equipped[item.slot];
      res = "unequipped";
      Sound.play("unequip");
    } else {
      accState.equipped[item.slot] = id;
      res = cur ? "swapped" : "equipped";
      Sound.play("equip");
    }
    accSave(true);
    afterAccChange();
    return res;
  }

  function afterAccChange() {
    if (typeof syncWardrobe === "function") syncWardrobe();
    if (typeof sheets !== "undefined" && ctx && sheets[settings.skin] && sheets[settings.skin].ready) drawPet();
  }

  // ---------------------------------------------------------------------------
  // Pixel-art overlay drawing (inside the 96x120 pet canvas, so it scales with
  // the pet and follows every pose via per-frame fit anchors in sprites.js).
  // Fit: [hx, hy, hw, hh, fx, fy, fw, fh, bx, by, bw, bh, kind, dir, tilt, ax, ay, ar]
  //   kind: 0 front, 1 side, 2 lying.  ax/ay: antenna orb center.
  // ---------------------------------------------------------------------------
  const ACC_DEFAULT_FIT = [48, 44, 68, 50, 48, 44, 48, 32, 48, 80, 38, 27, 0, 1, 0, 48, 9.2, 7.15];

  function accFit() {
    const fits = DATA.fits;
    if (fits && fits[player.anim]) {
      const f = fits[player.anim][player.idx];
      if (f && f.length >= 15) return f.length >= 18 ? f : f.concat(ACC_DEFAULT_FIT.slice(f.length));
    }
    return ACC_DEFAULT_FIT;
  }

  function accDrawGrid(target, grid, x0, y0, cell, pal, opts) {
    opts = opts || {};
    const rows = grid.length, cols = grid[0].length;
    const flip = !!opts.flipX;
    const outline = opts.outline || null;
    const ow = opts.ow == null ? 1 : opts.ow;
    const skip = opts.noOutline || "";
    const rowShift = opts.rowShift || null;
    const alpha = opts.alpha == null ? 1 : opts.alpha;
    const prevAlpha = target.globalAlpha;
    target.globalAlpha = alpha;
    if (outline) {
      target.fillStyle = outline;
      for (let r = 0; r < rows; r++) {
        const gx = rowShift ? rowShift(r * cell) : 0;
        const yy = y0 + r * cell;
        const line = grid[r];
        for (let c = 0; c < cols; c++) {
          const ch = line.charAt(c);
          if (ch === "." || ch === " ") continue;
          if (!pal[ch] || skip.indexOf(ch) !== -1) continue;
          const cc = flip ? cols - 1 - c : c;
          target.fillRect(x0 + gx + cc * cell - ow, yy - ow, cell + ow * 2, cell + ow * 2);
        }
      }
    }
    for (let r = 0; r < rows; r++) {
      const gx = rowShift ? rowShift(r * cell) : 0;
      const yy = y0 + r * cell;
      const line = grid[r];
      for (let c = 0; c < cols; c++) {
        const ch = line.charAt(c);
        if (ch === "." || ch === " ") continue;
        const col = pal[ch];
        if (!col) continue;
        const cc = flip ? cols - 1 - c : c;
        target.fillStyle = col;
        target.fillRect(x0 + gx + cc * cell, yy, cell, cell);
      }
    }
    target.globalAlpha = prevAlpha;
  }

  function accArt(artId) {
    const art = ACC_ART[artId];
    return { rows: art.rows, pal: ACC_PAL[art.pal] };
  }

  // --- Wings (back pass: drawn behind the pet frame) ---
  function drawAccessoriesBack(target) {
    if (!accState || accState.equipped.back !== "wings") return;
    const f = accFit();
    const kind = f[12], bx = f[8], by = f[9];
    const art = accArt("wings");
    const cell = 2, w = art.rows[0].length * cell;
    const y0 = Math.round(by - (kind === 2 ? 23 : 16));
    const lx = Math.round(bx - 38);
    const rx = Math.round(bx + 38 - w);
    accDrawGrid(target, art.rows, lx, y0, cell, art.pal, { outline: ACC_OUTLINE });
    accDrawGrid(target, art.rows, rx, y0, cell, art.pal, { outline: ACC_OUTLINE, flipX: true });
  }

  // --- Hats (front of everything; notch cut around the antenna orb) ---
  const ACC_HAT_POS = {
    crown: { art: "crown", off: -39, drop: 3 },
    party: { art: "party", off: -36, drop: 3 },
    wizard: { art: "wizard", off: -43, drop: 3 },
    beanie: { art: "beanie", off: -36, drop: 3 }
  };

  function accDrawHat(target, id, f, kind, dir, tilt) {
    const pos = ACC_HAT_POS[id];
    if (!pos) return;
    const art = accArt(pos.art);
    const cell = 2, w = art.rows[0].length * cell, h = art.rows.length * cell;
    const hx = f[0], hy = f[1], hh = f[3];
    const bottomY = hy - hh / 2 + pos.drop;
    const y0 = Math.round(bottomY - h);
    let x0 = hx + pos.off;
    if (kind === 1 && dir < 0) x0 = hx - (pos.off + w);
    x0 = Math.round(x0);
    const useTilt = kind === 0 && Math.abs(tilt) > 0.001;
    const rowShift = useTilt ? (y) => Math.round(tilt * clamp((hy - y) / 46, -0.25, 1)) : null;
    const cutR = Math.max(10.6, (f[17] || 7.15) + 3.45);
    target.save();
    target.beginPath();
    target.rect(0, 0, ART_W, ART_H);
    target.arc(f[15], f[16], cutR, 0, Math.PI * 2);
    target.clip("evenodd");
    accDrawGrid(target, art.rows, x0, y0, cell, art.pal, { outline: ACC_OUTLINE, rowShift: rowShift });
    target.restore();
  }

  // --- Eyewear ---
  function accDrawFacewear(target, id, f, kind, dir) {
    const fcx = f[4] + (kind === 1 ? 4.8 * dir : 0);
    const fcy = f[5];
    const spread = kind === 0 ? 21 : kind === 1 ? 11.2 : 22.5;
    const ey = Math.round(fcy - 2.1);
    const half = f[6] / 2;
    if (id === "round_glasses") {
      const art = accArt("lensRound");
      const cell = 2, cw = 8 * cell, ch = 7 * cell;
      const exL = fcx - spread / 2, exR = fcx + spread / 2;
      const lx1 = Math.round(exL - cw / 2), lx2 = Math.round(exR - cw / 2);
      const ly = ey - Math.floor(ch / 2);
      const ty = ly + 4;
      const lEdge = Math.round(fcx - half + 2), rEdge = Math.round(fcx + half - 2);
      target.fillStyle = art.pal.k;
      if (lx1 + 2 > lEdge) target.fillRect(lEdge, ty, lx1 + 2 - lEdge, 2);
      if (rEdge > lx2 + cw - 2) target.fillRect(lx2 + cw - 2, ty, rEdge - (lx2 + cw - 2), 2);
      if (lx2 > lx1 + cw - 2) target.fillRect(lx1 + cw - 2, ty, lx2 - (lx1 + cw - 2) + 2, 2);
      accDrawGrid(target, art.rows, lx1, ly, cell, art.pal, {});
      accDrawGrid(target, art.rows, lx2, ly, cell, art.pal, {});
      return;
    }
    if (id === "sunglasses") {
      const art = accArt("lensShade");
      const cell = 2, cw = 9 * cell, ch = 6 * cell;
      const ly = ey - Math.floor(ch / 2);
      const lEdge = Math.round(fcx - half + 2), rEdge = Math.round(fcx + half - 2);
      target.fillStyle = art.pal.k;
      if (kind === 1) {
        const lx = Math.round(fcx - cw / 2);
        const front = Math.round(fcx + dir * (half - 2));
        if (dir > 0) { const s0 = lx + cw - 2; if (front > s0) target.fillRect(s0, ly + 2, front - s0, 2); }
        else { const s1 = lx + 2; if (s1 > front) target.fillRect(front, ly + 2, s1 - front, 2); }
        accDrawGrid(target, art.rows, lx, ly, cell, art.pal, {});
        return;
      }
      const exL = fcx - spread / 2, exR = fcx + spread / 2;
      const lx1 = Math.round(exL - cw / 2), lx2 = Math.round(exR - cw / 2);
      target.fillRect(lx1, ly, lx2 + cw - lx1, 2);
      if (lx1 > lEdge) target.fillRect(lEdge, ly + 1, lx1 - lEdge + 2, 2);
      if (rEdge > lx2 + cw - 2) target.fillRect(lx2 + cw - 2, ly + 1, rEdge - (lx2 + cw - 2), 2);
      accDrawGrid(target, art.rows, lx1, ly, cell, art.pal, {});
      accDrawGrid(target, art.rows, lx2, ly, cell, art.pal, {});
    }
  }

  // --- Neckwear & badges ---
  function accDrawNeck(target, id, f, kind, dir) {
    const bx = f[8], by = f[9];
    if (id === "bow") {
      const art = accArt("bow");
      const cell = 2, w = art.rows[0].length * cell, h = art.rows.length * cell;
      const cy = kind === 2 ? by - 1 : by - 8;
      accDrawGrid(target, art.rows, Math.round(bx - w / 2), Math.round(cy - h / 2), cell, art.pal, { outline: ACC_OUTLINE });
    } else if (id === "scarf") {
      const art = accArt("scarf");
      const cell = 2, w = art.rows[0].length * cell;
      const y0 = Math.round(kind === 2 ? by - 2 : by - 13);
      const x0 = Math.round(bx - w / 2);
      accDrawGrid(target, art.rows, x0, y0, cell, art.pal, { outline: ACC_OUTLINE, flipX: kind === 1 && dir < 0 });
    }
  }

  function accDrawBadge(target, id, f, kind) {
    const bx = f[8], by = f[9];
    if (id === "star" || id === "football") {
      const art = accArt(id);
      const s = art.rows[0].length * 2;
      const cy = kind === 2 ? by + 2 : by + 1.5;
      accDrawGrid(target, art.rows, Math.round(bx - s / 2), Math.round(cy - s / 2), 2, art.pal, { outline: ACC_OUTLINE });
    } else if (id === "medal") {
      const art = accArt("medal");
      const h = art.rows.length * 2;
      void h;
      const ty = Math.round(kind === 2 ? by - 4 : by - 12);
      accDrawGrid(target, art.rows, Math.round(bx - 10), ty, 2, art.pal, { outline: ACC_OUTLINE });
    }
  }

  // --- Special effects ---
  function accPixelSpark(target, cx, cy, k, color, core) {
    cx = Math.round(cx); cy = Math.round(cy);
    target.fillStyle = color;
    target.fillRect(cx - k, cy - 1, k * 2 + 2, 2);
    target.fillRect(cx - 1, cy - k, 2, k * 2 + 2);
    if (k >= 2) {
      target.fillRect(cx - 1, cy - 1, 2, 2);
    }
    if (k >= 3) {
      target.fillRect(cx - k + 1, cy - k + 1, 1, 1);
      target.fillRect(cx + k - 1, cy - k + 1, 1, 1);
      target.fillRect(cx - k + 1, cy + k - 1, 1, 1);
      target.fillRect(cx + k - 1, cy + k - 1, 1, 1);
    }
    if (core) { target.fillStyle = core; target.fillRect(cx - 1, cy - 1, 2, 2); }
  }

  function accDrawFx(target, id, f, kind) {
    const t = performance.now() / 1000;
    const hx = f[0], hy = f[1];
    if (id === "sparkles") {
      const cols = [ACC_PAL.gold.B, ACC_PAL.gold.Y, "#c9a6ff", "#ffb6d9"];
      const pts = [[-37, -12], [37, -19], [-37, 14], [37, 12]];
      for (let i = 0; i < pts.length; i++) {
        const tw = 0.5 + 0.5 * Math.sin(t * 3.4 + i * 1.9 + (kind === 2 ? 1.2 : 0));
        const k = 1 + Math.round(tw * 2.2) + (i === 1 ? 1 : 0);
        const bob = Math.round(Math.sin(t * 1.7 + i * 2.1) * 1.5);
        accPixelSpark(target, hx + pts[i][0], hy + pts[i][1] + bob, k, cols[i], "#ffffff");
      }
    } else if (id === "float_stars") {
      const palettes = [
        { X: "#ffd24a", H: "#fff4b8" },
        { X: "#8fd3ff", H: "#e6f6ff" },
        { X: "#c9a6ff", H: "#f1e6ff" }
      ];
      const pts = [[-42, -26, 0], [42, -26, 2.1], [-41, 8, 4.2]];
      const rows = ACC_ART.star5.rows;
      for (let i = 0; i < 3; i++) {
        const bob = Math.round(Math.sin(t * 1.7 + pts[i][2]) * 2.2);
        const x0 = Math.round(hx + pts[i][0]) - 5;
        const y0 = Math.round(hy + pts[i][1]) + bob - 5;
        accDrawGrid(target, rows, x0, y0, 2, palettes[i], {});
      }
    }
  }

  function drawAccessoriesFront(target) {
    const eq = accState && accState.equipped;
    if (!eq) return;
    const f = accFit();
    const kind = f[12], dir = f[13], tilt = f[14];
    if (eq.neck) accDrawNeck(target, eq.neck, f, kind, dir);
    if (eq.badge) accDrawBadge(target, eq.badge, f, kind);
    if (eq.hat) accDrawHat(target, eq.hat, f, kind, dir, tilt);
    if (eq.face) accDrawFacewear(target, eq.face, f, kind, dir);
    if (eq.fx) accDrawFx(target, eq.fx, f, kind);
  }

  // ---------------------------------------------------------------------------
  // Wardrobe card / toast previews (64x48 pixel canvas)
  // ---------------------------------------------------------------------------
  function drawAccPreview(target, id) {
    const W = 48, H = 48;
    target.clearRect(0, 0, W, H);
    target.imageSmoothingEnabled = false;
    const t = performance.now() / 1000;
    if (id === "sparkles") {
      accPixelSpark(target, 12, 27, 3, ACC_PAL.gold.B, "#ffffff");
      accPixelSpark(target, 25, 14, 4, ACC_PAL.gold.Y, "#ffffff");
      accPixelSpark(target, 37, 29, 3, "#c9a6ff", "#ffffff");
      accPixelSpark(target, 33, 8, 2, "#ffb6d9", "#ffffff");
      target.fillStyle = "#ffd24a";
      target.fillRect(20, 38, 2, 2); target.fillRect(43, 14, 2, 2); target.fillRect(5, 12, 2, 2);
      return;
    }
    if (id === "float_stars") {
      const palettes = [{ X: "#ffd24a", H: "#fff4b8" }, { X: "#8fd3ff", H: "#e6f6ff" }, { X: "#c9a6ff", H: "#f1e6ff" }];
      const pos = [[7, 7], [29, 21], [15, 30]];
      for (let i = 0; i < 3; i++) {
        const bob = Math.round(Math.sin(t * 2 + i * 1.7) * 1);
        accDrawGrid(target, ACC_ART.star5.rows, pos[i][0], pos[i][1] + bob, 2, palettes[i], {});
      }
      accPixelSpark(target, 40, 11, 2, "#ffd24a", "#ffffff");
      accPixelSpark(target, 6, 36, 1, "#8fd3ff", "#ffffff");
      return;
    }
    if (id === "round_glasses") {
      const art = accArt("lensRound");
      const cell = 2, cw = 8 * cell, ch = 7 * cell;
      const x1 = 3, x2 = 29, y = Math.round((H - ch) / 2);
      const ty = y + 6;
      target.fillStyle = art.pal.k;
      target.fillRect(x1 - 2, ty, 3, 2);
      target.fillRect(x2 + cw - 1, ty, 3, 2);
      target.fillRect(x1 + cw - 2, ty, x2 - (x1 + cw) + 4, 2);
      accDrawGrid(target, art.rows, x1, y, cell, art.pal, {});
      accDrawGrid(target, art.rows, x2, y, cell, art.pal, {});
      return;
    }
    if (id === "sunglasses") {
      const art = accArt("lensShade");
      const cell = 2, cw = 9 * cell, ch = 6 * cell;
      const x1 = 2, x2 = 28, y = Math.round((H - ch) / 2);
      target.fillStyle = art.pal.k;
      target.fillRect(x1 - 2, y + 3, 4, 2);
      target.fillRect(x2 + cw - 2, y + 3, 4, 2);
      target.fillRect(x1 + cw - 2, y + 3, x2 - (x1 + cw) + 4, 2);
      accDrawGrid(target, art.rows, x1, y, cell, art.pal, {});
      accDrawGrid(target, art.rows, x2, y, cell, art.pal, {});
      return;
    }
    if (id === "wings") {
      const art = accArt("wings");
      accDrawGrid(target, art.rows, 6, 4, 3, art.pal, { outline: ACC_OUTLINE });
      return;
    }
    const map = {
      crown: "crown", party: "party", wizard: "wizard", beanie: "beanie",
      bow: "bow", scarf: "scarf", star: "star", football: "football", medal: "medal"
    };
    const artId = map[id];
    if (!artId) return;
    const art = accArt(artId);
    const rows = art.rows, cols = rows[0].length;
    const cell = (cols * 3 <= W - 1 && rows.length * 3 <= H - 1) ? 3 : 2;
    const x0 = Math.round((W - cols * cell) / 2);
    const y0 = Math.round((H - rows.length * cell) / 2);
    accDrawGrid(target, rows, x0, y0, cell, art.pal, { outline: ACC_OUTLINE });
  }

// ---- 03-ui.js ----

  // ---------------------------------------------------------------------------
  // Shadow DOM UI
  // ---------------------------------------------------------------------------
  let host = null, root = null, canvas = null, ctx = null, gearBtn = null;
  let panel = null, closeBtn = null, skinGrid = null, soundRow = null, autoBtn = null;
  let sizeRange = null, sizeVal = null, aboutEl = null;
  const GEAR_SIZE = 30;

  const SKIN_NOTES = {
    classic: "White & orange",
    midnight: "Navy & gold",
    blossom: "Blossom pink",
    mint: "Fresh mint",
    iceblue: "Frosty blue",
    ronaldo: "Red, green & gold",
    messi: "Sky blue & white",
    mbappe: "White & gold (fast)",
    halloween: "Orange & violet",
    christmas: "Red & green"
  };

  const CHECK_SVG = '<svg viewBox="0 0 24 24" width="10" height="10" aria-hidden="true"><path d="M5 12.5l4.6 4.6L19 7.4" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const CLOSE_SVG = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/></svg>';
  const SLIDERS_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M5 7h14M5 12h14M5 17h14"/><circle cx="9" cy="7" r="2.3" fill="#fff9ee"/><circle cx="15" cy="12" r="2.3" fill="#fff9ee"/><circle cx="10" cy="17" r="2.3" fill="#fff9ee"/></g></svg>';
  const HEART_SVG = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path fill="currentColor" d="M12 20.5c-.3 0-.6-.1-.8-.3C7 16.4 3.5 13.3 3.5 9.3 3.5 6.6 5.6 4.5 8.2 4.5c1.5 0 2.9.7 3.8 1.9.9-1.2 2.3-1.9 3.8-1.9 2.6 0 4.7 2.1 4.7 4.8 0 4-3.5 7.1-7.7 10.9-.2.2-.5.3-.8.3z"/></svg>';
  const CHEV_SVG = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  const PET_CSS = `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      pointer-events: none;
      z-index: 2147483647;
      font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      color: #252a52;
      -webkit-font-smoothing: antialiased;
      text-rendering: optimizeLegibility;
    }
    *, *::before, *::after { box-sizing: border-box; }

    .pet-canvas {
      position: absolute; left: 0; top: 0; display: block;
      image-rendering: crisp-edges; image-rendering: pixelated;
      pointer-events: auto; cursor: grab; touch-action: none;
      user-select: none; -webkit-user-select: none; -webkit-user-drag: none;
      -webkit-tap-highlight-color: transparent; outline: none; background: transparent;
      will-change: transform;
    }
    .pet-canvas.dragging { cursor: grabbing; }

    .gear {
      position: absolute; left: 0; top: 0; width: 30px; height: 30px; padding: 0; margin: 0;
      display: flex; align-items: center; justify-content: center;
      border-radius: 50%; border: 2px solid #2b315b; background: #fff9ee; color: #2b315b;
      cursor: pointer; pointer-events: none; opacity: 0;
      transform: translateY(4px) scale(.82);
      box-shadow: 0 2px 0 rgba(43, 49, 91, .32), 0 6px 12px rgba(25, 29, 62, .2);
      transition: opacity .18s ease, transform .2s cubic-bezier(.3, 1.3, .5, 1), background .14s ease, border-color .14s ease;
      -webkit-appearance: none; appearance: none; font: inherit; z-index: 3;
    }
    :host(.near) .gear { opacity: 1; pointer-events: auto; transform: translateY(0) scale(1); }
    /* Keep the gear hidden while the card is open (the card has its own close button). */
    :host(.panel-open) .gear { opacity: 0; pointer-events: none; transform: translateY(4px) scale(.82); }
    .gear:hover { background: #ffb32c; }
    .gear:active { transform: translateY(1px) scale(.95); }
    .gear svg { display: block; }

    .panel {
      position: absolute; left: 0; top: 0; width: 328px; max-width: calc(100vw - 16px);
      max-height: calc(100vh - 16px); overflow-y: auto; overscroll-behavior: contain;
      pointer-events: auto; padding: 15px 15px 11px; z-index: 2;
      border-radius: 22px; border: 2.5px solid #2b315b;
      background:
        radial-gradient(110% 70% at 100% 0%, rgba(255, 208, 120, .25), transparent 55%),
        linear-gradient(180deg, #fffdf8 0%, #fbf4e8 100%);
      box-shadow: 0 5px 0 rgba(43, 49, 91, .2), 0 22px 44px -8px rgba(22, 26, 58, .38), inset 0 1px 0 rgba(255, 255, 255, .9);
      color: #252a52; opacity: 0; visibility: hidden;
      transform: translateY(10px) scale(.96);
      transition: opacity .16s ease, transform .2s cubic-bezier(.2, .85, .3, 1.18), visibility 0s linear .2s;
      outline: none; text-align: left; font-size: 13px; line-height: 1.35;
      font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      letter-spacing: normal; font-weight: 400;
      scrollbar-width: thin; scrollbar-color: #d9cfbd transparent;
      -webkit-overflow-scrolling: touch;
    }
    :host(.panel-open) .panel {
      opacity: 1; visibility: visible; transform: translateY(0) scale(1);
      transition: opacity .16s ease, transform .2s cubic-bezier(.2, .85, .3, 1.18), visibility 0s;
    }
    .panel::-webkit-scrollbar { width: 8px; }
    .panel::-webkit-scrollbar-track { background: transparent; }
    .panel::-webkit-scrollbar-thumb { background: #ddd3c2; border-radius: 99px; border: 2px solid #fbf4e8; }

    .panel-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; margin-bottom: 10px; }
    .eyebrow { display: block; font-size: 9.5px; font-weight: 800; letter-spacing: .15em; text-transform: uppercase; color: #d17a12; margin-bottom: 1px; }
    .panel-title { margin: 0; padding: 0; font-size: 21px; line-height: 1.15; font-weight: 800; color: #23284f; letter-spacing: -.015em; }
    .close {
      flex: 0 0 28px; width: 28px; height: 28px; margin: 1px 0 0; padding: 0;
      display: flex; align-items: center; justify-content: center;
      border-radius: 50%; border: 2px solid #e3d9c7; background: #fffdf9; color: #6b6983;
      cursor: pointer; -webkit-appearance: none; appearance: none;
      transition: background .14s ease, border-color .14s ease, color .14s ease, transform .12s ease;
    }
    .close:hover { background: #ffe9c2; border-color: #2b315b; color: #23284f; }
    .close:active { transform: translateY(1px); }

    .section-label { display: flex; align-items: center; gap: 8px; margin: 0 2px 7px; font-size: 10.5px; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; color: #7a7891; }
    .section-label i { flex: 1; height: 2px; border-radius: 2px; background: repeating-linear-gradient(90deg, #e6dccb 0 4px, transparent 4px 8px); }

    .skin-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
    .skin {
      position: relative; display: flex; align-items: center; gap: 8px; width: 100%;
      margin: 0; padding: 6px 6px 6px 7px; border: 2px solid #e8dfcf; border-radius: 16px;
      background: #fffdf9; color: inherit; font: inherit; text-align: left; cursor: pointer;
      -webkit-appearance: none; appearance: none;
      box-shadow: 0 2px 0 rgba(43, 49, 91, .06);
      transition: transform .14s ease, border-color .14s ease, background .14s ease, box-shadow .14s ease;
    }
    .skin:hover { transform: translateY(-1px); border-color: #c9bea9; box-shadow: 0 4px 0 rgba(43, 49, 91, .08); }
    .skin:active { transform: translateY(1px); box-shadow: none; }
    .skin[aria-checked="true"] { border-color: #2b315b; background: #fff6e6; box-shadow: 0 3px 0 rgba(43, 49, 91, .22); }
    .skin-prev {
      flex: 0 0 42px; width: 42px; height: 50px; border-radius: 12px;
      border: 2px solid rgba(43, 49, 91, .14); overflow: hidden; position: relative;
      display: flex; align-items: center; justify-content: center;
    }
    .skin-prev canvas { width: 34px; height: 42.5px; display: block; image-rendering: crisp-edges; image-rendering: pixelated; }
    .skin-prev--classic { background: radial-gradient(circle at 30% 22%, #fff6df, #ffe2a6); }
    .skin-prev--midnight { background: radial-gradient(circle at 30% 22%, #474c94, #22254e); border-color: rgba(20, 23, 52, .5); }
    .skin-prev--blossom { background: radial-gradient(circle at 30% 22%, #fff0f6, #ffc6dc); }
    .skin-prev--mint { background: radial-gradient(circle at 30% 22%, #effcf4, #b9ead2); }
    .skin-prev--iceblue { background: radial-gradient(circle at 30% 22%, #f4fbff, #b9e6ff); border-color: rgba(12, 43, 72, .28); }
    .skin-prev--ronaldo { background: radial-gradient(circle at 30% 22%, #4a3d20, #16130e); border-color: rgba(255, 192, 46, .5); }
    .skin-prev--messi { background: radial-gradient(circle at 30% 22%, #f3fbff, #9fdfff); border-color: rgba(19, 40, 68, .32); }
    .skin-prev--mbappe { background: radial-gradient(circle at 30% 22%, #ffffff, #e8edf5); border-color: rgba(201, 133, 13, .45); }
    .skin-prev--halloween { background: radial-gradient(circle at 30% 22%, #ffe8c4, #ffb35e); border-color: rgba(46, 27, 69, .38); }
    .skin-prev--christmas { background: radial-gradient(circle at 30% 22%, #f4fff7, #bfe7cc); border-color: rgba(28, 61, 48, .28); }
    .skin-meta { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .skin-name { font-size: 12px; font-weight: 800; line-height: 1.15; color: #252a52; white-space: normal; overflow-wrap: break-word; }
    .skin-note { font-size: 9px; font-weight: 600; color: #8a879d; white-space: normal; overflow-wrap: break-word; line-height: 1.25; }
    .skin-check {
      position: absolute; top: -6px; right: -5px; width: 18px; height: 18px; border-radius: 50%;
      background: #ffb32c; border: 2px solid #2b315b; color: #2b315b;
      display: flex; align-items: center; justify-content: center;
      opacity: 0; transform: scale(.4); transition: opacity .16s ease, transform .2s cubic-bezier(.3, 1.4, .5, 1);
      box-shadow: 0 1px 0 rgba(43, 49, 91, .25);
    }
    .skin[aria-checked="true"] .skin-check { opacity: 1; transform: scale(1); }

    .rows { display: flex; flex-direction: column; gap: 8px; margin-top: 9px; }
    .row {
      display: flex; align-items: center; justify-content: space-between; gap: 10px; width: 100%;
      margin: 0; padding: 6px 9px 7px 11px; border: 2px solid #e8dfcf; border-radius: 14px;
      background: #fffdf9; color: inherit; font: inherit; text-align: left; cursor: pointer;
      -webkit-appearance: none; appearance: none;
      box-shadow: 0 2px 0 rgba(43, 49, 91, .05);
      transition: border-color .14s ease, background .14s ease, transform .12s ease;
    }
    .row:hover { border-color: #c9bea9; }
    .row:active { transform: translateY(1px); }
    .row[aria-checked="true"] { background: #fffaf1; }
    .row-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .row-title { font-size: 12.5px; font-weight: 700; color: #252a52; line-height: 1.25; }
    .row-sub { font-size: 10.5px; color: #85829a; line-height: 1.25; }
    .switch {
      position: relative; flex: 0 0 40px; width: 40px; height: 24px; border-radius: 99px;
      border: 2px solid #cfc5b3; background: #e9e2d5;
      transition: background .18s ease, border-color .18s ease;
    }
    .switch .knob {
      position: absolute; top: 1px; left: 1px; width: 18px; height: 18px; border-radius: 50%;
      background: #fffdf8; box-shadow: 0 1px 0 rgba(43, 49, 91, .25), inset 0 -2px 0 rgba(43, 49, 91, .08);
      transition: transform .2s cubic-bezier(.3, 1.35, .5, 1);
    }
    .row[aria-checked="true"] .switch { background: #ffb32c; border-color: #2b315b; }
    .row[aria-checked="true"] .switch .knob { transform: translateX(16px); box-shadow: 0 1px 0 rgba(43, 49, 91, .35), inset 0 -2px 0 rgba(43, 49, 91, .1); }

    .size-row { margin-top: 9px; padding: 7px 11px 5px; border: 2px solid #e8dfcf; border-radius: 14px; background: #fffdf9; box-shadow: 0 2px 0 rgba(43, 49, 91, .05); }
    .size-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 3px; }
    .size-val { font-size: 10.5px; font-weight: 800; color: #a85f0a; background: #fff0d0; border: 1.5px solid #f2cf8b; border-radius: 99px; padding: 1px 8px; line-height: 1.35; min-width: 46px; text-align: center; }
    .size-range { -webkit-appearance: none; appearance: none; display: block; width: 100%; height: 22px; margin: 0; padding: 0; background: transparent; cursor: pointer; --fill: 50%; outline: none; }
    .size-range::-webkit-slider-runnable-track {
      height: 10px; border-radius: 99px; border: 2px solid #2b315b;
      background: linear-gradient(90deg, #ffb32c 0 var(--fill), #f1eadf var(--fill) 100%);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, .5);
    }
    .size-range::-webkit-slider-thumb {
      -webkit-appearance: none; appearance: none; width: 18px; height: 18px; margin-top: -6px;
      border-radius: 50%; background: #fffdf8; border: 2.5px solid #2b315b;
      box-shadow: 0 2px 0 rgba(43, 49, 91, .25);
    }
    .size-range:hover::-webkit-slider-thumb { background: #fff3d9; }
    .size-range::-moz-range-track { height: 10px; border-radius: 99px; border: 2px solid #2b315b; background: #f1eadf; }
    .size-range::-moz-range-progress { height: 10px; border-radius: 99px; background: #ffb32c; }
    .size-range::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: #fffdf8; border: 2.5px solid #2b315b; box-shadow: 0 2px 0 rgba(43, 49, 91, .25); }

    .about { margin-top: 9px; border: 2px solid #e8dfcf; border-radius: 14px; background: #fffdf9; overflow: hidden; box-shadow: 0 2px 0 rgba(43, 49, 91, .05); }
    .about summary { list-style: none; display: flex; align-items: center; gap: 8px; padding: 7px 9px; cursor: pointer; user-select: none; -webkit-user-select: none; font-size: 12.5px; font-weight: 700; color: #252a52; border-radius: 10px; }
    .about summary::-webkit-details-marker { display: none; }
    .about summary:hover { background: #fff8ec; }
    .about-ico { flex: 0 0 23px; width: 23px; height: 23px; border-radius: 8px; background: #ffe7b3; border: 1.5px solid #f0c673; display: flex; align-items: center; justify-content: center; color: #c56a0d; }
    .about-sum { flex: 1; }
    .ver { font-size: 10px; font-weight: 800; letter-spacing: .03em; color: #7a7891; background: #f2ecdf; border-radius: 99px; padding: 2px 7px; }
    .chev { display: flex; color: #7a7891; transition: transform .18s ease; }
    .about[open] .chev { transform: rotate(180deg); }
    .about-body { padding: 8px 11px 9px; border-top: 1.5px dashed #e7ddcc; font-size: 11.5px; color: #67657f; line-height: 1.45; }
    .about-body p { margin: 0 0 7px; }
    .tips { list-style: none; margin: 0 0 8px; padding: 0; display: grid; gap: 3px; }
    .tips li { display: flex; gap: 6px; align-items: baseline; font-size: 11px; color: #55536e; }
    .tips b { flex: 0 0 98px; color: #252a52; font-weight: 700; }
    .tips span { color: #7a7891; }
    .fine { font-size: 10.5px; color: #8b889e; margin-bottom: 0 !important; }

    .panel-foot { margin-top: 8px; display: flex; align-items: center; justify-content: center; gap: 6px; font-size: 10.5px; font-weight: 600; color: #8b889e; text-align: center; }
    .panel-foot .dot { width: 7px; height: 7px; border-radius: 50%; background: #ffb32c; border: 1.5px solid #2b315b; flex: none; }

    .panel button:focus-visible, .about summary:focus-visible { outline: 2px solid #ffb32c; outline-offset: 2px; }
    .about summary:focus-visible { outline-offset: -3px; }
    .panel .size-range:focus-visible::-webkit-slider-thumb { box-shadow: 0 0 0 3px rgba(255, 179, 44, .55), 0 2px 0 rgba(43, 49, 91, .25); }

    @media (prefers-reduced-motion: reduce) {
      .panel, .gear, .skin, .skin-check, .switch, .switch .knob, .close, .chev { transition: none !important; }
    }
  `;

  const PET_HTML = `
    <canvas class="pet-canvas" width="96" height="120" role="img" aria-label="Tiny Pixel Pet"></canvas>
    <button class="gear" type="button" aria-label="Open pet settings" aria-expanded="false">${SLIDERS_SVG}</button>
    <section class="panel" role="dialog" aria-label="Pet settings" aria-hidden="true" tabindex="-1">
      <header class="panel-head">
        <div class="head-text">
          <span class="eyebrow">Tiny Pixel Pet</span>
          <h2 class="panel-title">Settings</h2>
        </div>
        <button class="close" type="button" aria-label="Close settings">${CLOSE_SVG}</button>
      </header>
      <div class="section-label"><span>Choose Skin</span><i></i></div>
      <div class="skin-grid" role="radiogroup" aria-label="Choose Skin"></div>
      <div class="rows">
        <button class="row" type="button" role="switch" aria-checked="true" data-key="sound">
          <span class="row-text"><span class="row-title">Enable Sounds</span><span class="row-sub">Cute synthesized chirps</span></span>
          <span class="switch" aria-hidden="true"><span class="knob"></span></span>
        </button>
        <button class="row" type="button" role="switch" aria-checked="true" data-key="autoSleep">
          <span class="row-text"><span class="row-title">Auto Sleep</span><span class="row-sub">Naps after 20s of quiet</span></span>
          <span class="switch" aria-hidden="true"><span class="knob"></span></span>
        </button>
      </div>
      <div class="size-row">
        <div class="size-head"><span class="row-title">Size</span><span class="size-val">60 px</span></div>
        <input class="size-range" type="range" min="40" max="80" step="5" value="60" aria-label="Pet size">
      </div>
      <details class="about">
        <summary>
          <span class="about-ico">${HEART_SVG}</span>
          <span class="about-sum">About</span>
          <span class="ver">v${VERSION}</span>
          <span class="chev">${CHEV_SVG}</span>
        </summary>
        <div class="about-body">
          <p>A pocket-sized pixel companion with hand-shaded sprites, 26 animations and eight skins. It lives on every page to keep you company.</p>
          <ul class="tips">
            <li><b>Click the page</b><span>walk over</span></li>
            <li><b>Click pet</b><span>happy — pat 3× for excited</span></li>
            <li><b>Double-click pet</b><span>jump for joy</span></li>
            <li><b>Drag pet</b><span>pick up &amp; carry</span></li>
            <li><b>Hover pet</b><span>curious head tilt</span></li>
          </ul>
          <p class="fine">Click the toolbar icon or the little slider button beside your pet to open this card. Settings sync across your tabs and pages.</p>
        </div>
      </details>
      <div class="panel-foot"><span class="dot"></span>Click the page and your pet will walk over.</div>
    </section>
  `;

  function buildUi() {
    host = document.createElement("div");
    host.id = "tiny-pixel-pet-host";
    host.style.cssText = "all: initial; position: fixed; inset: 0; pointer-events: none; z-index: 2147483647; overflow: hidden; font-family: \"Segoe UI\", system-ui, -apple-system, \"Helvetica Neue\", Arial, sans-serif; color: #252a52; -webkit-font-smoothing: antialiased;";
    root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<style>" + PET_CSS + WARDROBE_CSS + "</style>" + PET_HTML + WARDROBE_HTML;

    canvas = root.querySelector(".pet-canvas");
    ctx = canvas.getContext("2d");
    gearBtn = root.querySelector(".gear");
    panel = root.querySelector(".panel");
    closeBtn = root.querySelector(".close");
    skinGrid = root.querySelector(".skin-grid");
    soundRow = root.querySelector('.row[data-key="sound"]');
    autoBtn = root.querySelector('.row[data-key="autoSleep"]');
    sizeRange = root.querySelector(".size-range");
    sizeVal = root.querySelector(".size-val");
    aboutEl = root.querySelector(".about");
    initWardrobeUi();

    buildSkinTiles();
    (document.documentElement || document.body).appendChild(host);
  }

  function buildSkinTiles() {
    DATA.skins.forEach((s) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "skin";
      btn.dataset.skin = s.id;
      btn.setAttribute("role", "radio");
      btn.setAttribute("aria-checked", "false");
      btn.setAttribute("aria-label", s.name + " skin");
      btn.tabIndex = -1;
      btn.innerHTML =
        '<span class="skin-prev skin-prev--' + s.id + '"><canvas width="96" height="120" aria-hidden="true"></canvas></span>' +
        '<span class="skin-meta"><span class="skin-name"></span><span class="skin-note"></span></span>' +
        '<span class="skin-check" aria-hidden="true">' + CHECK_SVG + '</span>';
      btn.querySelector(".skin-name").textContent = s.name;
      btn.querySelector(".skin-note").textContent = SKIN_NOTES[s.id] || "";
      btn.addEventListener("click", () => changeSetting("skin", s.id));
      btn.addEventListener("keydown", onSkinKey);
      skinGrid.appendChild(btn);

      const cv = btn.querySelector("canvas");
      const rec = getSheet(s.id);
      rec.promise.then(() => {
        if (!rec.ready) return;
        const c2 = cv.getContext("2d");
        if (!c2) return;
        c2.imageSmoothingEnabled = false;
        c2.clearRect(0, 0, ART_W, ART_H);
        c2.drawImage(rec.img, 0, 0, ART_W, ART_H, 0, 0, ART_W, ART_H);
      });
    });
  }

  function onSkinKey(e) {
    const keys = ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"];
    if (keys.indexOf(e.key) === -1) return;
    e.preventDefault();
    const ids = DATA.skins.map((s) => s.id);
    let i = ids.indexOf(settings.skin);
    if (i < 0) i = 0;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") i = (i + 1) % ids.length;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") i = (i - 1 + ids.length) % ids.length;
    else if (e.key === "Home") i = 0;
    else i = ids.length - 1;
    changeSetting("skin", ids[i]);
    const next = skinGrid.querySelector('.skin[data-skin="' + ids[i] + '"]');
    if (next) { try { next.focus({ preventScroll: true }); } catch (_) { /* ignore */ } }
  }

  function syncPanel() {
    if (!panel) return;
    const tiles = skinGrid.querySelectorAll(".skin");
    for (let i = 0; i < tiles.length; i++) {
      const b = tiles[i];
      const on = b.dataset.skin === settings.skin;
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
    }
    soundRow.setAttribute("aria-checked", settings.sound ? "true" : "false");
    autoBtn.setAttribute("aria-checked", settings.autoSleep ? "true" : "false");
    sizeRange.value = String(settings.size);
    sizeVal.textContent = settings.size + " px";
    sizeRange.style.setProperty("--fill", ((settings.size - SIZE_MIN) / (SIZE_MAX - SIZE_MIN) * 100) + "%");
  }

  // ---------------------------------------------------------------------------
  // Floating gear + panel positioning
  // ---------------------------------------------------------------------------
  function positionGear() {
    if (!gearBtn) return;
    const gs = GEAR_SIZE, gap = 8;
    const total = wardrobeBtn ? gs * 2 + gap : gs;
    const startX = clamp(x - total / 2, 4, Math.max(4, window.innerWidth - total - 4));
    const above = y - h - 24;
    const gy = above >= 4 ? above : Math.min(window.innerHeight - gs - 4, y - h + 2);
    gearBtn.style.left = Math.round(startX) + "px";
    gearBtn.style.top = Math.round(gy) + "px";
    if (wardrobeBtn) {
      wardrobeBtn.style.left = Math.round(startX + gs + gap) + "px";
      wardrobeBtn.style.top = Math.round(gy) + "px";
    }
  }

  function positionPanel() {
    if (!panel) return;
    const pw = panel.offsetWidth || 304;
    const ph = panel.offsetHeight || 470;
    const vw = window.innerWidth, vh = window.innerHeight, m = 8;
    const petTop = y - h;
    const spaceAbove = petTop - 8;
    let top;
    if (ph <= spaceAbove) top = spaceAbove - ph;
    else if (ph <= vh - y - 10) top = y + 6;
    else top = m;
    top = clamp(top, m, Math.max(m, vh - ph - m));
    const left = clamp(Math.round(x - pw / 2), m, Math.max(m, vw - pw - m));

    panel.style.left = left + "px";
    panel.style.top = Math.round(top) + "px";
    const ox = clamp(Math.round(x - left), 28, pw - 28);
    const below = petTop > top + ph / 2;
    panel.style.transformOrigin = ox + "px " + (below ? "100%" : "0%");
  }

  function refreshNear() {
    const show = isHovering || isGearHover || isWardrobeHover || isNearMouse || panelOpen || wardrobeOpen;
    if (show) {
      clearTimeout(nearTimer);
      host.classList.add("near");
    } else {
      clearTimeout(nearTimer);
      nearTimer = setTimeout(() => {
        if (!isHovering && !isGearHover && !isWardrobeHover && !isNearMouse && !panelOpen && !wardrobeOpen) host.classList.remove("near");
      }, 520);
    }
  }

  function openPanel() {
    if (wardrobeOpen) closeWardrobe();
    if (panelOpen) return;
    panelOpen = true;
    lastInteract = performance.now();
    clearTimeout(hoverTimer);
    host.classList.add("panel-open", "near");
    panel.setAttribute("aria-hidden", "false");
    gearBtn.setAttribute("aria-expanded", "true");
    positionPanel();
    Sound.play("ui");
    try { closeBtn.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
  }

  function closePanel() {
    if (!panelOpen) return;
    panelOpen = false;
    host.classList.remove("panel-open");
    panel.setAttribute("aria-hidden", "true");
    gearBtn.setAttribute("aria-expanded", "false");
    const active = root.activeElement;
    if (active && panel.contains(active)) { try { active.blur(); } catch (_) { /* ignore */ } }
    refreshNear();
  }

  function togglePanel() { if (panelOpen) closePanel(); else openPanel(); }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  let booted = false;

  function boot() {
    if (booted) return;
    if (document.getElementById("tiny-pixel-pet-host")) return;
    booted = true;

    buildUi();
    applySize();
    const first = clampGround(window.innerWidth - 22 - w / 2, window.innerHeight - 16);
    x = first.x;
    y = first.y;
    accInit();
    accSeeSkin(settings.skin);
    DATA.skins.forEach((s) => getSheet(s.id));
    lastInteract = performance.now();
    nextIdleAt = lastInteract + rand(4500, 7000);
    placePet(true);
    drawPet();
    syncPanel();

    // Pet interactions
    canvas.addEventListener("pointerdown", onCanvasPointerDown);
    canvas.addEventListener("pointermove", onCanvasPointerMove);
    canvas.addEventListener("pointerup", onCanvasPointerUp);
    canvas.addEventListener("pointercancel", onCanvasPointerCancel);
    canvas.addEventListener("pointerenter", onPetEnter);
    canvas.addEventListener("pointerleave", onPetLeave);
    canvas.addEventListener("contextmenu", (e) => { if (dragCtx) e.preventDefault(); });

    // Gear + panel controls
    gearBtn.addEventListener("pointerenter", onGearEnter);
    gearBtn.addEventListener("pointerleave", onGearLeave);
    gearBtn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); togglePanel(); });
    closeBtn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); closePanel(); });
    soundRow.addEventListener("click", () => changeSetting("sound", !settings.sound));
    autoBtn.addEventListener("click", () => changeSetting("autoSleep", !settings.autoSleep));
    sizeRange.addEventListener("input", () => changeSetting("size", Number(sizeRange.value)));
    aboutEl.addEventListener("toggle", () => { if (panelOpen) positionPanel(); });

    // Keep UI events from leaking into the host page.
    const swallow = ["click", "pointerdown", "pointerup", "mousedown", "mouseup", "wheel", "keydown", "keyup", "contextmenu"];
    swallow.forEach((type) => {
      root.addEventListener(type, (e) => e.stopPropagation());
    });

    // Page-level listeners
    document.addEventListener("click", onDocClick, true);
    document.addEventListener("pointerdown", onDocPointerDown, true);
    document.addEventListener("pointermove", onDocPointerMove, { passive: true });
    document.addEventListener("keydown", onDocKeyDown, true);
    document.documentElement.addEventListener("pointerleave", onDocPointerLeave);
    window.addEventListener("blur", onDocPointerLeave);
    window.addEventListener("resize", onWindowResize, { passive: true });

    if (STORAGE && HAS_CHROME && chrome.storage.onChanged) chrome.storage.onChanged.addListener(onStorageChanged);
    if (HAS_CHROME && chrome.runtime.onMessage) chrome.runtime.onMessage.addListener(onRuntimeMessage);

    readSettings((raw) => {
      if (raw) applySettings(normalizeSettings(raw), { persist: false, external: true, init: true });
    });

    requestAnimationFrame(frame);
    // Safety net: keeps the pet alive if rAF is throttled by the host browser.
    setInterval(() => {
      if (!document.hidden && performance.now() - lastTick >= 45) tick(performance.now());
    }, 40);
  }


// ---- 04-wardrobe.js ----

  // ---------------------------------------------------------------------------
  // Accessory wardrobe UI, unlock toast & preview rendering
  // ---------------------------------------------------------------------------
  let wardrobeOpen = false, isWardrobeHover = false;
  let wardrobeBtn = null, wardrobeEl = null, wardrobeCloseBtn = null, wardrobeGrid = null;
  let wardrobeCountEl = null, wardrobeWornEl = null, wardrobeHintEl = null;
  let wardrobeHintTimer = 0;
  const accCards = {};
  let accPreviewRaf = 0, accPreviewLast = 0;
  let toastEl = null, toastCanvas = null, toastCtx = null, toastTitle = null, toastSub = null;
  const toastQueue = [];
  let toastActive = false, toastTimer = 0, toastHideTimer = 0;

  const WARDROBE_SVG = '<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path d="M9 4.2 4 7.4l2.2 3.4 2-1.1V20h7.6V9.7l2 1.1L20 7.4l-5-3.2c-.4 1.2-1.5 1.9-3 1.9s-2.6-.7-3-1.9z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/></svg>';
  const LOCK_SVG = '<svg viewBox="0 0 24 24" width="9" height="9" aria-hidden="true"><path d="M8 11V8.5a4 4 0 0 1 8 0V11" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><rect x="5.5" y="10.5" width="13" height="9.5" rx="2.2" fill="currentColor"/></svg>';

  const WARDROBE_HTML = `
    <button class="wardrobe-btn" type="button" aria-label="Open accessory wardrobe" aria-expanded="false">${WARDROBE_SVG}<span class="wardrobe-new" aria-hidden="true"></span></button>
    <section class="wardrobe" role="dialog" aria-label="Accessory wardrobe" aria-hidden="true" tabindex="-1">
      <header class="panel-head wardrobe-head">
        <div class="head-text">
          <span class="eyebrow">Dress-up</span>
          <h2 class="panel-title">Wardrobe</h2>
        </div>
        <button class="close wardrobe-close" type="button" aria-label="Close wardrobe">${CLOSE_SVG}</button>
      </header>
      <div class="wardrobe-bar">
        <span class="wardrobe-count"></span>
        <span class="wardrobe-worn"></span>
      </div>
      <div class="wardrobe-hint" role="status" aria-live="polite"></div>
      <div class="wardrobe-grid" role="group" aria-label="Accessories"></div>
      <div class="panel-foot wardrobe-foot"><span class="dot"></span>One item per spot — click a worn item to take it off.</div>
    </section>
    <div class="acc-toast" role="status" aria-live="polite">
      <canvas width="48" height="48" aria-hidden="true"></canvas>
      <div class="acc-toast-text"><strong></strong><span></span><em>Open your wardrobe to wear it</em></div>
    </div>
  `;

  const WARDROBE_CSS = `
    .wardrobe-btn {
      position: absolute; left: 0; top: 0; width: 30px; height: 30px; padding: 0; margin: 0;
      display: flex; align-items: center; justify-content: center;
      border-radius: 50%; border: 2px solid #2b315b; background: #fff9ee; color: #2b315b;
      cursor: pointer; pointer-events: none; opacity: 0;
      transform: translateY(4px) scale(.82);
      box-shadow: 0 2px 0 rgba(43, 49, 91, .32), 0 6px 12px rgba(25, 29, 62, .2);
      transition: opacity .18s ease, transform .2s cubic-bezier(.3, 1.3, .5, 1), background .14s ease, border-color .14s ease;
      -webkit-appearance: none; appearance: none; font: inherit; z-index: 3;
    }
    .wardrobe-btn:hover { background: #ffd06a; }
    .wardrobe-btn:active { transform: translateY(1px) scale(.95); }
    .wardrobe-btn svg { display: block; }
    .wardrobe-new {
      position: absolute; top: -4px; right: -4px; width: 11px; height: 11px; border-radius: 50%;
      background: #ffb32c; border: 2px solid #2b315b; box-shadow: 0 1px 0 rgba(43, 49, 91, .3);
      display: none; pointer-events: none;
    }
    .wardrobe-btn.has-new .wardrobe-new { display: block; animation: accNewPulse 1.6s ease-in-out infinite; }
    @keyframes accNewPulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.18); } }

    :host(.near) .wardrobe-btn { opacity: 1; pointer-events: auto; transform: translateY(0) scale(1); }
    :host(.panel-open) .wardrobe-btn,
    :host(.wardrobe-open) .wardrobe-btn,
    :host(.wardrobe-open) .gear {
      opacity: 0; pointer-events: none; transform: translateY(4px) scale(.82);
    }

    .wardrobe {
      position: absolute; left: 0; top: 0; width: 352px; max-width: calc(100vw - 16px);
      max-height: calc(100vh - 16px); overflow-y: auto; overscroll-behavior: contain;
      pointer-events: none; padding: 15px 14px 11px; z-index: 4;
      border-radius: 22px; border: 2.5px solid #2b315b;
      background:
        radial-gradient(110% 70% at 100% 0%, rgba(255, 208, 120, .28), transparent 55%),
        linear-gradient(180deg, #fffdf8 0%, #fbf4e8 100%);
      box-shadow: 0 5px 0 rgba(43, 49, 91, .2), 0 22px 44px -8px rgba(22, 26, 58, .38), inset 0 1px 0 rgba(255, 255, 255, .9);
      color: #252a52; opacity: 0; visibility: hidden;
      transform: translateY(10px) scale(.96);
      transition: opacity .16s ease, transform .2s cubic-bezier(.2, .85, .3, 1.18), visibility 0s linear .2s;
      outline: none; text-align: left; font-size: 13px; line-height: 1.35;
      font-family: "Segoe UI", system-ui, -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif;
      letter-spacing: normal; font-weight: 400;
      scrollbar-width: thin; scrollbar-color: #d9cfbd transparent;
      -webkit-overflow-scrolling: touch;
    }
    :host(.wardrobe-open) .wardrobe {
      opacity: 1; visibility: visible; pointer-events: auto; transform: translateY(0) scale(1);
      transition: opacity .16s ease, transform .2s cubic-bezier(.2, .85, .3, 1.18), visibility 0s;
    }
    .wardrobe::-webkit-scrollbar { width: 8px; }
    .wardrobe::-webkit-scrollbar-track { background: transparent; }
    .wardrobe::-webkit-scrollbar-thumb { background: #ddd3c2; border-radius: 99px; border: 2px solid #fbf4e8; }

    .wardrobe-bar {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      margin-top: 8px; padding: 6px 9px; border: 2px solid #e8dfcf; border-radius: 12px;
      background: #fffdf9; box-shadow: 0 2px 0 rgba(43, 49, 91, .05);
      font-size: 10.5px; font-weight: 700; color: #6d6a83;
    }
    .wardrobe-count { color: #a85f0a; white-space: nowrap; }
    .wardrobe-worn { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; color: #6d6a83; text-align: right; }

    .wardrobe-hint {
      display: none; margin-top: 8px; padding: 6px 9px; border: 2px solid #f0c673; border-radius: 12px;
      background: #fff3d6; color: #8a5309; font-size: 10.5px; font-weight: 700; line-height: 1.35;
    }
    .wardrobe-hint.show { display: block; }

    .wardrobe-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 9px; }
    .acc-card {
      position: relative; display: flex; align-items: center; gap: 6px; width: 100%; min-height: 76px;
      margin: 0; padding: 6px; border: 2px solid #e8dfcf; border-radius: 16px;
      background: #fffdf9; color: inherit; font: inherit; text-align: left; cursor: pointer;
      -webkit-appearance: none; appearance: none;
      box-shadow: 0 2px 0 rgba(43, 49, 91, .06);
      transition: transform .14s ease, border-color .14s ease, background .14s ease, box-shadow .14s ease;
    }
    .acc-card:hover { transform: translateY(-1px); border-color: #c9bea9; box-shadow: 0 4px 0 rgba(43, 49, 91, .08); }
    .acc-card:active { transform: translateY(1px); box-shadow: none; }
    .acc-card[aria-pressed="true"] { border-color: #2b315b; background: #fff6e6; box-shadow: 0 3px 0 rgba(43, 49, 91, .22); }
    .acc-card.locked { background: #f7f3eb; border-color: #e2d9c9; box-shadow: none; }
    .acc-card.locked:hover { border-color: #d3c7b3; background: #f5f0e6; }
    .acc-card.locked .acc-prev { filter: grayscale(.85); opacity: .58; }
    .acc-card.locked .acc-name { color: #6f6c86; }
    .acc-card.shake { animation: accShake .34s ease; }
    @keyframes accShake {
      0%, 100% { transform: translateX(0); }
      20% { transform: translateX(-4px); }
      40% { transform: translateX(4px); }
      60% { transform: translateX(-3px); }
      80% { transform: translateX(2px); }
    }

    .acc-prev {
      flex: 0 0 48px; width: 48px; height: 48px; border-radius: 12px;
      border: 2px solid rgba(43, 49, 91, .14); overflow: hidden; position: relative;
      display: flex; align-items: center; justify-content: center;
      background: radial-gradient(circle at 30% 22%, #fff8e9, #ffe4b3);
    }
    .acc-prev canvas { width: 48px; height: 48px; display: block; image-rendering: crisp-edges; image-rendering: pixelated; }

    .acc-meta { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
    .acc-name { font-size: 11px; font-weight: 800; line-height: 1.15; color: #252a52; overflow-wrap: break-word; }
    .acc-tags { display: flex; flex-wrap: wrap; gap: 3px; align-items: center; margin-top: 1px; }
    .acc-slot, .acc-rarity {
      font-size: 8px; font-weight: 800; letter-spacing: .04em; text-transform: uppercase;
      padding: 1px 4px; border-radius: 99px; line-height: 1.3; white-space: nowrap; border: 1px solid transparent;
    }
    .acc-slot { background: #efe9dd; color: #6d6a83; border-color: #e2d9c9; }
    .acc-rarity--common { background: #e6f4ea; color: #247345; border-color: #b9dfc6; }
    .acc-rarity--uncommon { background: #e0f4f1; color: #14776f; border-color: #a9ddd6; }
    .acc-rarity--rare { background: #e3eeff; color: #2259b5; border-color: #b3cdf7; }
    .acc-rarity--epic { background: #f0e6ff; color: #6338ad; border-color: #d2bdf5; }
    .acc-rarity--legendary { background: #fff0c9; color: #96600a; border-color: #f1d083; }
    .acc-req { font-size: 8.5px; font-weight: 600; line-height: 1.25; color: #77748d; margin-top: 2px; overflow-wrap: anywhere; }
    .acc-progress {
      display: block; height: 6px; border-radius: 99px; background: #ece5d8; border: 1.5px solid #d5cbb9;
      overflow: hidden; margin-top: 3px;
    }
    .acc-progress i { display: block; height: 100%; width: 0; border-radius: 99px; background: linear-gradient(90deg, #ffb32c, #ffd66e); }
    .acc-reqtext { font-size: 8px; font-weight: 800; color: #a85f0a; line-height: 1.2; }
    .acc-card.unlocked .acc-progress, .acc-card.unlocked .acc-reqtext { display: none; }
    .acc-card.unlocked .acc-req { color: #6f6c86; margin-top: 3px; }

    .acc-state {
      position: absolute; top: -6px; right: -4px; width: 18px; height: 18px; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 1px 0 rgba(43, 49, 91, .25);
    }
    .acc-state--none { display: none; }
    .acc-state--lock { background: #f1eadf; border: 2px solid #c9bea9; color: #8a879d; }
    .acc-state--worn { background: #ffb32c; border: 2px solid #2b315b; color: #2b315b; }

    .wardrobe-foot { margin-top: 9px; }

    .acc-toast {
      position: absolute; left: 0; top: 0; z-index: 6; display: flex; align-items: center; gap: 8px;
      max-width: min(270px, calc(100vw - 16px)); padding: 7px 11px 7px 8px;
      border-radius: 16px; border: 2.5px solid #2b315b;
      background: linear-gradient(180deg, #fffdf8, #fff3d8);
      box-shadow: 0 4px 0 rgba(43, 49, 91, .22), 0 14px 28px -8px rgba(22, 26, 58, .4);
      pointer-events: none; opacity: 0; visibility: hidden; transform: translateY(8px) scale(.92);
      transition: opacity .2s ease, transform .26s cubic-bezier(.2, 1.25, .4, 1), visibility 0s linear .26s;
      color: #252a52; text-align: left;
    }
    .acc-toast.show {
      opacity: 1; visibility: visible; transform: translateY(0) scale(1);
      transition: opacity .2s ease, transform .26s cubic-bezier(.2, 1.25, .4, 1), visibility 0s;
    }
    .acc-toast canvas {
      flex: 0 0 48px; width: 48px; height: 48px; display: block; border-radius: 12px;
      border: 2px solid rgba(43, 49, 91, .16); background: radial-gradient(circle at 30% 22%, #fff8e9, #ffe1a9);
      image-rendering: crisp-edges; image-rendering: pixelated;
    }
    .acc-toast-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
    .acc-toast strong { display: block; font-size: 11.5px; font-weight: 800; line-height: 1.2; color: #23284f; }
    .acc-toast span { display: block; font-size: 10px; font-weight: 700; line-height: 1.25; color: #55536e; }
    .acc-toast em { display: block; font-style: normal; font-size: 9px; font-weight: 800; letter-spacing: .015em; color: #a85f0a; margin-top: 1px; }

    .wardrobe button:focus-visible, .wardrobe-btn:focus-visible { outline: 2px solid #ffb32c; outline-offset: 2px; }

    @media (prefers-reduced-motion: reduce) {
      .wardrobe, .wardrobe-btn, .acc-card, .acc-toast, .wardrobe-new { transition: none !important; animation: none !important; }
    }
  `;

  function initWardrobeUi() {
    wardrobeBtn = root.querySelector(".wardrobe-btn");
    wardrobeEl = root.querySelector(".wardrobe");
    wardrobeCloseBtn = wardrobeEl.querySelector(".wardrobe-close");
    wardrobeGrid = wardrobeEl.querySelector(".wardrobe-grid");
    wardrobeCountEl = wardrobeEl.querySelector(".wardrobe-count");
    wardrobeWornEl = wardrobeEl.querySelector(".wardrobe-worn");
    wardrobeHintEl = wardrobeEl.querySelector(".wardrobe-hint");
    toastEl = root.querySelector(".acc-toast");
    toastCanvas = toastEl.querySelector("canvas");
    toastCtx = toastCanvas.getContext("2d");
    toastTitle = toastEl.querySelector("strong");
    toastSub = toastEl.querySelector("span");
    buildAccCards();
    wardrobeBtn.addEventListener("pointerenter", onWardrobeEnter);
    wardrobeBtn.addEventListener("pointerleave", onWardrobeLeave);
    wardrobeBtn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); toggleWardrobe(); });
    wardrobeCloseBtn.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); closeWardrobe(); });
    syncWardrobe();
  }

  function onWardrobeEnter() { isWardrobeHover = true; clearTimeout(hoverTimer); refreshNear(); }
  function onWardrobeLeave() { isWardrobeHover = false; refreshNear(); }

  function buildAccCards() {
    ACC_CATALOG.forEach((item) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "acc-card locked";
      btn.dataset.acc = item.id;
      btn.dataset.slot = item.slot;
      btn.setAttribute("aria-pressed", "false");
      btn.setAttribute("aria-disabled", "true");
      btn.innerHTML =
        '<span class="acc-prev"><canvas width="48" height="48" aria-hidden="true"></canvas></span>' +
        '<span class="acc-meta">' +
          '<span class="acc-name"></span>' +
          '<span class="acc-tags"><span class="acc-slot"></span><span class="acc-rarity acc-rarity--' + item.rarity + '"></span></span>' +
          '<span class="acc-req"></span>' +
          '<span class="acc-progress" aria-hidden="true"><i></i></span>' +
          '<span class="acc-reqtext"></span>' +
        '</span>' +
        '<span class="acc-state acc-state--lock" aria-hidden="true"></span>';
      btn.querySelector(".acc-name").textContent = item.name;
      btn.querySelector(".acc-slot").textContent = ACC_SLOT_LABEL[item.slot];
      btn.querySelector(".acc-rarity").textContent = ACC_RARITY_LABEL[item.rarity];
      const c2 = btn.querySelector("canvas").getContext("2d");
      btn.addEventListener("click", () => onAccCardClick(item));
      btn.addEventListener("animationend", () => btn.classList.remove("shake"));
      wardrobeGrid.appendChild(btn);
      accCards[item.id] = {
        btn: btn, ctx: c2, req: btn.querySelector(".acc-req"),
        prog: btn.querySelector(".acc-progress"), fill: btn.querySelector(".acc-progress i"),
        reqText: btn.querySelector(".acc-reqtext"), state: btn.querySelector(".acc-state"), drawn: false
      };
    });
  }

  function onAccCardClick(item) {
    const res = accEquip(item.id);
    if (res === "locked") {
      const prog = accProgress(item);
      Sound.play("ui");
      showWardrobeHint("Locked — " + item.req + " (" + prog.text + ")");
      const c = accCards[item.id];
      if (c) {
        c.btn.classList.remove("shake");
        void c.btn.offsetWidth;
        c.btn.classList.add("shake");
      }
    }
  }

  function showWardrobeHint(text) {
    if (!wardrobeHintEl) return;
    wardrobeHintEl.textContent = text;
    wardrobeHintEl.classList.add("show");
    clearTimeout(wardrobeHintTimer);
    wardrobeHintTimer = setTimeout(() => {
      wardrobeHintEl.classList.remove("show");
      if (wardrobeOpen) positionWardrobe();
    }, 3200);
  }

  function clearWardrobeHint() {
    if (wardrobeHintEl) { wardrobeHintEl.classList.remove("show"); wardrobeHintEl.textContent = ""; }
    clearTimeout(wardrobeHintTimer);
  }

  function syncWardrobe() {
    if (!wardrobeEl) return;
    let unlockedCount = 0;
    const worn = [];
    ACC_CATALOG.forEach((item) => {
      const c = accCards[item.id];
      if (!c) return;
      const open = !!accState.unlocked[item.id];
      const on = accState.equipped[item.slot] === item.id;
      const prog = accProgress(item);
      if (open) unlockedCount++;
      if (on) worn.push(item.name);
      c.btn.classList.toggle("locked", !open);
      c.btn.classList.toggle("unlocked", open);
      c.btn.classList.toggle("worn", on);
      c.btn.setAttribute("aria-pressed", on ? "true" : "false");
      c.btn.setAttribute("aria-disabled", open ? "false" : "true");
      const label = open
        ? item.name + ", " + ACC_SLOT_LABEL[item.slot] + ", " + (on ? "worn. Press to take off." : "unlocked. Press to wear.")
        : item.name + ", " + ACC_SLOT_LABEL[item.slot] + ", locked. " + item.req + ". Progress " + prog.text;
      c.btn.setAttribute("aria-label", label);
      c.req.textContent = open ? (on ? "Worn — press to take off" : "Unlocked — press to wear") : item.req;
      c.fill.style.width = Math.round(clamp(prog.pct, 0, 1) * 100) + "%";
      c.reqText.textContent = prog.text;
      c.state.className = "acc-state " + (on ? "acc-state--worn" : open ? "acc-state--none" : "acc-state--lock");
      c.state.innerHTML = on ? CHECK_SVG : (open ? "" : LOCK_SVG);
      if (!c.drawn || wardrobeOpen) {
        drawAccPreview(c.ctx, item.id);
        c.drawn = true;
      }
    });
    if (wardrobeCountEl) wardrobeCountEl.textContent = unlockedCount + " / " + ACC_CATALOG.length + " unlocked";
    if (wardrobeWornEl) {
      let txt = "Nothing worn yet";
      if (worn.length) txt = "Wearing: " + worn.slice(0, 2).join(", ") + (worn.length > 2 ? " +" + (worn.length - 2) : "");
      wardrobeWornEl.textContent = txt;
      wardrobeWornEl.title = worn.length ? worn.join(", ") : "";
    }
  }

  function markWardrobeNew() {
    if (wardrobeBtn && !wardrobeOpen) wardrobeBtn.classList.add("has-new");
  }

  function clearWardrobeNew() {
    if (wardrobeBtn) wardrobeBtn.classList.remove("has-new");
  }

  // ---- Preview animation (only while the wardrobe is open) ----
  function accPreviewTick(ts) {
    if (!wardrobeOpen) { accPreviewRaf = 0; return; }
    if (ts - accPreviewLast >= 90) {
      accPreviewLast = ts;
      const a = accCards.sparkles, b = accCards.float_stars;
      if (a) drawAccPreview(a.ctx, "sparkles");
      if (b) drawAccPreview(b.ctx, "float_stars");
    }
    accPreviewRaf = requestAnimationFrame(accPreviewTick);
  }
  function startAccPreviewLoop() {
    if (accPreviewRaf) return;
    accPreviewLast = 0;
    accPreviewRaf = requestAnimationFrame(accPreviewTick);
  }
  function stopAccPreviewLoop() {
    if (accPreviewRaf) { cancelAnimationFrame(accPreviewRaf); accPreviewRaf = 0; }
  }

  // ---- Unlock toast queue ----
  function showUnlockToasts(items) {
    if (!items || !items.length) return;
    for (let i = 0; i < items.length; i++) toastQueue.push(items[i]);
    if (!toastActive) nextUnlockToast();
  }

  function nextUnlockToast() {
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    if (!toastEl || !toastQueue.length) {
      toastActive = false;
      if (toastEl) toastEl.classList.remove("show");
      return;
    }
    const item = toastQueue.shift();
    toastActive = true;
    toastTitle.textContent = "New accessory unlocked!";
    toastSub.textContent = item.name + " · " + ACC_SLOT_LABEL[item.slot];
    drawAccPreview(toastCtx, item.id);
    positionToast();
    toastEl.classList.remove("show");
    void toastEl.offsetWidth;
    toastEl.classList.add("show");
    toastTimer = setTimeout(() => {
      toastEl.classList.remove("show");
      toastHideTimer = setTimeout(nextUnlockToast, 240);
    }, 3000);
  }

  function positionToast() {
    if (!toastEl) return;
    const tw = toastEl.offsetWidth || 250, th = toastEl.offsetHeight || 64;
    const vw = window.innerWidth, vh = window.innerHeight, m = 8;
    const left = clamp(x - tw / 2, m, Math.max(m, vw - tw - m));
    let top = y - h - th - 38;
    if (top < m) top = clamp(y - h - 4, m, Math.max(m, vh - th - m));
    if (top + th > vh - m) top = Math.max(m, vh - th - m);
    toastEl.style.left = Math.round(left) + "px";
    toastEl.style.top = Math.round(top) + "px";
  }

  // ---- Open / close ----
  function positionWardrobe() {
    if (!wardrobeEl) return;
    const ww = wardrobeEl.offsetWidth || 352;
    const wh = wardrobeEl.offsetHeight || 520;
    const vw = window.innerWidth, vh = window.innerHeight, m = 8;
    const petTop = y - h;
    const spaceAbove = petTop - 8;
    let top;
    if (wh <= spaceAbove) top = spaceAbove - wh;
    else if (wh <= vh - y - 10) top = y + 6;
    else top = m;
    top = clamp(top, m, Math.max(m, vh - wh - m));
    const left = clamp(Math.round(x - ww / 2), m, Math.max(m, vw - ww - m));
    wardrobeEl.style.left = left + "px";
    wardrobeEl.style.top = Math.round(top) + "px";
    const ox = clamp(Math.round(x - left), 28, Math.max(28, ww - 28));
    const below = petTop > top + wh / 2;
    wardrobeEl.style.transformOrigin = ox + "px " + (below ? "100%" : "0%");
  }

  function openWardrobe() {
    if (wardrobeOpen || !wardrobeEl) return;
    if (panelOpen) closePanel();
    wardrobeOpen = true;
    lastInteract = performance.now();
    clearTimeout(hoverTimer);
    host.classList.add("wardrobe-open", "near");
    wardrobeEl.setAttribute("aria-hidden", "false");
    wardrobeBtn.setAttribute("aria-expanded", "true");
    clearWardrobeNew();
    clearWardrobeHint();
    syncWardrobe();
    positionWardrobe();
    Sound.play("ui");
    startAccPreviewLoop();
    try { wardrobeCloseBtn.focus({ preventScroll: true }); } catch (_) { /* ignore */ }
  }

  function closeWardrobe() {
    if (!wardrobeOpen) return;
    wardrobeOpen = false;
    host.classList.remove("wardrobe-open");
    wardrobeEl.setAttribute("aria-hidden", "true");
    wardrobeBtn.setAttribute("aria-expanded", "false");
    clearWardrobeHint();
    stopAccPreviewLoop();
    const active = root.activeElement;
    if (active && wardrobeEl.contains(active)) { try { active.blur(); } catch (_) { /* ignore */ } }
    refreshNear();
  }

  function toggleWardrobe() {
    if (wardrobeOpen) closeWardrobe();
    else openWardrobe();
  }

// ---- 05-boot.js ----

  boot();
})();

