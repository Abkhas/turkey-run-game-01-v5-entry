// world.js — DINNER AT FOUR v5: characters + world, built fresh for this entry.
// THE LEVER (character-model playbook §2, mandatory):
//   #1 OUTLINE — inverted hull, pixel-width, smoothed normals + flat/unlit colour.
//   #2 SILHOUETTE-FIRST — rounded shapes, big head, one spike (the fan).
//   #3 FACE + EXPRESSION — eyes with pupils + highlight, eyebrows, mouth, blush.
//   #5 GROUNDING + SCALE — contact shadows, one proportion table (turkey 0.9m,
//      farmer 1.8m), staged cover so both read at comparable screen size.
import * as THREE from '../vendor/three.module.min.js';
import {
  mulberry32, clamp,
  featherTexture, checkerTexture, woodTexture, plaidTexture,
  strawTexture, planksTexture, stoneTexture, shadowTexture,
} from './util.js';

const OUTLINE = 0x2a1a12; // dark warm brown — never pure black.

// ---- smoothed normals: one normal per unique position, so the hull does not
// tear open at hard corners (playbook #1 caveat). ----
export function smoothNormals(geo) {
  const pos = geo.attributes.position;
  const norm = geo.attributes.normal;
  const acc = new Map();
  for (let i = 0; i < pos.count; i++) {
    const k = pos.getX(i).toFixed(4) + ',' + pos.getY(i).toFixed(4) + ',' + pos.getZ(i).toFixed(4);
    let a = acc.get(k);
    if (!a) { a = [0, 0, 0]; acc.set(k, a); }
    a[0] += norm.getX(i); a[1] += norm.getY(i); a[2] += norm.getZ(i);
  }
  for (let i = 0; i < pos.count; i++) {
    const k = pos.getX(i).toFixed(4) + ',' + pos.getY(i).toFixed(4) + ',' + pos.getZ(i).toFixed(4);
    const a = acc.get(k);
    const len = Math.hypot(a[0], a[1], a[2]) || 1;
    norm.setXYZ(i, a[0] / len, a[1] / len, a[2] / len);
  }
  norm.needsUpdate = true;
  return geo;
}

function outlineMaterial(px) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uPx: { value: px },
      uRes: { value: new THREE.Vector2(1280, 800) },
      uColor: { value: new THREE.Color(OUTLINE) },
    },
    vertexShader: `
      uniform float uPx; uniform vec2 uRes;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vec4 clip = projectionMatrix * mv;
        vec3 nView = normalize(normalMatrix * normal);
        vec4 nClip = projectionMatrix * vec4(nView, 0.0);
        vec2 d = nClip.xy;
        float l = length(d);
        if (l > 0.0001) {
          d = d / l;
          clip.xy += d * vec2(uPx * 2.0 / uRes.x, uPx * 2.0 / uRes.y) * clip.w;
        }
        gl_Position = clip;
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      void main() { gl_FragColor = vec4(uColor, 1.0); }`,
    side: THREE.BackSide,
  });
}

// Mesh + inverted-hull outline child. Flat/unlit colour (MeshBasicMaterial):
// on flat-shaded low-poly the outline does the work, not the bands.
export function outlined(geo, mat, px = 1.2) {
  smoothNormals(geo);
  const mesh = new THREE.Mesh(geo, mat);
  const hull = new THREE.Mesh(geo, outlineMaterial(px));
  mesh.add(hull);
  return mesh;
}

function canvasTex(canvas, rx = 1, ry = 1) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export const TEX = {
  feather: null, checker: null, wood: null, plaid: null,
  straw: null, planks: null, stone: null, shadow: null,
};
export function initTextures() {
  TEX.feather = canvasTex(featherTexture());
  TEX.checker = canvasTex(checkerTexture(), 24, 60);
  TEX.wood = canvasTex(woodTexture());
  TEX.plaid = canvasTex(plaidTexture());
  TEX.straw = canvasTex(strawTexture());
  TEX.planks = canvasTex(planksTexture(), 4, 2);
  TEX.stone = canvasTex(stoneTexture());
  TEX.shadow = canvasTex(shadowTexture());
}

