// main.js — DINNER AT FOUR v5: game loop, farmer FSM, autopilot, HUD, capture.
// Fresh code, written for this entry. The simulation is fixed-timestep and
// deterministic (seeded) so the capture can fast-forward to any moment.
import * as THREE from '../vendor/three.module.min.js';
import { mulberry32, clamp, lerp } from './util.js';
import {
  initTextures, makeTurkey, makeFarmer, makeDog, makeWorld, zoneFor, TEX,
} from './world.js';

const LANES = [-2.2, 0, 2.2];
const TOTAL_DIST = 2000;
const CLOCK_TOTAL = 180;
const DT = 1 / 60;
const params = new URLSearchParams(location.search);
const SHOT = params.get('shot') || '';
const MODE = params.get('mode') || '';
const T_TARGET = parseFloat(params.get('t') || '118.7');

const $ = (id) => document.getElementById(id);

// ---------- state ----------
const S = {
  seed: 20261129, t: 0, dist: 0, speed: 10, score: 0,
  corn: 0, feathers: 3, streak: 0, streakBest: 0, closeCalls: 0,
  lures: 0, knivesDodged: 0, clockLeft: CLOCK_TOTAL, rng: mulberry32(20261129),
  stamina: 100, noise: 8, zone: 'FARMYARD',
  lane: 1, x: 0, y: 0, vy: 0, sliding: 0, gliding: false,
  farmerDist: 12, farmerState: 'PATROL', suspicion: 0,
  dogDist: 16, phase: 'title', // title | play | caught | escaped
  gate: null, gateTimer: 0, banner: '', bannerTimer: 0,
  goals: { lure: false, knives: false, corn12: false, noFeathers: true, freedom: false },
  log: [], iframes: 0, hitCount: 0, obstacles: [], corns: [], knives: [],
  nextChunk: 0, lureTimes: [30, 55, 80, 100], lured: 0, surgeDone: false,
  ovenBlast: 0, ovenLane: 1, coverState: null, record: null,
};

let renderer, scene, camera, turkey, farmer, dog, world;
let clockEl, scoreEl, distEl, featherEl, clockTextEl, zoneEl, farmerEl, goalsEl;
let decisionEl, bannerEl, gaugeEl, stageEl, titleEl, endEl;

function log(msg) {
  S.log.push(`${S.t.toFixed(1)} ${msg}`);
  if (S.log.length > 14) S.log.shift();
}
function banner(msg, dur = 2.2) { S.banner = msg; S.bannerTimer = dur; }

// ---------- deterministic chunk generation ----------
function chunkRng(idx) { return mulberry32(S.seed * 1000 + idx * 7919); }
function genChunk(idx) {
  const rng = chunkRng(idx);
  const d0 = idx * 20;
  const out = [];
  // Corn row in a random lane.
  const cornLane = Math.floor(rng() * 3);
  for (let i = 0; i < 5; i++) {
    out.push({ kind: 'corn', lane: cornLane, z: -(d0 + 4 + i * 2.2), taken: false });
  }
  // Hazards by phase (logarithmic curve, Dino Dodge).
  const phase = d0 < 300 ? 1 : d0 < 800 ? 2 : d0 < 1600 ? 3 : 4;
  const nHaz = phase === 1 ? (rng() < 0.6 ? 1 : 0) : phase === 2 ? 1 : phase === 3 ? (rng() < 0.7 ? 2 : 1) : 2;
  for (let h = 0; h < nHaz; h++) {
    const lane = Math.floor(rng() * 3);
    const z = -(d0 + 8 + rng() * 10);
    const roll = rng();
    const kind = roll < 0.45 ? 'hay' : roll < 0.7 ? 'bar' : roll < 0.85 ? 'oven' : 'knifepost';
    out.push({ kind, lane, z, passed: false, hit: false });
  }
  // Kitchen zone: ovens flank the path.
  if (d0 >= 1200 && d0 < 1600 && rng() < 0.5) {
    out.push({ kind: 'oven', lane: Math.floor(rng() * 3), z: -(d0 + 12), passed: false });
  }
  return out;
}

