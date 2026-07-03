/* ===================================================================
   NEON ANGLER  —  app.js
   MediaPipe tasks-vision (Face + Hand) controlled pixel-art fishing.
   Pure JS module. Only external dep: mediapipe tasks-vision (CDN, ESM).
=================================================================== */

import {
  FaceLandmarker,
  HandLandmarker,
  FilesetResolver,
} from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs";

/* ------------------------------------------------------------------ *
 *  DOM
 * ------------------------------------------------------------------ */
const $ = (id) => document.getElementById(id);
const game = $("game"), gx = game.getContext("2d");
const cam = $("cam"), overlay = $("overlay"), ox = overlay.getContext("2d");
const camBtn = $("camBtn"), camStatus = $("camStatus");
const headVal = $("headVal"), handVal = $("handVal"), faceVal = $("faceVal"), lineVal = $("lineVal");
const scoreNum = $("scoreNum"), comboTag = $("comboTag");
const stageOverlay = $("stageOverlay"), startBtn = $("startBtn"), modeHint = $("modeHint");
const fpsTag = $("fpsTag");

gx.imageSmoothingEnabled = false;

/* ------------------------------------------------------------------ *
 *  MAPS
 * ------------------------------------------------------------------ */
const MAPS = [
  { id:"neon-bay",   name:"NEON BAY",    diff:1, color:"#29e7ff",
    water:"#06283d", deep:"#041a2b", fishSpeed:0.5, rareBoost:1.0, desc:"잔잔한 입문 해역" },
  { id:"void-reef",  name:"VOID REEF",   diff:2, color:"#a855ff",
    water:"#1a0833", deep:"#0e041f", fishSpeed:0.8, rareBoost:1.4, desc:"보라빛 심해 산호초" },
  { id:"hot-trench", name:"HOT TRENCH",  diff:3, color:"#ff3df0",
    water:"#330a26", deep:"#1f0417", fishSpeed:1.2, rareBoost:1.9, desc:"위험한 핑크 해구" },
];
let map = MAPS[0];

/* ------------------------------------------------------------------ *
 *  FISH SPECIES
 * ------------------------------------------------------------------ */
const SPECIES = [
  { key:"guppy",   name:"GUPPY",   rarity:"common",   color:"#39ff8b", score:10, weight:46 },
  { key:"tetra",   name:"TETRA",   rarity:"common",   color:"#29e7ff", score:15, weight:32 },
  { key:"angler",  name:"ANGLER",  rarity:"uncommon", color:"#a855ff", score:35, weight:16 },
  { key:"koi",     name:"NEON KOI",rarity:"rare",     color:"#ff3df0", score:80, weight:5  },
  { key:"dragon",  name:"DRAGON",  rarity:"epic",     color:"#ffd23d", score:200,weight:1  },
  { key:"bomb",    name:"SEA MINE",rarity:"bomb",     color:"#ff4d4d", score:-60,weight:9, bomb:true },
];
const RARE_KEYS = ["koi", "dragon"]; // surprise-spawn pool

/* ------------------------------------------------------------------ *
 *  GAME STATE
 * ------------------------------------------------------------------ */
const W = game.width, H = game.height;
const WATER_Y = 70;           // surface line
const state = {
  rodX: W / 2,                // boat / rod horizontal pos
  rodTargetX: W / 2,
  hookY: WATER_Y - 8,         // current hook depth
  lineDown: false,            // cast or not
  reeling: false,
  fish: [],
  hooked: null,               // currently biting fish
  score: 0,
  combo: 0, comboTimer: 0,
  ripples: [],                // neon shockwaves
  particles: [],
  caught: {},                 // species.key -> count
  spawnCD: 0,
  smileBoost: 0,              // 0..1
  shake: 0,                   // explosion screen-shake timer
  best: 0,                    // best single-catch score
  bestCombo: 0,
  minesHit: 0,
  started: false,
};

/* control inputs (filled by vision OR keyboard) */
const input = {
  yaw: 0,          // -1 left .. +1 right
  pitch: 0,        // -1 up .. +1 down
  headLabel: "—",
  hand: "none",    // 'fist' | 'open' | 'none'
  handX: 0.5,      // normalized
  waving: false,
  smile: 0,        // 0..1
  surprise: 0,     // 0..1
  faceLabel: "—",
  fistEdge: false, // rising edge of fist this frame
};

/* ------------------------------------------------------------------ *
 *  MAP UI
 * ------------------------------------------------------------------ */
function buildMaps() {
  const list = $("mapList");
  list.innerHTML = "";
  MAPS.forEach((m) => {
    const card = document.createElement("button");
    card.className = "map-card" + (m.id === map.id ? " sel" : "");
    card.style.setProperty("--map-c", m.color);
    const pips = "■".repeat(m.diff) + "□".repeat(3 - m.diff);
    card.innerHTML =
      `<div class="map-name">${m.name}</div>
       <div class="map-meta">
         <span>${m.desc}</span>
         <span class="diff-pips"><b>${pips}</b></span>
       </div>`;
    card.onclick = () => selectMap(m);
    list.appendChild(card);
  });
}
function selectMap(m) {
  map = m;
  document.documentElement.style.setProperty("--accent", m.color);
  buildMaps();
}
selectMap(map);
buildMaps();

startBtn.onclick = () => {
  state.started = true;
  startBtn.classList.add("live");
  startBtn.querySelector("span").textContent = "◉ DIVING…";
  modeHint.textContent = `${map.name} 다이브 시작! 행운을 빌어요 🎣`;
  flash("DIVE!", 900);
};

