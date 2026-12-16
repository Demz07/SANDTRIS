import { SCALE_HZ } from './audio.js';

// Sample-accurate 100% procedural stereo synthesizer for the 12.5s Sandtris cinematic title intro.
// Renders all 5 acts directly into Float32 stereo PCM channels and plays them via a native
// Web Audio AudioBufferSourceNode on SoundEngine's proven AudioContext, driving animation timing
// directly from AudioContext.currentTime for zero drift and reliable mobile playback.

const SAMPLE_RATE = 22050;
const DURATION_SEC = 12.6;
const TOTAL_SAMPLES = Math.floor(SAMPLE_RATE * DURATION_SEC);
const TWO_PI = Math.PI * 2;

let cachedChannels = null;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function addTone(left, right, {
  startSec,
  durationSec,
  startFreq,
  endFreq = startFreq,
  waveform = 'triangle',
  volume = 0.12,
  attackSec = 0.015,
  releaseSec = durationSec * 0.65,
  pan = 0,
  detuneRatio = 1,
}) {
  const startSample = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
  const length = Math.max(1, Math.floor(durationSec * SAMPLE_RATE));
  const endSample = Math.min(TOTAL_SAMPLES, startSample + length);
  const atkSamples = Math.max(1, Math.floor(attackSec * SAMPLE_RATE));
  const relStart = Math.max(atkSamples, length - Math.floor(releaseSec * SAMPLE_RATE));
  const relSamples = Math.max(1, length - relStart);

  const panClamped = clamp(pan, -0.9, 0.9);
  const gainL = volume * Math.cos(((panClamped + 1) * Math.PI) / 4);
  const gainR = volume * Math.sin(((panClamped + 1) * Math.PI) / 4);

  const freqStep = Math.pow(endFreq / Math.max(1, startFreq), 1 / length);
  let freq = startFreq;
  const invSr = TWO_PI / SAMPLE_RATE;
  let phaseA = 0;
  let phaseB = 0;

  for (let idx = startSample; idx < endSample; idx++) {
    const local = idx - startSample;
    const progress = local / length;
    phaseA += freq * invSr;
    if (detuneRatio !== 1) {
      phaseB += freq * detuneRatio * invSr;
    }
    freq *= freqStep;

    let sample = 0;
    if (waveform === 'sine') {
      sample = Math.sin(phaseA);
    } else if (waveform === 'triangle') {
      const norm = ((phaseA / TWO_PI) % 1 + 1) % 1;
      sample = 1 - 4 * Math.abs(norm - 0.5);
    } else {
      const bright = 1 - progress * 0.45;
      sample =
        (Math.sin(phaseA) +
          0.52 * bright * Math.sin(phaseA * 2) +
          0.3 * bright * Math.sin(phaseA * 3) +
          0.16 * bright * Math.sin(phaseA * 4)) *
        0.58;
    }

    if (detuneRatio !== 1) {
      sample = (sample + Math.sin(phaseB) * 0.55) * 0.72;
    }

    let env = 1;
    if (local < atkSamples) {
      env = local / atkSamples;
    } else if (local >= relStart) {
      const relPos = (local - relStart) / relSamples;
      env = Math.pow(Math.max(0, 1 - relPos), 1.8);
    }

    const out = sample * env;
    left[idx] += out * gainL;
    right[idx] += out * gainR;
  }
}

function addFmBell(left, right, {
  startSec,
  durationSec,
  freq,
  modRatio = 2.0,
  modIndex = 2.2,
  volume = 0.085,
  attackSec = 0.008,
  pan = 0,
}) {
  const startSample = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
  const length = Math.max(1, Math.floor(durationSec * SAMPLE_RATE));
  const endSample = Math.min(TOTAL_SAMPLES, startSample + length);
  const atkSamples = Math.max(1, Math.floor(attackSec * SAMPLE_RATE));

  const panClamped = clamp(pan, -0.9, 0.9);
  const gainL = volume * Math.cos(((panClamped + 1) * Math.PI) / 4);
  const gainR = volume * Math.sin(((panClamped + 1) * Math.PI) / 4);

  const carInc = (TWO_PI * freq) / SAMPLE_RATE;
  const modInc = (TWO_PI * freq * modRatio) / SAMPLE_RATE;
  let carPhase = 0;
  let modPhase = 0;

  for (let idx = startSample; idx < endSample; idx++) {
    const local = idx - startSample;
    const progress = local / length;
    carPhase += carInc;
    modPhase += modInc;

    const modEnv = modIndex * Math.exp(-progress * 4.2);
    const sample = Math.sin(carPhase + modEnv * Math.sin(modPhase));
    const ampEnv =
      local < atkSamples
        ? local / atkSamples
        : Math.exp(-((local - atkSamples) / Math.max(1, length - atkSamples)) * 5.2);

    const out = sample * ampEnv;
    left[idx] += out * gainL;
    right[idx] += out * gainR;
  }
}