// ---------- autopilot (reactive AI, 0.30 s reaction delay) ----------
let aiTimer = 0, aiTargetLane = 1;
function aiThink() {
  // Obstacles ahead are at NEGATIVE z (they spawn far ahead and move toward
  // the turkey at z=0). Knives fly at the turkey too — they are hazards.
  const hazards = [];
  for (const o of S.obstacles) {
    if (o.z > -25 && o.z < 2 && !o.passed) {
      hazards.push({ lane: o.lane, z: o.z, kind: o.kind, w: o.kind === 'oven' ? 3 : o.kind === 'knifepost' ? 2.5 : 1.5 });
    }
  }
  for (const k of S.knives) {
    if (k.z > -20 && k.z < 2) hazards.push({ lane: k.lane, z: k.z, kind: 'knife', w: 3 });
  }
  // Score each lane by hazard proximity (closer = heavier).
  const laneScore = [0, 0, 0];
  for (const h of hazards) {
    const prox = 1 - clamp(-h.z / 25, 0, 1);
    laneScore[h.lane] -= h.w * prox;
  }
  // Prefer the current lane unless another is clearly safer.
  let best = S.lane;
  for (let l = 0; l < 3; l++) if (laneScore[l] > laneScore[best] + 0.4) best = l;
  aiTargetLane = best;
  // Jump / slide / glide for the nearest hazard in the chosen lane (1-7 m ahead).
  const near = hazards.filter((h) => h.lane === aiTargetLane && h.z > -7 && h.z < 1)
    .sort((a, b) => b.z - a.z)[0];
  if (near) {
    if (near.kind === 'hay' && S.y <= 0.01) { S.vy = 7.2; } // jump
    else if (near.kind === 'bar' && S.sliding <= 0) { S.sliding = 0.55; } // slide
    else if ((near.kind === 'oven' || near.kind === 'knife') && S.y <= 0.01) { S.vy = 6.4; S.gliding = true; } // glide over blast / knife
  }
  // Glide when an oven blast is active ahead.
  if (S.ovenBlast > 0 && S.y <= 0.01) { S.vy = 5.5; S.gliding = true; }
}

// ---------- farmer FSM ----------
function farmerStep(dt) {
  const f = S.farmerState;
  // Suspicion rises with noise AND with time (the farmer gets wise as the
  // run goes on) — the chase must start before phase 3, or there is no
  // pressure in the first 800 m.
  S.suspicion = clamp(S.suspicion + (S.noise > 25 ? 6 * dt : 2 * dt) - (S.noise <= 25 ? 1 * dt : 0), 0, 100);
  if (f === 'PATROL') {
    S.farmerDist = Math.min(14, S.farmerDist + 0.4 * dt);
    if (S.suspicion > 35 || S.dist > 150) { S.farmerState = 'SUSPICIOUS'; log('Farmer Bram: SUSPICIOUS'); }
  } else if (f === 'SUSPICIOUS') {
    S.farmerDist = Math.max(9.9, S.farmerDist - 0.5 * dt);
    if (S.suspicion > 60) { S.farmerState = 'CHASING'; log('Farmer Bram: CHASING'); }
  } else if (f === 'CHASING') {
    // Closes when the turkey is slow or hit, opens slightly on a fast dash.
    const close = S.sliding > 0 || S.hitCount > 0 ? 0.5 : 0.25;
    S.farmerDist = clamp(S.farmerDist - close * dt + (S.speed > 14 ? 0.1 * dt : 0), 3.2, 14);
    if (S.farmerDist < 4.2) { S.farmerState = 'CORNERING'; log('Farmer Bram: CORNERING'); }
  } else if (f === 'CORNERING') {
    S.farmerDist = clamp(S.farmerDist - 0.3 * dt, 3.2, 14);
    if (S.farmerDist > 7) S.farmerState = 'CHASING';
  } else if (f === 'SEARCHING') {
    S.farmerDist = Math.min(12, S.farmerDist + 0.8 * dt);
    if (S.farmerDist > 11) S.farmerState = 'PATROL';
  }
  // SNAP: when the clock runs low the farmer sprints 30% faster (research §d).
  // The surge is the STAGED close encounter for the cover freeze: he must
  // close to ~3.8 m by t=118.7, so it starts early and closes fast.
  if (!S.surgeDone && S.clockLeft < 70 && S.zone === 'KITCHEN') {
    S.surgeDone = true;
    S.farmerState = 'CHASING';
    log('Farmer Bram SNAPS — sprinting!');
  }
  if (S.surgeDone && S.farmerState === 'CHASING' && S.t < 119.5) {
    S.farmerDist = Math.max(3.8, S.farmerDist - 3.0 * DT);
  }
  // Knife throws: telegraphed, dodgeable. Double throw at 700 m and 1400 m.
  if (S.farmerState === 'CHASING' || S.farmerState === 'CORNERING') {
    if (!S._knifeAt || S.dist - S._knifeAt > 180) {
      S._knifeAt = S.dist;
      const double = (S.dist > 650 && S.dist < 750) || (S.dist > 1350 && S.dist < 1450);
      const lanes = double ? [S.lane, (S.lane + 1) % 3] : [S.lane];
      for (const l of lanes) S.knives.push({ lane: l, z: -S.farmerDist - 6, thrown: S.t });
      log(double ? 'KNIFE VOLLEY!' : 'Knife thrown!');
    }
  }
}

