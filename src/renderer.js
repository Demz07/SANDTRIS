import {
  FLASH_ABGR,
  hexToAbgr,
  SAND_ABGR,
  SAND_COLORS,
} from './palette.js';
import { drawPixelText } from './pixelUI.js';
import { drawSandCells, getSandShade } from './sandGraphics.js';
import {
  CELL_SIZE,
  CLEAR_DURATION,
  DANGER_Y,
  GRID_H,
  GRID_W,
} from './sandEngine.js';

const DISPLAY_SCALE = 3; // 312x552 display canvas -> crisp 3x3 sand grains + true 1px hairline ghost borders

export class SandRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.canvas.width = GRID_W * DISPLAY_SCALE;
    this.canvas.height = GRID_H * DISPLAY_SCALE;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.ctx.imageSmoothingEnabled = false;

    // Offscreen 1:1 logical sand canvas (104x184) blitted nearest-neighbor at 3x
    this.sandCanvas = document.createElement('canvas');
    this.sandCanvas.width = GRID_W;
    this.sandCanvas.height = GRID_H;
    this.sandCtx = this.sandCanvas.getContext('2d', { alpha: false });
    this.sandCtx.imageSmoothingEnabled = false;

    this.imageData = this.sandCtx.createImageData(GRID_W, GRID_H);
    this.buf32 = new Uint32Array(this.imageData.data.buffer);
    this.bgTemplate = new Uint32Array(GRID_W * GRID_H);

    this.ambientMotes = Array.from({ length: 16 }, (_, i) => ({
      x: (i * 19 + 7) % GRID_W,
      y: (i * 23 + 11) % GRID_H,
      speedY: -2.0 - (i % 4) * 1.0,
      phase: i * 1.1,
      color: i % 3 === 0 ? '#2f2554' : i % 2 === 0 ? '#3d2859' : '#252b4f',
    }));

    this._buildBackgroundTemplate();
  }

  _buildBackgroundTemplate() {
    const bands = [
      hexToAbgr('#080614'),
      hexToAbgr('#0c091c'),
      hexToAbgr('#110d26'),
      hexToAbgr('#171130'),
      hexToAbgr('#1f153b'),
    ];
    const stripeShift = hexToAbgr('#140f2b');
    const gridDot = hexToAbgr('#221b40');
    const wallNotch = hexToAbgr('#2e2452');
    const floorGlow = hexToAbgr('#352154');

    for (let y = 0; y < GRID_H; y++) {
      const rowOff = y * GRID_W;
      const t = (y / (GRID_H - 1)) * (bands.length - 1);
      const bIdx = Math.min(bands.length - 1, Math.floor(t));
      const nextIdx = Math.min(bands.length - 1, bIdx + 1);
      const frac = t - bIdx;
      const isMacroH = y % CELL_SIZE === 0;

      for (let x = 0; x < GRID_W; x++) {
        const bayer = ((x & 1) * 2 + (y & 1)) / 4;
        let pixel = frac > bayer ? bands[nextIdx] : bands[bIdx];

        const colBand = Math.floor(x / CELL_SIZE) & 1;
        if (colBand && y > DANGER_Y && ((x + y) & 1) === 0 && bIdx <= 2) {
          pixel = stripeShift;
        }
        if (isMacroH && x % CELL_SIZE === 0) {
          pixel = gridDot;
        }
        if ((x === 0 || x === GRID_W - 1) && y % 16 === 0) {
          pixel = wallNotch;
        }
        if (y === GRID_H - 1 && (x & 1) === 0) {
          pixel = floorGlow;
        }

        this.bgTemplate[rowOff + x] = pixel;
      }
    }
  }

  _drawPixelRing(ctx, cx, cy, radius, color) {
    const S = DISPLAY_SCALE;
    const r = Math.round(radius * S);
    if (r < 4) return;
    ctx.fillStyle = color;
    const steps = Math.max(18, Math.min(56, Math.round(r * 1.4)));
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const px = Math.round(cx * S + Math.cos(a) * r);
      const py = Math.round(cy * S + Math.sin(a) * r * 0.65);
      if (px >= 0 && px < GRID_W * S && py >= 0 && py < GRID_H * S) {
        ctx.fillRect(px, py, 2, 2);
      }
    }
  }

  render(engine, timeMs) {
    const S = DISPLAY_SCALE;
    const DW = GRID_W * S;
    const DH = GRID_H * S;

    const buf = this.buf32;
    buf.set(this.bgTemplate);

    const clearProgress =
      engine.clearTimer > 0 ? 1 - engine.clearTimer / CLEAR_DURATION : 0;
    const waveX = clearProgress * (GRID_W + 26) - 13;

    // 1. Settled sand grains + freshly-crumbled grain gleam + bridge-clear shimmer wave
    const colors = engine.colorGrid;
    const shades = engine.shadeGrid;
    const fresh = engine.freshGrid;
    const clearMask = engine.clearMask;

    for (let i = 0; i < colors.length; i++) {
      const c = colors[i];
      if (c === 0) continue;

      if (clearMask[i] !== 0) {
        const x = i % GRID_W;
        const dist = Math.abs(x - waveX);
        if (dist < 6) {
          buf[i] = FLASH_ABGR[0];
        } else if (dist < 13) {
          buf[i] = FLASH_ABGR[1];
        } else if (((engine.tick >> 1) + (x & 1)) & 1) {
          buf[i] = FLASH_ABGR[2];
        } else {
          buf[i] = SAND_ABGR[c][0];
        }
      } else if (fresh[i] > 3) {
        buf[i] = FLASH_ABGR[0];
      } else if (fresh[i] > 0) {
        buf[i] = SAND_ABGR[c][0];
      } else {
        buf[i] = SAND_ABGR[c][shades[i] & 3];
      }
    }

    // 2. Falling active piece rendered cleanly as cohesive shaded sand-blocks
    const piece = engine.activePiece;
    if (piece && !engine.gameOver) {
      const py = Math.floor(piece.y);
      const size = piece.matrix.length;
      const palette = SAND_ABGR[piece.color];

      for (let by = 0; by < size; by++) {
        for (let bx = 0; bx < size; bx++) {
          if (!piece.matrix[by][bx]) continue;
          const baseX = piece.x + bx * CELL_SIZE;
          const baseY = py + by * CELL_SIZE;

          for (let gy = 0; gy < CELL_SIZE; gy++) {
            const y = baseY + gy;
            if (y < 0 || y >= GRID_H) continue;
            const rowOff = y * GRID_W;
            for (let gx = 0; gx < CELL_SIZE; gx++) {
              const x = baseX + gx;
              if (x < 0 || x >= GRID_W) continue;
              const shadeIdx = getSandShade(bx, by, gx, gy, piece.seed, CELL_SIZE, true);
              buf[rowOff + x] = palette[shadeIdx];
            }
          }
        }
      }
    }

    // Blit crisp 1:1 sand buffer scaled nearest-neighbor 3x onto display canvas
    this.sandCtx.putImageData(this.imageData, 0, 0);
    this.ctx.imageSmoothingEnabled = false;
    this.ctx.drawImage(this.sandCanvas, 0, 0, DW, DH);

    // 3. Ambient floating cavern dust motes in empty space
    const sec = timeMs * 0.001;
    for (const m of this.ambientMotes) {
      const mx = Math.floor((m.x + Math.sin(sec * 0.9 + m.phase) * 2.5 + GRID_W) % GRID_W);
      const my = Math.floor(((m.y + sec * m.speedY) % GRID_H + GRID_H) % GRID_H);
      if (colors[my * GRID_W + mx] === 0) {
        this.ctx.fillStyle = m.color;
        this.ctx.fillRect(mx * S, my * S, S, S);
      }
    }

    // 4. Crisp 1px hairline danger zone line & alarm glow at DANGER_Y
    const pulse = (Math.sin(timeMs * 0.015) + 1) * 0.5;
    if (engine.hasDangerSand) {
      this.ctx.fillStyle = `rgba(255, 65, 88, ${0.14 + engine.dangerRatio * 0.3})`;
      this.ctx.fillRect(0, 0, DW, DANGER_Y * S);
    }

    this.ctx.fillStyle = engine.hasDangerSand
      ? pulse > 0.45
        ? '#ff4757'
        : '#ffe07d'
      : 'rgba(110, 92, 176, 0.45)';
    this.ctx.fillRect(0, DANGER_Y * S, DW, 1);

    if (engine.dangerRatio > 0.02) {
      this.ctx.fillStyle = pulse > 0.5 ? '#ff4757' : '#ffffff';
      this.ctx.fillRect(0, DANGER_Y * S - 2, Math.round(DW * engine.dangerRatio), 2);
    }

    // 5. Razor-thin 1px hairline per-block ghost drop preview!
    if (piece && !engine.gameOver) {
      const colorInfo = SAND_COLORS[piece.color];
      const gyBase = engine.ghostY;
      const size = piece.matrix.length;
      const matching = engine.ghostMatchesColor;

      if (gyBase > Math.floor(piece.y) + 2) {
        const cellSpan = CELL_SIZE * S; // 24px
        const tileSize = cellSpan - 2; // 22px -> crisp 2px separation between individual blocks

        for (let by = 0; by < size; by++) {
          for (let bx = 0; bx < size; bx++) {
            if (!piece.matrix[by][bx]) continue;
            const x = (piece.x + bx * CELL_SIZE) * S + 1;
            const y = (gyBase + by * CELL_SIZE) * S + 1;
            if (y + tileSize <= 0) continue;

            // Subtle translucent inner fill
            this.ctx.fillStyle = colorInfo.hex;
            this.ctx.globalAlpha = matching ? 0.22 + pulse * 0.14 : 0.11;
            this.ctx.fillRect(x + 1, y + 1, tileSize - 2, tileSize - 2);

            // True 1px razor-thin individual block border (3x thinner than sand pixels!)
            this.ctx.fillStyle = matching ? colorInfo.glow : colorInfo.shades[0];
            this.ctx.globalAlpha = matching ? 0.82 + pulse * 0.18 : 0.52;
            this.ctx.fillRect(x, y, tileSize, 1);
            this.ctx.fillRect(x, y + tileSize - 1, tileSize, 1);
            this.ctx.fillRect(x, y + 1, 1, tileSize - 2);
            this.ctx.fillRect(x + tileSize - 1, y + 1, 1, tileSize - 2);

            // Tiny 1px inner top-left specular accent per block
            this.ctx.fillStyle = '#ffffff';
            this.ctx.globalAlpha = matching ? 0.6 : 0.25;
            this.ctx.fillRect(x + 2, y + 2, 2, 1);
            this.ctx.fillRect(x + 2, y + 3, 1, 1);

            this.ctx.globalAlpha = 1;
          }
        }
      }
    }

    // 5b. Multi-step fading block-shape afterimages (retro pixel echo trail)
    for (const ai of engine.afterimages) {
      const cInfo = SAND_COLORS[ai.color];
      if (!cInfo) continue;
      const lifeRatio = Math.max(0, ai.life / ai.maxLife);
      const alpha = lifeRatio * (ai.peakAlpha || 0.45);
      const size = ai.matrix.length;
      const cellSpan = CELL_SIZE * S;
      const tileSize = cellSpan - 2;
      const ditherPhase = lifeRatio <= 0.3;

      for (let by = 0; by < size; by++) {
        for (let bx = 0; bx < size; bx++) {
          if (!ai.matrix[by][bx]) continue;
          const x = (ai.x + bx * CELL_SIZE) * S + 1;
          const y = (ai.y + by * CELL_SIZE) * S + 1;
          if (y + tileSize <= 0 || y >= DH) continue;

          if (ditherPhase) {
            this.ctx.fillStyle = cInfo.shades[0];
            this.ctx.globalAlpha = alpha * 1.15;
            for (let dy = 0; dy < tileSize; dy += S * 2) {
              for (let dx = (dy / S) % 2 ? S : 0; dx < tileSize; dx += S * 2) {
                this.ctx.fillRect(x + dx, y + dy, S, S);
              }
            }
          } else {
            this.ctx.fillStyle = cInfo.hex;
            this.ctx.globalAlpha = alpha * 0.72;
            this.ctx.fillRect(x, y, tileSize, tileSize);

            this.ctx.fillStyle = cInfo.glow;
            this.ctx.globalAlpha = alpha * 0.92;
            this.ctx.fillRect(x, y, tileSize, 2);
            this.ctx.fillRect(x, y, 2, tileSize);

            this.ctx.fillStyle = '#ffffff';
            this.ctx.globalAlpha = alpha * 0.6;
            this.ctx.fillRect(x + 2, y + 2, 2, 2);
          }
        }
      }
      this.ctx.globalAlpha = 1;
    }

    // 6. Wall anchor pips + Near-Bridge opportunity pulse (supports all 5 jewel sand colors)
    for (let colorId = 1; colorId <= 5; colorId++) {
      const ly = engine.leftWallY[colorId];
      const ry = engine.rightWallY[colorId];
      if (ly < 0 && ry < 0) continue;
      const isActiveColor = piece && piece.color === colorId;
      const isHint = engine.nearBridgeColor === colorId;
      const isPowerTarget = !engine.powerClearActive && engine.powerTargetColor === colorId;
      const isNearBridge = isHint || isPowerTarget || (engine.colorMaxSpan && engine.colorMaxSpan[colorId] >= 0.55);
      const colorHex =
        isActiveColor || isNearBridge
          ? pulse > 0.5 || isHint || isPowerTarget
            ? '#ffffff'
            : SAND_COLORS[colorId].glow
          : SAND_COLORS[colorId].shades[0];
      const pipW = isActiveColor || isHint || isPowerTarget ? 6 : isNearBridge ? 5 : 3;
      const pipH = isNearBridge ? 4 * S : 3 * S;

      if (ly >= 0) {
        this.ctx.fillStyle = colorHex;
        this.ctx.fillRect(0, Math.max(0, (ly - 1) * S), pipW, pipH);
      }
      if (ry >= 0) {
        this.ctx.fillStyle = colorHex;
        this.ctx.fillRect(DW - pipW, Math.max(0, (ry - 1) * S), pipW, pipH);
      }
    }

    // 7. Crisp expanding pixel shockwave rings on impact & bridge clears
    for (const wave of engine.impactWaves) {
      const cInfo = SAND_COLORS[wave.color];
      if (!cInfo) continue;
      this.ctx.globalAlpha = Math.max(0, wave.life / wave.maxLife) * 0.78;
      this._drawPixelRing(
        this.ctx,
        wave.x,
        wave.y,
        wave.radius,
        wave.matched ? '#ffffff' : cInfo.glow
      );
      this.ctx.globalAlpha = 1;
    }

    // 8. Multi-shape pixel sparkle, diamond, and cross-star particles
    for (const p of engine.particles) {
      const cInfo = SAND_COLORS[p.color];
      if (!cInfo) continue;
      const px = Math.round(p.x) * S;
      const py = Math.round(p.y) * S;
      if (px < 0 || px >= DW || py < 0 || py >= DH) continue;
      const bright = p.life > p.maxLife * 0.55;
      const mainCol = bright ? '#ffffff' : cInfo.shades[p.shade];

      if (p.kind === 'star') {
        this.ctx.fillStyle = '#ffffff';
        this.ctx.fillRect(px, py, S, S);
        this.ctx.fillStyle = cInfo.glow;
        this.ctx.fillRect(px - S, py, S, S);
        this.ctx.fillRect(px + S, py, S, S);
        this.ctx.fillRect(px, py - S, S, S);
        this.ctx.fillRect(px, py + S, S, S);
      } else if (p.kind === 'diamond') {
        this.ctx.fillStyle = mainCol;
        this.ctx.fillRect(px, py, S * 2, S * 2);
      } else {
        this.ctx.fillStyle = mainCol;
        this.ctx.fillRect(px, py, S, S);
      }
    }

    // 9. Luminous flash on bridge clear and a cooler full-screen power pulse
    if (engine.powerClearActive) {
      this.ctx.fillStyle = `rgba(130, 192, 255, ${0.08 + engine.flashOverlay * 0.25})`;
      this.ctx.fillRect(0, 0, DW, DH);
    }
    if (engine.flashOverlay > 0.01) {
      this.ctx.fillStyle = `rgba(255, 248, 210, ${engine.flashOverlay * 0.42})`;
      this.ctx.fillRect(0, 0, DW, DH);
    }

    // 10. Bouncing procedural pixel-font floating score & chain popups
    for (const pop of engine.popups) {
      const bounceOffset = pop.age < 0.12 ? -Math.round(Math.sin((pop.age / 0.12) * Math.PI) * 2) : 0;
      const blinkColor = pop.life < 0.25 && (engine.tick & 2) ? '#ffffff' : pop.color;
      drawPixelText(
        this.ctx,
        pop.text,
        pop.x * S,
        (pop.y + bounceOffset) * S,
        blinkColor,
        '#090712',
        (pop.scale || 1) * S
      );
    }

    if (engine.screenShake > 0.05) {
      const sx = Math.round((Math.random() - 0.5) * engine.screenShake * 2);
      const sy = Math.round((Math.random() - 0.5) * engine.screenShake * 2);
      this.canvas.style.transform = `translate(${sx}px, ${sy}px)`;
    } else if (this.canvas.style.transform) {
      this.canvas.style.transform = '';
    }
  }
}

