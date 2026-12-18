import { getSandShade } from './sandGraphics.js';

export const CELL_SIZE = 8;
export const MOVE_STEP = 4;
export const MACRO_COLS = 13;
export const MACRO_ROWS = 23;
export const GRID_W = MACRO_COLS * CELL_SIZE; // 104
export const GRID_H = MACRO_ROWS * CELL_SIZE; // 184
export const DANGER_Y = 3 * CELL_SIZE; // 24
export const CLEAR_DURATION = 0.34;
export const DANGER_LIMIT = 1.25;
// Scale the clear threshold with the wider board rather than leaving it at the old 11-column value.
export const MIN_BRIDGE_GRAINS = 165;
// Speed milestones now measure pieces survived, never score.
export const SPEED_MILESTONES = [20, 50, 90, 140];
export const SETTLE_FRAMES_REQUIRED = 5;
export const CHAIN_DROP_WINDOW = 3;
export const POWER_MAX = 100;
export const POWER_CLEAR_CHARGE = 25;
export const POWER_MATCH_CHARGE = 5;
export const POWER_CLEAR_BONUS = 500;
export const NEAR_BRIDGE_SPAN = 0.35;

export const SHAPES = {
  I: [
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ],
  O: [
    [1, 1],
    [1, 1],
  ],
  T: [
    [0, 1, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  S: [
    [0, 1, 1],
    [1, 1, 0],
    [0, 0, 0],
  ],
  Z: [
    [1, 1, 0],
    [0, 1, 1],
    [0, 0, 0],
  ],
  J: [
    [1, 0, 0],
    [1, 1, 1],
    [0, 0, 0],
  ],
  L: [
    [0, 0, 1],
    [1, 1, 1],
    [0, 0, 0],
  ],
};

const SHAPE_KEYS = Object.keys(SHAPES);

function cloneMatrix(matrix) {
  return matrix.map((row) => row.slice());
}

function rotateMatrixCW(matrix) {
  const n = matrix.length;
  const out = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      out[x][n - 1 - y] = matrix[y][x];
    }
  }
  return out;
}

function rotateMatrixCCW(matrix) {
  const n = matrix.length;
  const out = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      out[n - 1 - x][y] = matrix[y][x];
    }
  }
  return out;
}

