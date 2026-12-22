// Sunbeam Kart GP — the eight racers: roster, creation, and rival AI.
// Rivals drive the same pseudo-3D road as the player: they hold a racing
// line through curves, slow for the hairpin, jostle for position, avoid (or
// occasionally eat) banana peels, and rubber-band gently so the pack stays
// in the race without ever feeling scripted.

import { SEGMENT_LENGTH, findSegment, lapDelta, wrapDistance } from './track.js';

/** The grid: one hero kart (you) and seven rivals with distinct liveries. */
export const RACER_ROSTER = [
  { name: 'YOU',     body: '#ff4757', accent: '#ffd32a', helmet: '#ffffff', skin: '#f2c79b', suit: '#3742fa' },
  { name: 'MANGO',   body: '#ffa502', accent: '#ff6b81', helmet: '#ff6b81', skin: '#c68642', suit: '#3742fa' },
  { name: 'PEPPER',  body: '#2ed573', accent: '#ffffff', helmet: '#2f3542', skin: '#8d5524', suit: '#ff4757' },
  { name: 'BUBBLES', body: '#1e90ff', accent: '#7bed9f', helmet: '#ffa502', skin: '#ffdbac', suit: '#eccc68' },
  { name: 'VIOLET',  body: '#a55eea', accent: '#fd79a8', helmet: '#fd79a8', skin: '#f2c79b', suit: '#00b8d4' },
  { name: 'COCOA',   body: '#e15f41', accent: '#f7d794', helmet: '#f7d794', skin: '#6b4423', suit: '#1e90ff' },
  { name: 'MINTY',   body: '#7bed9f', accent: '#1e90ff', helmet: '#ffffff', skin: '#ffdbac', suit: '#a55eea' },
  { name: 'SUNNY',   body: '#eccc68', accent: '#ff4757', helmet: '#ff4757', skin: '#c68642', suit: '#2ed573' },
];

export const ITEM_DEFS = {
  chili:  { name: 'Chili Boost',   icon: '🌶️', blurb: 'Fire-breathing speed!' },
  shield: { name: 'Bubble Shield', icon: '🫧', blurb: 'One free save from trouble' },
  banana: { name: 'Banana Peel',   icon: '🍌', blurb: 'Drop it behind you…' },
  magnet: { name: 'Magnet Coins',  icon: '🧲', blurb: 'Coins fly to you!' },
};
export const ITEM_KEYS = Object.keys(ITEM_DEFS);

/**
 * Weighted item roll: leaders get defensive toys, the back of the pack gets
 * the big boosts — the classic kart-racer catch-up economy.
 */
export function rollItem(position, totalKarts, rng) {
  const backness = totalKarts <= 1 ? 0 : (position - 1) / (totalKarts - 1); // 0 = leading
  const weights = {
    chili: 1 + backness * 4,
    shield: 2.2 - backness * 0.8,
    banana: 2.4 - backness * 1.2,
    magnet: 1.4 + backness * 1.6,
  };
  let total = 0;
  for (const k of ITEM_KEYS) total += weights[k];
  let roll = rng() * total;
  for (const k of ITEM_KEYS) {
    roll -= weights[k];
    if (roll <= 0) return k;
  }
  return 'chili';
}

/**
 * Create all eight racers on the starting grid: two columns, staggered,
 * player at the back so the whole field is in view at the lights.
 */
export function createRacers(track) {
  return RACER_ROSTER.map((look, i) => {
    const row = Math.floor(i / 2);
    const col = i % 2;
    // Grid slots sit just behind the start line (negative = before it).
    const gridZ = -(row * SEGMENT_LENGTH * 2.2 + SEGMENT_LENGTH * 1.2);
    return {
      index: i,
      isPlayer: i === 0,
      name: look.name,
      look,
      // Grid order is shuffled per race in main.js; slot fields set there.
      slotRow: row,
      slotCol: col,
      z: gridZ,
      offset: col === 0 ? -0.42 : 0.42,
      speed: 0,
      steerVis: 0,          // visual steering lean, -1..1
      driftAngle: 0,        // visual yaw while drifting
      bouncePhase: i * 1.37,
      lap: 1,
      totalDistance: gridZ,
      finished: false,
      finishTime: null,
      spinTimer: 0,         // banana-spin countdown
      boostTimer: 0,
      shieldTimer: 0,
      // AI personality (unused for the player).
      skill: 0.87 + ((i * 37) % 10) / 100,      // 0.87..0.96 of top speed
      aggression: 0.4 + ((i * 53) % 10) / 16,   // how hard they jostle
      laneBias: ((i * 29) % 10) / 10 - 0.5,     // favourite side of the road
      wanderPhase: i * 2.11,
      itemTimer: 6 + i * 3,                     // when they might use a toy
    };
  });
  void track;
}

/** Place racers into grid slots (order = array of racer indexes, front first).
 *  z is always wrapped into [0, trackLength): grid slots sit just before the
 *  start line, i.e. near the end of the lap; totalDistance starts negative. */