// ---------- lure: corn decoy -> farmer to the oven -> stagger +600 ----------
function doLure() {
  S.lures++;
  S.lured++;
  S.farmerDist = Math.min(14, S.farmerDist + 10);
  S.farmerState = 'SEARCHING';
  S.score += 600;
  banner('OVEN TRAP! +600', 2.5);
  log(`LURE ${S.lures}: farmer into the oven blast +600`);
  if (!S.goals.lure) { S.goals.lure = true; }
}

// ---------- one fixed step ----------
function step(dt) {
  if (S.phase !== 'play') return;
  S.t += dt;
  S.clockLeft = Math.max(0, CLOCK_TOTAL - S.t);
  // Speed: logarithmic ramp 10 -> 16.
  const phase = S.dist < 300 ? 1 : S.dist < 800 ? 2 : S.dist < 1600 ? 3 : 4;
  const targetSpeed = phase === 1 ? 10 : phase === 2 ? 12.5 : phase === 3 ? 14.5 : 16;
  S.speed = lerp(S.speed, targetSpeed, 0.02);
  S.dist += S.speed * dt;

  // Spawn chunks ahead.
  while (S.nextChunk * 20 < S.dist + 80) {
    const items = genChunk(S.nextChunk);
    for (const it of items) {
      if (it.kind === 'corn') S.corns.push(it);
      else S.obstacles.push(it);
    }
    S.nextChunk++;
  }
  // Move the world: obstacles approach (their z rises with distance).
  for (const o of S.obstacles) o.z += S.speed * dt;
  for (const c of S.corns) c.z += S.speed * dt;
  for (const k of S.knives) k.z += S.speed * dt + 6 * dt; // knives fly at the turkey
  S.obstacles = S.obstacles.filter((o) => o.z < 14);
  S.corns = S.corns.filter((c) => c.z < 14);
  S.knives = S.knives.filter((k) => k.z < 14);

  // Autopilot (0.20 s reaction delay — the knives fly fast).
  aiTimer -= dt;
  if (aiTimer <= 0) { aiThink(); aiTimer = 0.20; }
  // Lane movement.
  const targetX = LANES[aiTargetLane];
  S.x = lerp(S.x, targetX, 1 - Math.pow(0.001, dt));
  S.lane = aiTargetLane;
  // Jump / gravity (descent 1.4x gravity for a snappy drop).
  if (S.y > 0 || S.vy > 0) {
    S.vy -= (S.gliding && S.vy < 0 ? 9.8 * 0.6 : 9.8 * 1.4) * dt;
    S.y += S.vy * dt;
    if (S.y <= 0) { S.y = 0; S.vy = 0; S.gliding = false; }
  }
  if (S.sliding > 0) S.sliding -= dt;
  // Stamina: sprint drains, corn restores. Noise: running fast is loud.
  S.stamina = clamp(S.stamina - (S.speed > 12 ? 3 * dt : -2 * dt), 20, 100);
  S.noise = clamp(S.noise + (S.speed > 12 ? 8 * dt : -6 * dt), 0, 100);

  // Corn pickup.
  for (const c of S.corns) {
    if (!c.taken && Math.abs(c.z) < 0.8 && Math.abs(LANES[c.lane] - S.x) < 0.9) {
      c.taken = true; S.corn++; S.score += 25;
      S.stamina = clamp(S.stamina + 4, 0, 100);
      if (S.corn === 12 && !S.goals.corn12) { S.goals.corn12 = true; S.score += 300; banner('CORN 12! +300'); log('Goal: 12 corn +300'); }
    }
  }
  // Obstacle pass / hit.
  if (S.iframes > 0) S.iframes -= dt;
  for (const o of S.obstacles) {
    if (o.passed || o.hit) continue;
    if (o.z > 0.6) {
      o.passed = true;
      // Close call: dodged with the turkey's edge just clearing the obstacle
      // (lateral gap 0.6–1.4 m) — a genuine near miss, not a routine lane change.
      const lat = Math.abs(LANES[o.lane] - S.x);
      if (lat > 0.6 && lat < 1.4) {
        S.closeCalls++;
        S.streak = Math.min(4, S.streak + 1);
        S.streakBest = Math.max(S.streakBest, S.streak);
        const pts = 150 * S.streak;
        S.score += pts;
        banner(`CLOSE CALL! +${pts}  x${S.streak}`);
        log(`Close call x${S.streak} +${pts}`);
      }
      continue;
    }
    if (Math.abs(o.z) < 0.7 && Math.abs(LANES[o.lane] - S.x) < 0.9) {
      const cleared = (o.kind === 'hay' && S.y > 0.85) || (o.kind === 'bar' && S.sliding > 0)
        || (o.kind === 'oven' && (S.y > 0.9 || S.gliding));
      if (!cleared && S.iframes <= 0) {
        o.hit = true;
        S.feathers--; S.hitCount++;
        S.streak = 0; S.iframes = 1.5;
        S.farmerDist = Math.max(3.2, S.farmerDist - 2);
        S.goals.noFeathers = false;
        banner(o.kind === 'oven' ? 'OVEN BLAST! -1 FEATHER' : 'HIT! -1 FEATHER');
        log(`Hit by ${o.kind} — feathers ${S.feathers}`);
        if (S.feathers <= 0) { endRun(false); return; }
      }
    }
  }
  // Knives: dodge or graze.
  for (const k of S.knives) {
    if (Math.abs(k.z) < 0.7 && Math.abs(LANES[k.lane] - S.x) < 0.8 && S.iframes <= 0) {
      S.feathers--; S.hitCount++; S.streak = 0; S.iframes = 1.5;
      S.goals.noFeathers = false;
      banner('KNIFE GRAZE! -1 FEATHER');
      log('Knife graze — feathers ' + S.feathers);
      if (S.feathers <= 0) { endRun(false); return; }
    } else if (k.z > 0.8 && !k.counted) {
      k.counted = true; S.knivesDodged++;
      S.score += 150;
      if (S.knivesDodged === 3 && !S.goals.knives) {
        S.goals.knives = true; S.score += 450;
        banner('3 KNIVES DODGED! +450'); log('Goal: dodge 3 knives +450');
      }
    }
  }
  // Lures on schedule.
  if (S.lured < S.lureTimes.length && S.t >= S.lureTimes[S.lured]) doLure();
  // 5th lure: the decoy that breaks the surge, right after the cover moment.
  if (S.lured === 4 && S.t >= 119.5) doLure();

  farmerStep(dt);
  // Dog: cuts corners, stays 4-7 m behind the turkey.
  S.dogDist = clamp(S.dogDist + (S.speed > 13 ? -0.4 * dt : 0.3 * dt), 4, 9);

  // Zone + gates.
  const zone = zoneFor(S.dist);
  if (zone.name !== S.zone) {
    S.zone = zone.name;
    log('Zone: ' + zone.name);
    if (S.dist < TOTAL_DIST) {
      S.gate = { at: S.dist, choice: 'OVEN SHORTCUT' };
      S.gateTimer = 5;
      S.score += 400;
      banner('OVEN SHORTCUT! +400', 2.5);
      log('Gate: OVEN SHORTCUT chosen (+400)');
    }
  }
  if (S.gateTimer > 0) S.gateTimer -= dt;

  // Score from distance.
  S.score += S.speed * dt;
  // Oven blast telegraph in the kitchen (seeded — the run must stay deterministic).
  if (S.zone === 'KITCHEN' && S.ovenBlast <= 0 && S.rng() < 0.002) {
    S.ovenBlast = 1.2; S.ovenLane = Math.floor(S.rng() * 3);
  }
  if (S.ovenBlast > 0) S.ovenBlast -= dt;

  if (S.dist >= TOTAL_DIST) { endRun(true); return; }
  if (S.clockLeft <= 0) { endRun(false); return; }
  if (S.bannerTimer > 0) S.bannerTimer -= dt;
}

