/*
 * Browser smoke tests for the responsive layout and the live power clear.
 * Run a static server on port 8000 first, then:
 *   npm install --no-save playwright
 *   npx playwright install chromium
 *   node tests/browser-responsive.cjs
 *
 * CHROMIUM_EXECUTABLE_PATH can point at an existing Chromium binary.
 */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const baseURL = process.env.SANDTRIS_URL || 'http://127.0.0.1:8000';
const executablePath = process.env.CHROMIUM_EXECUTABLE_PATH || undefined;

function near(actual, expected, tolerance = 2) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} != ${expected}`);
}

async function openGame(
  browser,
  viewport,
  { touch = false, instrumentEngine = false, reducedMotion = false } = {},
) {
  const page = await browser.newPage({
    viewport,
    isMobile: touch,
    hasTouch: touch,
  });
  if (reducedMotion) await page.emulateMedia({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));

  if (instrumentEngine) {
    // Test-only instrumentation; production source is not changed.
    await page.route('**/src/main.js', async (route) => {
      const response = await route.fetch();
      const body = `${await response.text()}\nwindow.__sandtrisEngine = engine;\nwindow.__sandtrisHud = hudEffects;\nwindow.__sandtrisHudSync = { syncHud, refreshIdleBanner, syncPowerHud };\nwindow.__sandtrisGrid = { width: GRID_W, height: GRID_H };\n`;
      await route.fulfill({ response, body });
    });
  }

  await page.goto(baseURL, { waitUntil: 'domcontentloaded' });
  // The cinematic intro is intentionally skipped for deterministic layout tests.
  await page.evaluate(() => document.querySelector('#intro-overlay')?.classList.add('hidden'));
  return { page, errors };
}

async function rect(page, selector) {
  return page.locator(selector).evaluate((element) => {
    const box = element.getBoundingClientRect();
    return {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      right: box.right,
      bottom: box.bottom,
    };
  });
}

async function checkPortrait(browser) {
  const { page, errors } = await openGame(browser, { width: 390, height: 844 }, { touch: true });
  const left = await rect(page, '#btn-left');
  const right = await rect(page, '#btn-right');
  const down = await rect(page, '#btn-soft-drop');
  const rotate = await rect(page, '#btn-rotate');
  const drop = await rect(page, '#btn-hard-drop');
  const canvas = await rect(page, '#game-canvas');
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    viewportWidth: innerWidth,
    viewportHeight: innerHeight,
  }));

  assert.equal(dimensions.width, dimensions.viewportWidth);
  assert.equal(dimensions.height, dimensions.viewportHeight);
  assert.ok(canvas.width > 0 && canvas.height > 0);
  near(left.y, right.y);
  assert.ok(left.right <= right.x + 1, 'left and right are adjacent');
  assert.ok(down.y > left.bottom, 'down is below the movement row');
  near(down.width, left.width);
  near((left.x + left.width / 2 + right.x + right.width / 2) / 2, down.x + down.width / 2);
  assert.ok(rotate.x >= right.right, 'rotate is in the right action column');
  near(rotate.x, drop.x);
  near(rotate.y, left.y, 3);
  near(drop.y, down.y, 3);
  assert.deepEqual(errors, []);
  await page.close();

  const narrow = await openGame(browser, { width: 320, height: 568 }, { touch: true });
  const narrowCanvas = await rect(narrow.page, '#game-canvas');
  const narrowLogo = await rect(narrow.page, '#logo-canvas');
  const narrowPlay = await rect(narrow.page, '#btn-start');
  assert.ok(narrowLogo.x >= narrowCanvas.x && narrowLogo.right <= narrowCanvas.right);
  assert.ok(narrowPlay.y >= narrowCanvas.y && narrowPlay.bottom <= narrowCanvas.bottom);
  assert.deepEqual(narrow.errors, []);
  await narrow.page.close();
}

async function checkHudScoreFit(browser) {
  for (const width of [320, 360, 390]) {
    const { page, errors } = await openGame(browser, { width, height: 812 }, { touch: true });
    const result = await page.evaluate(async () => {
      await document.fonts.ready;
      document.querySelector('#score-val').textContent = '2,540,982';
      document.querySelector('#best-val').textContent = '2,540,982';
      window.dispatchEvent(new Event('resize'));
      const measure = (selector) => {
        const element = document.querySelector(selector);
        const box = element.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        const text = range.getBoundingClientRect();
        return {
          text: element.textContent,
          clientWidth: element.clientWidth,
          scrollWidth: element.scrollWidth,
          left: text.left,
          right: text.right,
          boxLeft: box.left,
          boxRight: box.right,
        };
      };
      return {
        score: measure('#score-val'),
        best: measure('#best-val'),
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: innerWidth,
      };
    });
    for (const value of [result.score, result.best]) {
      assert.equal(value.text, '2,540,982');
      assert.ok(
        value.scrollWidth <= value.clientWidth + 1,
        `${width}px HUD number must fit its box: ${JSON.stringify(value)}`,
      );
      assert.ok(value.left >= value.boxLeft - 1, `${width}px number starts inside its box`);
      assert.ok(value.right <= value.boxRight + 1, `${width}px number ends inside its box`);
    }
    assert.equal(result.documentWidth, result.viewportWidth);
    assert.deepEqual(errors, []);
    await page.close();
  }
}

async function checkSingleMatchInstruction(browser) {
  const { page, errors } = await openGame(
    browser,
    { width: 360, height: 812 },
    { touch: true, instrumentEngine: true },
  );
  await page.click('#btn-start');
  const result = await page.evaluate(() => {
    const engine = window.__sandtrisEngine;
    engine.powerTargetColor = 4;
    engine.powerMatchComplete = false;
    engine.powerClearActive = false;
    engine.powerQueued = true;
    window.__sandtrisHudSync.syncHud(0.016);
    const initial = {
      combo: document.querySelector('#combo-badge').textContent,
      power: document.querySelector('#power-val').textContent,
    };
    engine.callbacks.onPowerReady?.(4);
    return {
      ...initial,
      readyCombo: document.querySelector('#combo-badge').textContent,
    };
  });
  assert.equal(result.power, 'MATCH COBALT');
  assert.ok(!result.combo.includes('MATCH'), 'combo strip must not repeat MATCH COBALT');
  assert.equal(result.readyCombo, 'POWER TARGET SET!');
  assert.equal(
    `${result.combo} ${result.power} ${result.readyCombo}`.match(/MATCH COBALT/g)?.length || 0,
    1,
  );
  assert.deepEqual(errors, []);
  await page.close();
}

async function checkLandscape(browser) {
  const { page, errors } = await openGame(
    browser,
    { width: 667, height: 375 },
    { touch: true, instrumentEngine: true },
  );
  const canvas = await rect(page, '#game-canvas');
  const play = await rect(page, '#btn-start');
  const dimensions = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    height: document.documentElement.scrollHeight,
    viewportWidth: innerWidth,
    viewportHeight: innerHeight,
  }));
  assert.equal(dimensions.width, dimensions.viewportWidth);
  assert.equal(dimensions.height, dimensions.viewportHeight);
  assert.ok(canvas.width >= 80 && canvas.height >= 150, `landscape canvas was ${canvas.width}x${canvas.height}`);
  assert.ok(play.x >= 0 && play.right <= 667 && play.y >= 0 && play.bottom <= 375);

  await page.click('#btn-start');
  await page.click('#btn-pause', { timeout: 5000 });
  await page.waitForTimeout(250);
  const resume = await rect(page, '#btn-resume');
  const pauseRestart = await rect(page, '#btn-restart-pause');
  assert.ok(resume.bottom <= 375 && pauseRestart.bottom <= 375, 'pause actions stay reachable');
  await page.click('#btn-resume');
  await page.evaluate(() => window.__sandtrisEngine._triggerGameOver());
  await page.waitForTimeout(250);
  const gameoverRestart = await rect(page, '#btn-restart');
  assert.ok(gameoverRestart.bottom <= 375, 'game-over restart stays reachable');
  assert.equal(await page.locator('#final-largest').count(), 1);
  assert.equal(await page.locator('#final-clutch').count(), 1);
  await page.click('#btn-restart');
  assert.equal(await page.locator('#overlay-gameover').evaluate((element) => element.classList.contains('hidden')), true);
  assert.deepEqual(errors, []);
  await page.close();
}

async function checkCompactOverlays(browser, viewport, touch) {
  const { page, errors } = await openGame(
    browser,
    viewport,
    { touch, instrumentEngine: true },
  );
  const assertActionInside = async (overlaySelector, buttonSelector) => {
    const overlay = await rect(page, overlaySelector);
    const button = await rect(page, buttonSelector);
    assert.ok(
      button.x >= overlay.x - 1 &&
        button.y >= overlay.y - 1 &&
        button.right <= overlay.right + 1 &&
        button.bottom <= overlay.bottom + 1,
      `${buttonSelector} stays inside ${overlaySelector}`,
    );
    assert.ok(
      button.x >= 0 && button.y >= 0 &&
        button.right <= viewport.width && button.bottom <= viewport.height,
      `${buttonSelector} stays inside the viewport`,
    );
  };

  await assertActionInside('#overlay-title', '#btn-start');
  await page.click('#btn-start');
  await page.click('#btn-pause');
  await assertActionInside('#overlay-pause', '#btn-resume');
  await assertActionInside('#overlay-pause', '#btn-restart-pause');
  await page.click('#btn-resume');
  await page.evaluate(() => window.__sandtrisEngine._triggerGameOver());
  await assertActionInside('#overlay-gameover', '#btn-restart');
  await page.click('#btn-restart');
  assert.equal(
    await page.locator('#overlay-gameover').evaluate((element) => element.classList.contains('hidden')),
    true,
  );
  assert.deepEqual(errors, []);
  await page.close();
}

async function checkDesktopAndInput(browser) {
  const { page, errors } = await openGame(browser, { width: 1280, height: 800 });
  const left = await rect(page, '#btn-left');
  const down = await rect(page, '#btn-soft-drop');
  const right = await rect(page, '#btn-right');
  const rotate = await rect(page, '#btn-rotate');
  const drop = await rect(page, '#btn-hard-drop');
  near(left.y, down.y);
  near(down.y, right.y);
  near(rotate.y, drop.y);
  assert.ok(rotate.x > right.right && drop.x > rotate.right, 'desktop controls retain their original row');

  await page.click('#btn-start');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Space');
  await page.waitForTimeout(250);
  assert.ok(Number((await page.locator('#score-val').textContent()).replaceAll(',', '')) > 0);
  assert.deepEqual(errors, []);
  await page.close();
}

async function checkTouchInput(browser) {
  const { page, errors } = await openGame(
    browser,
    { width: 390, height: 844 },
    { touch: true, instrumentEngine: true },
  );
  await page.tap('#btn-start');
  const before = await page.evaluate(() => window.__sandtrisEngine.activePiece.x);
  await page.tap('#btn-left');
  const left = await page.evaluate(() => window.__sandtrisEngine.activePiece.x);
  assert.ok(left < before, 'touch left moves the active piece');
  await page.tap('#btn-right');
  const right = await page.evaluate(() => window.__sandtrisEngine.activePiece.x);
  assert.ok(right > left, 'touch right moves the active piece');
  await page.tap('#btn-rotate');
  await page.tap('#btn-hard-drop');
  await page.waitForTimeout(100);
  const result = await page.evaluate(() => ({
    score: window.__sandtrisEngine.score,
    pieces: window.__sandtrisEngine.piecesDropped,
    active: Boolean(window.__sandtrisEngine.activePiece),
  }));
  assert.ok(result.score > 0 && result.pieces > 0 && result.active);
  assert.deepEqual(errors, []);
  await page.close();
}

async function checkLivePowerClear(browser) {
  const { page, errors } = await openGame(
    browser,
    { width: 390, height: 844 },
    { touch: true, instrumentEngine: true },
  );
  await page.click('#btn-start');
  await page.evaluate(() => {
    const engine = window.__sandtrisEngine;
    engine.colorGrid.fill(1);
    engine.shadeGrid.fill(1);
    engine.freshGrid.fill(0);
    engine.energyGrid.fill(0);
    engine.clearMask.fill(0);
    engine.activePiece = null;
    engine.gameOver = false;
    engine.clearTimer = 0;
    engine.powerProgress = 0;
    engine.powerQueued = false;
    engine.powerMatchComplete = false;
    engine._addPowerCharge(5);
    engine.sandNeedsCheck = false;
    engine._updateWallIndicators();
  });
  await page.waitForFunction(() => {
    const engine = window.__sandtrisEngine;
    return (
      !engine.powerQueued &&
      engine.powerTargetColor > 0 &&
      document.querySelector('#power-val').textContent.startsWith('MATCH')
    );
  });
  const charging = await page.evaluate(() => ({
    target: window.__sandtrisEngine.powerTargetColor,
    hud: document.querySelector('#power-val').textContent,
  }));
  assert.ok(charging.target > 0);
  assert.match(charging.hud, /^MATCH /);
  await page.evaluate(() => window.__sandtrisEngine._addPowerCharge(95));
  await page.waitForFunction(() => {
    const engine = window.__sandtrisEngine;
    return (
      engine.powerQueued &&
      engine.powerTargetColor > 0 &&
      document.querySelector('#power-val').textContent.startsWith('MATCH') &&
      document.querySelector('#power-meter').classList.contains('is-ready') &&
      document.querySelectorAll('.power-block.is-filled').length === 4
    );
  });
  const armed = await page.evaluate(() => ({
    clears: window.__sandtrisEngine.powerClears,
    target: window.__sandtrisEngine.powerTargetColor,
    hud: document.querySelector('#power-val').textContent,
    aria: document.querySelector('#power-track').getAttribute('aria-valuetext'),
    filled: document.querySelectorAll('.power-block.is-filled').length,
    ready: document.querySelector('#power-meter').classList.contains('is-ready'),
  }));
  assert.equal(armed.clears, 0);
  assert.equal(armed.filled, 4);
  assert.equal(armed.ready, true);
  assert.ok(armed.target > 0);
  assert.equal(armed.target, charging.target);
  assert.match(armed.hud, /^MATCH /);
  assert.match(armed.aria, /Match/);
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.__sandtrisEngine.powerClears), 0);

  await page.evaluate(() => {
    const engine = window.__sandtrisEngine;
    const { width, height } = window.__sandtrisGrid;
    const target = engine.powerTargetColor;
    const other = target === 1 ? 2 : 1;
    engine.colorGrid.fill(0);
    engine.shadeGrid.fill(0);
    engine.freshGrid.fill(0);
    engine.energyGrid.fill(0);
    engine.clearMask.fill(0);
    for (let y = height - 8; y < height; y++) {
      for (let x = 40; x < 56; x++) {
        const index = y * width + x;
        engine.colorGrid[index] = target;
        engine.shadeGrid[index] = 1;
      }
    }
    // A separate pile must survive the target-only power clear.
    for (let y = height - 8; y < height; y++) {
      for (let x = 64; x < 80; x++) {
        const index = y * width + x;
        engine.colorGrid[index] = other;
        engine.shadeGrid[index] = 2;
      }
    }
    engine.activePiece = {
      shapeKey: 'O',
      color: target,
      seed: 1,
      matrix: [[1, 1], [1, 1]],
      x: 40,
      y: height - 32,
    };
    engine.gameOver = false;
    engine.clearTimer = 0;
    engine.sandNeedsCheck = false;
    engine.settleFrames = 0;
    engine._updateGhost();
    engine._updateWallIndicators();
  });
  assert.equal(await page.evaluate(() => window.__sandtrisEngine.ghostMatchesColor), true);
  await page.tap('#btn-hard-drop');
  await page.waitForFunction(() => window.__sandtrisEngine.powerMatchComplete);
  await page.waitForFunction(() => window.__sandtrisEngine.powerClears === 1);
  const result = await page.evaluate(() => {
    const engine = window.__sandtrisEngine;
    return {
      remaining: engine.colorGrid.reduce((count, value) => count + (value ? 1 : 0), 0),
      remainingColors: [...new Set(Array.from(engine.colorGrid).filter(Boolean))],
      clearedTarget: engine.lastPowerTargetColor,
      power: engine.powerProgress,
      target: engine.powerTargetColor,
      matchComplete: engine.powerMatchComplete,
      hud: document.querySelector('#power-track').getAttribute('aria-valuenow'),
      score: engine.score,
      active: Boolean(engine.activePiece),
    };
  });
  assert.ok(result.remaining > 0, 'non-target sand remains after the power clear');
  assert.ok(result.remainingColors.length > 0);
  assert.ok(result.remainingColors.every((color) => color !== result.clearedTarget));
  assert.equal(result.power, 0);
  assert.equal(result.target, 0);
  assert.equal(result.matchComplete, false);
  assert.equal(result.hud, '0');
  assert.ok(result.score >= 500);
  assert.equal(result.active, true);
  assert.deepEqual(errors, []);
  await page.close();
}

async function stagePowerLanding(page, { target, color, pileColor }) {
  return page.evaluate(
    ({ target, color, pileColor }) => {
      const engine = window.__sandtrisEngine;
      const { width, height } = window.__sandtrisGrid;
      engine.colorGrid.fill(0);
      engine.shadeGrid.fill(0);
      engine.freshGrid.fill(0);
      engine.energyGrid.fill(0);
      engine.clearMask.fill(0);
      engine.powerProgress = 0;
      engine.powerQueued = false;
      engine.powerMatchComplete = false;
      engine.powerClearActive = false;
      engine.powerTargetColor = target;
      engine.lastPowerTargetColor = target;
      engine.gameOver = false;
      engine.clearTimer = 0;
      engine.sandNeedsCheck = false;
      engine.settleFrames = 0;
      for (let y = height - 8; y < height; y++) {
        for (let x = 40; x < 56; x++) {
          const index = y * width + x;
          engine.colorGrid[index] = pileColor;
          engine.shadeGrid[index] = 1;
        }
      }
      engine.activePiece = {
        shapeKey: 'O',
        color,
        seed: 1,
        matrix: [[1, 1], [1, 1]],
        x: 40,
        y: height - 32,
      };
      engine._updateGhost();
      const matched = engine.ghostMatchesColor;
      engine.hardDrop();
      return {
        matched,
        progress: engine.powerProgress,
        displayed: window.__sandtrisHud.progress,
        grains: window.__sandtrisHud.activeFlight?.grains.length || 0,
        boardGrains: engine.colorGrid.reduce((count, value) => count + (value ? 1 : 0), 0),
        canvases: document.querySelectorAll('.hud-flight-canvas').length,
        fill: document.querySelector('[data-power-block="0"]').style.getPropertyValue('--block-fill'),
      };
    },
    { target, color, pileColor },
  );
}

async function restartGame(page) {
  await page.click('#btn-pause');
  await page.click('#btn-restart-pause');
  await page.waitForFunction(() =>
    document.querySelector('#overlay-pause').classList.contains('hidden'),
  );
}

async function checkPowerBlockAnimations(browser) {
  const { page, errors } = await openGame(
    browser,
    { width: 390, height: 844 },
    { touch: true, instrumentEngine: true },
  );
  await page.click('#btn-start');

  const flight = await stagePowerLanding(page, { target: 2, color: 2, pileColor: 2 });
  assert.equal(flight.matched, true);
  assert.equal(flight.progress, 5);
  assert.equal(flight.displayed, 0);
  assert.equal(flight.fill, '0%');
  assert.ok(flight.canvases > 0, 'a correct match starts the HUD sand flight');
  assert.equal(flight.grains, 256, 'the whole four-cell O piece flies as sand grains');
  assert.equal(flight.boardGrains, 384, 'the cosmetic flight leaves the board sand intact');

  // Restarting in flight must cancel both the sand canvas and the queued fill.
  await restartGame(page);
  const reset = await page.evaluate(() => ({
    canvases: document.querySelectorAll('.hud-flight-canvas').length,
    fills: Array.from(document.querySelectorAll('.power-block')).map((block) =>
      block.style.getPropertyValue('--block-fill'),
    ),
    progress: window.__sandtrisEngine.powerProgress,
  }));
  assert.equal(reset.canvases, 0);
  assert.equal(reset.progress, 0);
  assert.ok(reset.fills.every((fill) => fill === '0%'));

  await stagePowerLanding(page, { target: 2, color: 2, pileColor: 2 });
  await page.waitForFunction(() => {
    const block = document.querySelector('[data-power-block="0"]');
    return (
      block.style.getPropertyValue('--block-fill') === '20%' &&
      document.querySelectorAll('.hud-flight-canvas').length === 0
    );
  });
  const arrived = await page.evaluate(() => ({
    engine: window.__sandtrisEngine.powerProgress,
    displayed: window.__sandtrisHud.progress,
    aria: document.querySelector('#power-track').getAttribute('aria-valuenow'),
    color: document.querySelector('[data-power-block="0"]').style.getPropertyValue('--block-color'),
  }));
  assert.equal(arrived.engine, 5);
  assert.equal(arrived.displayed, 5);
  assert.equal(arrived.aria, '5');
  assert.equal(arrived.color, '#f5b638');

  await restartGame(page);
  const wrong = await stagePowerLanding(page, { target: 1, color: 2, pileColor: 2 });
  assert.equal(wrong.matched, true);
  assert.equal(wrong.progress, 0);
  assert.equal(wrong.canvases, 0);
  assert.equal(wrong.fill, '0%');

  await restartGame(page);
  const unmatched = await stagePowerLanding(page, { target: 1, color: 1, pileColor: 2 });
  assert.equal(unmatched.matched, false);
  assert.equal(unmatched.progress, 0);
  assert.equal(unmatched.canvases, 0);
  assert.equal(unmatched.fill, '0%');
  await page.waitForTimeout(80);
  assert.equal(await page.locator('.hud-flight-canvas').count(), 0);

  await restartGame(page);
  const queued = await page.evaluate(() => {
    const engine = window.__sandtrisEngine;
    engine.powerProgress = 0;
    engine.powerQueued = false;
    engine.powerMatchComplete = false;
    engine.powerClearActive = false;
    engine.powerTargetColor = 2;
    engine.lastPowerTargetColor = 2;
    const event = { source: 'match', color: 2, x: 52, y: 180 };
    engine._addPowerCharge(5, event);
    engine._addPowerCharge(5, event);
    return {
      pending: window.__sandtrisHud.pending.length,
      displayed: window.__sandtrisHud.progress,
      canvases: document.querySelectorAll('.hud-flight-canvas').length,
    };
  });
  assert.equal(queued.pending, 2);
  assert.equal(queued.displayed, 0);
  assert.ok(queued.canvases > 0);
  await page.waitForFunction(() =>
    window.__sandtrisHud.progress === 10 &&
    window.__sandtrisHud.pending.length === 0 &&
    document.querySelectorAll('.hud-flight-canvas').length === 0,
  );
  const queuedArrived = await page.evaluate(() => ({
    engine: window.__sandtrisEngine.powerProgress,
    fills: Array.from(document.querySelectorAll('.power-block')).map((block) =>
      block.style.getPropertyValue('--block-fill'),
    ),
  }));
  assert.equal(queuedArrived.engine, 10);
  assert.equal(queuedArrived.fills[0], '40%');
  assert.deepEqual(errors, []);
  await page.close();
}

async function stageBridgeFlight(page, { target, source, initialProgress }) {
  return page.evaluate(
    ({ target, source, initialProgress }) => {
      const engine = window.__sandtrisEngine;
      const hud = window.__sandtrisHud;
      const { width } = window.__sandtrisGrid;
      engine.colorGrid.fill(0);
      engine.shadeGrid.fill(0);
      engine.freshGrid.fill(0);
      engine.energyGrid.fill(0);
      engine.clearMask.fill(0);
      engine.powerProgress = initialProgress;
      engine.powerQueued = false;
      engine.powerMatchComplete = false;
      engine.powerClearActive = false;
      engine.powerTargetColor = target;
      engine.lastPowerTargetColor = target;
      engine.gameOver = false;
      engine.clearTimer = 0;
      engine.sandNeedsCheck = false;
      engine.settleFrames = 0;
      engine.activePiece = null;
      hud.reset(initialProgress, target);
      for (let y = 5; y <= 8; y++) {
        for (let x = 0; x < width; x++) {
          const index = y * width + x;
          engine.colorGrid[index] = source;
          engine.shadeGrid[index] = (x + y) % 4;
        }
      }
      const triggered = engine.checkAndTriggerClears();
      // Keep the normal clear animation from removing the source while this
      // test inspects and awaits the cosmetic flight.
      engine.clearTimer = 999;
      const flight = hud.activeFlight;
      return {
        triggered,
        expectedGrains: 4 * width,
        progress: engine.powerProgress,
        displayed: hud.progress,
        grains: flight?.grains.length || 0,
        colors: [...new Set((flight?.grains || []).map((grain) => grain.color))],
        fillColor: flight?.event.fillColor || 0,
        sourceColor: flight?.event.color || 0,
        canvases: document.querySelectorAll('.hud-flight-canvas').length,
      };
    },
    { target, source, initialProgress },
  );
}

async function checkBridgePowerAnimations(browser) {
  const { page, errors } = await openGame(
    browser,
    { width: 390, height: 844 },
    { touch: true, instrumentEngine: true },
  );
  await page.click('#btn-start');

  const first = await stageBridgeFlight(page, { target: 2, source: 1, initialProgress: 0 });
  assert.equal(first.triggered, true);
  assert.equal(first.progress, 25);
  assert.equal(first.displayed, 0);
  assert.equal(first.grains, first.expectedGrains);
  assert.deepEqual(first.colors, [1], 'bridge particles retain the bridge sand color');
  assert.equal(first.sourceColor, 1);
  assert.equal(first.fillColor, 2, 'the HUD fill uses the target color instead');
  assert.ok(first.canvases > 0, 'a bridge clear starts the HUD sand flight');
  await page.waitForFunction(() =>
    window.__sandtrisHud.progress === 25 &&
    document.querySelector('#power-track').getAttribute('aria-valuenow') === '25' &&
    document.querySelectorAll('.hud-flight-canvas').length === 0
  );
  const firstArrived = await page.evaluate(() => ({
    fills: Array.from(document.querySelectorAll('.power-block')).map((block) =>
      block.style.getPropertyValue('--block-fill'),
    ),
    color: document.querySelector('[data-power-block="0"]').style.getPropertyValue('--block-color'),
  }));
  assert.deepEqual(firstArrived.fills, ['100%', '0%', '0%', '0%']);
  assert.equal(firstArrived.color, '#f5b638');

  await restartGame(page);
  const crossing = await stageBridgeFlight(page, { target: 3, source: 1, initialProgress: 5 });
  assert.equal(crossing.progress, 30);
  assert.equal(crossing.displayed, 5);
  assert.equal(crossing.grains, crossing.expectedGrains);
  assert.deepEqual(crossing.colors, [1]);
  assert.equal(crossing.fillColor, 3);
  await page.waitForFunction(() =>
    window.__sandtrisHud.progress === 30 &&
    document.querySelector('#power-track').getAttribute('aria-valuenow') === '30' &&
    document.querySelectorAll('.hud-flight-canvas').length === 0
  );
  const crossingArrived = await page.evaluate(() => ({
    fills: Array.from(document.querySelectorAll('.power-block')).map((block) =>
      block.style.getPropertyValue('--block-fill'),
    ),
    colors: Array.from(document.querySelectorAll('.power-block')).map((block) =>
      block.style.getPropertyValue('--block-color'),
    ),
  }));
  assert.deepEqual(crossingArrived.fills, ['100%', '20%', '0%', '0%']);
  assert.equal(crossingArrived.colors[0], '#38c97e');
  assert.equal(crossingArrived.colors[1], '#38c97e');

  await restartGame(page);
  const inFlight = await stageBridgeFlight(page, { target: 2, source: 1, initialProgress: 0 });
  assert.ok(inFlight.canvases > 0);
  await restartGame(page);
  const reset = await page.evaluate(() => ({
    canvases: document.querySelectorAll('.hud-flight-canvas').length,
    progress: window.__sandtrisHud.progress,
    fills: Array.from(document.querySelectorAll('.power-block')).map((block) =>
      block.style.getPropertyValue('--block-fill'),
    ),
  }));
  assert.equal(reset.canvases, 0);
  assert.equal(reset.progress, 0);
  assert.ok(reset.fills.every((fill) => fill === '0%'));
  assert.deepEqual(errors, []);
  await page.close();
}

async function checkReducedMotionPowerBlock(browser) {
  const { page, errors } = await openGame(
    browser,
    { width: 390, height: 844 },
    { touch: true, instrumentEngine: true, reducedMotion: true },
  );
  await page.click('#btn-start');
  const result = await stagePowerLanding(page, { target: 2, color: 2, pileColor: 2 });
  assert.equal(result.matched, true);
  assert.equal(result.canvases, 0);
  assert.equal(result.grains, 0);
  assert.equal(result.displayed, 5);
  assert.equal(result.fill, '20%');
  assert.equal(
    await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches),
    true,
  );

  const bridge = await stageBridgeFlight(page, { target: 3, source: 1, initialProgress: 0 });
  assert.equal(bridge.triggered, true);
  assert.equal(bridge.progress, 25);
  assert.equal(bridge.displayed, 25);
  assert.equal(bridge.grains, 0);
  assert.equal(bridge.canvases, 0);
  assert.equal(
    await page.locator('[data-power-block="0"]').evaluate((block) =>
      block.style.getPropertyValue('--block-fill')
    ),
    '100%',
  );
  assert.equal(
    await page.locator('[data-power-block="0"]').evaluate((block) =>
      block.style.getPropertyValue('--block-color')
    ),
    '#38c97e',
  );
  assert.deepEqual(errors, []);
  await page.close();
}

(async () => {
  const browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });
  try {
    await checkPortrait(browser);
    await checkHudScoreFit(browser);
    await checkSingleMatchInstruction(browser);
    await checkCompactOverlays(browser, { width: 320, height: 568 }, true);
    await checkCompactOverlays(browser, { width: 800, height: 400 }, false);
    await checkCompactOverlays(browser, { width: 1024, height: 500 }, false);
    await checkLandscape(browser);
    await checkDesktopAndInput(browser);
    await checkTouchInput(browser);
    await checkLivePowerClear(browser);
    await checkPowerBlockAnimations(browser);
    await checkBridgePowerAnimations(browser);
    await checkReducedMotionPowerBlock(browser);
    console.log('Browser responsive, input, power, and HUD animation checks passed.');
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