export function placeOnGrid(racers, order, trackLength) {
  order.forEach((racerIndex, slot) => {
    const racer = racers[racerIndex];
    const row = Math.floor(slot / 2);
    const col = slot % 2;
    racer.slotRow = row;
    racer.slotCol = col;
    const behindLine = row * SEGMENT_LENGTH * 3.4 + SEGMENT_LENGTH * 2.2;
    racer.z = trackLength - behindLine;
    const columnOffset = row % 2 === 0 ? 0.36 : 0.54; // staggered so every kart peeks out
    racer.offset = col === 0 ? -columnOffset : columnOffset;
    racer.totalDistance = -behindLine;
    racer.speed = 0;
    racer.lap = 1;
    racer.finished = false;
    racer.finishTime = null;
    racer.spinTimer = 0;
    racer.boostTimer = 0;
    racer.shieldTimer = 0;
  });
}

/**
 * Advance one rival for dt seconds.
 * ctx: { track, maxSpeed, playerDistance, raceTime, bananas, rng, onBananaHit }
 */
export function updateRivalAi(racer, dt, ctx) {
  const { track, maxSpeed, playerDistance, raceTime, bananas, rng } = ctx;
  const seg = findSegment(track.segments, wrapDistance(racer.z, track.trackLength));
  const ahead = findSegment(track.segments, wrapDistance(racer.z + SEGMENT_LENGTH * 14, track.trackLength));

  if (racer.spinTimer > 0) {
    racer.spinTimer -= dt;
    racer.speed = Math.max(0, racer.speed - maxSpeed * 1.6 * dt);
    racer.driftAngle = Math.sin(raceTime * 22) * 0.9;
  } else {
    racer.driftAngle *= Math.max(0, 1 - dt * 6);
    // Target speed: personality, eased off for sharp curves ahead, and a
    // gentle rubber-band toward the player so races stay contested.
    const curveLoad = Math.min(1, Math.abs(ahead.curve) / 5.2);
    let target = maxSpeed * racer.skill * (1 - curveLoad * 0.34);
    const gap = racer.totalDistance - playerDistance; // + = ahead of player
    if (gap > SEGMENT_LENGTH * 90) target *= 0.94;     // leaders ease off a touch
    else if (gap < -SEGMENT_LENGTH * 90) target *= 1.045; // trailers dig deep
    if (racer.boostTimer > 0) {
      racer.boostTimer -= dt;
      target = maxSpeed * 1.32;
    }
    const accel = target > racer.speed ? maxSpeed * 0.42 : maxSpeed * 1.1;
    racer.speed += Math.sign(target - racer.speed) * Math.min(Math.abs(target - racer.speed), accel * dt);

    // Racing line: lean into the curve, wander a little, favour a side.
    const lineTarget = clampNum(-ahead.curve * 0.11 + racer.laneBias * 0.55
      + Math.sin(raceTime * 0.35 + racer.wanderPhase) * 0.22, -0.82, 0.82);
    const steerRate = 0.55 + racer.aggression * 0.5;
    const before = racer.offset;
    racer.offset += clampNum(lineTarget - racer.offset, -steerRate * dt, steerRate * dt);
    racer.steerVis = clampNum((racer.offset - before) / Math.max(dt, 0.001) * 0.8, -1, 1);
  }

  // Banana peels: rivals usually spot them, sometimes they don't.
  for (const banana of bananas) {
    if (!banana.active) continue;
    const dz = lapDelta(racer.z, banana.z, track.trackLength);
    if (dz > 0 && dz < SEGMENT_LENGTH * 0.9 && Math.abs(racer.offset - banana.offset) < 0.3) {
      if (racer.shieldTimer > 0) {
        banana.active = false;
        racer.shieldTimer = 0;
      } else if (rng() < 0.72) {
        banana.active = false;
        racer.spinTimer = 1.1;
        if (ctx.onBananaHit) ctx.onBananaHit(racer);
      } else {
        racer.offset += racer.offset < banana.offset ? -0.35 : 0.35; // swerve!
      }
    }
  }

  // Occasionally a rival fires a chili boost or pops a shield, for theatre.
  racer.itemTimer -= dt;
  if (racer.itemTimer <= 0 && racer.speed > maxSpeed * 0.5) {
    racer.itemTimer = 9 + rng() * 14;
    if (rng() < 0.55) racer.boostTimer = 1.6 + rng();
    else racer.shieldTimer = 6;
  }
  if (racer.shieldTimer > 0) racer.shieldTimer -= dt;

  advanceRacer(racer, dt, track, 3, raceTime);
  void seg;
}

/** Move a racer forward, tracking laps and the finish. totalDistance is the
 *  source of truth (negative on the grid), z stays wrapped into the lap. */
export function advanceRacer(racer, dt, track, totalLaps = 3, raceTime = 0) {
  racer.z = wrapDistance(racer.z + racer.speed * dt, track.trackLength);
  racer.totalDistance += racer.speed * dt;
  racer.lap = Math.max(1, Math.min(totalLaps,
    Math.floor(Math.max(0, racer.totalDistance) / track.trackLength) + 1));
  if (racer.totalDistance >= totalLaps * track.trackLength && !racer.finished) {
    racer.finished = true;
    racer.finishTime = raceTime;
  }
}

/** Live race order, best first (finished racers rank by finish time). */
export function computeRaceOrder(racers) {
  return [...racers].sort((a, b) => {
    if (a.finished && b.finished) return a.finishTime - b.finishTime;
    if (a.finished) return -1;
    if (b.finished) return 1;
    return b.totalDistance - a.totalDistance;
  });
}

export function clampNum(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