/* ------------------------------------------------------------------ *
 *  COLLECTION UI
 * ------------------------------------------------------------------ */
function buildCollection() {
  const grid = $("collectionGrid");
  grid.innerHTML = "";
  SPECIES.forEach((sp) => {
    const got = state.caught[sp.key] || 0;
    const slot = document.createElement("div");
    slot.className = "fish-slot " +
      (sp.bomb ? "bomb" : got ? "got" : "locked");
    slot.style.setProperty("--fc", sp.color);

    // 점수 배지 (색상별 점수 = 범례 역할)
    const pts = document.createElement("span");
    pts.className = "pts";
    pts.textContent = sp.score > 0 ? "+" + sp.score : sp.score;
    slot.appendChild(pts);

    const c = document.createElement("canvas");
    c.width = 18; c.height = 18;
    const cc = c.getContext("2d");
    cc.imageSmoothingEnabled = false;
    cc.translate(9, 10);                // 슬롯 중앙 정렬
    drawFishSprite(cc, sp, 0);
    slot.appendChild(c);

    // 이름
    const nm = document.createElement("span");
    nm.className = "nm"; nm.textContent = sp.name;
    slot.appendChild(nm);

    if (got) {
      const cnt = document.createElement("span");
      cnt.className = "cnt"; cnt.textContent = "x" + got;
      slot.appendChild(cnt);
    }
    grid.appendChild(slot);
  });
}
buildCollection();

/* ------------------------------------------------------------------ *
 *  STATS + MISSIONS DOCK
 * ------------------------------------------------------------------ */
const MISSIONS = [
  { label:"첫 손맛 — 아무 물고기나 1마리", goal:1,   get:() => totalCaught() },
  { label:"희귀종 포획 — KOI / DRAGON",    goal:1,   get:() => (state.caught.koi||0)+(state.caught.dragon||0) },
  { label:"스코어 300 달성",               goal:300, get:() => state.score },
  { label:"콤보 x5 달성",                  goal:5,   get:() => state.bestCombo },
];
function totalCaught(){ let n=0; for(const k in state.caught) n+=state.caught[k]; return n; }

function updateDock(){
  const real = SPECIES.filter(s => !s.bomb);
  $("statTotal").textContent = totalCaught();
  $("statSpecies").textContent = real.filter(s => state.caught[s.key]).length + "/" + real.length;
  $("statBest").textContent = state.best;
  $("statMines").textContent = state.minesHit;

  const list = $("missionList");
  list.innerHTML = "";
  for (const m of MISSIONS){
    const cur = Math.min(m.goal, m.get());
    const done = cur >= m.goal;
    const row = document.createElement("div");
    row.className = "mission" + (done ? " done" : "");
    row.innerHTML =
      `<div class="m-top"><span>${done ? "✔" : "▸"} ${m.label}</span><span>${cur}/${m.goal}</span></div>
       <div class="m-bar"><div class="m-fill" style="width:${(cur/m.goal*100).toFixed(0)}%"></div></div>`;
    list.appendChild(row);
  }
}
updateDock();

/* ------------------------------------------------------------------ *
 *  VISION  (MediaPipe)
 * ------------------------------------------------------------------ */
let faceLM = null, handLM = null, visionReady = false, running = false, lastVideoTime = -1;

async function initVision() {
  camStatus.textContent = "LOADING MODELS…";
  const fileset = await FilesetResolver.forVisionTasks(
    "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm"
  );
  faceLM = await FaceLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
      delegate: "GPU",
    },
    runningMode: "VIDEO",
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });
  handLM = await HandLandmarker.createFromOptions(fileset, {
    baseOptions: {
      modelAssetPath:
        "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
      delegate: "GPU",
    },
    runningMode: "VIDEO",
    numHands: 1,
  });
  visionReady = true;
}

camBtn.onclick = async () => {
  if (running) return;
  try {
    camBtn.disabled = true;
    if (!visionReady) await initVision();
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 640, height: 480, facingMode: "user" },
    });
    cam.srcObject = stream;
    await cam.play();
    running = true;
    camBtn.classList.add("on");
    camBtn.textContent = "◉ CAMERA LIVE";
    camStatus.textContent = "TRACKING…";
    requestAnimationFrame(visionLoop);
  } catch (e) {
    console.error(e);
    camStatus.textContent = "CAM ERROR — 키보드로 플레이하세요";
    camBtn.disabled = false;
    camBtn.textContent = "◉ RETRY CAMERA";
  }
};

/* head-pose smoothing buffers */
let yawS = 0, pitchS = 0;
const handXBuf = [];   // for wave detection