export function basic(color, map = null) {
  return new THREE.MeshBasicMaterial({ color, map: map || undefined });
}
export function lambert(color, map = null) {
  return new THREE.MeshLambertMaterial({ color, map: map || undefined });
}

// ---- contact shadow: one shared radial blob per actor ----
export function contactShadow(sx, sz, opacity = 0.30) {
  const m = new THREE.Mesh(
    new THREE.CircleGeometry(0.5, 24),
    new THREE.MeshBasicMaterial({ map: TEX.shadow, transparent: true, opacity, depthWrite: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.03;
  m.scale.set(sx, sz, 1);
  return m;
}

// ---- feather: tapered extruded shape, centre longest so the fan has a
// shape, not a fence. One spike in the silhouette. ----
function featherGeo(len, wid) {
  const s = new THREE.Shape();
  const w0 = wid / 2, w1 = wid * 0.28;
  s.moveTo(-w0, 0);
  s.quadraticCurveTo(-w0 * 1.05, len * 0.55, -w1, len * 0.92);
  s.quadraticCurveTo(0, len * 1.06, w1, len * 0.92);
  s.quadraticCurveTo(w0 * 1.05, len * 0.55, w0, 0);
  s.quadraticCurveTo(0, -0.06, -w0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.05, bevelEnabled: false });
  // UVs from shape coords: map the feather's bounding box onto the texture.
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, (uv.getX(i) + wid / 2) / wid, uv.getY(i) / len);
  }
  return g;
}

