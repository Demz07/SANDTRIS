import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../styles.css', import.meta.url), 'utf8');
const pixelUi = readFileSync(new URL('../src/pixelUI.js', import.meta.url), 'utf8');

const luminance = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const panelFill = (token) => {
  const block = pixelUi.split(`'${token}'`)[1]?.split('}),')[0] ?? '';
  return block.match(/fill:\s*'(#[0-9a-fA-F]{6})'/)?.[1] ?? null;
};

test('a brighter HUD panel token exists next to the dark one', () => {
  assert.ok(pixelUi.includes("'--px-panel-hud'"), '--px-panel-hud is generated');

  const hud = panelFill('--px-panel-hud');
  const dark = panelFill('--px-panel-dark');
  assert.ok(hud, 'HUD panel has a fill colour');
  assert.ok(dark, 'dark panel has a fill colour');
  assert.ok(
    luminance(hud) > luminance(dark),
    `HUD panel (${hud}) is brighter than the dark panel (${dark})`
  );
});

test('the HUD bays use the brighter panel', () => {
  assert.match(
    css,
    /\.hud \.mini-slot,\s*\.hud \.stats-panel\s*\{[^}]*var\(--px-panel-hud/
  );
});

test('the HUD panel is lifted off the backdrop with a soft halo', () => {
  const hudRule = css.match(/\.hud\s*\{[^}]*\}/)?.[0] ?? '';
  assert.ok(hudRule, '.hud rule exists');
  assert.match(hudRule, /box-shadow:\s*[^;]*drop-shadow|box-shadow:\s*[^;]*rgba\(/);
});

test('HUD micro labels are brighter than the muted default', () => {
  for (const selector of ['.slot-label', '.stat-key']) {
    const rule = css.match(new RegExp(`${selector.replace('.', '\\.')}\\s*\\{[^}]*\\}`))?.[0] ?? '';
    assert.ok(rule, `${selector} rule exists`);
    const color = rule.match(/color:\s*(#[0-9a-fA-F]{6})/)?.[1];
    assert.ok(color, `${selector} has a hex colour`);
    assert.ok(
      luminance(color) > luminance('#a69cc9'),
      `${selector} (${color}) is brighter than the muted default (#a69cc9)`
    );
  }
});
