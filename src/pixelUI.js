import { SAND_COLORS } from './palette.js';
import { createHandCursorFrames, startAnimatedHandCursor, HOTSPOT_X, HOTSPOT_Y } from './handCursor.js';

function makeCanvas(w, h) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
}

function drawNineSliceFrame({
  size = 16,
  outer = '#090712',
  highlight = '#8b7cc7',
  mid = '#5a4e8c',
  shadow = '#1a1433',
  fill = '#241e3d',
  dither = '#1e1836',
  recessed = false,
  solidCorners = false,
}) {
  const { canvas, ctx } = makeCanvas(size, size);
  const px = (x, y, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 1, 1);
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cornerDist = Math.min(x, size - 1 - x) + Math.min(y, size - 1 - y);
      if (!solidCorners && cornerDist === 0) continue;

      if (
        x === 0 ||
        y === 0 ||
        x === size - 1 ||
        y === size - 1 ||
        (!solidCorners && cornerDist === 1)
      ) {
        px(x, y, outer);
        continue;
      }

      const topColor = recessed ? shadow : highlight;
      const leftColor = recessed ? shadow : mid;
      const bottomColor = recessed ? highlight : shadow;
      const rightColor = recessed ? mid : shadow;

      if (y === 1) {
        px(x, y, topColor);
      } else if (y === size - 2) {
        px(x, y, bottomColor);
      } else if (x === 1) {
        px(x, y, leftColor);
      } else if (x === size - 2) {
        px(x, y, rightColor);
      } else if (y === 2) {
        px(x, y, recessed ? outer : mid);
      } else if (y === size - 3) {
        px(x, y, recessed ? mid : outer);
      } else if (x === 2) {
        px(x, y, recessed ? outer : mid);
      } else if (x === size - 3) {
        px(x, y, recessed ? mid : outer);
      } else {
        const useDither = (x + y) % 2 === 0;
        px(x, y, useDither ? dither : fill);
      }
    }
  }

  return canvas.toDataURL('image/png');
}

// Chunky 3D mechanical pixel keycap button with specular top bevel, dithered cap, and extruded 3D front wall
function drawPixelButton({
  size = 24,
  outer = '#090712',
  spec = '#c7bbf5',
  top = '#8d7ed1',
  face = '#4b3f7d',
  faceDither = '#433873',
  lip = '#322959',
  wall = '#241d42',
  wallDeep = '#17112b',
  pressed = false,
}) {
  const { canvas, ctx } = makeCanvas(size, size);
  const px = (x, y, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, 1, 1);
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const cornerDist = Math.min(x, size - 1 - x) + Math.min(y, size - 1 - y);
      if (cornerDist === 0) continue;

      if (
        x === 0 ||
        y === 0 ||
        x === size - 1 ||
        y === size - 1 ||
        cornerDist === 1
      ) {
        px(x, y, outer);
        continue;
      }

      if (pressed) {
        // Keycap physically recessed into socket
        if (y === 1 || y === 2) {
          px(x, y, wallDeep);
        } else if (y === 3) {
          px(x, y, wall);
        } else if (y === size - 2) {
          px(x, y, top);
        } else if (x === 1) {
          px(x, y, wall);
        } else if (x === size - 2) {
          px(x, y, wallDeep);
        } else {
          px(x, y, (x + y) % 2 === 0 ? lip : faceDither);
        }
      } else {
        // Raised 3D keycap with bright specular top chamfer and chunky 4px extruded bottom wall
        if (y === 1) {
          px(x, y, x === 1 || x === size - 2 ? top : spec);
        } else if (y === 2) {
          px(x, y, x === 1 ? spec : x === size - 2 ? lip : top);
        } else if (y === size - 2) {
          px(x, y, wallDeep);
        } else if (y === size - 3) {
          px(x, y, (x & 1) === 0 ? wall : wallDeep);
        } else if (y === size - 4) {
          px(x, y, wall);
        } else if (y === size - 5) {
          px(x, y, lip);
        } else if (x === 1) {
          px(x, y, top);
        } else if (x === 2) {
          px(x, y, face);
        } else if (x === size - 2) {
          px(x, y, wall);
        } else if (x === size - 3) {
          px(x, y, lip);
        } else {
          px(x, y, (x + y) % 2 === 0 ? faceDither : face);
        }
      }
    }
  }

  return canvas.toDataURL('image/png');
}

