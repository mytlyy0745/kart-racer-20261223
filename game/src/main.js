// Sunbeam Kart GP — game orchestration: states (title / countdown / race /
// finish / results), player physics, drifting, items, coins, particles,
// camera, screenshot staging, and wiring between track, karts, render,
// input, audio and HUD modules.

import {
  SEGMENT_LENGTH, TOTAL_LAPS, buildTrack, findSegment, makeRng, wrapDistance, lapDelta,
} from './track.js';
import {
  ITEM_DEFS, createRacers, placeOnGrid, rollItem, updateRivalAi, computeRaceOrder, clampNum,
} from './karts.js';
import {
  PLAYER_Z, renderScene, drawTitleScreen, drawBigMessage,
} from './render.js';
import { createInput, CONTROL_HELP } from './input.js';
import { createAudio } from './audio.js';
import { drawHud, drawCountdown, drawResults, drawStandingsPanel } from './hud.js';

const params = new URLSearchParams(window.location.search);
const SHOT = params.get('shot');
const SEED = Number.parseInt(params.get('seed') || '1', 10) || 1;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const MAX_SPEED = SEGMENT_LENGTH * 59;          // ~168 km/h on the speedo
const OFFROAD_LIMIT = MAX_SPEED * 0.34;
const CENTRIFUGAL = 0.17;
const CONFETTI_COLORS = ['#ff4757', '#ffa502', '#ffd93b', '#2ed573', '#1e90ff', '#a55eea', '#ff6b81'];

const track = buildTrack(SEED);
const racers = createRacers(track);
const player = racers[0];
const audio = createAudio();

const game = {
  state: 'title',            // title | countdown | race | finished | results
  paused: false,
  muted: false,
  frozen: false,             // screenshot staging: render, never simulate
  animTime: 0,
  raceTime: 0,
  countdown: 0,
  lastCountdownBeep: 99,
  goBannerUntil: 0,
  skyShift: 0,
  hillShift: 0,
  shake: 0,
  particles: [],
  bananas: [],
  item: null,                // held item key
  coins: 0,
  magnetTimer: 0,
  driftCharge: 0,
  drifting: false,
  message: '',
  messageUntil: 0,
  banner: null,              // { text, sub, color, until }
  lapStartTime: 0,
  bestLap: null,
  lastLapTime: null,
  prevLap: 1,
  position: 8,
  bumpCooldown: 0,
  finishBannerUntil: 0,
  results: [],
  rng: makeRng(SEED * 31337 + 7),
  playerScreenPos: { x: 0, y: 0, w: 200 },
};

const input = createInput(canvas, {
  onAnyInput() { if (!game.muted) audio.resume(); },
});

function setStatus(text) {
  if (statusEl) statusEl.textContent = text;
}

function resizeCanvas() {
  if (SHOT) {
    canvas.width = 1280;
    canvas.height = 480;
    canvas.style.width = '1280px';
    canvas.style.height = '480px';
    return;
  }
  canvas.width = Math.min(window.innerWidth, 1920);
  canvas.height = Math.min(window.innerHeight, 1200);
  canvas.style.width = '100%';
  canvas.style.height = '100%';
}
window.addEventListener('resize', resizeCanvas);
resizeCanvas();

// ---------------------------------------------------------------------------
// Race setup
// ---------------------------------------------------------------------------

function resetRace() {
  // Rivals shuffled onto the front seven slots; you start 8th, whole field
  // in view, with the item economy and rubber-banding to fight back with.
  const rivalOrder = racers.slice(1).map((r) => r.index);
  for (let i = rivalOrder.length - 1; i > 0; i--) {
    const j = Math.floor(game.rng() * (i + 1));
    [rivalOrder[i], rivalOrder[j]] = [rivalOrder[j], rivalOrder[i]];
  }
  placeOnGrid(racers, [...rivalOrder, 0], track.trackLength);
  player.steerVis = 0;
  player.driftAngle = 0;
  game.state = 'title';
  game.paused = false;
  game.raceTime = 0;
  game.item = null;
  game.coins = 0;
  game.magnetTimer = 0;
  game.driftCharge = 0;
  game.drifting = false;
  game.bananas = [];
  game.particles = [];
  game.message = '';
  game.banner = null;
  game.bestLap = null;
  game.lastLapTime = null;
  game.prevLap = 1;
  game.position = 8;
  game.results = [];
  for (const box of track.itemBoxes) { box.active = true; box.respawnAt = 0; }
  for (const coin of track.coinRows) coin.taken = false;
  setStatus('Sunbeam Kart GP title screen. Press Enter to race.');
}

function startCountdown() {
  resetRace();
  game.state = 'countdown';
  game.countdown = 3.6;
  game.lastCountdownBeep = 99;
  game.message = 'You start 8th — fight through the pack!';
  game.messageUntil = 4;
  if (!game.muted) { audio.resume(); audio.click(); }
  setStatus('Countdown started. Get ready.');
}

