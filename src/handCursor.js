export const HOTSPOT_X = 14;
export const HOTSPOT_Y = 2;

// Procedural 16×16 pixel art supplied for the hand cursor.
const HAND_MASKS = {
  idle: [
    '......###.......', '.....#wh#.......', '.....#hh#.......', '.....#hh#.......',
    '.....#hh####....', '.....#hh#hh##...', '.....#hh#dh#h#..', '...###hhdhhdhh#.',
    '..#wh#hhhhdhhh#.', '..#hhdhhhhhhhh#.', '...#hhhhhhhhhh#.', '...#hhhhhhhhh#..',
    '....#hhhhddhh#..', '.....#hhhhhh#...', '.....#sssszs#...', '.....########...',
  ],
  hover: [
    '......###.......', '.....#ww#.......', '.....#wh#.......', '.....#wh#.......',
    '.....#hh####....', '.....#hh#wh##...', '.....#hh#hh#w#..', '..####hhdhhdhh#.',
    '.#wh#hhhhhdhhh#.', '.#hhdhhhhhhhhh#.', '..#hhhhhhhhhhh#.', '...#hhhhhhhhh#..',
    '....#hhhhddhh#..', '.....#hhhhhh#...', '.....#sssszs#...', '.....########...',
  ],
  tap1: [
    '................', '......###.......', '.....#wh##......', '.....#hhh#......',
    '.....#hh####....', '.....#hh#dh##...', '.....#hhdhh#h#..', '...###hhdhhdhh#.',
    '..#hh#hhhhdhhh#.', '..#hhdhhhhhhhh#.', '...#hhhhhhhhhh#.', '...#hhhhhhddhh#.',
    '....#hhhhddhh#..', '.....#hhhhhh#...', '.....#sssszs#...', '.....########...',
  ],
  tap2: [
    '................', '................', '......###.......', '.....#wh###.....',
    '.....#hhhd#.....', '.....#hhd####...', '.....#hh#dh#h#..', '...###hhdhhdhh#.',
    '..#hh#hhhhdhhh#.', '..#hhdhhhhdhhh#.', '...#hhhhhhhhhh#.', '...#hhhhhhddhh#.',
    '....#hhhhddhh#..', '.....#hhhhhh#...', '.....#sssszs#...', '.....########...',
  ],
  tap3: [
    '................', '................', '......####......', '.....#whdd#.....',
    '.....#hhhh###...', '.....#hhdhh#h#..', '...###hhdhhdhh#.', '..#hh#hhdhhdhh#.',
    '..#hhdhhhhdhhh#.', '...#hhhhhhhhhh#.', '...#hhhhhhddhh#.', '....#hhhhddhh#..',
    '.....#hhhhhh#...', '.....#hhhhhh#...', '.....#sssszs#...', '.....########...',
  ],
  grab1: [
    '................', '......####......', '.....#whdd#.....', '....##hhhh##....',
    '...#hh#hh#hh#...', '...#hh#dh#dh##..', '..#hhh#hh#hh#h#.', '..#hhdhhhhhhhh#.',
    '..#hh#hhhhdhhh#.', '...#hhhhhhhhhh#.', '...#hhhhhhddhh#.', '....#hhhhddhh#..',
    '.....#hhhhhh#...', '.....#hhhhhh#...', '.....#sssszs#...', '.....########...',
  ],
  grab: [
    '................', '................', '.....######.....', '....#wh##hh##...',
    '...#hh#hh#hh##..', '...#hh#dh#dh#h#.', '..#hhh#hh#hh#h#.', '..#hhd#hd#dd#h#.',
    '..#hh#hhhhhhhh#.', '...#hhhhhhhhhh#.', '...#hhhhhhddhh#.', '....#hhhhddhh#..',
    '.....#hhhhhh#...', '.....#hhhhhh#...', '.....#sssszs#...', '.....########...',
  ],
};

