import { SAND_COLORS } from './palette.js';
import { getSandShade } from './sandGraphics.js';
import { CELL_SIZE, GRID_H, GRID_W, POWER_MAX } from './sandEngine.js';

export const POWER_BLOCK_COUNT = 4;
export const POWER_BLOCK_CHARGE = POWER_MAX / POWER_BLOCK_COUNT;

export function getPowerBlockFill(progress, index) {
  const start = index * POWER_BLOCK_CHARGE;
  return Math.max(0, Math.min(1, (progress - start) / POWER_BLOCK_CHARGE));
}

// At an exact boundary, arrive at the block that was just completed rather
// than the next empty block.
export function getPowerBlockIndex(progress) {
  if (progress <= 0) return 0;
  return Math.max(
    0,
    Math.min(POWER_BLOCK_COUNT - 1, Math.ceil(progress / POWER_BLOCK_CHARGE) - 1),
  );
}

function clampProgress(progress) {
  return Number.isFinite(progress) ? Math.max(0, Math.min(POWER_MAX, progress)) : 0;
}

function colorInfo(color) {
  return SAND_COLORS[color] || SAND_COLORS[1];
}

/**
 * DOM/canvas presentation for the power meter. Charge events contain snapshots
 * of engine progress and landed cells; this class never changes power itself.
 */
export class HudEffects {
  constructor({ gameCanvas, meter }) {
    this.gameCanvas = gameCanvas;
    this.meter = meter;
    this.blocks = Array.from(meter.querySelectorAll('.power-block'));
    this.pending = [];
    this.activeFlight = null;
    // Each active flight owns one full-viewport canvas and one RAF loop.
    this.animations = new Set();
    this.particles = new Set();
    this.pulseTimers = new Map();
    this.generation = 0;
    this.displayedProgress = 0;
    this.observedProgress = 0;
    this.blockColors = new Array(POWER_BLOCK_COUNT).fill(1);
    this.motionQuery =
      typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    this.reducedMotion = Boolean(this.motionQuery?.matches);
    this.motionQuery?.addEventListener?.('change', (event) => {
      this.reducedMotion = event.matches;
      if (this.reducedMotion) this.flushPending();
    });
    this.resizeHandler = () => {
      // Viewport changes invalidate screen-space coordinates. Finish the
      // cosmetic queue immediately rather than leaving a stale flight behind.
      if (this.activeFlight || this.pending.length > 0) this.flushPending();
    };
    if (typeof window !== 'undefined') window.addEventListener?.('resize', this.resizeHandler);
    this.render();
  }

  get progress() {
    return this.displayedProgress;
  }

  render() {
    this.blocks.forEach((block, index) => {
      const fill = getPowerBlockFill(this.displayedProgress, index);
      const info = colorInfo(this.blockColors[index]);
      block.style.setProperty('--block-fill', `${fill * 100}%`);
      block.style.setProperty('--block-color', info.hex);
      block.classList.toggle('is-filled', fill >= 1);
      block.classList.toggle('is-partial', fill > 0 && fill < 1);
    });
  }

  sync(progress, color) {
    const actual = clampProgress(progress);
    // A decrease is a meter reset, not another charge. Cancel every flight
    // before rendering the new authoritative value.
    if (
      actual < this.observedProgress ||
      (actual === 0 && (this.observedProgress > 0 || this.displayedProgress > 0))
    ) {
      this.reset(actual, color);
      return;
    }
    this.observedProgress = actual;

    if (this.reducedMotion && (this.activeFlight || this.pending.length > 0)) {
      this.flushPending();
    }

    // This also covers deterministic/test mutations of engine fields. Normal
    // gameplay changes arrive through charge(), and stay queued until arrival.
    if (!this.activeFlight && this.pending.length === 0 && this.displayedProgress !== actual) {
      this.displayedProgress = actual;
      if (actual > 0) {
        const fallbackColor = color || this.blockColors[0] || 1;
        this.blockColors.fill(fallbackColor);
      }
      this.render();
    }
    this.processPending();
  }

