import { SAND_COLORS } from './palette.js';

// Share the board's grain shading without changing the existing falling-piece
// look. Settled sand and the cosmetic landed flight use the default variant.
export function getSandShade(bx, by, gx, gy, seed, cellSize = 8, falling = false) {
  const hash = ((bx * 37 + by * 73 + gx * 17 + gy * 31 + seed) * 2654435761) >>> 24;
  if (falling) {
    if (gx === 0 || gy === 0) return 0;
    if (gx === cellSize - 1 || gy === cellSize - 1) return 3;
    return hash & 3;
  }
  if (gx === 0 || gy === 0) return hash % 2;
  if (gx === cellSize - 1 || gy === cellSize - 1) return 2 + (hash % 2);
  return hash % 4;
}

/**
 * Draw logical sand cells into a canvas context. Cell x/y values are logical
 * pixels; scale is used by previews while the board uses its own pixel buffer.
 */
export function drawSandCells(
  ctx,
  cells,
  { cellSize = 8, scale = 1, offsetX = 0, offsetY = 0, color = 1, falling = false } = {},
) {
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  for (const cell of cells) {
    const info = SAND_COLORS[cell.color || color];
    if (!info) continue;
    const bx = cell.bx || 0;
    const by = cell.by || 0;
    const seed = cell.seed || 0;
    for (let gy = 0; gy < cellSize; gy++) {
      for (let gx = 0; gx < cellSize; gx++) {
        const shade = getSandShade(bx, by, gx, gy, seed, cellSize, falling);
        ctx.fillStyle = info.shades[shade];
        ctx.fillRect(
          offsetX + (cell.x + gx) * scale,
          offsetY + (cell.y + gy) * scale,
          scale,
          scale,
        );
      }
    }
  }
  ctx.restore();
}
