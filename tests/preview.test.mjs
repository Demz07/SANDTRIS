import test from 'node:test';
import assert from 'node:assert/strict';
import { renderMiniPiece } from '../src/renderer.js';
import { SAND_COLORS } from '../src/palette.js';

function previewCanvas() {
  const pixels = [];
  const stack = [];
  const ctx = {
    fillStyle: '',
    globalAlpha: 1,
    imageSmoothingEnabled: true,
    save() {
      stack.push({ fillStyle: this.fillStyle, globalAlpha: this.globalAlpha });
    },
    restore() {
      const state = stack.pop();
      if (state) {
        this.fillStyle = state.fillStyle;
        this.globalAlpha = state.globalAlpha;
      }
    },
    clearRect() {
      pixels.length = 0;
    },
    fillRect(x, y, width, height) {
      pixels.push({ x, y, width, height, color: this.fillStyle, alpha: this.globalAlpha });
    },
  };
  return {
    canvas: { width: 0, height: 0, getContext: () => ctx },
    pixels,
  };
}

test('mini previews use full-strength in-game grains instead of pale glow fills', () => {
  const { canvas, pixels } = previewCanvas();
  const spec = {
    shapeKey: 'O',
    color: 1,
    seed: 7,
    matrix: [[1, 1], [1, 1]],
  };
  renderMiniPiece(canvas, spec, true, true);

  assert.equal(canvas.width, 32);
  assert.equal(canvas.height, 32);
  const grains = pixels.filter((pixel) => pixel.width === 1 && pixel.height === 1);
  assert.equal(grains.length, 4 * 8 * 8);
  const shades = new Set(SAND_COLORS[1].shades);
  assert.ok(grains.every((pixel) => shades.has(pixel.color)));
  assert.ok(grains.every((pixel) => pixel.alpha === 1));
  assert.ok(!grains.some((pixel) => pixel.color === SAND_COLORS[1].glow));
});