  charge(event) {
    if (!event || !Number.isFinite(event.progress)) return;
    const snapshot = {
      ...event,
      progress: clampProgress(event.progress),
      cells: Array.isArray(event.cells)
        ? event.cells.map((cell) => ({ ...cell }))
        : [],
    };
    // Ignore stale non-charge events, but retain a target match at 100% so its
    // arrival can still provide the ready pulse.
    if (snapshot.source !== 'match' && snapshot.amount <= 0) return;
    this.observedProgress = Math.max(this.observedProgress, snapshot.progress);
    this.pending.push(snapshot);
    this.processPending();
  }

  reset(progress = 0, color = 0) {
    this.clearFlights();
    this.pending.length = 0;
    this.displayedProgress = clampProgress(progress);
    this.observedProgress = this.displayedProgress;
    this.blockColors.fill(color > 0 ? color : 1);
    for (const timer of this.pulseTimers.values()) clearTimeout(timer);
    this.pulseTimers.clear();
    for (const block of this.blocks) block.classList.remove('is-receiving');
    this.render();
  }

  processPending() {
    if (this.activeFlight) return;
    while (this.pending.length > 0) {
      const event = this.pending[0];
      if ((event.source === 'match' || event.source === 'bridge') && this.canFly(event)) {
        const flight = this.startFlight(event);
        if (flight) {
          this.activeFlight = flight;
          this.runFlight(flight);
          return;
        }
      }
      this.pending.shift();
      this.commit(event);
    }
  }

  commit(event) {
    const previous = this.displayedProgress;
    const next = clampProgress(event.progress);
    if (next < previous) return;
    const color = Number.isFinite(event.fillColor)
      ? event.fillColor
      : Number.isFinite(event.color)
        ? event.color
        : this.blockColors[0] || 1;

    // Recolor only blocks touched by this charge. A charge crossing a boundary
    // can touch two slots without recoloring an already completed slot.
    const first = Math.min(
      POWER_BLOCK_COUNT - 1,
      Math.floor(previous / POWER_BLOCK_CHARGE),
    );
    const last = getPowerBlockIndex(next);
    for (let index = first; index <= last; index += 1) {
      const start = index * POWER_BLOCK_CHARGE;
      const end = start + POWER_BLOCK_CHARGE;
      if (next > start && previous < end) this.blockColors[index] = color;
    }
    this.displayedProgress = next;
    this.render();

    if (next >= POWER_MAX) {
      this.pulseAll();
    } else if (next > previous) {
      const pulseFirst = Math.min(
        POWER_BLOCK_COUNT - 1,
        Math.floor(previous / POWER_BLOCK_CHARGE),
      );
      for (let index = pulseFirst; index <= last; index += 1) this.pulseBlock(index);
    }
  }

  flushPending() {
    this.clearFlights();
    while (this.pending.length > 0) this.commit(this.pending.shift());
  }

  clearFlights() {
    this.generation += 1;
    for (const flight of [...this.animations]) {
      try {
        flight.cancel();
      } catch {
        // A finished RAF may already have been cancelled by the browser.
      }
    }
    this.animations.clear();
    for (const canvas of this.particles) canvas.remove();
    this.particles.clear();
    this.activeFlight = null;
  }

  canFly(event) {
    return (
      !this.reducedMotion &&
      typeof document !== 'undefined' &&
      Boolean(document.body) &&
      typeof window !== 'undefined' &&
      typeof window.requestAnimationFrame === 'function' &&
      typeof window.cancelAnimationFrame === 'function' &&
      Boolean(this.gameCanvas) &&
      Number.isFinite(event.x) &&
      Number.isFinite(event.y) &&
      event.progress > 0 &&
      this.particles.size === 0
    );
  }