function beginRace() {
  game.state = 'race';
  game.raceTime = 0;
  game.lapStartTime = 0;
  game.goBannerUntil = game.animTime + 0.9;
  if (!game.muted) audio.countdown(true);
  setStatus('GO! Race started.');
}

function showBanner(text, sub, color, seconds = 1.8) {
  game.banner = { text, sub, color, until: game.animTime + seconds };
}

function showMessage(text, seconds = 2.2) {
  game.message = text;
  game.messageUntil = game.animTime + seconds;
}

// ---------------------------------------------------------------------------
// Particles (screen space, spawned around the player kart)
// ---------------------------------------------------------------------------

function spawnParticle(kind, x, y, vx, vy, life, size, color) {
  if (game.particles.length > 420) return;
  game.particles.push({
    kind, x, y, vx, vy, life, maxLife: life, size, color,
    rotation: game.rng() * Math.PI * 2,
    spin: (game.rng() - 0.5) * 12,
  });
}

function spawnDriftParticles(charge) {
  const pos = game.playerScreenPos;
  const side = player.steerVis >= 0 ? -1 : 1;
  for (let i = 0; i < 3; i++) {
    spawnParticle('smoke',
      pos.x + side * pos.w * 0.36 + (game.rng() - 0.5) * 26,
      pos.y - 6 + (game.rng() - 0.5) * 10,
      side * (40 + game.rng() * 70), -26 - game.rng() * 46,
      0.55 + game.rng() * 0.4, 13 + game.rng() * 15);
  }
  if (charge > 0.45) {
    const sparkColor = charge > 1.1 ? '#ff9f43' : '#54c8ff';
    for (let i = 0; i < 4; i++) {
      spawnParticle('spark',
        pos.x + side * pos.w * 0.4, pos.y - 8,
        side * (120 + game.rng() * 220), -40 - game.rng() * 130,
        0.3 + game.rng() * 0.25, 7, sparkColor);
    }
  }
}

function spawnPickupSparkles(x, y) {
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * Math.PI * 2;
    spawnParticle('sparkle', x, y - 40,
      Math.cos(ang) * (50 + game.rng() * 90), Math.sin(ang) * 70 - 60,
      0.55 + game.rng() * 0.3, 9 + game.rng() * 8);
  }
  spawnParticle('ring', x, y - 40, 0, 0, 0.45, 46);
}

function spawnConfettiBurst(W, count = 150) {
  for (let i = 0; i < count; i++) {
    spawnParticle('confetti',
      game.rng() * W, -30 - game.rng() * 180,
      (game.rng() - 0.5) * 130, 90 + game.rng() * 190,
      2.6 + game.rng() * 1.6, 7 + game.rng() * 8,
      CONFETTI_COLORS[Math.floor(game.rng() * CONFETTI_COLORS.length)]);
  }
}

function updateParticles(dt) {
  for (const p of game.particles) {
    p.life -= dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.kind === 'confetti') {
      p.vy += 130 * dt;
      p.vx += Math.sin(game.animTime * 6 + p.rotation) * 46 * dt;
      p.rotation += p.spin * dt;
    } else if (p.kind === 'smoke') {
      p.vy -= 34 * dt;
      p.vx *= (1 - dt * 1.6);
    } else if (p.kind === 'spark') {
      p.vy += 420 * dt;
    }
  }
  game.particles = game.particles.filter((p) => p.life > 0);
}

// ---------------------------------------------------------------------------
// Player physics + items
// ---------------------------------------------------------------------------

function playerSegment() {
  return findSegment(track.segments, wrapDistance(player.z, track.trackLength));
}

function currentLap() {
  return clampNum(Math.floor(Math.max(0, player.totalDistance) / track.trackLength) + 1, 1, TOTAL_LAPS);
}