// Clean symmetric 1-bit pixel masks rendered through our 3D engraving (debossing) shader!
const ICON_MASKS = {
  left: [
    '.....1.....',
    '....11.....',
    '...111.....',
    '..111111111',
    '.1111111111',
    '11111111111',
    '.1111111111',
    '..111111111',
    '...111.....',
    '....11.....',
    '.....1.....',
  ],
  right: [
    '.....1.....',
    '.....11....',
    '.....111...',
    '111111111..',
    '1111111111.',
    '11111111111',
    '1111111111.',
    '111111111..',
    '.....111...',
    '.....11....',
    '.....1.....',
  ],
  softDrop: [
    '....111....',
    '....111....',
    '....111....',
    '....111....',
    '11111111111',
    '.111111111.',
    '..1111111..',
    '...11111...',
    '....111....',
    '.....1.....',
  ],
  hardDrop: [
    '....111....',
    '....111....',
    '11111111111',
    '.111111111.',
    '..1111111..',
    '...11111...',
    '....111....',
    '.....1.....',
    '...........',
    '11111111111',
    '11111111111',
  ],
  rotate: [
    '...11111...',
    '..1111111..',
    '.11.....11.',
    '.11....1111',
    '11....11111',
    '11.....111.',
    '11......1..',
    '11.........',
    '.11.....11.',
    '..1111111..',
    '...11111...',
  ],
  restart: [
    '...11111...',
    '..1111111..',
    '.11.....11.',
    '.11....1111',
    '11....11111',
    '11.....111.',
    '11......1..',
    '11.........',
    '.11.....11.',
    '..1111111..',
    '...11111...',
  ],
  play: [
    '.11........',
    '.111.......',
    '.1111......',
    '.11111.....',
    '.111111....',
    '.11111.....',
    '.1111......',
    '.111.......',
    '.11........',
  ],
  pause: [
    '.111...111.',
    '.111...111.',
    '.111...111.',
    '.111...111.',
    '.111...111.',
    '.111...111.',
    '.111...111.',
    '.111...111.',
    '.111...111.',
  ],
  soundOn: [
    '....11...1.',
    '...111....1',
    '111111..1.1',
    '111111...11',
    '111111..1.1',
    '111111...11',
    '111111..1.1',
    '...111....1',
    '....11...1.',
  ],
  soundOff: [
    '....11.....',
    '...111.1..1',
    '111111.1111',
    '111111..11.',
    '111111..11.',
    '111111.1111',
    '111111.1..1',
    '...111.....',
    '....11.....',
  ],
  musicOn: [
    '...11111111',
    '...11111111',
    '...11....11',
    '...11....11',
    '...11....11',
    '.1111..1111',
    '11111.11111',
    '11111.11111',
    '.111...111.',
  ],
  musicOff: [
    '..1111.....',
    '..1111.1..1',
    '..11...1111',
    '..11....11.',
    '..11....11.',
    '1111...1111',
    '11111..1..1',
    '11111......',
    '.111.......',
  ],
};