  flightCells(event) {
    if (Array.isArray(event.cells) && event.cells.length > 0) {
      return event.cells.filter(
        (cell) =>
          Number.isFinite(cell.x) &&
          Number.isFinite(cell.y) &&
          cell.x >= 0 &&
          cell.x < GRID_W &&
          cell.y >= 0 &&
          cell.y < GRID_H,
      );
    }
    // Older/direct charge callers do not have cell metadata. A single textured
    // cell keeps their cosmetic fallback useful without inventing power.
    const x = Math.max(
      0,
      Math.min(GRID_W - CELL_SIZE, Math.floor(event.x / CELL_SIZE) * CELL_SIZE),
    );
    const y = Math.max(
      0,
      Math.min(GRID_H - CELL_SIZE, Math.floor(event.y / CELL_SIZE) * CELL_SIZE),
    );
    return [{ x, y, bx: 0, by: 0, seed: 0 }];
  }

  startFlight(event) {
    const rect = this.gameCanvas.getBoundingClientRect();
    const block = this.blocks[getPowerBlockIndex(event.progress)];
    if (!block || rect.width <= 0 || rect.height <= 0) return null;
    const target = block.getBoundingClientRect();
    if (target.width <= 0 || target.height <= 0) return null;

    const cells = this.flightCells(event);
    const grains = [];
    const grainW = rect.width / GRID_W;
    const grainH = rect.height / GRID_H;
    let index = 0;

    const addGrain = (x, y, shade, color) => {
      if (x < 0 || x >= GRID_W || y < 0 || y >= GRID_H) return;
      const sx = rect.left + (x / GRID_W) * rect.width;
      const sy = rect.top + (y / GRID_H) * rect.height;
      const tx = target.left + target.width * (0.2 + 0.6 * (((index * 37) % 101) / 100));
      const ty = target.top + target.height * (0.2 + 0.6 * (((index * 61) % 101) / 100));
      grains.push({
        sx,
        sy,
        tx,
        ty,
        controlX: (sx + tx) / 2 + ((index % 5) - 2) * 4,
        controlY: Math.min(sy, ty) - 18 - (index % 4) * 5,
        color: Number.isFinite(color) ? color : event.color || 1,
        shade: Number.isFinite(shade)
          ? Math.max(0, Math.min(3, Math.floor(shade)))
          : 0,
        delay: (index % 16) * 4 + Math.floor(index / 16) * 2,
        duration: 300 + (index % 7) * 18,
        sizeX: grainW,
        sizeY: grainH,
        index,
      });
      index += 1;
    };

    for (const cell of cells) {
      const color = Number.isFinite(cell.color) ? cell.color : event.color || 1;
      if (cell.grain) {
        // Bridge cells are individual settled grains, not 8x8 piece blocks.
        const shade = Number.isFinite(cell.shade)
          ? cell.shade
          : getSandShade(cell.x, cell.y, 0, 0, 0, CELL_SIZE);
        addGrain(cell.x, cell.y, shade, color);
        continue;
      }
      for (let gy = 0; gy < CELL_SIZE; gy++) {
        for (let gx = 0; gx < CELL_SIZE; gx++) {
          const x = cell.x + gx;
          const y = cell.y + gy;
          const shade = getSandShade(
            cell.bx || 0,
            cell.by || 0,
            gx,
            gy,
            cell.seed || 0,
            CELL_SIZE,
          );
          addGrain(x, y, shade, color);
        }
      }
    }
    if (grains.length === 0) return null;

    let canvas;
    let flight;
    try {
      canvas = document.createElement('canvas');
      canvas.className = 'hud-flight-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      const width = Math.max(1, window.innerWidth);
      const height = Math.max(1, window.innerHeight);
      const dpr = Math.min(2, Math.max(1, window.devicePixelRatio || 1));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.imageSmoothingEnabled = false;
      document.body.appendChild(canvas);

      let duration = 0;
      for (const grain of grains) duration = Math.max(duration, grain.delay + grain.duration);
      flight = {
        event,
        generation: this.generation,
        canvas,
        ctx,
        dpr,
        grains,
        duration: duration + 60,
        startedAt: 0,
        raf: 0,
        finished: false,
        cancel: () => {
          if (flight.raf) window.cancelAnimationFrame(flight.raf);
        },
      };
      this.animations.add(flight);
      this.particles.add(canvas);
      return flight;
    } catch {
      if (flight) flight.cancel();
      canvas?.remove();
      if (flight) this.animations.delete(flight);
      if (canvas) this.particles.delete(canvas);
      return null;
    }
  }

