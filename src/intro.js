import { requestGameFullscreen } from './fullscreen.js';
import { IntroSoundscape } from './introAudio.js';
import { SAND_COLORS } from './palette.js';
import { drawPixelText, FONT_3X5 } from './pixelUI.js';

const INTRO_W = 180;
const INTRO_H = 300;
const FLOOR_Y = 232;
const LETTERBOX_H = 26;
const SKIP_UNLOCK_SEC = 4.5;
const TOTAL_INTRO_SEC = 12.5;

const HERO_BLOCK = {
  colorIdx: 2,
  cellPx: 8,
  x: 78,
  seed: 41,
  matrix: [
    [0, 1, 0],
    [1, 1, 1],
  ],
};

const VOLLEY_BLOCKS = [
  {
    colorIdx: 1,
    cellPx: 8,
    x: 44,
    seed: 107,
    startAt: 5.55,
    matrix: [
      [1, 0],
      [1, 0],
      [1, 1],
    ],
  },
  {
    colorIdx: 3,
    cellPx: 8,
    x: 106,
    seed: 211,
    startAt: 5.92,
    matrix: [[1, 1, 1, 1]],
  },
  {
    colorIdx: 4,
    cellPx: 8,
    x: 14,
    seed: 313,
    startAt: 6.28,
    matrix: [
      [1, 1, 0],
      [0, 1, 1],
    ],
  },
  {
    colorIdx: 5,
    cellPx: 8,
    x: 146,
    seed: 419,
    startAt: 6.64,
    matrix: [
      [1, 1],
      [1, 1],
    ],
  },
];

function lerpHex(hexA, hexB, amount) {
  const t = amount < 0 ? 0 : amount > 1 ? 1 : amount;
  const a = parseInt(hexA.slice(1), 16);
  const b = parseInt(hexB.slice(1), 16);
  const r = Math.round(((a >> 16) & 255) + (((b >> 16) & 255) - ((a >> 16) & 255)) * t);
  const g = Math.round(((a >> 8) & 255) + (((b >> 8) & 255) - ((a >> 8) & 255)) * t);
  const bl = Math.round((a & 255) + ((b & 255) - (a & 255)) * t);
  return `#${((1 << 24) | (r << 16) | (g << 8) | bl).toString(16).slice(1)}`;
}

// Simple real-physics cellular-automata hourglass with world-space lighting:
// One jewel sand color at a time; grains pour through a 1px neck forming a draining funnel
// and 45° bottom cone, then smoothly rolls 180° with animated glass sheen and luminous color crossfade.
function createPhysicsHourglass() {
  const w = 35;
  const h = 45;
  const cx = 17;
  const neckY = 22;
  const topCapY = 5;
  const botCapY = 39;

  const mask = new Uint8Array(w * h);
  let grid = new Uint8Array(w * h);
  let scratchGrid = new Uint8Array(w * h);

  function chamberHalfWidth(y) {
    if (y < topCapY || y > botCapY) return -1;
    const dist = Math.abs(y - neckY);
    if (dist === 0) return 0;
    if (dist === 1) return 1;
    if (dist <= 10) return Math.min(9, Math.floor(dist * 0.92));
    return 9;
  }

  for (let y = 0; y < h; y++) {
    const hw = chamberHalfWidth(y);
    if (hw < 0) continue;
    for (let x = cx - hw; x <= cx + hw; x++) {
      mask[y * w + x] = 1;
    }
  }

  const sprite = document.createElement('canvas');
  sprite.width = w;
  sprite.height = h;
  const sctx = sprite.getContext('2d');
  sctx.imageSmoothingEnabled = false;

  let colorIdx = 1;
  let nextColorIdx = 2;
  let colorBlend = 0;
  let state = 'pouring';
  let stateTimer = 0;
  let rollAngle = 0;
  let rollProgress = 0;
  let clock = 0;
  let tick = 0;
  let accumulator = 0;

  function fillTopChamber() {
    grid.fill(0);
    for (let y = 9; y < neckY; y++) {
      const hw = chamberHalfWidth(y);
      for (let x = cx - hw; x <= cx + hw; x++) {
        const shade = ((x * 3 + y * 5 + ((x ^ y) & 1)) % 3) + 1;
        grid[y * w + x] = shade;
      }
    }
  }

  function flipGrid180() {
    scratchGrid.fill(0);
    for (let y = topCapY; y <= botCapY; y++) {
      const ny = h - 1 - y;
      for (let x = 0; x < w; x++) {
        const val = grid[y * w + x];
        if (val > 0) {
          scratchGrid[ny * w + (w - 1 - x)] = val;
        }
      }
    }
    const tmp = grid;
    grid = scratchGrid;
    scratchGrid = tmp;
  }

  fillTopChamber();

  function stepSand() {
    tick++;
    let moved = 0;
    let topGrains = 0;
    const parity = tick & 1;

    for (let y = botCapY - 1; y >= topCapY; y--) {
      const ltr = ((y + parity) & 1) === 0;
      for (let idxX = 0; idxX < w; idxX++) {
        const x = ltr ? idxX : w - 1 - idxX;
        const idx = y * w + x;
        const val = grid[idx];
        if (val === 0) continue;
        if (y < neckY) topGrains++;

        if (y === neckY - 1 && x === cx && (tick % 2) !== 0) {
          continue;
        }

        const downIdx = (y + 1) * w + x;
        if (mask[downIdx] && grid[downIdx] === 0) {
          grid[downIdx] = val;
          grid[idx] = 0;
          moved++;
          continue;
        }

        const canL = x > 0 && mask[downIdx - 1] && grid[downIdx - 1] === 0;
        const canR = x < w - 1 && mask[downIdx + 1] && grid[downIdx + 1] === 0;
        if (canL && canR) {
          const goLeft = ((x + y + tick) & 1) === 0;
          const target = goLeft ? downIdx - 1 : downIdx + 1;
          grid[target] = val;
          grid[idx] = 0;
          moved++;
        } else if (canL) {
          grid[downIdx - 1] = val;
          grid[idx] = 0;
          moved++;
        } else if (canR) {
          grid[downIdx + 1] = val;
          grid[idx] = 0;
          moved++;
        }
      }
    }

    return { moved, topGrains };
  }

  function currentShades() {
    const cur = SAND_COLORS[colorIdx].shades;
    if (colorBlend <= 0.001) return cur;
    const nxt = SAND_COLORS[nextColorIdx].shades;
    return [
      lerpHex(cur[0], nxt[0], colorBlend),
      lerpHex(cur[1], nxt[1], colorBlend),
      lerpHex(cur[2], nxt[2], colorBlend),
      lerpHex(cur[3], nxt[3], colorBlend),
    ];
  }

  function renderSprite() {
    sctx.clearRect(0, 0, w, h);

    const cosA = Math.cos(rollAngle);
    const topFaceMix = (cosA + 1) * 0.5;
    const leftLit = (cosA + 1) * 0.5;
    const rightLit = 1 - leftLit;
    const rollFlare = Math.sin(rollAngle);

    // Subtle dark glass interior backing
    sctx.fillStyle = '#130d29';
    for (let y = topCapY; y <= botCapY; y++) {
      const hw = chamberHalfWidth(y);
      sctx.fillRect(cx - hw, y, hw * 2 + 1, 1);
    }

    // Single-color granular sand (crossfading smoothly during the 180° roll)
    const shades = currentShades();
    for (let y = topCapY; y <= botCapY; y++) {
      for (let x = 0; x < w; x++) {
        const val = grid[y * w + x];
        if (val > 0) {
          sctx.fillStyle = shades[val - 1];
          sctx.fillRect(x, y, 1, 1);
        }
      }
    }

    // Animated curved glass sheen inside the bulb (always follows world-left light side + glides smoothly)
    const sheenWaveY = topCapY + ((clock * 11) % (botCapY - topCapY));
    const sweepCenter = -12 + rollProgress * 76;

    for (let y = topCapY; y <= botCapY; y++) {
      const hw = chamberHalfWidth(y);
      const localLeftColor = lerpHex('#524485', '#c8bbf5', leftLit);
      const localRightColor = lerpHex('#524485', '#c8bbf5', rightLit);

      sctx.fillStyle = localLeftColor;
      sctx.fillRect(cx - hw - 1, y, 1, 1);
      sctx.fillStyle = localRightColor;
      sctx.fillRect(cx + hw + 1, y, 1, 1);

      if (hw >= 3) {
        // Gentle drifting specular gleam on whichever glass wall faces the world-left light
        const spanY = botCapY - topCapY;
        const distWaveLeft = Math.min(
          Math.abs(y - sheenWaveY),
          Math.abs(y - (sheenWaveY - spanY)),
          Math.abs(y - (sheenWaveY + spanY))
        );
        const mirroredY = topCapY + botCapY - y;
        const distWaveRight = Math.min(
          Math.abs(mirroredY - sheenWaveY),
          Math.abs(mirroredY - (sheenWaveY - spanY)),
          Math.abs(mirroredY - (sheenWaveY + spanY))
        );
        if (leftLit > 0.15) {
          const waveBoost = Math.max(0, 1 - distWaveLeft / 8) * 0.34;
          sctx.fillStyle = `rgba(235, 228, 255, ${(leftLit * (0.18 + waveBoost)).toFixed(3)})`;
          sctx.fillRect(cx - hw + 1, y, 1, 1);
        }
        if (rightLit > 0.15) {
          const waveBoost = Math.max(0, 1 - distWaveRight / 8) * 0.34;
          sctx.fillStyle = `rgba(235, 228, 255, ${(rightLit * (0.18 + waveBoost)).toFixed(3)})`;
          sctx.fillRect(cx + hw - 1, y, 1, 1);
        }
      }

      // Dynamic diagonal light-glint band sweeping across the glass while rolling 0° -> 180°
      if (rollFlare > 0.04) {
        for (let x = cx - hw; x <= cx + hw; x++) {
          const diag = x + y * 0.65;
          const dist = Math.abs(diag - sweepCenter);
          if (dist < 4.5) {
            const bandAlpha = (1 - dist / 4.5) * rollFlare * 0.55;
            sctx.fillStyle = `rgba(255, 248, 214, ${bandAlpha.toFixed(3)})`;
            sctx.fillRect(x, y, 1, 1);
          }
        }
      }
    }

    // World-space lit top & bottom caps (seamlessly identical at 0° and 180°)
    const capTopEdge = lerpHex('#7d4908', '#ffe599', topFaceMix);
    const capBotEdge = lerpHex('#ffe599', '#7d4908', topFaceMix);
    const capMidFace = lerpHex('#c47e16', '#f0b840', 0.45 + 0.45 * rollFlare);

    for (const capY of [2, 40]) {
      sctx.fillStyle = '#090712';
      sctx.fillRect(4, capY - 1, 27, 5);
      sctx.fillStyle = capTopEdge;
      sctx.fillRect(5, capY, 25, 1);
      sctx.fillStyle = capMidFace;
      sctx.fillRect(5, capY + 1, 25, 1);
      sctx.fillStyle = capBotEdge;
      sctx.fillRect(5, capY + 2, 25, 1);
      // Specular glint sliding across cap face during roll
      if (rollFlare > 0.08) {
        const glintX = Math.round(6 + rollProgress * 22);
        sctx.fillStyle = `rgba(255, 250, 220, ${(rollFlare * 0.75).toFixed(3)})`;
        sctx.fillRect(glintX, capY + 1, 3, 1);
      }
    }
  }

  function update(dt) {
    clock += dt;
    if (state === 'pouring') {
      accumulator += dt;
      const stepDt = 1 / 48;
      let latest = { moved: 1, topGrains: 1 };
      while (accumulator >= stepDt) {
        accumulator -= stepDt;
        latest = stepSand();
      }
      if (latest.topGrains === 0 && latest.moved === 0) {
        state = 'settled';
        stateTimer = 0;
      }
    } else if (state === 'settled') {
      stateTimer += dt;
      if (stateTimer >= 0.3) {
        state = 'rolling';
        stateTimer = 0;
        rollProgress = 0;
        colorBlend = 0;
        nextColorIdx = (colorIdx % 5) + 1;
      }
    } else if (state === 'rolling') {
      stateTimer += dt;
      const duration = 0.82;
      const t = Math.min(1, stateTimer / duration);
      rollProgress = t;
      const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      rollAngle = eased * Math.PI;

      // Smooth luminous color crossfade across the middle of the flip
      const rawBlend = Math.max(0, Math.min(1, (t - 0.2) / 0.6));
      colorBlend = rawBlend * rawBlend * (3 - 2 * rawBlend);

      if (t >= 1) {
        colorIdx = nextColorIdx;
        colorBlend = 0;
        rollAngle = 0;
        rollProgress = 0;
        flipGrid180();
        state = 'pouring';
        stateTimer = 0;
        accumulator = 0;
      }
    }
  }

  function draw(ctx, centerX, centerY) {
    renderSprite();
    const shades = currentShades();

    // Soft ambient jewel glow behind hourglass
    ctx.save();
    ctx.globalAlpha = 0.14 + Math.sin(rollAngle) * 0.12;
    ctx.fillStyle = shades[0];
    ctx.fillRect(centerX - 13, centerY - 19, 26, 38);
    ctx.globalAlpha = 0.08 + Math.sin(rollAngle) * 0.08;
    ctx.fillRect(centerX - 17, centerY - 23, 34, 46);
    ctx.restore();

    ctx.save();
    ctx.translate(centerX + 0.5, centerY + 0.5);
    if (rollAngle !== 0) {
      const lift = 1 + Math.sin(rollAngle) * 0.07;
      ctx.scale(lift, lift);
      ctx.rotate(rollAngle);
    }
    ctx.drawImage(sprite, -w / 2, -h / 2);
    ctx.restore();
  }

  return { update, draw };
}

