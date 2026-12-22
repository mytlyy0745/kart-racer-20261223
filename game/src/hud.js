// Sunbeam Kart GP — HUD, countdown and results rendering.
// Designed to stay readable shrunk to ~384px wide in a contact sheet:
// huge bold outlined numbers, chunky rounded panels, sunny gradients.
// System fonts only, no assets, no network. Every field is optional —
// missing data defaults gracefully and drawing never throws.

const FONT = '"Arial Black", "Segoe UI", system-ui, -apple-system, Arial, sans-serif';
const SUNNY = '#ffd23f';   // sunbeam yellow
const ORANGE = '#ff7b1c';
const CYAN = '#2ee6ff';
const INK = '#14213d';     // deep navy for panel fills / outlines

// Animation memory: when the banner / countdown value last changed,
// so each new one can pop in with a scale bounce.
let lastMessage = null;
let messageChangedAt = 0;
let lastCountdown = null;
let countdownChangedAt = 0;

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const num = (v, fallback) => (Number.isFinite(v) ? v : fallback);
const clamp01 = (v) => Math.max(0, Math.min(1, num(v, 0)));

// ------------------------------------------------------------ primitives ---
function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

// Translucent navy panel with a sunny top edge and soft drop shadow.
function drawPanel(ctx, x, y, w, h, r, accent = SUNNY) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 6;
  const grad = ctx.createLinearGradient(x, y, x, y + h);
  grad.addColorStop(0, 'rgba(27,42,78,0.88)');
  grad.addColorStop(1, 'rgba(10,18,40,0.88)');
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.stroke();
  // Sunny accent strip along the top.
  ctx.save();
  roundedRectPath(ctx, x, y, w, h, r);
  ctx.clip();
  const strip = ctx.createLinearGradient(x, y, x + w, y);
  strip.addColorStop(0, accent);
  strip.addColorStop(1, ORANGE);
  ctx.fillStyle = strip;
  ctx.fillRect(x, y, w, Math.max(5, h * 0.07));
  ctx.restore();
  ctx.restore();
}

// Bold text with a thick dark outline — the key to small-size readability.
function drawOutlinedText(ctx, text, x, y, size, fill = '#ffffff', align = 'left') {
  ctx.save();
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  ctx.lineWidth = Math.max(4, size * 0.16);
  ctx.strokeStyle = INK;
  ctx.strokeText(text, x, y);
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.restore();
}

function ordinalSuffix(n) {
  const v = Math.abs(Math.round(n)) % 100;
  if (v >= 11 && v <= 13) return 'th';
  return ['th', 'st', 'nd', 'rd'][Math.min(Math.abs(Math.round(n)) % 10, 4)] || 'th';
}

// Seconds -> "1:23.4" (or "--:--.-" when unknown).
function formatRaceTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