export function createHandCursorFrames(pixelSize = 4) {
  const colors = { '#': '#100b24', h: '#fff0c7', w: '#ffffff', d: '#e2cca0', s: '#9b85cf', z: '#735da8' };
  const frames = {};
  for (const [name, pixels] of Object.entries(HAND_MASKS)) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 16 * pixelSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas is unavailable');
    ctx.imageSmoothingEnabled = false;
    // Align the first occupied fingertip row to the idle hotspot in every pose.
    const shift = pixels.findIndex(row => row.includes('#'));
    for (let y = 0; y < pixels.length; y++) {
      for (let x = 0; x < pixels[y].length; x++) {
        const color = colors[pixels[y][x]];
        if (!color || y < shift) continue;
        ctx.fillStyle = color;
        ctx.fillRect(x * pixelSize, (y - shift) * pixelSize, pixelSize, pixelSize);
      }
    }
    frames[name] = canvas.toDataURL('image/png');
  }
  return frames;
}

const INTERACTIVE_SELECTOR = [
  'a[href]', 'button:not(:disabled)', 'input:not(:disabled)', 'select:not(:disabled)',
  'textarea:not(:disabled)', 'summary', 'label[for]', '[role="button"]', '[role="link"]',
  '[role="slider"]', '[role="checkbox"]', '[role="switch"]', '[tabindex]:not([tabindex="-1"])',
  '[data-cursor="pointer"]', '[data-draggable]', '#intro-overlay', '#game-canvas',
].join(', ');
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function startAnimatedHandCursor(frames) {
  if (!window.matchMedia || !window.PointerEvent || !window.requestAnimationFrame) return;
  const pointerMedia = window.matchMedia('(hover: hover) and (pointer: fine)');
  const motionMedia = window.matchMedia('(prefers-reduced-motion: reduce)');
  const cursor = document.createElement('img');
  cursor.className = 'pixel-hand-cursor';
  cursor.src = frames.idle;
  cursor.alt = '';
  cursor.setAttribute('aria-hidden', 'true');
  cursor.draggable = false;
  cursor.hidden = true;
  document.body.appendChild(cursor);
  const root = document.documentElement;
  let x = 0, y = 0, lastX = 0, deltaX = 0, startX = 0, startY = 0;
  let pressed = false, dragging = false, hovering = false, currentFrame = 'idle';
  let queue = [], sequenceDuration = 0.04, sequenceElapsed = 0;
  let rafId = 0, lastTime = 0, stillTime = 0;
  let vx = 0, angle = 0, angleVel = 0, pressSpring = 0, pressVel = 0, hoverSpring = 0;

  function setFrame(name) {
    const next = motionMedia.matches ? 'idle' : name;
    if (frames[next] && (currentFrame !== next || cursor.src !== frames[next])) {
      currentFrame = next;
      cursor.src = frames[next];
    }
  }
  function playSequence(sequence, ms = 38) {
    if (motionMedia.matches) { queue = []; setFrame('idle'); return; }
    queue = [...sequence];
    sequenceDuration = ms / 1000;
    sequenceElapsed = 0;
    setFrame(queue.shift());
  }
  const restPose = () => hovering ? 'hover' : 'idle';
  function applyTransform(now) {
    const offsetX = x - HOTSPOT_X, offsetY = y - HOTSPOT_Y;
    if (motionMedia.matches) {
      cursor.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`;
      return;
    }
    const breatheWeight = pressed ? 0 : clamp((stillTime - 0.35) / 0.65, 0, 1);
    const breatheAngle = breatheWeight * Math.cos(now * 0.0021) * 1.2;
    const scaleX = 1 + pressSpring * 0.035 + hoverSpring * 0.02;
    const scaleY = 1 - pressSpring * 0.065 + hoverSpring * 0.02;
    // Transform-origin is the hotspot, so tilt and squash do not move the click point.
    cursor.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0) rotate(${(angle + breatheAngle).toFixed(2)}deg) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`;
  }
  function tick(now) {
    rafId = 0;
    if (cursor.hidden) return;
    if (motionMedia.matches) {
      queue = [];
      setFrame('idle');
      applyTransform(now);
      return;
    }
    if (!lastTime) lastTime = now;
    const dt = Math.min(Math.max(0, (now - lastTime) / 1000), 0.05);
    lastTime = now;
    if (queue.length) {
      sequenceElapsed += dt;
      while (sequenceElapsed >= sequenceDuration && queue.length) {
        sequenceElapsed -= sequenceDuration;
        setFrame(queue.shift());
      }
    }
    if (dt > 0) {
      const rawVx = deltaX / Math.max(dt, 0.008);
      deltaX = 0;
      vx += (rawVx - vx) * (1 - Math.exp(-18 * dt));
      if (Math.abs(vx) < 2) vx = 0;
    }
    stillTime += dt;
    const targetAngle = clamp(vx * (dragging ? 0.015 : 0.011), dragging ? -14 : -11, dragging ? 14 : 11);
    angleVel += ((targetAngle - angle) * 210 - angleVel * 24) * dt;
    angle += angleVel * dt;
    const targetPress = pressed ? (dragging ? 0.65 : 1) : 0;
    pressVel += ((targetPress - pressSpring) * 420 - pressVel * 25) * dt;
    pressSpring += pressVel * dt;
    const targetHover = hovering && !pressed ? 1 : 0;
    hoverSpring += (targetHover - hoverSpring) * (1 - Math.exp(-16 * dt));
    applyTransform(now);
    rafId = window.requestAnimationFrame(tick);
  }
  function ensureLoop() {
    if (!rafId && !cursor.hidden && !motionMedia.matches) {
      lastTime = 0;
      rafId = window.requestAnimationFrame(tick);
    }
  }
  function stopLoop() {
    if (rafId) window.cancelAnimationFrame(rafId);
    rafId = 0;
    lastTime = 0;
  }
  function hide() {
    stopLoop();
    queue = [];
    pressed = dragging = hovering = false;
    vx = angle = angleVel = pressSpring = pressVel = hoverSpring = deltaX = 0;
    setFrame('idle');
    cursor.hidden = true;
    root.classList.remove('has-animated-cursor');
  }
  function updatePointer(event) {
    if (event.pointerType === 'touch') { if (!cursor.hidden) hide(); return false; }
    if (!pointerMedia.matches) return false;
    const wasHidden = cursor.hidden;
    x = event.clientX; y = event.clientY;
    if (wasHidden) { lastX = x; deltaX = 0; }
    else { deltaX += x - lastX; lastX = x; }
    stillTime = 0;
    cursor.hidden = false;
    root.classList.add('has-animated-cursor');
    hovering = Boolean(event.target?.closest?.(INTERACTIVE_SELECTOR));
    // Update immediately, even between animation frames, to keep the hotspot aligned.
    applyTransform(performance.now());
    ensureLoop();
    return true;
  }
  document.addEventListener('pointermove', (event) => {
    const wasHidden = cursor.hidden, prevHover = hovering;
    if (!updatePointer(event)) return;
    if (pressed && !dragging && Math.hypot(x - startX, y - startY) > 4) {
      dragging = true;
      playSequence(['grab1', 'grab'], 42);
    } else if (!pressed && (wasHidden || prevHover !== hovering)) {
      playSequence([restPose()]);
    }
  }, { passive: true });
  document.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !updatePointer(event)) return;
    pressed = true; dragging = false; startX = x; startY = y;
    playSequence(['tap1', 'tap2', 'tap3'], 34);
  }, { passive: true });
  document.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'touch' || !pressed) return;
    if (!updatePointer(event)) { hide(); return; }
    pressed = false;
    const target = restPose();
    const release = dragging ? ['grab1', 'tap1', target]
      : currentFrame === 'tap1' ? ['tap2', 'tap3', 'tap2', 'tap1', target]
      : currentFrame === 'tap2' ? ['tap3', 'tap2', 'tap1', target]
      : ['tap2', 'tap1', target];
    dragging = false;
    playSequence(release, 36);
  }, { passive: true });
  document.addEventListener('pointercancel', (event) => { if (event.pointerType !== 'touch') hide(); }, { passive: true });
  document.addEventListener('pointerout', (event) => { if (event.pointerType !== 'touch' && !event.relatedTarget) hide(); }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); });
  window.addEventListener('blur', hide);
  pointerMedia.addEventListener?.('change', event => { if (!event.matches) hide(); });
  motionMedia.addEventListener?.('change', () => {
    queue = [];
    vx = angle = angleVel = pressSpring = pressVel = hoverSpring = deltaX = 0;
    if (motionMedia.matches) { stopLoop(); setFrame('idle'); }
    else { setFrame(pressed ? (dragging ? 'grab' : 'tap2') : restPose()); ensureLoop(); }
    if (!cursor.hidden) applyTransform(performance.now());
  });
}
