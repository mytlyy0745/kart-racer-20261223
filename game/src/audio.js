// Sunbeam Kart GP — pure WebAudio sound: engine, SFX and a cheerful music loop.
// No audio files, no network. Everything is synthesized with oscillators + noise.
// All methods are safe no-ops before resume() (the user gesture) and when muted.

export function createAudio() {
  let ctx = null;          // AudioContext, created lazily on resume()
  let master = null;       // master gain -> destination
  let musicGain = null;    // background music bus (low volume)
  let sfxGain = null;      // sound-effects bus
  let muted = false;
  let started = false;     // true once resume() has built the graph

  // --- Engine voice (persistent nodes, pitch tracks speed) ---
  let engineOsc = null;    // sawtooth "motor"
  let engineSub = null;     // square sub-oscillator one octave down, for body
  let engineFilter = null; // lowpass that opens up with speed
  let engineGain = null;
  let boostNoise = null;   // looped white-noise source for boost whoosh
  let boostFilter = null;  // bandpass swept while boosting
  let boostGain = null;
  let lastBoosting = false;

  // --- Music scheduler state ---
  let musicTimer = null;
  let nextNoteTime = 0;
  let stepIndex = 0;

  const clamp01 = (v) => Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0));
  const now = () => (ctx ? ctx.currentTime : 0);

  // ---------------------------------------------------------------- graph ---
  function buildAudioGraph() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.9;
    master.connect(ctx.destination);

    musicGain = ctx.createGain();
    musicGain.gain.value = 0.16; // keep music politely under the engine
    musicGain.connect(master);

    sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.9;
    sfxGain.connect(master);
    return true;
  }

  function startEngineVoice() {
    engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 420;
    engineFilter.Q.value = 4;

    engineGain = ctx.createGain();
    engineGain.gain.value = 0.0; // fades in via engine()
    engineFilter.connect(engineGain);
    engineGain.connect(sfxGain);

    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 70;
    engineOsc.connect(engineFilter);
    engineOsc.start();

    engineSub = ctx.createOscillator();
    engineSub.type = 'square';
    engineSub.frequency.value = 35;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.55;
    engineSub.connect(subGain);
    subGain.connect(engineFilter);
    engineSub.start();

    // Looped noise buffer reused for the boost whoosh.
    const len = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    boostNoise = ctx.createBufferSource();
    boostNoise.buffer = buffer;
    boostNoise.loop = true;
    boostFilter = ctx.createBiquadFilter();
    boostFilter.type = 'bandpass';
    boostFilter.frequency.value = 900;
    boostFilter.Q.value = 0.9;
    boostGain = ctx.createGain();
    boostGain.gain.value = 0;
    boostNoise.connect(boostFilter);
    boostFilter.connect(boostGain);
    boostGain.connect(sfxGain);
    boostNoise.start();
  }

  // ------------------------------------------------------------ tone helpers -
  // One enveloped oscillator note. The workhorse for every jingle below.
  function playTone({ freq, freqEnd, type = 'sine', at = 0, dur = 0.15, vol = 0.25, bus = sfxGain }) {
    if (!started || muted || !ctx) return;
    const t0 = now() + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + dur);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(gain);
    gain.connect(bus);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  // Short burst of filtered noise (thuds, whooshes, sparkle).
  function playNoiseBurst({ at = 0, dur = 0.25, vol = 0.3, freq = 800, freqEnd, type = 'lowpass', q = 0.8 }) {
    if (!started || muted || !ctx) return;
    const t0 = now() + at;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = q;
    filter.frequency.setValueAtTime(freq, t0);
    if (freqEnd) filter.frequency.exponentialRampToValueAtTime(Math.max(30, freqEnd), t0 + dur);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(vol, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(sfxGain);
    src.start(t0);
  }

  // Play a little melody: [[semitoneOffsetFromA4, startBeat, lengthBeats], ...]
  function playMelody(notes, { beat = 0.13, type = 'triangle', vol = 0.28, base = 440 } = {}) {
    for (const [semi, start, len] of notes) {
      playTone({
        freq: base * Math.pow(2, semi / 12),
        type, at: start * beat, dur: len * beat * 0.95, vol,
      });
    }
  }

  // ------------------------------------------------------------- music loop -
  // Cheerful C-major loop: bouncy lead over a I–V–vi–IV bass, 8th notes @ ~132bpm.
  // Lead is written as scale degrees (semitones from C5); 0 rests are null.
  const LEAD_MELODY = [
    0, null, 4, null, 7, null, 4, null,   // C E G E
    9, null, 7, null, 4, null, 2, null,   // A G E D
    0, null, 4, null, 7, null, 12, null,  // C E G C'
    11, null, 7, null, 4, null, 2, null,  // B G E D
    5, null, 9, null, 12, null, 9, null,  // F A C' A
    7, null, 4, null, 2, null, 4, null,   // G E D E
    0, null, 4, null, 7, null, 4, null,   // C E G E
    2, null, 2, null, 0, null, null, null,// D D C …
  ];
  // Bass roots per bar (semitones from C3): C, G, Am, F, F, G, C, G.
  const BASS_ROOTS = [0, 7, 9, 5, 5, 7, 0, 7];
  const STEP_SECONDS = 60 / 132 / 2; // 8th note at 132 BPM

  function scheduleMusicStep(step, time) {
    const at = Math.max(0, time - now());
    const lead = LEAD_MELODY[step % LEAD_MELODY.length];
    if (lead !== null && lead !== undefined) {
      // Bright triangle lead + a soft sine octave sparkle on top.
      playTone({ freq: 523.25 * Math.pow(2, lead / 12), type: 'triangle', at, dur: STEP_SECONDS * 1.7, vol: 0.5, bus: musicGain });
      playTone({ freq: 1046.5 * Math.pow(2, lead / 12), type: 'sine', at, dur: STEP_SECONDS * 1.1, vol: 0.12, bus: musicGain });
    }
    // Bass plays root on beats, fifth on the off-beats — classic kart bounce.
    const bar = Math.floor(step / 8) % BASS_ROOTS.length;
    const inBar = step % 8;
    if (inBar % 2 === 0) {
      const fifth = inBar === 4 || inBar === 6;
      const semi = BASS_ROOTS[bar] + (fifth ? 7 : 0);
      playTone({ freq: 130.81 * Math.pow(2, semi / 12), type: 'sine', at, dur: STEP_SECONDS * 1.8, vol: 0.85, bus: musicGain });
    }
    // Tiny hat tick on off-beats for forward motion.
    if (inBar % 2 === 1 && !muted) {
      const t0 = time;
      const len = Math.floor(ctx.sampleRate * 0.03);
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7000;
      const g = ctx.createGain();
      g.gain.value = 0.10;
      src.connect(hp); hp.connect(g); g.connect(musicGain);
      src.start(t0);
    }
  }

  function startMusicLoop() {
    if (!ctx || musicTimer) return;
    stepIndex = 0;
    nextNoteTime = now() + 0.06;
    // Lookahead scheduler: queue notes ~0.15s ahead so timing stays tight.
    musicTimer = setInterval(() => {
      if (!ctx || muted) return;
      while (nextNoteTime < now() + 0.15) {
        scheduleMusicStep(stepIndex, nextNoteTime);
        nextNoteTime += STEP_SECONDS;
        stepIndex++;
      }
    }, 40);
  }

  function stopMusicLoop() {
    if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
  }

  // ------------------------------------------------------------- public API -
  return {
    // Call from a user gesture (click / keydown). Builds the graph, starts
    // the engine voice and the music loop. Safe to call repeatedly.
    resume() {
      try {
        if (!ctx && !buildAudioGraph()) return;
        if (ctx.state === 'suspended') ctx.resume();
        if (!started) {
          started = true;
          startEngineVoice();
          startMusicLoop();
        } else if (!muted && !musicTimer) {
          startMusicLoop();
        }
      } catch (_) { /* audio is decoration — never break the game */ }
    },

    // Continuous engine sound. Call every frame with speed 0..1.
    engine(speed01, boosting) {
      if (!started || !ctx || !engineOsc) return;
      try {
        const s = clamp01(speed01);
        const t = now();
        // Idle putter ~65Hz rising to a ~340Hz scream; boost adds a lift.
        const freq = 65 + s * 250 + (boosting ? 45 : 0);
        engineOsc.frequency.setTargetAtTime(freq, t, 0.06);
        engineSub.frequency.setTargetAtTime(freq / 2, t, 0.06);
        engineFilter.frequency.setTargetAtTime(380 + s * 2400 + (boosting ? 900 : 0), t, 0.08);
        const targetVol = muted ? 0 : 0.045 + s * 0.075;
        engineGain.gain.setTargetAtTime(targetVol, t, 0.09);
        // Boost whoosh: noise band sweeps up while boosting, fades out after.
        if (boosting) {
          boostGain.gain.setTargetAtTime(muted ? 0 : 0.16, t, 0.08);
          boostFilter.frequency.setTargetAtTime(1600, t, 0.25);
        } else if (lastBoosting) {
          boostGain.gain.setTargetAtTime(0, t, 0.18);
          boostFilter.frequency.setTargetAtTime(700, t, 0.2);
        }
        lastBoosting = !!boosting;
      } catch (_) { /* ignore */ }
    },

    // Countdown beep. countdown(false) for 3/2/1, countdown(true) for GO!
    countdown(final) {
      if (final) {
        playTone({ freq: 880, type: 'square', dur: 0.55, vol: 0.20 });
        playTone({ freq: 1320, type: 'triangle', dur: 0.55, vol: 0.22 });
        playNoiseBurst({ dur: 0.3, vol: 0.08, freq: 3000, type: 'highpass' });
      } else {
        playTone({ freq: 440, type: 'square', dur: 0.18, vol: 0.16 });
        playTone({ freq: 440, type: 'triangle', dur: 0.18, vol: 0.18 });
      }
    },

    // Item pickup: quick happy arpeggio up.
    pickup() {
      playMelody([[12, 0, 1], [16, 1, 1], [19, 2, 1], [24, 3, 2.2]],
        { beat: 0.07, type: 'triangle', vol: 0.30 });
      playNoiseBurst({ dur: 0.12, vol: 0.05, freq: 6000, type: 'highpass' });
    },

    // Boost ignition: rising sweep + whoosh.
    boost() {
      playTone({ freq: 300, freqEnd: 1400, type: 'sawtooth', dur: 0.45, vol: 0.13 });
      playTone({ freq: 600, freqEnd: 2400, type: 'triangle', dur: 0.45, vol: 0.16 });
      playNoiseBurst({ dur: 0.5, vol: 0.20, freq: 500, freqEnd: 3200, type: 'bandpass', q: 1.1 });
    },

    // Collision thud: low sine drop + muffled noise crunch.
    hit() {
      playTone({ freq: 150, freqEnd: 45, type: 'sine', dur: 0.28, vol: 0.5 });
      playNoiseBurst({ dur: 0.22, vol: 0.32, freq: 900, freqEnd: 180, type: 'lowpass' });
      playTone({ freq: 90, freqEnd: 40, type: 'triangle', at: 0.02, dur: 0.3, vol: 0.35 });
    },

    // Lap complete jingle (also used for "final lap" moments).
    lap() {
      playMelody([[12, 0, 1.4], [16, 1.4, 1.4], [19, 2.8, 1.4], [24, 4.2, 3]],
        { beat: 0.11, type: 'triangle', vol: 0.30 });
      playMelody([[0, 0, 1.4], [4, 1.4, 1.4], [7, 2.8, 1.4], [12, 4.2, 3]],
        { beat: 0.11, type: 'sine', vol: 0.16 });
    },

    // Finish fanfare: triumphant arpeggio into a held chord.
    finish() {
      const notes = [[12, 0, 1.2], [16, 1.2, 1.2], [19, 2.4, 1.2], [24, 3.6, 2.4],
                     [19, 6, 1.2], [24, 7.2, 4.5]];
      playMelody(notes, { beat: 0.13, type: 'triangle', vol: 0.32 });
      playMelody(notes.map(([s, a, l]) => [s - 12, a, l]),
        { beat: 0.13, type: 'sine', vol: 0.18 });
      // Final chord shimmer: C–E–G–C.
      for (const semi of [12, 16, 19, 24]) {
        playTone({ freq: 440 * Math.pow(2, semi / 12), type: 'triangle', at: 1.55, dur: 0.9, vol: 0.14 });
      }
      playNoiseBurst({ at: 0.45, dur: 0.6, vol: 0.06, freq: 5000, type: 'highpass' });
    },

    // UI click blip.
    click() {
      playTone({ freq: 950, freqEnd: 700, type: 'triangle', dur: 0.07, vol: 0.22 });
    },

    // Mute/unmute everything, including stopping the music scheduler.
    setMuted(m) {
      muted = !!m;
      try {
        if (master && ctx) master.gain.setTargetAtTime(muted ? 0 : 0.9, now(), 0.03);
        if (muted) {
          stopMusicLoop();
          if (engineGain && ctx) engineGain.gain.setTargetAtTime(0, now(), 0.05);
          if (boostGain && ctx) boostGain.gain.setTargetAtTime(0, now(), 0.05);
        } else if (started) {
          startMusicLoop();
        }
      } catch (_) { /* ignore */ }
    },
  };
}