function visionLoop() {
  if (!running) return;
  const now = performance.now();

  if (cam.currentTime !== lastVideoTime && cam.videoWidth) {
    lastVideoTime = cam.currentTime;
    ox.clearRect(0, 0, overlay.width, overlay.height);

    /* ---- FACE ---- */
    const fr = faceLM.detectForVideo(cam, now);
    if (fr.facialTransformationMatrixes?.length) {
      const m = fr.facialTransformationMatrixes[0].data; // column-major 4x4
      // rotation euler from matrix
      const r10 = m[1], r00 = m[0], r20 = m[2], r21 = m[6], r22 = m[10];
      let pitch = Math.atan2(r21, r22) * 180 / Math.PI; // X
      let yaw   = Math.atan2(-r20, Math.hypot(r21, r22)) * 180 / Math.PI; // Y
      // smooth
      yawS   = yawS   * 0.6 + yaw   * 0.4;
      pitchS = pitchS * 0.6 + pitch * 0.4;

      input.yaw = clamp(-yawS / 22, -1, 1);   // sign tuned for mirrored feel
      // pitch: looking down -> rod cast. neutral ~ +5..+10 deg, so offset.
      const p = pitchS + 6;
      input.pitch = clamp(p / 18, -1, 1);

      input.headLabel =
        input.yaw < -0.35 ? "◀ LEFT" :
        input.yaw >  0.35 ? "RIGHT ▶" :
        input.pitch < -0.4 ? "▲ UP" :
        input.pitch >  0.4 ? "▼ DOWN" : "● CENTER";

      drawFaceDots(fr.faceLandmarks[0]);
    }
    if (fr.faceBlendshapes?.length) {
      const bs = fr.faceBlendshapes[0].categories;
      const get = (n) => bs.find((c) => c.categoryName === n)?.score || 0;
      input.smile = Math.max(get("mouthSmileLeft"), get("mouthSmileRight"));
      input.surprise = Math.max(get("jawOpen"), get("eyeWideLeft"), get("eyeWideRight"));
      input.faceLabel =
        input.surprise > 0.55 ? "😲 SURPRISED" :
        input.smile > 0.4 ? "😀 SMILE" : "😐 NEUTRAL";
    } else {
      input.smile = 0; input.surprise = 0;
    }

    /* ---- HAND ---- */
    const hr = handLM.detectForVideo(cam, now);
    if (hr.landmarks?.length) {
      const lm = hr.landmarks[0];
      input.hand = classifyHand(lm);
      input.handX = 1 - lm[9].x; // mirror
      // wave detection: variance of recent palm x
      handXBuf.push(lm[9].x);
      if (handXBuf.length > 12) handXBuf.shift();
      input.waving = detectWave(handXBuf);
      drawHandDots(lm);
    } else {
      input.hand = "none"; input.waving = false; handXBuf.length = 0;
    }
    camStatus.textContent = "TRACKING ●";
  }

  // fps
  fpsTag.textContent = "FPS " + Math.round(1000 / Math.max(1, now - (visionLoop._t || now)));
  visionLoop._t = now;
  requestAnimationFrame(visionLoop);
}

/* fist vs open palm via curl test */
function classifyHand(lm) {
  const wrist = lm[0];
  const tips = [8, 12, 16, 20], pips = [6, 10, 14, 18];
  let curled = 0;
  for (let i = 0; i < 4; i++) {
    const dT = dist(lm[tips[i]], wrist), dP = dist(lm[pips[i]], wrist);
    if (dT < dP * 1.06) curled++;   // 살짝 완화 → 주먹이 잘 인식됨
  }
  if (curled >= 3) return "fist";
  if (curled === 0) return "open";
  return "none";
}
function detectWave(buf) {
  if (buf.length < 8) return false;
  let min = 1, max = 0, crossings = 0, prev = 0;
  for (let i = 1; i < buf.length; i++) {
    min = Math.min(min, buf[i]); max = Math.max(max, buf[i]);
    const d = Math.sign(buf[i] - buf[i - 1]);
    if (d && d !== prev) { crossings++; prev = d; }
  }
  return (max - min) > 0.10 && crossings >= 3;
}

function drawFaceDots(lm) {
  ox.fillStyle = "rgba(41,231,255,0.85)";
  for (const i of [1, 33, 263, 61, 291, 10, 152, 234, 454]) {
    ox.fillRect(lm[i].x * overlay.width - 1.5, lm[i].y * overlay.height - 1.5, 3, 3);
  }
}
function drawHandDots(lm) {
  ox.strokeStyle = "rgba(255,61,240,0.9)"; ox.lineWidth = 1.5;
  const bones = [[0,5],[5,8],[0,9],[9,12],[0,13],[13,16],[0,17],[17,20],[0,1],[1,4]];
  ox.beginPath();
  for (const [a, b] of bones) {
    ox.moveTo(lm[a].x * overlay.width, lm[a].y * overlay.height);
    ox.lineTo(lm[b].x * overlay.width, lm[b].y * overlay.height);
  }
  ox.stroke();
  ox.fillStyle = "#fff";
  for (const t of [4,8,12,16,20]) ox.fillRect(lm[t].x*overlay.width-1.5, lm[t].y*overlay.height-1.5, 3, 3);
}

/* ------------------------------------------------------------------ *
 *  KEYBOARD FALLBACK
 * ------------------------------------------------------------------ */
const keys = {};
addEventListener("keydown", (e) => {
  keys[e.key.toLowerCase()] = true;
  if (e.key === " ") e.preventDefault();
});
addEventListener("keyup", (e) => (keys[e.key.toLowerCase()] = false));

function pollKeyboard() {
  if (running) return; // camera owns input when live
  input.yaw = (keys["d"] ? 1 : 0) - (keys["a"] ? 1 : 0);
  input.pitch = (keys["s"] ? 1 : 0) - (keys["w"] ? 1 : 0);
  input.hand = keys["j"] ? "fist" : keys["k"] ? "open" : "none";
  input.waving = !!keys[" "];
  input.smile = keys["m"] ? 0.8 : 0;
  input.surprise = keys["n"] ? 0.8 : 0;
  input.headLabel =
    input.yaw < 0 ? "◀ LEFT" : input.yaw > 0 ? "RIGHT ▶" :
    input.pitch < 0 ? "▲ UP" : input.pitch > 0 ? "▼ DOWN" : "● CENTER";
  input.faceLabel = input.surprise ? "😲 SURPRISED" : input.smile ? "😀 SMILE" : "😐 NEUTRAL";
}