function addFilteredNoise(left, right, {
  startSec,
  durationSec,
  startCutoff,
  endCutoff,
  volume = 0.12,
  attackSec = 0.015,
  pan = 0,
  seed = 1337,
}) {
  const startSample = Math.max(0, Math.floor(startSec * SAMPLE_RATE));
  const length = Math.max(1, Math.floor(durationSec * SAMPLE_RATE));
  const endSample = Math.min(TOTAL_SAMPLES, startSample + length);
  const atkSamples = Math.max(1, Math.floor(attackSec * SAMPLE_RATE));

  const panClamped = clamp(pan, -0.9, 0.9);
  const gainL = volume * Math.cos(((panClamped + 1) * Math.PI) / 4);
  const gainR = volume * Math.sin(((panClamped + 1) * Math.PI) / 4);

  let rng = seed >>> 0;
  let lp = 0;
  let hpPrev = 0;
  let hpOut = 0;

  for (let idx = startSample; idx < endSample; idx++) {
    const local = idx - startSample;
    const progress = local / length;

    rng = (rng * 1664525 + 1013904223) >>> 0;
    const white = (rng / 4294967296) * 2 - 1;

    const cutoff = startCutoff + (endCutoff - startCutoff) * progress;
    const alpha = clamp((TWO_PI * cutoff) / (TWO_PI * cutoff + SAMPLE_RATE), 0.01, 0.85);
    lp += alpha * (white - lp);

    hpOut = 0.92 * (hpOut + lp - hpPrev);
    hpPrev = lp;

    const env =
      local < atkSamples
        ? local / atkSamples
        : Math.pow(Math.max(0, 1 - (local - atkSamples) / Math.max(1, length - atkSamples)), 1.6);

    const out = hpOut * env;
    left[idx] += out * gainL;
    right[idx] += out * gainR;
  }
}

function applySimpleStereoReverb(left, right) {
  const tapL1 = Math.floor(0.067 * SAMPLE_RATE);
  const tapL2 = Math.floor(0.149 * SAMPLE_RATE);
  const tapR1 = Math.floor(0.083 * SAMPLE_RATE);
  const tapR2 = Math.floor(0.173 * SAMPLE_RATE);

  for (let idx = tapR2; idx < TOTAL_SAMPLES; idx++) {
    left[idx] += right[idx - tapL1] * 0.22 + left[idx - tapL2] * 0.14;
    right[idx] += left[idx - tapR1] * 0.22 + right[idx - tapR2] * 0.14;
  }
}

