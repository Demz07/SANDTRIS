export const SCALE_HZ = [
  293.66, // D4
  329.63, // E4
  369.99, // F#4
  440.0,  // A4
  493.88, // B4
  587.33, // D5
  659.25, // E5
  739.99, // F#5
  880.0,  // A5
  987.77, // B5
  1174.66, // D6
  1318.51, // E6
  1479.98, // F#6
];

const MAX_ACTIVE_VOICES = 24;

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.sfxBus = null;
    this.sfxDryBus = null;
    this.sfxWetBus = null;
    this.sfxEchoBus = null;
    this.reverbBus = null;
    this.delayBus = null;
    this.musicBus = null;
    this.musicFilter = null;
    this.introBus = null;

    this.sfxMuted = false;
    this.musicMuted = false;
    this.sfxVolume = 0.85;
    this.musicVolume = 0.75;
    this.noiseBuffer = null;
    this.pinkNoiseBuffer = null;

    this.activeVoices = 0;
    this.lastMoveAt = 0;
    this.lastFlowSoundAt = 0;
    this.sandVoices = new Set();
    this.lastDangerAt = 0;
    this.lastSoftDropAt = 0;
    this.lastClearBurstAt = 0;
    this.clearQuietUntil = 0;
    this.moveStepIndex = 0;
    this.matchStreak = 0;
  }

  get muted() {
    return this.sfxMuted;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();

      this.master = this.ctx.createGain();
      this.master.gain.value = 0.92;
      this.master.connect(this.ctx.destination);

      const sfxCompressor = this.ctx.createDynamicsCompressor();
      sfxCompressor.threshold.value = -15;
      sfxCompressor.knee.value = 24;
      sfxCompressor.ratio.value = 3.0;
      sfxCompressor.attack.value = 0.008;
      sfxCompressor.release.value = 0.16;

      const airEq = this.ctx.createBiquadFilter();
      airEq.type = 'highshelf';
      airEq.frequency.value = 4600;
      airEq.gain.value = 1.4;

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this._effectiveSfxGain();
      this.sfxBus.connect(airEq);
      airEq.connect(sfxCompressor);
      sfxCompressor.connect(this.master);

      this.sfxDryBus = this.ctx.createGain();
      this.sfxDryBus.gain.value = 0.95;
      this.sfxDryBus.connect(this.sfxBus);

      // Lightweight dual-tap shimmer network (replaces heavy real-time stereo ConvolverNode)
      this.reverbBus = this.ctx.createGain();
      this.reverbBus.gain.value = 0.2;
      const revTapA = this.ctx.createDelay(0.25);
      revTapA.delayTime.value = 0.067;
      const revTapB = this.ctx.createDelay(0.25);
      revTapB.delayTime.value = 0.113;
      const revFeedback = this.ctx.createGain();
      revFeedback.gain.value = 0.24;
      const revLpf = this.ctx.createBiquadFilter();
      revLpf.type = 'lowpass';
      revLpf.frequency.value = 3600;
      this.reverbBus.connect(revTapA);
      this.reverbBus.connect(revTapB);
      revTapA.connect(revLpf);
      revTapB.connect(revLpf);
      revLpf.connect(revFeedback);
      revFeedback.connect(revTapA);
      revLpf.connect(this.sfxBus);

      this.delayBus = this.ctx.createGain();
      this.delayBus.gain.value = 0.15;
      const delayNode = this.ctx.createDelay(0.5);
      delayNode.delayTime.value = 0.147;
      const delayFeedback = this.ctx.createGain();
      delayFeedback.gain.value = 0.22;
      const delayFilter = this.ctx.createBiquadFilter();
      delayFilter.type = 'lowpass';
      delayFilter.frequency.value = 3200;

      this.delayBus.connect(delayNode);
      delayNode.connect(delayFilter);
      delayFilter.connect(delayFeedback);
      delayFeedback.connect(delayNode);
      delayFilter.connect(this.sfxBus);

      this.sfxWetBus = this.ctx.createGain();
      this.sfxWetBus.gain.value = 0.95;
      this.sfxWetBus.connect(this.sfxBus);
      this.sfxWetBus.connect(this.reverbBus);

      this.sfxEchoBus = this.ctx.createGain();
      this.sfxEchoBus.gain.value = 0.95;
      this.sfxEchoBus.connect(this.sfxBus);
      this.sfxEchoBus.connect(this.reverbBus);
      this.sfxEchoBus.connect(this.delayBus);

      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 7500;
      this.musicFilter.Q.value = 0.7;

      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this._effectiveMusicGain();
      this.musicBus.connect(this.musicFilter);
      this.musicFilter.connect(this.master);

      this.introBus = this.ctx.createGain();
      this.introBus.gain.value = 1.0;
      this.introBus.connect(this.master);

      this.noiseBuffer = this._createWhiteNoiseBuffer(0.7);
      this.pinkNoiseBuffer = this._createPinkNoiseBuffer(0.7);
    }

    if (this.ctx && this.ctx.state !== 'running') {
      this.ctx.resume().catch(() => {});
    }
    return Boolean(this.ctx);
  }

  _effectiveSfxGain() {
    return this.sfxMuted ? 0 : Math.max(0, Math.min(1, this.sfxVolume)) * 0.96;
  }

  _effectiveMusicGain() {
    return this.musicMuted ? 0 : Math.max(0, Math.min(1, this.musicVolume)) * 0.52;
  }

  setSfxVolume(volume) {
    const clamped = Math.max(0, Math.min(1, Number(volume) || 0));
    this.sfxVolume = clamped;
    this.sfxMuted = clamped <= 0.001;
    if (this.sfxMuted) this.stopSandSounds();
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this._effectiveSfxGain(), this.ctx.currentTime, 0.015);
    }
    return this.sfxVolume;
  }

  setMusicVolume(volume) {
    const clamped = Math.max(0, Math.min(1, Number(volume) || 0));
    this.musicVolume = clamped;
    this.musicMuted = clamped <= 0.001;
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(this._effectiveMusicGain(), this.ctx.currentTime, 0.025);
    }
    return this.musicVolume;
  }

  setSfxMuted(muted) {
    this.sfxMuted = Boolean(muted);
    if (this.sfxMuted) this.stopSandSounds();
    if (!this.sfxMuted && this.sfxVolume <= 0.001) {
      this.sfxVolume = 0.75;
    }
    if (this.sfxBus && this.ctx) {
      this.sfxBus.gain.setTargetAtTime(this._effectiveSfxGain(), this.ctx.currentTime, 0.015);
    }
    return this.sfxMuted;
  }

  toggleSfxMute() {
    return this.setSfxMuted(!this.sfxMuted);
  }

  toggleMute() {
    return this.toggleSfxMute();
  }

  setMusicMuted(muted) {
    this.musicMuted = Boolean(muted);
    if (!this.musicMuted && this.musicVolume <= 0.001) {
      this.musicVolume = 0.7;
    }
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(this._effectiveMusicGain(), this.ctx.currentTime, 0.03);
    }
    return this.musicMuted;
  }

  toggleMusicMute() {
    return this.setMusicMuted(!this.musicMuted);
  }

  fadeInMusic(durationSec = 0.45) {
    if (!this.musicBus || !this.ctx || this.musicMuted) return;
    const now = this.ctx.currentTime;
    const target = this._effectiveMusicGain();
    if (target <= 0.0001) return;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setValueAtTime(0.0001, now);
    this.musicBus.gain.linearRampToValueAtTime(target, now + Math.max(0.05, durationSec));
  }

  duckMusic(depth = 0.52, holdSec = 0.36) {
    if (!this.musicBus || !this.ctx || this.musicMuted) return;
    const now = this.ctx.currentTime;
    const baseGain = this._effectiveMusicGain();
    if (baseGain <= 0.0001) return;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setTargetAtTime(baseGain * depth, now, 0.02);
    this.musicBus.gain.setTargetAtTime(baseGain, now + holdSec, 0.14);
  }

  setMusicMuffled(muffled) {
    if (!this.musicFilter || !this.ctx) return;
    const now = this.ctx.currentTime;
    this.musicFilter.frequency.setTargetAtTime(muffled ? 650 : 7500, now, 0.09);
  }

  _haptic(pattern) {
    if (this.sfxMuted) return;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      try {
        navigator.vibrate(pattern);
      } catch {
        // Ignore unsupported browsers
      }
    }
  }

  _createWhiteNoiseBuffer(seconds) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let idx = 0; idx < length; idx++) {
      data[idx] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  _createPinkNoiseBuffer(seconds) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let idx = 0; idx < length; idx++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[idx] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    }
    return buffer;
  }

  _createReverbImpulse(duration, decay) {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);
    const impulse = this.ctx.createBuffer(2, length, sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const data = impulse.getChannelData(channel);
      for (let idx = 0; idx < length; idx++) {
        const env = Math.pow(1 - idx / length, decay);
        data[idx] = (Math.random() * 2 - 1) * env;
      }
    }
    return impulse;
  }

  _acquireVoice(priority = false) {
    if (this.sfxMuted || !this.ctx) return false;
    if (!priority && this.activeVoices >= MAX_ACTIVE_VOICES) return false;
    if (priority && this.activeVoices >= MAX_ACTIVE_VOICES + 8) return false;
    this.activeVoices++;
    return true;
  }

  _releaseVoice(nodes) {
    this.activeVoices = Math.max(0, this.activeVoices - 1);
    for (const node of nodes) {
      try {
        node.disconnect();
      } catch {
        // Already disconnected
      }
    }
  }

  _connectSfx(node, { bus = 'wet', pan = 0 } = {}) {
    const target =
      bus === 'dry' ? this.sfxDryBus : bus === 'echo' ? this.sfxEchoBus : this.sfxWetBus;
    if (typeof this.ctx.createStereoPanner === 'function' && Math.abs(pan) > 0.02) {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.82, Math.min(0.82, pan));
      node.connect(panner);
      panner.connect(target);
      return panner;
    }
    node.connect(target);
    return null;
  }

  _analogVoice({
    freq,
    endFreq = freq,
    duration = 0.18,
    type = 'triangle',
    detuneCents = 5,
    cutoffStart = 2600,
    cutoffEnd = 680,
    q = 1.8,
    volume = 0.08,
    attack = 0.01,
    delayOffset = 0,
    bus = 'wet',
    pan = 0,
    dual = false,
    priority = false,
  }) {
    if (!this._acquireVoice(priority)) return;
    const now = this.ctx.currentTime + delayOffset;
    const nodes = [];

    const oscA = this.ctx.createOscillator();
    oscA.type = type;
    oscA.frequency.setValueAtTime(Math.max(24, freq), now);
    if (endFreq !== freq) {
      oscA.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), now + duration);
    }
    nodes.push(oscA);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = q;
    filter.frequency.setValueAtTime(cutoffStart, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(120, cutoffEnd), now + duration);
    nodes.push(filter);

    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(volume, now + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    nodes.push(amp);

    oscA.connect(filter);
    let oscB = null;
    if (dual) {
      oscB = this.ctx.createOscillator();
      oscB.type = type === 'sawtooth' ? 'triangle' : 'sine';
      oscB.frequency.setValueAtTime(Math.max(24, freq), now);
      oscA.detune.value = -detuneCents;
      oscB.detune.value = detuneCents;
      if (endFreq !== freq) {
        oscB.frequency.exponentialRampToValueAtTime(Math.max(24, endFreq), now + duration);
      }
      oscB.connect(filter);
      nodes.push(oscB);
    }

    filter.connect(amp);
    const panner = this._connectSfx(amp, { bus, pan });
    if (panner) nodes.push(panner);

    oscA.onended = () => this._releaseVoice(nodes);
    oscA.start(now);
    oscA.stop(now + duration + 0.03);
    if (oscB) {
      oscB.start(now);
      oscB.stop(now + duration + 0.03);
    }
  }

  _fmBell({
    freq,
    ratio = 2.0,
    modDepth = 120,
    duration = 0.24,
    volume = 0.07,
    attack = 0.006,
    delayOffset = 0,
    bus = 'echo',
    pan = 0,
    priority = false,
  }) {
    if (!this._acquireVoice(priority)) return;
    const now = this.ctx.currentTime + delayOffset;

    const carrier = this.ctx.createOscillator();
    const mod = this.ctx.createOscillator();
    const modGain = this.ctx.createGain();
    const amp = this.ctx.createGain();

    carrier.type = 'sine';
    mod.type = 'sine';
    carrier.frequency.setValueAtTime(Math.max(30, freq), now);
    mod.frequency.setValueAtTime(Math.max(30, freq * ratio), now);

    modGain.gain.setValueAtTime(modDepth, now);
    modGain.gain.exponentialRampToValueAtTime(0.5, now + duration * 0.6);

    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(volume, now + attack);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(amp);

    const nodes = [carrier, mod, modGain, amp];
    const panner = this._connectSfx(amp, { bus, pan });
    if (panner) nodes.push(panner);

    carrier.onended = () => this._releaseVoice(nodes);
    carrier.start(now);
    mod.start(now);
    carrier.stop(now + duration + 0.03);
    mod.stop(now + duration + 0.03);
  }

  _sandGrain({
    duration = 0.08,
    startFreq = 3400,
    endFreq = 1600,
    q = 2.0,
    volume = 0.07,
    delayOffset = 0,
    pink = false,
    bus = 'dry',
    pan = 0,
    attack = 0.006,
    priority = false,
    trackSand = false,
  }) {
    const buf = pink ? this.pinkNoiseBuffer : this.noiseBuffer;
    if (!buf || !this._acquireVoice(priority)) return;

    const now = this.ctx.currentTime + delayOffset;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const offset = Math.random() * Math.max(0.01, buf.duration - duration - 0.02);

    const bandpass = this.ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.frequency.setValueAtTime(startFreq, now);
    if (endFreq !== startFreq) {
      bandpass.frequency.exponentialRampToValueAtTime(Math.max(140, endFreq), now + duration);
    }
    bandpass.Q.value = q;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(bandpass);
    bandpass.connect(gain);

    const nodes = [src, bandpass, gain];
    const panner = this._connectSfx(gain, { bus, pan });
    if (panner) nodes.push(panner);

    const sandVoice = trackSand ? { src, gain } : null;
    if (sandVoice) this.sandVoices.add(sandVoice);
    src.onended = () => {
      if (sandVoice) this.sandVoices.delete(sandVoice);
      this._releaseVoice(nodes);
    };
    src.start(now, offset, duration + 0.02);
  }

  playClick() {
    this._fmBell({
      freq: 587.33,
      ratio: 2.0,
      modDepth: 55,
      duration: 0.06,
      volume: 0.055,
      attack: 0.003,
      bus: 'wet',
      priority: true,
    });
  }

  playStart() {
    const chord = [SCALE_HZ[0], SCALE_HZ[2], SCALE_HZ[3], SCALE_HZ[5]];
    chord.forEach((freq, idx) => {
      this._fmBell({
        freq,
        ratio: 2.0,
        modDepth: 95,
        duration: 0.36,
        volume: 0.055,
        attack: 0.01,
        delayOffset: idx * 0.048,
        bus: 'echo',
        pan: (idx - 1.5) * 0.3,
        priority: true,
      });
    });
  }

  playIntroDash(index = 0, pan = 0) {
    const base = SCALE_HZ[Math.min(SCALE_HZ.length - 1, 1 + index)];
    this._analogVoice({
      freq: 150 + index * 14,
      endFreq: 48,
      duration: 0.12,
      type: 'sine',
      cutoffStart: 850,
      cutoffEnd: 160,
      q: 1.2,
      volume: 0.14,
      attack: 0.004,
      bus: 'dry',
      pan: pan * 0.5,
      priority: true,
    });
    this._sandGrain({
      duration: 0.14,
      startFreq: 3200 + index * 320,
      endFreq: 1100,
      q: 1.4,
      volume: 0.075,
      pink: true,
      bus: 'wet',
      pan,
      attack: 0.006,
      priority: true,
    });
    this._fmBell({
      freq: base,
      ratio: 2.0,
      modDepth: 85,
      duration: 0.22,
      volume: 0.042,
      attack: 0.008,
      bus: 'echo',
      pan,
      priority: true,
    });
  }

  playIntroTitleImpact() {
    const chord = [SCALE_HZ[0], SCALE_HZ[2], SCALE_HZ[3], SCALE_HZ[5], SCALE_HZ[8]];
    chord.forEach((freq, idx) => {
      this._fmBell({
        freq,
        ratio: 2.0,
        modDepth: 110,
        duration: 0.55,
        volume: 0.048,
        attack: 0.016,
        delayOffset: idx * 0.036,
        bus: 'echo',
        pan: (idx - 2) * 0.28,
        priority: true,
      });
    });
  }

  playMove() {
    if (this.sfxMuted || !this.ctx) return;
    const nowMs = performance.now();
    if (nowMs - this.lastMoveAt < 58) return;
    this.lastMoveAt = nowMs;
    if (!this._acquireVoice(false)) return;

    const note = SCALE_HZ[this.moveStepIndex % 5];
    this.moveStepIndex = (this.moveStepIndex + 1) % 5;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const amp = this.ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(note * 0.72, now);
    osc.frequency.exponentialRampToValueAtTime(note * 0.78, now + 0.044);

    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.linearRampToValueAtTime(0.062, now + 0.005);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + 0.044);

    osc.connect(amp);
    amp.connect(this.sfxDryBus);

    const nodes = [osc, amp];
    osc.onended = () => this._releaseVoice(nodes);
    osc.start(now);
    osc.stop(now + 0.056);
  }

  playSoftDropTick() {
    if (this.sfxMuted || !this.ctx) return;
    const now = performance.now();
    if (now - this.lastSoftDropAt < 78) return;
    this.lastSoftDropAt = now;
    this._sandGrain({
      duration: 0.022,
      startFreq: 3000 + Math.random() * 600,
      endFreq: 1900,
      q: 2.6,
      volume: 0.02,
      pink: true,
      bus: 'dry',
      pan: 0,
    });
  }

  playRotate(pan = 0) {
    this._analogVoice({
      freq: 369.99,
      endFreq: 587.33,
      duration: 0.078,
      type: 'triangle',
      cutoffStart: 2600,
      cutoffEnd: 1200,
      q: 3.2,
      volume: 0.068,
      attack: 0.004,
      bus: 'wet',
      pan,
    });
    this._fmBell({
      freq: 880,
      ratio: 3.0,
      modDepth: 80,
      duration: 0.065,
      volume: 0.032,
      attack: 0.004,
      delayOffset: 0.018,
      bus: 'wet',
      pan,
    });
  }

  playHold() {
    this._fmBell({
      freq: 440,
      ratio: 2.0,
      modDepth: 95,
      duration: 0.095,
      volume: 0.055,
      attack: 0.005,
      bus: 'wet',
    });
    this._fmBell({
      freq: 587.33,
      ratio: 2.0,
      modDepth: 85,
      duration: 0.13,
      volume: 0.05,
      attack: 0.006,
      delayOffset: 0.05,
      bus: 'wet',
    });
  }

  playLand(hard = false, matchedColor = false, pan = 0) {
    this._haptic(hard ? 16 : 8);

    this._analogVoice({
      freq: hard ? 160 : 128,
      endFreq: hard ? 44 : 58,
      duration: hard ? 0.13 : 0.085,
      type: 'sine',
      cutoffStart: 850,
      cutoffEnd: 180,
      q: 1.2,
      volume: hard ? 0.19 : 0.11,
      attack: 0.004,
      bus: 'dry',
      pan: pan * 0.35,
      priority: true,
    });

    this._sandGrain({
      duration: hard ? 0.22 : 0.16,
      startFreq: hard ? 2350 : 2650,
      endFreq: 740,
      q: 1.15,
      volume: hard ? 0.15 : 0.1,
      pink: true,
      bus: 'wet',
      pan,
      attack: 0.007,
      priority: true,
    });

    const specks = hard ? 4 : 2;
    for (let idx = 0; idx < specks; idx++) {
      const spreadPan = Math.max(-0.8, Math.min(0.8, pan + (Math.random() - 0.5) * 0.7));
      this._sandGrain({
        duration: 0.028 + Math.random() * 0.022,
        startFreq: 3500 + Math.random() * 3200,
        endFreq: 1650 + Math.random() * 900,
        q: 3.2,
        volume: (hard ? 0.048 : 0.032) * (1 - idx * 0.14),
        delayOffset: 0.024 + idx * 0.028,
        bus: 'dry',
        pan: spreadPan,
        attack: 0.004,
      });
    }

    if (matchedColor) {
      const idx = Math.min(6, 3 + (this.matchStreak % 4));
      this.matchStreak++;
      this._fmBell({
        freq: SCALE_HZ[idx],
        ratio: 2.0,
        modDepth: 110,
        duration: 0.19,
        volume: 0.052,
        attack: 0.006,
        delayOffset: 0.014,
        bus: 'echo',
        pan,
      });
      this._fmBell({
        freq: SCALE_HZ[idx + 2],
        ratio: 2.0,
        modDepth: 90,
        duration: 0.24,
        volume: 0.038,
        attack: 0.008,
        delayOffset: 0.052,
        bus: 'echo',
        pan: pan * 0.65,
      });
    } else {
      this.matchStreak = 0;
    }
  }

  // A low, dry wash behind the impact: generated from the shared noise buffer.
  playSandDrop(hard = false, pan = 0) {
    if (this.sfxMuted || !this.ctx) return;
    this.stopSandSounds();
    this._sandGrain({
      duration: hard ? 0.38 : 0.27,
      startFreq: hard ? 1800 : 1550,
      endFreq: 600,
      q: 0.7,
      volume: hard ? 0.085 : 0.055,
      pink: true,
      bus: 'dry',
      pan: pan * 0.55,
      attack: 0.018,
      trackSand: true,
    });
  }

  stopSandSounds() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    for (const voice of this.sandVoices) {
      voice.gain.gain.cancelScheduledValues(now);
      voice.gain.gain.setTargetAtTime(0.0001, now, 0.008);
      try { voice.src.stop(now + 0.04); } catch { /* Already stopped. */ }
    }
    this.sandVoices.clear();
  }

  updateSandFlow(movedGrains) {
    if (this.sfxMuted || !this.ctx || movedGrains < 16) return;
    const now = performance.now();
    if (now < this.clearQuietUntil) return;
    const interval = Math.max(78, 125 - Math.min(movedGrains, 260) * 0.18);
    if (now - this.lastFlowSoundAt < interval) return;
    this.lastFlowSoundAt = now;

    const intensity = Math.min(1, (movedGrains - 12) / 220);
    const freq = 3500 + Math.random() * 2600;

    this._sandGrain({
      duration: 0.03 + intensity * 0.02,
      startFreq: freq,
      endFreq: freq * 0.65,
      q: 2.8 + Math.random() * 1.2,
      volume: 0.016 + intensity * 0.025,
      pink: Math.random() > 0.45,
      bus: 'dry',
      pan: 0,
      attack: 0.004,
      trackSand: true,
    });
  }

  playClearStart(combo = 1, grainCount = 400) {
    this._haptic([10, 20, 16]);
    this.clearQuietUntil = performance.now() + 560;
    this.duckMusic(0.62, 0.42);

    const baseIdx = Math.min(combo - 1, 5);
    const steps = 4;

    for (let idx = 0; idx < steps; idx++) {
      const freq = SCALE_HZ[Math.min(SCALE_HZ.length - 1, baseIdx + idx)];
      const pan = -0.6 + (idx / (steps - 1)) * 1.2;
      this._fmBell({
        freq,
        ratio: 2.0,
        modDepth: 115 + idx * 14,
        duration: 0.26,
        volume: 0.052,
        attack: 0.01,
        delayOffset: idx * 0.054,
        bus: 'echo',
        pan,
        priority: true,
      });
    }

    this._sandGrain({
      duration: 0.28,
      startFreq: 2600,
      endFreq: 5400,
      q: 1.8,
      volume: 0.045,
      pink: true,
      bus: 'wet',
      attack: 0.02,
      priority: true,
    });

    const swellFreq = SCALE_HZ[Math.min(4, combo - 1)] * 0.5;
    this._analogVoice({
      freq: swellFreq,
      endFreq: swellFreq * 1.5,
      duration: 0.3,
      type: 'triangle',
      cutoffStart: 620,
      cutoffEnd: 2400,
      q: 1.8,
      volume: 0.05 + Math.min(0.022, grainCount / 36000),
      attack: 0.024,
      bus: 'wet',
      priority: true,
    });
  }

  playClearBurst(combo = 1, grainCount = 400) {
    this.lastClearBurstAt = performance.now();
    this.clearQuietUntil = this.lastClearBurstAt + 420;
    this.duckMusic(0.48, 0.48);

    const baseIdx = Math.min(combo - 1, 4);
    const chordIndices =
      combo >= 3
        ? [baseIdx, baseIdx + 2, baseIdx + 4, baseIdx + 6]
        : [baseIdx, baseIdx + 2, baseIdx + 4];
    const boost = Math.min(1.18, 0.92 + grainCount / 1800);

    this._analogVoice({
      freq: SCALE_HZ[baseIdx] * 0.5,
      endFreq: SCALE_HZ[baseIdx] * 0.25,
      duration: 0.26,
      type: 'sine',
      cutoffStart: 680,
      cutoffEnd: 170,
      q: 1.1,
      volume: 0.14 * boost,
      attack: 0.01,
      bus: 'dry',
      priority: true,
    });

    chordIndices.forEach((scaleIdx, idx) => {
      const freq = SCALE_HZ[Math.min(SCALE_HZ.length - 1, scaleIdx)];
      const pan = (idx / Math.max(1, chordIndices.length - 1) - 0.5) * 0.9;

      this._analogVoice({
        freq,
        duration: 0.42 + idx * 0.04,
        type: 'triangle',
        detuneCents: 6,
        cutoffStart: 2800,
        cutoffEnd: 880,
        q: 1.4,
        volume: 0.056 * boost,
        attack: 0.018,
        delayOffset: idx * 0.042,
        bus: 'wet',
        pan,
        dual: true,
        priority: true,
      });
    });

    const crownIdx = Math.min(SCALE_HZ.length - 1, baseIdx + 5 + Math.min(combo - 1, 2));
    this._fmBell({
      freq: SCALE_HZ[crownIdx],
      ratio: 2.0,
      modDepth: 135,
      duration: 0.46,
      volume: 0.052 * boost,
      attack: 0.014,
      delayOffset: 0.06,
      bus: 'echo',
      pan: 0,
      priority: true,
    });

    this._sandGrain({
      duration: 0.3,
      startFreq: 5200,
      endFreq: 1400,
      q: 1.25,
      volume: 0.075 * boost,
      pink: true,
      bus: 'wet',
      attack: 0.014,
      priority: true,
    });
  }

  playLevelUp(unlockedNewColor = false) {
    const sinceBurst = performance.now() - this.lastClearBurstAt;
    const baseDelay = sinceBurst < 260 ? 0.3 : 0;

    const seq = unlockedNewColor
      ? [SCALE_HZ[3], SCALE_HZ[5], SCALE_HZ[7], SCALE_HZ[8], SCALE_HZ[10]]
      : [SCALE_HZ[2], SCALE_HZ[3], SCALE_HZ[5], SCALE_HZ[8]];

    seq.forEach((freq, idx) => {
      const isLast = idx === seq.length - 1;
      this._fmBell({
        freq,
        ratio: 2.0,
        modDepth: 115,
        duration: isLast ? 0.48 : 0.18,
        volume: 0.05,
        attack: 0.01,
        delayOffset: baseDelay + idx * 0.075,
        bus: 'echo',
        pan: (idx - (seq.length - 1) / 2) * 0.25,
        priority: true,
      });
    });
  }

  playSpeedUp() {
    const notes = [SCALE_HZ[3], SCALE_HZ[5], SCALE_HZ[7]];
    notes.forEach((freq, idx) => {
      this._fmBell({
        freq,
        ratio: 2.0,
        modDepth: 110,
        duration: 0.18,
        volume: 0.048,
        attack: 0.008,
        delayOffset: idx * 0.055,
        bus: 'echo',
        pan: (idx - 1) * 0.3,
        priority: true,
      });
    });
  }

  playNewBest() {
    this._haptic([12, 24, 16]);
    const notes = [SCALE_HZ[3], SCALE_HZ[5], SCALE_HZ[7], SCALE_HZ[10]];
    notes.forEach((freq, idx) => {
      this._fmBell({
        freq,
        ratio: 2.0,
        modDepth: 115,
        duration: 0.32,
        volume: 0.056,
        attack: 0.008,
        delayOffset: idx * 0.062,
        bus: 'echo',
        pan: (idx - 1.5) * 0.25,
        priority: true,
      });
    });
  }

  playDangerPulse(ratio = 0.5) {
    if (this.sfxMuted || !this.ctx) return;
    const now = performance.now();
    const interval = Math.max(240, 500 - ratio * 240);
    if (now - this.lastDangerAt < interval) return;
    this.lastDangerAt = now;

    this._analogVoice({
      freq: 146.83 + ratio * 36,
      endFreq: 98,
      duration: 0.11,
      type: 'triangle',
      cutoffStart: 900,
      cutoffEnd: 240,
      q: 2.0,
      volume: 0.05 + ratio * 0.035,
      attack: 0.008,
      bus: 'dry',
    });
  }

  playGameOver() {
    this._haptic([24, 30, 40]);
    const notes = [SCALE_HZ[5], SCALE_HZ[3], SCALE_HZ[2], SCALE_HZ[0], SCALE_HZ[0] * 0.5];
    notes.forEach((freq, idx) => {
      this._analogVoice({
        freq,
        endFreq: freq * 0.96,
        duration: idx === notes.length - 1 ? 0.55 : 0.22,
        type: 'triangle',
        cutoffStart: 1900 - idx * 240,
        cutoffEnd: 320,
        q: 1.5,
        volume: 0.075,
        attack: 0.015,
        delayOffset: idx * 0.13,
        bus: 'wet',
        dual: true,
        priority: true,
      });
    });
  }
}