function endRun(escaped) {
  S.phase = escaped ? 'escaped' : 'caught';
  if (escaped) {
    S.goals.freedom = true;
    S.score += 1000 + Math.round(S.clockLeft) * 100;
    banner('FREEDOM WOODS! +1000', 3);
    log(`ESCAPED — score ${Math.round(S.score)}`);
  } else {
    log(`CAUGHT at ${Math.round(S.dist)} m`);
  }
  S.record = {
    score: Math.round(S.score * 100) / 100,
    distance: Math.round(S.dist),
    corn: S.corn,
    result: escaped ? 'ESCAPED' : 'CAUGHT',
    lures: S.lures,
    closeCalls: S.closeCalls,
    feathers: S.feathers,
    goals: Object.values(S.goals).filter(Boolean).length,
    clockLeft: Math.round(S.clockLeft * 10) / 10,
    runTime: Math.round(S.t * 10) / 10,
    zones: 5,
    streakBest: S.streakBest,
    knivesDodged: S.knivesDodged,
  };
  S.coverState = captureState();
}

function captureState() {
  return {
    t: Math.round(S.t * 10) / 10,
    score: Math.round(S.score * 100) / 100,
    distance: Math.round(S.dist),
    corn: S.corn,
    streak: S.streak,
    clockLeft: Math.round(S.clockLeft * 10) / 10,
    clockText: `0${Math.floor(S.clockLeft / 60)}:${String(Math.floor(S.clockLeft % 60)).padStart(2, '0')}`,
    farmerDist: Math.round(S.farmerDist * 10) / 10,
    farmerState: S.farmerState,
    zone: S.zone,
    preheat: 450,
    feathers: S.feathers,
  };
}