/* ------------------------------------------------------------------ *
 *  GAME UPDATE
 * ------------------------------------------------------------------ */
let prevFist = false;
function update(dt) {
  pollKeyboard();

  // fist rising edge
  input.fistEdge = input.hand === "fist" && !prevFist;
  prevFist = input.hand === "fist";

  /* rod horizontal from yaw */
  state.rodTargetX = clamp(W/2 + input.yaw * (W/2 - 30), 22, W - 22);
  state.rodX += (state.rodTargetX - state.rodX) * Math.min(1, dt * 8);

  /* line depth — head tilt AMOUNT controls speed (proportional).
     정면(데드존)이면 그 자리에 정지, 많이 숙일수록 빨리 내려가고,
     많이 들수록 빨리 올라간다. */
  const DZ = 0.12;                 // 중앙 데드존
  let pv = 0;
  if (input.pitch >  DZ) pv = (input.pitch - DZ) / (1 - DZ);   // 숙임 → 하강(+)
  else if (input.pitch < -DZ) pv = (input.pitch + DZ) / (1 - DZ); // 들기 → 상승(-)
  // 손바닥을 펴면 줄이 추가로 풀려 더 빨리 내려간다
  if (input.hand === "open") pv = Math.max(pv, 0.4);

  const LINE_SPEED = 165;          // px/sec at full tilt
  state.hookY += pv * LINE_SPEED * dt;
  state.hookY = clamp(state.hookY, WATER_Y - 8, H - 12);

  const pct = Math.round(Math.abs(pv) * 100);
  lineVal.textContent =
    pv > 0.02 ? `▼ CAST ${pct}%` :
    pv < -0.02 ? `▲ REEL ${pct}%` :
    (state.hookY > WATER_Y ? "● HOLD" : "UP");

  /* spawn fish — smile boosts rate */
  state.smileBoost = state.smileBoost * 0.92 + input.smile * 0.08;
  state.spawnCD -= dt * (1 + state.smileBoost * 2);
  if (state.spawnCD <= 0 && state.fish.length < 9) {
    spawnFish(input.surprise > 0.5);
    state.spawnCD = (1.4 / map.fishSpeed) * (0.7 + Math.random());
  }
  // surprise -> guaranteed rare pop occasionally
  if (input.surprise > 0.6 && Math.random() < dt * 1.2 && state.fish.length < 10) {
    spawnFish(true);
  }

  /* hand wave -> neon ripple + lure */
  if (input.waving && Math.random() < dt * 6) {
    const lx = W * 0.15 + input.handX * W * 0.7;
    state.ripples.push({ x: clamp(lx, 20, W-20), y: WATER_Y + 30 + Math.random()*60, r: 2, max: 40, a: 1 });
  }

  /* update fish */
  const hookActive = state.hookY > WATER_Y + 4;

  // 이미 문 물고기 해제 조건: 사라졌거나, 손바닥을 펴서 놓아줄 때
  if (state.hooked && (!state.fish.includes(state.hooked) || input.hand === "open")) {
    state.hooked = null;
  }

  for (const f of state.fish) {
    if (f === state.hooked) {
      // 문 물고기는 갈고리에 딱 붙어 도망가지 않는다 → 주먹 쥘 시간 확보,
      // 줄을 끌어올리면 같이 따라온다.
      f.x += (state.rodX - f.x) * Math.min(1, dt * 14);
      f.y += (state.hookY - f.y) * Math.min(1, dt * 14);
      continue;
    }
    // base swim
    f.x += f.vx * dt * 26 * map.fishSpeed;
    f.y += Math.sin(performance.now()*0.003 + f.phase) * dt * 8;
    // lure: drawn toward hook when waving
    if (input.waving && hookActive) {
      const dx = state.rodX - f.x, dy = state.hookY - f.y;
      const d = Math.hypot(dx, dy);
      if (d < 90) { f.x += dx/d * dt * 30; f.y += dy/d * dt * 30; }
    }
    // wrap
    if (f.x < -16) f.x = W + 16;
    if (f.x > W + 16) f.x = -16;
    f.y = clamp(f.y, WATER_Y + 10, H - 10);
  }

  // 아직 안 물었으면, 갈고리가 물속에 있을 때 가장 가까운 물고기를 문다
  if (!state.hooked && hookActive) {
    let nd = 22, nb = null;
    for (const f of state.fish) {
      const d = Math.hypot(f.x - state.rodX, f.y - state.hookY);
      if (d < nd) { nd = d; nb = f; }
    }
    state.hooked = nb;
  }

  /* catch — 주먹을 쥐고 있는 동안 사정거리 안 물고기를 잡는다.
     (엣지가 아니라 hold 방식이라 손 인식이 살짝 떨려도 잘 잡힘) */
  if (input.hand === "fist" && state.hooked) {
    catchFish(state.hooked);
  }

  /* ripples */
  for (const r of state.ripples) { r.r += dt * 60; r.a -= dt * 1.2; }
  state.ripples = state.ripples.filter((r) => r.a > 0);

  /* particles */
  for (const p of state.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt; p.vy += dt * 120; p.life -= dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);

  /* combo timer */
  if (state.comboTimer > 0) { state.comboTimer -= dt; if (state.comboTimer <= 0) state.combo = 0; }

  /* explosion shake decay */
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt);

  /* status HUD */
  headVal.textContent = input.headLabel;
  handVal.textContent =
    input.waving ? "〰 WAVING" : input.hand === "fist" ? "✊ FIST" :
    input.hand === "open" ? "✋ OPEN" : "—";
  handVal.classList.toggle("hot", input.waving || input.hand === "fist");
  faceVal.textContent = input.faceLabel;
  faceVal.classList.toggle("hot", input.surprise > 0.5);
}

