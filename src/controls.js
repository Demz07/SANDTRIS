import { GRID_W } from './sandEngine.js';

export class InputController {
  constructor({ engine, canvas, buttons, onUnlockAudio, onPauseToggle, onMuteToggle, onMusicToggle, isPlaying }) {
    this.engine = engine;
    this.canvas = canvas;
    this.buttons = buttons;
    this.onUnlockAudio = onUnlockAudio;
    this.onPauseToggle = onPauseToggle;
    this.onMuteToggle = onMuteToggle;
    this.onMusicToggle = onMusicToggle;
    this.isPlaying = isPlaying;

    this.repeatTimers = new Map();
    this.keyHeld = new Set();

    this._bindButtons();
    this._bindCanvasGestures();
    this._bindKeyboard();
  }

  _startRepeat(id, fn, das = 145, arr = 42) {
    this._stopRepeat(id);
    fn();
    const timeout = setTimeout(() => {
      const interval = setInterval(() => {
        if (this.isPlaying()) fn();
      }, arr);
      this.repeatTimers.set(id, { interval });
    }, das);
    this.repeatTimers.set(id, { timeout });
  }

  _stopRepeat(id) {
    const entry = this.repeatTimers.get(id);
    if (!entry) return;
    if (entry.timeout) clearTimeout(entry.timeout);
    if (entry.interval) clearInterval(entry.interval);
    this.repeatTimers.delete(id);
  }

  stopAll() {
    for (const id of Array.from(this.repeatTimers.keys())) {
      this._stopRepeat(id);
    }
    this.engine.setSoftDrop(false);
    this.keyHeld.clear();
  }