function updatePlayer(dt) {
  const seg = playerSegment();
  const speedPercent = player.speed / MAX_SPEED;
  const steer = input.steerAxis();
  player.steerVis += (steer - player.steerVis) * Math.min(1, dt * 10);

  if (player.spinTimer > 0) {
    player.spinTimer -= dt;
    player.speed = Math.max(0, player.speed - MAX_SPEED * 1.5 * dt);
    player.driftAngle = Math.sin(game.animTime * 20) * 0.8;
    game.drifting = false;
    game.driftCharge = 0;
  } else {
    player.driftAngle *= Math.max(0, 1 - dt * 5);
    const steerStep = dt * 1.35 * clampNum(Math.abs(speedPercent) * 1.5, 0.12, 1);
    let lateral = steer * steerStep;

    // Drift: hold Shift while steering at speed to charge a release boost.
    const wantsDrift = input.drifting() && steer !== 0 && player.speed > MAX_SPEED * 0.42;
    if (wantsDrift) {
      if (!game.drifting) game.driftCharge = 0;
      game.drifting = true;
      game.driftCharge += dt;
      player.driftAngle += (steer * 0.85 - player.driftAngle) * Math.min(1, dt * 7);
      lateral *= 0.6; // drifting holds the line while the kart yaws
      player.speed -= MAX_SPEED * 0.055 * dt;
      spawnDriftParticles(game.driftCharge);
    } else if (game.drifting) {
      game.drifting = false;
      if (game.driftCharge > 0.55) {
        player.boostTimer = Math.max(player.boostTimer, Math.min(1.9, game.driftCharge * 0.95));
        showMessage(game.driftCharge > 1.1 ? 'SUPER DRIFT BOOST!' : 'DRIFT BOOST!', 1.4);
        if (!game.muted) audio.boost();
      }
      game.driftCharge = 0;
    }

    player.offset += lateral;
    // Centrifugal push throws you wide in fast curves.
    player.offset -= steerStep * speedPercent * seg.curve * CENTRIFUGAL * (game.drifting ? 0.45 : 1);
    player.offset = clampNum(player.offset, -2.35, 2.35);

    // Longitudinal forces.
    const boosting = player.boostTimer > 0;
    if (boosting) player.boostTimer -= dt;
    // Coins genuinely raise your top speed, up to +12% at 30 coins.
    const coinBonus = 1 + Math.min(game.coins, 30) * 0.004;
    const topSpeed = MAX_SPEED * coinBonus * (boosting ? 1.38 : 1);
    if (input.accelerating()) {
      player.speed += (MAX_SPEED / 3.9) * dt * (boosting ? 1.7 : 1);
    } else if (input.braking()) {
      player.speed -= MAX_SPEED * 0.95 * dt;
    } else {
      player.speed -= MAX_SPEED * 0.16 * dt;
    }
    if (boosting && player.speed < topSpeed) {
      player.speed += MAX_SPEED * 0.85 * dt;
    }
    // Offroad: grass and sand drag you down hard.
    const offroad = Math.abs(player.offset) > 1.08;
    if (offroad && player.speed > OFFROAD_LIMIT) {
      player.speed -= MAX_SPEED * 0.75 * dt;
      game.shake = Math.max(game.shake, 3.2);
      if (game.rng() < 0.7) {
        const pos = game.playerScreenPos;
        spawnParticle('smoke', pos.x + (game.rng() - 0.5) * pos.w * 0.7, pos.y - 4,
          (game.rng() - 0.5) * 90, -50 - game.rng() * 60, 0.5, 15);
      }
    } else if (Math.abs(player.offset) > 0.97 && player.speed > MAX_SPEED * 0.4) {
      game.shake = Math.max(game.shake, 1.4); // rumble-strip buzz
    }
    player.speed = clampNum(player.speed, -MAX_SPEED * 0.22, topSpeed);
    if (!input.braking() && player.speed < 0) player.speed = Math.min(0, player.speed + MAX_SPEED * 0.5 * dt);
  }

  // Advance along the lap.
  player.z = wrapDistance(player.z + player.speed * dt, track.trackLength);
  player.totalDistance += player.speed * dt;
  if (player.shieldTimer > 0) player.shieldTimer -= dt;
  if (game.magnetTimer > 0) game.magnetTimer -= dt;
  if (game.bumpCooldown > 0) game.bumpCooldown -= dt;

  handleRivalBumps();
  handlePickups();
  handleBananaHazards();
  handleLapEvents();
}

function handleRivalBumps() {
  if (game.bumpCooldown > 0) return;
  for (const rival of racers) {
    if (rival.isPlayer) continue;
    const dz = lapDelta(player.z, rival.z, track.trackLength);
    if (Math.abs(dz) < SEGMENT_LENGTH * 1.9 && Math.abs(player.offset - rival.offset) < 0.36) {
      const push = player.offset < rival.offset ? -1 : 1;
      player.offset = clampNum(player.offset + push * 0.22, -2.35, 2.35);
      rival.offset = clampNum(rival.offset - push * 0.14, -0.95, 0.95);
      if (player.speed > rival.speed) player.speed = rival.speed + MAX_SPEED * 0.06;
      game.shake = Math.max(game.shake, 4);
      game.bumpCooldown = 0.45;
      const pos = game.playerScreenPos;
      for (let i = 0; i < 8; i++) {
        spawnParticle('spark', pos.x + push * pos.w * 0.3, pos.y - pos.w * 0.22,
          push * (80 + game.rng() * 160), -60 - game.rng() * 120, 0.35, 7);
      }
      if (!game.muted) audio.hit();
      showMessage(`Bumped ${rival.name}!`, 1.1);
      break;
    }
  }
}

function nearSegment(itemSegment, reach = 1) {
  const segIndex = playerSegment().index;
  const n = track.segments.length;
  const diff = Math.min(
    Math.abs(itemSegment - segIndex),
    n - Math.abs(itemSegment - segIndex),
  );
  return diff <= reach;
}