function spawnFish(forceRare) {
  let sp;
  if (forceRare) {
    sp = SPECIES.find((s) => s.key === RARE_KEYS[Math.floor(Math.random()*RARE_KEYS.length)]);
  } else {
    // weighted pick, rareBoost lifts uncommon+
    const pool = [];
    for (const s of SPECIES) {
      let w = s.weight;
      if (s.rarity !== "common") w *= map.rareBoost;
      for (let i = 0; i < w; i++) pool.push(s);
    }
    sp = pool[Math.floor(Math.random() * pool.length)];
  }
  const dir = Math.random() < 0.5 ? 1 : -1;
  state.fish.push({
    sp, x: dir > 0 ? -14 : W + 14, y: WATER_Y + 18 + Math.random() * (H - WATER_Y - 30),
    vx: dir * (0.5 + Math.random() * 0.6), phase: Math.random() * 6, dir,
  });
}

function catchFish(f) {
  const sp = f.sp;
  if (sp.bomb) { explodeBomb(f); return; }   // 폭탄은 잡으면 터진다!
  state.combo++; state.comboTimer = 2.4;
  const gain = Math.round(sp.score * (1 + (state.combo - 1) * 0.25));
  state.score += gain;
  state.best = Math.max(state.best, gain);
  state.bestCombo = Math.max(state.bestCombo, state.combo);
  scoreNum.textContent = state.score;
  state.caught[sp.key] = (state.caught[sp.key] || 0) + 1;
  state.fish.splice(state.fish.indexOf(f), 1);
  state.hooked = null;

  // neon burst
  for (let i = 0; i < 18; i++) {
    const a = Math.random() * Math.PI * 2, s = 30 + Math.random() * 90;
    state.particles.push({ x: f.x, y: f.y, vx: Math.cos(a)*s, vy: Math.sin(a)*s - 30,
      life: 0.5 + Math.random()*0.4, color: sp.color });
  }
  state.ripples.push({ x: f.x, y: f.y, r: 2, max: 60, a: 1, big: true });

  if (state.combo > 1) {
    comboTag.textContent = "COMBO x" + state.combo;
    comboTag.classList.add("show");
    setTimeout(() => comboTag.classList.remove("show"), 900);
  }
  if (sp.rarity === "rare" || sp.rarity === "epic") flash(sp.name + "!", 1000);

  buildCollection();
  updateDock();
}

/* 폭탄(기뢰)을 잡으면 폭발 — 반경 안 물고기가 전부 죽고 점수가 깎인다 */
function explodeBomb(bomb) {
  const R = 78;
  state.hooked = null;
  state.combo = 0; state.comboTimer = 0;
  state.shake = 0.5;

  // 큰 폭발 파편
  for (let i = 0; i < 50; i++) {
    const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 150;
    const cols = ["#ff4d4d", "#ffd23d", "#ff8c1a", "#ffffff"];
    state.particles.push({
      x: bomb.x, y: bomb.y, vx: Math.cos(a)*s, vy: Math.sin(a)*s - 40,
      life: 0.5 + Math.random()*0.6, color: cols[i % cols.length],
    });
  }
  state.ripples.push({ x: bomb.x, y: bomb.y, r: 3, max: R + 20, a: 1, big: true });

  // 반경 안 물고기 몰살
  let killed = 0;
  state.fish = state.fish.filter((o) => {
    if (o === bomb) return false; // 폭탄 자신 제거
    if (Math.hypot(o.x - bomb.x, o.y - bomb.y) < R) {
      killed++;
      for (let i = 0; i < 6; i++) {
        const a = Math.random() * Math.PI * 2, s = 20 + Math.random() * 60;
        state.particles.push({ x:o.x, y:o.y, vx:Math.cos(a)*s, vy:Math.sin(a)*s,
          life:0.3+Math.random()*0.3, color:o.sp.color });
      }
      return false;
    }
    return true;
  });

  // 점수 페널티
  state.score = Math.max(0, state.score - 60);
  state.minesHit++;
  scoreNum.textContent = state.score;
  updateDock();
  flash(`💥 BOOM!  -60` + (killed ? `  (${killed} LOST)` : ""), 1300);
}

function flash(txt, ms) {
  stageOverlay.textContent = txt;
  stageOverlay.classList.add("show");
  clearTimeout(flash._t);
  flash._t = setTimeout(() => stageOverlay.classList.remove("show"), ms);
}

/* ------------------------------------------------------------------ *
 *  RENDER
 * ------------------------------------------------------------------ */