// ================= TURKEY — 0.92 m tall, ~4.3 heads (big head, cartoon bird) ==
// Proportion table (playbook §4): turkey 0.9 m, farmer 1.8 m.
export function makeTurkey() {
  const g = new THREE.Group();
  const parts = {};
  const bodyMat = basic(0xffffff, TEX.feather);
  const brown = basic(0x8a5a2b);
  const darkBrown = basic(0x5a3418);

  // Body: plump rounded sphere, NEVER a box. Scale (1.15, 0.95, 1.35).
  const body = outlined(new THREE.SphereGeometry(0.30, 24, 18), bodyMat, 1.2);
  body.scale.set(1.15, 0.95, 1.35);
  body.position.set(0, 0.44, 0);
  g.add(body); parts.body = body;

  // Head: BIG sphere, front-top of the body. Diameter 0.22 on a 0.95 m bird.
  const head = new THREE.Group();
  head.position.set(0, 0.80, -0.30);
  const skull = outlined(new THREE.SphereGeometry(0.11, 24, 18), brown, 1.2);
  head.add(skull);
  // Face — detail CLUSTERED here. Eyes are the largest feature: white disc +
  // black pupil + white highlight, big enough to read at 768x480.
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.055, 0.03, -0.095);
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), basic(0xffffff));
    white.scale.set(1, 1, 0.45);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.020, 12, 8), basic(0x1a0d05));
    pupil.position.set(0, 0, -0.035);
    const hi = new THREE.Mesh(new THREE.SphereGeometry(0.008, 8, 6), basic(0xffffff));
    hi.position.set(0.012, 0.014, -0.05);
    eye.add(white, pupil, hi);
    head.add(eye);
    // Eyebrow: thin strip, raised = alarmed.
    const brow = outlined(new THREE.BoxGeometry(0.055, 0.012, 0.012), darkBrown, 0.8);
    brow.position.set(side * 0.055, 0.088, -0.09);
    brow.rotation.z = side * -0.35;
    head.add(brow);
    // Blush: pink cheek.
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), basic(0xe88a7a));
    cheek.scale.set(1, 0.7, 0.4);
    cheek.position.set(side * 0.085, -0.035, -0.075);
    head.add(cheek);
  }
  // Beak: tapered cone, orange, pointing forward-down.
  const beak = outlined(new THREE.ConeGeometry(0.045, 0.11, 12), basic(0xe8892a), 1.0);
  beak.rotation.x = -Math.PI / 2 + 0.35;
  beak.position.set(0, -0.01, -0.135);
  head.add(beak);
  // Wattle: flattened red sphere under the beak.
  const wattle = outlined(new THREE.SphereGeometry(0.035, 12, 10), basic(0xc0392b), 0.9);
  wattle.scale.set(0.8, 1.3, 0.6);
  wattle.position.set(0, -0.075, -0.10);
  head.add(wattle);
  // Snood: small red flap above the beak.
  const snood = outlined(new THREE.SphereGeometry(0.02, 10, 8), basic(0xc0392b), 0.8);
  snood.scale.set(0.7, 1.4, 0.7);
  snood.position.set(0, 0.075, -0.105);
  head.add(snood);
  g.add(head); parts.head = head;

  // Wings: flattened TAPERED shapes (extruded trapezoid), not flat boxes.
  // Held out in a run pose, mid-flap.
  for (const side of [-1, 1]) {
    const wingShape = new THREE.Shape();
    wingShape.moveTo(0, 0);
    wingShape.lineTo(0.30, -0.05);
    wingShape.lineTo(0.34, -0.16);
    wingShape.lineTo(0.05, -0.20);
    wingShape.lineTo(0, 0);
    const wingGeo = new THREE.ExtrudeGeometry(wingShape, { depth: 0.04, bevelEnabled: false });
    const wing = outlined(wingGeo, bodyMat, 1.0);
    wing.position.set(side * 0.28, 0.52, -0.05);
    wing.rotation.set(0.15, side * 0.5, side * -0.55);
    g.add(wing);
    parts[side < 0 ? 'wingL' : 'wingR'] = wing;
  }

  // Tail fan: FIVE tapered feathers, centre longest — ONE spike, foreshortened
  // (tilted back ~0.5 rad) so it reads as a fan behind the body, not a fence.
  const fan = new THREE.Group();
  fan.position.set(0, 0.52, 0.36);
  fan.rotation.x = 0.5;
  const fanLens = [0.42, 0.52, 0.58, 0.52, 0.42];
  const fanCols = [0xb03028, 0xd06020, 0xe8892a, 0xd06020, 0xb03028];
  fanLens.forEach((len, i) => {
    const f = outlined(featherGeo(len, 0.15), basic(0xffffff, TEX.feather), 0.9);
    f.material.color.setHex(fanCols[i]);
    f.position.set((i - 2) * 0.085, 0, 0);
    f.rotation.z = (i - 2) * -0.16;
    fan.add(f);
  });
  g.add(fan); parts.fan = fan;

  // Legs: tapered cylinders with visible feet, mid-stride.
  for (const side of [-1, 1]) {
    const leg = new THREE.Group();
    leg.position.set(side * 0.11, 0.22, 0.02);
    const thigh = outlined(new THREE.CylinderGeometry(0.030, 0.022, 0.20, 10), basic(0xe8892a), 0.9);
    thigh.position.y = -0.08;
    const foot = outlined(new THREE.BoxGeometry(0.09, 0.025, 0.12), basic(0xe8892a), 0.8);
    foot.position.set(0, -0.19, -0.03);
    leg.add(thigh, foot);
    g.add(leg);
    parts[side < 0 ? 'legL' : 'legR'] = leg;
  }
  // Contact shadow (grounding #5).
  const shadow = contactShadow(1.5, 1.9, 0.30);
  g.add(shadow);
  g.userData.parts = parts;
  return g;
}