// Material-matched physical engraving (debossed) palettes for each 3D button type:
// Light hits from top-left -> carved top inner wall is darkest, groove floor is deep carved recess,
// and the bottom-right lip right outside the carving catches bright specular highlight!
const ENGRAVE_PALETTES = {
  default: {
    deep: '#100b21',
    groove: '#1d1638',
    rim: '#8778c7',
  },
  cyan: {
    deep: '#071b40',
    groove: '#0e306b',
    rim: '#87c8ff',
  },
  ruby: {
    deep: '#33050f',
    groove: '#5e0c1e',
    rim: '#ff96a3',
  },
  gold: {
    deep: '#381e02',
    groove: '#633804',
    rim: '#fff0a6',
  },
  jade: {
    deep: '#042413',
    groove: '#0a4526',
    rim: '#9efac5',
  },
  muted: {
    deep: '#2b0812',
    groove: '#8f1d33',
    rim: '#ff8a96',
  },
};

export function createPixelIconCanvas(name, variant = 'default', scale = 2) {
  const rows = ICON_MASKS[name];
  if (!rows) return null;

  const pal = ENGRAVE_PALETTES[variant] || ENGRAVE_PALETTES.default;
  const h = rows.length;
  const w = rows[0].length;
  const { canvas, ctx } = makeCanvas((w + 1) * scale, (h + 1) * scale);

  const isFilled = (x, y) => y >= 0 && y < h && x >= 0 && x < w && rows[y][x] === '1';

  // Pass 1: Bright bottom-right specular catch-light rim right outside the carved groove
  ctx.fillStyle = pal.rim;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isFilled(x, y)) continue;
      if (!isFilled(x, y + 1)) {
        ctx.fillRect(x * scale, (y + 1) * scale, scale, scale);
      }
      if (!isFilled(x + 1, y + 1)) {
        ctx.fillRect((x + 1) * scale, (y + 1) * scale, scale, scale);
      }
      if (!isFilled(x + 1, y)) {
        ctx.fillRect((x + 1) * scale, y * scale, scale, scale);
      }
    }
  }

  // Pass 2: Carved recessed groove body + deepest inner top-left cast shadow wall
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!isFilled(x, y)) continue;
      const topShadowWall = !isFilled(x, y - 1) || !isFilled(x - 1, y);
      ctx.fillStyle = topShadowWall ? pal.deep : pal.groove;
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }

  return canvas;
}

