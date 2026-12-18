import { SAND_COLORS } from './palette.js';
import { GRID_H, GRID_W, POWER_MAX } from './sandEngine.js';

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
 * DOM-only presentation for the power meter. Charge events contain snapshots
 * of engine progress; this class never adds or removes power itself.
 */
export class HudEffects {
  constructor({ gameCanvas, meter }) {
    this.gameCanvas = gameCanvas;
    this.meter = meter;
    this.blocks = Array.from(meter.querySelectorAll('.power-block'));
    this.pending = [];
    this.activeFlight = null;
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
    const snapshot = { ...event, progress: clampProgress(event.progress) };
    // Ignore stale non-match events, but retain a target match at 100% so its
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
      if (event.source === 'match' && this.canFly(event)) {
        const flight = this.startFlight(event);
        if (flight) {
          this.activeFlight = flight;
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
    const color = Number.isFinite(event.color) ? event.color : this.blockColors[0] || 1;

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
    for (const animation of [...this.animations]) {
      try {
        animation.cancel();
      } catch {
        // An already-finished animation may not be cancellable.
      }
    }
    this.animations.clear();
    for (const particle of this.particles) particle.remove();
    this.particles.clear();
    this.activeFlight = null;
  }

  canFly(event) {
    return (
      !this.reducedMotion &&
      typeof document !== 'undefined' &&
      Boolean(document.body) &&
      Boolean(this.gameCanvas) &&
      typeof Element !== 'undefined' &&
      typeof Element.prototype.animate === 'function' &&
      Number.isFinite(event.x) &&
      Number.isFinite(event.y) &&
      event.progress > 0 &&
      this.particles.size < 48
    );
  }

  startFlight(event) {
    const source = this.toViewport(event.x, event.y);
    const block = this.blocks[getPowerBlockIndex(event.progress)];
    if (!source || !block) return null;
    const target = block.getBoundingClientRect();
    if (target.width <= 0 || target.height <= 0) return null;

    const info = colorInfo(event.color);
    const count = 6;
    const flight = {
      event,
      generation: this.generation,
      animations: [],
      particles: [],
      finished: false,
    };

    try {
      for (let index = 0; index < count; index += 1) {
        const particle = document.createElement('span');
        particle.className = 'hud-particle';
        particle.setAttribute('aria-hidden', 'true');
        particle.style.left = `${source.x}px`;
        particle.style.top = `${source.y}px`;
        particle.style.width = `${index % 2 === 0 ? 4 : 3}px`;
        particle.style.height = `${index % 2 === 0 ? 4 : 3}px`;
        particle.style.background =
          index % 4 === 0 ? '#ffffff' : index % 3 === 0 ? info.glow : info.hex;
        document.body.appendChild(particle);
        flight.particles.push(particle);
        this.particles.add(particle);

        const endX = target.left + target.width / 2 + (index - (count - 1) / 2) * 2;
        const endY = target.top + target.height / 2;
        const controlX =
          (source.x + endX) / 2 + (index % 2 === 0 ? -1 : 1) * (14 + (index % 3) * 4);
        const controlY = Math.min(source.y, endY) - 24 - (index % 3) * 7;
        const frames = [0, 0.25, 0.5, 0.75, 1].map((t) => {
          const oneMinus = 1 - t;
          const x =
            oneMinus * oneMinus * source.x +
            2 * oneMinus * t * controlX +
            t * t * endX;
          const y =
            oneMinus * oneMinus * source.y +
            2 * oneMinus * t * controlY +
            t * t * endY;
          return {
            transform: `translate(${x - source.x}px, ${y - source.y}px) scale(${1 - t * 0.65})`,
            opacity: t === 1 ? 0 : 1,
          };
        });
        const animation = particle.animate(frames, {
          duration: 280 + index * 24,
          delay: index * 32,
          easing: 'linear',
          fill: 'forwards',
        });
        flight.animations.push(animation);
        this.animations.add(animation);
        const cleanup = () => {
          particle.remove();
          this.particles.delete(particle);
          this.animations.delete(animation);
        };
        animation.onfinish = () => {
          cleanup();
          if (index === count - 1) this.finishFlight(flight);
        };
        animation.oncancel = cleanup;
      }
      return flight;
    } catch {
      for (const animation of flight.animations) {
        try {
          animation.cancel();
        } catch {
          // Ignore cleanup failures during a unsupported Web Animations API.
        }
      }
      for (const particle of flight.particles) particle.remove();
      for (const animation of flight.animations) this.animations.delete(animation);
      for (const particle of flight.particles) this.particles.delete(particle);
      return null;
    }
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
    for (const animation of flight.animations) this.animations.delete(animation);
    for (const particle of flight.particles) {
      particle.remove();
      this.particles.delete(particle);
    }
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