// ------------------------------------------------------------------ HUD ----
export function drawHud(ctx, state, W, H) {
  try {
    if (!ctx || !W || !H) return;
    const s = state || {};
    const u = Math.min(W, H) / 540;          // layout unit (540p reference)
    const pad = 18 * u;
    const t = nowMs();

    const lap = Math.max(1, Math.round(num(s.lap, 1)));
    const totalLaps = Math.max(lap, Math.round(num(s.totalLaps, 3)));
    const position = Math.max(1, Math.round(num(s.position, 1)));
    const totalKarts = Math.max(position, Math.round(num(s.totalKarts, 8)));
    const speedKmh = Math.max(0, num(s.speedKmh, 0));
    const boosting = !!s.boosting;

    ctx.save();

    // ---- LAP panel, top-left: "LAP 2/3" huge ----
    const lapW = 252 * u, lapH = 92 * u;
    drawPanel(ctx, pad, pad, lapW, lapH, 20 * u);
    drawOutlinedText(ctx, 'LAP', pad + 22 * u, pad + lapH * 0.52, 40 * u, SUNNY, 'left');
    drawOutlinedText(ctx, `${lap}/${totalLaps}`, pad + lapW - 20 * u, pad + lapH * 0.54, 64 * u, '#ffffff', 'right');
    if (lap === totalLaps && !s.hideFinal) {
      drawOutlinedText(ctx, 'FINAL!', pad + lapW / 2, pad + lapH + 24 * u, 30 * u, ORANGE, 'center');
    }

    // ---- Race time, top-center (hidden on the grid / at the finish, where
    // it would cover the gantry banner and the final time is shown anyway) ----
    if (!s.hideTime) {
      const timeW = 250 * u, timeH = 78 * u;
      const timeX = W / 2 - timeW / 2;
      drawPanel(ctx, timeX, pad, timeW, timeH, 20 * u, CYAN);
      drawOutlinedText(ctx, formatRaceTime(s.raceTime), W / 2, pad + timeH * 0.44, 46 * u, '#ffffff', 'center');
      if (Number.isFinite(s.bestLap) && s.bestLap > 0) {
        drawOutlinedText(ctx, `BEST ${formatRaceTime(s.bestLap)}`, W / 2, pad + timeH * 0.80, 21 * u, CYAN, 'center');
      }
    }

    // ---- Position, top-right: giant "1st" with "/8" ----
    const posW = 240 * u, posH = 118 * u;
    const posX = W - pad - posW;
    const posColor = position === 1 ? SUNNY : position <= 3 ? '#ffb35c' : '#ffffff';
    drawPanel(ctx, posX, pad, posW, posH, 22 * u, posColor);
    drawOutlinedText(ctx, `${position}${ordinalSuffix(position)}`, posX + posW * 0.44, pad + posH * 0.54, 82 * u, posColor, 'center');
    drawOutlinedText(ctx, `/${totalKarts}`, posX + posW - 18 * u, pad + posH * 0.62, 40 * u, 'rgba(255,255,255,0.85)', 'right');

    // ---- Minimap, right side under the position ----
    drawMinimap(ctx, s.minimap, W - pad - 196 * u, pad + posH + 14 * u, 196 * u, 168 * u, u, t);

    // ---- Item slot, bottom-left (pulsing border when holding an item) ----
    drawItemSlot(ctx, s, pad, H - pad - 132 * u, 132 * u, u, t);

    // ---- Speedometer, bottom-right ----
    drawSpeedometer(ctx, speedKmh, boosting, W - pad - 118 * u, H - pad - 118 * u, 118 * u, u, t);

    // ---- Race progress bar, bottom-center (low + slim so the kart's wheels
    // and boost flames stay clear of it) ----
    drawProgressBar(ctx, clamp01(s.progress01), W / 2 - 220 * u, H - 27 * u, 440 * u, 20 * u, u);

    // ---- Center message banner, e.g. "FINAL LAP!" with a pop ----
    if (s.message) drawMessageBanner(ctx, String(s.message), W, H, u, t);

    ctx.restore();
  } catch (_) { /* HUD must never break the race */ }
}