export function injectProceduralUITheme() {
  const root = document.documentElement;
  try {
    const fallback = createHandCursorFrames(2);
    root.style.setProperty('--px-hand-cursor', `url("${fallback.idle}") ${HOTSPOT_X} ${HOTSPOT_Y}, pointer`);
    startAnimatedHandCursor(createHandCursorFrames(4));
  } catch {
    // Keep the standard pointer if custom cursor generation is unavailable.
  }
  const assets = {
    '--px-panel': drawNineSliceFrame({
      size: 16,
      fill: '#241e3d',
      dither: '#1f1936',
      highlight: '#9687d4',
      mid: '#5a4e8c',
      shadow: '#151029',
    }),
    '--px-panel-dark': drawNineSliceFrame({
      size: 16,
      fill: '#130f24',
      dither: '#100c1f',
      highlight: '#5a4e8c',
      mid: '#38305e',
      shadow: '#090712',
      recessed: true,
    }),
    // Brighter recessed bay used by the top HUD so the instrument panels
    // read clearly instead of dissolving into the cavern backdrop.
    '--px-panel-hud': drawNineSliceFrame({
      size: 16,
      fill: '#1c1636',
      dither: '#191331',
      highlight: '#7c6db8',
      mid: '#4a3f78',
      shadow: '#0d0a1c',
      recessed: true,
    }),
    '--px-well': drawNineSliceFrame({
      size: 16,
      fill: '#080614',
      dither: '#080614',
      highlight: '#7c6db8',
      mid: '#443870',
      shadow: '#090712',
      recessed: true,
      solidCorners: true,
    }),
    // Chunky 3D mechanical keycaps
    '--px-btn-default': drawPixelButton({
      spec: '#c5b8f2',
      top: '#8c7dce',
      face: '#4c3f80',
      faceDither: '#443875',
      lip: '#33295c',
      wall: '#241d42',
      wallDeep: '#151029',
    }),
    '--px-btn-default-pressed': drawPixelButton({
      spec: '#c5b8f2',
      top: '#786ab8',
      face: '#443875',
      faceDither: '#3c3169',
      lip: '#352b5e',
      wall: '#20193b',
      wallDeep: '#120d24',
      pressed: true,
    }),
    '--px-btn-gold': drawPixelButton({
      spec: '#fff7c2',
      top: '#ffdc70',
      face: '#e8a225',
      faceDither: '#db961d',
      lip: '#ba7711',
      wall: '#8f5609',
      wallDeep: '#593304',
    }),
    '--px-btn-gold-pressed': drawPixelButton({
      spec: '#fff7c2',
      top: '#ffdc70',
      face: '#db961d',
      faceDither: '#cc8816',
      lip: '#bf7c11',
      wall: '#7d4a07',
      wallDeep: '#4d2b03',
      pressed: true,
    }),
    '--px-btn-cyan': drawPixelButton({
      spec: '#d4ecff',
      top: '#82c4ff',
      face: '#3383e8',
      faceDither: '#2b77d9',
      lip: '#1f5fb5',
      wall: '#154487',
      wallDeep: '#0c2957',
    }),
    '--px-btn-cyan-pressed': drawPixelButton({
      spec: '#d4ecff',
      top: '#82c4ff',
      face: '#2b77d9',
      faceDither: '#246bc7',
      lip: '#205fb3',
      wall: '#123a75',
      wallDeep: '#0a224a',
      pressed: true,
    }),
    '--px-btn-ruby': drawPixelButton({
      spec: '#ffd1d7',
      top: '#ff8a98',
      face: '#de3a53',
      faceDither: '#cf3048',
      lip: '#a82237',
      wall: '#7d1527',
      wallDeep: '#4a0915',
    }),
    '--px-btn-ruby-pressed': drawPixelButton({
      spec: '#ffd1d7',
      top: '#ff8a98',
      face: '#cf3048',
      faceDither: '#bf283f',
      lip: '#ad2338',
      wall: '#6b1121',
      wallDeep: '#3d0711',
      pressed: true,
    }),
    '--px-btn-jade': drawPixelButton({
      spec: '#d1ffe3',
      top: '#82f5b1',
      face: '#28b86e',
      faceDither: '#22a662',
      lip: '#17824b',
      wall: '#0f5e35',
      wallDeep: '#083820',
    }),
    '--px-btn-jade-pressed': drawPixelButton({
      spec: '#d1ffe3',
      top: '#82f5b1',
      face: '#22a662',
      faceDither: '#1c9657',
      lip: '#18854c',
      wall: '#0d522e',
      wallDeep: '#062e19',
      pressed: true,
    }),
  };

  for (const [key, url] of Object.entries(assets)) {
    root.style.setProperty(key, `url(${url})`);
  }

  document.querySelectorAll('[data-px-icon]').forEach((el) => {
    const iconName = el.getAttribute('data-px-icon');
    const variant = el.getAttribute('data-px-variant') || 'default';
    const scale = parseInt(el.getAttribute('data-px-scale') || '2', 10);
    const canvas = createPixelIconCanvas(iconName, variant, scale);
    if (canvas) {
      el.innerHTML = '';
      el.appendChild(canvas);
    }
  });
}

export function setElementPixelIcon(el, iconName, variant = 'default', scale = 2) {
  const canvas = createPixelIconCanvas(iconName, variant, scale);
  if (canvas && el) {
    el.innerHTML = '';
    el.appendChild(canvas);
  }
}