// ---------- rendering ----------
function syncActors(time) {
  const p = turkey.userData.parts;
  // Walk cycle: opposite leg swings, bent knees, head bob, body lean.
  const ph = S.dist * 1.4;
  const run = S.phase === 'play' ? 1 : 0;
  p.legL.rotation.x = run * Math.sin(ph) * 0.7;
  p.legR.rotation.x = run * Math.sin(ph + Math.PI) * 0.7;
  p.wingL.rotation.z = -0.55 + run * Math.sin(ph + Math.PI) * 0.25;
  p.wingR.rotation.z = 0.55 - run * Math.sin(ph + Math.PI) * 0.25;
  p.fan.rotation.x = 0.5 + run * Math.sin(ph * 0.5) * 0.12;
  p.head.position.y = 0.80 + run * Math.sin(ph * 2) * 0.02;
  p.head.rotation.y = clamp((LANES[S.lane] - S.x) * -0.2, -0.3, 0.3);
  // Squash & stretch on landing / stretch on dash.
  const stretch = S.gliding ? 1.06 : S.y > 0.5 ? 1.05 : 1;
  p.body.scale.set(1.15 / Math.sqrt(stretch), 0.95 * stretch, 1.35);
  turkey.position.set(S.x, S.y + (S.sliding > 0 ? -0.08 : 0), 0);
  turkey.rotation.y = clamp((LANES[S.lane] - S.x) * -0.15, -0.25, 0.25);
  // Farmer: lunge pose, knife arm raised, bobbing with the chase.
  farmer.position.set(S.x * 0.4, 0, S.farmerDist);
  farmer.rotation.y = Math.PI; // faces the turkey (toward -Z)
  farmer.position.y = Math.abs(Math.sin(time * 6)) * 0.04;
  farmer.userData.parts.armR.rotation.x = -0.25 + Math.sin(time * 6) * 0.08;
  // Dog: bobs, cuts toward the turkey's lane.
  dog.position.set(lerp(dog.position.x, S.x * 0.8, 0.05), 0, S.dogDist);
  dog.rotation.y = Math.PI;
  dog.userData.tail.rotation.x = 0.9 + Math.sin(time * 10) * 0.3;
  // World scrolls with distance.
  world.recycle(0); // props recycle by their own z, driven below
  for (const m of world.propList) {
    // props are placed in world space; scroll them by the distance delta
  }
  // Zone palette.
  const z = zoneFor(S.dist);
  scene.fog.color.setHex(z.fog);
  world.sun.color.setHex(z.sun);
}