function drawMinimap(ctx, minimap, x, y, w, h, u, t) {
  const points = minimap && Array.isArray(minimap.points) ? minimap.points : [];
  drawPanel(ctx, x, y, w, h, 20 * u, CYAN);
  if (points.length < 2) return;
  const inset = 18 * u;
  const px = (p) => x + inset + clamp01(p && p.x) * (w - inset * 2);
  const py = (p) => y + inset + clamp01(p && p.y) * (h - inset * 2);

  ctx.save();
  // Track outline: thick white casing under a sunny center line.
  for (const [width, color] of [[13 * u, 'rgba(255,255,255,0.9)'], [7 * u, '#3d5a99']]) {
    ctx.beginPath();
    points.forEach((p, i) => (i === 0 ? ctx.moveTo(px(p), py(p)) : ctx.lineTo(px(p), py(p))));
    ctx.closePath();
    ctx.lineWidth = width;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  // Rival dots.
  const rivals = Array.isArray(minimap.rivalIndexes) ? minimap.rivalIndexes : [];
  for (const idx of rivals) {
    const p = points[idx];
    if (!p) continue;
    ctx.beginPath();
    ctx.arc(px(p), py(p), 7 * u, 0, Math.PI * 2);
    ctx.fillStyle = '#ff5252';
    ctx.fill();
    ctx.lineWidth = 2.5 * u;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }
  // Player dot: big, sunny, with a pulsing ring so eyes find it instantly.
  const me = points[minimap.playerIndex];
  if (me) {
    const pulse = 1 + 0.25 * Math.sin(t / 160);
    ctx.beginPath();
    ctx.arc(px(me), py(me), 15 * u * pulse, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,210,63,0.75)';
    ctx.lineWidth = 4 * u;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(px(me), py(me), 10 * u, 0, Math.PI * 2);
    ctx.fillStyle = SUNNY;
    ctx.fill();
    ctx.lineWidth = 3.5 * u;
    ctx.strokeStyle = INK;
    ctx.stroke();
  }
  ctx.restore();
}

function drawItemSlot(ctx, s, x, y, size, u, t) {
  const hasItem = !!(s.item || s.itemIcon);
  ctx.save();
  if (hasItem) { // pulsing sunny glow behind the slot
    const glow = 0.55 + 0.35 * Math.sin(t / 140);
    ctx.shadowColor = `rgba(255,210,63,${glow})`;
    ctx.shadowBlur = 30 * u;
  }
  drawPanel(ctx, x, y, size, size, 24 * u, hasItem ? SUNNY : 'rgba(255,255,255,0.35)');
  ctx.restore();

  ctx.save();
  if (hasItem) {
    const bob = Math.sin(t / 200) * 4 * u;
    drawOutlinedText(ctx, String(s.itemIcon || '🎁'), x + size / 2, y + size * 0.42 + bob, 62 * u, '#ffffff', 'center');
    drawOutlinedText(ctx, String(s.item || 'ITEM').toUpperCase(), x + size / 2, y + size * 0.82, 24 * u, SUNNY, 'center');
  } else {
    drawOutlinedText(ctx, '?', x + size / 2, y + size * 0.46, 58 * u, 'rgba(255,255,255,0.35)', 'center');
    drawOutlinedText(ctx, 'NO ITEM', x + size / 2, y + size * 0.82, 21 * u, 'rgba(255,255,255,0.45)', 'center');
  }
  ctx.restore();
}

function drawSpeedometer(ctx, speedKmh, boosting, cx, cy, radius, u, t) {
  const MAX_KMH = 180;
  const frac = clamp01(speedKmh / MAX_KMH);
  const startA = Math.PI * 0.75;          // 135° (bottom-left)
  const sweep = Math.PI * 1.5;            // 270° of gauge travel

  ctx.save();
  // Backing disc.
  ctx.shadowColor = boosting ? 'rgba(46,230,255,0.85)' : 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = boosting ? (34 + 14 * Math.sin(t / 90)) * u : 18 * u;
  ctx.shadowOffsetY = 6 * u;
  const disc = ctx.createRadialGradient(cx, cy - radius * 0.4, radius * 0.2, cx, cy, radius);
  disc.addColorStop(0, 'rgba(35,55,102,0.92)');
  disc.addColorStop(1, 'rgba(10,18,40,0.92)');
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = disc;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 3 * u;
  ctx.strokeStyle = boosting ? CYAN : 'rgba(255,255,255,0.3)';
  ctx.stroke();

  // Gauge track + filled arc (sunny -> orange, cyan while boosting).
  const arcR = radius * 0.80;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, arcR, startA, startA + sweep);
  ctx.lineWidth = 17 * u;
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.stroke();
  if (frac > 0.005) {
    const arcGrad = ctx.createLinearGradient(cx - arcR, cy, cx + arcR, cy);
    if (boosting) { arcGrad.addColorStop(0, CYAN); arcGrad.addColorStop(1, '#7c5cff'); }
    else { arcGrad.addColorStop(0, SUNNY); arcGrad.addColorStop(1, ORANGE); }
    ctx.beginPath();
    ctx.arc(cx, cy, arcR, startA, startA + sweep * frac);
    ctx.strokeStyle = arcGrad;
    ctx.stroke();
  }
  // Tick marks every 30 km/h.
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.lineWidth = 3.5 * u;
  for (let v = 0; v <= MAX_KMH; v += 30) {
    const a = startA + sweep * (v / MAX_KMH);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * radius * 0.64, cy + Math.sin(a) * radius * 0.64);
    ctx.lineTo(cx + Math.cos(a) * radius * 0.70, cy + Math.sin(a) * radius * 0.70);
    ctx.stroke();
  }

  // Big number + unit; "BOOST!" flashes while boosting.
  drawOutlinedText(ctx, String(Math.round(speedKmh)), cx, cy - 8 * u, 72 * u, boosting ? CYAN : '#ffffff', 'center');
  drawOutlinedText(ctx, 'km/h', cx, cy + 42 * u, 27 * u, 'rgba(255,255,255,0.8)', 'center');
  if (boosting) {
    drawOutlinedText(ctx, '⚡BOOST!', cx, cy + 76 * u, 28 * u, CYAN, 'center');
  }
  ctx.restore();
}