  runFlight(flight) {
    flight.startedAt = window.performance.now();
    this.drawFlight(flight, 0);
    const tick = (now) => {
      if (
        flight.finished ||
        flight.generation !== this.generation ||
        this.activeFlight !== flight
      ) {
        return;
      }
      const elapsed = now - flight.startedAt;
      this.drawFlight(flight, elapsed);
      if (elapsed >= flight.duration) this.finishFlight(flight);
      else flight.raf = window.requestAnimationFrame(tick);
    };
    flight.raf = window.requestAnimationFrame(tick);
  }

  drawFlight(flight, elapsed) {
    const { ctx, canvas, dpr } = flight;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    for (const grain of flight.grains) {
      const info = colorInfo(grain.color || flight.event.color);
      const t = Math.max(0, Math.min(1, (elapsed - grain.delay) / grain.duration));
      if (t >= 1) continue;
      const eased = t * t * (3 - 2 * t);
      const oneMinus = 1 - eased;
      const x =
        oneMinus * oneMinus * grain.sx +
        2 * oneMinus * eased * grain.controlX +
        eased * eased * grain.tx;
      const y =
        oneMinus * oneMinus * grain.sy +
        2 * oneMinus * eased * grain.controlY +
        eased * eased * grain.ty;
      const scale = 1 - eased * 0.45;
      ctx.globalAlpha = eased > 0.85 ? (1 - eased) / 0.15 : 1;
      const sparkle =
        flight.event.source === 'match' && grain.index % 31 === 0 && eased < 0.2;
      ctx.fillStyle = sparkle ? '#ffffff' : info.shades[grain.shade];
      ctx.fillRect(x, y, Math.max(1, grain.sizeX * scale), Math.max(1, grain.sizeY * scale));
    }
    ctx.restore();
  }

  finishFlight(flight) {
    if (
      flight.finished ||
      flight.generation !== this.generation ||
      this.activeFlight !== flight
    ) {
      return;
    }
    flight.finished = true;
    if (flight.raf) window.cancelAnimationFrame(flight.raf);
    this.animations.delete(flight);
    flight.canvas.remove();
    this.particles.delete(flight.canvas);
    this.activeFlight = null;
    const index = this.pending.indexOf(flight.event);
    if (index >= 0) this.pending.splice(index, 1);
    this.commit(flight.event);
    this.processPending();
  }

  pulseBlock(index) {
    const block = this.blocks[index];
    if (!block) return;
    block.classList.remove('is-receiving');
    // Restart the pixel flash even when charges arrive in quick succession.
    void block.offsetWidth;
    block.classList.add('is-receiving');
    clearTimeout(this.pulseTimers.get(index));
    this.pulseTimers.set(
      index,
      setTimeout(() => {
        block.classList.remove('is-receiving');
        this.pulseTimers.delete(index);
      }, 280),
    );
  }

  pulseAll() {
    for (let index = 0; index < this.blocks.length; index += 1) this.pulseBlock(index);
  }

  toViewport(x, y) {
    if (!this.gameCanvas) return null;
    const rect = this.gameCanvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: rect.left + (x / GRID_W) * rect.width,
      y: rect.top + (y / GRID_H) * rect.height,
    };
  }
}