export function synthesizeIntroChannels() {
  if (cachedChannels) return cachedChannels;

  const left = new Float32Array(TOTAL_SAMPLES);
  const right = new Float32Array(TOTAL_SAMPLES);

  // Instant opening launch chime (0.01s) so tapping TAP TO START responds immediately
  [SCALE_HZ[0], SCALE_HZ[3], SCALE_HZ[5]].forEach((freq, idx) => {
    addFmBell(left, right, {
      startSec: 0.01 + idx * 0.045,
      durationSec: 0.65,
      freq,
      modRatio: 2.0,
      modIndex: 1.6,
      volume: 0.072,
      pan: (idx - 1) * 0.35,
    });
  });

  // ACT 1 (0.00s - 2.40s): Warm twilight desert pad bed + airy wind + loading sand sparkles
  const padNotes = [
    { freq: 73.42, vol: 0.1, pan: 0, wave: 'sine' },
    { freq: 146.83, vol: 0.09, pan: -0.22, wave: 'triangle' },
    { freq: 220.0, vol: 0.072, pan: 0.24, wave: 'triangle' },
    { freq: 293.66, vol: 0.058, pan: -0.38, wave: 'triangle' },
    { freq: 369.99, vol: 0.048, pan: 0.38, wave: 'sine' },
  ];
  for (const pad of padNotes) {
    addTone(left, right, {
      startSec: 0.02,
      durationSec: 12.15,
      startFreq: pad.freq,
      endFreq: pad.freq,
      waveform: pad.wave,
      volume: pad.vol,
      attackSec: 0.45,
      releaseSec: 1.8,
      pan: pad.pan,
      detuneRatio: 1.003,
    });
  }

  addFilteredNoise(left, right, {
    startSec: 0.05,
    durationSec: 4.5,
    startCutoff: 640,
    endCutoff: 1480,
    volume: 0.06,
    attackSec: 0.5,
    pan: 0,
    seed: 101,
  });

  // Loading sand bar sparkle ticks (0.40s -> 2.00s) + completion chime at 2.05s
  for (let step = 0; step < 8; step++) {
    const ratio = step / 7;
    addFmBell(left, right, {
      startSec: 0.4 + step * 0.2,
      durationSec: 0.24,
      freq: SCALE_HZ[2 + (step % 5)],
      modRatio: 2.0,
      modIndex: 1.5,
      volume: 0.06,
      pan: (ratio - 0.5) * 0.7,
    });
  }
  addFmBell(left, right, {
    startSec: 2.05,
    durationSec: 0.55,
    freq: SCALE_HZ[7],
    modRatio: 2.0,
    modIndex: 2.0,
    volume: 0.082,
    pan: 0,
  });

  // ACT 2 (2.40s - 4.80s): Hero spotlight heartbeats + dramatic rising charge swell
  [2.55, 3.27, 3.99].forEach((beatSec, idx) => {
    addTone(left, right, {
      startSec: beatSec,
      durationSec: 0.32,
      startFreq: 125 + idx * 14,
      endFreq: 48,
      waveform: 'triangle',
      volume: 0.24 + idx * 0.03,
      attackSec: 0.008,
      releaseSec: 0.28,
      pan: 0,
    });
  });

  addTone(left, right, {
    startSec: 2.65,
    durationSec: 2.15,
    startFreq: 146.83,
    endFreq: 293.66,
    waveform: 'sawtooth',
    volume: 0.115,
    attackSec: 0.45,
    releaseSec: 0.12,
    pan: 0,
    detuneRatio: 1.006,
  });
  addFilteredNoise(left, right, {
    startSec: 3.1,
    durationSec: 1.7,
    startCutoff: 700,
    endCutoff: 4200,
    volume: 0.085,
    attackSec: 0.4,
    pan: 0,
    seed: 202,
  });

  // ACT 3a (4.80s - 5.50s): Hero dash swoosh + MASSIVE SLAM AT EXACT 4.97s
  addFilteredNoise(left, right, {
    startSec: 4.8,
    durationSec: 0.18,
    startCutoff: 3800,
    endCutoff: 900,
    volume: 0.15,
    attackSec: 0.01,
    pan: 0,
    seed: 303,
  });
  addTone(left, right, {
    startSec: 4.97,
    durationSec: 0.56,
    startFreq: 195,
    endFreq: 40,
    waveform: 'triangle',
    volume: 0.44,
    attackSec: 0.004,
    releaseSec: 0.5,
    pan: 0,
  });
  addFilteredNoise(left, right, {
    startSec: 4.97,
    durationSec: 0.62,
    startCutoff: 4200,
    endCutoff: 580,
    volume: 0.3,
    attackSec: 0.004,
    pan: 0,
    seed: 404,
  });
  addFmBell(left, right, {
    startSec: 4.97,
    durationSec: 0.72,
    freq: SCALE_HZ[5],
    modRatio: 2.0,
    modIndex: 2.4,
    volume: 0.105,
    pan: 0,
  });

  // ACT 3b (5.55s - 7.45s): 4 Flanking V-formation blocks (exact impact at startAt + 0.40s)
  const volleySpecs = [
    { impactSec: 5.95, pan: -0.42, noteIdx: 2 },
    { impactSec: 6.32, pan: 0.38, noteIdx: 4 },
    { impactSec: 6.68, pan: -0.72, noteIdx: 5 },
    { impactSec: 7.04, pan: 0.72, noteIdx: 7 },
  ];
  volleySpecs.forEach((spec, idx) => {
    addFilteredNoise(left, right, {
      startSec: spec.impactSec - 0.15,
      durationSec: 0.15,
      startCutoff: 3200,
      endCutoff: 1100,
      volume: 0.085,
      attackSec: 0.008,
      pan: spec.pan,
      seed: 500 + idx,
    });
    addTone(left, right, {
      startSec: spec.impactSec,
      durationSec: 0.26,
      startFreq: 165 + idx * 14,
      endFreq: 46,
      waveform: 'triangle',
      volume: 0.3,
      attackSec: 0.004,
      releaseSec: 0.22,
      pan: spec.pan * 0.65,
    });
    addFilteredNoise(left, right, {
      startSec: spec.impactSec,
      durationSec: 0.28,
      startCutoff: 3600 + idx * 320,
      endCutoff: 880,
      volume: 0.17,
      attackSec: 0.004,
      pan: spec.pan,
      seed: 600 + idx,
    });
    addFmBell(left, right, {
      startSec: spec.impactSec,
      durationSec: 0.42,
      freq: SCALE_HZ[spec.noteIdx],
      modRatio: 2.0,
      modIndex: 2.0,
      volume: 0.082,
      pan: spec.pan,
    });
  });

  // ACT 4a (7.45s - 9.65s): Reverse-gravity sand levitation pentatonic harp swirl
  const harpSeq = [0, 1, 2, 3, 4, 5, 7, 8, 10, 12];
  harpSeq.forEach((scaleIdx, idx) => {
    addFmBell(left, right, {
      startSec: 7.45 + idx * 0.2,
      durationSec: 0.72,
      freq: SCALE_HZ[scaleIdx],
      modRatio: 2.0,
      modIndex: 1.9 + idx * 0.1,
      volume: 0.085,
      attackSec: 0.012,
      pan: Math.sin(idx * 0.9) * 0.7,
    });
  });
  addFilteredNoise(left, right, {
    startSec: 7.45,
    durationSec: 2.25,
    startCutoff: 1100,
    endCutoff: 5200,
    volume: 0.095,
    attackSec: 0.45,
    pan: 0,
    seed: 707,
  });

  // ACT 4b (9.75s EXACTLY): Grand SANDTRIS Title Lock-In Dmaj9 Cinema Chord + Octave Bells!
  addTone(left, right, {
    startSec: 9.75,
    durationSec: 2.6,
    startFreq: 146.83,
    endFreq: 73.42,
    waveform: 'triangle',
    volume: 0.32,
    attackSec: 0.015,
    releaseSec: 2.2,
    pan: 0,
  });

  const revealChord = [146.83, 220.0, 293.66, 369.99, 440.0, 554.37, 659.25];
  revealChord.forEach((freq, idx) => {
    const pan = (idx / (revealChord.length - 1) - 0.5) * 1.1;
    addTone(left, right, {
      startSec: 9.75 + idx * 0.024,
      durationSec: 2.45,
      startFreq: freq,
      endFreq: freq,
      waveform: idx < 2 ? 'triangle' : 'sawtooth',
      volume: 0.078,
      attackSec: 0.045,
      releaseSec: 1.75,
      pan,
      detuneRatio: 1.004,
    });
  });

  [SCALE_HZ[8], SCALE_HZ[10], SCALE_HZ[11], SCALE_HZ[12]].forEach((freq, idx) => {
    addFmBell(left, right, {
      startSec: 9.82 + idx * 0.085,
      durationSec: 1.65,
      freq,
      modRatio: 2.0,
      modIndex: 2.2,
      volume: 0.08,
      attackSec: 0.014,
      pan: (idx - 1.5) * 0.42,
    });
  });

  addFilteredNoise(left, right, {
    startSec: 9.75,
    durationSec: 1.1,
    startCutoff: 5400,
    endCutoff: 1400,
    volume: 0.115,
    attackSec: 0.015,
    pan: 0,
    seed: 808,
  });

  applySimpleStereoReverb(left, right);

  for (let idx = 0; idx < TOTAL_SAMPLES; idx++) {
    left[idx] = Math.tanh(left[idx] * 1.75);
    right[idx] = Math.tanh(right[idx] * 1.75);
  }

  cachedChannels = { left, right, sampleRate: SAMPLE_RATE, duration: DURATION_SEC };
  return cachedChannels;
}