export const FONT_3X5 = {
  A: ['010', '101', '111', '101', '101'],
  B: ['110', '101', '110', '101', '110'],
  C: ['011', '100', '100', '100', '011'],
  D: ['110', '101', '101', '101', '110'],
  E: ['111', '100', '110', '100', '111'],
  F: ['111', '100', '110', '100', '100'],
  G: ['011', '100', '101', '101', '011'],
  H: ['101', '101', '111', '101', '101'],
  I: ['111', '010', '010', '010', '111'],
  J: ['001', '001', '001', '101', '010'],
  K: ['101', '101', '110', '101', '101'],
  L: ['100', '100', '100', '100', '111'],
  M: ['101', '111', '111', '101', '101'],
  N: ['110', '101', '101', '101', '101'],
  O: ['010', '101', '101', '101', '010'],
  P: ['110', '101', '110', '100', '100'],
  R: ['110', '101', '110', '101', '101'],
  S: ['011', '100', '010', '001', '110'],
  T: ['111', '010', '010', '010', '010'],
  U: ['101', '101', '101', '101', '111'],
  V: ['101', '101', '101', '101', '010'],
  W: ['101', '101', '111', '111', '101'],
  X: ['101', '101', '010', '101', '101'],
  Y: ['101', '101', '010', '010', '010'],
  Z: ['111', '001', '010', '100', '111'],
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  '+': ['000', '010', '111', '010', '000'],
  '!': ['010', '010', '010', '000', '010'],
  '.': ['000', '000', '000', '000', '010'],
  ' ': ['000', '000', '000', '000', '000'],
};

export function drawPixelText(ctx, text, centerX, y, color = '#ffffff', shadow = '#090712', scale = 1) {
  const upper = String(text).toUpperCase();
  const charW = 4 * scale;
  const totalW = upper.length * charW - scale;
  const startX = Math.round(centerX - totalW / 2);
  const startY = Math.round(y);

  for (let pass = 0; pass < 2; pass++) {
    ctx.fillStyle = pass === 0 ? shadow : color;
    const ox = pass === 0 ? scale : 0;
    const oy = pass === 0 ? scale : 0;
    let cx = startX;
    for (let i = 0; i < upper.length; i++) {
      const glyph = FONT_3X5[upper[i]] || FONT_3X5[' '];
      for (let gy = 0; gy < 5; gy++) {
        for (let gx = 0; gx < 3; gx++) {
          if (glyph[gy][gx] === '1') {
            ctx.fillRect(cx + gx * scale + ox, startY + gy * scale + oy, scale, scale);
          }
        }
      }
      cx += charW;
    }
  }
}