// ================= FARMER BRAM — 1.85 m tall (hat included), twice the turkey ==
export function makeFarmer() {
  const g = new THREE.Group();
  const parts = {};
  const skin = basic(0xe8b88a);
  const plaid = basic(0xffffff, TEX.plaid);
  const denim = basic(0x3a5a8a);
  const darkBrown = basic(0x4a2a12);

  // Legs: tapered cylinders, mid-lunge (one forward, one back).
  for (const side of [-1, 1]) {
    const leg = outlined(new THREE.CylinderGeometry(0.085, 0.065, 0.80, 12), denim, 1.2);
    leg.position.set(side * 0.13, 0.40, side * 0.14);
    leg.rotation.x = side * 0.35;
    g.add(leg);
  }
  // Torso: rounded (sphere scaled), plaid shirt + denim overalls bib.
  const torso = outlined(new THREE.SphereGeometry(0.34, 24, 18), plaid, 1.2);
  torso.scale.set(1.05, 1.25, 0.72);
  torso.position.set(0, 1.12, 0);
  g.add(torso); parts.torso = torso;
  const bib = outlined(new THREE.BoxGeometry(0.34, 0.34, 0.06), denim, 1.0);
  bib.position.set(0, 1.02, -0.24);
  g.add(bib);

  // Head: sphere radius 0.16 at 1.62 m, with a FACE.
  const head = new THREE.Group();
  head.position.set(0, 1.62, 0);
  const skull = outlined(new THREE.SphereGeometry(0.16, 24, 18), skin, 1.2);
  head.add(skull);
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.06, 0.03, -0.14);
    const white = new THREE.Mesh(new THREE.SphereGeometry(0.038, 14, 10), basic(0xffffff));
    white.scale.set(1, 1, 0.5);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), basic(0x1a0d05));
    pupil.position.set(0, 0, -0.032);
    const hi = new THREE.Mesh(new THREE.SphereGeometry(0.007, 8, 6), basic(0xffffff));
    hi.position.set(0.012, 0.012, -0.045);
    eye.add(white, pupil, hi);
    head.add(eye);
    // Eyebrow: angled DOWN-INWARD = chasing/angry. Cheapest emotion there is.
    const brow = outlined(new THREE.BoxGeometry(0.07, 0.016, 0.016), darkBrown, 0.8);
    brow.position.set(side * 0.06, 0.095, -0.135);
    brow.rotation.z = side * 0.5;
    head.add(brow);
  }
  // Nose: round.
  const nose = outlined(new THREE.SphereGeometry(0.035, 12, 10), skin, 0.9);
  nose.position.set(0, -0.01, -0.155);
  head.add(nose);
  // Mustache: flattened dark shape under the nose.
  const mo = outlined(new THREE.SphereGeometry(0.055, 12, 8), darkBrown, 0.9);
  mo.scale.set(1.5, 0.45, 0.6);
  mo.position.set(0, -0.055, -0.14);
  head.add(mo);
  // Open mouth: dark ellipse below the mustache (shouting/chasing).
  const mouth = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), basic(0x4a1208));
  mouth.scale.set(1.1, 0.7, 0.4);
  mouth.position.set(0, -0.105, -0.135);
  head.add(mouth);
  // Straw hat: wide brim disc + dome, outlined.
  const brim = outlined(new THREE.CylinderGeometry(0.30, 0.32, 0.03, 24), basic(0xffffff, TEX.straw), 1.0);
  brim.position.set(0, 0.13, 0);
  head.add(brim);
  const dome = outlined(new THREE.SphereGeometry(0.15, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2), basic(0xffffff, TEX.straw), 1.0);
  dome.position.set(0, 0.13, 0);
  head.add(dome);
  g.add(head); parts.head = head;

  // Arms: tapered cylinders. Right arm RAISED holding the carving knife.
  const armL = outlined(new THREE.CylinderGeometry(0.07, 0.055, 0.62, 12), plaid, 1.1);
  armL.position.set(-0.40, 1.15, 0.05);
  armL.rotation.z = 0.5;
  g.add(armL);
  const armR = new THREE.Group();
  armR.position.set(0.40, 1.38, 0);
  const upper = outlined(new THREE.CylinderGeometry(0.07, 0.055, 0.55, 12), plaid, 1.1);
  upper.position.set(0, 0.22, -0.10);
  upper.rotation.x = -0.7;
  armR.add(upper);
  // Carving knife: flattened blade + handle, glinting, outlined.
  const knife = new THREE.Group();
  knife.position.set(0, 0.48, -0.28);
  knife.rotation.x = -0.5;
  const blade = outlined(new THREE.BoxGeometry(0.05, 0.34, 0.015), basic(0xd8e0e8), 0.9);
  blade.position.y = 0.20;
  const handle = outlined(new THREE.BoxGeometry(0.045, 0.12, 0.03), darkBrown, 0.8);
  handle.position.y = -0.02;
  knife.add(blade, handle);
  armR.add(knife);
  g.add(armR); parts.armR = armR;

  const shadow = contactShadow(1.3, 1.3, 0.30);
  g.add(shadow);
  g.userData.parts = parts;
  return g;
}