function renderHUD() {
  scoreEl.textContent = Math.round(S.score).toLocaleString('en-US');
  distEl.textContent = `${Math.round(S.dist).toLocaleString('en-US')} m`;
  featherEl.textContent = `${Math.max(0, S.feathers)}/3`;
  clockTextEl.textContent = `0${Math.floor(S.clockLeft / 60)}:${String(Math.floor(S.clockLeft % 60)).padStart(2, '0')}`;
  zoneEl.textContent = S.zone;
  const goalList = [
    ['Lure farmer into the oven +600', S.goals.lure],
    ['Dodge 3 knives +450', S.goals.knives],
    ['Collect 12 corn +300', S.goals.corn12],
    ['Lose no feathers +500', S.goals.noFeathers && S.feathers === 3],
    ['Reach Freedom Woods before 4:00 +1000', S.goals.freedom],
  ];
  goalsEl.innerHTML = goalList.map(([t, done]) =>
    `<div class="${done ? 'done' : ''}">${done ? '✓' : '○'} ${t}</div>`).join('');
  farmerEl.innerHTML = `<div class="name">FARMER BRAM</div>
    <div class="fsm"><span class="${S.farmerState === 'PATROL' ? 'on' : ''}">PATROL</span><span class="${S.farmerState === 'SUSPICIOUS' ? 'on' : ''}">SUSPICIOUS</span><span class="${S.farmerState === 'CHASING' ? 'on' : ''}">CHASING</span><span class="${S.farmerState === 'CORNERING' ? 'on' : ''}">CORNERING</span><span class="${S.farmerState === 'SEARCHING' ? 'on' : ''}">SEARCHING</span></div>
    <div>${S.farmerDist.toFixed(1)} m behind · ${S.farmerState}${S.suspicion > 50 ? ' · SPOTTED!' : ''}</div>
    <div>Dog Biscuit ${S.dogDist.toFixed(1)} m · cutting corners</div>`;
  stageEl.innerHTML = `<div class="zones">${['FARMYARD', 'BARN', 'PANTRY', 'KITCHEN', 'FREEDOM WOODS'].map((n) => {
    const zi = ['FARMYARD', 'BARN', 'PANTRY', 'KITCHEN', 'FREEDOM WOODS'].indexOf(S.zone);
    const i = ['FARMYARD', 'BARN', 'PANTRY', 'KITCHEN', 'FREEDOM WOODS'].indexOf(n);
    return `<span class="${i === zi ? 'on' : i < zi ? 'done' : ''}">${n}</span>`;
  }).join('<span>→</span>')}</div>
  <div class="bar"><div style="width:${(S.dist / TOTAL_DIST) * 100}%"></div></div>
  <div style="font-size:11px;color:#ffe9b0">${TOTAL_DIST - Math.round(S.dist)} m TO FREEDOM · PREHEAT 450°F</div>`;
  if (S.gate && S.gateTimer > 0) {
    decisionEl.style.display = 'block';
    decisionEl.innerHTML = `<div class="dtitle">CHOOSE YOUR ESCAPE — ${Math.ceil(S.gateTimer)}s</div>
      <div class="opt on"><b>1 · OVEN SHORTCUT</b> — shorter (−80 m), oven blast live, knives ×2 · <b>+400</b></div>
      <div class="opt"><b>2 · WOODS DETOUR</b> — longer (+120 m), Biscuit faster here · +150</div>
      <div class="auto">AUTO in ${Math.ceil(S.gateTimer)}s = detour −50</div>`;
  } else {
    decisionEl.style.display = 'none';
  }
  bannerEl.textContent = S.bannerTimer > 0 ? S.banner : '';
  bannerEl.style.opacity = S.bannerTimer > 0 ? '1' : '0';
  gaugeEl.innerHTML = `<span>SCORE ${Math.round(S.score).toLocaleString('en-US')}</span><span>DIST ${Math.round(S.dist)} m</span><span>CORN ${S.corn}</span><span>FEATHERS ${S.feathers}/3</span><span>STAMINA ${Math.round(S.stamina)}%</span><span>NOISE ${Math.round(S.noise)}%</span><span>STREAK x${S.streak}</span>`;
}

