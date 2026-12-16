import test from 'node:test';
import assert from 'node:assert/strict';
import { SandEngine } from '../src/sandEngine.js';

const spec = p => ({ shapeKey: p.shapeKey, color: p.color, seed: p.seed });

test('new game starts with a real held piece and first hold swaps it', () => {
  const engine = new SandEngine();
  assert.ok(engine.holdPiece);
  assert.ok(engine.activePiece);
  assert.ok(engine.nextPiece);
  const held = spec(engine.holdPiece);
  const active = spec(engine.activePiece);
  const next = spec(engine.nextPiece);
  assert.equal(engine.hold(), true);
  assert.deepEqual(spec(engine.activePiece), held);
  assert.deepEqual(spec(engine.holdPiece), active);
  assert.deepEqual(spec(engine.nextPiece), next);
  assert.equal(engine.hold(), false);
  assert.equal(engine.hardDrop(), true);
  assert.equal(engine.canHold, true);
  assert.equal(engine.hold(), true);
});

test('reset fills hold again and permits swapping', () => {
  const engine = new SandEngine();
  engine.hold();
  engine.reset();
  assert.ok(engine.holdPiece);
  assert.equal(engine.canHold, true);
  const held = spec(engine.holdPiece);
  assert.equal(engine.hold(), true);
  assert.deepEqual(spec(engine.activePiece), held);
});
