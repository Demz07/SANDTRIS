import test from 'node:test';
import assert from 'node:assert/strict';
import { isFullscreenActive, requestGameFullscreen } from '../src/fullscreen.js';

test('requests fullscreen once and reports success', async () => {
  const calls = [];
  const root = {
    requestFullscreen(options) {
      calls.push(options);
      return Promise.resolve();
    },
    ownerDocument: {},
  };
  assert.equal(isFullscreenActive(root.ownerDocument), false);
  assert.equal(await requestGameFullscreen(root), true);
  assert.equal(calls.length, 1);
});

test('falls back to prefixed webkit API when standard API is missing', async () => {
  let called = 0;
  const root = { webkitRequestFullscreen() { called += 1; } };
  assert.equal(await requestGameFullscreen(root), true);
  assert.equal(called, 1);
});

test('is a safe no-op when already fullscreen or API is unsupported', async () => {
  let called = 0;
  const doc = { fullscreenElement: {} };
  const root = { ownerDocument: doc, requestFullscreen() { called += 1; } };
  assert.equal(isFullscreenActive(doc), true);
  assert.equal(await requestGameFullscreen(root), false);
  assert.equal(called, 0);

  assert.equal(await requestGameFullscreen({ ownerDocument: {} }), false);
});

test('rejected requests resolve false instead of throwing', async () => {
  const rejected = { requestFullscreen: () => Promise.reject(new Error('denied')) };
  const throws = { requestFullscreen() { throw new Error('blocked'); } };
  assert.equal(await requestGameFullscreen(rejected), false);
  assert.equal(await requestGameFullscreen(throws), false);
});