export function startProceduralBackdrop(canvas) {
  if (!canvas) return () => {};
  const w = 144;
  const h = 240;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const skyLayer = makeCanvas(w, h);
  const sctx = skyLayer.ctx;
  const skyBands = [
    '#070512',
    '#0d0921',
    '#150e33',
    '#211447',
    '#341a5c',
    '#522369',
    '#7a3166',
    '#9e485d',
  ];

  for (let y = 0; y < 176; y++) {
    const bandFloat = (y / 172) * (skyBands.length - 1);
    const bandIdx = Math.min(skyBands.length - 1, Math.floor(bandFloat));
    const nextIdx = Math.min(skyBands.length - 1, bandIdx + 1);
    const frac = bandFloat - bandIdx;
    for (let x = 0; x < w; x++) {
      const bayer = ((x & 1) * 2 + (y & 1)) / 4;
      sctx.fillStyle = frac > bayer ? skyBands[nextIdx] : skyBands[bandIdx];
      sctx.fillRect(x, y, 1, 1);
    }
  }

  for (let y = 26; y < 118; y++) {
    for (let x = 0; x < w; x++) {
      const n = Math.sin(x * 0.055 + y * 0.03) + Math.cos(x * 0.03 - y * 0.065);
      if (n > 1.28 && ((x + y) & 1) === 0) {
        sctx.fillStyle = y > 72 ? '#59256e' : '#2d1c59';
        sctx.fillRect(x, y, 1, 1);
      }
    }
  }

  const sunX = 72;
  const sunY = 144;
  const sunR = 26;
  for (let dy = -sunR; dy <= sunR; dy++) {
    const y = sunY + dy;
    if (dy > 4 && (dy === 7 || dy === 12 || dy === 16 || dy === 17 || dy === 21 || dy === 22)) {
      continue;
    }
    for (let dx = -sunR; dx <= sunR; dx++) {
      if (dx * dx + dy * dy <= sunR * sunR) {
        const ratio = (dy + sunR) / (sunR * 2);
        sctx.fillStyle =
          ratio < 0.28
            ? '#fff7c2'
            : ratio < 0.55
              ? '#ffd25a'
              : ratio < 0.78
                ? '#f58242'
                : '#db4064';
        sctx.fillRect(sunX + dx, y, 1, 1);
      }
    }
  }

  const stars = [];
  for (let i = 0; i < 46; i++) {
    stars.push({
      x: Math.floor(Math.random() * w),
      y: Math.floor(Math.random() * 124),
      phase: Math.random() * Math.PI * 2,
      speed: 1.0 + Math.random() * 2.2,
      big: i % 8 === 0,
      color: i % 5 === 0 ? '#ffe07d' : i % 3 === 0 ? '#9cd0ff' : '#f0e8ff',
    });
  }

  const sandMotes = [];
  for (let i = 0; i < 24; i++) {
    sandMotes.push({
      x: Math.random() * w,
      y: 138 + Math.random() * 96,
      vx: 3.5 + Math.random() * 6.5,
      phase: Math.random() * Math.PI * 2,
      color: i % 3 === 0 ? '#ffe07d' : i % 2 === 0 ? '#f0a3ff' : '#ff9ca6',
    });
  }

  let shooter = null;
  let nextShootAt = 2400;

  let rafId = 0;
  let lastTime = 0;

  function render(time) {
    rafId = requestAnimationFrame(render);
    if (time - lastTime < 85) return;
    const dt = Math.min(0.2, (time - lastTime) / 1000 || 0.085);
    lastTime = time;
    const t = time * 0.001;

    ctx.drawImage(skyLayer.canvas, 0, 0);

    for (const s of stars) {
      const v = Math.sin(t * s.speed + s.phase);
      if (v > -0.25) {
        ctx.fillStyle = v > 0.8 ? '#ffffff' : s.color;
        ctx.fillRect(s.x, s.y, 1, 1);
        if (s.big && v > 0.45) {
          ctx.fillStyle = s.color;
          ctx.fillRect(s.x - 1, s.y, 1, 1);
          ctx.fillRect(s.x + 1, s.y, 1, 1);
          ctx.fillRect(s.x, s.y - 1, 1, 1);
          ctx.fillRect(s.x, s.y + 1, 1, 1);
        }
      }
    }

    if (!shooter && time > nextShootAt) {
      shooter = {
        x: 15 + Math.random() * 95,
        y: 12 + Math.random() * 52,
        vx: 48 + Math.random() * 24,
        vy: 18 + Math.random() * 14,
        life: 0.7,
      };
      nextShootAt = time + 4200 + Math.random() * 4800;
    }
    if (shooter) {
      shooter.x += shooter.vx * dt;
      shooter.y += shooter.vy * dt;
      shooter.life -= dt;
      const sx = Math.round(shooter.x);
      const sy = Math.round(shooter.y);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx, sy, 2, 1);
      ctx.fillStyle = '#ffe07d';
      ctx.fillRect(sx - 2, sy - 1, 2, 1);
      ctx.fillStyle = '#9cd0ff';
      ctx.fillRect(sx - 5, sy - 2, 2, 1);
      if (shooter.life <= 0) shooter = null;
    }

    const drawPyramid = (apexX, apexY, height) => {
      for (let row = 0; row < height; row++) {
        const halfW = row;
        for (let dx = -halfW; dx <= halfW; dx++) {
          const px = apexX + dx;
          const py = apexY + row;
          if (px < 0 || px >= w || py >= h) continue;
          ctx.fillStyle = dx > 0 ? '#1b1130' : dx === -halfW ? '#d96b66' : '#2d1a4a';
          ctx.fillRect(px, py, 1, 1);
        }
      }
    };
    drawPyramid(26, 152, 28);
    drawPyramid(116, 158, 22);

    for (let x = 0; x < w; x++) {
      const dune1 = Math.floor(172 + Math.sin(x * 0.04 + 0.5) * 8 + Math.sin(x * 0.085) * 3);
      const dune2 = Math.floor(194 + Math.sin(x * 0.055 + 2.3) * 9);
      const dune3 = Math.floor(216 + Math.sin(x * 0.045 + 4.1) * 7);

      for (let y = dune1; y < h; y++) {
        if (y >= dune3) {
          ctx.fillStyle = y === dune3 ? '#4f3373' : (x + y) % 2 === 0 ? '#130c21' : '#1a112b';
        } else if (y >= dune2) {
          ctx.fillStyle = y === dune2 ? '#804c8a' : (x + y) % 2 === 0 ? '#221538' : '#291a42';
        } else {
          ctx.fillStyle = y === dune1 ? '#cc6e78' : '#352052';
        }
        ctx.fillRect(x, y, 1, 1);
      }
    }

    for (const m of sandMotes) {
      m.x = (m.x + m.vx * dt) % w;
      const my = Math.round(m.y + Math.sin(t * 2 + m.phase) * 2.5);
      ctx.fillStyle = m.color;
      ctx.fillRect(Math.round(m.x), my, 1, 1);
    }
  }

  rafId = requestAnimationFrame(render);
  return () => cancelAnimationFrame(rafId);
}