function render() {
  // base fill (covers edges during screen-shake)
  gx.fillStyle = "#04030a"; gx.fillRect(0, 0, W, H);
  gx.save();
  if (state.shake > 0) {
    const s = state.shake * 7;
    gx.translate((Math.random()-0.5)*s, (Math.random()-0.5)*s);
  }
  // sky / cyber background
  const sky = gx.createLinearGradient(0, 0, 0, WATER_Y);
  sky.addColorStop(0, "#0a0418"); sky.addColorStop(1, "#1a0a2e");
  gx.fillStyle = sky; gx.fillRect(0, 0, W, WATER_Y);
  // stars
  gx.fillStyle = "rgba(255,255,255,.5)";
  for (let i = 0; i < 24; i++) {
    const sx = (i * 53 % W), sy = (i * 29 % (WATER_Y - 10));
    if ((i * 7) % 3 === 0) gx.fillRect(sx, sy, 1, 1);
  }
  // map-specific skyline / scenery
  drawScenery();

  // water
  const wg = gx.createLinearGradient(0, WATER_Y, 0, H);
  wg.addColorStop(0, map.water); wg.addColorStop(1, map.deep);
  gx.fillStyle = wg; gx.fillRect(0, WATER_Y, W, H - WATER_Y);
  // surface neon line
  gx.fillStyle = map.color; gx.globalAlpha = .8;
  for (let x = 0; x < W; x += 2) {
    const yy = WATER_Y + Math.sin(performance.now()*0.004 + x*0.2) * 1.5;
    gx.fillRect(x, yy, 2, 2);
  }
  gx.globalAlpha = 1;

  // map-specific seabed decor
  drawSeabed();

  // ripples
  for (const r of state.ripples) {
    gx.strokeStyle = hexA(r.big ? "#ffffff" : map.color, r.a);
    gx.lineWidth = 1;
    gx.beginPath(); gx.arc(r.x, r.y, r.r, 0, Math.PI*2); gx.stroke();
  }

  // fish
  for (const f of state.fish) {
    const biting = f === state.hooked;
    gx.save();
    gx.translate(Math.round(f.x), Math.round(f.y));
    if (f.dir < 0) gx.scale(-1, 1);
    if (biting) { gx.shadowColor = "#fff"; gx.shadowBlur = 8; }
    drawFishSprite(gx, f.sp, biting ? 1 : 0);
    gx.restore();
  }

  // boat + character + rod
  drawBoat();

  // particles
  for (const p of state.particles) {
    gx.fillStyle = hexA(p.color, Math.min(1, p.life * 2));
    gx.fillRect(Math.round(p.x), Math.round(p.y), 2, 2);
  }

  // lure pointer when waving
  if (input.waving) {
    const lx = W * 0.15 + input.handX * W * 0.7;
    gx.fillStyle = hexA("#ffffff", .8);
    gx.fillRect(clamp(lx,2,W-2)-1, WATER_Y+4, 2, 6);
  }
  gx.restore();
}

/* ================= MAP SCENERY ================= */
function drawScenery() {
  const t = performance.now();
  if (map.id === "neon-bay") drawCity(t);
  else if (map.id === "void-reef") drawMountains(t);
  else drawVolcano(t);
}

/* shared: filled mountain/hill ridge from peak points (+ optional neon top) */
function ridge(base, peaks, fill, neon) {
  gx.fillStyle = fill;
  gx.beginPath(); gx.moveTo(0, base);
  for (const [x, y] of peaks) gx.lineTo(x, y);
  gx.lineTo(W, base); gx.closePath(); gx.fill();
  if (neon) {
    gx.strokeStyle = hexA(neon, .7); gx.lineWidth = 1;
    gx.beginPath(); gx.moveTo(0, base);
    for (const [x, y] of peaks) gx.lineTo(x, y);
    gx.lineTo(W, base); gx.stroke();
  }
}

/* ---- NEON BAY : cyberpunk skyline ---- */
function drawCity(t) {
  const base = WATER_Y;
  const back = [[0,26,16],[26,20,24],[50,30,14],[86,18,28],[110,32,18],
                [150,22,26],[182,28,16],[214,20,28],[240,32,20],[278,26,24],[304,18,18]];
  for (const [x,w,h] of back) { px(x, base-h, w, h, "#0c1330"); cityWindows(x,base-h,w,h,t,.5); }
  const front = [[14,16,38],[70,14,50],[132,18,44],[196,14,54],[258,16,42]];
  for (const [x,w,h] of front) {
    px(x, base-h, w, h, "#0a0f24");
    px(x, base-h, w, 1, map.color);                 // lit rooftop edge
    px(x, base-h, 1, h, hexA(map.color, .5));
    px(x+(w>>1), base-h-6, 1, 6, hexA(map.color,.6)); // antenna
    const on = (Math.floor(t/600 + x) % 2) === 0;
    px(x+(w>>1)-1, base-h-7, 2, 2, on ? "#ff3df0" : hexA("#ff3df0",.3));
    cityWindows(x, base-h, w, h, t, 1);
  }
}
function cityWindows(x, y, w, h, t, alpha) {
  for (let wy = y+2; wy < y+h-1; wy += 4) {
    for (let wx = x+1; wx < x+w-1; wx += 3) {
      const k = wx*7 + wy*13;
      if (k % 4 !== 0) continue;
      const blink = (Math.floor(t/500) + k) % 6 === 0;
      gx.globalAlpha = alpha * .85;
      gx.fillStyle = blink ? "#fff" : (k % 8 === 0 ? "#ff3df0" : "#29e7ff");
      gx.fillRect(wx, wy, 1, 1);
    }
  }
  gx.globalAlpha = 1;
}