function buildTitleTargets() {
  const text = 'SANDTRIS';
  const charStep = 17;
  const totalW = text.length * charStep - 3;
  const startX = Math.floor((INTRO_W - totalW) / 2);
  const startY = 114;
  const targets = [];

  for (let charIdx = 0; charIdx < text.length; charIdx++) {
    const glyph = FONT_3X5[text[charIdx]];
    const colorIdx = (charIdx % 5) + 1;
    const ox = startX + charIdx * charStep;
    for (let gy = 0; gy < 5; gy++) {
      for (let gx = 0; gx < 3; gx++) {
        if (glyph[gy][gx] !== '1') continue;
        for (let sy = 0; sy < 4; sy++) {
          for (let sx = 0; sx < 4; sx++) {
            targets.push({
              tx: ox + gx * 5 + sx,
              ty: startY + gy * 5 + sy,
              colorIdx,
              shade: (gx * 3 + gy * 5 + sx + sy) % 4,
              letterIdx: charIdx,
            });
          }
        }
      }
    }
  }
  return targets;
}

function createTwilightBackdrop() {
  const layer = document.createElement('canvas');
  layer.width = INTRO_W;
  layer.height = INTRO_H;
  const ctx = layer.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const bands = ['#04020b', '#0a0620', '#160d3b', '#271452', '#3c1854', '#1d0d33', '#0b0618'];
  for (let y = 0; y < INTRO_H; y++) {
    const ratio = (y / INTRO_H) * (bands.length - 1);
    const idx = Math.min(bands.length - 2, Math.floor(ratio));
    const frac = ratio - idx;
    for (let x = 0; x < INTRO_W; x++) {
      const bayer = ((x & 1) * 2 + (y & 1)) / 4;
      ctx.fillStyle = frac > bayer ? bands[idx + 1] : bands[idx];
      ctx.fillRect(x, y, 1, 1);
    }
  }

  return layer;
}

function drawDesertHorizon(ctx, elapsed, stack = null) {
  const sunProg = stack ? stack.sun : 1;
  const sunRise = Math.min(1, (0.8 + elapsed) / 5.0);
  const sunX = 90;
  const sunY = Math.round(234 - sunRise * 32 + (1 - sunProg) * 34);
  const sunR = 24;

  if (sunProg > 0.01) {
    for (let dy = -sunR; dy <= sunR; dy++) {
      const py = sunY + dy;
      if (py >= FLOOR_Y) continue;
      if (dy > 4 && (dy === 7 || dy === 11 || dy === 15 || dy === 16 || dy === 20)) continue;
      for (let dx = -sunR; dx <= sunR; dx++) {
        if (dx * dx + dy * dy <= sunR * sunR) {
          const t = (dy + sunR) / (sunR * 2);
          ctx.fillStyle =
            t < 0.3
              ? '#fff3b0'
              : t < 0.58
                ? '#ffbe4f'
                : t < 0.8
                  ? '#eb6d42'
                  : '#b8325f';
          ctx.fillRect(sunX + dx, py, 1, 1);
        }
      }
    }
  }

  const pyramids = [
    { cx: 34, peakY: 198, halfW: 34, shade: '#170d33', lit: '#25154a' },
    { cx: 144, peakY: 204, halfW: 30, shade: '#140b2b', lit: '#221345' },
    { cx: 68, peakY: 214, halfW: 20, shade: '#110824', lit: '#1d103b' },
  ];
  for (let pIdx = 0; pIdx < pyramids.length; pIdx++) {
    const pyr = pyramids[pIdx];
    const pProg = stack ? stack.pyramids[pIdx] : 1;
    if (pProg <= 0.01) continue;
    const height = FLOOR_Y - pyr.peakY;
    const yOffset = Math.round((1 - pProg) * (height + 4));
    for (let row = 0; row < height; row++) {
      const y = pyr.peakY + row + yOffset;
      if (y >= FLOOR_Y) break;
      const span = Math.floor((row / height) * pyr.halfW);
      ctx.fillStyle = pyr.shade;
      ctx.fillRect(pyr.cx - span, y, span + 1, 1);
      ctx.fillStyle = pyr.lit;
      ctx.fillRect(pyr.cx + 1, y, span, 1);
    }
  }

  const floorProg = stack ? stack.floor : 1;
  if (floorProg > 0.01) {
    const fOff = Math.round((1 - floorProg) * 38);
    for (let x = 0; x < INTRO_W; x++) {
      const duneH = Math.round(3 + Math.sin(x * 0.06) * 2 + Math.cos(x * 0.03) * 1.5);
      ctx.fillStyle = '#181030';
      ctx.fillRect(x, FLOOR_Y - duneH + fOff, 1, duneH);
    }
    ctx.fillStyle = '#5e4f96';
    ctx.fillRect(8, FLOOR_Y + fOff, INTRO_W - 16, 1);
    ctx.fillStyle = '#241b45';
    ctx.fillRect(8, FLOOR_Y + 1 + fOff, INTRO_W - 16, 3);
    ctx.fillStyle = '#0d081c';
    ctx.fillRect(0, FLOOR_Y + 4 + fOff, INTRO_W, INTRO_H - (FLOOR_Y + 4));
  }
}