function handlePickups() {
  // Item boxes: only consumed with an empty slot, respawn after 6 seconds.
  for (const box of track.itemBoxes) {
    if (!box.active) {
      if (game.raceTime >= box.respawnAt) box.active = true;
      continue;
    }
    if (game.item || !nearSegment(box.segment)) continue;
    if (Math.abs(player.offset - box.offset) < 0.4 && player.speed > 0) {
      box.active = false;
      box.respawnAt = game.raceTime + 6;
      game.item = rollItem(game.position, racers.length, game.rng);
      const def = ITEM_DEFS[game.item];
      showMessage(`${def.icon} ${def.name} — ${def.blurb}`, 2.4);
      spawnPickupSparkles(game.playerScreenPos.x, game.playerScreenPos.y);
      if (!game.muted) audio.pickup();
    }
  }
  // Coins: a small top-speed bonus per coin, magnet widens the grab radius.
  const magnet = game.magnetTimer > 0;
  for (const coin of track.coinRows) {
    if (coin.taken) continue;
    if (!nearSegment(coin.segment, magnet ? 3 : 1)) continue;
    const reach = magnet ? 1.05 : 0.34;
    if (Math.abs(player.offset - coin.offset) < reach && player.speed > 0) {
      coin.taken = true;
      game.coins += 1;
      if (game.coins % 10 === 0) showMessage(`🪙 ${game.coins} coins! Top speed up!`, 1.8);
      spawnPickupSparkles(game.playerScreenPos.x, game.playerScreenPos.y);
      if (!game.muted) audio.click();
    }
  }
}

function handleBananaHazards() {
  for (const banana of game.bananas) {
    if (!banana.active || banana.ownerGrace > game.raceTime) continue;
    const dz = lapDelta(player.z, banana.z, track.trackLength);
    if (Math.abs(dz) < SEGMENT_LENGTH * 0.8 && Math.abs(player.offset - banana.offset) < 0.3
      && player.speed > MAX_SPEED * 0.15 && player.spinTimer <= 0) {
      banana.active = false;
      if (player.shieldTimer > 0) {
        player.shieldTimer = 0;
        showMessage('🫧 Bubble Shield saved you!', 1.8);
        if (!game.muted) audio.pickup();
      } else {
        player.spinTimer = 1.15;
        game.shake = Math.max(game.shake, 5);
        showMessage('🍌 Banana spin-out!', 1.8);
        if (!game.muted) audio.hit();
      }
    }
  }
  game.bananas = game.bananas.filter((b) => b.active);
}

function handleLapEvents() {
  const lap = currentLap();
  if (lap !== game.prevLap) {
    const lapTime = game.raceTime - game.lapStartTime;
    game.lastLapTime = lapTime;
    if (game.bestLap === null || lapTime < game.bestLap) game.bestLap = lapTime;
    game.lapStartTime = game.raceTime;
    game.prevLap = lap;
    if (lap === TOTAL_LAPS) {
      showBanner('FINAL LAP!', `Lap ${formatTime(lapTime)} — bring it home!`, '#ff6b81');
      if (!game.muted) audio.lap();
    } else if (lap > 1) {
      showBanner(`LAP ${lap}/${TOTAL_LAPS}`, `Lap time ${formatTime(lapTime)}`, '#7bed9f');
      if (!game.muted) audio.lap();
    }
    setStatus(`Lap ${lap} of ${TOTAL_LAPS}. Position ${game.position}.`);
  }
  if (player.totalDistance >= TOTAL_LAPS * track.trackLength && game.state === 'race') {
    finishRace();
  }
}

function useHeldItem() {
  if (!game.item || game.state !== 'race') return;
  const item = game.item;
  game.item = null;
  if (item === 'chili') {
    player.boostTimer = Math.max(player.boostTimer, 2.6);
    showMessage('🌶️ CHILI BOOST!', 1.6);
    if (!game.muted) audio.boost();
  } else if (item === 'shield') {
    player.shieldTimer = 9;
    showMessage('🫧 Bubble Shield up!', 1.6);
    if (!game.muted) audio.pickup();
  } else if (item === 'banana') {
    game.bananas.push({
      z: wrapDistance(player.z - SEGMENT_LENGTH * 2.4, track.trackLength),
      offset: clampNum(player.offset, -0.9, 0.9),
      active: true,
      ownerGrace: game.raceTime + 1.2,
    });
    showMessage('🍌 Banana peel dropped!', 1.6);
    if (!game.muted) audio.click();
  } else if (item === 'magnet') {
    game.magnetTimer = 7;
    showMessage('🧲 Magnet Coins — coins fly to you!', 1.8);
    if (!game.muted) audio.pickup();
  }
}

function finishRace() {
  game.state = 'finished';
  game.finishBannerUntil = game.animTime + 2.4;
  player.finished = true;
  player.finishTime = game.raceTime;
  const order = computeRaceOrder(racers);
  game.position = order.indexOf(player) + 1;
  spawnConfettiBurst(canvas.width, 190);
  if (!game.muted) audio.finish();
  setStatus(`Finished in position ${game.position}.`);
  buildResults(order);
}

