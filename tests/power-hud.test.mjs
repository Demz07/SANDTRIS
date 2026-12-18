import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  getPowerBlockFill,
  getPowerBlockIndex,
  POWER_BLOCK_CHARGE,
  POWER_BLOCK_COUNT,
} from '../src/hudEffects.js';
import { GRID_H, GRID_W, SandEngine } from '../src/sandEngine.js';

function blankEngine(callbacks = {}) {
  const engine = new SandEngine(callbacks);
  engine.colorGrid.fill(0);
  engine.shadeGrid.fill(0);
  engine.freshGrid.fill(0);
  engine.energyGrid.fill(0);
  engine.clearMask.fill(0);
  engine.activePiece = null;
  engine.gameOver = false;
  engine.clearTimer = 0;
  engine.sandNeedsCheck = false;
  return engine;
}

function powerPiece(color) {
  return {
    shapeKey: 'O',
    color,
    seed: 1,
    matrix: [[1, 1], [1, 1]],
    x: 0,
    y: GRID_H - 16,
  };
}

test('the HUD markup exposes four block slots with accessible progress semantics', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal((html.match(/class="power-block"/g) || []).length, 4);
  assert.match(html, /id="power-track"[\s\S]*?role="progressbar"/);
  assert.match(html, /aria-valuemin="0"/);
  assert.match(html, /aria-valuemax="100"/);
  assert.doesNotMatch(html, /id="power-fill"/);
});

test('four power blocks each hold 25 points and fill from the bottom', () => {
  assert.equal(POWER_BLOCK_COUNT, 4);
  assert.equal(POWER_BLOCK_CHARGE, 25);
  assert.deepEqual(
    [0, 1, 2, 3].map((index) => getPowerBlockFill(5, index)),
    [0.2, 0, 0, 0],
  );
  assert.deepEqual(
    [0, 1, 2, 3].map((index) => getPowerBlockFill(30, index)),
    [1, 0.2, 0, 0],
  );
  assert.deepEqual(
    [0, 1, 2, 3].map((index) => getPowerBlockFill(100, index)),
    [1, 1, 1, 1],
  );
  assert.equal(getPowerBlockIndex(25), 0);
  assert.equal(getPowerBlockIndex(25.01), 1);
  assert.equal(getPowerBlockIndex(100), 3);
});

test('a correct matched landing emits a positioned +5 charge snapshot', () => {
  const events = [];
  const engine = blankEngine({ onPowerCharge: (event) => events.push(event) });
  engine.powerTargetColor = 1;
  engine.lastPowerTargetColor = 1;
  engine.activePiece = powerPiece(1);
  engine.ghostMatchesColor = true;
  engine._lockActivePiece(true);

  assert.equal(engine.powerProgress, 5);
  assert.equal(events.length, 1);
  assert.equal(events[0].source, 'match');
  assert.equal(events[0].color, 1);
  assert.equal(events[0].fillColor, 1);
  assert.equal(events[0].amount, 5);
  assert.equal(events[0].previousProgress, 0);
  assert.equal(events[0].progress, 5);
  assert.ok(Number.isFinite(events[0].x));
  assert.ok(Number.isFinite(events[0].y));
  assert.ok(events[0].x >= 0 && events[0].x <= GRID_W);
  assert.ok(events[0].y >= 0 && events[0].y <= GRID_H);
  assert.equal(events[0].cells.length, 4);
  assert.ok(events[0].cells.every((cell) => Number.isFinite(cell.x) && Number.isFinite(cell.y)));
  assert.ok(events[0].cells.every((cell) => cell.color === 1 && !cell.grain));
});

test('wrong-color and unmatched landings emit no charge event', () => {
  for (const [color, matched] of [[2, true], [1, false]]) {
    const events = [];
    const engine = blankEngine({ onPowerCharge: (event) => events.push(event) });
    engine.powerTargetColor = 1;
    engine.lastPowerTargetColor = 1;
    engine.activePiece = powerPiece(color);
    engine.ghostMatchesColor = matched;
    engine._lockActivePiece(true);
    assert.equal(engine.powerProgress, 0);
    assert.equal(events.length, 0);
  }
});

test('bridge charging retains its separate source and 25-point snapshot', () => {
  const events = [];
  const engine = blankEngine({ onPowerCharge: (event) => events.push(event) });
  engine.powerTargetColor = 2;
  engine.lastPowerTargetColor = 2;
  for (let y = 5; y <= 8; y++) {
    for (let x = 0; x < GRID_W; x++) engine.colorGrid[y * GRID_W + x] = 1;
  }
  assert.equal(engine.checkAndTriggerClears(), true);
  assert.equal(engine.powerProgress, 25);
  assert.equal(events.length, 1);
  assert.equal(events[0].source, 'bridge');
  assert.equal(events[0].color, 1);
  assert.equal(events[0].fillColor, 2);
  assert.equal(events[0].amount, 25);
  assert.equal(events[0].progress, 25);
  assert.equal(events[0].cells.length, 4 * GRID_W);
  assert.ok(events[0].cells.every((cell) => cell.grain && cell.color === 1));
  assert.ok(events[0].cells.every((cell) => Number.isFinite(cell.x) && Number.isFinite(cell.y)));
  assert.ok(events[0].cells.every((cell) => Number.isFinite(cell.shade)));
});

test('bridge snapshots preserve every cleared source color', () => {
  const events = [];
  const engine = blankEngine({ onPowerCharge: (event) => events.push(event) });
  engine.powerTargetColor = 3;
  engine.lastPowerTargetColor = 3;
  for (let x = 0; x < GRID_W; x++) {
    for (const y of [5, 6]) engine.colorGrid[y * GRID_W + x] = 1;
    for (const y of [8, 9]) engine.colorGrid[y * GRID_W + x] = 2;
  }

  assert.equal(engine.checkAndTriggerClears(), true);
  assert.equal(events.length, 1);
  assert.equal(events[0].cells.length, 4 * GRID_W);
  assert.deepEqual([...new Set(events[0].cells.map((cell) => cell.color))].sort(), [1, 2]);
  assert.equal(events[0].cells.filter((cell) => cell.color === 1).length, 2 * GRID_W);
  assert.equal(events[0].cells.filter((cell) => cell.color === 2).length, 2 * GRID_W);
  assert.equal(events[0].fillColor, 3);

  // The queued visual snapshot must not change when the engine clears its board.
  engine.colorGrid.fill(0);
  assert.equal(events[0].cells.filter((cell) => cell.color === 2).length, 2 * GRID_W);
});

test('finishing a power clear notifies the HUD to cancel stale effects', () => {
  let resets = 0;
  const engine = blankEngine({ onPowerReset: () => resets++ });
  engine.powerProgress = 100;
  engine.powerQueued = true;
  engine.powerTargetColor = 1;
  engine.powerMatchComplete = true;
  engine.powerClearActive = true;
  engine._finishPowerClear(0, false);
  assert.equal(resets, 1);
  assert.equal(engine.powerProgress, 0);
  assert.equal(engine.powerTargetColor, 0);
});