function drawStartButton(ctx, cx, btnY, pulse, alpha = 1) {
  if (alpha <= 0.02) return;
  const btnW = 104;
  const btnH = 22;
  const btnX = Math.floor(cx - btnW / 2);
  const y = Math.round(btnY);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#090712';
  ctx.fillRect(btnX - 2, y - 2, btnW + 4, btnH + 4);
  ctx.fillStyle = '#ffe599';
  ctx.fillRect(btnX - 1, y - 1, btnW + 2, 1);
  ctx.fillRect(btnX - 1, y - 1, 1, btnH + 2);
  ctx.fillStyle = '#7a4604';
  ctx.fillRect(btnX - 1, y + btnH, btnW + 2, 1);
  ctx.fillRect(btnX + btnW, y - 1, 1, btnH + 2);
  ctx.fillStyle = '#d98d18';
  ctx.fillRect(btnX, y, btnW, btnH);
  ctx.fillStyle = '#f5b638';
  ctx.fillRect(btnX, y, btnW, btnH - 4);
  ctx.globalAlpha = alpha * pulse;
  drawPixelText(ctx, 'TAP TO START', cx, y + 7, '#1a0d02', '#fff6bd', 1);
  ctx.restore();
}

function drawBlock(
  ctx,
  matrix,
  x,
  y,
  cellPx,
  colorEntry,
  alpha = 1,
  flash = 0,
  dissolve = false,
  seed = 17
) {
  if (alpha <= 0.02) return;
  const flashMix = Math.max(0, Math.min(1, flash));
  const shades =
    flashMix > 0.05
      ? [
          lerpHex(colorEntry.shades[0], '#ffffff', flashMix * 0.85),
          lerpHex(colorEntry.shades[1], '#fff8d4', flashMix * 0.72),
          lerpHex(colorEntry.shades[2], '#fff3c4', flashMix * 0.62),
          lerpHex(colorEntry.shades[3], '#ffe599', flashMix * 0.45),
        ]
      : colorEntry.shades;

  ctx.save();
  ctx.globalAlpha = alpha;
  for (let row = 0; row < matrix.length; row++) {
    for (let col = 0; col < matrix[row].length; col++) {
      if (!matrix[row][col]) continue;
      const baseX = Math.round(x + col * cellPx);
      const baseY = Math.round(y + row * cellPx);
      if (dissolve) {
        for (let gy = 0; gy < cellPx; gy++) {
          for (let gx = 0; gx < cellPx; gx++) {
            if (((gx + gy) & 1) !== 0) continue;
            const hash =
              ((col * 37 + row * 73 + gx * 17 + gy * 31 + seed) * 2654435761) >>> 24;
            const shadeIdx = gx === 0 || gy === 0 ? 0 : hash & 1;
            ctx.fillStyle = shades[shadeIdx];
            ctx.fillRect(baseX + gx, baseY + gy, 1, 1);
          }
        }
      } else {
        for (let gy = 0; gy < cellPx; gy++) {
          for (let gx = 0; gx < cellPx; gx++) {
            const hash =
              ((col * 37 + row * 73 + gx * 17 + gy * 31 + seed) * 2654435761) >>> 24;
            let shadeIdx = hash & 3;
            if (gx === 0 || gy === 0) shadeIdx = 0;
            else if (gx === cellPx - 1 || gy === cellPx - 1) shadeIdx = 3;
            ctx.fillStyle = shades[shadeIdx];
            ctx.fillRect(baseX + gx, baseY + gy, 1, 1);
          }
        }
      }
    }
  }
  ctx.restore();
}

function drawIntroGhostDrop(ctx, matrix, x, targetY, cellPx, colorEntry, alpha, pulse) {
  if (alpha <= 0.02) return;
  const tileSize = cellPx - 1;
  ctx.save();
  for (let row = 0; row < matrix.length; row++) {
    for (let col = 0; col < matrix[row].length; col++) {
      if (!matrix[row][col]) continue;
      const bx = Math.round(x + col * cellPx);
      const by = Math.round(targetY + row * cellPx);

      ctx.fillStyle = colorEntry.glow || colorEntry.shades[0];
      ctx.globalAlpha = alpha * (0.68 + pulse * 0.28);
      ctx.fillRect(bx, by, tileSize, 1);
      ctx.fillRect(bx, by + tileSize - 1, tileSize, 1);
      ctx.fillRect(bx, by + 1, 1, tileSize - 2);
      ctx.fillRect(bx + tileSize - 1, by + 1, 1, tileSize - 2);

      ctx.fillStyle = colorEntry.shades[0];
      ctx.globalAlpha = alpha * 0.45;
      ctx.fillRect(bx + 1, by + 1, 2, 1);
      ctx.fillRect(bx + 1, by + 2, 1, 1);
    }
  }
  ctx.restore();
}

function drawIntroAfterimage(ctx, matrix, x, y, cellPx, colorEntry, lifeRatio, peakAlpha = 0.52) {
  if (lifeRatio <= 0.02) return;
  const alpha = lifeRatio * peakAlpha;
  const tileSize = cellPx - 1;
  const ditherPhase = lifeRatio <= 0.32;

  ctx.save();
  for (let row = 0; row < matrix.length; row++) {
    for (let col = 0; col < matrix[row].length; col++) {
      if (!matrix[row][col]) continue;
      const bx = Math.round(x + col * cellPx);
      const by = Math.round(y + row * cellPx);

      if (ditherPhase) {
        ctx.fillStyle = colorEntry.shades[0];
        ctx.globalAlpha = alpha * 1.15;
        for (let gy = 0; gy < tileSize; gy += 2) {
          for (let gx = (gy & 2) ? 1 : 0; gx < tileSize; gx += 2) {
            ctx.fillRect(bx + gx, by + gy, 1, 1);
          }
        }
      } else {
        ctx.fillStyle = colorEntry.hex;
        ctx.globalAlpha = alpha * 0.72;
        ctx.fillRect(bx, by, tileSize, tileSize);

        ctx.fillStyle = colorEntry.glow || colorEntry.shades[0];
        ctx.globalAlpha = alpha * 0.92;
        ctx.fillRect(bx, by, tileSize, 1);
        ctx.fillRect(bx, by, 1, tileSize);

        ctx.fillStyle = colorEntry.shades[0];
        ctx.globalAlpha = alpha * 0.75;
        ctx.fillRect(bx + 1, by + 1, 1, 1);
      }
    }
  }
  ctx.restore();
}

function drawBlockBorderGlow(ctx, matrix, x, y, cellPx, colorEntry, intensity, pulse = 0.5) {
  if (intensity <= 0.02) return;
  const rows = matrix.length;
  const cols = matrix[0].length;
  const baseX = Math.round(x);
  const baseY = Math.round(y);
  const isFilled = (r, c) => r >= 0 && r < rows && c >= 0 && c < cols && Boolean(matrix[r][c]);

  ctx.save();

  // Subtle 2px outer pixel rim tracing only exposed silhouette edges (no circular halo)
  const outerAlpha = Math.min(1, (0.1 + pulse * 0.08) * intensity);
  ctx.fillStyle = colorEntry.shades[0];
  ctx.globalAlpha = outerAlpha;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!isFilled(r, c)) continue;
      const bx = baseX + c * cellPx;
      const by = baseY + r * cellPx;
      const top = !isFilled(r - 1, c);
      const bot = !isFilled(r + 1, c);
      const left = !isFilled(r, c - 1);
      const right = !isFilled(r, c + 1);
      if (top) ctx.fillRect(bx - 1, by - 2, cellPx + 2, 1);
      if (bot) ctx.fillRect(bx - 1, by + cellPx + 1, cellPx + 2, 1);
      if (left) ctx.fillRect(bx - 2, by - 1, 1, cellPx + 2);
      if (right) ctx.fillRect(bx + cellPx + 1, by - 1, 1, cellPx + 2);
    }
  }

  // Restrained 1px pixel border hugging the outer silhouette
  const innerAlpha = Math.min(1, (0.38 + pulse * 0.24) * intensity);
  ctx.fillStyle = colorEntry.shades[0];
  ctx.globalAlpha = innerAlpha;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!isFilled(r, c)) continue;
      const bx = baseX + c * cellPx;
      const by = baseY + r * cellPx;
      const top = !isFilled(r - 1, c);
      const bot = !isFilled(r + 1, c);
      const left = !isFilled(r, c - 1);
      const right = !isFilled(r, c + 1);
      if (top) ctx.fillRect(bx, by - 1, cellPx, 1);
      if (bot) ctx.fillRect(bx, by + cellPx, cellPx, 1);
      if (left) ctx.fillRect(bx - 1, by, 1, cellPx);
      if (right) ctx.fillRect(bx + cellPx, by, 1, cellPx);
      if (top && left) ctx.fillRect(bx - 1, by - 1, 1, 1);
      if (top && right) ctx.fillRect(bx + cellPx, by - 1, 1, 1);
      if (bot && left) ctx.fillRect(bx - 1, by + cellPx, 1, 1);
      if (bot && right) ctx.fillRect(bx + cellPx, by + cellPx, 1, 1);
    }
  }

  ctx.restore();
}

