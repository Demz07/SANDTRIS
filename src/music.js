// Procedural Web Audio Synthesizer + Electronic Drums Soundtrack
// Key: D Major Pentatonic / B Minor (harmonizes directly with SFX SCALE_HZ)
// Tempo: 102 BPM, 4-bar (64-step) relaxing neon-desert groove

const BPM = 102;
const STEP_SECONDS = 60 / BPM / 4; // 16th note (~147ms)
const LOOKAHEAD_MS = 35;
const SCHEDULE_AHEAD_SEC = 0.24;

// 4-bar chord progression: Dmaj7 -> Bm7 -> Gmaj7 -> A6sus4
const CHORDS = [
  { root: 73.42, bass5: 110.0, pad: [293.66, 369.99, 440.0, 554.37], arp: [587.33, 739.99, 880.0, 1174.66] },
  { root: 61.74, bass5: 92.5, pad: [246.94, 293.66, 369.99, 440.0], arp: [493.88, 587.33, 739.99, 880.0] },
  { root: 98.0, bass5: 73.42, pad: [246.94, 293.66, 369.99, 493.88], arp: [587.33, 659.25, 739.99, 987.77] },
  { root: 110.0, bass5: 82.41, pad: [220.0, 293.66, 329.63, 440.0], arp: [587.33, 659.25, 880.0, 1174.66] },
];

const KICK_PATTERN = [1, 0, 0, 0, 0, 0, 0.72, 0, 0, 0, 0.92, 0, 0, 0, 0, 0];
const SNARE_PATTERN = [0, 0, 0, 0, 0.92, 0, 0, 0, 0, 0.26, 0, 0, 0.95, 0, 0, 0.22];
const HAT_PATTERN = [0.65, 0, 0.42, 0.22, 0.6, 0, 0.45, 0.25, 0.65, 0, 0.42, 0.22, 0.6, 0, 0.85, 0.2];
const BASS_PATTERN = [1, 0, 0, 0.6, 0, 0, 0.85, 0, 0, 0, 0.9, 0, 0, 0.55, 0, 0];
const ARP_STEPS = [0, -1, 1, -1, 2, -1, 1, 3, 0, -1, 2, -1, 3, -1, 1, -1];

export class ProceduralMusic {
  constructor(soundEngine) {
    this.sound = soundEngine;
    this.running = false;
    this.timerId = 0;
    this.stepIndex = 0;
    this.nextStepTime = 0;
    this.intensity = 1;
    this.paused = false;
  }

  start(fadeInSec = 0) {
    if (!this.sound.unlock()) return;
    const ctx = this.sound.ctx;
    if (!ctx || !this.sound.musicBus) return;
    if (this.running) {
      this.sound.setMusicMuffled(this.paused);
      return;
    }
    this.running = true;
    this.nextStepTime = ctx.currentTime + 0.06;
    this.sound.setMusicMuffled(this.paused);
    if (fadeInSec > 0 && !this.sound.musicMuted) {
      this.sound.fadeInMusic(fadeInSec);
    }
    this.timerId = setInterval(() => this._scheduler(), LOOKAHEAD_MS);
  }

