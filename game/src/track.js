// Sunbeam Kart GP — track construction.
// A pseudo-3D circuit built from short road segments. Each segment knows its
// curve, its height (hills), its roadside scenery, and any pickups sitting on
// it. Everything is generated deterministically from a seed so a race (and a
// screenshot) is identical on every load.

export const SEGMENT_LENGTH = 200;      // world units per segment
export const ROAD_WIDTH = 2150;         // half-width of the asphalt, world units
export const RUMBLE_LENGTH = 3;         // segments per red/white rumble band
export const TOTAL_LAPS = 3;

/** Small deterministic PRNG (mulberry32) so scenery never reshuffles. */
export function makeRng(seed) {
  let a = (seed >>> 0) || 1;
  return function nextRandom() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOut = (a, b, t) => a + (b - a) * (-Math.cos(t * Math.PI) / 2 + 0.5);

/** Billboard slogans painted around the circuit (all invented brands). */
export const BILLBOARD_TEXTS = [
  'SUNBEAM GP', 'TURBO COLA', 'CHILI BOOST!', 'APEX TIRES',
  'GO KART GO', 'MANGO FUEL', 'DRIFT KING', 'BUBBLE SHIELD',
  'COIN RUSH', 'PALM BEACH', 'NITRO NOODLES', 'ZOOM ZOOM',
];

const SCENERY_KINDS = ['palm', 'tree', 'pine', 'billboard', 'flag', 'banner', 'lamp', 'rock', 'flower'];

/**
 * Build the whole circuit: start/finish straight with grandstands, a sweeping
 * right-hander, a hill crest, S-curves through palm groves, a hairpin, a
 * downhill esses section and a long home straight.
 * Returns { segments, trackLength, itemBoxes, coinRows, minimapPoints }.
 */
export function buildTrack(seed = 1) {
  const rng = makeRng(seed * 7919 + 13);
  const segments = [];
  let lastY = 0;

  function lastSegmentY() {
    return segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y;
  }

  function addSegment(curve, y) {
    const n = segments.length;
    segments.push({
      index: n,
      curve,
      p1: { world: { x: 0, y: lastSegmentY(), z: n * SEGMENT_LENGTH }, camera: {}, screen: {} },
      p2: { world: { x: 0, y, z: (n + 1) * SEGMENT_LENGTH }, camera: {}, screen: {} },
      sprites: [],
      karts: [],
      fog: 0,
      clip: 0,
      looped: false,
      colorBand: Math.floor(n / RUMBLE_LENGTH) % 2,
    });
  }

  function addRoad(enter, hold, leave, curve, y = 0) {
    const startY = lastSegmentY();
    const endY = startY + y * SEGMENT_LENGTH;
    const total = enter + hold + leave;
    for (let n = 0; n < enter; n++) {
      addSegment(easeInOut(0, curve, n / enter), easeInOut(startY, endY, n / total));
    }
    for (let n = 0; n < hold; n++) {
      addSegment(curve, easeInOut(startY, endY, (enter + n) / total));
    }
    for (let n = 0; n < leave; n++) {
      addSegment(easeInOut(curve, 0, n / leave), easeInOut(startY, endY, (enter + hold + n) / total));
    }
    lastY = endY;
  }

  const straight = (len, y = 0) => addRoad(len, len, len, 0, y);
  const curveRoad = (len, curve, y = 0) => addRoad(len, len, len, curve, y);
  const hill = (len, height) => addRoad(len, len, len, 0, height);

  // --- The lap, section by section -------------------------------------------
  straight(14);                 // start/finish straight (grandstands)
  curveRoad(16, 2.2, 6);        // sweeping right, gently climbing
  hill(12, 14);                 // up to the crest
  curveRoad(14, -3.4, -8);      // left-hander over the brow
  curveRoad(12, 3.8, -6);       // S-curve right, dropping
  curveRoad(12, -3.8, 4);       // S-curve left
  straight(10, 8);              // palm avenue climb
  curveRoad(18, 5.2, -4);       // the hairpin (tight right)
  hill(10, -16);                // plunge downhill
  curveRoad(14, -2.6, -6);      // fast left sweeper
  curveRoad(12, 2.8, 10);       // right, climbing again
  straight(12, 6);              // back-straight past the billboards
  curveRoad(16, -4.4, -12);     // downhill esses, left first
  curveRoad(14, 4.0, -8);       // esses, right
  hill(10, 10);                 // final rise
  curveRoad(16, -2.0, -14);     // long left onto the home straight
  straight(16, -4);             // home straight to the gantry

  // Flatten the very end back to the start height so the loop joins cleanly.
  const totalSegments = segments.length;
  const endY = segments[totalSegments - 1].p2.world.y;
  const blendStart = totalSegments - 60;
  for (let i = blendStart; i < totalSegments; i++) {
    const t = (i - blendStart) / 60;
    const seg = segments[i];
    seg.p1.world.y = lerp(seg.p1.world.y, seg.p1.world.y - endY * t, 1);
    seg.p2.world.y = lerp(seg.p2.world.y, seg.p2.world.y - endY * ((i + 1 - blendStart) / 60), 1);
  }
  segments[totalSegments - 1].p2.world.y = 0;
  void lastY;

  const trackLength = totalSegments * SEGMENT_LENGTH;

  decorateRoadside(segments, rng);
  const itemBoxes = placeItemBoxes(segments);
  const coinRows = placeCoinRows(segments, rng);
  const minimapPoints = buildMinimapPoints(segments);

  return { segments, trackLength, itemBoxes, coinRows, minimapPoints, totalSegments };
}

/** Scatter trees, palms, billboards, flags and the start-line grandstands. */
function decorateRoadside(segments, rng) {
  const n = segments.length;
  for (let i = 0; i < n; i++) {
    const seg = segments[i];
    // Grandstands + banner arches flank the start/finish straight.
    if (i < 16 || i > n - 10) {
      if (i % 4 === 0) {
        seg.sprites.push({ kind: 'grandstand', offset: -3.7, scale: 1.1, seed: rng() });
        seg.sprites.push({ kind: 'grandstand', offset: 3.7, scale: 1.1, seed: rng() });
      }
      if (i % 2 === 0) {
        seg.sprites.push({ kind: 'flag', offset: -1.55, scale: 0.9, seed: rng() });
        seg.sprites.push({ kind: 'flag', offset: 1.55, scale: 0.9, seed: rng() });
      }
      continue;
    }
    // Regular scenery: something every couple of segments, alternating sides,
    // pushed further out on the outside of curves so it never crowds the road.
    if (i % 2 === 0) {
      const side = rng() < 0.5 ? -1 : 1;
      const kind = pickSceneryKind(i, n, rng);
      seg.sprites.push({
        kind,
        offset: side * (1.55 + rng() * 2.0),
        scale: 0.8 + rng() * 0.7,
        seed: rng(),
        text: kind === 'billboard' ? BILLBOARD_TEXTS[Math.floor(rng() * BILLBOARD_TEXTS.length)] : undefined,
      });
    }
    if (i % 3 === 1) {
      const side = rng() < 0.5 ? -1 : 1;
      const kind = pickSceneryKind(i, n, rng);
      seg.sprites.push({
        kind,
        offset: side * (1.6 + rng() * 1.8),
        scale: 0.7 + rng() * 0.55,
        seed: rng(),
        text: kind === 'billboard' ? BILLBOARD_TEXTS[Math.floor(rng() * BILLBOARD_TEXTS.length)] : undefined,
      });
    }
    if (i % 5 === 3) {
      const side = rng() < 0.5 ? -1 : 1;
      seg.sprites.push({ kind: rng() < 0.6 ? 'flower' : 'rock', offset: side * (1.35 + rng() * 0.5), scale: 0.7 + rng() * 0.6, seed: rng() });
    }
    // Cheering crowd blobs + banners near the hairpin and esses.
    if ((i > n * 0.34 && i < n * 0.42) || (i > n * 0.68 && i < n * 0.76)) {
      if (i % 6 === 0) {
        seg.sprites.push({ kind: 'crowd', offset: (rng() < 0.5 ? -1 : 1) * 2.1, scale: 1, seed: rng() });
        seg.sprites.push({ kind: 'banner', offset: (rng() < 0.5 ? -1 : 1) * 1.8, scale: 1, seed: rng() });
      }
    }
  }
  // The start gantry itself lives on segment 0 and is drawn spanning the road.
  segments[0].gantry = true;
  segments[1].startLine = true;
}

function pickSceneryKind(i, total, rng) {
  const zone = i / total;
  const roll = rng();
  if (zone < 0.2) return roll < 0.45 ? 'palm' : roll < 0.7 ? 'tree' : roll < 0.85 ? 'billboard' : 'flag';
  if (zone < 0.45) return roll < 0.4 ? 'tree' : roll < 0.6 ? 'pine' : roll < 0.8 ? 'billboard' : 'lamp';
  if (zone < 0.7) return roll < 0.45 ? 'palm' : roll < 0.65 ? 'tree' : roll < 0.85 ? 'banner' : 'billboard';
  return roll < 0.35 ? 'pine' : roll < 0.6 ? 'tree' : roll < 0.8 ? 'billboard' : 'flag';
  void SCENERY_KINDS;
}

/** Item-box rows of three, spaced around the lap, respawning after use. */
function placeItemBoxes(segments) {
  const boxes = [];
  const n = segments.length;
  const rowsAt = [0.07, 0.19, 0.31, 0.44, 0.56, 0.68, 0.8, 0.92];
  for (const frac of rowsAt) {
    const segIndex = Math.floor(frac * n);
    for (const offset of [-0.55, 0, 0.55]) {
      boxes.push({ segment: segIndex, offset, active: true, respawnAt: 0, bobSeed: boxes.length * 1.7 });
    }
  }
  return boxes;
}

/** Arcs and lines of gold coins, often on the racing line through curves. */
function placeCoinRows(segments, rng) {
  const coins = [];
  const n = segments.length;
  for (let row = 0; row < 22; row++) {
    const startSeg = Math.floor(((row + 0.5) / 22) * n) + Math.floor(rng() * 6);
    const baseOffset = (rng() * 1.2 - 0.6);
    const arc = rng() < 0.5;
    const count = 5 + Math.floor(rng() * 4);
    for (let k = 0; k < count; k++) {
      const segIndex = (startSeg + k * 2) % n;
      const offset = clamp(baseOffset + (arc ? Math.sin((k / (count - 1)) * Math.PI) * 0.45 - 0.22 : 0), -0.85, 0.85);
      coins.push({ segment: segIndex, offset, taken: false, spinSeed: rng() * Math.PI * 2 });
    }
  }
  return coins;
}

/**
 * Integrate the segment curves into a closed 2D outline for the minimap,
 * normalised into a 0..1 box (y flipped so "up" is forward on screen).
 */
function buildMinimapPoints(segments) {
  const raw = [];
  let heading = -Math.PI / 2;
  let x = 0; let y = 0;
  const step = 6;
  for (let i = 0; i < segments.length; i += step) {
    raw.push({ x, y });
    let curveSum = 0;
    for (let k = 0; k < step; k++) curveSum += segments[(i + k) % segments.length].curve;
    heading += curveSum * 0.017;
    x += Math.cos(heading) * step;
    y += Math.sin(heading) * step;
  }
  // Blend the tail back to the origin so the outline closes into a loop.
  const endX = raw[raw.length - 1].x;
  const endY = raw[raw.length - 1].y;
  for (let i = 0; i < raw.length; i++) {
    const t = i / raw.length;
    raw[i].x -= endX * t * t;
    raw[i].y -= endY * t * t;
  }
  let minX = Infinity; let maxX = -Infinity; let minY = Infinity; let maxY = -Infinity;
  for (const p of raw) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  // Normalise each axis independently so the outline fills the minimap box
  // (a stylised circuit map, not a survey).
  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  return raw.map((p) => ({
    x: 0.08 + ((p.x - minX) / spanX) * 0.84,
    y: 0.08 + ((p.y - minY) / spanY) * 0.84,
  }));
}

/** Segment containing world-z (z wraps around the lap). */
export function findSegment(segments, z) {
  const n = segments.length;
  const idx = Math.floor(z / SEGMENT_LENGTH) % n;
  return segments[(idx + n) % n];
}

/** Wrap a distance into [0, trackLength). */
export function wrapDistance(z, trackLength) {
  return ((z % trackLength) + trackLength) % trackLength;
}

/** Signed shortest distance from a to b around the lap. */
export function lapDelta(a, b, trackLength) {
  let d = wrapDistance(b - a, trackLength);
  if (d > trackLength / 2) d -= trackLength;
  return d;
}