function easeInOutCubic(t) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeOutCubic(t) {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return 1 - Math.pow(1 - c, 3);
}

function computeIntroCamera(elapsed) {
  const focusX = INTRO_W * 0.5;
  if (elapsed < 2.4) {
    return { zoom: 1, focusX, focusY: INTRO_H * 0.5 };
  }
  if (elapsed < 3.55) {
    const t = easeInOutCubic((elapsed - 2.4) / 1.15);
    return {
      zoom: 1 + 0.52 * t,
      focusX,
      focusY: 150 + (108 - 150) * t,
    };
  }
  if (elapsed < 4.78) {
    const t = easeInOutCubic((elapsed - 3.55) / 1.23);
    return {
      zoom: 1.52 + 0.1 * t,
      focusX,
      focusY: 108 + (102 - 108) * t,
    };
  }
  if (elapsed < 5.02) {
    const t = easeOutCubic((elapsed - 4.78) / 0.24);
    return {
      zoom: 1.62 + (1.44 - 1.62) * t,
      focusX,
      focusY: 102 + (186 - 102) * t,
    };
  }
  if (elapsed < 5.45) {
    const t = easeOutCubic((elapsed - 5.02) / 0.43);
    return {
      zoom: 1.44 + (1.38 - 1.44) * t,
      focusX,
      focusY: 186 + (180 - 186) * t,
    };
  }
  if (elapsed < 6.85) {
    const t = easeOutCubic((elapsed - 5.45) / 1.4);
    return {
      zoom: 1.38 + (1 - 1.38) * t,
      focusX,
      focusY: 180 + (150 - 180) * t,
    };
  }
  return { zoom: 1, focusX, focusY: INTRO_H * 0.5 };
}