  _wirePressButton(el, { onDown, onUp, repeatId, repeatFn }) {
    if (!el) return;
    let activePointerId = null;

    const release = (e) => {
      // Capture loss is often followed by pointerup; only the initiating
      // pointer may release the action, and it may do so just once.
      if (activePointerId === null || e.pointerId !== activePointerId) return;
      activePointerId = null;
      el.classList.remove('is-pressed');
      if (repeatId) this._stopRepeat(repeatId);
      if (onUp) onUp(e);
    };

    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onUnlockAudio?.();
      if (!this.isPlaying() || activePointerId !== null) return;
      activePointerId = e.pointerId;
      el.classList.add('is-pressed');
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture unavailable
      }
      if (repeatId && repeatFn) {
        this._startRepeat(repeatId, repeatFn);
      } else if (onDown) {
        onDown(e);
      }
    });

    // Native keyboard and assistive-technology activation has no pointerdown.
    el.addEventListener('click', (e) => {
      if (e.detail !== 0 || !this.isPlaying()) return;
      this.onUnlockAudio?.();
      if (repeatFn) repeatFn();
      else if (onDown) {
        onDown(e);
        if (onUp) onUp(e);
      }
    });

    el.addEventListener('pointerup', release);
    el.addEventListener('pointercancel', release);
    el.addEventListener('lostpointercapture', release);
  }

  _bindButtons() {
    const b = this.buttons;
    this._wirePressButton(b.left, {
      repeatId: 'btn-left',
      repeatFn: () => this.engine.move(-1),
    });
    this._wirePressButton(b.right, {
      repeatId: 'btn-right',
      repeatFn: () => this.engine.move(1),
    });
    this._wirePressButton(b.rotate, {
      onDown: () => this.engine.rotate(true),
    });
    this._wirePressButton(b.softDrop, {
      onDown: () => this.engine.setSoftDrop(true),
      onUp: () => this.engine.setSoftDrop(false),
    });
    this._wirePressButton(b.hardDrop, {
      onDown: () => this.engine.hardDrop(),
    });
    this._wirePressButton(b.hold, {
      onDown: () => this.engine.hold(),
    });
  }

  _bindCanvasGestures() {
    if (!this.canvas) return;
    let activeId = null;
    let startX = 0;
    let startY = 0;
    let startTime = 0;
    let pieceStartX = 0;
    let movedHorizontally = false;
    let didHardDrop = false;

    this.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.onUnlockAudio?.();
      if (!this.isPlaying() || !this.engine.activePiece || activeId !== null) return;

      activeId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      startTime = performance.now();
      pieceStartX = this.engine.activePiece.x;
      movedHorizontally = false;
      didHardDrop = false;

      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== activeId || !this.isPlaying() || didHardDrop) return;
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 0) return;

      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const gridDx = (dx / rect.width) * GRID_W;

      if (Math.abs(dx) > 10) {
        movedHorizontally = true;
        this.engine.moveToTargetX(pieceStartX + gridDx);
      }

      if (dy > 26 && Math.abs(dy) > Math.abs(dx) * 1.15) {
        this.engine.setSoftDrop(true);
      } else {
        this.engine.setSoftDrop(false);
      }
    });

    const endGesture = (e) => {
      if (e.pointerId !== activeId) return;
      const elapsed = performance.now() - startTime;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const dist = Math.hypot(dx, dy);

      this.engine.setSoftDrop(false);

      if (this.isPlaying() && !didHardDrop) {
        // Quick downward flick -> Hard Drop
        if (dy > 48 && Math.abs(dy) > Math.abs(dx) * 1.4 && elapsed < 260) {
          this.engine.hardDrop();
          didHardDrop = true;
        } else if (!movedHorizontally && dist < 14 && elapsed < 240) {
          // Crisp tap -> Rotate
          this.engine.rotate(true);
        }
      }

      activeId = null;
    };

    this.canvas.addEventListener('pointerup', endGesture);
    const cancelGesture = (e) => {
      if (e.pointerId !== activeId) return;
      this.engine.setSoftDrop(false);
      activeId = null;
    };
    this.canvas.addEventListener('pointercancel', cancelGesture);
    this.canvas.addEventListener('lostpointercapture', cancelGesture);
  }

  _bindKeyboard() {
    window.addEventListener('keydown', (e) => {
      const code = e.code;
      const target = e.target;
      // Let form controls and focused buttons retain their native keyboard behavior.
      if (target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName || '') ||
          (target?.closest?.('button') && (code === 'Space' || code === 'Enter'))) return;
      if (
        [
          'ArrowLeft',
          'ArrowRight',
          'ArrowDown',
          'ArrowUp',
          'Space',
        ].includes(code)
      ) {
        e.preventDefault();
      }

      this.onUnlockAudio?.();

      if (e.repeat && ['KeyP', 'Escape', 'KeyM', 'KeyB'].includes(code)) return;
      if (code === 'KeyP' || code === 'Escape') {
        this.onPauseToggle?.();
        return;
      }
      if (code === 'KeyM') {
        this.onMuteToggle?.();
        return;
      }
      if (code === 'KeyB') {
        this.onMusicToggle?.();
        return;
      }

      if (!this.isPlaying()) return;
      if (this.keyHeld.has(code)) return;
      this.keyHeld.add(code);

      if (code === 'ArrowLeft' || code === 'KeyA') {
        this._startRepeat('key-left', () => this.engine.move(-1));
      } else if (code === 'ArrowRight' || code === 'KeyD') {
        this._startRepeat('key-right', () => this.engine.move(1));
      } else if (code === 'ArrowDown' || code === 'KeyS') {
        this.engine.setSoftDrop(true);
      } else if (code === 'ArrowUp' || code === 'KeyW' || code === 'KeyX') {
        this.engine.rotate(true);
      } else if (code === 'KeyZ') {
        this.engine.rotate(false);
      } else if (code === 'Space') {
        this.engine.hardDrop();
      } else if (code === 'KeyC' || code === 'ShiftLeft' || code === 'ShiftRight') {
        this.engine.hold();
      }
    });

    window.addEventListener('keyup', (e) => {
      const code = e.code;
      this.keyHeld.delete(code);
      if (code === 'ArrowLeft' || code === 'KeyA') {
        this._stopRepeat('key-left');
      } else if (code === 'ArrowRight' || code === 'KeyD') {
        this._stopRepeat('key-right');
      } else if (code === 'ArrowDown' || code === 'KeyS') {
        this.engine.setSoftDrop(false);
      }
    });

    window.addEventListener('blur', () => this.stopAll());
  }
}