export class IntroSoundscape {
  constructor(soundEngine) {
    this.sound = soundEngine;
    this.source = null;
    this.gainNode = null;
    this.stopped = false;
    this.started = false;
    this.audioStartTime = -1;
    this.audioBuffer = null;

    // Pre-synthesize the stereo procedural PCM channels right away while user views boot screen
    this.channels = synthesizeIntroChannels();
  }

  _targetGain() {
    if (this.sound?.musicMuted && this.sound?.sfxMuted) return 0;
    const vol = Math.max(
      this.sound?.musicMuted ? 0 : (this.sound?.musicVolume ?? 0.75),
      this.sound?.sfxMuted ? 0 : (this.sound?.sfxVolume ?? 0.85)
    );
    return clamp(vol * 0.92, 0, 1);
  }

  _buildAudioBuffer(ctx) {
    if (this.audioBuffer) return this.audioBuffer;
    const buf = ctx.createBuffer(2, this.channels.left.length, this.channels.sampleRate);
    buf.getChannelData(0).set(this.channels.left);
    buf.getChannelData(1).set(this.channels.right);
    this.audioBuffer = buf;
    return buf;
  }

  _launchNodeNow(ctx) {
    if (this.stopped || this.started || !ctx || !this.sound.introBus) return false;
    const targetGain = this._targetGain();
    if (targetGain <= 0.001) return false;

    const buffer = this._buildAudioBuffer(ctx);
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(targetGain, ctx.currentTime);

    source.connect(gain);
    gain.connect(this.sound.introBus);

    this.source = source;
    this.gainNode = gain;
    this.started = true;
    this.audioStartTime = ctx.currentTime;

    source.onended = () => {
      try {
        source.disconnect();
        gain.disconnect();
      } catch {
        // Ignore
      }
    };
    source.start(this.audioStartTime, 0);
    return true;
  }