function drawProgressBar(ctx, progress01, x, y, w, h, u) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.4)';
  ctx.shadowBlur = 12 * u;
  ctx.shadowOffsetY = 4 * u;
  roundedRectPath(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = 'rgba(10,18,40,0.82)';
  ctx.fill();
  ctx.shadowColor = 'transparent';
  if (progress01 > 0.01) {
    const fill = ctx.createLinearGradient(x, y, x + w, y);
    fill.addColorStop(0, SUNNY);
    fill.addColorStop(1, ORANGE);
    roundedRectPath(ctx, x + 3 * u, y + 3 * u, Math.max(h, (w - 6 * u) * progress01), h - 6 * u, h / 2);
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.lineWidth = 2.5 * u;
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  roundedRectPath(ctx, x, y, w, h, h / 2);
  ctx.stroke();
  // Checkered flag at the finish end.
  drawOutlinedText(ctx, '🏁', x + w + 26 * u, y + h / 2, 34 * u, '#ffffff', 'center');
  ctx.restore();
}

function drawMessageBanner(ctx, message, W, H, u, t) {
  if (message !== lastMessage) { lastMessage = message; messageChangedAt = t; }
  const age = (t - messageChangedAt) / 1000;
  // Elastic pop: overshoot to 1.18x, settle at 1x.
  const pop = age < 0.35
    ? 0.6 + 0.58 * (1 - Math.pow(1 - age / 0.35, 3))
    : 1 + 0.18 * Math.exp(-(age - 0.35) * 6) * Math.cos((age - 0.35) * 18);
  const size = 74 * u * pop;

  ctx.save();
  ctx.font = `900 ${size}px ${FONT}`;
  const textW = ctx.measureText(message).width;
  const bw = textW + 90 * u, bh = 118 * u * pop;
  const bx = W / 2 - bw / 2, by = H * 0.30 - bh / 2;
  drawPanel(ctx, bx, by, bw, bh, 28 * u, SUNNY);
  drawOutlinedText(ctx, message, W / 2, H * 0.30 + 2 * u, size, SUNNY, 'center');
  ctx.restore();
}

// -------------------------------------------------------------- countdown --
export function drawCountdown(ctx, n, W, H) {
  try {
    if (!ctx || !W || !H) return;
    const isGo = n === 0 || n === 'GO' || n === 'GO!';
    const label = isGo ? 'GO!' : String(Math.max(1, Math.round(num(n, 3))));
    const key = label;
    const t = nowMs();
    if (key !== lastCountdown) { lastCountdown = key; countdownChangedAt = t; }
    const age = (t - countdownChangedAt) / 1000;

    const u = Math.min(W, H) / 540;
    // Scale: slam in big, settle; fade in fast, hold fully opaque.
    const scale = age < 0.3 ? 1.9 - 0.9 * (1 - Math.pow(1 - age / 0.3, 3)) : 1;
    const alpha = Math.min(1, age / 0.12);
    const size = (isGo ? 190 : 240) * u * scale;
    const color = isGo ? '#3dff6e' : n === 1 ? '#ff5252' : SUNNY;

    ctx.save();
    ctx.globalAlpha = alpha;
    // Radiant sunburst disc behind the number.
    const cx = W / 2, cy = H * 0.44;
    const glow = ctx.createRadialGradient(cx, cy, 10, cx, cy, 260 * u * scale);
    glow.addColorStop(0, isGo ? 'rgba(61,255,110,0.45)' : 'rgba(255,210,63,0.45)');
    glow.addColorStop(1, 'rgba(255,210,63,0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(cx, cy, 260 * u * scale, 0, Math.PI * 2);
    ctx.fill();
    drawOutlinedText(ctx, label, cx, cy, size, color, 'center');
    if (!isGo) {
      drawOutlinedText(ctx, 'GET READY…', cx, cy + 175 * u, 44 * u, '#ffffff', 'center');
    }
    ctx.restore();
  } catch (_) { /* never throw */ }
}

// ------------------------------------------------------- standings panel --
// Compact final standings over the live track scene (shown the moment you
// finish): all eight racers, positions and times, your row lit sunny.
export function drawStandingsPanel(ctx, results, W, H) {
  try {
    if (!ctx || !W || !H || !Array.isArray(results) || !results.length) return;
    const list = [...results].sort((a, b) => (a.position || a.pos || 99) - (b.position || b.pos || 99));
    const u = Math.min(W, H) / 540;
    const pw = 378 * u, rowH = 26 * u, ph = 46 * u + list.length * rowH + 12 * u;
    const px = 16 * u, py = 118 * u;
    drawPanel(ctx, px, py, pw, ph, 22 * u, SUNNY);
    drawOutlinedText(ctx, '🏆 FINAL STANDINGS', px + pw / 2, py + 25 * u, 24 * u, SUNNY, 'center');
    // Checkered strip under the header.
    const sq = 11 * u;
    for (let i = 0; i < Math.floor((pw - 28 * u) / sq); i++) {
      ctx.fillStyle = i % 2 ? '#f8f9fa' : '#212529';
      ctx.fillRect(px + 14 * u + i * sq, py + 40 * u, sq, sq * 0.62);
    }
    const medals = [SUNNY, '#cfd8e3', '#f0a35e'];
    list.forEach((r, i) => {
      const pos = Math.round(num(r.position || r.pos, i + 1));
      const ry = py + 52 * u + rowH * (i + 0.5);
      if (r.isPlayer) {
        const grad = ctx.createLinearGradient(px, ry, px + pw, ry);
        grad.addColorStop(0, 'rgba(255,210,63,0.96)');
        grad.addColorStop(1, 'rgba(255,123,28,0.96)');
        roundedRectPath(ctx, px + 10 * u, ry - rowH * 0.46, pw - 20 * u, rowH * 0.92, 10 * u);
        ctx.fillStyle = grad;
        ctx.fill();
      } else if (i % 2) {
        roundedRectPath(ctx, px + 10 * u, ry - rowH * 0.46, pw - 20 * u, rowH * 0.92, 10 * u);
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        ctx.fill();
      }
      const ink = '#ffffff'; // outlined white reads on the sunny player row too
      drawOutlinedText(ctx, `${pos}${ordinalSuffix(pos)}`, px + 42 * u, ry, 21 * u,
        r.isPlayer ? '#ffffff' : medals[pos - 1] || '#ffffff', 'center');
      ctx.fillStyle = r.color || r.body || '#ffffff';
      roundedRectPath(ctx, px + 74 * u, ry - 8 * u, 22 * u, 16 * u, 5 * u);
      ctx.fill();
      ctx.lineWidth = 2 * u;
      ctx.strokeStyle = 'rgba(20,33,61,0.65)';
      ctx.stroke();
      drawOutlinedText(ctx, String(r.name || `Kart ${pos}`).slice(0, 12), px + 106 * u, ry, 21 * u, ink, 'left');
      const time = `${r.estimated ? '~' : ''}${typeof r.time === 'string' ? r.time : formatRaceTime(r.time)}`;
      drawOutlinedText(ctx, time, px + pw - 18 * u, ry, 21 * u, r.isPlayer ? '#ffffff' : CYAN, 'right');
    });
  } catch (_) { /* never throw */ }
}

// ---------------------------------------------------------------- results --
export function drawResults(ctx, results, W, H) {
  try {
    if (!ctx || !W || !H) return;
    const list = (Array.isArray(results) ? results : [])
      .map((r, i) => ({
        pos: Math.max(1, Math.round(num(r && (r.pos || r.position), i + 1))),
        name: String((r && r.name) || `Kart ${i + 1}`),
        time: r && r.time,
        isPlayer: !!(r && r.isPlayer),
      }))
      .sort((a, b) => a.pos - b.pos);
    const u = Math.min(W, H) / 540;
    const t = nowMs();

    ctx.save();
    // Dim the track behind the panel.
    ctx.fillStyle = 'rgba(8,12,28,0.62)';
    ctx.fillRect(0, 0, W, H);

    const panelW = Math.min(W * 0.72, 760 * u);
    const panelH = Math.min(H * 0.92, 190 * u + Math.max(1, list.length) * 58 * u + 84 * u);
    // Podium only when the panel is tall enough; rows shrink to fit what
    // remains so all eight standings always show (never truncated).
    const showPodium = panelH > 560 * u;
    const rowsTop = (showPodium ? 240 : 140) * u;
    const rowH = Math.min(58 * u, (panelH - 70 * u - rowsTop) / Math.max(1, list.length));
    const rowFont = Math.min(38 * u, rowH * 0.74);
    const px = W / 2 - panelW / 2, py = H / 2 - panelH / 2;
    drawPanel(ctx, px, py, panelW, panelH, 30 * u, SUNNY);

    // Title with trophy.
    const bob = Math.sin(t / 300) * 4 * u;
    drawOutlinedText(ctx, '🏆', W / 2 - 252 * u, py + 62 * u + bob, 64 * u, '#ffffff', 'center');
    drawOutlinedText(ctx, 'RACE RESULTS', W / 2 + 24 * u, py + 64 * u, 62 * u, SUNNY, 'center');
    drawOutlinedText(ctx, '🏆', W / 2 + 300 * u, py + 62 * u - bob, 64 * u, '#ffffff', 'center');

    // Podium blocks for the top three (2nd | 1st | 3rd), classic order.
    const podiumY = py + (showPodium ? 196 : 96) * u;
    const blocks = [
      { entry: list[1], x: W / 2 - 218 * u, h: 62 * u, color: '#cfd8e3', medal: '🥈' },
      { entry: list[0], x: W / 2, h: 92 * u, color: SUNNY, medal: '🥇' },
      { entry: list[2], x: W / 2 + 218 * u, h: 44 * u, color: '#f0a35e', medal: '🥉' },
    ];
    for (const b of showPodium ? blocks : []) {
      if (!b.entry) continue;
      const bw = 196 * u;
      ctx.save();
      const grad = ctx.createLinearGradient(b.x, podiumY - b.h, b.x, podiumY);
      grad.addColorStop(0, b.color);
      grad.addColorStop(1, 'rgba(20,33,61,0.9)');
      roundedRectPath(ctx, b.x - bw / 2, podiumY - b.h, bw, b.h, 14 * u);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 3 * u;
      ctx.strokeStyle = 'rgba(255,255,255,0.5)';
      ctx.stroke();
      ctx.restore();
      drawOutlinedText(ctx, `${b.medal} ${b.entry.pos}${ordinalSuffix(b.entry.pos)}`,
        b.x, podiumY - b.h - 30 * u, 40 * u, b.color, 'center');
      drawOutlinedText(ctx, b.entry.name.slice(0, 12), b.x, podiumY - b.h / 2, 30 * u,
        b.entry.isPlayer ? '#ffffff' : INK, 'center');
    }

    // Full standings list; the player's row glows sunny.
    let ry = podiumY + 44 * u;
    for (const r of list) {
      if (ry + rowH > py + panelH - 70 * u) break;
      if (r.isPlayer) {
        const grad = ctx.createLinearGradient(px, ry, px + panelW, ry);
        grad.addColorStop(0, 'rgba(255,210,63,0.95)');
        grad.addColorStop(1, 'rgba(255,123,28,0.95)');
        roundedRectPath(ctx, px + 26 * u, ry - rowH * 0.42, panelW - 52 * u, rowH * 0.88, 16 * u);
        ctx.fillStyle = grad;
        ctx.fill();
      } else if (r.pos % 2 === 0) {
        roundedRectPath(ctx, px + 26 * u, ry - rowH * 0.42, panelW - 52 * u, rowH * 0.88, 16 * u);
        ctx.fillStyle = 'rgba(255,255,255,0.07)';
        ctx.fill();
      }
      const ink = r.isPlayer ? INK : '#ffffff';
      const trophy = r.pos === 1 ? ' 🏆' : '';
      drawOutlinedText(ctx, `${r.pos}${ordinalSuffix(r.pos)}`, px + 96 * u, ry, rowFont,
        r.isPlayer ? INK : r.pos === 1 ? SUNNY : '#ffffff', 'center');
      drawOutlinedText(ctx, `${r.name.slice(0, 18)}${trophy}${r.isPlayer ? '  (YOU)' : ''}`,
        px + 160 * u, ry, rowFont, ink, 'left');
      const timeText = typeof r.time === 'string' ? r.time : formatRaceTime(r.time);
      drawOutlinedText(ctx, timeText, px + panelW - 48 * u, ry, rowFont,
        r.isPlayer ? INK : CYAN, 'right');
      ry += rowH;
    }
    if (!list.length) {
      drawOutlinedText(ctx, 'No results yet', W / 2, py + panelH / 2, 40 * u, '#ffffff', 'center');
    }

    // Pulsing call to action.
    const pulse = 1 + 0.05 * Math.sin(t / 220);
    drawOutlinedText(ctx, 'Press R to race again', W / 2, py + panelH - 42 * u, 38 * u * pulse, '#3dff6e', 'center');
    ctx.restore();
  } catch (_) { /* never throw */ }
}
