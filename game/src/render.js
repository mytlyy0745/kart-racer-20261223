// Sunbeam Kart GP — all drawing: parallax sky, pseudo-3D road, roadside
// scenery, item boxes, coins, banana peels, kart sprites and particles.
// Every sprite is painted with canvas paths at draw time — no image assets,
// no network — so the game is one self-contained folder that runs offline.

import { ROAD_WIDTH, SEGMENT_LENGTH, wrapDistance } from './track.js';

export const CAMERA_HEIGHT = 1180;
export const CAMERA_DEPTH = 0.84;
export const DRAW_DISTANCE = 120;
export const PLAYER_Z = CAMERA_HEIGHT * CAMERA_DEPTH;
const FOG_DENSITY = 4.2;

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

const PALETTE = {
  skyTop: '#2e9be6', skyMid: '#6ec6f5', skyLow: '#cdeffd',
  sun: '#fff3b0', sunCore: '#ffd93b',
  mountainFar: '#7fb2d9', mountainNear: '#4e8f6e', hill: '#3f9e4d',
  grassA: '#5cbf3f', grassB: '#53b237',
  sandA: '#f2d492', sandB: '#ecc987',
  roadA: '#565b66', roadB: '#4f545f',
  rumbleA: '#e63946', rumbleB: '#f8f9fa',
  lane: '#f8f9fa', fog: '205, 239, 253',
};

function projectPoint(p, cameraX, cameraY, cameraZ, width, height) {
  p.camera.x = (p.world.x || 0) - cameraX;
  p.camera.y = (p.world.y || 0) - cameraY;
  p.camera.z = (p.world.z || 0) - cameraZ;
  p.screen.scale = CAMERA_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(width / 2 + (p.screen.scale * p.camera.x * width) / 2);
  p.screen.y = Math.round(height * 0.44 - (p.screen.scale * p.camera.y * height) / 2);
  p.screen.w = (p.screen.scale * ROAD_WIDTH * width) / 2;
}

function polygon(ctx, x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Deterministic pseudo-random from a seed value, for stable decoration. */
function seeded(seed, salt = 0) {
  const v = Math.sin(seed * 127.1 + salt * 311.7) * 43758.5453;
  return v - Math.floor(v);
}

// ---------------------------------------------------------------------------
// Sky, sun, clouds, mountains
// ---------------------------------------------------------------------------

function drawSky(ctx, W, H, skyShift, hillShift, animTime) {
  const horizon = H * 0.44;
  const grad = ctx.createLinearGradient(0, 0, 0, horizon * 1.15);
  grad.addColorStop(0, PALETTE.skyTop);
  grad.addColorStop(0.55, PALETTE.skyMid);
  grad.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Sun with a soft glow and slow rotating rays, upper right.
  const sunX = W * 0.82; const sunY = H * 0.14; const sunR = H * 0.085;
  const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.4, sunX, sunY, sunR * 4.2);
  glow.addColorStop(0, 'rgba(255,240,170,0.85)');
  glow.addColorStop(1, 'rgba(255,240,170,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - sunR * 4.2, sunY - sunR * 4.2, sunR * 8.4, sunR * 8.4);
  ctx.save();
  ctx.translate(sunX, sunY);
  ctx.rotate(animTime * 0.05);
  ctx.fillStyle = 'rgba(255,217,59,0.35)';
  for (let i = 0; i < 12; i++) {
    ctx.rotate(Math.PI / 6);
    ctx.beginPath();
    ctx.moveTo(sunR * 1.25, -sunR * 0.16);
    ctx.lineTo(sunR * 2.05, 0);
    ctx.lineTo(sunR * 1.25, sunR * 0.16);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = PALETTE.sun;
  ctx.beginPath(); ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PALETTE.sunCore;
  ctx.beginPath(); ctx.arc(sunX, sunY, sunR * 0.78, 0, Math.PI * 2); ctx.fill();

  drawClouds(ctx, W, H, skyShift, animTime);
  drawMountainLayer(ctx, W, horizon, hillShift * 0.35, H * 0.20, PALETTE.mountainFar, 5);
  drawMountainLayer(ctx, W, horizon, hillShift * 0.7, H * 0.13, PALETTE.mountainNear, 9);
  drawHillLayer(ctx, W, horizon, hillShift * 1.4, H * 0.055, PALETTE.hill, 13);

  // Distant sea sparkle on the left horizon — this is a beach circuit.
  ctx.fillStyle = 'rgba(64,180,230,0.55)';
  ctx.fillRect(0, horizon - H * 0.018, W * 0.3, H * 0.018);
}

function drawClouds(ctx, W, H, skyShift, animTime) {
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  for (let i = 0; i < 9; i++) {
    const speed = 4 + seeded(i, 3) * 7;
    const span = W + 340;
    let x = (seeded(i, 1) * span + animTime * speed - skyShift * (26 + i * 5)) % span;
    if (x < -170) x += span;
    x -= 170;
    const y = H * (0.05 + seeded(i, 2) * 0.2);
    const s = (0.55 + seeded(i, 4) * 0.9) * (H / 480);
    drawCloudPuff(ctx, x, y, 64 * s);
  }
}

function drawCloudPuff(ctx, x, y, r) {
  ctx.beginPath();
  ctx.arc(x, y, r * 0.55, 0, Math.PI * 2);
  ctx.arc(x + r * 0.55, y + r * 0.08, r * 0.42, 0, Math.PI * 2);
  ctx.arc(x - r * 0.55, y + r * 0.1, r * 0.4, 0, Math.PI * 2);
  ctx.arc(x + r * 0.18, y - r * 0.24, r * 0.44, 0, Math.PI * 2);
  ctx.fill();
}

function drawMountainLayer(ctx, W, horizon, shift, peakH, color, salt) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-4, horizon + 2);
  const peaks = 7;
  for (let i = 0; i <= peaks; i++) {
    const x = (i / peaks) * (W + 240) - 120 - ((shift % 240) + 240) % 240;
    const hgt = peakH * (0.45 + seeded(i + Math.floor(shift / 240), salt) * 0.75);
    ctx.lineTo(x + 60, horizon - hgt);
    ctx.lineTo(x + 120, horizon - hgt * 0.25);
  }
  ctx.lineTo(W + 4, horizon + 2);
  ctx.closePath(); ctx.fill();
}

function drawHillLayer(ctx, W, horizon, shift, amp, color, salt) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-4, horizon + 2);
  for (let x = -4; x <= W + 8; x += 16) {
    const y = horizon - amp * (0.5 + 0.5 * Math.sin((x + shift * 3) * 0.008 + salt));
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W + 4, horizon + 2);
  ctx.closePath(); ctx.fill();
}

// ---------------------------------------------------------------------------
// Road segments
// ---------------------------------------------------------------------------

function drawRoadSegment(ctx, W, seg) {
  const p1 = seg.p1.screen; const p2 = seg.p2.screen;
  const band = seg.colorBand === 0;
  // Grass strip across the whole screen width.
  ctx.fillStyle = band ? PALETTE.grassA : PALETTE.grassB;
  ctx.fillRect(0, p2.y, W, p1.y - p2.y);
  // Sandy shoulder, then red/white rumble, then asphalt.
  polygon(ctx, p1.x - p1.w * 1.32, p1.y, p1.x + p1.w * 1.32, p1.y,
    p2.x + p2.w * 1.32, p2.y, p2.x - p2.w * 1.32, p2.y, band ? PALETTE.sandA : PALETTE.sandB);
  polygon(ctx, p1.x - p1.w * 1.14, p1.y, p1.x + p1.w * 1.14, p1.y,
    p2.x + p2.w * 1.14, p2.y, p2.x - p2.w * 1.14, p2.y, band ? PALETTE.rumbleA : PALETTE.rumbleB);
  polygon(ctx, p1.x - p1.w, p1.y, p1.x + p1.w, p1.y,
    p2.x + p2.w, p2.y, p2.x - p2.w, p2.y, band ? PALETTE.roadA : PALETTE.roadB);

  if (seg.startLine) {
    drawCheckeredBand(ctx, p1, p2);
    return;
  }
  // Lane markings: two dashed lines dividing three lanes.
  if (band) {
    for (const laneX of [-1 / 3, 1 / 3]) {
      const lw1 = Math.max(1, p1.w * 0.022); const lw2 = Math.max(1, p2.w * 0.022);
      polygon(ctx,
        p1.x + p1.w * laneX - lw1, p1.y, p1.x + p1.w * laneX + lw1, p1.y,
        p2.x + p2.w * laneX + lw2, p2.y, p2.x + p2.w * laneX - lw2, p2.y, PALETTE.lane);
    }
  }
}