  playFromStart() {
    if (this.stopped || this.started) return false;
    if (!this.sound?.unlock?.()) return false;
    const ctx = this.sound.ctx;
    if (!ctx) return false;

    if (ctx.state === 'running') {
      return this._launchNodeNow(ctx);
    }

    // Resume inside user click gesture, then launch & lock audioStartTime the instant it runs
    const res = ctx.resume();
    if (res && typeof res.then === 'function') {
      res
        .then(() => {
          if (!this.stopped && !this.started && ctx.state === 'running') {
            this._launchNodeNow(ctx);
          }
        })
        .catch(() => {});
    }
    return true;
  }

  // Returns hardware-clock-locked elapsed time in seconds so visuals never drift from sound
  getSyncedElapsed(fallbackElapsed) {
    const ctx = this.sound?.ctx;
    if (this.started && !this.stopped && ctx && ctx.state === 'running' && this.audioStartTime >= 0) {
      return Math.max(0, ctx.currentTime - this.audioStartTime);
    }
    return fallbackElapsed;
  }

  fadeOutAndStop(fadeSec = 0.32) {
    if (this.stopped) return;
    this.stopped = true;

    const ctx = this.sound?.ctx;
    const source = this.source;
    const gain = this.gainNode;
    this.source = null;
    this.gainNode = null;

    if (gain && ctx) {
      const now = ctx.currentTime;
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0.0001, now, Math.max(0.03, fadeSec * 0.28));
    }

    if (source) {
      setTimeout(() => {
        try {
          source.stop();
        } catch {
          // Ignore already stopped
        }
        try {
          source.disconnect();
          gain?.disconnect();
        } catch {
          // Ignore
        }
      }, Math.ceil((fadeSec + 0.08) * 1000));
    }
  }
}
