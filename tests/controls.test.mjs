import test from 'node:test';
import assert from 'node:assert/strict';
import { InputController } from '../src/controls.js';

class Target {
  constructor() { this.handlers = {}; this.classList = { add() {}, remove() {} }; }
  addEventListener(type, fn) { (this.handlers[type] ||= []).push(fn); }
  emit(type, data = {}) {
    const e = { target: this, preventDefault() { this.defaultPrevented = true; }, ...data };
    for (const fn of this.handlers[type] || []) fn(e);
    return e;
  }
  setPointerCapture() {}
  getBoundingClientRect() { return { width: 200 }; }
}

function setup() {
  globalThis.window = new Target();
  const canvas = new Target(), left = new Target(), softDrop = new Target();
  const calls = [];
  const engine = { activePiece: { x: 0 }, move: n => calls.push(['move', n]), rotate: () => calls.push(['rotate']), hardDrop: () => calls.push(['drop']), setSoftDrop: v => calls.push(['soft', v]), moveToTargetX() {} };
  const controller = new InputController({ engine, canvas, buttons: { left, softDrop }, isPlaying: () => true, onPauseToggle: () => calls.push(['pause']) });
  return { canvas, left, softDrop, calls, controller };
}

test('cancelled canvas gesture never rotates or drops', () => {
  const { canvas, calls } = setup();
  canvas.emit('pointerdown', { pointerId: 1, clientX: 0, clientY: 0 });
  canvas.emit('pointercancel', { pointerId: 1, clientX: 0, clientY: 90 });
  assert.deepEqual(calls, [['soft', false]]);
});

test('button release belongs to the initiating pointer and fires only once', () => {
  const { softDrop, calls, controller } = setup();
  softDrop.emit('pointerdown', { pointerId: 1 });
  softDrop.emit('pointerdown', { pointerId: 2 });
  softDrop.emit('pointerup', { pointerId: 2 });
  assert.deepEqual(calls, [['soft', true]]);
  softDrop.emit('pointerup', { pointerId: 1 });
  softDrop.emit('lostpointercapture', { pointerId: 1 });
  assert.deepEqual(calls, [['soft', true], ['soft', false]]);
  controller.stopAll();
});

test('keyboard activation of deck works without double-firing pointer clicks', () => {
  const { left, calls, controller } = setup();
  left.emit('click', { detail: 0 });
  left.emit('click', { detail: 1 });
  assert.deepEqual(calls, [['move', -1]]);
  controller.stopAll();
});

test('slider arrows and button space retain native behavior; repeated pause is ignored', () => {
  const { calls } = setup();
  const slider = { tagName: 'INPUT' }, button = { tagName: 'BUTTON', closest: () => true };
  assert.equal(window.emit('keydown', { code: 'ArrowLeft', target: slider }).defaultPrevented, undefined);
  assert.equal(window.emit('keydown', { code: 'Space', target: button }).defaultPrevented, undefined);
  window.emit('keydown', { code: 'KeyP', repeat: false });
  window.emit('keydown', { code: 'KeyP', repeat: true });
  assert.deepEqual(calls, [['pause']]);
});
