import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHandCursorFrames, startAnimatedHandCursor, HOTSPOT_X, HOTSPOT_Y } from '../src/handCursor.js';

test('generates distinct 32px fallback and 64px animated frames aligned to the hotspot', () => {
  const previous = globalThis.document;
  const canvases = [];
  globalThis.document = { createElement() {
    const pixels = [];
    const context = { fillStyle: '', fillRect(x, y, w, h) { pixels.push([this.fillStyle, x, y, w, h]); } };
    const canvas = { getContext: () => context, toDataURL: () => JSON.stringify(pixels) };
    canvases.push(canvas);
    return canvas;
  } };
  try {
    for (const size of [2, 4]) {
      const frames = createHandCursorFrames(size);
      assert.deepEqual(Object.keys(frames), ['idle', 'hover', 'tap1', 'tap2', 'tap3', 'grab1', 'grab']);
      assert.equal(new Set(Object.values(frames)).size, 7);
      for (const data of Object.values(frames)) {
        const pixels = JSON.parse(data);
        assert.ok(pixels.some(([, x, y]) => x === 7 * size && y === 0));
        assert.ok(pixels.every(([, x, y, w, h]) => x >= 0 && y >= 0 && x + w <= size * 16 && y + h <= size * 16));
      }
    }
    assert.equal(canvases[0].width, 32);
    assert.equal(canvases.at(-1).width, 64);
    assert.equal(HOTSPOT_X, 14);
    assert.equal(HOTSPOT_Y, 2);
  } finally { globalThis.document = previous; }
});

test('CSS and offline cache include the cursor and game entry points', () => {
  const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
  const worker = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const module = readFileSync(new URL('../src/handCursor.js', import.meta.url), 'utf8');
  assert.match(css, /@media \(hover: hover\) and \(pointer: fine\)/);
  assert.match(css, /transform-origin:\s*14px 2px/);
  assert.match(css, /pointer-events:\s*none/);
  assert.match(worker, /\.\/src\/handCursor\.js/);
  assert.match(module, /#intro-overlay/);
  assert.match(module, /#game-canvas/);
});

test('hover, quick click, drag, reduced motion and exit manage one cursor and RAF', () => {
  const previousDocument = globalThis.document, previousWindow = globalThis.window;
  function target() {
    const listeners = {}, classes = new Set();
    return {
      listeners, style: {},
      classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) },
      addEventListener(type, fn) { listeners[type] = fn; },
      emit(type, event = {}) { listeners[type]?.(event); }, setAttribute() {},
    };
  }
  const doc = target(), win = target(), root = target(), cursor = target();
  const pointer = { matches: true, addEventListener(type, fn) { this[type] = fn; } };
  const motion = { matches: false, addEventListener(type, fn) { this[type] = fn; } };
  const frames = Object.fromEntries(['idle', 'hover', 'tap1', 'tap2', 'tap3', 'grab1', 'grab'].map(name => [name, name]));
  const scheduled = new Map(); let nextId = 1, now = 100;
  win.requestAnimationFrame = fn => { const id = nextId++; scheduled.set(id, fn); return id; };
  win.cancelAnimationFrame = id => scheduled.delete(id);
  function step(ms = 40) {
    now += ms;
    const jobs = [...scheduled.values()]; scheduled.clear();
    jobs.forEach(fn => fn(now));
  }
  let appended = 0;
  doc.documentElement = root;
  doc.body = { appendChild(el) { assert.equal(el, cursor); appended++; } };
  doc.createElement = () => cursor;
  win.PointerEvent = function () {};
  win.matchMedia = query => query.includes('reduced-motion') ? motion : pointer;
  globalThis.document = doc; globalThis.window = win;
  const onButton = { closest: selector => selector.includes('#game-canvas') ? {} : null };
  const event = { pointerType: 'mouse', clientX: 40, clientY: 50, button: 0, target: onButton };
  try {
    startAnimatedHandCursor(frames);
    assert.equal(appended, 1);
    doc.emit('pointermove', { ...event, pointerType: 'touch' });
    assert.equal(cursor.hidden, true);
    doc.emit('pointermove', event);
    assert.equal(cursor.src, 'hover');
    assert.match(cursor.style.transform, /^translate3d\(26px, 48px, 0\)/);
    assert.equal(root.classList.contains('has-animated-cursor'), true);
    assert.equal(scheduled.size, 1);
    doc.emit('pointerdown', event);
    assert.equal(cursor.src, 'tap1');
    doc.emit('pointerup', event);
    assert.equal(cursor.src, 'tap2');
    step(); step(); assert.equal(cursor.src, 'tap3');
    for (let i = 0; i < 5; i++) step();
    assert.equal(cursor.src, 'hover');
    doc.emit('pointerdown', event);
    doc.emit('pointermove', { ...event, clientX: 55 });
    assert.equal(cursor.src, 'grab1');
    step(); step(); assert.equal(cursor.src, 'grab');
    assert.match(cursor.style.transform, /^translate3d\(41px, 48px, 0\)/);
    assert.equal(scheduled.size, 1);
    motion.matches = true; motion.change();
    assert.equal(cursor.src, 'idle');
    assert.equal(scheduled.size, 0);
    doc.emit('pointermove', { ...event, clientX: 60 });
    assert.equal(cursor.style.transform, 'translate3d(46px, 48px, 0)');
    doc.emit('pointercancel', event);
    assert.equal(cursor.hidden, true);
    assert.equal(root.classList.contains('has-animated-cursor'), false);
    pointer.matches = false;
    doc.emit('pointermove', event);
    assert.equal(cursor.hidden, true);
    assert.equal(scheduled.size, 0);
  } finally { globalThis.document = previousDocument; globalThis.window = previousWindow; }
});
