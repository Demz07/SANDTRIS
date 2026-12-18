import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculatePlayfieldSize } from '../src/layout.js';
import { GRID_H, GRID_W } from '../src/sandEngine.js';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const js = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');

const FRAME_BORDER = 16;

const clamp = (min, value, max) => Math.min(max, Math.max(min, value));

// Mirrors the CSS tokens + the resizePlayfield() math so the invariant
// "the well never overlaps its gutter" is checked without a browser.
// shellMax models the 460px cabinet cap that kicks in at >=640px wide.
function layout({
  vw,
  vh,
  hudH = 80,
  ctrlH = 86,
  shortScreen = false,
  shellMax = Infinity,
  touch = true,
  noGutter = false,
}) {
  const gutterX = noGutter ? 0 : touch ? (shortScreen ? 10 : clamp(12, vw * 0.036, 16)) : 10;
  const gutterY = noGutter ? 0 : touch ? (shortScreen ? 4 : clamp(4, vh * 0.01, 8)) : 6;
  const shellPadX = shortScreen ? 6 : 8;
  const shellPadTop = shortScreen ? 4 : 6;
  const shellPadBottom = shortScreen ? 4 : 8;
  const gap = shortScreen ? 4 : 6;

  const stageW = Math.min(vw, shellMax) - shellPadX * 2;
  const stageH = vh - shellPadTop - shellPadBottom - hudH - ctrlH - gap * 2;
  const contentW = stageW - gutterX * 2;
  const contentH = stageH - gutterY * 2;

  const size = calculatePlayfieldSize({
    contentWidth: contentW,
    contentHeight: contentH,
    frameWidth: FRAME_BORDER,
    frameHeight: FRAME_BORDER,
    gridWidth: GRID_W,
    gridHeight: GRID_H,
    scale: vw < 640 ? 0.88 : 1,
  });
  const canvasW = size.width;
  const canvasH = size.height;

  return {
    gutterX,
    gutterY,
    canvasW,
    canvasH,
    wellW: canvasW + FRAME_BORDER,
    wellH: canvasH + FRAME_BORDER,
    contentW,
    contentH,
    screenGapEachSide: (vw - (canvasW + FRAME_BORDER)) / 2,
  };
}

test('stage exposes a responsive gutter token pair', () => {
  assert.match(css, /--stage-gutter-x:\s*clamp\(/);
  assert.match(css, /--stage-gutter-y:\s*clamp\(/);
});

test('the well stage is inset by the gutter so the backdrop stays visible', () => {
  const stageRule = css.match(/\.stage-wrap\s*\{[^}]*\}/)?.[0] ?? '';
  assert.ok(stageRule, '.stage-wrap rule exists');
  assert.match(stageRule, /padding:\s*var\(--stage-gutter-y\)\s+var\(--stage-gutter-x\)/);
});

// Returns the body of the first media query that matches the given prelude.
function mediaBlock(prelude) {
  const idx = css.indexOf(prelude);
  if (idx === -1) return '';
  const open = css.indexOf('{', idx);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}') {
      depth--;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return '';
}

test('the gutter is kept on tablets and trimmed on mouse driven desktops', () => {
  // The plain wide-screen breakpoint must NOT switch the gutter off,
  // otherwise tablets (>=640px) would lose the margin.
  const wide = mediaBlock('@media (min-width: 640px)');
  assert.ok(wide, 'the >=640px breakpoint exists');
  assert.ok(
    !/--stage-gutter-x:\s*0px/.test(wide),
    'the >=640px breakpoint keeps the gutter (tablets included)'
  );

  // Mouse driven desktops keep a slim margin - smaller than touch, never zero.
  const desktop = mediaBlock(
    '@media (min-width: 640px) and (hover: hover) and (pointer: fine)'
  );
  assert.ok(desktop, 'the fine pointer desktop breakpoint exists');
  const x = desktop.match(/--stage-gutter-x:\s*(\d+)px/)?.[1];
  const y = desktop.match(/--stage-gutter-y:\s*(\d+)px/)?.[1];
  assert.ok(x, 'desktop sets a horizontal gutter');
  assert.ok(y, 'desktop sets a vertical gutter');
  assert.ok(Number(x) > 0 && Number(x) < 12, `desktop gutter ${x}px is slim but visible`);
  assert.ok(Number(y) > 0 && Number(y) < 8, `desktop gutter ${y}px is slim but visible`);
});

test('playfield sizing uses the stage content box, not the border box', () => {
  const resize = js.slice(js.indexOf('function resizePlayfield()'));
  assert.match(resize, /paddingLeft/);
  assert.match(resize, /paddingRight/);
  assert.match(resize, /clientWidth/);
  assert.match(resize, /clientHeight/);
  assert.ok(!/getBoundingClientRect\(\)/.test(resize), 'no border-box measurement');
});

test('the well fits inside the gutter on common phone sizes', () => {
  for (const device of [
    { name: 'iPhone 13', vw: 390, vh: 844 },
    { name: 'iPhone SE', vw: 375, vh: 667, shortScreen: true },
    { name: 'Android', vw: 360, vh: 800 },
    { name: 'Pixel 7', vw: 412, vh: 915 },
  ]) {
    const l = layout(device);
    assert.ok(
      l.wellW <= l.contentW,
      `${device.name}: well ${l.wellW}px fits content box ${l.contentW}px`
    );
    assert.ok(
      l.wellH <= l.contentH,
      `${device.name}: well ${l.wellH}px fits content box ${l.contentH}px`
    );
    assert.ok(
      l.screenGapEachSide >= 18,
      `${device.name}: background gap of ${l.screenGapEachSide}px per side`
    );
    assert.ok(l.canvasW > 0 && l.canvasH > 0, `${device.name}: canvas has a size`);
  }
});

test('tablets keep the wider gutter while desktops keep a slim one', () => {
  const tablet = layout({ vw: 820, vh: 1180, shellMax: 460, touch: true });
  assert.ok(tablet.gutterX >= 12, `tablet gutter ${tablet.gutterX}px`);
  assert.ok(
    tablet.wellW <= tablet.contentW,
    `tablet: well ${tablet.wellW}px fits content box ${tablet.contentW}px`
  );
  assert.ok(tablet.canvasW >= 380, `tablet board stays large: ${tablet.canvasW}px`);

  // Desktop: slim margin, board still the largest of the three.
  const desktop = layout({ vw: 1440, vh: 1200, shellMax: 460, touch: false });
  assert.equal(desktop.gutterX, 10, 'desktop keeps a slim 10px margin');
  assert.equal(desktop.gutterY, 6, 'desktop keeps a slim 6px vertical margin');
  assert.ok(
    desktop.wellW <= desktop.contentW,
    `desktop: well ${desktop.wellW}px fits content box ${desktop.contentW}px`
  );
  assert.ok(
    desktop.canvasW > tablet.canvasW,
    `desktop board (${desktop.canvasW}px) is bigger than the tablet board (${tablet.canvasW}px)`
  );
});

test('the desktop margin only shrinks the board a little', () => {
  const viewport = { vw: 1440, vh: 1200, shellMax: 460 };
  const withGutter = layout({ ...viewport, touch: false });
  const withoutGutter = layout({ ...viewport, touch: false, noGutter: true });
  const shrink = 1 - withGutter.canvasW / withoutGutter.canvasW;
  assert.ok(
    shrink > 0 && shrink < 0.08,
    `desktop board shrinks ${(shrink * 100).toFixed(1)}% with the margin`
  );
});