/* ---- VOID REEF : mountains + floating planet ---- */
function drawMountains(t) {
  const base = WATER_Y;
  // planet with crescent shadow
  gx.fillStyle = hexA(map.color, .15); gx.beginPath(); gx.arc(248, 28, 24, 0, 7); gx.fill();
  gx.fillStyle = hexA(map.color, .55); gx.beginPath(); gx.arc(248, 28, 15, 0, 7); gx.fill();
  gx.fillStyle = "#140826";            gx.beginPath(); gx.arc(254, 24, 14, 0, 7); gx.fill();
  // ring
  gx.strokeStyle = hexA("#29e7ff", .4); gx.lineWidth = 1;
  gx.save(); gx.translate(248,28); gx.scale(1,.32); gx.beginPath(); gx.arc(0,0,22,0,7); gx.stroke(); gx.restore();
  // back range (lighter)
  ridge(base, [[40,40],[90,26],[150,42],[210,22],[270,40],[310,30]], "#2a1547");
  // front range (darker + neon ridge)
  ridge(base, [[20,54],[55,40],[95,56],[130,42],[175,52],[220,36],[260,54],[300,44]], "#160a2b", map.color);
}

/* ---- HOT TRENCH : volcano + smoke + oil rig ---- */
function drawVolcano(t) {
  const base = WATER_Y;
  // hazy red sun
  gx.fillStyle = hexA("#ff3df0", .18); gx.beginPath(); gx.arc(150, base, 42, Math.PI, 0); gx.fill();
  gx.fillStyle = hexA("#ff5a3d", .45); gx.beginPath(); gx.arc(150, base, 26, Math.PI, 0); gx.fill();
  // dark back hills
  ridge(base, [[60,58],[120,52],[200,54],[260,58]], "#2a0a1f");
  // volcano cone
  gx.fillStyle = "#180611";
  gx.beginPath(); gx.moveTo(64, base); gx.lineTo(114, 22); gx.lineTo(164, base); gx.closePath(); gx.fill();
  // crater lava + flicker
  const fl = 0.55 + 0.45 * Math.sin(t * 0.012);
  px(108, 24, 12, 3, hexA("#ffd23d", fl));
  px(112, 27, 4, 16, hexA("#ff5a3d", .85));     // lava flow
  px(110, 38, 3, 11, hexA("#ff8c1a", .7));
  // smoke puffs rising
  for (let i = 0; i < 5; i++) {
    const sy = 20 - ((t * 0.012 + i * 5) % 26);
    const sx = 113 + Math.sin(t * 0.002 + i) * 5;
    gx.fillStyle = hexA("#9a8aa0", .16); gx.fillRect(sx, sy, 4, 4);
  }
  // oil rig (right)
  drawRig(244, base, t);
}
function drawRig(x, base, t) {
  const c = "#0c0c18";
  px(x, base-26, 22, 3, c);                       // deck
  px(x+2, base-23, 2, 23, c); px(x+18, base-23, 2, 23, c); // legs
  gx.strokeStyle = c; gx.lineWidth = 1;
  gx.beginPath(); gx.moveTo(x+3,base-23); gx.lineTo(x+19,base-3);
  gx.moveTo(x+19,base-23); gx.lineTo(x+3,base-3); gx.stroke(); // cross brace
  // derrick tower
  px(x+8, base-44, 5, 18, c);
  px(x+9, base-48, 3, 4, c);
  const on = (Math.floor(t/400) % 2) === 0;
  px(x+10, base-50, 2, 2, on ? "#ff4d4d" : "#5a1f1f"); // beacon
}

/* ================= SEABED DECOR ================= */
function drawSeabed() {
  const floor = H - 5;
  px(0, floor, W, 5, hexA("#000", .45));
  if (map.id === "neon-bay") {
    for (const x of [30, 64, 150, 210, 250, 296]) seaweed(x, "#39ff8b");
  } else if (map.id === "void-reef") {
    for (const x of [34, 92, 158, 224, 286]) coral(x, "#ff3df0");
    for (const x of [60, 190, 256]) seaweed(x, "#a855ff");
  } else {
    trenchRocks();
  }
}
function seaweed(x, col) {
  const t = performance.now();
  for (let i = 0; i < 7; i++) {
    const sway = Math.sin(t * 0.003 + i * 0.6 + x) * 2.2 * (i / 7);
    px(x + sway, H - 5 - i * 3, 2, 3, hexA(col, .45));
  }
}
function coral(x, col) {
  const f = H - 5;
  px(x, f-15, 3, 15, hexA(col, .4));        // stem
  px(x-4, f-11, 4, 2, hexA(col, .4));       // branches
  px(x+3, f-14, 5, 2, hexA(col, .4));
  px(x-5, f-13, 2, 2, col);                 // glowing tips
  px(x+7, f-16, 2, 2, col);
  px(x+1, f-18, 2, 2, col);
}
function trenchRocks() {
  const f = H - 5, t = performance.now();
  for (const [x, h] of [[24,15],[78,11],[150,19],[214,12],[284,16]]) {
    gx.fillStyle = hexA("#000", .55);
    gx.beginPath(); gx.moveTo(x-h, f); gx.lineTo(x, f-h); gx.lineTo(x+h, f); gx.closePath(); gx.fill();
  }
  // hydrothermal vent glow + rising bubbles
  px(148, f-20, 4, 4, hexA("#ff5a3d", .5 + .3*Math.sin(t*0.01)));
  for (const bx of [40, 150, 220]) {
    const by = f - ((t * 0.02 + bx) % 50);
    gx.fillStyle = hexA("#29e7ff", .35);
    gx.fillRect(bx + Math.sin(t*0.004 + bx) * 2, by, 1, 1);
  }
}