export function renderMiniPiece(canvas, spec, _dimmed = false, highlighted = false) {
  if (!canvas) return;
  // A 32px logical buffer fits even the four-cell I piece. CSS scales it to
  // the existing preview slots with nearest-neighbor rendering.
  const size = 32;
  const cellSize = 8;
  if (canvas.width !== size || canvas.height !== size) {
    canvas.width = size;
    canvas.height = size;
  }
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, size, size);

  if (!spec) return;

  const matrix = spec.matrix;
  const colorInfo = SAND_COLORS[spec.color];
  if (!colorInfo) return;

  let minX = 99;
  let maxX = -1;
  let minY = 99;
  let maxY = -1;
  for (let y = 0; y < matrix.length; y++) {
    for (let x = 0; x < matrix[y].length; x++) {
      if (matrix[y][x]) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  const spanW = (maxX - minX + 1) * cellSize;
  const spanH = (maxY - minY + 1) * cellSize;
  const offsetX = Math.floor((size - spanW) / 2);
  const offsetY = Math.floor((size - spanH) / 2);
  const cells = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      if (!matrix[y][x]) continue;
      cells.push({
        x: (x - minX) * cellSize,
        y: (y - minY) * cellSize,
        bx: x,
        by: y,
        seed: spec.seed,
        color: spec.color,
      });
    }
  }

  // Previews always use full-strength in-game sand colors. The legacy dimmed
  // argument remains in the signature for callers, but no longer washes them out.
  ctx.globalAlpha = 1;
  drawSandCells(ctx, cells, {
    cellSize,
    scale: 1,
    offsetX,
    offsetY,
    color: spec.color,
    falling: true,
  });

  if (highlighted) {
    // Highlight the objective with a thin outline, not a pale recolor of every grain.
    ctx.fillStyle = colorInfo.glow;
    ctx.fillRect(offsetX - 1, offsetY - 1, spanW + 2, 1);
    ctx.fillRect(offsetX - 1, offsetY + spanH, spanW + 2, 1);
    ctx.fillRect(offsetX - 1, offsetY, 1, spanH);
    ctx.fillRect(offsetX + spanW, offsetY, 1, spanH);
  }
  ctx.globalAlpha = 1;
}