function shuffle(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export class SandEngine {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;
    this.colorGrid = new Uint8Array(GRID_W * GRID_H);
    this.shadeGrid = new Uint8Array(GRID_W * GRID_H);
    this.freshGrid = new Uint8Array(GRID_W * GRID_H);
    this.energyGrid = new Uint8Array(GRID_W * GRID_H);
    this.clearMask = new Uint8Array(GRID_W * GRID_H);
    this.visited = new Uint8Array(GRID_W * GRID_H);
    this.bfsQueue = new Int32Array(GRID_W * GRID_H);
    this.componentBuf = new Int32Array(GRID_W * GRID_H);

    this.leftWallY = new Int16Array(6);
    this.rightWallY = new Int16Array(6);
    this.colorCounts = new Int32Array(6);
    this.colorMaxSpan = new Float32Array(6);
    this.colorAnchored = new Uint8Array(6);
    this.analysisVisited = new Uint8Array(GRID_W * GRID_H);

    this.particles = [];
    this.popups = [];
    this.impactWaves = [];
    this.afterimages = [];

    this.reset();
  }

  // Compatibility aliases for older callers; new UI code uses chain fields directly.
  get combo() { return this.chain; }
  set combo(value) { this.chain = value; }
  get streak() { return this.chain; }
  set streak(value) { this.chain = value; }
  get streakDropsLeft() { return this.chainDropsLeft; }
  set streakDropsLeft(value) { this.chainDropsLeft = value; }
  get bestCombo() { return this.bestChain; }
  set bestCombo(value) { this.bestChain = value; }
  get bestStreak() { return this.bestChain; }
  set bestStreak(value) { this.bestChain = value; }

  reset() {
    this.colorGrid.fill(0);
    this.shadeGrid.fill(0);
    this.freshGrid.fill(0);
    this.energyGrid.fill(0);
    this.clearMask.fill(0);
    this.particles = [];
    this.popups = [];
    this.impactWaves = [];
    this.afterimages = [];

    this.shapeBag = [];
    this.colorBag = [];
    this.openingColors = [];
    this.lastSpawnedColor = 0;
    this.colorStreak = 0;

    this.score = 0;
    this.level = 1;
    this.clears = 0;
    this.piecesDropped = 0;
    this.grainsCleared = 0;
    // One canonical chain counter drives scoring, the HUD, and audio escalation.
    this.chain = 0;
    this.chainDropsLeft = 0;
    this.bestChain = 0;
    this.clearDrought = 0;
    this.boardPressure = 0;
    this.totalSandGrains = 0;
    this.pendingDropClearCheck = false;
    this.largestClear = 0;
    this.clutchSaves = 0;
    this.powerClears = 0;
    this.powerProgress = 0;
    this.powerQueued = false;
    this.powerTargetColor = 0;
    this.lastPowerTargetColor = 0;
    this.powerMatchComplete = false;
    this.powerClearActive = false;
    this.powerClearWasClutch = false;
    this.clearKind = null;
    this.nearBridgeColor = 0;
    this.nearBridgeSpan = 0;
    this.nearBridgeAnchored = 0;
    this.colorCounts.fill(0);
    this.colorMaxSpan.fill(0);
    this.colorAnchored.fill(0);
    this.activeColorCount = 3;
    const starters = shuffle([1, 2, 3]);
    this.openingColors = [starters[1], starters[0], starters[0], starters[1], starters[0]];
    this.speedTier = 0;

    this.tick = 0;
    this.clearTimer = 0;
    for (let i = 0; i < this.colorGrid.length; i++) {
      if (this.colorGrid[i] !== 0) this.energyGrid[i] = 4;
    }
    this.clearGrainCount = 0;
    this.clearCentroidX = GRID_W / 2;
    this.clearCentroidY = GRID_H / 2;
    this.clearDominantColor = 1;
    this.sandNeedsCheck = false;
    this.settleFrames = 0;

    this.dangerTimer = 0;
    this.dangerRatio = 0;
    this.hasDangerSand = false;
    this.screenShake = 0;
    this.flashOverlay = 0;

    this.softDropping = false;
    this.gameOver = false;

    this.holdPiece = null;
    this.canHold = true;
    this.nextPiece = this._rollPiece();
    this.nextNextPiece = this._rollPiece();
    this.activePiece = null;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.pieceAge = 0;

    this.ghostY = 0;
    this.ghostMatchesColor = false;

    this._spawnNextPiece();
    // Start with a real reserve piece and a two-piece preview queue.
    this.holdPiece = this._rollPiece();
    this._selectPowerTarget();
    this._updateWallIndicators();
  }

  _analyzeBoardState() {
    this.colorCounts.fill(0);
    this.colorMaxSpan.fill(0);
    this.colorAnchored.fill(0);
    this.analysisVisited.fill(0);
    this.nearBridgeColor = 0;
    this.nearBridgeSpan = 0;
    this.nearBridgeAnchored = 0;

    let totalGrains = 0;
    let highestY = GRID_H;

    for (let y = 0; y < GRID_H; y++) {
      const rowOff = y * GRID_W;
      for (let x = 0; x < GRID_W; x++) {
        const col = this.colorGrid[rowOff + x];
        if (col === 0) continue;
        totalGrains++;
        if (y < highestY) highestY = y;
        if (col <= 5) this.colorCounts[col]++;
      }
    }

    this.totalSandGrains = totalGrains;
    if (totalGrains === 0) {
      this.boardPressure = 0;
      return;
    }

    const heightPressure = Math.max(0, Math.min(1, (GRID_H - highestY) / (GRID_H - DANGER_Y)));
    const fillPressure = Math.min(1, totalGrains / (GRID_W * (GRID_H - DANGER_Y) * 0.62));
    this.boardPressure = Math.min(1, Math.max(heightPressure * 0.75 + fillPressure * 0.25, heightPressure * 0.92));

    let bestHintScore = -1;
    let bestHintColor = 0;
    let bestHintSpan = 0;
    let bestHintAnchored = 0;

    // Fast BFS to find each color's widest connected horizontal bridge span & wall anchors
    const dirs = [1, -1, GRID_W, -GRID_W];
    for (let idx = 0; idx < this.colorGrid.length; idx++) {
      const col = this.colorGrid[idx];
      if (col === 0 || col > this.activeColorCount || this.analysisVisited[idx]) continue;

      let qHead = 0;
      let qTail = 0;
      this.analysisVisited[idx] = 1;
      this.bfsQueue[qTail++] = idx;

      let minX = GRID_W;
      let maxX = 0;
      let compSize = 0;
      let anchorMask = 0;

      while (qHead < qTail) {
        const cur = this.bfsQueue[qHead++];
        const cx = cur % GRID_W;
        compSize++;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cx === 0) anchorMask |= 1;
        if (cx === GRID_W - 1) anchorMask |= 2;

        // Right
        if (cx + 1 < GRID_W) {
          const nIdx = cur + 1;
          if (!this.analysisVisited[nIdx] && this.colorGrid[nIdx] === col) {
            this.analysisVisited[nIdx] = 1;
            this.bfsQueue[qTail++] = nIdx;
          }
        }
        // Left
        if (cx > 0) {
          const nIdx = cur - 1;
          if (!this.analysisVisited[nIdx] && this.colorGrid[nIdx] === col) {
            this.analysisVisited[nIdx] = 1;
            this.bfsQueue[qTail++] = nIdx;
          }
        }
        // Down
        if (cur + GRID_W < this.colorGrid.length) {
          const nIdx = cur + GRID_W;
          if (!this.analysisVisited[nIdx] && this.colorGrid[nIdx] === col) {
            this.analysisVisited[nIdx] = 1;
            this.bfsQueue[qTail++] = nIdx;
          }
        }
        // Up
        if (cur >= GRID_W) {
          const nIdx = cur - GRID_W;
          if (!this.analysisVisited[nIdx] && this.colorGrid[nIdx] === col) {
            this.analysisVisited[nIdx] = 1;
            this.bfsQueue[qTail++] = nIdx;
          }
        }
      }

      if (compSize >= 24) {
        const span = (maxX - minX + 1) / GRID_W;
        if (span > this.colorMaxSpan[col]) {
          this.colorMaxSpan[col] = span;
        }
        this.colorAnchored[col] |= anchorMask;

        // Evaluate the hint from this component alone. Separate piles of the
        // same color must not be combined into a misleading bridge opportunity.
        if (anchorMask !== 0 && span >= NEAR_BRIDGE_SPAN && this.colorCounts[col] >= 12) {
          const score = span + (anchorMask === 3 ? 0.2 : 0.08) + this.colorCounts[col] / 1800;
          if (score > bestHintScore) {
            bestHintScore = score;
            bestHintColor = col;
            bestHintSpan = span;
            bestHintAnchored = anchorMask;
          }
        }
      }
    }

    this.nearBridgeColor = bestHintColor;
    this.nearBridgeSpan = bestHintSpan;
    this.nearBridgeAnchored = bestHintAnchored;
  }

  _nextShapeKey() {
    if (this.shapeBag.length === 0) {
      this.shapeBag = shuffle(SHAPE_KEYS);
    }

    const rescueMode = this.boardPressure > 0.62 || this.clearDrought >= 6;
    const cruising = this.boardPressure < 0.35 && this.chain >= 3;

    if (rescueMode && Math.random() < 0.58) {
      const bridgeFriendly = ['I', 'L', 'J', 'T'];
      const matchIdx = this.shapeBag.findIndex((key) => bridgeFriendly.includes(key));
      if (matchIdx >= 0) {
        return this.shapeBag.splice(matchIdx, 1)[0];
      }
    } else if (cruising && Math.random() < 0.38) {
      const spicy = ['S', 'Z', 'O', 'T'];
      const matchIdx = this.shapeBag.findIndex((key) => spicy.includes(key));
      if (matchIdx >= 0) {
        return this.shapeBag.splice(matchIdx, 1)[0];
      }
    }

    return this.shapeBag.pop();
  }

  _nextColor() {
    let chosen = 1;
    if (this.openingColors.length > 0) {
      chosen = this.openingColors.pop();
    } else {
      const present = [];
      let bestOpportunityColor = 0;
      let bestOpportunityScore = -1;

      for (let col = 1; col <= this.activeColorCount; col++) {
        if (this.colorCounts[col] >= 12) {
          present.push(col);
          const span = this.colorMaxSpan[col];
          const anchored = this.colorAnchored[col] !== 0 ? 0.16 : 0;
          const oppScore = span + anchored + this.colorCounts[col] / 1800;
          if (oppScore > bestOpportunityScore) {
            bestOpportunityScore = oppScore;
            bestOpportunityColor = col;
          }
        }
      }

      const rescueMode = this.boardPressure > 0.62 || this.clearDrought >= 6;
      const cruising = this.boardPressure < 0.35 && this.chain >= 3;

      let boardMatchChance = Math.max(0.56, 0.76 - (this.level - 1) * 0.05);
      if (rescueMode) {
        boardMatchChance = 0.9;
      } else if (cruising) {
        boardMatchChance = Math.min(boardMatchChance, 0.62);
      }

      if (present.length > 0 && Math.random() < boardMatchChance) {
        let totalWeight = 0;
        const weights = present.map((col) => {
          const span = this.colorMaxSpan[col];
          let weight = 1 + Math.min(1.8, this.colorCounts[col] / 180);
          const onLeft = this.leftWallY[col] !== -1;
          const onRight = this.rightWallY[col] !== -1;
          if (onLeft || onRight) weight += 1.2;
          if (onLeft && onRight) weight += 1.0;

          // Block Blast-style near-bridge opportunity boost
          if (span >= 0.72) {
            weight += 4.5;
          } else if (span >= 0.55) {
            weight += 2.6;
          } else if (span >= 0.4) {
            weight += 1.1;
          }

          if (rescueMode && col === bestOpportunityColor) {
            weight *= 2.4;
          } else if (cruising && col === bestOpportunityColor) {
            weight *= 0.72;
          }

          if (col === this.lastSpawnedColor && this.colorStreak >= 3) {
            weight *= 0.3;
          }
          totalWeight += weight;
          return weight;
        });

        let roll = Math.random() * totalWeight;
        chosen = present[present.length - 1];
        for (let idx = 0; idx < present.length; idx++) {
          roll -= weights[idx];
          if (roll <= 0) {
            chosen = present[idx];
            break;
          }
        }
      } else {
        if (this.colorBag.length === 0) {
          const pool = [];
          for (let col = 1; col <= this.activeColorCount; col++) {
            pool.push(col, col);
          }
          this.colorBag = shuffle(pool);
        }
        chosen = this.colorBag.pop();
      }
    }

    if (chosen === this.lastSpawnedColor) {
      this.colorStreak++;
    } else {
      this.lastSpawnedColor = chosen;
      this.colorStreak = 1;
    }
    return chosen;
  }

  _rollPiece() {
    this._analyzeBoardState();
    const shapeKey = this._nextShapeKey();
    const color = this._nextColor();
    return {
      shapeKey,
      color,
      matrix: cloneMatrix(SHAPES[shapeKey]),
      seed: Math.floor(Math.random() * 10000),
    };
  }

  _createActiveFromSpec(spec) {
    const matrix = cloneMatrix(SHAPES[spec.shapeKey]);
    const widthPx = matrix[0].length * CELL_SIZE;
    const rawX = Math.floor((GRID_W - widthPx) / 2);
    const alignedX = Math.round(rawX / MOVE_STEP) * MOVE_STEP;
    const minRow = this._matrixMinRow(matrix);
    const startY = -minRow * CELL_SIZE;

    return {
      shapeKey: spec.shapeKey,
      color: spec.color,
      matrix,
      x: alignedX,
      y: startY,
      seed: spec.seed,
    };
  }

  _matrixMinRow(matrix) {
    for (let y = 0; y < matrix.length; y++) {
      for (let x = 0; x < matrix[y].length; x++) {
        if (matrix[y][x]) return y;
      }
    }
    return 0;
  }

  _piecePan(piece = this.activePiece) {
    if (!piece) return 0;
    const center = piece.x + piece.matrix[0].length * CELL_SIZE * 0.5;
    return Math.max(-0.75, Math.min(0.75, (center / GRID_W) * 2 - 1));
  }

  _spawnNextPiece() {
    const spec = this.nextPiece;
    this.nextPiece = this.nextNextPiece || this._rollPiece();
    this.nextNextPiece = this._rollPiece();
    const candidate = this._createActiveFromSpec(spec);

    if (!this.canPlace(candidate.matrix, candidate.x, Math.floor(candidate.y))) {
      this._triggerGameOver();
      return;
    }

    this.activePiece = candidate;
    this.lockTimer = 0;
    this.lockResets = 0;
    this.pieceAge = 0;
    this.canHold = true;
    this._updateGhost();
    this._ensurePowerTargetAvailable();
  }

  _triggerGameOver() {
    if (this.gameOver) return;
    this.gameOver = true;
    this.activePiece = null;
    this.screenShake = 5.0;
    this.callbacks.onGameOver?.();
  }

  canPlace(matrix, px, py) {
    const size = matrix.length;
    for (let by = 0; by < size; by++) {
      for (let bx = 0; bx < size; bx++) {
        if (!matrix[by][bx]) continue;
        const baseX = px + bx * CELL_SIZE;
        const baseY = py + by * CELL_SIZE;

        if (baseX < 0 || baseX + CELL_SIZE > GRID_W) return false;
        if (baseY + CELL_SIZE > GRID_H) return false;

        for (let gy = 0; gy < CELL_SIZE; gy++) {
          const y = baseY + gy;
          if (y < 0) continue;
          const rowOff = y * GRID_W;
          for (let gx = 0; gx < CELL_SIZE; gx++) {
            if (this.colorGrid[rowOff + baseX + gx] !== 0) {
              return false;
            }
          }
        }
      }
    }
    return true;
  }

  _updateGhost() {
    const piece = this.activePiece;
    if (!piece) return;
    let gy = Math.floor(piece.y);
    while (this.canPlace(piece.matrix, piece.x, gy + 1)) {
      gy++;
    }
    this.ghostY = gy;

    let matches = false;
    const size = piece.matrix.length;
    outer: for (let by = 0; by < size; by++) {
      for (let bx = 0; bx < size; bx++) {
        if (!piece.matrix[by][bx]) continue;
        const checkY = gy + (by + 1) * CELL_SIZE;
        if (checkY < 0 || checkY >= GRID_H) continue;
        const baseX = piece.x + bx * CELL_SIZE;
        const rowOff = checkY * GRID_W;
        for (let gx = 0; gx < CELL_SIZE; gx++) {
          const x = baseX + gx;
          if (x >= 0 && x < GRID_W && this.colorGrid[rowOff + x] === piece.color) {
            matches = true;
            break outer;
          }
        }
      }
    }
    this.ghostMatchesColor = matches;
  }

  _canControlPiece() {
    return !this.gameOver && !this.powerClearActive && this.clearTimer <= 0 && Boolean(this.activePiece);
  }

  move(dir, silent = false) {
    if (!this._canControlPiece()) return false;
    const nextX = this.activePiece.x + dir * MOVE_STEP;
    const py = Math.floor(this.activePiece.y);
    if (this.canPlace(this.activePiece.matrix, nextX, py)) {
      this.activePiece.x = nextX;
      if (this.lockTimer > 0 && this.lockResets < 5) {
        this.lockTimer = 0;
        this.lockResets++;
      }
      this._updateGhost();
      if (!silent) {
        this.callbacks.onMove?.(this._piecePan());
      }
      return true;
    }
    return false;
  }

  moveToTargetX(targetPx) {
    if (!this._canControlPiece()) return false;
    const aligned = Math.round(targetPx / MOVE_STEP) * MOVE_STEP;
    const diff = aligned - this.activePiece.x;
    if (diff === 0) return false;
    const dir = diff > 0 ? 1 : -1;
    let moved = false;
    let steps = Math.min(Math.abs(diff) / MOVE_STEP, 12);
    while (steps-- > 0) {
      if (this.move(dir, true)) {
        moved = true;
      } else {
        break;
      }
    }
    if (moved) {
      this.callbacks.onMove?.(this._piecePan());
    }
    return moved;
  }

  rotate(cw = true) {
    if (!this._canControlPiece()) return false;
    const rotated = cw
      ? rotateMatrixCW(this.activePiece.matrix)
      : rotateMatrixCCW(this.activePiece.matrix);
    const py = Math.floor(this.activePiece.y);
    const kicksX = [0, -4, 4, -8, 8, -12, 12];
    const kicksY = [0, -4];

    for (const ky of kicksY) {
      for (const kx of kicksX) {
        if (this.canPlace(rotated, this.activePiece.x + kx, py + ky)) {
          this.activePiece.matrix = rotated;
          this.activePiece.x += kx;
          this.activePiece.y += ky;
          if (this.lockTimer > 0 && this.lockResets < 5) {
            this.lockTimer = 0;
            this.lockResets++;
          }
          this._updateGhost();
          this.callbacks.onRotate?.(this._piecePan());
          return true;
        }
      }
    }
    return false;
  }

  hold() {
    if (!this._canControlPiece() || !this.canHold) return false;
    const currentSpec = {
      shapeKey: this.activePiece.shapeKey,
      color: this.activePiece.color,
      matrix: cloneMatrix(SHAPES[this.activePiece.shapeKey]),
      seed: this.activePiece.seed,
    };

    if (this.holdPiece) {
      const swapSpec = this.holdPiece;
      const candidate = this._createActiveFromSpec(swapSpec);
      if (!this.canPlace(candidate.matrix, candidate.x, Math.floor(candidate.y))) {
        return false;
      }
      this.holdPiece = currentSpec;
      this.activePiece = candidate;
    } else {
      this.holdPiece = currentSpec;
      this._spawnNextPiece();
    }

    this.canHold = false;
    this.lockTimer = 0;
    this.lockResets = 0;
    this._updateGhost();
    this._ensurePowerTargetAvailable();
    this.callbacks.onHold?.();
    return true;
  }

  setSoftDrop(enabled) {
    if (enabled && !this._canControlPiece()) {
      this.softDropping = false;
      return;
    }
    this.softDropping = enabled;
  }

  hardDrop() {
    if (!this._canControlPiece()) return false;
    this._updateGhost();
    const piece = this.activePiece;
    const startY = Math.floor(piece.y);
    const dropDist = Math.max(0, this.ghostY - startY);

    if (dropDist > 4) {
      // Multi-step fading shape afterimages cascading from startY down to ghostY
      const count = dropDist <= 12 ? 2 : Math.max(3, Math.min(6, Math.round(dropDist / 16)));
      for (let i = 0; i < count; i++) {
        const t = count === 1 ? 0.5 : i / count; // 0 = topmost, approaching 1 = just above impact
        const ay = Math.round(startY + dropDist * (0.08 + t * 0.84));
        const rank = count === 1 ? 1 : i / (count - 1); // 0..1 top -> bottom
        const duration = 0.09 + rank * 0.15; // 0.09s top -> 0.24s bottom (chasing wave!)
        const peakAlpha = 0.2 + rank * 0.38; // 0.20 top -> 0.58 bottom
        this.afterimages.push({
          matrix: cloneMatrix(piece.matrix),
          x: piece.x,
          y: ay,
          color: piece.color,
          peakAlpha,
          life: duration,
          maxLife: duration,
        });
      }
    }

    piece.y = this.ghostY;
    const bonus = Math.floor(dropDist * 0.2);
    if (bonus > 0) {
      this.score += bonus;
      this.callbacks.onScoreGain?.(bonus, 'drop');
    }
    this._lockActivePiece(true);
    return true;
  }

  _grainShade(bx, by, gx, gy, seed) {
    return getSandShade(bx, by, gx, gy, seed, CELL_SIZE);
  }

  _lockActivePiece(isHardDrop = false) {
    const piece = this.activePiece;
    if (!piece) return;
    if (!this.powerTargetColor && !this.powerClearActive && !this.gameOver) {
      this._selectPowerTarget();
    }

    const py = Math.floor(piece.y);
    const size = piece.matrix.length;
    const pan = this._piecePan(piece);
    const matchedColor = this.ghostMatchesColor;
    // Kinetic spread energy: lets sand pour outward naturally into smooth dunes, then settle via friction!
    const baseEnergy = isHardDrop ? 5 : 4;
    let overflowedTop = false;
    let cxSum = 0;
    let cySum = 0;
    let blockCount = 0;
    const landedCells = [];

    for (let by = 0; by < size; by++) {
      for (let bx = 0; bx < size; bx++) {
        if (!piece.matrix[by][bx]) continue;
        const baseX = piece.x + bx * CELL_SIZE;
        const baseY = py + by * CELL_SIZE;
        blockCount++;
        cxSum += baseX + CELL_SIZE * 0.5;
        cySum += baseY + CELL_SIZE;

        if (baseY < 0) {
          overflowedTop = true;
        }

        let cellWritten = false;
        for (let gy = 0; gy < CELL_SIZE; gy++) {
          const y = baseY + gy;
          if (y < 0 || y >= GRID_H) continue;
          const rowOff = y * GRID_W;
          for (let gx = 0; gx < CELL_SIZE; gx++) {
            const x = baseX + gx;
            if (x < 0 || x >= GRID_W) continue;
            if (this.colorGrid[rowOff + x] === 0) {
              this.colorGrid[rowOff + x] = piece.color;
              this.shadeGrid[rowOff + x] = this._grainShade(bx, by, gx, gy, piece.seed);
              this.freshGrid[rowOff + x] = isHardDrop ? 6 : 4;
              // Outer/lower grains get slightly extra scatter energy for organic spreading
              const edgeBoost = gx === 0 || gx === CELL_SIZE - 1 ? 1 : 0;
              this.energyGrid[rowOff + x] = baseEnergy + edgeBoost;
              cellWritten = true;
            }
          }
        }
        if (cellWritten) {
          landedCells.push({ x: baseX, y: baseY, bx, by, seed: piece.seed, color: piece.color });
        }

        const puffCount = isHardDrop ? 5 : 3;
        for (let i = 0; i < puffCount; i++) {
          this.particles.push({
            x: baseX + Math.random() * CELL_SIZE,
            y: Math.min(GRID_H - 1, Math.max(0, baseY + CELL_SIZE - Math.random() * 2)),
            vx: (Math.random() - 0.5) * (isHardDrop ? 34 : 22),
            vy: -(10 + Math.random() * (isHardDrop ? 22 : 14)),
            color: piece.color,
            shade: Math.floor(Math.random() * 2),
            kind: matchedColor && i === 0 ? 'star' : 'dot',
            life: 0.25 + Math.random() * 0.2,
            maxLife: 0.45,
          });
        }
      }
    }

    let impactX = GRID_W / 2;
    let impactY = GRID_H - 2;
    if (blockCount > 0) {
      impactX = cxSum / blockCount;
      impactY = Math.min(GRID_H - 2, Math.max(2, cySum / blockCount));
      this.impactWaves.push({
        x: impactX,
        y: impactY,
        color: piece.color,
        radius: 3,
        maxRadius: isHardDrop ? 18 : matchedColor ? 15 : 10,
        matched: matchedColor,
        life: isHardDrop ? 0.22 : 0.16,
        maxLife: isHardDrop ? 0.22 : 0.16,
      });

      if (matchedColor) {
        for (let i = 0; i < 4; i++) {
          this.particles.push({
            x: impactX + (Math.random() - 0.5) * 16,
            y: impactY - Math.random() * 4,
            vx: (Math.random() - 0.5) * 14,
            vy: -16 - Math.random() * 16,
            color: piece.color,
            shade: 0,
            kind: 'star',
            life: 0.38 + Math.random() * 0.2,
            maxLife: 0.58,
          });
        }
      }
    }

    if (isHardDrop) {
      this.screenShake = Math.max(this.screenShake, 2.2);
      if (blockCount > 0) {
        const kickX = cxSum / blockCount;
        const kickY = Math.min(GRID_H - 1, Math.max(2, cySum / blockCount));
        for (const dir of [-1, 1]) {
          for (let k = 0; k < 3; k++) {
            this.particles.push({
              x: kickX + dir * (4 + k * 3),
              y: kickY - Math.random() * 2,
              vx: dir * (28 + k * 14 + Math.random() * 10),
              vy: -(4 + Math.random() * 10),
              color: piece.color,
              shade: 0,
              kind: k === 0 ? 'spark' : 'dot',
              life: 0.18 + Math.random() * 0.12,
              maxLife: 0.3,
            });
          }
        }
      }
    }

    const powerColorMatch =
      matchedColor &&
      blockCount > 0 &&
      !overflowedTop &&
      this.powerTargetColor === piece.color;
    const powerMatch = this.powerQueued && !this.powerMatchComplete && powerColorMatch;
    if (powerColorMatch) {
      this._addPowerCharge(POWER_MATCH_CHARGE, {
        source: 'match',
        color: piece.color,
        fillColor: this.powerTargetColor,
        x: impactX,
        y: impactY,
        cells: landedCells.map((cell) => ({ ...cell })),
      });
    }
    if (powerMatch) this._completePowerMatch();

    if (this.pendingDropClearCheck) {
      this._consumeUnmatchedDropForChain();
    }
    this.piecesDropped += 1;
    this.clearDrought += 1;
    this.pendingDropClearCheck = true;
    this.sandNeedsCheck = true;
    this.settleFrames = 0;
    this.callbacks.onLand?.(isHardDrop, matchedColor, pan);
    this._updateWallIndicators();

    if (overflowedTop) {
      this._triggerGameOver();
      return;
    }

    this._spawnNextPiece();
  }

  _moveGrain(fromIdx, toIdx, nextEnergy) {
    this.colorGrid[toIdx] = this.colorGrid[fromIdx];
    this.shadeGrid[toIdx] = this.shadeGrid[fromIdx];
    this.freshGrid[toIdx] = this.freshGrid[fromIdx];
    this.energyGrid[toIdx] = nextEnergy;
    this.colorGrid[fromIdx] = 0;
    this.freshGrid[fromIdx] = 0;
    this.energyGrid[fromIdx] = 0;
  }

  // Kinetic granular sand physics:
  // - Grains falling straight down gain momentum (up to 10) for fluid avalanches
  // - Energetic grains spread naturally along 45° slopes while losing 1 energy per sideways slip
  // - Settled grains still tumble off steep cliffs (>= 2px drop) or isolated peaks
  // Result: gorgeous organic flowing sand mounds that merge well, without endless center-spam sheeting!
  _stepSandOnce() {
    let moved = 0;
    const tickParity = this.tick & 1;

    for (let y = GRID_H - 2; y >= 0; y--) {
      const rowOff = y * GRID_W;
      const belowOff = (y + 1) * GRID_W;
      const below2Off = y + 2 < GRID_H ? (y + 2) * GRID_W : -1;
      const leftToRight = ((y + tickParity) & 1) === 0;

      for (let i = 0; i < GRID_W; i++) {
        const x = leftToRight ? i : GRID_W - 1 - i;
        const idx = rowOff + x;
        const color = this.colorGrid[idx];
        if (color === 0 || this.clearMask[idx] !== 0) continue;

        const energy = this.energyGrid[idx];
        const downIdx = belowOff + x;

        if (this.colorGrid[downIdx] === 0) {
          this._moveGrain(idx, downIdx, energy);
          moved++;
          continue;
        }

        const openLeft1 = x > 0 && this.colorGrid[belowOff + x - 1] === 0;
        const openRight1 = x < GRID_W - 1 && this.colorGrid[belowOff + x + 1] === 0;

        if (!openLeft1 && !openRight1) {
          if (energy > 0) this.energyGrid[idx] = energy - 1;
          continue;
        }

        const steepLeft = openLeft1 && below2Off >= 0 && this.colorGrid[below2Off + x - 1] === 0;
        const steepRight = openRight1 && below2Off >= 0 && this.colorGrid[below2Off + x + 1] === 0;

        const isolatedTip =
          openLeft1 &&
          openRight1 &&
          (x === 0 || this.colorGrid[rowOff + x - 1] === 0) &&
          (x === GRID_W - 1 || this.colorGrid[rowOff + x + 1] === 0);

        const canSpread = energy > 0;
        const canLeft = openLeft1 && (steepLeft || isolatedTip || canSpread);
        const canRight = openRight1 && (steepRight || isolatedTip || canSpread);

        if (canLeft && canRight) {
          const goLeft = ((x * 13 + y * 7 + this.tick) & 1) === 0;
          const target = belowOff + (goLeft ? x - 1 : x + 1);
          const isSteep = goLeft ? steepLeft : steepRight;
          this._moveGrain(idx, target, Math.max(0, energy - 1));
          moved++;
        } else if (canLeft) {
          const target = belowOff + x - 1;
          this._moveGrain(idx, target, Math.max(0, energy - 1));
          moved++;
        } else if (canRight) {
          const target = belowOff + x + 1;
          this._moveGrain(idx, target, Math.max(0, energy - 1));
          moved++;
        }
      }
    }

    return moved;
  }

  _consumeUnmatchedDropForChain() {
    this.pendingDropClearCheck = false;
    if (this.chainDropsLeft > 0) {
      this.chainDropsLeft -= 1;
      if (this.chainDropsLeft <= 0) {
        this.chain = 0;
      }
      this.callbacks.onChainChange?.(this.chain, this.chainDropsLeft);
    }
  }

  _updateWallIndicators() {
    this.leftWallY.fill(-1);
    this.rightWallY.fill(-1);
    for (let y = GRID_H - 1; y >= 0; y--) {
      const leftC = this.colorGrid[y * GRID_W];
      if (leftC > 0 && this.leftWallY[leftC] === -1) {
        this.leftWallY[leftC] = y;
      }
      const rightC = this.colorGrid[y * GRID_W + GRID_W - 1];
      if (rightC > 0 && this.rightWallY[rightC] === -1) {
        this.rightWallY[rightC] = y;
      }
    }
  }

  checkAndTriggerClears() {
    if (this.clearTimer > 0) return false;
    this.visited.fill(0);
    this.clearMask.fill(0);
    let totalMatched = 0;
    let sumX = 0;
    let sumY = 0;
    let dominantColor = 1;
    let maxColorCount = 0;
    const clearedCells = [];

    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];

    // Scan every cell, not just the left edge. A component is eligible only
    // when the same connected color touches both walls (the L-to-R bridge rule).
    for (let startIdx = 0; startIdx < this.colorGrid.length; startIdx++) {
      const color = this.colorGrid[startIdx];
      if (color === 0 || this.visited[startIdx]) continue;

      let qHead = 0;
      let qTail = 0;
      let compLen = 0;
      let touchesLeft = false;
      let touchesRight = false;

      this.visited[startIdx] = 1;
      this.bfsQueue[qTail++] = startIdx;

      while (qHead < qTail) {
        const curr = this.bfsQueue[qHead++];
        this.componentBuf[compLen++] = curr;

        const cx = curr % GRID_W;
        const cy = Math.floor(curr / GRID_W);
        if (cx === 0) touchesLeft = true;
        if (cx === GRID_W - 1) touchesRight = true;

        for (let d = 0; d < 4; d++) {
          const nx = cx + dirs[d][0];
          const ny = cy + dirs[d][1];
          if (nx < 0 || nx >= GRID_W || ny < 0 || ny >= GRID_H) continue;
          const nIdx = ny * GRID_W + nx;
          if (!this.visited[nIdx] && this.colorGrid[nIdx] === color) {
            this.visited[nIdx] = 1;
            this.bfsQueue[qTail++] = nIdx;
          }
        }
      }

      if (touchesLeft && touchesRight && compLen >= MIN_BRIDGE_GRAINS) {
        for (let i = 0; i < compLen; i++) {
          const idx = this.componentBuf[i];
          const x = idx % GRID_W;
          const y = Math.floor(idx / GRID_W);
          this.clearMask[idx] = 1;
          // This is a one-grain board cell, unlike the 8x8 landed-piece cells.
          // Snapshot it before the normal clear animation removes the source.
          clearedCells.push({
            x,
            y,
            color: this.colorGrid[idx],
            shade: this.shadeGrid[idx],
            grain: true,
          });
          sumX += x;
          sumY += y;
        }
        totalMatched += compLen;
        if (compLen > maxColorCount) {
          maxColorCount = compLen;
          dominantColor = color;
        }
      }
    }

    if (totalMatched > 0) {
      this.clearTimer = CLEAR_DURATION;
      this.clearKind = 'bridge';
      this.clearGrainCount = totalMatched;
      this.clearCentroidX = sumX / totalMatched;
      this.clearCentroidY = sumY / totalMatched;
      this.clearDominantColor = dominantColor;
      this.chain += 1;
      this.bestChain = Math.max(this.bestChain, this.chain);
      this.chainDropsLeft = CHAIN_DROP_WINDOW;
      this.clearDrought = 0;
      this.pendingDropClearCheck = false;
      this.screenShake = Math.min(5.2, 2.0 + this.chain * 1.0);
      this.flashOverlay = Math.min(0.42, 0.14 + this.chain * 0.08);
      this.callbacks.onChainChange?.(this.chain, this.chainDropsLeft);
      this.callbacks.onClearStart?.(this.chain, totalMatched, this.chain);
      this._addPowerCharge(POWER_CLEAR_CHARGE, {
        source: 'bridge',
        color: dominantColor,
        x: this.clearCentroidX,
        y: this.clearCentroidY,
        cells: clearedCells,
      });
      return true;
    }

    return false;
  }

  _selectPowerTarget() {
    // Choose a fresh random color for each objective. Avoid the previous
    // target when possible so consecutive objectives do not repeat it.
    const colorCount = Math.max(1, this.activeColorCount);
    const colors = Array.from({ length: colorCount }, (_, index) => index + 1);
    const choices =
      colorCount > 1 && this.lastPowerTargetColor
        ? colors.filter((color) => color !== this.lastPowerTargetColor)
        : colors;
    const target = choices[Math.floor(Math.random() * choices.length)] || choices[0];
    this.powerTargetColor = target;
    this.lastPowerTargetColor = target;
    this.powerMatchComplete = false;
    this._ensurePowerTargetAvailable();
  }

  _ensurePowerTargetAvailable() {
    if (!this.powerTargetColor || this.powerMatchComplete || this.gameOver || this.powerClearActive) return;
    const inPreviews = [this.nextPiece, this.nextNextPiece].some(
      (piece) => piece?.color === this.powerTargetColor,
    );
    if (inPreviews) return;

    // A missed target piece must not make the objective impossible. Replace
    // the second preview with a valid target-colored piece when necessary.
    const spec = this._rollPiece();
    spec.color = this.powerTargetColor;
    if (!this.nextPiece) this.nextPiece = spec;
    else if (!this.nextNextPiece) this.nextNextPiece = spec;
    else this.nextNextPiece = spec;
  }

  _completePowerMatch() {
    if (!this.powerQueued || !this.powerTargetColor || this.powerMatchComplete) return false;
    this.powerMatchComplete = true;
    // Require a fresh sand-settle window before releasing the clear.
    this.sandNeedsCheck = true;
    this.settleFrames = 0;
    this.callbacks.onPowerMatch?.(this.powerTargetColor);
    return true;
  }

  _addPowerCharge(amount, meta = {}) {
    if (this.gameOver || this.powerClearActive || amount <= 0) return null;
    if (!this.powerTargetColor) this._selectPowerTarget();
    const previousProgress = this.powerProgress;
    const wasReady = previousProgress >= POWER_MAX;
    this.powerProgress = Math.min(POWER_MAX, this.powerProgress + amount);
    const appliedAmount = this.powerProgress - previousProgress;
    if (!wasReady && this.powerProgress >= POWER_MAX) {
      this.powerQueued = true;
      this._ensurePowerTargetAvailable();
      this.callbacks.onPowerReady?.(this.powerTargetColor);
    }

    // Charge events are snapshots, not a second power state. Source color and
    // HUD fill color are separate: bridge sand keeps its own colors, while
    // blocks always use the target/match color captured for this charge.
    const fillColor = Number.isFinite(meta.fillColor)
      ? meta.fillColor
      : this.powerTargetColor || meta.color || 1;
    const event = {
      source: meta.source || 'other',
      color: meta.color || fillColor,
      fillColor,
      x: Number.isFinite(meta.x) ? meta.x : GRID_W / 2,
      y: Number.isFinite(meta.y) ? meta.y : GRID_H / 2,
      cells: Array.isArray(meta.cells)
        ? meta.cells.map((cell) => ({ ...cell }))
        : [],
      amount: appliedAmount,
      requestedAmount: amount,
      previousProgress,
      progress: this.powerProgress,
      ready: this.powerQueued,
    };
    // A target match at 100% still gets its arrival pulse, even though no
    // additional power can be applied.
    if (appliedAmount > 0 || event.source === 'match') {
      this.callbacks.onPowerCharge?.(event);
    }
    return event;
  }

  _startPowerClear() {
    if (
      this.gameOver ||
      this.clearTimer > 0 ||
      !this.powerQueued ||
      !this.powerTargetColor ||
      !this.powerMatchComplete
    ) {
      return false;
    }

    let count = 0;
    const targetColor = this.powerTargetColor;
    this.clearMask.fill(0);
    for (let i = 0; i < this.colorGrid.length; i++) {
      // Power clear is color-selective: remove only the current target and
      // leave every other color in the game canvas.
      if (this.colorGrid[i] === targetColor) {
        this.clearMask[i] = 1;
        count += 1;
      }
    }

    this.powerQueued = false;
    this.powerClearActive = true;
    this.clearKind = 'power';
    this.clearTimer = CLEAR_DURATION;
    this.clearGrainCount = count;
    this.clearCentroidX = GRID_W / 2;
    this.clearCentroidY = GRID_H / 2;
    this.clearDominantColor = targetColor;
    this.powerClearWasClutch = this.hasDangerSand || this.dangerRatio > 0.12;
    // The current piece is replaced after the animation, while the score,
    // level, hold, and preview queues remain intact. Other settled colors stay.
    this.activePiece = null;
    this.pendingDropClearCheck = false;
    this.softDropping = false;
    this.screenShake = Math.max(this.screenShake, 4.5);
    this.flashOverlay = Math.max(this.flashOverlay, 0.42);
    this.callbacks.onPowerClearStart?.(count);
    return true;
  }

  _finishPowerClear(removed, isClutch) {
    this.lastPowerTargetColor = this.powerTargetColor || this.lastPowerTargetColor;
    this.powerProgress = 0;
    this.powerQueued = false;
    this.powerTargetColor = 0;
    this.powerMatchComplete = false;
    this.powerClearActive = false;
    this.clearKind = null;
    this.callbacks.onPowerReset?.();
    this.powerClears += 1;
    this.grainsCleared += removed;
    this.score += POWER_CLEAR_BONUS;
    this.chain = 0;
    this.chainDropsLeft = 0;
    this.clearDrought = 0;
    this.pendingDropClearCheck = false;
    this.dangerTimer = 0;
    this.dangerRatio = 0;
    this.hasDangerSand = false;
    this.sandNeedsCheck = true;
    this.settleFrames = 0;
    // Target-only clearing can leave other colors above the danger line.
    // Refresh the board-derived state instead of assuming the canvas is empty.
    this._updateWallIndicators();
    this._analyzeBoardState();
    this._checkDanger(0, 0);
    this.callbacks.onScoreGain?.(POWER_CLEAR_BONUS, 'power', 1);
    this.callbacks.onPowerClearBurst?.(removed, { isClutch });
    this._spawnNextPiece();
  }

  _finishClear() {
    const isPowerClear = this.powerClearActive;
    const totalSandBeforeClear = this.totalSandGrains;
    const isClutch = this.hasDangerSand || this.dangerRatio > 0.12;
    let removed = 0;
    for (let i = 0; i < this.clearMask.length; i++) {
      if (this.clearMask[i] !== 0) {
        const color = this.colorGrid[i];
        this.colorGrid[i] = 0;
        this.freshGrid[i] = 0;
        this.energyGrid[i] = 0;
        this.clearMask[i] = 0;
        removed++;

        if (removed % 6 === 0 && this.particles.length < 220) {
          const x = i % GRID_W;
          const y = (i - x) / GRID_W;
          const roll = removed % 18;
          this.particles.push({
            x,
            y,
            vx: (Math.random() - 0.5) * 56,
            vy: -(18 + Math.random() * 42),
            color: color || this.clearDominantColor,
            shade: 0,
            kind: roll === 0 ? 'star' : roll === 6 ? 'diamond' : 'spark',
            life: 0.4 + Math.random() * 0.36,
            maxLife: 0.76,
          });
        }
      }
    }

    this.impactWaves.push({
      x: this.clearCentroidX,
      y: this.clearCentroidY,
      color: this.clearDominantColor,
      radius: 4,
      maxRadius: 34,
      matched: true,
      life: 0.28,
      maxLife: 0.28,
    });

    const clearWasClutch = isPowerClear ? this.powerClearWasClutch : isClutch;
    this.largestClear = Math.max(this.largestClear, removed);
    if (clearWasClutch) this.clutchSaves += 1;

    if (isPowerClear) {
      this._finishPowerClear(removed, clearWasClutch);
      return;
    }

    const basePoints = Math.max(100, Math.round(removed * 0.9));
    const chainMult = 1 + Math.min(2.0, Math.max(0, this.chain - 1) * 0.25);
    const isMega =
      removed >= 550 || (totalSandBeforeClear >= 280 && removed / totalSandBeforeClear >= 0.65);
    const clutchBonus = isClutch ? Math.round(basePoints * 0.6) : 0;
    const megaBonus = isMega ? Math.round(basePoints * 0.5) : 0;
    const earned = Math.round(basePoints * chainMult * this.level) + clutchBonus + megaBonus;

    this.score += earned;
    this.clears += 1;
    this.grainsCleared += removed;

    const prevLevel = this.level;
    this.level = 1 + Math.floor(this.clears / 2);
    let unlockedColor = 0;
    if (this.level >= 2 && this.activeColorCount < 4) {
      this.activeColorCount = 4;
      this.colorBag = [];
      unlockedColor = 4;
    }
    if (this.level >= 4 && this.activeColorCount < 5) {
      this.activeColorCount = 5;
      this.colorBag = [];
      unlockedColor = 5;
    }

    let praise = '';
    if (this.chain >= 3) {
      praise = 'UNBELIEVABLE!';
    } else if (isMega || this.chain === 2) {
      praise = 'AMAZING!';
    } else if (isClutch) {
      praise = 'CLUTCH SAVE!';
    } else if (this.chain >= 2) {
      praise = 'GREAT!';
    } else if (removed >= 240) {
      praise = 'NICE!';
    }

    if (isClutch) {
      this.flashOverlay = Math.max(this.flashOverlay, 0.36);
    }

    this.callbacks.onScoreGain?.(earned, this.chain > 1 ? 'combo' : 'clear', this.chain);
    this.callbacks.onClearBurst?.(this.chain, removed, {
      chain: this.chain,
      chainDropsLeft: this.chainDropsLeft,
      streak: this.chain,
      streakDropsLeft: this.chainDropsLeft,
      isClutch,
      isMega,
      praise,
    });
    if (this.level > prevLevel) {
      this.callbacks.onLevelUp?.(this.level, unlockedColor);
    }

    const popupX = Math.max(22, Math.min(GRID_W - 22, this.clearCentroidX));
    const popupY = Math.max(30, Math.min(GRID_H - 18, this.clearCentroidY));

    this.popups.push({
      text: `+${earned}`,
      x: popupX,
      y: popupY,
      color: '#ffe07d',
      scale: earned >= 500 || this.chain > 1 || isMega ? 2 : 1,
      age: 0,
      life: 1.15,
      maxLife: 1.15,
    });

    if (this.chain > 1) {
      this.popups.push({
        text: this.chain >= 3 ? `UNBELIEVABLE X${this.chain}!` : `CHAIN X${this.chain}!`,
        x: GRID_W / 2,
        y: Math.max(18, popupY - 14),
        color: '#ff9ca6',
        scale: 1,
        age: 0,
        life: 1.25,
        maxLife: 1.25,
      });
    } else if (isClutch) {
      this.popups.push({
        text: 'CLUTCH SAVE!',
        x: GRID_W / 2,
        y: Math.max(18, popupY - 14),
        color: '#7df9ff',
        scale: 1,
        age: 0,
        life: 1.25,
        maxLife: 1.25,
      });
    } else if (isMega) {
      this.popups.push({
        text: 'MEGA CLEAR!',
        x: GRID_W / 2,
        y: Math.max(18, popupY - 14),
        color: '#fff3b0',
        scale: 1,
        age: 0,
        life: 1.25,
        maxLife: 1.25,
      });
    } else if (praise) {
      this.popups.push({
        text: this.chain >= 2 ? `${praise} X${this.chain}` : praise,
        x: GRID_W / 2,
        y: Math.max(18, popupY - 14),
        color: this.chain >= 3 ? '#ff9ca6' : '#8df0b8',
        scale: 1,
        age: 0,
        life: 1.15,
        maxLife: 1.15,
      });
    } else if (unlockedColor === 4) {
      this.popups.push({
        text: '4TH COLOR!',
        x: GRID_W / 2,
        y: Math.max(18, popupY - 13),
        color: '#82c0ff',
        scale: 1,
        age: 0,
        life: 1.4,
        maxLife: 1.4,
      });
    } else if (unlockedColor === 5) {
      this.popups.push({
        text: '5TH COLOR!',
        x: GRID_W / 2,
        y: Math.max(18, popupY - 13),
        color: '#f0a3ff',
        scale: 1,
        age: 0,
        life: 1.45,
        maxLife: 1.45,
      });
    } else if (this.level > prevLevel) {
      this.popups.push({
        text: `LEVEL ${this.level}!`,
        x: GRID_W / 2,
        y: Math.max(18, popupY - 12),
        color: '#7ff0ad',
        scale: 1,
        age: 0,
        life: 1.25,
        maxLife: 1.25,
      });
    }

    this.clearKind = null;
    this.clearGrainCount = 0;
    this.sandNeedsCheck = true;
    this.settleFrames = 0;
    this._updateWallIndicators();
    if (this.activePiece) {
      this._updateGhost();
    }
  }

  _updateEffects(dt) {
    for (let i = 0; i < this.freshGrid.length; i++) {
      if (this.freshGrid[i] > 0) this.freshGrid[i]--;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy += (p.kind === 'star' ? 42 : 95) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    for (let i = this.popups.length - 1; i >= 0; i--) {
      const pop = this.popups[i];
      pop.age += dt;
      pop.life -= dt;
      if (pop.life <= 0) {
        this.popups.splice(i, 1);
        continue;
      }
      const easeUp = pop.age < 0.14 ? 26 : 11;
      pop.y -= easeUp * dt;
    }

    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      const ai = this.afterimages[i];
      ai.life -= dt;
      if (ai.life <= 0) this.afterimages.splice(i, 1);
    }

    for (let i = this.impactWaves.length - 1; i >= 0; i--) {
      const wave = this.impactWaves[i];
      wave.life -= dt;
      if (wave.life <= 0) {
        this.impactWaves.splice(i, 1);
        continue;
      }
      const progress = 1 - wave.life / wave.maxLife;
      wave.radius = 3 + (wave.maxRadius - 3) * (1 - Math.pow(1 - progress, 2));
    }
  }

  _checkDanger(dt, movedSand) {
    let highestAbove = false;
    for (let y = 0; y < DANGER_Y; y++) {
      const rowOff = y * GRID_W;
      for (let x = 0; x < GRID_W; x++) {
        if (this.colorGrid[rowOff + x] !== 0 && this.clearMask[rowOff + x] === 0) {
          highestAbove = true;
          break;
        }
      }
      if (highestAbove) break;
    }

    this.hasDangerSand = highestAbove;

    if (highestAbove && this.clearTimer <= 0) {
      const rate = movedSand > 42 ? 0.5 : 1.0;
      this.dangerTimer += dt * rate;
      this.dangerRatio = Math.min(1, this.dangerTimer / DANGER_LIMIT);
      if (this.dangerRatio > 0.2) this.callbacks.onDanger?.(this.dangerRatio);
      if (this.dangerTimer >= DANGER_LIMIT) {
        this._triggerGameOver();
      }
    } else {
      this.dangerTimer = Math.max(0, this.dangerTimer - dt * 1.9);
      this.dangerRatio = Math.min(1, this.dangerTimer / DANGER_LIMIT);
    }
  }

  getFallSpeed() {
    // Difficulty is a survival curve, not a score curve. Big clears therefore
    // feel like relief instead of accidentally making the next piece faster.
    const pieceProgress = Math.min(1, this.piecesDropped / 180);
    return 10 + pieceProgress * 18;
  }

  _checkSpeedMilestone() {
    let nextTier = this.speedTier;
    while (
      nextTier < SPEED_MILESTONES.length &&
      this.piecesDropped >= SPEED_MILESTONES[nextTier]
    ) {
      nextTier++;
    }
    if (nextTier > this.speedTier) {
      this.speedTier = nextTier;
      const milestone = SPEED_MILESTONES[nextTier - 1];
      this.popups.push({
        text: 'SPEED UP!',
        x: GRID_W / 2,
        y: Math.max(30, DANGER_Y + 14),
        color: '#82c0ff',
        scale: 1,
        age: 0,
        life: 1.25,
        maxLife: 1.25,
      });
      this.callbacks.onSpeedUp?.(this.speedTier, milestone);
    }
  }

  update(dt) {
    const clampedDt = Math.min(dt, 0.05);
    this.tick++;

    if (this.screenShake > 0) {
      this.screenShake = Math.max(0, this.screenShake - clampedDt * 15);
    }
    if (this.flashOverlay > 0) {
      this.flashOverlay = Math.max(0, this.flashOverlay - clampedDt * 1.8);
    }

    this._updateEffects(clampedDt);

    if (this.gameOver) return;

    if (this.clearTimer > 0) {
      this.clearTimer -= clampedDt;
      if (this.clearTimer <= 0) {
        this.clearTimer = 0;
        this._finishClear();
      }
    }

    const moved1 = this._stepSandOnce();
    const moved2 = this._stepSandOnce();
    const totalMoved = moved1 + moved2;

    if (totalMoved > 0) {
      this.sandNeedsCheck = true;
      this.settleFrames = 0;
      this._updateWallIndicators();
      this.callbacks.onSandFlow?.(totalMoved);
    } else if (this.clearTimer <= 0 && this.sandNeedsCheck) {
      this.settleFrames++;
      if (this.settleFrames >= SETTLE_FRAMES_REQUIRED) {
        this.sandNeedsCheck = false;
        this.settleFrames = 0;
        this._analyzeBoardState();
        const cleared = this.checkAndTriggerClears();
        if (!cleared && this.pendingDropClearCheck) {
          this._consumeUnmatchedDropForChain();
        }
      }
    }

    // A completed target match releases the clear only after the sand has
    // finished moving and any normal clear animation has finished.
    const sandSettled = totalMoved === 0 && !this.sandNeedsCheck && this.clearTimer <= 0;
    if (this.powerQueued && this.powerMatchComplete && sandSettled) {
      this._startPowerClear();
    }

    if (this.activePiece && this.clearTimer <= 0) {
      this.pieceAge += clampedDt;
      this._checkSpeedMilestone();
      const baseSpeed = this.getFallSpeed();
      const fallSpeed = this.softDropping ? Math.max(90, baseSpeed * 3.5) : baseSpeed;
      const deltaY = fallSpeed * clampedDt;

      const curIntY = Math.floor(this.activePiece.y);
      const nextFloatY = this.activePiece.y + deltaY;
      const nextIntY = Math.floor(nextFloatY);

      let landed = false;
      let yWalk = curIntY;
      while (yWalk < nextIntY) {
        if (this.canPlace(this.activePiece.matrix, this.activePiece.x, yWalk + 1)) {
          yWalk++;
        } else {
          landed = true;
          break;
        }
      }

      if (landed) {
        this.activePiece.y = yWalk;
      } else {
        this.activePiece.y = nextFloatY;
        if (
          !this.canPlace(
            this.activePiece.matrix,
            this.activePiece.x,
            Math.floor(this.activePiece.y) + 1
          )
        ) {
          landed = true;
        }
      }

      if (this.softDropping && yWalk > curIntY) {
        this.score += 1;
        this.callbacks.onSoftDropTick?.(this._piecePan());
        if ((this.tick % 4) === 0 && this.afterimages.length < 18) {
          const p = this.activePiece;
          this.afterimages.push({
            matrix: cloneMatrix(p.matrix),
            x: p.x,
            y: Math.floor(p.y),
            color: p.color,
            peakAlpha: 0.24,
            life: 0.11,
            maxLife: 0.11,
          });
        }
      }

      this._updateGhost();

      if (landed) {
        this.lockTimer += clampedDt * (this.softDropping ? 2.4 : 1.0);
        if (this.lockTimer >= 0.24) {
          this._lockActivePiece(false);
        }
      } else {
        this.lockTimer = 0;
      }
    }

    this._checkDanger(clampedDt, totalMoved);
  }
}