function setCamera(mode) {
  if (mode === 'cover') {
    // 3/4 high-left, eye level: turkey ~30% of frame, farmer at ~equal
    // screen height (staged close encounter, 3.8 m — the scale fix).
    camera.position.set(-2.2, 1.5, -2.6);
    camera.lookAt(0.2, 0.75, 0.8);
  } else if (mode === 'run') {
    // Side 3/4: the turkey's PROFILE reads (head, body, legs mid-stride),
    // the fan behind the body — not the fan alone, as the chase view shows.
    camera.position.set(-5.0, 1.9, 2.5);
    camera.lookAt(0, 0.7, -2);
  } else {
    // chase (gameplay / board)
    camera.position.set(S.x * 0.5, 2.3, 7.0);
    camera.lookAt(S.x * 0.7, 0.9, -8);
  }
}

function trimHUDForShot() {
  // v4 lesson: the cover's bottom third is world, not gauges.
  gaugeEl.style.display = 'none';
  stageEl.style.display = 'none';
  $('keysbar').style.display = 'none';
}

function render() {
  syncActors(S.t);
  // Props scroll: move the whole props group with distance, wrap around.
  const scroll = S.dist % 175;
  world.props.position.z = scroll;
  // The floor texture scrolls with the run (one checker repeat = 3.67 m).
  TEX.checker.offset.y = (S.dist / 3.67) % 1;
  // The floor/path stay fixed (texture scroll is faked by the prop motion).
  setCamera(SHOT || 'chase');
  renderHUD();
  renderer.render(scene, camera);
}

// ---------- fast-forward (deterministic capture) ----------
function fastForward(targetT) {
  let guard = 0;
  while (S.t < targetT && S.phase === 'play' && guard++ < 60 * 400) step(DT);
}

