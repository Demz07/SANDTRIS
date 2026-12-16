import test from 'node:test';
import assert from 'node:assert/strict';
import { SoundEngine } from '../src/audio.js';

function audioFixture() {
  const sources = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {}, setTargetAtTime() {} });
  const node = () => ({ connect() {}, disconnect() {} });
  const audio = new SoundEngine();
  audio.ctx = {
    currentTime: 1,
    createBufferSource() { const src = { ...node(), start() {}, stop(time) { this.stoppedAt = time; } }; sources.push(src); return src; },
    createBiquadFilter() { return { ...node(), frequency: param(), Q: param() }; },
    createGain() { return { ...node(), gain: param() }; },
  };
  audio.noiseBuffer = audio.pinkNoiseBuffer = { duration: 0.7 };
  audio.sfxDryBus = audio.sfxWetBus = audio.sfxEchoBus = node();
  audio.sfxBus = { gain: param() };
  return { audio, sources };
}

test('sand drop synthesizes a noise voice and hard drops are stronger', () => {
  const { audio } = audioFixture();
  const calls = [];
  audio._sandGrain = options => calls.push(options);
  audio.playSandDrop(false, 0.5);
  audio.playSandDrop(true, 0.5);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].pink, true);
  assert.equal(calls[0].trackSand, true);
  assert.ok(calls[1].volume > calls[0].volume);
  assert.ok(calls[1].duration > calls[0].duration);
});

test('new drops replace old sand voices; stopping and mute release them', () => {
  const { audio, sources } = audioFixture();
  audio.playSandDrop();
  assert.equal(audio.sandVoices.size, 1);
  audio.playSandDrop(true);
  assert.ok(sources[0].stoppedAt);
  assert.equal(audio.sandVoices.size, 1);
  audio.stopSandSounds();
  assert.ok(sources[1].stoppedAt);
  assert.equal(audio.sandVoices.size, 0);
  sources.forEach(src => src.onended());
  assert.equal(audio.activeVoices, 0);
  audio.playSandDrop();
  audio.setSfxMuted(true);
  assert.equal(audio.sandVoices.size, 0);
  const count = sources.length;
  audio.playSandDrop();
  audio.updateSandFlow(200);
  assert.equal(sources.length, count);
});

test('volume controls apply to the SFX bus and zero stops sand', () => {
  const { audio } = audioFixture();
  let target;
  audio.sfxBus.gain.setTargetAtTime = v => { target = v; };
  audio.setSfxVolume(0.5);
  assert.equal(target, 0.48);
  audio.playSandDrop();
  audio.setSfxVolume(0);
  assert.equal(target, 0);
  assert.equal(audio.sandVoices.size, 0);
});