// ================= DOG BISCUIT — 0.5 m, fast, cuts corners ==
export function makeDog() {
  const g = new THREE.Group();
  const fur = basic(0x9a6a35);
  const body = outlined(new THREE.SphereGeometry(0.20, 18, 14), fur, 1.0);
  body.scale.set(0.85, 0.75, 1.5);
  body.position.set(0, 0.30, 0);
  g.add(body);
  const head = new THREE.Group();
  head.position.set(0, 0.44, -0.30);
  const skull = outlined(new THREE.SphereGeometry(0.12, 18, 14), fur, 1.0);
  head.add(skull);
  const snout = outlined(new THREE.BoxGeometry(0.10, 0.08, 0.12), basic(0x7a4e22), 0.8);
  snout.position.set(0, -0.03, -0.13);
  head.add(snout);
  for (const side of [-1, 1]) {
    const ear = outlined(new THREE.ConeGeometry(0.045, 0.12, 8), basic(0x6e421e), 0.8);
    ear.position.set(side * 0.09, 0.10, 0);
    ear.rotation.z = side * -0.3;
    head.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), basic(0x1a0d05));
    eye.position.set(side * 0.05, 0.03, -0.11);
    head.add(eye);
  }
  g.add(head);
  const tail = outlined(new THREE.CylinderGeometry(0.025, 0.04, 0.22, 8), fur, 0.8);
  tail.position.set(0, 0.38, 0.32);
  tail.rotation.x = 0.9;
  g.add(tail); g.userData.tail = tail;
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const leg = outlined(new THREE.CylinderGeometry(0.03, 0.025, 0.22, 8), fur, 0.8);
    leg.position.set(sx * 0.09, 0.12, sz * 0.14);
    g.add(leg);
  }
  g.add(contactShadow(0.9, 1.5, 0.28));
  return g;
}

// ================= WORLD — corridor chase, 5 zones as palette swaps ==
export const ZONES = [
  { name: 'FARMYARD', from: 0, to: 400, sky: 0xf7b733, fog: 0xf2c14e, floor: 0xffffff, sun: 0xffe0a0 },
  { name: 'BARN', from: 400, to: 800, sky: 0xe88a4a, fog: 0xe8a05a, floor: 0xf5d9a0, sun: 0xffc880 },
  { name: 'PANTRY', from: 800, to: 1200, sky: 0xd8a05a, fog: 0xd8a05a, floor: 0xf0d0a0, sun: 0xffd090 },
  { name: 'KITCHEN', from: 1200, to: 1600, sky: 0xf0a030, fog: 0xe8a848, floor: 0xffffff, sun: 0xffd080 },
  { name: 'FREEDOM WOODS', from: 1600, to: 2000, sky: 0x9ac86a, fog: 0xa8c878, floor: 0xe8f0c0, sun: 0xfff0b0 },
];
export function zoneFor(d) {
  for (const z of ZONES) if (d < z.to) return z;
  return ZONES[ZONES.length - 1];
}