function drawBoat() {
  const bx = Math.round(state.rodX), by = WATER_Y - 4;
  // hull
  px(bx-12, by, 24, 5, "#241038");
  px(bx-9, by-3, 18, 3, "#3a1a5e");
  // neon trim
  px(bx-12, by, 24, 1, map.color);
  // character (tiny pixel angler)
  px(bx-3, by-12, 6, 6, "#ff9f4d");      // head
  px(bx-2, by-13, 4, 1, "#1a0a2e");      // hat
  px(bx-4, by-7, 8, 6, map.color);       // body
  // rod
  gx.strokeStyle = "#caa46a"; gx.lineWidth = 1;
  gx.beginPath(); gx.moveTo(bx+3, by-6); gx.lineTo(bx+12, by-16); gx.stroke();
  // line
  gx.strokeStyle = hexA(map.color, .8); gx.lineWidth = 1;
  gx.beginPath(); gx.moveTo(bx+12, by-16); gx.lineTo(bx, Math.round(state.hookY)); gx.stroke();
  // hook glow
  const danger = state.hooked && state.hooked.sp.bomb;
  gx.fillStyle = state.hooked ? (danger ? "#ff4d4d" : "#fff") : map.color;
  gx.fillRect(bx-1, Math.round(state.hookY)-1, 2, 2);
  // 물림 표시 — 일반어종은 흰색(잡아!), 폭탄은 빨강(잡지마!)
  if (state.hooked) {
    const pulse = (Math.sin(performance.now() * (danger ? 0.04 : 0.02)) + 1) / 2;
    const wc = danger ? "#ff4d4d" : "#fff";
    gx.save();
    gx.globalAlpha = 0.5 + pulse * 0.5;
    gx.strokeStyle = wc; gx.lineWidth = 1;
    gx.beginPath(); gx.arc(bx, Math.round(state.hookY), 5 + pulse * 3, 0, Math.PI * 2); gx.stroke();
    // 느낌표
    gx.fillStyle = wc;
    gx.fillRect(bx - 1, Math.round(state.hookY) - 16, 2, 4);
    gx.fillRect(bx - 1, Math.round(state.hookY) - 10, 2, 2);
    gx.restore();
  }
}

/* pixel fish sprites built from block grids */
function drawFishSprite(c, sp, glow) {
  const col = sp.color;
  c.save();
  const set = (x,y,w,h,color)=>{ c.fillStyle=color; c.fillRect(x,y,w,h); };

  /* ---- SEA MINE (폭탄) ---- */
  if (sp.bomb) {
    if (glow) { c.shadowColor = "#ff4d4d"; c.shadowBlur = 7; }
    // spikes (4 dir)
    set(-6,-1,2,2,"#8a8a99"); set(4,-1,2,2,"#8a8a99");
    set(-1,-6,2,2,"#8a8a99"); set(-1,4,2,2,"#8a8a99");
    // round dark body
    set(-3,-2,6,4,"#2b2b3a"); set(-2,-3,4,6,"#2b2b3a");
    set(-2,-2,3,3,"#3d3d52");                 // highlight
    // blinking red light
    const on = (Math.floor(performance.now()/300) % 2) === 0;
    set(-1,-1,2,2, on ? "#ff4d4d" : "#7a1f1f");
    c.restore();
    return;
  }

  // body ~ 13x7
  if (glow) { c.shadowColor = col; c.shadowBlur = 6; }
  // tail
  set(-7, -1, 2, 2, col);
  set(-6, -2, 2, 4, col);
  // body
  set(-5, -3, 8, 6, col);
  set(-4, -4, 6, 1, col);
  set(-4, 3, 6, 1, col);
  set(3, -2, 2, 4, col);   // snout
  // darker belly
  set(-4, 2, 6, 1, hexA("#000", .25));
  // eye
  set(2, -2, 1, 1, "#02010a");
  // epic/rare fin sparkle
  if (sp.rarity === "epic" || sp.rarity === "rare") {
    set(-1, -5, 2, 1, "#fff");
  }
  c.restore();
}

/* ------------------------------------------------------------------ *
 *  helpers
 * ------------------------------------------------------------------ */
function px(x,y,w,h,color){ gx.fillStyle = color; gx.fillRect(Math.round(x),Math.round(y),w,h); }
function clamp(v,a,b){ return v<a?a:v>b?b:v; }
function dist(a,b){ return Math.hypot(a.x-b.x, a.y-b.y, (a.z||0)-(b.z||0)); }
function hexA(hex, a){
  if (hex[0] !== "#") return hex;
  const n = hex.length === 4
    ? hex.slice(1).split("").map(c=>parseInt(c+c,16))
    : [parseInt(hex.slice(1,3),16), parseInt(hex.slice(3,5),16), parseInt(hex.slice(5,7),16)];
  return `rgba(${n[0]},${n[1]},${n[2]},${clamp(a,0,1)})`;
}

/* ------------------------------------------------------------------ *
 *  MAIN LOOP
 * ------------------------------------------------------------------ */
let last = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

/* seed a few fish so the stage is alive before camera */
for (let i = 0; i < 4; i++) spawnFish(false);