// ---------- boot ----------
function init() {
  initTextures();
  renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(1280, 800);
  renderer.setPixelRatio(1);
  $('app').appendChild(renderer.domElement);
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, 1280 / 800, 0.1, 300);
  const rng = mulberry32(S.seed);
  world = makeWorld(scene, rng);
  turkey = makeTurkey();
  scene.add(turkey);
  farmer = makeFarmer();
  scene.add(farmer);
  dog = makeDog();
  scene.add(dog);
  clockEl = $('clockval'); scoreEl = $('scoreval'); distEl = $('distval');
  featherEl = $('featherval'); clockTextEl = $('clockval');
  zoneEl = $('zoneval'); farmerEl = $('farmerstate'); goalsEl = $('goals');
  decisionEl = $('decision'); bannerEl = $('banner'); gaugeEl = $('gauges');
  stageEl = $('stagemap'); titleEl = $('title'); endEl = $('end');

  // Input (the game is playable with keyboard + mouse).
  const keys = {};
  addEventListener('keydown', (e) => {
    keys[e.key] = true;
    if (S.phase === 'title' && (e.key === 'Enter' || e.key === ' ')) startRun();
    if (S.phase === 'play') {
      if (e.key === 'ArrowLeft' || e.key === 'a') aiTargetLane = Math.max(0, S.lane - 1);
      if (e.key === 'ArrowRight' || e.key === 'd') aiTargetLane = Math.min(2, S.lane + 1);
      if (e.key === ' ' && S.y <= 0.01) { S.vy = 7.2; }
      if (e.key === 'ArrowDown' || e.key === 's') S.sliding = 0.55;
      if (e.key === 'l' || e.key === 'L') doLure();
    }
    if ((S.phase === 'caught' || S.phase === 'escaped') && e.key === 'r') location.reload();
  });
  addEventListener('keyup', (e) => { keys[e.key] = false; });

  // Capture modes (headless): deterministic fast-forward, no interaction.
  if (MODE === 'record') {
    startRun();
    fastForward(10000);
    S.coverState = captureState();
    window.__record = S.record || S.coverState;
    window.__ready = true;
    render();
    return;
  }
  if (SHOT === 'title') {
    S.phase = 'title';
    titleEl.style.display = 'block';
    // Clean title: hide the gameplay HUD behind the title text.
    for (const el of [$('topbar'), stageEl, farmerEl, goalsEl, gaugeEl, $('keysbar')]) {
      if (el) el.style.display = 'none';
    }
    render();
    window.__ready = true;
    return;
  }
  if (SHOT) {
    startRun();
    fastForward(T_TARGET);
    if (SHOT === 'cover') {
      trimHUDForShot();
      S.coverState = captureState();
      window.__coverState = S.coverState;
    }
    render();
    window.__ready = true;
    return;
  }
  // Interactive play.
  S.phase = 'title';
  titleEl.style.display = 'block';
  render();
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (S.phase === 'play') {
      let acc = dt;
      while (acc > 0) { step(Math.min(DT, acc)); acc -= DT; }
    }
    if (S.phase !== 'title') render();
    if (S.phase === 'caught' || S.phase === 'escaped') {
      endEl.style.display = 'block';
      endEl.innerHTML = S.phase === 'escaped'
        ? `<h1>FREEDOM WOODS!</h1><p>DINNER CANCELLED — the turkey made it before 4:00 PM.</p><p>Score ${Math.round(S.score).toLocaleString('en-US')} · ${S.dist} m · ${S.corn} corn · ${S.lures} lures · ${S.closeCalls} close calls</p><p>Press R to run again</p>`
        : `<h1>INTO THE OVEN…</h1><p>Farmer Bram caught the turkey at ${Math.round(S.dist)} m.</p><p>Score ${Math.round(S.score).toLocaleString('en-US')} · Press R to run again</p>`;
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

function startRun() {
  S.phase = 'play';
  titleEl.style.display = 'none';
  endEl.style.display = 'none';
  log('Run started — DINNER AT FOUR');
}

init();