export function makeWorld(scene, rng) {
  const world = {};
  // Sky: big gradient dome (golden-hour, bright — never a dark cover).
  const skyCanvas = document.createElement('canvas');
  skyCanvas.width = 4; skyCanvas.height = 256;
  const sg = skyCanvas.getContext('2d');
  const grad = sg.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#ff9a3c'); grad.addColorStop(0.45, '#f7b733');
  grad.addColorStop(0.75, '#ffe9a0'); grad.addColorStop(1, '#fff3c8');
  sg.fillStyle = grad; sg.fillRect(0, 0, 4, 256);
  const skyTex = new THREE.CanvasTexture(skyCanvas);
  skyTex.colorSpace = THREE.SRGBColorSpace;
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(220, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false }),
  );
  scene.add(sky);
  world.sky = sky;

  scene.fog = new THREE.Fog(0xf2c14e, 30, 140);
  const hemi = new THREE.HemisphereLight(0xffe8b0, 0x8a5a2b, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffe0a0, 1.7);
  sun.position.set(12, 24, 8);
  scene.add(sun);
  world.sun = sun;

  // Floor: checkered DRAWN pattern (high contrast), 60 wide, 220 long.
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 220),
    lambert(0xffffff, TEX.checker),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, -80);
  scene.add(floor);
  world.floor = floor;
  // Dirt path down the middle (the running lane).
  const path = new THREE.Mesh(
    new THREE.PlaneGeometry(7.5, 220),
    lambert(0xd8b078, TEX.wood),
  );
  path.rotation.x = -Math.PI / 2;
  path.position.set(0, 0.01, -80);
  scene.add(path);

  // Props: pooled, recycled as the world scrolls. Big simple shapes with
  // outlines + canvas textures — landmarks, never an empty floor.
  const props = new THREE.Group();
  scene.add(props);
  world.props = props;
  const propList = [];
  function addProp(mesh, x, z, s = 1) {
    mesh.position.set(x, mesh.position.y || 0, z);
    mesh.scale.setScalar(s);
    props.add(mesh);
    propList.push(mesh);
    return mesh;
  }
  function hayBale() {
    const m = outlined(new THREE.CylinderGeometry(0.55, 0.55, 0.9, 14), basic(0xffffff, TEX.straw), 1.0);
    m.rotation.z = Math.PI / 2;
    m.position.y = 0.55;
    return m;
  }
  function pumpkin() {
    const m = outlined(new THREE.SphereGeometry(0.42, 16, 12), basic(0xe86a1a), 1.0);
    m.scale.set(1, 0.85, 1);
    m.position.y = 0.36;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, 0.16, 8), basic(0x4a6a1a));
    stem.position.y = 0.75;
    m.add(stem);
    return m;
  }
  function tree(autumn = true) {
    const t = new THREE.Group();
    const trunk = outlined(new THREE.CylinderGeometry(0.14, 0.20, 1.6, 8), basic(0x6e421e), 1.0);
    trunk.position.y = 0.8;
    t.add(trunk);
    const cols = autumn ? [0xe86a1a, 0xd04020, 0xf0a020] : [0x2a6a2a, 0x3a7a2a];
    cols.forEach((c, i) => {
      const f = outlined(new THREE.SphereGeometry(0.85 - i * 0.18, 12, 10), basic(c), 1.0);
      f.position.y = 1.9 + i * 0.65;
      f.scale.set(1, 0.8, 1);
      t.add(f);
    });
    return t;
  }
  function barnWall() {
    const w = outlined(new THREE.BoxGeometry(0.3, 4.2, 6), basic(0xffffff, TEX.planks), 1.0);
    w.position.y = 2.1;
    return w;
  }
  function shelf() {
    const s = new THREE.Group();
    const frame = outlined(new THREE.BoxGeometry(1.8, 2.6, 0.5), basic(0xffffff, TEX.wood), 1.0);
    frame.position.y = 1.3;
    s.add(frame);
    const jarCols = [0xd04020, 0x40a040, 0x3060c0, 0xe8a020];
    for (let r = 0; r < 3; r++) for (let i = 0; i < 3; i++) {
      const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.34, 10), basic(jarCols[(r + i) % 4]));
      jar.position.set(-0.55 + i * 0.55, 0.5 + r * 0.8, -0.28);
      s.add(jar);
    }
    return s;
  }
  function oven() {
    const o = new THREE.Group();
    const body = outlined(new THREE.BoxGeometry(1.6, 1.9, 1.0), basic(0x2a2a30), 1.1);
    body.position.y = 0.95;
    o.add(body);
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.9), basic(0xff6a00));
    door.position.set(0, 0.75, -0.51);
    o.add(door);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.1),
      new THREE.MeshBasicMaterial({ color: 0xff8a20, transparent: true, opacity: 0.35 }));
    glow.position.set(0, 0.75, -0.55);
    o.add(glow);
    const chim = outlined(new THREE.BoxGeometry(0.3, 0.9, 0.3), basic(0x505058), 0.9);
    chim.position.set(0.5, 2.3, 0.2);
    o.add(chim);
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 12), basic(0xffe9a0));
    dial.rotation.x = Math.PI / 2;
    dial.position.set(-0.5, 1.55, -0.52);
    o.add(dial);
    return o;
  }
  function pine() {
    const p = new THREE.Group();
    const trunk = outlined(new THREE.CylinderGeometry(0.12, 0.18, 1.2, 8), basic(0x6e421e), 1.0);
    trunk.position.y = 0.6;
    p.add(trunk);
    for (let i = 0; i < 3; i++) {
      const cone = outlined(new THREE.ConeGeometry(1.0 - i * 0.25, 1.4, 10), basic(0x2a6a2a), 1.0);
      cone.position.y = 1.5 + i * 0.9;
      p.add(cone);
    }
    return p;
  }
  function fencePost() {
    const f = new THREE.Group();
    for (const dx of [-0.8, 0.8]) {
      const p = outlined(new THREE.BoxGeometry(0.14, 1.1, 0.14), basic(0xffffff, TEX.wood), 0.9);
      p.position.set(dx, 0.55, 0);
      f.add(p);
    }
    for (const dy of [0.45, 0.85]) {
      const r = outlined(new THREE.BoxGeometry(1.9, 0.12, 0.08), basic(0xffffff, TEX.wood), 0.9);
      r.position.set(0, dy, 0);
      f.add(r);
    }
    return f;
  }

  // Seed the corridor: props every ~4 m from z=-160 to +10, sides alternate,
  // some close to the path — landmarks, never an empty floor.
  for (let z = 10; z > -160; z -= 4) {
    const side = rng() > 0.5 ? 1 : -1;
    const x = side * (3.8 + rng() * 5);
    const pick = rng();
    let m;
    if (pick < 0.22) m = hayBale();
    else if (pick < 0.38) m = pumpkin();
    else if (pick < 0.58) m = tree(rng() > 0.25);
    else if (pick < 0.72) m = fencePost();
    else if (pick < 0.82) m = barnWall();
    else if (pick < 0.92) m = shelf();
    else m = pine();
    addProp(m, x, z, 0.9 + rng() * 0.5);
  }
  // Clouds: big soft white blobs — the sky is never a flat band.
  for (let i = 0; i < 7; i++) {
    const cl = new THREE.Group();
    const n = 3 + Math.floor(rng() * 3);
    for (let j = 0; j < n; j++) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(3 + rng() * 3, 12, 10),
        new THREE.MeshBasicMaterial({ color: 0xfff8e8, fog: false }),
      );
      puff.scale.set(1.6, 0.55, 1);
      puff.position.set(j * 3.5 - n * 1.7, rng() * 1.5, 0);
      cl.add(puff);
    }
    cl.position.set(-50 + rng() * 100, 16 + rng() * 12, -50 - rng() * 70);
    scene.add(cl);
  }
  // Horizon: a distant treeline + one big red barn silhouette.
  for (let x = -45; x <= 45; x += 6) {
    const t = pine();
    t.position.set(x + rng() * 3, 0, -78 - rng() * 8);
    t.scale.setScalar(2.2 + rng() * 1.2);
    scene.add(t);
  }
  const bigBarn = barnWall();
  bigBarn.scale.set(3, 2.2, 1);
  bigBarn.position.set(-16, 0, -72);
  scene.add(bigBarn);
  // Ovens flank the kitchen stretch (z -95..-135 in world coords at start).
  for (let z = -95; z > -140; z -= 15) {
    addProp(oven(), (rng() > 0.5 ? 1 : -1) * 5.2, z, 1.1);
  }
  world.propList = propList;
  world.recycle = (dz) => {
    for (const m of propList) {
      m.position.z += dz;
      if (m.position.z > 14) m.position.z -= 175;
    }
  };
  return world;
}
