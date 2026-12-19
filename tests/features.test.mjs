import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLEAR_DURATION,
  GRID_H,
  GRID_W,
  MACRO_COLS,
  MACRO_ROWS,
  POWER_CLEAR_BONUS,
  POWER_MATCH_CHARGE,
  POWER_MAX,
  SandEngine,
} from '../src/sandEngine.js';
import { calculateFittedFontSize, calculatePlayfieldSize } from '../src/layout.js';

const spec = (piece) => ({
  shapeKey: piece.shapeKey,
  color: piece.color,
  seed: piece.seed,
});

function blankEngine() {
  const engine = new SandEngine();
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

function fillRows(engine, firstRow, lastRow, color = 1) {
  for (let y = firstRow; y <= lastRow; y++) {
    for (let x = 0; x < GRID_W; x++) {
      engine.colorGrid[y * GRID_W + x] = color;
    }
  }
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

test('the larger board has a two-piece preview queue that advances correctly', () => {
  assert.equal(MACRO_COLS, 13);
  assert.equal(MACRO_ROWS, 23);
  assert.equal(GRID_W, 104);
  assert.equal(GRID_H, 184);

  const engine = new SandEngine();
  const firstNext = spec(engine.nextPiece);
  const secondNext = spec(engine.nextNextPiece);
  engine.hardDrop();
  assert.deepEqual(spec(engine.activePiece), firstNext);
  assert.deepEqual(spec(engine.nextPiece), secondNext);
  assert.ok(engine.nextNextPiece);
});

test('a bridge clear starts one chain and charges the power meter', () => {
  const engine = blankEngine();
  fillRows(engine, 5, 8);
  assert.equal(engine.checkAndTriggerClears(), true);
  assert.equal(engine.chain, 1);
  assert.equal(engine.chainDropsLeft, 3);
  assert.equal(engine.powerProgress, 25);
  assert.equal(engine.clearKind, 'bridge');

  engine._finishClear();
  assert.equal(engine.clears, 1);
  assert.equal(engine.largestClear, GRID_W * 4);
  assert.ok(engine.score > 0);
});

test('right-only, middle, and left-only components do not count as wall-to-wall bridges', () => {
  for (const [name, firstX, lastX] of [
    ['right', GRID_W - 24, GRID_W - 1],
    ['middle', 40, 63],
    ['left', 0, 23],
  ]) {
    const engine = blankEngine();
    for (let y = 5; y < 12; y++) {
      for (let x = firstX; x <= lastX; x++) {
        engine.colorGrid[y * GRID_W + x] = 1;
      }
    }
    assert.equal(engine.checkAndTriggerClears(), false, name);
    assert.equal(engine.chain, 0, name);
    assert.ok(engine.clearMask.every((value) => value === 0), name);
  }
});

test('an unmatched drop expires the chain after its visible window', () => {
  const engine = blankEngine();
  engine.chain = 2;
  engine.chainDropsLeft = 1;
  engine.pendingDropClearCheck = true;
  engine._consumeUnmatchedDropForChain();
  assert.equal(engine.chain, 0);
  assert.equal(engine.chainDropsLeft, 0);
});

test('fall speed does not depend on score', () => {
  const engine = new SandEngine();
  engine.piecesDropped = 50;
  engine.score = 0;
  const speed = engine.getFallSpeed();
  engine.score = 1_000_000_000;
  assert.equal(engine.getFallSpeed(), speed);
  engine.piecesDropped = 180;
  assert.ok(engine.getFallSpeed() > speed);
});

test('near-bridge analysis exposes a visible color hint', () => {
  const engine = blankEngine();
  fillRows(engine, 10, 15, 2);
  engine._analyzeBoardState();
  assert.equal(engine.nearBridgeColor, 2);
  assert.equal(engine.nearBridgeSpan, 1);
  assert.ok(engine.nearBridgeAnchored);
});

test('near-bridge hints do not combine separate same-color piles', () => {
  const engine = blankEngine();
  for (let y = 10; y < 16; y++) {
    for (let x = 0; x <= 37; x++) engine.colorGrid[y * GRID_W + x] = 1;
    for (let x = 66; x < GRID_W; x++) engine.colorGrid[y * GRID_W + x] = 1;
  }
  engine._analyzeBoardState();
  assert.equal(engine.nearBridgeColor, 1);
  assert.ok(engine.nearBridgeSpan >= 0.35);
  assert.ok(engine.nearBridgeAnchored === 1 || engine.nearBridgeAnchored === 2);
  assert.notEqual(engine.nearBridgeAnchored, 3);
});

test('a full power meter waits for a target match and settled sand', () => {
  const engine = blankEngine();
  engine._addPowerCharge(POWER_MAX);
  const target = engine.powerTargetColor;
  assert.ok(target > 0);
  assert.equal(engine.powerQueued, true);
  assert.equal(engine.powerMatchComplete, false);
  assert.ok([engine.nextPiece, engine.nextNextPiece].some((piece) => piece.color === target));

  engine.update(0.05);
  assert.equal(engine.powerClears, 0);
  assert.equal(engine.powerClearActive, false);

  engine.activePiece = powerPiece(target);
  engine.ghostMatchesColor = true;
  engine._lockActivePiece(true);
  assert.equal(engine.powerMatchComplete, true);
  assert.equal(engine.powerClearActive, false);
  assert.equal(engine.powerClears, 0);
  engine.activePiece = null;

  engine.update(0.05);
  assert.equal(engine.powerClearActive, false);
  let startedAfterSettle = false;
  for (let i = 0; i < 200 && !engine.powerClearActive; i++) {
    engine.update(0.05);
    if (engine.powerClearActive) startedAfterSettle = !engine.sandNeedsCheck;
  }
  assert.equal(startedAfterSettle, true);

  for (let i = 0; i < 30 && engine.powerClears === 0; i++) engine.update(0.05);
  assert.equal(engine.powerClears, 1);
  assert.equal(engine.powerProgress, 0);
  assert.equal(engine.powerQueued, false);
  assert.equal(engine.powerMatchComplete, false);
  assert.equal(engine.powerTargetColor, 0);
  assert.equal(engine.lastPowerTargetColor, target);
  assert.ok(engine.activePiece);
  assert.ok(engine.colorGrid.every((value) => value === 0));
  assert.ok(engine.score >= POWER_CLEAR_BONUS);

  engine._addPowerCharge(POWER_MAX);
  assert.ok(engine.powerTargetColor > 0);
  assert.notEqual(engine.powerTargetColor, target);
  assert.ok(
    [engine.nextPiece, engine.nextNextPiece].some(
      (piece) => piece?.color === engine.powerTargetColor,
    ),
  );
});

test('only the current target color charges power and arms the objective', () => {
  const engine = blankEngine();
  assert.equal(POWER_MATCH_CHARGE, 5);
  engine.powerTargetColor = 1;
  engine.lastPowerTargetColor = 1;
  engine.powerProgress = 0;
  engine.powerQueued = false;
  engine.powerMatchComplete = false;

  engine.activePiece = powerPiece(2);
  engine.ghostMatchesColor = true;
  engine._lockActivePiece(true);
  assert.equal(engine.powerProgress, 0);
  assert.equal(engine.powerMatchComplete, false);

  engine.activePiece = powerPiece(1);
  engine.ghostMatchesColor = true;
  engine._lockActivePiece(true);
  assert.equal(engine.powerProgress, POWER_MATCH_CHARGE);
  assert.equal(engine.powerMatchComplete, false);

  engine._addPowerCharge(POWER_MAX);
  assert.equal(engine.powerProgress, POWER_MAX);
  assert.equal(engine.powerQueued, true);
  assert.equal(engine.powerTargetColor, 1);
  assert.equal(engine.powerMatchComplete, false);
  assert.ok(
    [engine.nextPiece, engine.nextNextPiece].some((piece) => piece.color === engine.powerTargetColor),
  );
});

test('each power cycle randomly chooses a different target color when possible', () => {
  const engine = blankEngine();
  engine.activeColorCount = 4;
  engine.powerTargetColor = 0;
  engine.lastPowerTargetColor = 1;
  engine.nextPiece = spec(powerPiece(1));
  engine.nextNextPiece = spec(powerPiece(1));
  const originalRandom = Math.random;
  const assertTargetInPreviews = () => {
    assert.ok(
      [engine.nextPiece, engine.nextNextPiece].some(
        (piece) => piece?.color === engine.powerTargetColor,
      ),
    );
  };

  try {
    Math.random = () => 0;
    engine._selectPowerTarget();
    assert.equal(engine.powerTargetColor, 2);
    assertTargetInPreviews();

    engine.powerTargetColor = 0;
    engine.powerMatchComplete = false;
    Math.random = () => 0.999999;
    engine._selectPowerTarget();
    assert.equal(engine.powerTargetColor, 4);
    assert.notEqual(engine.powerTargetColor, 2);
    assertTargetInPreviews();
  } finally {
    Math.random = originalRandom;
  }
});

test('the target color stays available as previews advance and pieces are held', () => {
  const engine = blankEngine();
  engine._addPowerCharge(POWER_MAX);
  const target = engine.powerTargetColor;
  const other = target === 1 ? 2 : 1;

  engine.nextPiece = spec(powerPiece(target));
  engine.nextNextPiece = spec(powerPiece(other));
  engine.activePiece = null;
  engine._spawnNextPiece();
  assert.equal(engine.activePiece.color, target);
  assert.ok(
    [engine.nextPiece, engine.nextNextPiece].some((piece) => piece?.color === target),
  );

  engine.activePiece = powerPiece(other);
  engine.holdPiece = spec(powerPiece(target));
  engine.nextPiece = spec(powerPiece(other));
  engine.nextNextPiece = spec(powerPiece(other));
  engine.canHold = true;
  assert.equal(engine.hold(), true);
  assert.equal(engine.activePiece.color, target);
  assert.equal(engine.nextNextPiece.color, target);
});

test('wrong colors and unmatched target landings leave power armed', () => {
  const engine = blankEngine();
  engine._addPowerCharge(POWER_MAX);
  const target = engine.powerTargetColor;
  const wrong = target === 1 ? 2 : 1;

  engine.activePiece = powerPiece(wrong);
  engine.ghostMatchesColor = true;
  engine._lockActivePiece(true);
  assert.equal(engine.powerMatchComplete, false);
  assert.equal(engine.powerProgress, POWER_MAX);
  assert.equal(engine.powerTargetColor, target);
  assert.ok([engine.nextPiece, engine.nextNextPiece].some((piece) => piece.color === target));

  engine.activePiece = powerPiece(target);
  engine.ghostMatchesColor = false;
  engine._lockActivePiece(true);
  assert.equal(engine.powerMatchComplete, false);
  assert.equal(engine.powerProgress, POWER_MAX);
  assert.equal(engine.powerTargetColor, target);
  assert.ok([engine.nextPiece, engine.nextNextPiece].some((piece) => piece.color === target));
});

test('a completed color match waits for a normal clear and preserves run state', () => {
  const engine = blankEngine();
  fillRows(engine, 5, 8, 1);
  for (let y = 11; y < 14; y++) {
    for (let x = 40; x < 64; x++) engine.colorGrid[y * GRID_W + x] = 2;
  }
  engine.powerProgress = 75;
  engine.score = 1234;
  engine.level = 3;
  engine.clears = 4;
  const hold = engine.holdPiece;
  const next = engine.nextPiece;
  const nextNext = engine.nextNextPiece;

  assert.equal(engine.checkAndTriggerClears(), true);
  assert.equal(engine.powerProgress, POWER_MAX);
  assert.equal(engine.powerQueued, true);
  assert.ok(engine.powerTargetColor > 0);
  assert.equal(engine.powerMatchComplete, false);
  const scoreBeforePower = engine.score;

  for (let i = 0; i < 5; i++) engine.update(0.05);
  assert.equal(engine.powerClears, 0);
  assert.equal(engine._completePowerMatch(), true);
  engine.activePiece = null;
  for (let i = 0; i < 200 && engine.powerClears === 0; i++) engine.update(0.05);
  assert.equal(engine.powerClears, 1);
  assert.equal(engine.powerProgress, 0);
  assert.equal(engine.level, 3);
  assert.equal(engine.clears, 5);
  assert.equal(engine.holdPiece, hold);
  assert.notEqual(engine.nextPiece, next);
  assert.notEqual(engine.nextNextPiece, nextNext);
  assert.ok(engine.score > scoreBeforePower);
  assert.ok(
    engine.colorGrid.every((value) => value === 0 || value !== engine.lastPowerTargetColor),
  );
  assert.ok(engine.activePiece);
});

test('power clear removes only the target color and preserves other sand', () => {
  const engine = blankEngine();
  const target = 2;
  const targetCells = [
    [10, GRID_H - 10],
    [11, GRID_H - 10],
    [12, GRID_H - 10],
  ];
  const otherCells = [
    [20, GRID_H - 10, 1],
    [21, GRID_H - 10, 3],
    [22, GRID_H - 11, 1],
  ];
  engine.powerTargetColor = target;
  engine.lastPowerTargetColor = target;
  engine.powerProgress = POWER_MAX;
  engine.powerQueued = true;
  engine.powerMatchComplete = true;
  engine.activePiece = null;

  for (const [x, y] of targetCells) {
    const index = y * GRID_W + x;
    engine.colorGrid[index] = target;
    engine.shadeGrid[index] = 1;
  }
  for (const [x, y, color] of otherCells) {
    const index = y * GRID_W + x;
    engine.colorGrid[index] = color;
    engine.shadeGrid[index] = 2;
  }
  engine._analyzeBoardState();

  assert.equal(engine._startPowerClear(), true);
  assert.equal(engine.clearGrainCount, targetCells.length);
  assert.equal(engine.clearMask.reduce((sum, value) => sum + value, 0), targetCells.length);
  for (const [x, y] of targetCells) assert.equal(engine.clearMask[y * GRID_W + x], 1);
  for (const [x, y] of otherCells) assert.equal(engine.clearMask[y * GRID_W + x], 0);

  engine._finishClear();
  assert.equal(engine.powerClears, 1);
  assert.equal(engine.powerProgress, 0);
  assert.equal(engine.powerTargetColor, 0);
  assert.ok(engine.score >= POWER_CLEAR_BONUS);
  for (const [x, y] of targetCells) assert.equal(engine.colorGrid[y * GRID_W + x], 0);
  for (const [x, y, color] of otherCells) {
    assert.equal(engine.colorGrid[y * GRID_W + x], color);
  }
  assert.equal(
    engine.colorGrid.reduce((count, value) => count + (value ? 1 : 0), 0),
    otherCells.length,
  );
});

test('piece controls remain locked while a clear animation is running', () => {
  const engine = blankEngine();
  engine.activePiece = {
    shapeKey: 'O',
    color: 1,
    seed: 1,
    matrix: [[1, 1], [1, 1]],
    x: 40,
    y: 100,
  };
  engine.canHold = true;
  engine.clearTimer = CLEAR_DURATION;
  const active = engine.activePiece;
  const next = engine.nextPiece;
  const hold = engine.holdPiece;
  const pieces = engine.piecesDropped;

  assert.equal(engine.move(-1), false);
  assert.equal(engine.moveToTargetX(80), false);
  assert.equal(engine.rotate(), false);
  assert.equal(engine.hold(), false);
  assert.equal(engine.hardDrop(), false);
  engine.setSoftDrop(true);
  assert.equal(engine.softDropping, false);
  assert.equal(engine.activePiece, active);
  assert.equal(engine.nextPiece, next);
  assert.equal(engine.holdPiece, hold);
  assert.equal(engine.piecesDropped, pieces);
  assert.equal(engine.clearTimer, CLEAR_DURATION);
});

test('playfield sizing respects tiny viewports and the mobile scale', () => {
  const size = calculatePlayfieldSize({
    contentWidth: 180,
    contentHeight: 100,
    frameWidth: 16,
    frameHeight: 16,
    gridWidth: GRID_W,
    gridHeight: GRID_H,
    scale: 0.88,
  });
  assert.ok(size.width + 16 <= 180);
  assert.ok(size.height + 16 <= 100);
  assert.ok(size.width > 0 && size.height > 0);

  const cramped = calculatePlayfieldSize({
    contentWidth: 20,
    contentHeight: 20,
    frameWidth: 16,
    frameHeight: 16,
    gridWidth: GRID_W,
    gridHeight: GRID_H,
  });
  assert.ok(cramped.width + 16 <= 20);
  assert.ok(cramped.height + 16 <= 20);

  const noSpace = calculatePlayfieldSize({
    contentWidth: 10,
    contentHeight: 10,
    frameWidth: 16,
    frameHeight: 16,
    gridWidth: GRID_W,
    gridHeight: GRID_H,
  });
  assert.equal(noSpace.width, 0);
  assert.equal(noSpace.height, 0);
});

test('HUD number fitting rounds down without enlarging text', () => {
  assert.equal(
    calculateFittedFontSize({ fontSize: 10, availableWidth: 65, textWidth: 90 }),
    7,
  );
  assert.equal(
    calculateFittedFontSize({ fontSize: 10, availableWidth: 90, textWidth: 90 }),
    10,
  );
  assert.equal(
    calculateFittedFontSize({
      fontSize: 8,
      availableWidth: 20,
      textWidth: 80,
      minFontSize: 3,
    }),
    3,
  );
});