function drawCheckeredBand(ctx, p1, p2) {
  const cols = 10; const rows = 2;
  for (let r = 0; r < rows; r++) {
    const t0 = r / rows; const t1 = (r + 1) / rows;
    const yA = lerp(p1.y, p2.y, t0); const yB = lerp(p1.y, p2.y, t1);
    const xA = lerp(p1.x, p2.x, t0); const xB = lerp(p1.x, p2.x, t1);
    const wA = lerp(p1.w, p2.w, t0); const wB = lerp(p1.w, p2.w, t1);
    for (let c = 0; c < cols; c++) {
      const f0 = -1 + (c / cols) * 2; const f1 = -1 + ((c + 1) / cols) * 2;
      polygon(ctx, xA + wA * f0, yA, xA + wA * f1, yA, xB + wB * f1, yB, xB + wB * f0, yB,
        (r + c) % 2 === 0 ? '#212529' : '#f8f9fa');
    }
  }
}

// ---------------------------------------------------------------------------
// Roadside scenery sprites. Each draws with (x, yBase, w) where w is the
// sprite's on-screen width; heights are proportional so they scale cleanly.
// ---------------------------------------------------------------------------

function drawPalmTree(ctx, x, y, w, seed, animTime) {
  const h = w * 1.9;
  const lean = (seeded(seed, 1) - 0.5) * w * 0.5;
  ctx.strokeStyle = '#8a5a33';
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(1.5, w * 0.09);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.quadraticCurveTo(x + lean * 0.3, y - h * 0.55, x + lean, y - h);
  ctx.stroke();
  // Trunk rings.
  ctx.strokeStyle = 'rgba(90,55,25,0.55)';
  ctx.lineWidth = Math.max(1, w * 0.03);
  for (let i = 1; i < 6; i++) {
    const t = i / 6;
    const px = x + lean * t * t; const py = y - h * t;
    ctx.beginPath(); ctx.moveTo(px - w * 0.05, py); ctx.lineTo(px + w * 0.05, py - w * 0.03); ctx.stroke();
  }
  const topX = x + lean; const topY = y - h;
  const sway = Math.sin(animTime * 1.3 + seed * 9) * w * 0.03;
  for (let i = 0; i < 7; i++) {
    const ang = (i / 7) * Math.PI * 2 + seed;
    const len = w * (0.62 + seeded(seed, i) * 0.25);
    const ex = topX + Math.cos(ang) * len + sway;
    const ey = topY + Math.sin(ang) * len * 0.34 + len * 0.34;
    ctx.strokeStyle = i % 2 ? '#2f9e44' : '#37b24d';
    ctx.lineWidth = Math.max(1.5, w * 0.055);
    ctx.beginPath();
    ctx.moveTo(topX, topY);
    ctx.quadraticCurveTo(topX + Math.cos(ang) * len * 0.6, topY - len * 0.28, ex, ey);
    ctx.stroke();
  }
  ctx.fillStyle = '#6b4423';
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    ctx.arc(topX + (i - 1) * w * 0.09, topY + w * 0.07, Math.max(1.2, w * 0.055), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawLeafyTree(ctx, x, y, w, seed) {
  const h = w * 1.55;
  ctx.fillStyle = '#7a4a26';
  ctx.beginPath();
  ctx.moveTo(x - w * 0.07, y);
  ctx.lineTo(x - w * 0.035, y - h * 0.52);
  ctx.lineTo(x + w * 0.035, y - h * 0.52);
  ctx.lineTo(x + w * 0.07, y);
  ctx.closePath(); ctx.fill();
  const greens = ['#2b8a3e', '#37b24d', '#40c057', '#69db7c'];
  for (let i = 0; i < 7; i++) {
    const cx = x + (seeded(seed, i) - 0.5) * w * 0.62;
    const cy = y - h * (0.62 + seeded(seed, i + 20) * 0.34);
    const r = w * (0.24 + seeded(seed, i + 40) * 0.16);
    ctx.fillStyle = greens[i % greens.length];
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = '#ff6b6b';
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    ctx.arc(x + (seeded(seed, i + 60) - 0.5) * w * 0.7, y - h * (0.6 + seeded(seed, i + 80) * 0.35),
      Math.max(1, w * 0.03), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPineTree(ctx, x, y, w, seed) {
  const h = w * 2.0;
  ctx.fillStyle = '#6b4423';
  ctx.fillRect(x - w * 0.045, y - h * 0.16, w * 0.09, h * 0.16);
  const tiers = 4;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const tw = w * (1 - t * 0.62);
    const ty = y - h * (0.12 + t * 0.72);
    ctx.fillStyle = i % 2 ? '#1f7a4d' : '#26855a';
    ctx.beginPath();
    ctx.moveTo(x - tw / 2, ty);
    ctx.lineTo(x, ty - h * 0.34);
    ctx.lineTo(x + tw / 2, ty);
    ctx.closePath(); ctx.fill();
  }
  void seed;
}

const BILLBOARD_COLORS = ['#ff4757', '#ffa502', '#2ed573', '#1e90ff', '#a55eea', '#ff6b81', '#00b8d4'];

function drawBillboard(ctx, x, y, w, seed, text) {
  const boardW = w * 1.9; const boardH = w * 0.95;
  const boardY = y - w * 1.75;
  ctx.fillStyle = '#5a4632';
  ctx.fillRect(x - boardW * 0.34, boardY + boardH, w * 0.09, y - boardY - boardH);
  ctx.fillRect(x + boardW * 0.26, boardY + boardH, w * 0.09, y - boardY - boardH);
  const color = BILLBOARD_COLORS[Math.floor(seeded(seed, 5) * BILLBOARD_COLORS.length)];
  ctx.fillStyle = '#f8f9fa';
  roundRectPath(ctx, x - boardW / 2 - 3, boardY - 3, boardW + 6, boardH + 6, w * 0.08); ctx.fill();
  ctx.fillStyle = color;
  roundRectPath(ctx, x - boardW / 2, boardY, boardW, boardH, w * 0.07); ctx.fill();
  // Sun stripe + slogan.
  ctx.fillStyle = 'rgba(255,255,255,0.28)';
  ctx.beginPath();
  ctx.moveTo(x - boardW / 2, boardY + boardH);
  ctx.lineTo(x + boardW * 0.1, boardY);
  ctx.lineTo(x + boardW * 0.34, boardY);
  ctx.lineTo(x - boardW * 0.26, boardY + boardH);
  ctx.closePath(); ctx.fill();
  if (w > 26 && text) {
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let fontSize = boardH * 0.34;
    ctx.font = `900 ${fontSize}px "Arial Black", Arial, sans-serif`;
    const tw = ctx.measureText(text).width;
    if (tw > boardW * 0.92) {
      fontSize *= (boardW * 0.92) / tw;
      ctx.font = `900 ${fontSize}px "Arial Black", Arial, sans-serif`;
    }
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowOffsetY = 2;
    ctx.fillText(text, x, boardY + boardH * 0.52);
    ctx.shadowOffsetY = 0;
  }
}

function drawFlagPole(ctx, x, y, w, seed, animTime) {
  const h = w * 2.3;
  ctx.strokeStyle = '#dee2e6';
  ctx.lineWidth = Math.max(1.2, w * 0.045);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); ctx.stroke();
  const color = BILLBOARD_COLORS[Math.floor(seeded(seed, 7) * BILLBOARD_COLORS.length)];
  const wave = Math.sin(animTime * 6 + seed * 20) * w * 0.08;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y - h);
  ctx.quadraticCurveTo(x + w * 0.45, y - h + w * 0.1 + wave, x + w * 0.85, y - h + w * 0.24 + wave);
  ctx.quadraticCurveTo(x + w * 0.45, y - h + w * 0.42 + wave, x, y - h + w * 0.5);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffd93b';
  ctx.beginPath(); ctx.arc(x, y - h - w * 0.04, Math.max(1.4, w * 0.06), 0, Math.PI * 2); ctx.fill();
}

function drawBanner(ctx, x, y, w, seed) {
  const h = w * 2.0;
  const color = BILLBOARD_COLORS[Math.floor(seeded(seed, 11) * BILLBOARD_COLORS.length)];
  ctx.strokeStyle = '#495057';
  ctx.lineWidth = Math.max(1.2, w * 0.04);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); ctx.stroke();
  ctx.fillStyle = color;
  roundRectPath(ctx, x - w * 0.26, y - h, w * 0.52, h * 0.72, w * 0.06); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.arc(x, y - h * 0.78, w * 0.15, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = color;
  ctx.beginPath(); ctx.arc(x, y - h * 0.78, w * 0.09, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 3; i++) ctx.fillRect(x - w * 0.16, y - h * (0.58 - i * 0.13), w * 0.32, w * 0.045);
}

function drawLampPost(ctx, x, y, w) {
  const h = w * 2.1;
  ctx.strokeStyle = '#343a40';
  ctx.lineWidth = Math.max(1.2, w * 0.05);
  ctx.beginPath();
  ctx.moveTo(x, y); ctx.lineTo(x, y - h);
  ctx.quadraticCurveTo(x, y - h - w * 0.18, x + w * 0.34, y - h - w * 0.2);
  ctx.stroke();
  ctx.fillStyle = '#ffe066';
  ctx.beginPath(); ctx.arc(x + w * 0.38, y - h - w * 0.18, Math.max(1.6, w * 0.09), 0, Math.PI * 2); ctx.fill();
}

function drawRock(ctx, x, y, w, seed) {
  ctx.fillStyle = '#868e96';
  ctx.beginPath();
  ctx.moveTo(x - w * 0.5, y);
  ctx.lineTo(x - w * 0.28, y - w * (0.4 + seeded(seed, 1) * 0.25));
  ctx.lineTo(x + w * 0.12, y - w * 0.62);
  ctx.lineTo(x + w * 0.5, y - w * 0.22);
  ctx.lineTo(x + w * 0.5, y);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.beginPath();
  ctx.moveTo(x - w * 0.28, y - w * 0.45);
  ctx.lineTo(x + w * 0.12, y - w * 0.62);
  ctx.lineTo(x + w * 0.2, y - w * 0.3);
  ctx.lineTo(x - w * 0.1, y - w * 0.28);
  ctx.closePath(); ctx.fill();
}

function drawFlowerBed(ctx, x, y, w, seed) {
  ctx.fillStyle = '#2b8a3e';
  ctx.beginPath(); ctx.ellipse(x, y - w * 0.08, w * 0.55, w * 0.18, 0, 0, Math.PI * 2); ctx.fill();
  const colors = ['#ff6b81', '#ffd93b', '#ffffff', '#a55eea', '#ff922b'];
  for (let i = 0; i < 9; i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath();
    ctx.arc(x + (seeded(seed, i) - 0.5) * w * 0.95, y - w * (0.08 + seeded(seed, i + 30) * 0.2),
      Math.max(1, w * 0.055), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCrowd(ctx, x, y, w, seed, animTime) {
  // A little bank of cheering spectators behind a barrier.
  ctx.fillStyle = '#e9ecef';
  ctx.fillRect(x - w * 0.85, y - w * 0.34, w * 1.7, w * 0.1);
  const colors = ['#ff4757', '#ffa502', '#2ed573', '#1e90ff', '#a55eea', '#ffd93b', '#ff6b81'];
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 8; i++) {
      const cx = x - w * 0.75 + i * w * 0.21 + (row % 2) * w * 0.08;
      const bounce = Math.abs(Math.sin(animTime * 5 + seed * 30 + i * 1.3 + row)) * w * 0.06;
      const cy = y - w * (0.42 + row * 0.24) - bounce;
      ctx.fillStyle = colors[Math.floor(seeded(seed, row * 8 + i) * colors.length)];
      ctx.beginPath(); ctx.arc(cx, cy + w * 0.1, w * 0.085, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = ['#f2c79b', '#c68642', '#8d5524', '#ffdbac'][Math.floor(seeded(seed, i + 50) * 4)];
      ctx.beginPath(); ctx.arc(cx, cy, w * 0.062, 0, Math.PI * 2); ctx.fill();
    }
  }
}

function drawGrandstand(ctx, x, y, w, seed, animTime) {
  const standW = w * 3.1; const standH = w * 1.7;
  const baseY = y; const topY = y - standH;
  // Tiered seating block.
  ctx.fillStyle = '#ced4da';
  ctx.beginPath();
  ctx.moveTo(x - standW / 2, baseY);
  ctx.lineTo(x - standW * 0.38, topY + standH * 0.3);
  ctx.lineTo(x + standW * 0.38, topY + standH * 0.3);
  ctx.lineTo(x + standW / 2, baseY);
  ctx.closePath(); ctx.fill();
  // Crowd dots in tiers.
  const colors = ['#ff4757', '#ffa502', '#2ed573', '#1e90ff', '#a55eea', '#ffd93b', '#ffffff', '#ff6b81'];
  const rows = 6;
  for (let r = 0; r < rows; r++) {
    const t = r / rows;
    const rowY = baseY - standH * (0.12 + t * 0.52);
    const halfW = standW * (0.48 - t * 0.09);
    const dots = 22;
    for (let i = 0; i < dots; i++) {
      const bounce = Math.abs(Math.sin(animTime * 4.5 + seed * 40 + i * 0.9 + r * 2)) * w * 0.02;
      ctx.fillStyle = colors[Math.floor(seeded(seed, r * 31 + i) * colors.length)];
      ctx.beginPath();
      ctx.arc(x - halfW + (i / (dots - 1)) * halfW * 2, rowY - bounce, Math.max(1, w * 0.035), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Roof on pillars + title board.
  ctx.strokeStyle = '#495057';
  ctx.lineWidth = Math.max(1.4, w * 0.05);
  for (const px of [-0.36, 0, 0.36]) {
    ctx.beginPath();
    ctx.moveTo(x + standW * px, topY + standH * 0.34);
    ctx.lineTo(x + standW * px, topY + standH * 0.08);
    ctx.stroke();
  }
  ctx.fillStyle = '#e63946';
  ctx.beginPath();
  ctx.moveTo(x - standW * 0.52, topY + standH * 0.14);
  ctx.lineTo(x - standW * 0.4, topY - standH * 0.06);
  ctx.lineTo(x + standW * 0.4, topY - standH * 0.06);
  ctx.lineTo(x + standW * 0.52, topY + standH * 0.14);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x - standW * 0.52, topY + standH * 0.14, standW * 1.04, Math.max(1.5, w * 0.045));
  if (w > 30) {
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.max(9, w * 0.17)}px "Arial Black", Arial, sans-serif`;
    ctx.fillText('SUNBEAM', x, topY + standH * 0.045);
  }
  // Flags along the roof.
  for (let i = 0; i < 5; i++) {
    const fx = x - standW * 0.4 + i * standW * 0.2;
    drawFlagPole(ctx, fx, topY - standH * 0.05, w * 0.22, seed + i * 0.37, animTime);
  }
}

const SCENERY_DRAWERS = {
  palm: (ctx, x, y, w, s, t) => drawPalmTree(ctx, x, y, w, s, t),
  tree: (ctx, x, y, w, s) => drawLeafyTree(ctx, x, y, w, s),
  pine: (ctx, x, y, w, s) => drawPineTree(ctx, x, y, w, s),
  billboard: (ctx, x, y, w, s, t, sprite) => drawBillboard(ctx, x, y, w, s, sprite.text),
  flag: (ctx, x, y, w, s, t) => drawFlagPole(ctx, x, y, w, s, t),
  banner: (ctx, x, y, w, s) => drawBanner(ctx, x, y, w, s),
  lamp: (ctx, x, y, w) => drawLampPost(ctx, x, y, w),
  rock: (ctx, x, y, w, s) => drawRock(ctx, x, y, w, s),
  flower: (ctx, x, y, w, s) => drawFlowerBed(ctx, x, y, w, s),
  crowd: (ctx, x, y, w, s, t) => drawCrowd(ctx, x, y, w, s, t),
  grandstand: (ctx, x, y, w, s, t) => drawGrandstand(ctx, x, y, w, s, t),
};

const SCENERY_WORLD_WIDTH = {
  palm: 780, tree: 900, pine: 760, billboard: 860, flag: 470, banner: 560,
  lamp: 440, rock: 640, flower: 720, crowd: 1150, grandstand: 980,
};

/** Start/finish gantry spanning the road: pillars, truss, banner, lights. */
function drawGantry(ctx, seg, animTime, lightsState) {
  const p = seg.p1.screen;
  const roadHalf = p.w;
  const pillarW = Math.max(3, roadHalf * 0.09);
  const beamY = p.y - roadHalf * 0.47;
  const leftX = p.x - roadHalf * 1.22;
  const rightX = p.x + roadHalf * 1.22;
  // Pillars with red/white stripes.
  for (const px of [leftX, rightX]) {
    const stripes = 7;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 ? '#f8f9fa' : '#e63946';
      const sy = p.y - ((p.y - beamY) / stripes) * (i + 1);
      ctx.fillRect(px - pillarW / 2, sy, pillarW, (p.y - beamY) / stripes + 1);
    }
    ctx.fillStyle = '#343a40';
    ctx.fillRect(px - pillarW * 0.9, p.y - pillarW * 0.35, pillarW * 1.8, pillarW * 0.35);
  }
  // Truss beam.
  const beamH = Math.max(5, roadHalf * 0.15);
  ctx.fillStyle = '#212529';
  ctx.fillRect(leftX - pillarW, beamY - beamH, rightX - leftX + pillarW * 2, beamH);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = Math.max(1, roadHalf * 0.02);
  const cells = 14;
  for (let i = 0; i < cells; i++) {
    const cx = leftX + ((rightX - leftX) / cells) * i;
    ctx.beginPath();
    ctx.moveTo(cx, beamY);
    ctx.lineTo(cx + (rightX - leftX) / cells, beamY - beamH);
    ctx.stroke();
  }
  // Banner board.
  const bannerW = (rightX - leftX) * 0.72;
  const bannerH = Math.max(13, roadHalf * 0.175);
  const bannerX = p.x - bannerW / 2;
  const bannerY = beamY - beamH - bannerH * 0.62;
  const grad = ctx.createLinearGradient(bannerX, bannerY, bannerX, bannerY + bannerH);
  grad.addColorStop(0, '#ff922b'); grad.addColorStop(1, '#e63946');
  ctx.fillStyle = grad;
  roundRectPath(ctx, bannerX, bannerY, bannerW, bannerH, bannerH * 0.22); ctx.fill();
  ctx.lineWidth = Math.max(1.5, roadHalf * 0.025);
  ctx.strokeStyle = '#ffffff';
  roundRectPath(ctx, bannerX, bannerY, bannerW, bannerH, bannerH * 0.22); ctx.stroke();
  if (bannerW > 90) {
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    let fontSize = bannerH * 0.52;
    ctx.font = `900 ${fontSize}px "Arial Black", Arial, sans-serif`;
    const label = '☀ SUNBEAM KART GP ☀';
    const tw = ctx.measureText(label).width;
    if (tw > bannerW * 0.94) {
      fontSize *= (bannerW * 0.94) / tw;
      ctx.font = `900 ${fontSize}px "Arial Black", Arial, sans-serif`;
    }
    ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowOffsetY = 2;
    ctx.fillText(label, p.x, bannerY + bannerH * 0.54);
    ctx.shadowOffsetY = 0;
  }
  // Checkered flags on top corners.
  for (const fx of [leftX, rightX]) {
    drawCheckeredFlag(ctx, fx, beamY - beamH, roadHalf * 0.3, animTime);
  }
  // Start lights hanging under the beam.
  if (lightsState) {
    const lightR = Math.max(2.5, roadHalf * 0.055);
    const housingW = lightR * 7.6;
    ctx.fillStyle = '#212529';
    roundRectPath(ctx, p.x - housingW / 2, beamY + 2, housingW, lightR * 2.7, lightR); ctx.fill();
    for (let i = 0; i < 3; i++) {
      const lit = lightsState === 'go' ? i === 2 : i < lightsState;
      ctx.fillStyle = lightsState === 'go' ? (lit ? '#2ed573' : '#14532d') : (lit ? '#ff4757' : '#5c1a1a');
      ctx.beginPath();
      ctx.arc(p.x + (i - 1) * lightR * 2.4, beamY + 2 + lightR * 1.35, lightR, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawCheckeredFlag(ctx, x, y, w, animTime) {
  const poleH = w * 1.15;
  ctx.strokeStyle = '#dee2e6';
  ctx.lineWidth = Math.max(1.2, w * 0.05);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - poleH); ctx.stroke();
  const cols = 5; const rows = 3;
  const fw = w * 0.95; const fh = w * 0.55;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wave = Math.sin(animTime * 7 + c * 0.9) * w * 0.03 * (c / cols);
      ctx.fillStyle = (r + c) % 2 ? '#212529' : '#f8f9fa';
      ctx.fillRect(x + (fw / cols) * c, y - poleH + (fh / rows) * r + wave, fw / cols + 1, fh / rows + 1);
    }
  }
}

// ---------------------------------------------------------------------------
// Pickups: item boxes, coins, banana peels
// ---------------------------------------------------------------------------

function drawItemBox(ctx, x, y, w, animTime, seed) {
  const bob = Math.sin(animTime * 3.2 + seed) * w * 0.1;
  const cy = y - w * 0.72 + bob;
  const size = w * 0.92;
  // Glow + shadow.
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.ellipse(x, y, size * 0.42, size * 0.13, 0, 0, Math.PI * 2); ctx.fill();
  const glow = ctx.createRadialGradient(x, cy, size * 0.2, x, cy, size * 1.15);
  glow.addColorStop(0, 'rgba(255,217,59,0.5)');
  glow.addColorStop(1, 'rgba(255,217,59,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x - size * 1.15, cy - size * 1.15, size * 2.3, size * 2.3);
  // Cube: front face + top + side for a chunky 3D read.
  const d = size * 0.22;
  ctx.fillStyle = '#ffd93b';
  ctx.beginPath();
  ctx.moveTo(x - size / 2, cy - size / 2);
  ctx.lineTo(x - size / 2 + d, cy - size / 2 - d);
  ctx.lineTo(x + size / 2 + d, cy - size / 2 - d);
  ctx.lineTo(x + size / 2, cy - size / 2);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#f08c00';
  ctx.beginPath();
  ctx.moveTo(x + size / 2, cy - size / 2);
  ctx.lineTo(x + size / 2 + d, cy - size / 2 - d);
  ctx.lineTo(x + size / 2 + d, cy + size / 2 - d);
  ctx.lineTo(x + size / 2, cy + size / 2);
  ctx.closePath(); ctx.fill();
  const face = ctx.createLinearGradient(x, cy - size / 2, x, cy + size / 2);
  face.addColorStop(0, '#ffe066'); face.addColorStop(1, '#fab005');
  ctx.fillStyle = face;
  roundRectPath(ctx, x - size / 2, cy - size / 2, size, size, size * 0.14); ctx.fill();
  ctx.lineWidth = Math.max(1.4, size * 0.05);
  ctx.strokeStyle = '#ffffff';
  roundRectPath(ctx, x - size / 2, cy - size / 2, size, size, size * 0.14); ctx.stroke();
  // Rainbow shimmer stripe.
  ctx.save();
  roundRectPath(ctx, x - size / 2, cy - size / 2, size, size, size * 0.14); ctx.clip();
  const hues = ['#ff4757', '#ffa502', '#2ed573', '#1e90ff', '#a55eea'];
  hues.forEach((c, i) => {
    ctx.fillStyle = c;
    ctx.globalAlpha = 0.75;
    ctx.fillRect(x - size / 2, cy + size * (0.18 + i * 0.07), size, size * 0.07);
  });
  ctx.globalAlpha = 1;
  ctx.restore();
  if (size > 17) {
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `900 ${size * 0.58}px "Arial Black", Arial, sans-serif`;
    ctx.shadowColor = 'rgba(160,90,0,0.65)'; ctx.shadowOffsetY = Math.max(1, size * 0.04);
    ctx.fillText('?', x, cy - size * 0.08);
    ctx.shadowOffsetY = 0;
  }
}

function drawCoin(ctx, x, y, w, animTime, seed) {
  const bob = Math.sin(animTime * 4 + seed) * w * 0.07;
  const cy = y - w * 0.55 + bob;
  const squash = Math.abs(Math.cos(animTime * 3.4 + seed));
  const rx = Math.max(1.5, w * 0.34 * (0.25 + squash * 0.75));
  const ry = w * 0.42;
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath(); ctx.ellipse(x, y, w * 0.3, w * 0.09, 0, 0, Math.PI * 2); ctx.fill();
  const grad = ctx.createLinearGradient(x - rx, cy - ry, x + rx, cy + ry);
  grad.addColorStop(0, '#ffe066'); grad.addColorStop(0.5, '#ffd93b'); grad.addColorStop(1, '#f08c00');
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.ellipse(x, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = Math.max(1, w * 0.045);
  ctx.strokeStyle = '#e67700';
  ctx.beginPath(); ctx.ellipse(x, cy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
  if (rx > w * 0.16) {
    ctx.strokeStyle = 'rgba(230,119,0,0.8)';
    ctx.beginPath(); ctx.ellipse(x, cy, rx * 0.66, ry * 0.66, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#e67700';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `900 ${ry * 0.95}px "Arial Black", Arial, sans-serif`;
    ctx.fillText('★', x, cy + ry * 0.05);
  }
}

function drawBananaPeel(ctx, x, y, w) {
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.beginPath(); ctx.ellipse(x, y, w * 0.42, w * 0.12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.lineCap = 'round';
  for (let i = -1; i <= 1; i++) {
    ctx.strokeStyle = i === 0 ? '#ffe066' : '#ffd93b';
    ctx.lineWidth = Math.max(1.6, w * 0.13);
    ctx.beginPath();
    ctx.moveTo(x, y - w * 0.06);
    ctx.quadraticCurveTo(x + i * w * 0.3, y - w * 0.42, x + i * w * 0.46, y - w * 0.16);
    ctx.stroke();
  }
  ctx.fillStyle = '#8a5a33';
  ctx.fillRect(x - w * 0.045, y - w * 0.3, w * 0.09, w * 0.22);
}

// ---------------------------------------------------------------------------
// The kart sprite: rear three-quarter view, painted in layers.
// (x, y) = ground contact centre, w = kart width on screen.
// ---------------------------------------------------------------------------

export function drawKart(ctx, x, y, w, look, opts = {}) {
  const {
    steer = 0, drift = 0, boost = false, shield = false, spin = 0,
    name = null, number = null, animTime = 0, bounce = 0, isPlayer = false,
  } = opts;
  const h = w * 0.78;
  const bobY = Math.sin(animTime * 18 + bounce) * w * 0.008;

  // Ground shadow (stays flat while the kart leans).
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(x, y - w * 0.015, w * 0.52, w * 0.1, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(x, y + bobY);
  ctx.rotate(drift * 0.32 + steer * 0.045 + spin);

  // Exhaust flames first, behind everything.
  if (boost) drawExhaustFlames(ctx, w, animTime, bounce);

  // Front wheels (smaller, higher, turned by steering).
  drawWheel(ctx, -w * 0.4 + steer * w * 0.03, -h * 0.3, w * 0.15, h * 0.3, steer);
  drawWheel(ctx, w * 0.4 + steer * w * 0.03, -h * 0.3, w * 0.15, h * 0.3, steer);

  // Nose cone peeking ahead of the driver.
  ctx.fillStyle = look.body;
  ctx.beginPath();
  ctx.moveTo(-w * 0.17, -h * 0.52);
  ctx.quadraticCurveTo(0, -h * 0.78, w * 0.17, -h * 0.52);
  ctx.lineTo(w * 0.13, -h * 0.42);
  ctx.lineTo(-w * 0.13, -h * 0.42);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = look.accent;
  ctx.beginPath();
  ctx.moveTo(-w * 0.05, -h * 0.74);
  ctx.quadraticCurveTo(0, -h * 0.79, w * 0.05, -h * 0.74);
  ctx.lineTo(w * 0.04, -h * 0.5);
  ctx.lineTo(-w * 0.04, -h * 0.5);
  ctx.closePath(); ctx.fill();

  // Side pods.
  for (const side of [-1, 1]) {
    const podGrad = ctx.createLinearGradient(side * w * 0.2, 0, side * w * 0.48, 0);
    podGrad.addColorStop(0, look.body);
    podGrad.addColorStop(1, shade(look.body, -38));
    ctx.fillStyle = podGrad;
    roundRectPath(ctx, side > 0 ? w * 0.18 : -w * 0.47, -h * 0.42, w * 0.29, h * 0.3, w * 0.07);
    ctx.fill();
    ctx.fillStyle = look.accent;
    roundRectPath(ctx, side > 0 ? w * 0.2 : -w * 0.45, -h * 0.42, w * 0.25, h * 0.09, w * 0.04);
    ctx.fill();
  }

  // Main rear bodywork.
  const bodyGrad = ctx.createLinearGradient(0, -h * 0.55, 0, -h * 0.05);
  bodyGrad.addColorStop(0, shade(look.body, 26));
  bodyGrad.addColorStop(0.55, look.body);
  bodyGrad.addColorStop(1, shade(look.body, -42));
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.moveTo(-w * 0.36, -h * 0.1);
  ctx.quadraticCurveTo(-w * 0.4, -h * 0.48, -w * 0.24, -h * 0.56);
  ctx.lineTo(w * 0.24, -h * 0.56);
  ctx.quadraticCurveTo(w * 0.4, -h * 0.48, w * 0.36, -h * 0.1);
  ctx.quadraticCurveTo(0, h * 0.015, -w * 0.36, -h * 0.1);
  ctx.closePath(); ctx.fill();
  // Racing stripe down the back.
  ctx.fillStyle = look.accent;
  ctx.beginPath();
  ctx.moveTo(-w * 0.07, -h * 0.56);
  ctx.lineTo(w * 0.07, -h * 0.56);
  ctx.lineTo(w * 0.1, -h * 0.08);
  ctx.lineTo(-w * 0.1, -h * 0.08);
  ctx.closePath(); ctx.fill();

  // Rear wheels — big and chunky, in front of the bodywork edges.
  drawWheel(ctx, -w * 0.42, -h * 0.02, w * 0.21, h * 0.42, 0, look.accent);
  drawWheel(ctx, w * 0.42, -h * 0.02, w * 0.21, h * 0.42, 0, look.accent);

  // Exhaust pipes.
  for (const side of [-1, 1]) {
    ctx.fillStyle = '#495057';
    roundRectPath(ctx, side * w * 0.16 - w * 0.045, -h * 0.17, w * 0.09, h * 0.13, w * 0.03);
    ctx.fill();
    ctx.fillStyle = '#212529';
    ctx.beginPath();
    ctx.ellipse(side * w * 0.16, -h * 0.055, w * 0.038, h * 0.045, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Number plate.
  if (number !== null && w > 44) {
    ctx.fillStyle = '#f8f9fa';
    ctx.beginPath(); ctx.arc(0, -h * 0.3, w * 0.115, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = Math.max(1.2, w * 0.018);
    ctx.strokeStyle = '#212529';
    ctx.beginPath(); ctx.arc(0, -h * 0.3, w * 0.115, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#212529';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `900 ${w * 0.15}px "Arial Black", Arial, sans-serif`;
    ctx.fillText(String(number), 0, -h * 0.295);
  }

  // Seat back.
  ctx.fillStyle = '#2f3542';
  roundRectPath(ctx, -w * 0.19, -h * 0.72, w * 0.38, h * 0.3, w * 0.08);
  ctx.fill();
  ctx.fillStyle = look.accent;
  roundRectPath(ctx, -w * 0.19, -h * 0.72, w * 0.38, h * 0.07, w * 0.035);
  ctx.fill();

  // Driver torso + arms reaching to the wheel.
  ctx.fillStyle = look.suit;
  ctx.beginPath();
  ctx.moveTo(-w * 0.16, -h * 0.52);
  ctx.quadraticCurveTo(-w * 0.17, -h * 0.8, -w * 0.09, -h * 0.86);
  ctx.lineTo(w * 0.09, -h * 0.86);
  ctx.quadraticCurveTo(w * 0.17, -h * 0.8, w * 0.16, -h * 0.52);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = look.suit;
  ctx.lineCap = 'round';
  ctx.lineWidth = Math.max(2, w * 0.075);
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(side * w * 0.14, -h * 0.8);
    ctx.quadraticCurveTo(side * w * 0.24, -h * 0.72, side * w * 0.13 + steer * w * 0.04, -h * 0.64);
    ctx.stroke();
    // Gloves.
    ctx.fillStyle = look.accent;
    ctx.beginPath();
    ctx.arc(side * w * 0.13 + steer * w * 0.04, -h * 0.64, Math.max(1.6, w * 0.045), 0, Math.PI * 2);
    ctx.fill();
  }
  // Steering wheel.
  ctx.strokeStyle = '#495057';
  ctx.lineWidth = Math.max(1.4, w * 0.028);
  ctx.beginPath();
  ctx.ellipse(steer * w * 0.04, -h * 0.68, w * 0.105, h * 0.055, steer * 0.35, 0, Math.PI * 2);
  ctx.stroke();

  // Helmet: shell, centre stripe, rear vent, little spoiler lip.
  const helmetR = w * 0.165;
  const helmetY = -h * 0.99;
  const helmetGrad = ctx.createRadialGradient(-helmetR * 0.35, helmetY - helmetR * 0.4, helmetR * 0.2,
    0, helmetY, helmetR * 1.25);
  helmetGrad.addColorStop(0, shade(look.helmet, 34));
  helmetGrad.addColorStop(1, shade(look.helmet, -30));
  ctx.fillStyle = helmetGrad;
  ctx.beginPath(); ctx.arc(0, helmetY, helmetR, 0, Math.PI * 2); ctx.fill();
  ctx.save();
  ctx.beginPath(); ctx.arc(0, helmetY, helmetR, 0, Math.PI * 2); ctx.clip();
  ctx.fillStyle = look.accent;
  ctx.fillRect(-helmetR * 0.3, helmetY - helmetR, helmetR * 0.6, helmetR * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.beginPath();
  ctx.ellipse(-helmetR * 0.42, helmetY - helmetR * 0.45, helmetR * 0.34, helmetR * 0.2, -0.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#212529';
  roundRectPath(ctx, -helmetR * 0.55, helmetY + helmetR * 0.52, helmetR * 1.1, helmetR * 0.3, helmetR * 0.14);
  ctx.fill();

  // Rear wing on struts, above the seat.
  ctx.fillStyle = '#2f3542';
  ctx.fillRect(-w * 0.2, -h * 0.72, w * 0.045, h * 0.14);
  ctx.fillRect(w * 0.155, -h * 0.72, w * 0.045, h * 0.14);
  const wingGrad = ctx.createLinearGradient(0, -h * 0.82, 0, -h * 0.71);
  wingGrad.addColorStop(0, shade(look.body, 30));
  wingGrad.addColorStop(1, shade(look.body, -25));
  ctx.fillStyle = wingGrad;
  roundRectPath(ctx, -w * 0.36, -h * 0.82, w * 0.72, h * 0.105, w * 0.04);
  ctx.fill();
  ctx.fillStyle = look.accent;
  roundRectPath(ctx, -w * 0.36, -h * 0.82, w * 0.72, h * 0.04, w * 0.02);
  ctx.fill();
  for (const side of [-1, 1]) {
    ctx.fillStyle = shade(look.body, -18);
    roundRectPath(ctx, side * w * 0.36 - (side > 0 ? w * 0.035 : 0), -h * 0.87, w * 0.035, h * 0.19, w * 0.015);
    ctx.fill();
  }

  ctx.restore();

  // Bubble shield wraps the whole kart.
  if (shield) {
    const r = w * 0.56;
    const cy = y - h * 0.48;
    const bubble = ctx.createRadialGradient(x - r * 0.35, cy - r * 0.4, r * 0.15, x, cy, r);
    bubble.addColorStop(0, 'rgba(180,240,255,0.10)');
    bubble.addColorStop(0.8, 'rgba(120,210,255,0.16)');
    bubble.addColorStop(1, 'rgba(120,210,255,0.42)');
    ctx.fillStyle = bubble;
    ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = Math.max(1.4, w * 0.016);
    ctx.strokeStyle = 'rgba(190,240,255,0.85)';
    ctx.beginPath(); ctx.arc(x, cy, r, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = Math.max(1.4, w * 0.022);
    ctx.beginPath(); ctx.arc(x, cy, r * 0.86, Math.PI * 1.05, Math.PI * 1.45); ctx.stroke();
  }

  // Rival name label.
  if (name && !isPlayer && w > 52) {
    const labelY = y - h * 1.22;
    ctx.font = `800 ${clamp(w * 0.115, 10, 17)}px Arial, sans-serif`;
    const tw = ctx.measureText(name).width;
    ctx.fillStyle = 'rgba(20,24,32,0.72)';
    roundRectPath(ctx, x - tw / 2 - 7, labelY - 10, tw + 14, 19, 9);
    ctx.fill();
    ctx.fillStyle = look.accent;
    ctx.beginPath(); ctx.arc(x - tw / 2 - 1, labelY - 0.5, 3, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(name, x - tw / 2 + 5, labelY);
  }
}

function drawWheel(ctx, cx, bottomY, w, h, steer = 0, hubColor = '#ced4da') {
  const x = cx - w / 2;
  const y = bottomY - h;
  ctx.fillStyle = '#17191d';
  roundRectPath(ctx, x, y, w, h, w * 0.34);
  ctx.fill();
  // Tread shading + sidewall.
  ctx.fillStyle = 'rgba(255,255,255,0.13)';
  roundRectPath(ctx, x + w * 0.1, y + h * 0.06, w * 0.3, h * 0.88, w * 0.14);
  ctx.fill();
  ctx.fillStyle = '#2b2f36';
  ctx.beginPath();
  ctx.ellipse(cx + steer * w * 0.12, bottomY - h * 0.42, w * 0.3, h * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = hubColor;
  ctx.beginPath();
  ctx.ellipse(cx + steer * w * 0.12, bottomY - h * 0.42, w * 0.17, h * 0.17, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#495057';
  ctx.beginPath();
  ctx.ellipse(cx + steer * w * 0.12, bottomY - h * 0.42, w * 0.07, h * 0.07, 0, 0, Math.PI * 2);
  ctx.fill();
}

function drawExhaustFlames(ctx, w, animTime, seed) {
  const h = w * 0.78;
  for (const side of [-1, 1]) {
    const flicker = 0.75 + Math.sin(animTime * 42 + seed * 7 + side * 2.4) * 0.3
      + Math.sin(animTime * 67 + side) * 0.14;
    // Short, wide, outward-splayed jets: the whole flame stays in frame
    // above the progress bar instead of spearing off the bottom edge.
    const len = w * 0.2 * flicker;
    const baseX = side * w * 0.19;
    const baseY = -h * 0.04;
    const tipX = baseX + side * w * 0.09;
    const layers = [
      ['rgba(255,110,40,0.85)', 1],
      ['rgba(255,170,40,0.9)', 0.68],
      ['rgba(255,230,140,0.95)', 0.4],
    ];
    for (const [color, scale] of layers) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(baseX - w * 0.11 * scale, baseY);
      ctx.quadraticCurveTo(baseX - w * 0.03, baseY + len * 0.55 * scale,
        baseX + (tipX - baseX) * scale, baseY + len * scale);
      ctx.quadraticCurveTo(baseX + w * 0.04, baseY + len * 0.55 * scale, baseX + w * 0.11 * scale, baseY);
      ctx.closePath(); ctx.fill();
    }
  }
}

/** Lighten/darken a #rrggbb colour by amount (-255..255). */
export function shade(hex, amount) {
  const num = parseInt(hex.slice(1), 16);
  const r = clamp((num >> 16) + amount, 0, 255);
  const g = clamp(((num >> 8) & 0xff) + amount, 0, 255);
  const b = clamp((num & 0xff) + amount, 0, 255);
  return `rgb(${r},${g},${b})`;
}

// ---------------------------------------------------------------------------
// Particles (screen space): smoke, sparks, confetti, sparkles, speed lines
// ---------------------------------------------------------------------------

export function drawParticles(ctx, particles) {
  for (const p of particles) {
    const lifeT = clamp(p.life / p.maxLife, 0, 1);
    if (p.kind === 'smoke') {
      ctx.fillStyle = `rgba(235,238,242,${0.42 * lifeT})`;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.6 - lifeT * 0.6), 0, Math.PI * 2); ctx.fill();
    } else if (p.kind === 'spark') {
      ctx.strokeStyle = `rgba(255,${180 + Math.floor(lifeT * 60)},60,${lifeT})`;
      ctx.lineWidth = Math.max(1, p.size * 0.16);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x - p.vx * 0.035, p.y - p.vy * 0.035);
      ctx.stroke();
    } else if (p.kind === 'confetti') {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rotation || 0);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = clamp(lifeT * 1.6, 0, 1);
      ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
      ctx.restore();
      ctx.globalAlpha = 1;
    } else if (p.kind === 'sparkle') {
      const s = p.size * (0.5 + lifeT);
      ctx.fillStyle = `rgba(255,240,170,${lifeT})`;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y - s);
      ctx.lineTo(p.x + s * 0.28, p.y - s * 0.28);
      ctx.lineTo(p.x + s, p.y);
      ctx.lineTo(p.x + s * 0.28, p.y + s * 0.28);
      ctx.lineTo(p.x, p.y + s);
      ctx.lineTo(p.x - s * 0.28, p.y + s * 0.28);
      ctx.lineTo(p.x - s, p.y);
      ctx.lineTo(p.x - s * 0.28, p.y - s * 0.28);
      ctx.closePath(); ctx.fill();
    } else if (p.kind === 'ring') {
      ctx.strokeStyle = `rgba(255,217,59,${lifeT * 0.8})`;
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * (1.8 - lifeT), 0, Math.PI * 2); ctx.stroke();
    }
  }
}

export function drawSpeedLines(ctx, W, H, intensity, animTime) {
  if (intensity <= 0.02) return;
  ctx.strokeStyle = `rgba(255,255,255,${0.5 * intensity})`;
  ctx.lineCap = 'round';
  const cx = W / 2; const cy = H * 0.52;
  for (let i = 0; i < 26; i++) {
    const ang = seeded(i, 99) * Math.PI * 2;
    const phase = (animTime * (1.6 + seeded(i, 7)) + seeded(i, 3)) % 1;
    const r0 = (0.32 + phase * 0.75) * Math.max(W, H) * 0.62;
    const r1 = r0 + 26 + phase * 90 * intensity;
    ctx.lineWidth = 1.5 + phase * 2.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0 * 0.62);
    ctx.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1 * 0.62);
    ctx.stroke();
  }
}

// ---------------------------------------------------------------------------
// Whole-scene render
// ---------------------------------------------------------------------------

/**
 * Draw one frame.
 * view: { W, H, track, racers, player, cameraZ, playerX, animTime,
 *         skyShift, hillShift, itemBoxes, coins, bananas, particles,
 *         shakeX, shakeY, lightsState, hidePlayer }
 */
export function renderScene(ctx, view) {
  const { W, H, track, player, animTime } = view;
  const segments = track.segments;
  const baseSegment = segments[Math.floor(wrapDistance(view.cameraZ, track.trackLength) / SEGMENT_LENGTH) % segments.length];
  const basePercent = (wrapDistance(view.cameraZ, track.trackLength) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  const playerSegment = segments[Math.floor(wrapDistance(player.z, track.trackLength) / SEGMENT_LENGTH) % segments.length];
  const playerPercent = (wrapDistance(player.z, track.trackLength) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
  const playerY = lerp(playerSegment.p1.world.y, playerSegment.p2.world.y, playerPercent);

  ctx.save();
  if (view.shakeX || view.shakeY) ctx.translate(view.shakeX || 0, view.shakeY || 0);

  drawSky(ctx, W, H, view.skyShift || 0, view.hillShift || 0, animTime);
  // Base grass below the horizon (segment strips paint over it).
  ctx.fillStyle = PALETTE.grassB;
  ctx.fillRect(0, H * 0.44, W, H * 0.56);

  // Project the visible stretch of road.
  let maxY = H;
  let x = 0;
  let dx = -(baseSegment.curve * basePercent);
  for (let n = 0; n < DRAW_DISTANCE; n++) {
    const seg = segments[(baseSegment.index + n) % segments.length];
    seg.looped = seg.index < baseSegment.index;
    seg.fog = Math.pow(n / DRAW_DISTANCE, 2) * FOG_DENSITY;
    seg.clip = maxY;
    const camZ = view.cameraZ - (seg.looped ? track.trackLength : 0);
    projectPoint(seg.p1, view.playerX * ROAD_WIDTH - x, playerY + CAMERA_HEIGHT, camZ, W, H);
    projectPoint(seg.p2, view.playerX * ROAD_WIDTH - x - dx, playerY + CAMERA_HEIGHT, camZ, W, H);
    x += dx;
    dx += seg.curve;
    seg.visible = !(seg.p1.camera.z <= CAMERA_DEPTH
      || seg.p2.screen.y >= seg.p1.screen.y
      || seg.p2.screen.y >= maxY);
    if (seg.visible) {
      drawRoadSegment(ctx, W, seg);
      maxY = seg.p1.screen.y;
    }
  }

  // Bucket pickups and rival karts by segment for back-to-front painting.
  const boxesBySegment = bucketBySegment(view.itemBoxes || [], (b) => b.active);
  const coinsBySegment = bucketBySegment(view.coins || [], (c) => !c.taken);
  const bananasBySegment = bucketBySegment(view.bananas || [], (b) => b.active,
    (b) => Math.floor(wrapDistance(b.z, track.trackLength) / SEGMENT_LENGTH));
  const kartsBySegment = new Map();
  for (const racer of view.racers) {
    if (racer.isPlayer) continue;
    const segIndex = Math.floor(wrapDistance(racer.z, track.trackLength) / SEGMENT_LENGTH) % segments.length;
    if (!kartsBySegment.has(segIndex)) kartsBySegment.set(segIndex, []);
    kartsBySegment.get(segIndex).push(racer);
  }

  for (let n = DRAW_DISTANCE - 1; n >= 0; n--) {
    const seg = segments[(baseSegment.index + n) % segments.length];
    if (!seg.visible && n > 2) continue;
    const scale = seg.p1.screen.scale;
    const spriteScale = (worldW) => (scale * worldW * W) / 2;
    const destX = (offset) => seg.p1.screen.x + (scale * offset * ROAD_WIDTH * W) / 2;
    const destY = seg.p1.screen.y;

    // Roadside scenery.
    for (const sprite of seg.sprites) {
      const w = spriteScale(SCENERY_WORLD_WIDTH[sprite.kind] || 900) * (sprite.scale || 1);
      if (w < 2) continue;
      const sx = destX(sprite.offset);
      if (sx < -w * 2.2 || sx > W + w * 2.2) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, W, seg.clip);
      ctx.clip();
      SCENERY_DRAWERS[sprite.kind](ctx, sx, destY, w, sprite.seed, animTime, sprite);
      ctx.restore();
    }

    if (seg.gantry) drawGantry(ctx, seg, animTime, view.lightsState);

    // Pickups on the asphalt.
    for (const box of boxesBySegment.get(seg.index) || []) {
      const w = spriteScale(520);
      if (w > 3) drawItemBox(ctx, destX(box.offset), destY, w, animTime, box.bobSeed);
    }
    for (const coin of coinsBySegment.get(seg.index) || []) {
      const w = spriteScale(300);
      if (w > 3) drawCoin(ctx, destX(coin.offset), destY, w, animTime, coin.spinSeed);
    }
    for (const banana of bananasBySegment.get(seg.index) || []) {
      const w = spriteScale(360);
      if (w > 3) drawBananaPeel(ctx, destX(banana.offset), destY, w);
    }

    // Rival karts, interpolated within their segment.
    for (const racer of kartsBySegment.get(seg.index) || []) {
      const percent = (wrapDistance(racer.z, track.trackLength) % SEGMENT_LENGTH) / SEGMENT_LENGTH;
      const kartScale = lerp(seg.p1.screen.scale, seg.p2.screen.scale, percent);
      const kartX = lerp(seg.p1.screen.x, seg.p2.screen.x, percent)
        + (kartScale * racer.offset * ROAD_WIDTH * W) / 2;
      const kartY = lerp(seg.p1.screen.y, seg.p2.screen.y, percent);
      const kartW = (kartScale * 620 * W) / 2;
      if (kartW < 4 || kartY < -40 || kartY > H + 60) continue;
      // A rival behind the camera has a wrapped relative z near trackLength;
      // anything beyond the draw window is not really in front of us.
      const relZ = wrapDistance(racer.z - view.cameraZ, track.trackLength);
      if (relZ > DRAW_DISTANCE * SEGMENT_LENGTH) continue;
      drawKart(ctx, kartX, kartY, kartW, racer.look, {
        steer: racer.steerVis,
        drift: racer.driftAngle,
        boost: racer.boostTimer > 0,
        shield: racer.shieldTimer > 0,
        spin: racer.spinTimer > 0 ? Math.sin(animTime * 20 + racer.index) * 0.7 : 0,
        name: racer.name,
        number: racer.index + 1,
        animTime,
        bounce: racer.bouncePhase,
      });
    }

    // Distance fog over this slice.
    if (seg.fog > 0.04 && seg.visible) {
      ctx.fillStyle = `rgba(${PALETTE.fog},${clamp(seg.fog * 0.16, 0, 0.72)})`;
      ctx.fillRect(0, seg.p2.screen.y, W, seg.p1.screen.y - seg.p2.screen.y + 1);
    }
  }

  ctx.restore();

  // Player kart, big at the bottom centre, leaning with the steering.
  if (!view.hidePlayer) {
    const speedBounce = view.playerBounce || 0;
    // Boosting pulls the camera back a touch: kart a little smaller and
    // higher, so wheels + exhaust flames read fully inside the frame.
    const pull = view.playerBoosting ? 0.93 : 1;
    const kartW = clamp(W * 0.19, 140, 300) * pull;
    const kartX = W / 2 + (view.playerScreenLean || 0) * W * 0.035;
    const kartY = H - H * 0.078 - (view.playerBoosting ? H * 0.032 : 0) + speedBounce;
    drawKart(ctx, kartX, kartY, kartW, player.look, {
      steer: player.steerVis,
      drift: player.driftAngle,
      boost: view.playerBoosting,
      shield: player.shieldTimer > 0,
      spin: player.spinTimer > 0 ? Math.sin(animTime * 20) * 0.7 : 0,
      number: 1,
      animTime,
      bounce: 0,
      isPlayer: true,
    });
    view.playerScreenPos = { x: kartX, y: kartY, w: kartW };
  }

  if (view.particles) drawParticles(ctx, view.particles);
  if (view.speedLineIntensity) drawSpeedLines(ctx, W, H, view.speedLineIntensity, animTime);
}

function bucketBySegment(items, keep, segmentOf = (item) => item.segment) {
  const map = new Map();
  for (const item of items) {
    if (!keep(item)) continue;
    const key = segmentOf(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(item);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Title screen + big centre messages (HUD module handles the race HUD)
// ---------------------------------------------------------------------------

export function drawTitleScreen(ctx, W, H, animTime, controlLines) {
  // Soft darkening at top/bottom so the logo pops over the scene.
  const shadeGrad = ctx.createLinearGradient(0, 0, 0, H);
  shadeGrad.addColorStop(0, 'rgba(10,30,60,0.42)');
  shadeGrad.addColorStop(0.4, 'rgba(10,30,60,0)');
  shadeGrad.addColorStop(1, 'rgba(10,30,60,0.35)');
  ctx.fillStyle = shadeGrad;
  ctx.fillRect(0, 0, W, H);

  const cx = W / 2;
  const logoY = H * 0.2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Sun badge behind the wordmark.
  const badgeR = H * 0.105;
  ctx.save();
  ctx.translate(cx, logoY - H * 0.115);
  ctx.rotate(animTime * 0.12);
  ctx.fillStyle = 'rgba(255,217,59,0.9)';
  for (let i = 0; i < 12; i++) {
    ctx.rotate(Math.PI / 6);
    ctx.beginPath();
    ctx.moveTo(badgeR * 0.72, -badgeR * 0.14);
    ctx.lineTo(badgeR * 1.28, 0);
    ctx.lineTo(badgeR * 0.72, badgeR * 0.14);
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  ctx.fillStyle = '#ffd93b';
  ctx.beginPath(); ctx.arc(cx, logoY - H * 0.115, badgeR * 0.78, 0, Math.PI * 2); ctx.fill();
  ctx.font = `${badgeR * 0.95}px Arial`;
  ctx.fillText('🏎️', cx, logoY - H * 0.108);

  const titleSize = clamp(W * 0.072, 40, 104);
  ctx.font = `900 ${titleSize}px "Arial Black", Arial, sans-serif`;
  ctx.lineWidth = titleSize * 0.16;
  ctx.strokeStyle = '#7a2d12';
  ctx.lineJoin = 'round';
  ctx.strokeText('SUNBEAM', cx, logoY + H * 0.02);
  const titleGrad = ctx.createLinearGradient(0, logoY - titleSize * 0.5, 0, logoY + titleSize * 0.6);
  titleGrad.addColorStop(0, '#fff3b0');
  titleGrad.addColorStop(0.55, '#ffd93b');
  titleGrad.addColorStop(1, '#ff922b');
  ctx.fillStyle = titleGrad;
  ctx.fillText('SUNBEAM', cx, logoY + H * 0.02);

  const subSize = titleSize * 0.62;
  ctx.font = `900 ${subSize}px "Arial Black", Arial, sans-serif`;
  ctx.lineWidth = subSize * 0.18;
  ctx.strokeStyle = '#123a5c';
  ctx.strokeText('KART GP', cx, logoY + H * 0.02 + titleSize * 0.78);
  ctx.fillStyle = '#ffffff';
  ctx.fillText('KART GP', cx, logoY + H * 0.02 + titleSize * 0.78);

  ctx.font = `700 ${clamp(H * 0.032, 13, 19)}px Arial, sans-serif`;
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 6;
  ctx.fillText('8 karts · 3 laps · item boxes, banana peels & chili boosts on Palm Beach Circuit',
    cx, logoY + H * 0.02 + titleSize * 1.32);
  ctx.shadowBlur = 0;

  // Pulsing start prompt.
  const pulse = 1 + Math.sin(animTime * 4.2) * 0.035;
  const promptW = clamp(W * 0.34, 280, 470) * pulse;
  const promptH = clamp(H * 0.085, 38, 54);
  const promptY = H * 0.76;
  ctx.fillStyle = '#e63946';
  roundRectPath(ctx, cx - promptW / 2, promptY - promptH / 2, promptW, promptH, promptH / 2);
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#ffffff';
  roundRectPath(ctx, cx - promptW / 2, promptY - promptH / 2, promptW, promptH, promptH / 2);
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = `900 ${promptH * 0.44}px "Arial Black", Arial, sans-serif`;
  ctx.fillText('▶  PRESS ENTER / CLICK TO RACE', cx, promptY + 1);

  // Controls card, lower left.
  if (controlLines && W > 640) {
    const cardW = 330;
    const lineH = 19;
    const cardH = controlLines.length * lineH + 34;
    const cardX = 18;
    const cardY = H - cardH - 16;
    ctx.fillStyle = 'rgba(13,22,38,0.72)';
    roundRectPath(ctx, cardX, cardY, cardW, cardH, 14);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5;
    roundRectPath(ctx, cardX, cardY, cardW, cardH, 14);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffd93b';
    ctx.font = '900 14px "Arial Black", Arial, sans-serif';
    ctx.fillText('HOW TO DRIVE', cardX + 16, cardY + 20);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 13.5px Arial, sans-serif';
    controlLines.forEach((line, i) => {
      ctx.fillText(line, cardX + 16, cardY + 44 + i * lineH);
    });
    ctx.textAlign = 'center';
  }
}

/** Huge outlined centre text, e.g. FINISH 1st! / FINAL LAP! */
export function drawBigMessage(ctx, W, H, text, subText, color = '#ffd93b', scale = 1) {
  const cx = W / 2;
  const cy = H * 0.34;
  const size = clamp(W * 0.062, 36, 92) * scale;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`;
  ctx.lineJoin = 'round';
  ctx.lineWidth = size * 0.18;
  ctx.strokeStyle = 'rgba(18,32,52,0.92)';
  ctx.strokeText(text, cx, cy);
  const grad = ctx.createLinearGradient(0, cy - size * 0.55, 0, cy + size * 0.55);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.45, color);
  grad.addColorStop(1, shade(color.startsWith('#') ? color : '#ffd93b', -46));
  ctx.fillStyle = grad;
  ctx.fillText(text, cx, cy);
  if (subText) {
    const subSize = clamp(H * 0.04, 15, 24);
    ctx.font = `800 ${subSize}px Arial, sans-serif`;
    ctx.lineWidth = subSize * 0.32;
    ctx.strokeStyle = 'rgba(18,32,52,0.9)';
    ctx.strokeText(subText, cx, cy + size * 0.78);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(subText, cx, cy + size * 0.78);
  }
}
