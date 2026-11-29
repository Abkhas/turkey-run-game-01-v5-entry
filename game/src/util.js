// util.js — small pure helpers + canvas textures for DINNER AT FOUR v5.
// Fresh code, written for this entry. No game logic here, only tools.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// Feather scallops: rows of overlapping arcs, warm browns. The turkey's body
// and fan texture — the pattern that makes feathers read at 768x480.
export function featherTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  g.fillStyle = '#8a5a2b'; g.fillRect(0, 0, 256, 256);
  const rows = ['#a06a33', '#7a4a22', '#b57a3e', '#6e421e'];
  for (let r = 0; r < 8; r++) {
    for (let i = -1; i < 9; i++) {
      g.fillStyle = rows[(r + i) % 4];
      g.beginPath();
      g.arc(i * 32 + (r % 2 ? 16 : 0), r * 32 + 16, 17, 0, Math.PI, false);
      g.fill();
      g.strokeStyle = 'rgba(60,30,8,0.55)';
      g.lineWidth = 2;
      g.stroke();
    }
  }
  return c;
}

// High-contrast checker: warm cream + terracotta. A DRAWN floor pattern.
export function checkerTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  const cols = ['#f2d8a0', '#c65a2e'];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    g.fillStyle = cols[(x + y) % 2];
    g.fillRect(x * 32, y * 32, 32, 32);
  }
  g.strokeStyle = 'rgba(80,40,10,0.25)'; g.lineWidth = 2;
  for (let i = 0; i <= 8; i++) {
    g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, 256); g.stroke();
    g.beginPath(); g.moveTo(0, i * 32); g.lineTo(256, i * 32); g.stroke();
  }
  return c;
}

export function woodTexture(base = '#9a6a35', dark = '#7a4e22') {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = dark; g.lineWidth = 3;
  for (let y = 8; y < 256; y += 18) {
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 256; x += 32) g.lineTo(x, y + Math.sin(x * 0.05 + y) * 3);
    g.stroke();
  }
  g.fillStyle = 'rgba(60,35,10,0.5)';
  for (let i = 0; i < 6; i++) {
    g.beginPath(); g.ellipse(40 + i * 36, 30 + (i % 3) * 70, 7, 4, 0, 0, Math.PI * 2); g.fill();
  }
  return c;
}

// Red plaid: farmer's shirt.
export function plaidTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  g.fillStyle = '#b03028'; g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(255,220,180,0.85)';
  for (let i = 0; i < 256; i += 64) { g.fillRect(i, 0, 10, 256); g.fillRect(0, i, 256, 10); }
  g.fillStyle = 'rgba(40,40,90,0.7)';
  for (let i = 32; i < 256; i += 64) { g.fillRect(i, 0, 6, 256); g.fillRect(0, i, 256, 6); }
  return c;
}

// Straw: concentric rings for the farmer's hat.
export function strawTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  g.fillStyle = '#e8c85a'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#b8922e'; g.lineWidth = 5;
  for (let r = 12; r < 200; r += 16) {
    g.beginPath(); g.arc(128, 128, r, 0, Math.PI * 2); g.stroke();
  }
  return c;
}

// Red barn planks: vertical boards with dark seams.
export function planksTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  g.fillStyle = '#a83226'; g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 32) {
    g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x, 0, 3, 256);
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(x + 3, 0, 4, 256);
  }
  g.fillStyle = 'rgba(60,10,5,0.6)';
  for (let i = 0; i < 8; i++) { g.beginPath(); g.arc(20 + i * 30, 40 + (i % 4) * 50, 3, 0, Math.PI * 2); g.fill(); }
  return c;
}

export function stoneTexture() {
  const c = makeCanvas(256, 256);
  const g = c.getContext('2d');
  g.fillStyle = '#9a938a'; g.fillRect(0, 0, 256, 256);
  const rng = mulberry32(7);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = rng() > 0.5 ? 'rgba(60,55,50,0.35)' : 'rgba(255,250,240,0.25)';
    g.beginPath(); g.arc(rng() * 256, rng() * 256, 2 + rng() * 6, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = 'rgba(50,45,40,0.5)'; g.lineWidth = 3;
  g.beginPath(); g.moveTo(20, 30); g.lineTo(120, 90); g.lineTo(90, 180); g.stroke();
  g.beginPath(); g.moveTo(150, 20); g.lineTo(230, 120); g.stroke();
  return c;
}

// Soft radial blob: contact shadows (the cheapest grounding).
export function shadowTexture() {
  const c = makeCanvas(128, 128);
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 6, 64, 64, 62);
  grad.addColorStop(0, 'rgba(20,10,0,0.55)');
  grad.addColorStop(0.7, 'rgba(20,10,0,0.28)');
  grad.addColorStop(1, 'rgba(20,10,0,0)');
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  return c;
}