export function startProceduralLogo(canvas) {
  if (!canvas) return () => {};
  const text = 'SANDTRIS';
  const charStep = 10;
  const w = text.length * charStep + 6;
  const h = 24;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const letterMasks = [];
  for (let i = 0; i < text.length; i++) {
    const glyph = FONT_3X5[text[i]];
    const colorEntry = SAND_COLORS[(i % 5) + 1];
    const pixels = [];
    const ox = 4 + i * charStep;
    const oy = 4;
    for (let gy = 0; gy < 5; gy++) {
      for (let gx = 0; gx < 3; gx++) {
        if (glyph[gy][gx] === '1') {
          for (let sy = 0; sy < 3; sy++) {
            for (let sx = 0; sx < 2; sx++) {
              pixels.push({
                x: ox + gx * 2 + sx + gx,
                y: oy + gy * 3 + sy,
                shade: (gx * 3 + gy * 5 + sx + sy) % 4,
              });
            }
          }
        }
      }
    }
    letterMasks.push({ colorEntry, pixels });
  }

  let rafId = 0;
  let last = 0;

  function render(time) {
    rafId = requestAnimationFrame(render);
    if (time - last < 80) return;
    last = time;
    const tick = Math.floor(time / 80);

    ctx.clearRect(0, 0, w, h);

    for (let idx = 0; idx < letterMasks.length; idx++) {
      const { colorEntry, pixels } = letterMasks[idx];
      const bob = Math.round(Math.sin(time * 0.0045 + idx * 0.72) * 1);

      ctx.fillStyle = '#090712';
      for (const p of pixels) {
        ctx.fillRect(p.x + 1, p.y + 2 + bob, 1, 1);
        ctx.fillRect(p.x, p.y + 2 + bob, 1, 1);
      }

      for (const p of pixels) {
        const shimmer = (p.shade + Math.floor((tick + p.y) / 3)) % 4;
        ctx.fillStyle = colorEntry.shades[shimmer];
        ctx.fillRect(p.x, p.y + bob, 1, 1);
      }
    }
  }

  rafId = requestAnimationFrame(render);
  return () => cancelAnimationFrame(rafId);
}