  stop() {
    this.running = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = 0;
    }
  }

  setPaused(isPaused) {
    this.paused = Boolean(isPaused);
    this.sound.setMusicMuffled(this.paused);
  }

  setIntensity(level) {
    this.intensity = Math.max(1, Math.min(5, Number(level) || 1));
  }

  _scheduler() {
    if (!this.running || !this.sound.ctx) return;
    const ctx = this.sound.ctx;
    if (ctx.state !== 'running') return;

    if (this.nextStepTime < ctx.currentTime - 0.3) {
      this.nextStepTime = ctx.currentTime + 0.04;
    }

    while (this.nextStepTime < ctx.currentTime + SCHEDULE_AHEAD_SEC) {
      this._scheduleStep(this.stepIndex, this.nextStepTime);
      this.nextStepTime += STEP_SECONDS;
      this.stepIndex = (this.stepIndex + 1) % 64;
    }
  }

  _scheduleStep(globalStep, time) {
    if (this.sound.musicMuted) return;

    const bar = Math.floor(globalStep / 16);
    const step = globalStep % 16;
    const chord = CHORDS[bar];

    // Gentle 16th-note swing on offbeat steps
    const swing = (step & 1) === 1 ? STEP_SECONDS * 0.1 : 0;
    const at = time + swing;

    // 1. Warm detuned synth pad at the start of each bar
    if (step === 0) {
      this._playPadChord(chord.pad, at, STEP_SECONDS * 15.6);
    }

    // 2. E-Drums: Kick, Snare/Clap, Hi-Hat
    const kickVel = KICK_PATTERN[step] || (bar === 3 && step === 14 ? 0.65 : 0);
    if (kickVel > 0) {
      this._playKick(at, kickVel);
    }

    const snareVel = SNARE_PATTERN[step];
    if (snareVel > 0 && (snareVel > 0.5 || this.intensity >= 2)) {
      this._playSnare(at, snareVel);
    }

    const hatVel = HAT_PATTERN[step];
    if (hatVel > 0 && (step % 2 === 0 || this.intensity >= 2)) {
      const isOpen = step === 14 && (bar === 1 || bar === 3);
      this._playHiHat(at, hatVel * (this.paused ? 0.6 : 1), isOpen);
    }

    // 3. Procedural Warm Sub-Triangle Bass
    const bassVel = BASS_PATTERN[step];
    if (bassVel > 0) {
      const freq = step === 10 || step === 13 ? chord.bass5 : chord.root;
      this._playBass(freq, at, STEP_SECONDS * 2.1, bassVel);
    }

    // 4. Airy FM Pluck Synth Arp
    const arpIdx = ARP_STEPS[step];
    if (arpIdx >= 0 && !this.paused) {
      const skipBarVariation = bar % 2 === 1 && step === 7;
      if (!skipBarVariation) {
        const noteFreq = chord.arp[(arpIdx + bar) % chord.arp.length];
        const pan = ((step % 4) - 1.5) * 0.24;
        this._playArp(noteFreq, at, pan);
      }
    }
  }

  _playKick(time, velocity) {
    const ctx = this.sound.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(132, time);
    osc.frequency.exponentialRampToValueAtTime(46, time + 0.095);

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.36 * velocity, time + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.2);

    osc.connect(gain);
    gain.connect(this.sound.musicBus);

    osc.onended = () => {
      try {
        osc.disconnect();
        gain.disconnect();
      } catch {
        // Ignore
      }
    };
    osc.start(time);
    osc.stop(time + 0.22);
  }

  _playSnare(time, velocity) {
    const ctx = this.sound.ctx;
    const noiseBuf = this.sound.noiseBuffer;
    if (noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const offset = Math.random() * Math.max(0.01, noiseBuf.duration - 0.16);

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1900, time);
      filter.Q.value = 1.1;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(0.14 * velocity, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.13);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.sound.musicBus);

      src.onended = () => {
        try {
          src.disconnect();
          filter.disconnect();
          gain.disconnect();
        } catch {
          // Ignore
        }
      };
      src.start(time, offset, 0.14);
    }

    if (velocity > 0.5) {
      const body = ctx.createOscillator();
      const bodyGain = ctx.createGain();
      body.type = 'triangle';
      body.frequency.setValueAtTime(195, time);
      body.frequency.exponentialRampToValueAtTime(112, time + 0.075);

      bodyGain.gain.setValueAtTime(0.0001, time);
      bodyGain.gain.linearRampToValueAtTime(0.11 * velocity, time + 0.003);
      bodyGain.gain.exponentialRampToValueAtTime(0.0001, time + 0.09);

      body.connect(bodyGain);
      bodyGain.connect(this.sound.musicBus);
      body.onended = () => {
        try {
          body.disconnect();
          bodyGain.disconnect();
        } catch {
          // Ignore
        }
      };
      body.start(time);
      body.stop(time + 0.1);
    }
  }

  _playHiHat(time, velocity, isOpen) {
    const ctx = this.sound.ctx;
    const noiseBuf = this.sound.noiseBuffer;
    if (!noiseBuf) return;

    const duration = isOpen ? 0.15 : 0.042;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const offset = Math.random() * Math.max(0.01, noiseBuf.duration - duration - 0.02);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(7200, time);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime((isOpen ? 0.065 : 0.055) * velocity, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    src.connect(hp);
    hp.connect(gain);
    gain.connect(this.sound.musicBus);

    src.onended = () => {
      try {
        src.disconnect();
        hp.disconnect();
        gain.disconnect();
      } catch {
        // Ignore
      }
    };
    src.start(time, offset, duration + 0.015);
  }

  _playBass(freq, time, duration, velocity) {
    const ctx = this.sound.ctx;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, time);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(480 + this.intensity * 60, time);
    filter.frequency.exponentialRampToValueAtTime(220, time + duration);
    filter.Q.value = 1.4;

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.22 * velocity, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sound.musicBus);

    osc.onended = () => {
      try {
        osc.disconnect();
        filter.disconnect();
        gain.disconnect();
      } catch {
        // Ignore
      }
    };
    osc.start(time);
    osc.stop(time + duration + 0.02);
  }

  _playPadChord(notes, time, duration) {
    const ctx = this.sound.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(920 + this.intensity * 130, time);
    filter.frequency.linearRampToValueAtTime(1250 + this.intensity * 160, time + duration * 0.5);
    filter.frequency.linearRampToValueAtTime(840, time + duration);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0.0001, time);
    amp.gain.linearRampToValueAtTime(0.055, time + 0.28);
    amp.gain.setValueAtTime(0.05, time + duration - 0.35);
    amp.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    filter.connect(amp);
    amp.connect(this.sound.musicBus);

    const oscs = notes.slice(0, 3).map((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, time);
      osc.detune.value = (idx - 1) * 6;
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + duration + 0.04);
      return osc;
    });

    oscs[0].onended = () => {
      try {
        for (const osc of oscs) osc.disconnect();
        filter.disconnect();
        amp.disconnect();
      } catch {
        // Ignore
      }
    };
  }

  _playArp(freq, time, pan) {
    const ctx = this.sound.ctx;
    const carrier = ctx.createOscillator();
    const mod = ctx.createOscillator();
    const modGain = ctx.createGain();
    const amp = ctx.createGain();

    const duration = 0.22;
    carrier.type = 'sine';
    mod.type = 'sine';
    carrier.frequency.setValueAtTime(freq, time);
    mod.frequency.setValueAtTime(freq * 2, time);

    modGain.gain.setValueAtTime(55 + this.intensity * 15, time);
    modGain.gain.exponentialRampToValueAtTime(0.5, time + duration * 0.65);

    amp.gain.setValueAtTime(0.0001, time);
    amp.gain.linearRampToValueAtTime(0.052, time + 0.008);
    amp.gain.exponentialRampToValueAtTime(0.0001, time + duration);

    mod.connect(modGain);
    modGain.connect(carrier.frequency);
    carrier.connect(amp);

    amp.connect(this.sound.musicBus);

    carrier.onended = () => {
      try {
        carrier.disconnect();
        mod.disconnect();
        modGain.disconnect();
        amp.disconnect();
      } catch {
        // Ignore
      }
    };
    carrier.start(time);
    mod.start(time);
    carrier.stop(time + duration + 0.03);
    mod.stop(time + duration + 0.03);
  }
}