function buildResults(order) {
  const entries = order.map((racer) => {
    let time = racer.finishTime;
    let estimated = false;
    if (time === null || time === undefined) {
      const remaining = TOTAL_LAPS * track.trackLength - racer.totalDistance;
      const pace = Math.max(racer.speed, MAX_SPEED * 0.55);
      time = game.raceTime + Math.max(0, remaining) / pace;
      estimated = true;
    }
    return {
      position: 0,
      rank: 0,
      name: racer.name,
      time,
      finishTime: time,
      estimated,
      isPlayer: racer.isPlayer,
      player: racer.isPlayer,
      color: racer.look.body,
      body: racer.look.body,
      coins: racer.isPlayer ? game.coins : null,
    };
  });
  // Rank by (estimated) finish time so the table reads in time order.
  entries.sort((a, b) => a.time - b.time);
  entries.forEach((entry, i) => { entry.position = i + 1; entry.rank = i + 1; });
  game.results = entries;
  const playerEntry = entries.find((e) => e.isPlayer);
  if (playerEntry) game.position = playerEntry.position;
}

export function formatTime(seconds) {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '--:--.-';
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

function ordinal(n) {
  return ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'][n - 1] || `${n}th`;
}

// ---------------------------------------------------------------------------
// Per-frame update
// ---------------------------------------------------------------------------

function updateRace(dt) {
  game.raceTime += dt;
  updatePlayer(dt);
  for (const rival of racers) {
    if (rival.isPlayer) continue;
    updateRivalAi(rival, dt, {
      track,
      maxSpeed: MAX_SPEED,
      playerDistance: player.totalDistance,
      raceTime: game.raceTime,
      bananas: game.bananas,
      rng: game.rng,
      onBananaHit(racer) {
        const dz = Math.abs(lapDelta(player.z, racer.z, track.trackLength));
        if (dz < SEGMENT_LENGTH * 40) showMessage(`🍌 ${racer.name} slipped on a peel!`, 1.8);
      },
    });
  }
  const order = computeRaceOrder(racers);
  game.position = order.indexOf(player) + 1;
}

function updateFinished(dt) {
  // Victory coast: ease off, keep the world rolling, confetti keeps falling.
  player.speed = Math.max(MAX_SPEED * 0.3, player.speed - MAX_SPEED * 0.35 * dt);
  player.z = wrapDistance(player.z + player.speed * dt, track.trackLength);
  player.totalDistance += player.speed * dt;
  player.offset += (0 - player.offset) * Math.min(1, dt * 1.5);
  for (const rival of racers) {
    if (rival.isPlayer) continue;
    updateRivalAi(rival, dt, {
      track, maxSpeed: MAX_SPEED, playerDistance: player.totalDistance,
      raceTime: game.raceTime, bananas: game.bananas, rng: game.rng,
    });
  }
  if (game.animTime > game.finishBannerUntil && game.state === 'finished') {
    game.state = 'results';
  }
}

function handlePresses() {
  for (const press of input.drainPresses()) {
    if (press === 'mute') {
      game.muted = !game.muted;
      showMessage(game.muted ? '🔇 Sound off' : '🔊 Sound on', 1.2);
      continue;
    }
    if (press === 'pause' && (game.state === 'race' || game.state === 'countdown')) {
      game.paused = !game.paused;
      continue;
    }
    if (game.paused) continue;
    if (press === 'item') useHeldItem();
    if (press === 'restart' && game.state !== 'title') startCountdown();
    if (press === 'confirm') {
      if (game.state === 'title') startCountdown();
      else if (game.state === 'finished') game.state = 'results';
      else if (game.state === 'results') startCountdown();
    }
  }
}

function update(dt) {
  handlePresses();
  if (game.paused || game.frozen) return;
  game.animTime += dt;
  updateParticles(dt);
  game.shake = Math.max(0, game.shake - dt * 14);

  const seg = playerSegment();
  const speedPercent = clampNum(player.speed / MAX_SPEED, 0, 1.4);
  game.skyShift += seg.curve * speedPercent * dt * 0.55;
  game.hillShift += seg.curve * speedPercent * dt * 2.6;

  if (game.state === 'countdown') {
    game.countdown -= dt;
    const beep = Math.ceil(game.countdown);
    if (beep !== game.lastCountdownBeep && beep >= 1 && beep <= 3) {
      game.lastCountdownBeep = beep;
      if (!game.muted) audio.countdown(false);
    }
    // Revving on the grid: kart shudders, exhaust pops.
    player.steerVis = input.steerAxis() * 0.4;
    if (input.accelerating() && game.rng() < 0.5) {
      const pos = game.playerScreenPos;
      spawnParticle('smoke', pos.x + (game.rng() - 0.5) * 60, pos.y - 2,
        (game.rng() - 0.5) * 60, -40 - game.rng() * 50, 0.45, 11);
    }
    if (game.countdown <= 0) beginRace();
  } else if (game.state === 'race') {
    updateRace(dt);
  } else if (game.state === 'finished' || game.state === 'results') {
    updateFinished(dt);
    if (game.rng() < dt * 2.2) spawnConfettiBurst(canvas.width, 26);
  }

  if (!game.muted && !game.frozen) {
    const driving = game.state === 'race' || game.state === 'countdown' || game.state === 'finished';
    audio.engine(driving ? clampNum(Math.abs(player.speed) / (MAX_SPEED * 1.38), 0, 1) : 0,
      player.boostTimer > 0);
  }
}

// ---------------------------------------------------------------------------
// Drawing the frame + HUD state
// ---------------------------------------------------------------------------

function hudState() {
  const segIndex = playerSegment().index;
  const minimapIndex = (z) => {
    const idx = Math.floor(wrapDistance(z, track.trackLength) / SEGMENT_LENGTH);
    return Math.floor(idx / 6) % track.minimapPoints.length;
  };
  const itemDef = game.item ? ITEM_DEFS[game.item] : null;
  return {
    lap: currentLap(),
    totalLaps: TOTAL_LAPS,
    position: game.position,
    totalKarts: racers.length,
    speedKmh: Math.round(Math.abs(player.speed) / MAX_SPEED * 168),
    item: itemDef ? itemDef.name : null,
    itemIcon: itemDef ? itemDef.icon : null,
    raceTime: game.raceTime,
    bestLap: game.bestLap,
    progress01: clampNum(player.totalDistance / (TOTAL_LAPS * track.trackLength), 0, 1),
    minimap: {
      points: track.minimapPoints,
      playerIndex: minimapIndex(player.z),
      rivalIndexes: racers.filter((r) => !r.isPlayer).map((r) => minimapIndex(r.z)),
    },
    message: game.animTime < game.messageUntil ? game.message : '',
    // Timer would cover the gantry banner on the grid and at the finish.
    hideTime: game.state === 'countdown' || game.state === 'finished'
      || game.state === 'results' || SHOT === 'grid',
    hideFinal: game.state === 'finished' || game.state === 'results',
    boosting: player.boostTimer > 0,
    coins: game.coins,
    muted: game.muted,
  };
}

function draw() {
  const W = canvas.width;
  const H = canvas.height;
  const shakeX = game.shake ? (game.rng() - 0.5) * game.shake * 2 : 0;
  const shakeY = game.shake ? (game.rng() - 0.5) * game.shake * 1.4 : 0;
  const speedPercent = clampNum(player.speed / MAX_SPEED, 0, 1.4);
  const view = {
    W, H, track, racers, player,
    cameraZ: wrapDistance(player.z - PLAYER_Z, track.trackLength),
    playerX: player.offset,
    animTime: game.animTime,
    skyShift: game.skyShift,
    hillShift: game.hillShift,
    itemBoxes: track.itemBoxes,
    coins: track.coinRows,
    bananas: game.bananas,
    particles: game.particles,
    shakeX, shakeY,
    playerBoosting: player.boostTimer > 0,
    playerScreenLean: player.steerVis,
    playerBounce: Math.abs(player.speed) > MAX_SPEED * 0.1
      ? Math.sin(game.animTime * 26) * (Math.abs(player.offset) > 1.08 ? 3.4 : 1.1) : 0,
    speedLineIntensity: player.boostTimer > 0 ? clampNum((speedPercent - 0.75) * 2.2, 0, 1) : 0,
    lightsState: game.state === 'countdown'
      ? clampNum(4 - Math.ceil(game.countdown), 0, 3)
      : (game.state === 'race' && game.raceTime < 2.5 ? 'go' : (SHOT === 'grid' ? 'go' : null)),
  };
  renderScene(ctx, view);
  game.playerScreenPos = view.playerScreenPos || game.playerScreenPos;

  if (game.state === 'title') {
    drawTitleScreen(ctx, W, H, game.animTime, CONTROL_HELP);
    return;
  }

  drawHud(ctx, hudState(), W, H);

  if (game.state === 'countdown') {
    drawCountdown(ctx, Math.ceil(game.countdown), W, H);
  } else if (game.state === 'race' && game.animTime < game.goBannerUntil) {
    drawBigMessage(ctx, W, H, 'GO!', 'Floor it! 🌶️', '#2ed573', 1.15);
  }

  if (game.banner && game.animTime < game.banner.until && game.state === 'race') {
    drawBigMessage(ctx, W, H, game.banner.text, game.banner.sub, game.banner.color);
  }

  if (game.state === 'finished') {
    drawBigMessage(ctx, W, H, `FINISH ${ordinal(game.position)}!`,
      `Time ${formatTime(player.finishTime)} · 🪙 ${game.coins} coins — press ENTER for results`,
      game.position === 1 ? '#ffd93b' : '#7bed9f', 1.05);
    drawStandingsPanel(ctx, game.results, W, H);
  } else if (game.state === 'results') {
    drawResults(ctx, game.results, W, H);
  }

  if (game.paused) drawPauseOverlay(W, H);
}

function drawPauseOverlay(W, H) {
  ctx.fillStyle = 'rgba(10,18,32,0.55)';
  ctx.fillRect(0, 0, W, H);
  drawBigMessage(ctx, W, H, 'PAUSED', 'P — resume · R — restart · M — mute', '#a5d8ff');
}

// ---------------------------------------------------------------------------
// Screenshot staging: ?shot=grid|race|boost|finish&seed=1
// Deterministic frozen scenes that show the whole game at a glance.
// ---------------------------------------------------------------------------

function stageShot(shot) {
  resetRace();
  game.frozen = true;
  game.state = 'race';
  game.animTime = 12.34;
  const T = track.trackLength;

  const place = (racer, aheadOfPlayer, offset, speedFrac) => {
    racer.z = wrapDistance(player.z + aheadOfPlayer, T);
    racer.totalDistance = player.totalDistance + aheadOfPlayer;
    racer.offset = offset;
    racer.speed = MAX_SPEED * speedFrac;
    racer.steerVis = 0;
    racer.driftAngle = 0;
  };
  const rivals = racers.slice(1);
  const clearNearbyPickups = (reach = 7) => {
    const baseSeg = playerSegment().index;
    const n = track.segments.length;
    const near = (seg) => Math.min(Math.abs(seg - baseSeg), n - Math.abs(seg - baseSeg)) <= reach;
    for (const box of track.itemBoxes) if (near(box.segment)) box.active = false;
    for (const coin of track.coinRows) if (near(coin.segment)) coin.taken = true;
  };
  const injectPickupsAhead = (boxSegs = 20) => {
    clearNearbyPickups();
    const baseSeg = playerSegment().index;
    const n = track.segments.length;
    for (const [aheadSegs, offset] of [[boxSegs, -0.55], [boxSegs, 0], [boxSegs, 0.55], [boxSegs + 13, -0.4], [boxSegs + 13, 0.4]]) {
      track.itemBoxes.push({
        segment: (baseSeg + aheadSegs) % n, offset, active: true, respawnAt: 0, bobSeed: aheadSegs,
      });
    }
    for (let k = 0; k < 7; k++) {
      track.coinRows.push({
        segment: (baseSeg + 8 + k * 2) % n,
        offset: Math.sin(k * 0.8) * 0.5,
        taken: false,
        spinSeed: k * 1.1,
      });
    }
  };

  if (shot === 'grid') {
    // Player at the back, centred: all seven rivals in staggered rows ahead
    // under the gantry, so the full eight-kart grid reads in one frame.
    player.z = T - SEGMENT_LENGTH * 15.5;
    player.totalDistance = -SEGMENT_LENGTH * 15.5;
    player.offset = 0;
    player.speed = 0;
    // Columns alternate wide/narrow per row so no kart hides directly
    // behind the one in front — all eight heads + name labels countable.
    const gridRows = [
      [3.2, -0.58], [3.2, 0.44], [6.6, -0.24], [12.8, 0.6],
      [10.2, -0.66], [10.2, 0.18], [14.2, -0.08],
    ];
    rivals.forEach((rival, i) => {
      place(rival, SEGMENT_LENGTH * gridRows[i][0], gridRows[i][1], 0);
    });
    game.position = 8;
    game.raceTime = 0;
    game.message = '';
    game.messageUntil = Infinity;
    clearNearbyPickups(17); // no coins/boxes sitting on the grid
  } else if (shot === 'race') {
    // z=0.25: the S-curve — road visibly bending right, rivals close.
    player.z = T * (Number.parseFloat(params.get('z')) || 0.25);
    player.totalDistance = T + player.z;
    player.offset = 0.18;
    player.speed = MAX_SPEED * 0.88;
    player.steerVis = 0.45;
    place(rivals[0], SEGMENT_LENGTH * 7, -0.5, 0.9);
    place(rivals[1], SEGMENT_LENGTH * 11.5, 0.4, 0.92);
    place(rivals[2], SEGMENT_LENGTH * 16.5, -0.15, 0.94);
    place(rivals[3], -SEGMENT_LENGTH * 9, -0.5, 0.87);
    place(rivals[4], -SEGMENT_LENGTH * 14, 0.45, 0.86);
    place(rivals[5], -SEGMENT_LENGTH * 20, -0.2, 0.85);
    place(rivals[6], -SEGMENT_LENGTH * 27, 0.25, 0.84);
    rivals[0].shieldTimer = 5;
    game.position = 4;
    game.raceTime = 38.42;
    game.bestLap = 31.86;
    game.item = 'chili';
    game.coins = 12;
    game.message = '';
    game.messageUntil = Infinity;
    injectPickupsAhead();
  } else if (shot === 'boost') {
    // Esses (z=0.78): road bending right, controlled drift — small tilt,
    // wheels planted — while lapping a contested pack on the final lap.
    game.animTime = 10.12; // both exhaust flames near full flicker
    player.z = T * 0.78;
    player.totalDistance = T * 2 + player.z;
    player.offset = -0.18;
    player.speed = MAX_SPEED * 1.3;
    player.boostTimer = 1.4;
    player.steerVis = 0.55;
    player.driftAngle = 0.24;
    place(rivals[0], SEGMENT_LENGTH * 5, 0.2, 0.95);
    place(rivals[1], SEGMENT_LENGTH * 8.5, -0.62, 0.93);
    place(rivals[2], SEGMENT_LENGTH * 13, 0.02, 0.92);
    place(rivals[3], SEGMENT_LENGTH * 18, -0.3, 0.9);
    place(rivals[4], SEGMENT_LENGTH * 24, 0.55, 0.89);
    place(rivals[5], -SEGMENT_LENGTH * 14, -0.45, 0.88);
    place(rivals[6], -SEGMENT_LENGTH * 22, 0.3, 0.87);
    // Karts ahead are a lap down (being lapped): player still leads.
    for (const rival of rivals.slice(0, 5)) rival.totalDistance -= T;
    rivals[0].steerVis = 0.4;
    rivals[1].steerVis = -0.3;
    game.position = 1;
    game.raceTime = 71.08;
    game.bestLap = 30.94;
    game.item = 'banana';
    game.coins = 23;
    game.message = '';
    game.messageUntil = Infinity;
    clearNearbyPickups(30);
    injectPickupsAhead(20);
    // A dropped banana peel on the racing line, dead ahead-left.
    game.bananas.push({
      z: wrapDistance(player.z + SEGMENT_LENGTH * 5.2, T),
      offset: -0.55, active: true, ownerGrace: 0,
    });
    // Frozen drift smoke + sparks around the rear wheels.
    const cx = 662; const cy = 430;
    for (let i = 0; i < 19; i++) {
      const t = i / 19;
      game.particles.push({
        kind: 'smoke', x: cx - 90 - t * 175 + Math.sin(i * 2.7) * 14, y: cy - 8 - t * 40,
        vx: 0, vy: 0, life: 1, maxLife: 1, size: 10 + t * 17, rotation: 0, spin: 0,
      });
      if (i % 2 === 0) {
        game.particles.push({
          kind: 'spark', x: cx - 95 - t * 190, y: cy - 12 - t * 30,
          vx: -260 - t * 160, vy: -90, life: 1, maxLife: 1, size: 7, rotation: 0, spin: 0,
        });
      }
      // Exhaust sparkle trail streaming behind the kart.
      if (i % 2 === 0) game.particles.push({
        kind: 'sparkle', x: cx - 36 - t * 130 + Math.sin(i * 3.1) * 12, y: cy - 6 + t * 10,
        vx: 0, vy: 0, life: 1, maxLife: 1, size: 12 - t * 6, rotation: 0, spin: 0,
      });
    }
  } else if (shot === 'finish') {
    game.animTime = 10.12; // both exhaust flames near full flicker
    player.z = T - SEGMENT_LENGTH * 6;
    player.totalDistance = TOTAL_LAPS * T - SEGMENT_LENGTH * 6;
    player.offset = 0.05;
    player.speed = MAX_SPEED * 1.05;
    player.boostTimer = 0.8;
    player.steerVis = 0.15;
    place(rivals[0], -SEGMENT_LENGTH * 6, -0.55, 0.94);
    place(rivals[1], -SEGMENT_LENGTH * 10, 0.5, 0.93);
    place(rivals[2], -SEGMENT_LENGTH * 15, -0.2, 0.92);
    place(rivals[3], -SEGMENT_LENGTH * 20, 0.25, 0.9);
    place(rivals[4], -SEGMENT_LENGTH * 26, -0.6, 0.89);
    place(rivals[5], -SEGMENT_LENGTH * 32, 0.6, 0.88);
    place(rivals[6], -SEGMENT_LENGTH * 38, 0, 0.87);
    game.position = 1;
    game.raceTime = 94.36;
    game.bestLap = 30.41;
    game.coins = 31;
    game.state = 'finished';
    player.finished = true;
    player.finishTime = 94.36;
    game.finishBannerUntil = Infinity;
    buildResults(computeRaceOrder(racers)); // standings panel over the scene
    game.position = 1;
    clearNearbyPickups();
    // Frozen confetti rain.
    const rng = makeRng(4242);
    for (let i = 0; i < 170; i++) {
      game.particles.push({
        kind: 'confetti',
        x: rng() * 1280, y: rng() * 430,
        vx: 0, vy: 0, life: 2.4, maxLife: 2.4,
        size: 7 + rng() * 9,
        color: CONFETTI_COLORS[Math.floor(rng() * CONFETTI_COLORS.length)],
        rotation: rng() * Math.PI * 2, spin: 0,
      });
    }
  }
  setStatus(`Screenshot staging: ${shot}`);
}

// ---------------------------------------------------------------------------
// Boot + main loop
// ---------------------------------------------------------------------------

if (SHOT) {
  stageShot(SHOT);
} else {
  resetRace();
}

// Exposed for automated QA (headless checks drive the real game through this).
window.__kartGame = {
  game, track, racers, player, startCountdown, useHeldItem,
  press(action) {
    if (action === 'confirm' && game.state === 'title') startCountdown();
    if (action === 'item') useHeldItem();
  },
};

let lastTimestamp = performance.now();
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastTimestamp) / 1000));
  lastTimestamp = now;
  if (!game.frozen) update(dt);
  draw();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