export function playProceduralIntro({ overlay, canvas, audio, onComplete }) {
  if (!overlay || !canvas) {
    onComplete?.();
    return () => {};
  }

  canvas.width = INTRO_W;
  canvas.height = INTRO_H;
  const displayCtx = canvas.getContext('2d');
  displayCtx.imageSmoothingEnabled = false;

  const sceneCanvas = document.createElement('canvas');
  sceneCanvas.width = INTRO_W;
  sceneCanvas.height = INTRO_H;
  const ctx = sceneCanvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const skyLayer = createTwilightBackdrop();
  const titleTargets = buildTitleTargets();
  const hourglass = createPhysicsHourglass();
  const introAudio = new IntroSoundscape(audio);

  const stars = [];
  for (let idx = 0; idx < 46; idx++) {
    stars.push({
      x: Math.floor(Math.random() * INTRO_W),
      y: LETTERBOX_H + Math.floor(Math.random() * (FLOOR_Y - LETTERBOX_H - 36)),
      phase: Math.random() * Math.PI * 2,
      speed: 1.4 + Math.random() * 2.2,
      big: idx % 9 === 0,
      color: idx % 4 === 0 ? '#ffe07d' : idx % 3 === 0 ? '#9ccfff' : '#ece4ff',
    });
  }

  const shootingStars = [];
  const shootingDust = [];
  let nextShootingStarIn = 0.8;

  function spawnShootingStar() {
    const dir = Math.random() < 0.65 ? 1 : -1;
    const speedX = 92 + Math.random() * 44;
    const speedY = 28 + Math.random() * 20;
    const maxLife = 0.65 + Math.random() * 0.25;
    shootingStars.push({
      x: dir > 0 ? 8 + Math.random() * 58 : INTRO_W - 8 - Math.random() * 58,
      y: LETTERBOX_H + 8 + Math.random() * 68,
      vx: dir * speedX,
      vy: speedY,
      tailLen: 15 + Math.floor(Math.random() * 8),
      life: maxLife,
      maxLife,
      dustAccum: 0,
    });
  }

  function updateAndDrawShootingStars(dt) {
    nextShootingStarIn -= dt;
    if (nextShootingStarIn <= 0) {
      spawnShootingStar();
      nextShootingStarIn = 2.2 + Math.random() * 2.0;
    }

    for (let idx = shootingStars.length - 1; idx >= 0; idx--) {
      const meteor = shootingStars[idx];
      meteor.life -= dt;
      if (meteor.life <= 0) {
        shootingStars.splice(idx, 1);
        continue;
      }

      meteor.x += meteor.vx * dt;
      meteor.y += meteor.vy * dt;
      meteor.dustAccum += dt;

      const progress = 1 - meteor.life / meteor.maxLife;
      const env = Math.min(1, progress * 6) * Math.min(1, (1 - progress) * 2.6);

      if (meteor.dustAccum >= 0.032) {
        meteor.dustAccum = 0;
        shootingDust.push({
          x: meteor.x + (Math.random() - 0.5) * 2,
          y: meteor.y + (Math.random() - 0.5) * 2,
          vy: 4 + Math.random() * 6,
          life: 0.36 + Math.random() * 0.2,
          maxLife: 0.56,
          color: Math.random() > 0.45 ? '#ffe07d' : '#9ccfff',
        });
      }

      const mag = Math.hypot(meteor.vx, meteor.vy) || 1;
      const nx = meteor.vx / mag;
      const ny = meteor.vy / mag;

      ctx.save();
      for (let step = meteor.tailLen; step >= 1; step--) {
        const tx = Math.round(meteor.x - nx * step);
        const ty = Math.round(meteor.y - ny * step);
        if (ty <= LETTERBOX_H || ty >= FLOOR_Y - 12 || tx < 0 || tx >= INTRO_W) continue;
        const frac = 1 - step / meteor.tailLen;
        ctx.globalAlpha = Math.max(0, env * frac * frac * 0.92);
        ctx.fillStyle =
          frac > 0.72 ? '#fff8d4' : frac > 0.42 ? '#ffe07d' : frac > 0.2 ? '#9ccfff' : '#7e6bc4';
        ctx.fillRect(tx, ty, 1, 1);
      }

      const hx = Math.round(meteor.x);
      const hy = Math.round(meteor.y);
      if (hy > LETTERBOX_H && hy < FLOOR_Y - 12 && hx >= 1 && hx < INTRO_W - 1) {
        ctx.globalAlpha = Math.min(1, env * 0.72);
        ctx.fillStyle = '#fff3b0';
        ctx.fillRect(hx - 1, hy, 3, 1);
        ctx.fillRect(hx, hy - 1, 1, 3);
        ctx.globalAlpha = Math.min(1, env);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(hx, hy, 1, 1);
      }
      ctx.restore();
    }

    ctx.save();
    for (let idx = shootingDust.length - 1; idx >= 0; idx--) {
      const speck = shootingDust[idx];
      speck.life -= dt;
      if (speck.life <= 0) {
        shootingDust.splice(idx, 1);
        continue;
      }
      speck.y += speck.vy * dt;
      const alpha = Math.max(0, (speck.life / speck.maxLife) * 0.85);
      const sx = Math.round(speck.x);
      const sy = Math.round(speck.y);
      if (sy > LETTERBOX_H && sy < FLOOR_Y - 10) {
        ctx.globalAlpha = alpha;
        ctx.fillStyle = speck.color;
        ctx.fillRect(sx, sy, 1, 1);
      }
    }
    ctx.restore();
  }

  const heroState = {
    ...HERO_BLOCK,
    width: HERO_BLOCK.matrix[0].length * HERO_BLOCK.cellPx,
    height: HERO_BLOCK.matrix.length * HERO_BLOCK.cellPx,
    y: -20,
    landed: false,
    afterimages: [],
  };

  const volleyStates = VOLLEY_BLOCKS.map((cfg) => ({
    ...cfg,
    width: cfg.matrix[0].length * cfg.cellPx,
    height: cfg.matrix.length * cfg.cellPx,
    y: 26,
    landed: false,
    afterimages: [],
  }));

  const waves = [];
  const sparks = [];
  const embers = [];

  function spawnBlockSandShatter(blockState, colorEntry, targetY, isHero) {
    const cellPx = blockState.cellPx;
    const cx = blockState.x + blockState.width * 0.5;
    const grainsPerCell = isHero ? 16 : 10;

    for (let row = 0; row < blockState.matrix.length; row++) {
      for (let col = 0; col < blockState.matrix[row].length; col++) {
        if (!blockState.matrix[row][col]) continue;
        const cellX = blockState.x + col * cellPx;
        const cellY = targetY + row * cellPx;
        const cellCx = cellX + cellPx * 0.5;
        const outDir = cellCx === cx ? (Math.random() - 0.5) * 2 : Math.sign(cellCx - cx);

        for (let gIdx = 0; gIdx < grainsPerCell; gIdx++) {
          const px = cellX + Math.random() * cellPx;
          const py = cellY + Math.random() * cellPx;
          const spread = (Math.random() - 0.5) * (isHero ? 96 : 74) + outDir * (14 + Math.random() * (isHero ? 36 : 24));
          const lift = -(18 + Math.random() * (isHero ? 82 : 58));
          const maxLife = (isHero ? 0.95 : 0.72) + Math.random() * 0.45;
          sparks.push({
            x: px,
            y: py,
            vx: spread,
            vy: lift,
            gravity: 195 + Math.random() * 45,
            bounce: 0.2 + Math.random() * 0.14,
            settleY: FLOOR_Y - 1 - Math.floor(Math.random() * (isHero ? 5 : 4)),
            sand: true,
            color: colorEntry.shades[gIdx & 3],
            life: maxLife,
            maxLife,
          });
        }
      }
    }

    const sprayCount = isHero ? 24 : 12;
    for (let idx = 0; idx < sprayCount; idx++) {
      const maxLife = (isHero ? 0.72 : 0.54) + Math.random() * 0.35;
      sparks.push({
        x: cx + (Math.random() - 0.5) * blockState.width * 1.1,
        y: FLOOR_Y - 2 - Math.random() * 5,
        vx: (Math.random() - 0.5) * (isHero ? 132 : 94),
        vy: -(28 + Math.random() * (isHero ? 74 : 48)),
        gravity: 155,
        bounce: 0.28,
        settleY: FLOOR_Y - 1 - (idx % 3),
        sand: true,
        color: idx % 4 === 0 ? (colorEntry.glow || colorEntry.shades[0]) : colorEntry.shades[idx & 3],
        life: maxLife,
        maxLife,
      });
    }

    const glintCount = isHero ? 14 : 6;
    for (let idx = 0; idx < glintCount; idx++) {
      const maxLife = 0.38 + Math.random() * 0.28;
      sparks.push({
        x: cx + (Math.random() - 0.5) * blockState.width,
        y: FLOOR_Y - 3 - Math.random() * 6,
        vx: (Math.random() - 0.5) * (isHero ? 115 : 82),
        vy: -(46 + Math.random() * (isHero ? 72 : 48)),
        gravity: 115,
        bounce: 0,
        settleY: FLOOR_Y,
        sand: false,
        color: idx % 2 === 0 ? (colorEntry.glow || colorEntry.shades[0]) : colorEntry.shades[0],
        life: maxLife,
        maxLife,
      });
    }
  }

  function spawnFallingSandSpecks(blockState, colorEntry, yPos, count = 2) {
    const cellPx = blockState.cellPx;
    for (let sIdx = 0; sIdx < count; sIdx++) {
      const row = Math.floor(Math.random() * blockState.matrix.length);
      const col = Math.floor(Math.random() * blockState.matrix[row].length);
      if (!blockState.matrix[row][col]) continue;
      sparks.push({
        x: blockState.x + col * cellPx + Math.random() * cellPx,
        y: yPos + (row + 1) * cellPx - 1,
        vx: (Math.random() - 0.5) * 18,
        vy: -(4 + Math.random() * 14),
        gravity: 95,
        bounce: 0,
        settleY: FLOOR_Y,
        sand: false,
        color: colorEntry.shades[sIdx % 3],
        life: 0.24 + Math.random() * 0.16,
        maxLife: 0.4,
      });
    }
  }

  const colorToOwnerSlot = { 1: 0, 2: -1, 3: 1, 4: 2, 5: 3 };
  const titleGrains = titleTargets.map((target, idx) => {
    const ownerSlot = colorToOwnerSlot[target.colorIdx] ?? -1;
    const owner = ownerSlot === -1 ? heroState : volleyStates[ownerSlot];
    const startX = Math.max(
      12,
      Math.min(INTRO_W - 12, owner.x + owner.width * 0.5 + (Math.random() - 0.5) * 32)
    );
    const startY = FLOOR_Y - 2 - Math.random() * 14;
    return {
      ...target,
      ownerSlot,
      sx: startX,
      sy: startY,
      x: startX,
      y: startY,
      vx: (Math.random() - 0.5) * 52,
      vy: -(24 + Math.random() * 54),
      active: false,
      swirlSeed: (idx * 0.618) % 1,
      formDelay: target.letterIdx * 0.13 + (idx % 9) * 0.012,
    };
  });

  let phase = 'boot';
  let finished = false;
  let fading = false;
  let titleLocked = false;
  let loadBurstSpawned = false;
  let hitStopUntil = 0;
  let impactFlash = 0;
  let shake = 0;
  let rafId = 0;
  let currentElapsed = 0;

  const bootStart = performance.now();
  let startTime = bootStart;
  let lastTime = bootStart;
  let lastBootHgY = 108;
  let lastBootBtnY = 152;

  function stageProgress(t, startSec, durSec) {
    if (t <= startSec) return 0;
    return easeOutCubic(Math.min(1, (t - startSec) / durSec));
  }

  function launchCinematic() {
    if (phase !== 'boot' || finished) return;
    // Tapping TAP TO START is a real user gesture, so this is the best moment to
    // request fullscreen for the whole game (no-op where unsupported, e.g. iOS).
    requestGameFullscreen();
    phase = 'playing';
    startTime = performance.now();
    lastTime = startTime;
    currentElapsed = 0;
    audio?.unlock?.();
    introAudio.playFromStart();

    // Soft golden sand-sparkle trail as the hourglass floats upward into Act 1
    const cx = Math.floor(INTRO_W / 2);
    for (let idx = 0; idx < 12; idx++) {
      sparks.push({
        x: cx + (Math.random() - 0.5) * 26,
        y: lastBootHgY + (Math.random() - 0.5) * 24,
        vx: (Math.random() - 0.5) * 26,
        vy: -(10 + Math.random() * 24),
        gravity: 55,
        bounce: 0,
        settleY: FLOOR_Y,
        sand: false,
        color: idx % 2 === 0 ? '#ffe599' : '#fff8d4',
        life: 0.42 + Math.random() * 0.25,
        maxLife: 0.67,
      });
    }
  }

  function finishIntro() {
    if (finished) return;
    finished = true;
    cancelAnimationFrame(rafId);
    introAudio.fadeOutAndStop(0.32);
    overlay.removeEventListener('click', handleClick);
    window.removeEventListener('keydown', handleKey);
    overlay.classList.add('is-fading');
    setTimeout(() => {
      overlay.classList.add('hidden');
      onComplete?.();
    }, 360);
  }

  // Native click event is universally trusted on Android Chrome & iOS Safari for unlocking Web Audio
  function handleClick() {
    if (phase === 'boot') {
      launchCinematic();
      return;
    }
    if (currentElapsed >= SKIP_UNLOCK_SEC) {
      finishIntro();
    }
  }

  function handleKey(event) {
    if (phase === 'boot') {
      if (event.code === 'Space' || event.code === 'Enter') {
        event.preventDefault();
        launchCinematic();
      }
      return;
    }
    if (
      currentElapsed >= SKIP_UNLOCK_SEC &&
      (event.code === 'Space' || event.code === 'Enter' || event.code === 'Escape')
    ) {
      finishIntro();
    }
  }

  overlay.addEventListener('click', handleClick);
  window.addEventListener('keydown', handleKey);

  function renderBootGate(now, dt) {
    const bootT = (now - bootStart) / 1000;
    hourglass.update(dt);

    const skyProg = stageProgress(bootT, 0, 0.36);
    const barProg = stageProgress(bootT, 0, 0.4);
    const sunProg = stageProgress(bootT, 0.15, 0.5);
    const pyrProgs = [
      stageProgress(bootT, 0.28, 0.46),
      stageProgress(bootT, 0.34, 0.46),
      stageProgress(bootT, 0.4, 0.44),
    ];
    const floorProg = stageProgress(bootT, 0.38, 0.46);
    const hgProg = stageProgress(bootT, 0.54, 0.54);
    const btnProg = stageProgress(bootT, 0.82, 0.48);

    // Layer 1: Twilight sky & top-to-bottom star field reveal
    ctx.fillStyle = '#030208';
    ctx.fillRect(0, 0, INTRO_W, INTRO_H);
    ctx.save();
    ctx.globalAlpha = skyProg;
    ctx.drawImage(skyLayer, 0, 0);
    ctx.restore();

    for (const star of stars) {
      const starDelay = 0.08 + ((star.y - LETTERBOX_H) / (FLOOR_Y - LETTERBOX_H)) * 0.34;
      if (bootT < starDelay) continue;
      const starAlpha = Math.min(1, (bootT - starDelay) / 0.22);
      const pulse = Math.sin(bootT * star.speed + star.phase);
      if (pulse > -0.25) {
        ctx.save();
        ctx.globalAlpha = starAlpha;
        ctx.fillStyle = pulse > 0.82 ? '#ffffff' : star.color;
        ctx.fillRect(star.x, star.y, 1, 1);
        ctx.restore();
      }
    }

    if (bootT > 0.45) {
      updateAndDrawShootingStars(dt);
    }

    // Layers 2-4: Sun -> Pyramids -> Dunes & floor ledge stacking smoothly upward
    drawDesertHorizon(ctx, 0, {
      sun: sunProg,
      pyramids: pyrProgs,
      floor: floorProg,
    });

    const cx = Math.floor(INTRO_W / 2);

    // Layer 5: Physics hourglass gliding down smoothly into center stage
    lastBootHgY = 56 + (108 - 56) * hgProg;
    if (hgProg > 0.01) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, hgProg * 1.25);
      hourglass.draw(ctx, cx, Math.round(lastBootHgY));
      ctx.restore();
    }

    // Layer 6: TAP TO START button stacking smoothly up beneath the hourglass
    lastBootBtnY = 190 + (152 - 190) * btnProg;
    const pulse = 0.72 + 0.28 * Math.sin(bootT * 4.5);
    drawStartButton(ctx, cx, lastBootBtnY, pulse, Math.min(1, btnProg * 1.2));

    // Widescreen letterbox bars sliding in cleanly from top & bottom edges
    const curBarH = Math.round(LETTERBOX_H * barProg);
    if (curBarH > 0) {
      ctx.fillStyle = '#030208';
      ctx.fillRect(0, 0, INTRO_W, curBarH);
      ctx.fillRect(0, INTRO_H - curBarH, INTRO_W, curBarH);
    }

    displayCtx.imageSmoothingEnabled = false;
    displayCtx.drawImage(sceneCanvas, 0, 0);
  }

  function render(now) {
    if (finished) return;
    rafId = requestAnimationFrame(render);

    const rawDt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    if (phase === 'boot') {
      renderBootGate(now, rawDt);
      return;
    }

    const wallElapsed = (now - startTime) / 1000;
    const elapsed = introAudio.getSyncedElapsed(wallElapsed);
    currentElapsed = elapsed;

    const dt = now < hitStopUntil ? rawDt * 0.08 : rawDt;

    if (shake > 0) shake = Math.max(0, shake - rawDt * 14);
    if (impactFlash > 0) impactFlash = Math.max(0, impactFlash - rawDt * 4.5);

    ctx.save();

    const continuousT = (now - bootStart) / 1000;
    ctx.drawImage(skyLayer, 0, 0);

    for (const star of stars) {
      const pulse = Math.sin(continuousT * star.speed + star.phase);
      if (pulse > -0.25) {
        ctx.fillStyle = pulse > 0.82 ? '#ffffff' : star.color;
        ctx.fillRect(star.x, star.y, 1, 1);
        if (star.big && pulse > 0.5) {
          ctx.fillStyle = star.color;
          ctx.fillRect(star.x - 1, star.y, 1, 1);
          ctx.fillRect(star.x + 1, star.y, 1, 1);
          ctx.fillRect(star.x, star.y - 1, 1, 1);
          ctx.fillRect(star.x, star.y + 1, 1, 1);
        }
      }
    }

    // Let any active shooting stars from the boot screen finish naturally
    if (shootingStars.length > 0 || shootingDust.length > 0) {
      nextShootingStarIn = 99;
      updateAndDrawShootingStars(dt);
    }

    drawDesertHorizon(ctx, elapsed);

    // Seamless stacked exit of boot hourglass & button (0.0s -> 0.58s, zero hard cut)
    if (elapsed < 0.58) {
      hourglass.update(dt);
      const exitT = easeInOutCubic(elapsed / 0.55);
      const cx = Math.floor(INTRO_W / 2);
      const hgExitY = Math.round(lastBootHgY - exitT * 46);
      const hgAlpha = Math.max(0, 1 - exitT * 1.15);
      if (hgAlpha > 0.02) {
        ctx.save();
        ctx.globalAlpha = hgAlpha;
        hourglass.draw(ctx, cx, hgExitY);
        ctx.restore();
      }
      const pressDip = elapsed < 0.08 ? 2 : 2 + exitT * 52;
      const btnAlpha = Math.max(0, 1 - exitT * 1.35);
      drawStartButton(ctx, cx, lastBootBtnY + pressDip, 0.95, btnAlpha);
    }

    // ACT 1: Unhurried procedural pixel sand-bar loader gliding into place (0.25s -> 2.40s)
    if (elapsed >= 0.25 && elapsed < 2.45) {
      const loadRatio = Math.max(0, Math.min(1, (elapsed - 0.35) / 1.7));
      const fadeIn = Math.min(1, (elapsed - 0.25) / 0.32);
      const fadeOut = elapsed > 2.08 ? Math.max(0, 1 - (elapsed - 2.08) / 0.32) : 1;
      const slideInOffset = Math.round((1 - easeOutCubic(fadeIn)) * 12);
      const barW = 116;
      const barH = 12;
      const barX = Math.floor((INTRO_W - barW) / 2);
      const barY = 138 + slideInOffset;

      if (loadRatio >= 1 && !loadBurstSpawned) {
        loadBurstSpawned = true;
        for (let idx = 0; idx < 16; idx++) {
          sparks.push({
            x: barX + Math.random() * barW,
            y: barY + barH * 0.5,
            vx: (Math.random() - 0.5) * 32,
            vy: -(18 + Math.random() * 34),
            color: SAND_COLORS[(idx % 5) + 1].shades[0],
            life: 0.45 + Math.random() * 0.25,
            maxLife: 0.7,
          });
        }
      }

      ctx.save();
      ctx.globalAlpha = fadeIn * fadeOut;

      drawPixelText(ctx, 'LOADING...', Math.floor(INTRO_W / 2), barY - 13, '#ffe07d', '#090712', 1);

      ctx.fillStyle = '#090712';
      ctx.fillRect(barX - 2, barY - 2, barW + 4, barH + 4);
      ctx.fillStyle = '#8b7cc9';
      ctx.fillRect(barX - 1, barY - 1, barW + 2, 1);
      ctx.fillRect(barX - 1, barY - 1, 1, barH + 2);
      ctx.fillStyle = '#2d2352';
      ctx.fillRect(barX - 1, barY + barH, barW + 2, 1);
      ctx.fillRect(barX + barW, barY - 1, 1, barH + 2);
      ctx.fillStyle = '#120d24';
      ctx.fillRect(barX, barY, barW, barH);

      const fillW = Math.floor((barW - 2) * loadRatio);
      for (let px = 0; px < fillW; px++) {
        const colorIdx = (Math.floor(px / 23) % 5) + 1;
        const entry = SAND_COLORS[colorIdx];
        for (let py = 0; py < barH - 2; py++) {
          const shade = (px + py + Math.floor(elapsed * 20)) % 3;
          ctx.fillStyle = entry.shades[shade];
          ctx.fillRect(barX + 1 + px, barY + 1 + py, 1, 1);
        }
      }

      if (loadRatio > 0 && loadRatio < 1) {
        const pourX = barX + 1 + fillW;
        for (let drop = 0; drop < 6; drop++) {
          const dropY = barY - 18 + ((elapsed * 78 + drop * 7) % 24);
          if (dropY >= barY - 16 && dropY <= barY + barH - 2) {
            ctx.fillStyle = SAND_COLORS[(drop % 5) + 1].shades[0];
            ctx.fillRect(pourX + (drop % 2), Math.floor(dropY), 1, 1);
          }
        }
      }

      drawPixelText(ctx, `${Math.round(loadRatio * 100)}`, Math.floor(INTRO_W / 2), barY + 17, '#a89bd4', '#090712', 1);
      ctx.restore();
    }

    // Cinematic backdrop dimmer during block reveals & slams (2.25s -> 8.35s)
    if (elapsed >= 2.25 && elapsed < 8.4) {
      let revealDim = 0;
      if (elapsed < 2.95) {
        revealDim = ((elapsed - 2.25) / 0.7) * 0.54;
      } else if (elapsed < 7.35) {
        revealDim = 0.54;
      } else {
        revealDim = Math.max(0, 1 - (elapsed - 7.35) / 1.0) * 0.54;
      }
      if (revealDim > 0.01) {
        ctx.save();
        ctx.fillStyle = `rgba(4, 2, 12, ${revealDim.toFixed(3)})`;
        ctx.fillRect(0, LETTERBOX_H, INTRO_W, FLOOR_Y - LETTERBOX_H);
        ctx.fillStyle = `rgba(4, 2, 12, ${(revealDim * 0.42).toFixed(3)})`;
        ctx.fillRect(0, FLOOR_Y, INTRO_W, INTRO_H - LETTERBOX_H - FLOOR_Y);
        ctx.restore();
      }
    }

    // ACT 2 & 3a: Hero Block Spotlight, Upgraded Reveal Aura & In-Game Dash (2.40s -> 5.45s)
    if (elapsed >= 2.4) {
      const heroEntry = SAND_COLORS[heroState.colorIdx];
      const heroTargetY = FLOOR_Y - heroState.height;
      const pulse = (Math.sin(elapsed * 9) + 1) * 0.5;

      const spotFade =
        elapsed < 2.85
          ? (elapsed - 2.4) / 0.45
          : elapsed < 5.0
            ? 1
            : Math.max(0, 1 - (elapsed - 5.0) / 0.45);
      if (spotFade > 0.02) {
        ctx.save();
        ctx.globalAlpha = spotFade * 0.13;
        ctx.fillStyle = heroEntry.glow || heroEntry.shades[0];
        for (let y = LETTERBOX_H; y < FLOOR_Y; y++) {
          const beamHalf = Math.round(12 + ((y - LETTERBOX_H) / (FLOOR_Y - LETTERBOX_H)) * 22);
          ctx.fillRect(90 - beamHalf, y, beamHalf * 2, 1);
        }
        ctx.restore();
      }

      if (!heroState.landed) {
        if (elapsed < 4.8) {
          const descendRatio = Math.min(1, (elapsed - 2.4) / 1.15);
          const eased = 1 - Math.pow(1 - descendRatio, 3);
          const hoverBob = descendRatio >= 1 ? Math.sin((elapsed - 3.55) * 4.2) * 2.5 : 0;
          heroState.y = 14 + (64 - 14) * eased + hoverBob;

          const chargeRatio = Math.max(0, Math.min(1, (elapsed - 3.35) / 1.42));
          const flash = chargeRatio > 0.65 ? (chargeRatio - 0.65) * 2.2 : 0;

          // In-game hairline ghost drop preview locked onto the desert floor
          const ghostAlpha = Math.min(1, descendRatio * 1.4) * (0.55 + chargeRatio * 0.45);
          drawIntroGhostDrop(ctx, heroState.matrix, heroState.x, heroTargetY, heroState.cellPx, heroEntry, ghostAlpha, pulse);

          // Clean pixel border glow around the revealed hero silhouette
          const glowIntensity = Math.min(1, descendRatio * 0.8 + chargeRatio * 0.55);
          drawBlockBorderGlow(ctx, heroState.matrix, heroState.x, heroState.y, heroState.cellPx, heroEntry, glowIntensity, pulse);

          drawBlock(ctx, heroState.matrix, heroState.x, heroState.y, heroState.cellPx, heroEntry, 1, flash, false, heroState.seed);

          if (descendRatio < 1 && Math.random() < 0.45) {
            spawnFallingSandSpecks(heroState, heroEntry, heroState.y, 1);
          }
        } else {
          const dashRatio = Math.min(1, (elapsed - 4.8) / 0.17);
          const eased = dashRatio * dashRatio * dashRatio;
          const prevY = heroState.y;
          heroState.y = 64 + (heroTargetY - 64) * eased;

          // Multi-step in-game echo afterimages along the dash path
          const dy = heroState.y - prevY;
          if (dy > 2) {
            const steps = Math.max(1, Math.min(3, Math.floor(dy / 7)));
            for (let st = 0; st < steps; st++) {
              const frac = st / steps;
              heroState.afterimages.push({
                x: heroState.x,
                y: prevY + dy * frac,
                life: 0.34,
                maxLife: 0.34,
              });
            }
            spawnFallingSandSpecks(heroState, heroEntry, heroState.y, 3);
          }

          drawIntroGhostDrop(ctx, heroState.matrix, heroState.x, heroTargetY, heroState.cellPx, heroEntry, 1 - dashRatio, pulse);
          drawBlock(ctx, heroState.matrix, heroState.x, heroState.y, heroState.cellPx, heroEntry, 1, 0.5, false, heroState.seed);

          if (dashRatio >= 1) {
            heroState.landed = true;
            hitStopUntil = now + 55;
            impactFlash = 0.85;
            shake = 6.2;

            const cx = heroState.x + heroState.width * 0.5;
            waves.push({
              x: cx,
              y: FLOOR_Y - 1,
              radius: 4,
              maxRadius: 50,
              color: heroEntry.glow || heroEntry.shades[0],
              life: 0.44,
              maxLife: 0.44,
            });
            waves.push({
              x: cx,
              y: FLOOR_Y - 1,
              radius: 2,
              maxRadius: 30,
              color: heroEntry.shades[0],
              life: 0.32,
              maxLife: 0.32,
            });

            spawnBlockSandShatter(heroState, heroEntry, heroTargetY, true);

            for (const grain of titleGrains) {
              if (grain.ownerSlot === -1) grain.active = true;
            }
          }
        }
      }

      for (let aIdx = heroState.afterimages.length - 1; aIdx >= 0; aIdx--) {
        const ghost = heroState.afterimages[aIdx];
        ghost.life -= dt;
        if (ghost.life <= 0) {
          heroState.afterimages.splice(aIdx, 1);
          continue;
        }
        const ratio = ghost.life / ghost.maxLife;
        drawIntroAfterimage(ctx, heroState.matrix, ghost.x, ghost.y, heroState.cellPx, heroEntry, ratio, 0.55);
      }
    }

    // ACT 3b: Flanking 4-block V-formation volley (5.55s -> 7.45s)
    for (let vIdx = 0; vIdx < volleyStates.length; vIdx++) {
      const block = volleyStates[vIdx];
      const localT = elapsed - block.startAt;
      if (localT < 0) continue;

      const entry = SAND_COLORS[block.colorIdx];
      const revealDur = 0.24;
      const dashDur = 0.16;
      const targetY = FLOOR_Y - block.height;
      const pulse = (Math.sin(elapsed * 10 + vIdx) + 1) * 0.5;

      if (!block.landed) {
        if (localT < revealDur) {
          const pop = localT / revealDur;
          const hoverY = 34 + Math.sin(pop * Math.PI) * 3;
          drawIntroGhostDrop(ctx, block.matrix, block.x, targetY, block.cellPx, entry, pop * 0.85, pulse);
          drawBlockBorderGlow(ctx, block.matrix, block.x, hoverY, block.cellPx, entry, Math.min(1, pop * 1.4), pulse);
          drawBlock(ctx, block.matrix, block.x, hoverY, block.cellPx, entry, Math.min(1, pop * 1.5), (1 - pop) * 0.8, false, block.seed);
        } else {
          const dashRatio = Math.min(1, (localT - revealDur) / dashDur);
          const eased = dashRatio * dashRatio * dashRatio;
          const prevY = block.y;
          block.y = 34 + (targetY - 34) * eased;

          const dy = block.y - prevY;
          if (dy > 2) {
            const steps = Math.max(1, Math.min(3, Math.floor(dy / 8)));
            for (let st = 0; st < steps; st++) {
              const frac = st / steps;
              block.afterimages.push({
                x: block.x,
                y: prevY + dy * frac,
                life: 0.28,
                maxLife: 0.28,
              });
            }
            spawnFallingSandSpecks(block, entry, block.y, 2);
          }

          drawIntroGhostDrop(ctx, block.matrix, block.x, targetY, block.cellPx, entry, (1 - dashRatio) * 0.85, pulse);
          drawBlock(ctx, block.matrix, block.x, block.y, block.cellPx, entry, 1, 0.25, false, block.seed);

          if (dashRatio >= 1) {
            block.landed = true;
            shake = Math.max(shake, 3.6);
            const cx = block.x + block.width * 0.5;

            waves.push({
              x: cx,
              y: FLOOR_Y - 1,
              radius: 3,
              maxRadius: 30,
              color: entry.glow || entry.shades[0],
              life: 0.32,
              maxLife: 0.32,
            });
            waves.push({
              x: cx,
              y: FLOOR_Y - 1,
              radius: 2,
              maxRadius: 18,
              color: entry.shades[0],
              life: 0.24,
              maxLife: 0.24,
            });

            spawnBlockSandShatter(block, entry, targetY, false);

            for (const grain of titleGrains) {
              if (grain.ownerSlot === vIdx) grain.active = true;
            }
          }
        }
      }

      for (let aIdx = block.afterimages.length - 1; aIdx >= 0; aIdx--) {
        const ghost = block.afterimages[aIdx];
        ghost.life -= dt;
        if (ghost.life <= 0) {
          block.afterimages.splice(aIdx, 1);
          continue;
        }
        const ratio = ghost.life / ghost.maxLife;
        drawIntroAfterimage(ctx, block.matrix, ghost.x, ghost.y, block.cellPx, entry, ratio, 0.48);
      }
    }

    // ACT 4: Reverse-Gravity Sand Levitation & Letter-by-Letter SANDTRIS Forging (7.45s -> 11.45s)
    const levitateStart = 7.45;
    const formStart = 7.95;
    const formDur = 0.85;
    const titleLockAt = 9.75;

    if (elapsed >= titleLockAt - 0.2) {
      const auraT = elapsed - (titleLockAt - 0.2);
      const bloom = Math.min(1, auraT / 0.45);
      const breathe = 0.86 + 0.14 * Math.sin(elapsed * 2.8);
      const glowStrength = bloom * breathe;

      // Soft wide elliptical ambient glow behind SANDTRIS (no hard lines)
      ctx.save();
      ctx.translate(INTRO_W * 0.5, 126);
      ctx.scale(2.75, 0.85);
      const halo = ctx.createRadialGradient(0, 0, 2, 0, 0, 34);
      halo.addColorStop(0, `rgba(255, 232, 168, ${(0.24 * glowStrength).toFixed(3)})`);
      halo.addColorStop(0.45, `rgba(196, 138, 255, ${(0.14 * glowStrength).toFixed(3)})`);
      halo.addColorStop(1, 'rgba(90, 56, 170, 0)');
      ctx.fillStyle = halo;
      ctx.fillRect(-36, -36, 72, 72);
      ctx.restore();

      // Subtle per-letter jewel micro-glows matching each letter color
      const titleStartX = Math.floor((INTRO_W - (8 * 17 - 3)) / 2);
      ctx.save();
      for (let cIdx = 0; cIdx < 8; cIdx++) {
        const entry = SAND_COLORS[(cIdx % 5) + 1];
        const lx = titleStartX + cIdx * 17 + 7;
        const ly = 126;
        const lg = ctx.createRadialGradient(lx, ly, 1, lx, ly, 15);
        lg.addColorStop(0, entry.shades[0]);
        lg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalAlpha = 0.13 * glowStrength;
        ctx.fillStyle = lg;
        ctx.fillRect(lx - 15, ly - 15, 30, 30);
      }
      ctx.restore();
    }

    for (const grain of titleGrains) {
      if (!grain.active) continue;
      const entry = SAND_COLORS[grain.colorIdx];
      const grainFormStart = formStart + grain.formDelay;

      if (elapsed < levitateStart) {
        grain.vy += 175 * dt;
        grain.x += grain.vx * dt;
        grain.y += grain.vy * dt;
        if (grain.y >= FLOOR_Y - 1) {
          grain.y = FLOOR_Y - 1 - (Math.abs(Math.floor(grain.sx * 11)) % 5);
          grain.vy *= -0.18;
          grain.vx *= 0.62;
        }
        grain.x = Math.max(10, Math.min(INTRO_W - 10, grain.x));
        grain.sx = grain.x;
        grain.sy = grain.y;
      } else if (elapsed < grainFormStart) {
        const liftT = (elapsed - levitateStart) / Math.max(0.1, grainFormStart - levitateStart);
        grain.y = grain.sy - liftT * (8 + grain.swirlSeed * 12);
        grain.x = grain.sx + Math.sin(elapsed * 5 + grain.swirlSeed * 12) * 2;
      } else {
        const progress = Math.min(1, (elapsed - grainFormStart) / formDur);
        const eased = 1 - Math.pow(1 - progress, 3);
        const spiralX = Math.sin(progress * Math.PI) * (grain.swirlSeed - 0.5) * 34;
        const arcY = Math.sin(progress * Math.PI) * 18;
        const liftStartY = grain.sy - (8 + grain.swirlSeed * 12);
        grain.x = grain.sx + (grain.tx - grain.sx) * eased + spiralX;
        grain.y = liftStartY + (grain.ty - liftStartY) * eased - arcY;
      }

      const gx = Math.round(grain.x);
      const gy = Math.round(grain.y);

      if (elapsed >= grainFormStart + formDur * 0.72) {
        ctx.fillStyle = '#090712';
        ctx.fillRect(gx + 1, gy + 2, 1, 1);
        ctx.fillRect(gx, gy + 2, 1, 1);
      }

      let color = entry.shades[grain.shade];
      if (elapsed >= levitateStart && elapsed < grainFormStart && ((Math.floor(elapsed * 18) + gx) % 7 === 0)) {
        color = '#fff8d4';
      }
      if (elapsed >= titleLockAt && elapsed < titleLockAt + 0.9) {
        const sweepX = (elapsed - titleLockAt) * 290 - 30;
        const dist = Math.abs(gx + gy * 0.35 - sweepX);
        if (dist < 11) {
          color = '#fffbe0';
        } else if (dist < 22) {
          color = entry.shades[0];
        }
      }
      ctx.fillStyle = color;
      ctx.fillRect(gx, gy, 1, 1);
    }

    if (!titleLocked && elapsed >= titleLockAt) {
      titleLocked = true;
      shake = 2.6;
      for (let idx = 0; idx < 24; idx++) {
        embers.push({
          x: 20 + Math.random() * (INTRO_W - 40),
          y: 112 + Math.random() * 34,
          vx: (Math.random() - 0.5) * 14,
          vy: -(8 + Math.random() * 18),
          color: idx % 2 === 0 ? '#fff6bd' : SAND_COLORS[(idx % 5) + 1].shades[0],
          life: 1.4 + Math.random() * 0.9,
          maxLife: 2.3,
        });
      }
    }

    if (elapsed >= titleLockAt + 0.25) {
      const subAlpha = Math.min(1, (elapsed - (titleLockAt + 0.25)) / 0.5);
      ctx.save();
      ctx.globalAlpha = subAlpha;
      ctx.fillStyle = '#e8a225';
      ctx.fillRect(24, 151, 20, 1);
      ctx.fillRect(INTRO_W - 44, 151, 20, 1);
      drawPixelText(ctx, 'SAND PHYSICS TETRIS', Math.floor(INTRO_W / 2), 149, '#ffe07d', '#090712', 1);
      ctx.restore();
    }

    if (impactFlash > 0.02) {
      ctx.save();
      ctx.globalAlpha = impactFlash * 0.7;
      ctx.fillStyle = '#fff8d4';
      ctx.fillRect(0, FLOOR_Y - 2, INTRO_W, 3);
      ctx.globalAlpha = impactFlash * 0.16;
      ctx.fillRect(0, LETTERBOX_H, INTRO_W, FLOOR_Y - LETTERBOX_H);
      ctx.restore();
    }

    for (let wIdx = waves.length - 1; wIdx >= 0; wIdx--) {
      const wave = waves[wIdx];
      wave.life -= dt;
      if (wave.life <= 0) {
        waves.splice(wIdx, 1);
        continue;
      }
      const ratio = 1 - wave.life / wave.maxLife;
      const radius = Math.round(wave.radius + (wave.maxRadius - wave.radius) * ratio);
      ctx.save();
      ctx.globalAlpha = (1 - ratio) * 0.85;
      ctx.fillStyle = wave.color;
      for (let angle = 0; angle < 20; angle++) {
        const rad = (angle / 20) * Math.PI * 2;
        const px = Math.round(wave.x + Math.cos(rad) * radius);
        const py = Math.round(wave.y + Math.sin(rad) * radius * 0.42);
        ctx.fillRect(px, py, 1, 1);
      }
      ctx.restore();
    }

    for (let pIdx = sparks.length - 1; pIdx >= 0; pIdx--) {
      const spark = sparks[pIdx];
      spark.life -= dt;
      if (spark.life <= 0) {
        sparks.splice(pIdx, 1);
        continue;
      }
      spark.vy += (spark.gravity || 135) * dt;
      spark.x += spark.vx * dt;
      spark.y += spark.vy * dt;

      if (spark.sand && spark.y >= spark.settleY) {
        spark.y = spark.settleY;
        if (Math.abs(spark.vy) > 16) {
          spark.vy = -spark.vy * (spark.bounce || 0.24);
          spark.vx *= 0.66;
        } else {
          spark.vy = 0;
          spark.vx *= 0.8;
        }
      }
      spark.x = Math.max(4, Math.min(INTRO_W - 5, spark.x));

      const fade = spark.sand
        ? Math.min(1, (spark.life / spark.maxLife) * 1.9)
        : Math.min(1, spark.life / spark.maxLife);
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.fillStyle = spark.color;
      ctx.fillRect(Math.round(spark.x), Math.round(spark.y), 1, 1);
      ctx.restore();
    }

    for (let eIdx = embers.length - 1; eIdx >= 0; eIdx--) {
      const ember = embers[eIdx];
      ember.life -= dt;
      if (ember.life <= 0) {
        embers.splice(eIdx, 1);
        continue;
      }
      ember.x += ember.vx * dt + Math.sin(elapsed * 3 + eIdx) * 4 * dt;
      ember.y += ember.vy * dt;
      ctx.save();
      ctx.globalAlpha = Math.min(1, ember.life / ember.maxLife);
      ctx.fillStyle = ember.color;
      ctx.fillRect(Math.round(ember.x), Math.round(ember.y), 1, 1);
      ctx.restore();
    }

    ctx.restore();

    // Composite sceneCanvas onto displayCtx with cinematic camera zoom & clamped focus
    const cam = computeIntroCamera(elapsed);
    const shakeX = shake > 0.2 ? Math.round((Math.random() - 0.5) * shake) : 0;
    const shakeY = shake > 0.2 ? Math.round((Math.random() - 0.5) * shake) : 0;

    displayCtx.imageSmoothingEnabled = false;
    displayCtx.fillStyle = '#04020b';
    displayCtx.fillRect(0, 0, INTRO_W, INTRO_H);

    if (cam.zoom <= 1.001) {
      displayCtx.drawImage(sceneCanvas, shakeX, shakeY);
    } else {
      const viewW = INTRO_W / cam.zoom;
      const viewH = INTRO_H / cam.zoom;
      const clampedX = Math.max(viewW * 0.5, Math.min(INTRO_W - viewW * 0.5, cam.focusX));
      const clampedY = Math.max(viewH * 0.5, Math.min(INTRO_H - viewH * 0.5, cam.focusY));
      const sx = clampedX - viewW * 0.5;
      const sy = clampedY - viewH * 0.5;
      displayCtx.drawImage(
        sceneCanvas,
        sx,
        sy,
        viewW,
        viewH,
        shakeX,
        shakeY,
        INTRO_W,
        INTRO_H
      );
    }

    const openProgress =
      elapsed > 11.45 ? Math.min(1, (elapsed - 11.45) / 0.95) : 0;
    const barH = Math.round(LETTERBOX_H * (1 - openProgress * openProgress));
    if (barH > 0) {
      displayCtx.fillStyle = '#030208';
      displayCtx.fillRect(0, 0, INTRO_W, barH);
      displayCtx.fillRect(0, INTRO_H - barH, INTRO_W, barH);
    }

undefined

    if (elapsed >= SKIP_UNLOCK_SEC && openProgress < 0.5) {
      const fadeInSkip = Math.min(1, (elapsed - SKIP_UNLOCK_SEC) / 0.45);
      const pulse = 0.65 + 0.35 * Math.sin((elapsed - SKIP_UNLOCK_SEC) * 4);
      displayCtx.save();
      displayCtx.globalAlpha = fadeInSkip * pulse * (1 - openProgress * 2);
      drawPixelText(displayCtx, 'TAP TO SKIP', Math.floor(INTRO_W / 2), INTRO_H - 15, '#c7bce8', '#030208', 1);
      displayCtx.restore();
    }

    if (!fading && elapsed >= TOTAL_INTRO_SEC) {
      fading = true;
      finishIntro();
    }
  }

  rafId = requestAnimationFrame(render);
  return finishIntro;
}
