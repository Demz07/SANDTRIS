import { SoundEngine } from './audio.js';
import { InputController } from './controls.js';
import { requestGameFullscreen } from './fullscreen.js';
import { playProceduralIntro } from './intro.js';
import { ProceduralMusic } from './music.js';
import {
  injectProceduralUITheme,
  setElementPixelIcon,
  startProceduralBackdrop,
  startProceduralLogo,
} from './pixelUI.js';
import { renderMiniPiece, SandRenderer } from './renderer.js';
import { calculateFittedFontSize, calculatePlayfieldSize } from './layout.js';
import { HudEffects } from './hudEffects.js';
import { SAND_COLORS } from './palette.js';
import { GRID_H, GRID_W, POWER_MAX, SandEngine } from './sandEngine.js';

const BEST_SCORE_KEY = 'sandtris_pixel_best_v1';
const SFX_MUTE_KEY = 'sandtris_sfx_muted_v1';
const MUSIC_MUTE_KEY = 'sandtris_music_muted_v1';
const SFX_VOL_KEY = 'sandtris_sfx_vol_v1';
const MUSIC_VOL_KEY = 'sandtris_music_vol_v1';

const ui = {
  bgCanvas: document.getElementById('bg-canvas'),
  introOverlay: document.getElementById('intro-overlay'),
  introCanvas: document.getElementById('intro-canvas'),
  logoCanvas: document.getElementById('logo-canvas'),
  gameCanvas: document.getElementById('game-canvas'),
  stageWrap: document.getElementById('stage-wrap'),
  wellFrame: document.getElementById('well-frame'),
  nextCanvas: document.getElementById('next-canvas'),
  nextNextCanvas: document.getElementById('next-next-canvas'),
  holdCanvas: document.getElementById('hold-canvas'),

  scoreVal: document.getElementById('score-val'),
  scoreFloats: document.getElementById('score-floats'),
  bestVal: document.getElementById('best-val'),
  levelVal: document.getElementById('level-val'),
  comboBadge: document.getElementById('combo-badge'),
  powerMeter: document.getElementById('power-meter'),
  powerTrack: document.getElementById('power-track'),
  powerVal: document.getElementById('power-val'),

  overlayTitle: document.getElementById('overlay-title'),
  overlayPause: document.getElementById('overlay-pause'),
  overlayGameOver: document.getElementById('overlay-gameover'),

  finalScore: document.getElementById('final-score'),
  finalBest: document.getElementById('final-best'),
  finalClears: document.getElementById('final-clears'),
  finalLargest: document.getElementById('final-largest'),
  finalClutch: document.getElementById('final-clutch'),
  finalCombo: document.getElementById('final-combo'),
  newBestTag: document.getElementById('new-best-tag'),

  btnStart: document.getElementById('btn-start'),
  btnResume: document.getElementById('btn-resume'),
  btnRestartPause: document.getElementById('btn-restart-pause'),
  btnRestart: document.getElementById('btn-restart'),
  btnPause: document.getElementById('btn-pause'),
  btnMute: document.getElementById('btn-mute'),
  btnMusic: document.getElementById('btn-music'),
  btnPauseSfx: document.getElementById('btn-pause-sfx'),
  btnPauseBgm: document.getElementById('btn-pause-bgm'),
  pauseIcon: document.getElementById('pause-icon'),
  muteIcon: document.getElementById('mute-icon'),
  musicIcon: document.getElementById('music-icon'),
  pauseSfxIcon: document.getElementById('pause-sfx-icon'),
  pauseBgmIcon: document.getElementById('pause-bgm-icon'),
  pauseSfxLabel: document.getElementById('pause-sfx-label'),
  pauseBgmLabel: document.getElementById('pause-bgm-label'),
  sliderSfx: document.getElementById('slider-sfx'),
  sliderBgm: document.getElementById('slider-bgm'),

  btnLeft: document.getElementById('btn-left'),
  btnRight: document.getElementById('btn-right'),
  btnRotate: document.getElementById('btn-rotate'),
  btnSoftDrop: document.getElementById('btn-soft-drop'),
  btnHardDrop: document.getElementById('btn-hard-drop'),
  btnHold: document.getElementById('btn-hold'),
};

injectProceduralUITheme();
startProceduralBackdrop(ui.bgCanvas);
startProceduralLogo(ui.logoCanvas);

const audio = new SoundEngine();
const music = new ProceduralMusic(audio);

audio.setSfxVolume(loadNumberPref(SFX_VOL_KEY, 0.85));
audio.setMusicVolume(loadNumberPref(MUSIC_VOL_KEY, 0.75));
audio.setSfxMuted(loadBoolPref(SFX_MUTE_KEY, false));
audio.setMusicMuted(loadBoolPref(MUSIC_MUTE_KEY, false));

let gameState = 'title';
let bestScore = loadBestScore();
let beatHighScoreThisRun = false;

let rolledScore = 0;
let lastRenderedScore = -1;
let lastDisplayedLevel = -1;
let lastDisplayedBest = -1;
let lastPowerDisplayed = -1;

function loadBoolPref(key, fallback = false) {
  try {
    const val = localStorage.getItem(key);
    if (val === null) return fallback;
    return val === '1';
  } catch {
    return fallback;
  }
}

function saveBoolPref(key, value) {
  try {
    localStorage.setItem(key, value ? '1' : '0');
  } catch {
    // Ignore storage errors
  }
}

function loadNumberPref(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return fallback;
    const parsed = parseFloat(raw);
    return Number.isFinite(parsed) ? Math.max(0, Math.min(1, parsed)) : fallback;
  } catch {
    return fallback;
  }
}

function saveNumberPref(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Ignore storage errors
  }
}

function syncAudioButtons() {
  const sfxOff = audio.sfxMuted;
  const bgmOff = audio.musicMuted;
  const sfxPct = sfxOff ? 0 : Math.round(audio.sfxVolume * 100);
  const bgmPct = bgmOff ? 0 : Math.round(audio.musicVolume * 100);

  setElementPixelIcon(ui.muteIcon, sfxOff ? 'soundOff' : 'soundOn', sfxOff ? 'muted' : 'default');
  setElementPixelIcon(ui.musicIcon, bgmOff ? 'musicOff' : 'musicOn', bgmOff ? 'muted' : 'default');
  setElementPixelIcon(
    ui.pauseSfxIcon,
    sfxOff ? 'soundOff' : 'soundOn',
    sfxOff ? 'muted' : 'default'
  );
  setElementPixelIcon(
    ui.pauseBgmIcon,
    bgmOff ? 'musicOff' : 'musicOn',
    bgmOff ? 'muted' : 'default'
  );
  if (ui.pauseSfxLabel) {
    ui.pauseSfxLabel.textContent = sfxOff ? 'OFF' : `${sfxPct}%`;
    ui.pauseSfxLabel.classList.toggle('is-off', sfxOff);
  }
  if (ui.pauseBgmLabel) {
    ui.pauseBgmLabel.textContent = bgmOff ? 'OFF' : `${bgmPct}%`;
    ui.pauseBgmLabel.classList.toggle('is-off', bgmOff);
  }
  if (ui.sliderSfx) {
    ui.sliderSfx.value = String(sfxPct);
    ui.sliderSfx.style.setProperty('--val', `${sfxPct}%`);
  }
  if (ui.sliderBgm) {
    ui.sliderBgm.value = String(bgmPct);
    ui.sliderBgm.style.setProperty('--val', `${bgmPct}%`);
  }
}

function shouldMuffleMusic() {
  return gameState === 'paused' || gameState === 'gameover';
}

function ensureAudioAndMusic() {
  audio.unlock();
  if (!audio.musicMuted) {
    music.setPaused(shouldMuffleMusic());
    music.start();
  }
}

function triggerClassAnimation(el, className) {
  if (!el) return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

function spawnScoreChip(amount, kind = 'clear', combo = 1) {
  if (!ui.scoreFloats || amount < 10) return;
  const chip = document.createElement('span');
  chip.className = kind === 'combo' ? 'score-chip is-combo' : 'score-chip';
  chip.textContent = combo > 1 ? `+${amount} X${combo}` : `+${amount}`;
  ui.scoreFloats.appendChild(chip);
  setTimeout(() => chip.remove(), 920);
}

let hudEffects;
const engine = new SandEngine({
  onMove: (pan) => audio.playMove(pan),
  onRotate: (pan) => audio.playRotate(pan),
  onHold: () => {
    audio.playHold();
    syncPreviews();
  },
  onLand: (isHard, matchedColor, pan) => {
    audio.playLand(isHard, matchedColor, pan);
    audio.playSandDrop(isHard, pan);
    // The engine shifts its preview queue immediately after this callback.
    setTimeout(syncPreviews, 0);
  },
  onSoftDropTick: (pan) => audio.playSoftDropTick(pan),
  onSandFlow: (movedGrains) => audio.updateSandFlow(movedGrains),
  onScoreGain: (amount, kind, combo) => {
    if (kind === 'clear' || kind === 'combo' || kind === 'power') {
      spawnScoreChip(amount, kind, combo);
      triggerClassAnimation(ui.scoreVal, 'is-popping');
    }
  },
  onClearStart: (chain, count) => {
    audio.playClearStart(chain, count);
    updateComboBanner(chain, count);
    ui.wellFrame.classList.add('is-clearing');
  },
  onClearBurst: (chain, count, meta = {}) => {
    audio.playClearBurst(chain, count);
    ui.wellFrame.classList.remove('is-clearing');
    if (meta.isClutch) {
      showSpecialBanner('CLUTCH SAVE!', 'is-hot');
    } else if (meta.isMega) {
      showSpecialBanner('MEGA CLEAR!', 'is-amethyst');
    } else if (meta.praise && (chain > 1 || (meta.chain || 0) >= 2)) {
      const tag = (meta.chain || 0) >= 2 && meta.praise.length <= 9 ? `${meta.praise} X${meta.chain}` : meta.praise;
      showSpecialBanner(tag, 'is-hot');
    }
  },
  onChainChange: () => {
    if (!specialBannerActive) {
      refreshIdleBanner();
    }
  },
  onPowerCharge: (event) => hudEffects?.charge(event),
  onPowerReset: () => hudEffects?.reset(),
  onPowerReady: () => {
    showSpecialBanner('POWER TARGET SET!', 'is-amethyst');
    setTimeout(syncPreviews, 0);
  },
  onPowerMatch: () => {
    showSpecialBanner('POWER CLEAR READY!', 'is-amethyst');
    setTimeout(syncPreviews, 0);
  },
  onPowerClearStart: (count) => {
    audio.playClearStart(4, count);
    ui.wellFrame.classList.add('is-clearing');
    showSpecialBanner('POWER CLEAR!', 'is-amethyst');
  },
  onPowerClearBurst: (count, meta = {}) => {
    audio.playClearBurst(4, count);
    ui.wellFrame.classList.remove('is-clearing');
    showSpecialBanner(meta.isClutch ? 'CLUTCH POWER CLEAR!' : 'TARGET CLEAR!', 'is-amethyst');
    setTimeout(syncPreviews, 0);
  },
  onLevelUp: (level, unlockedColor) => {
    audio.playLevelUp(Boolean(unlockedColor));
    music.setIntensity(level);
    triggerClassAnimation(ui.levelVal, 'is-leveling');
    if (unlockedColor === 4) {
      showSpecialBanner('NEW: COBALT!', 'is-hot');
    } else if (unlockedColor === 5) {
      showSpecialBanner('NEW: AMETHYST!', 'is-amethyst');
    }
  },
  onSpeedUp: (tier) => {
    audio.playSpeedUp();
    showSpecialBanner('SPEED TIER ' + tier, 'is-hot');
  },
  onDanger: (ratio) => {
    audio.playDangerPulse(ratio);
  },
  onGameOver: () => {
    audio.playGameOver();
    music.setPaused(true);
    enterGameOver();
  },
});

hudEffects = new HudEffects({ gameCanvas: ui.gameCanvas, meter: ui.powerMeter });
const renderer = new SandRenderer(ui.gameCanvas);

const controls = new InputController({
  engine,
  canvas: ui.gameCanvas,
  buttons: {
    left: ui.btnLeft,
    right: ui.btnRight,
    rotate: ui.btnRotate,
    softDrop: ui.btnSoftDrop,
    hardDrop: ui.btnHardDrop,
    hold: ui.btnHold,
  },
  onUnlockAudio: () => ensureAudioAndMusic(),
  onPauseToggle: () => togglePause(),
  onMuteToggle: () => toggleSfxMute(),
  onMusicToggle: () => toggleMusicMute(),
  isPlaying: () => gameState === 'playing',
});

function loadBestScore() {
  try {
    return parseInt(localStorage.getItem(BEST_SCORE_KEY) || '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBestScore(value) {
  try {
    localStorage.setItem(BEST_SCORE_KEY, String(value));
  } catch {
    // Ignore private mode / quota
  }
}

let comboBannerResetTimer = 0;
let specialBannerActive = false;
let previousBestBeforeRun = 0;
let announcedNewBestThisRun = false;

function powerColorLabel(color) {
  return SAND_COLORS[color]?.name.toUpperCase() || 'COLOR';
}

let hudMeasureContext;

function measureHudText(element, fontSize) {
  if (!hudMeasureContext) {
    hudMeasureContext = document.createElement('canvas').getContext('2d');
  }
  if (!hudMeasureContext) return 0;
  const styles = getComputedStyle(element);
  hudMeasureContext.font = `${styles.fontStyle} ${styles.fontWeight} ${fontSize}px ${styles.fontFamily}`;
  return hudMeasureContext.measureText(element.textContent || '').width;
}

function fitHudNumber(element) {
  if (!element) return;
  // Reset first so a shorter score or a wider viewport can grow again.
  element.style.fontSize = '';
  const fontSize = parseFloat(getComputedStyle(element).fontSize);
  // Include the existing two-pixel text shadow in the safety margin.
  const availableWidth = element.getBoundingClientRect().width - 2;
  if (!Number.isFinite(fontSize) || availableWidth <= 0) return;

  let nextSize = fontSize;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const textWidth = measureHudText(element, nextSize);
    if (textWidth <= availableWidth || nextSize <= 1) break;
    const fitted = calculateFittedFontSize({
      fontSize: nextSize,
      availableWidth,
      textWidth,
    });
    if (fitted === nextSize) break;
    nextSize = fitted;
    element.style.fontSize = `${nextSize}px`;
  }
}

function fitHudNumbers() {
  fitHudNumber(ui.scoreVal);
  fitHudNumber(ui.bestVal);
  if (ui.powerVal.classList.contains('is-target')) fitHudNumber(ui.powerVal);
}

function refreshIdleBanner() {
  const chainActive = gameState === 'playing' && engine.chain >= 1 && engine.chainDropsLeft > 0;
  const hintActive = gameState === 'playing' && engine.nearBridgeColor > 0;
  const powerTargetActive =
    gameState === 'playing' && engine.powerTargetColor > 0 && !engine.powerClearActive;
  let text = 'BRIDGE L-TO-R';
  let isHot = false;
  let isAmethyst = false;

  if (powerTargetActive && engine.powerMatchComplete) {
    text = 'POWER CLEAR READY!';
    isAmethyst = true;
  } else if (chainActive) {
    const pips = '*'.repeat(engine.chainDropsLeft) + '.'.repeat(Math.max(0, 3 - engine.chainDropsLeft));
    text = `CHAIN X${engine.chain} [${pips}]`;
    isHot = true;
  } else if (hintActive) {
    const color = SAND_COLORS[engine.nearBridgeColor];
    text = `NEAR ${color.name.toUpperCase()} ${Math.round(engine.nearBridgeSpan * 100)}%`;
    isAmethyst = true;
  }

  if (ui.comboBadge.textContent !== text) ui.comboBadge.textContent = text;
  ui.comboBadge.classList.toggle('is-hot', isHot);
  ui.comboBadge.classList.toggle('is-amethyst', isAmethyst);
}

function showSpecialBanner(text, cls = 'is-hot') {
  clearTimeout(comboBannerResetTimer);
  specialBannerActive = true;
  ui.comboBadge.textContent = text;
  ui.comboBadge.classList.remove('is-hot', 'is-amethyst');
  void ui.comboBadge.offsetWidth;
  ui.comboBadge.classList.add(cls);
  comboBannerResetTimer = setTimeout(() => {
    specialBannerActive = false;
    refreshIdleBanner();
  }, 2200);
}

function updateComboBanner(chain, grainCount) {
  const text =
    chain >= 3
      ? `CHAIN X${chain}!`
      : chain === 2
        ? `CHAIN X2! +${grainCount}`
        : `CLEAR! +${grainCount}`;
  showSpecialBanner(text, 'is-hot');
}

function syncPreviews() {
  const targetColor = engine.powerClearActive ? 0 : engine.powerTargetColor;
  renderMiniPiece(ui.nextCanvas, engine.nextPiece, false, engine.nextPiece?.color === targetColor);
  renderMiniPiece(
    ui.nextNextCanvas,
    engine.nextNextPiece,
    false,
    engine.nextNextPiece?.color === targetColor,
  );
  renderMiniPiece(
    ui.holdCanvas,
    engine.holdPiece,
    false,
    engine.holdPiece?.color === targetColor,
  );
}

function syncPowerHud() {
  const progress = Math.round(engine.powerProgress);
  const hasTarget = engine.powerTargetColor > 0 && !engine.powerClearActive;
  const armed = engine.powerQueued && hasTarget;
  const targetText = hasTarget
    ? engine.powerMatchComplete
      ? 'READY!'
      : `MATCH ${powerColorLabel(engine.powerTargetColor)}`
    : `${progress}%`;

  hudEffects.sync(
    engine.powerProgress,
    engine.powerTargetColor || engine.lastPowerTargetColor || 1,
  );
  // ARIA always reflects the engine. The block fills are a cosmetic, ordered
  // presentation of the same charge snapshots and may arrive a moment later.
  const visualReady = hudEffects.progress >= POWER_MAX;
  if (progress !== lastPowerDisplayed || targetText !== ui.powerVal.textContent) {
    lastPowerDisplayed = progress;
    ui.powerVal.textContent = targetText;
    ui.powerTrack.setAttribute('aria-valuenow', String(progress));
  }
  ui.powerVal.classList.toggle('is-target', hasTarget);
  ui.powerMeter.classList.toggle('is-ready', visualReady);
  ui.powerMeter.classList.toggle('is-armed', hasTarget);
  ui.powerMeter.classList.toggle(
    'is-match-complete',
    armed && engine.powerMatchComplete && visualReady,
  );
  ui.powerTrack.setAttribute(
    'aria-valuetext',
    hasTarget
      ? engine.powerMatchComplete
        ? 'Power clear ready after the sand settles'
        : engine.powerQueued
          ? `Match ${powerColorLabel(engine.powerTargetColor)} to activate the target-color clear after the sand settles`
          : `Match ${powerColorLabel(engine.powerTargetColor)} on a matching pile to charge the power meter`
      : `${progress}%`,
  );
  ui.powerMeter.title = hasTarget
    ? engine.powerMatchComplete
      ? 'Power clear pending: waiting for the sand to settle'
      : engine.powerQueued
        ? `Match ${powerColorLabel(engine.powerTargetColor)} on a matching pile to activate the target-color clear after the sand settles`
        : `Match ${powerColorLabel(engine.powerTargetColor)} on a matching pile to charge the power meter`
    : 'Charge with matching landings and wall-to-wall bridge clears';
  // Fit after the armed/ready classes have settled the header's flex layout.
  if (hasTarget) fitHudNumber(ui.powerVal);
}

function syncHud(dt = 0.016) {
  if (engine.score > bestScore) {
    bestScore = engine.score;
    beatHighScoreThisRun = true;
    saveBestScore(bestScore);
    if (previousBestBeforeRun > 0 && !announcedNewBestThisRun) {
      announcedNewBestThisRun = true;
      audio.playNewBest();
      showSpecialBanner('NEW BEST!', 'is-hot');
    }
  }

  if (rolledScore < engine.score) {
    const gap = engine.score - rolledScore;
    const step = Math.max(1, Math.ceil(gap * Math.min(1, dt * 16)));
    rolledScore = Math.min(engine.score, rolledScore + step);
  } else if (rolledScore > engine.score) {
    rolledScore = engine.score;
  }

  if (rolledScore !== lastRenderedScore) {
    lastRenderedScore = rolledScore;
    ui.scoreVal.textContent = rolledScore.toLocaleString();
    fitHudNumber(ui.scoreVal);
  }
  if (bestScore !== lastDisplayedBest) {
    lastDisplayedBest = bestScore;
    ui.bestVal.textContent = bestScore.toLocaleString();
    fitHudNumber(ui.bestVal);
  }
  if (engine.level !== lastDisplayedLevel) {
    lastDisplayedLevel = engine.level;
    ui.levelVal.textContent = String(engine.level);
  }

  ui.wellFrame.classList.toggle('is-danger', engine.hasDangerSand && gameState === 'playing');
  if (!specialBannerActive) refreshIdleBanner();
  syncPowerHud();
}

function setOverlays({ title = false, pause = false, gameover = false }) {
  ui.overlayTitle.classList.toggle('hidden', !title);
  ui.overlayPause.classList.toggle('hidden', !pause);
  ui.overlayGameOver.classList.toggle('hidden', !gameover);
}

function startNewGame() {
  // Also runs on the PLAY button click, so a game started after exiting
  // fullscreen re-enters it while we still have user activation.
  requestGameFullscreen();
  audio.stopSandSounds();
  audio.unlock();
  audio.playStart();
  music.setIntensity(1);
  music.setPaused(false);
  if (!audio.musicMuted) {
    music.start();
  }

  controls.stopAll();
  beatHighScoreThisRun = false;
  previousBestBeforeRun = bestScore;
  announcedNewBestThisRun = false;
  specialBannerActive = false;
  rolledScore = 0;
  lastRenderedScore = -1;
  engine.reset();
  hudEffects.reset(0, engine.powerTargetColor);
  gameState = 'playing';
  setOverlays({});
  ui.wellFrame.classList.remove('is-danger', 'is-clearing');
  setElementPixelIcon(ui.pauseIcon, 'pause', 'default');
  refreshIdleBanner();
  syncPreviews();
  syncHud(0.016);
}

function togglePause() {
  if (gameState !== 'playing' && gameState !== 'paused') return;
  audio.unlock();
  audio.playClick();
  if (gameState === 'playing') {
    gameState = 'paused';
    audio.stopSandSounds();
    music.setPaused(true);
    controls.stopAll();
    setOverlays({ pause: true });
    setElementPixelIcon(ui.pauseIcon, 'play', 'default');
  } else {
    gameState = 'playing';
    music.setPaused(false);
    if (!audio.musicMuted) music.start();
    setOverlays({});
    setElementPixelIcon(ui.pauseIcon, 'pause', 'default');
  }
}

function toggleSfxMute() {
  audio.unlock();
  const muted = audio.toggleSfxMute();
  saveBoolPref(SFX_MUTE_KEY, muted);
  saveNumberPref(SFX_VOL_KEY, audio.sfxVolume);
  syncAudioButtons();
  if (!muted) audio.playClick();
}

function toggleMusicMute() {
  audio.unlock();
  const muted = audio.toggleMusicMute();
  saveBoolPref(MUSIC_MUTE_KEY, muted);
  saveNumberPref(MUSIC_VOL_KEY, audio.musicVolume);
  if (!muted) {
    music.setPaused(shouldMuffleMusic());
    music.start();
  }
  syncAudioButtons();
  if (!audio.sfxMuted) audio.playClick();
}

function enterGameOver() {
  audio.stopSandSounds();
  gameState = 'gameover';
  controls.stopAll();
  rolledScore = engine.score;
  syncHud(0.016);
  ui.wellFrame.classList.remove('is-danger', 'is-clearing');
  ui.finalScore.textContent = engine.score.toLocaleString();
  ui.finalBest.textContent = bestScore.toLocaleString();
  ui.finalClears.textContent = String(engine.clears);
  ui.finalLargest.textContent = String(engine.largestClear);
  ui.finalClutch.textContent = String(engine.clutchSaves);
  ui.finalCombo.textContent = `${Math.max(1, engine.bestChain)}X`;
  ui.newBestTag.classList.toggle('hidden', !beatHighScoreThisRun || engine.score === 0);
  setOverlays({ gameover: true });
}

function resizePlayfield() {
  // Measure the stage CONTENT box and the real frame borders. The pure helper
  // keeps tiny/landscape viewports from being forced into an overflowing size.
  const stage = ui.stageWrap;
  const styles = getComputedStyle(stage);
  const padX =
    (parseFloat(styles.paddingLeft) || 0) + (parseFloat(styles.paddingRight) || 0);
  const padY =
    (parseFloat(styles.paddingTop) || 0) + (parseFloat(styles.paddingBottom) || 0);
  const contentW = Math.max(0, stage.clientWidth - padX);
  const contentH = Math.max(0, stage.clientHeight - padY);
  const frameStyles = getComputedStyle(ui.wellFrame);
  const frameWidth =
    (parseFloat(frameStyles.borderLeftWidth) || 0) +
    (parseFloat(frameStyles.borderRightWidth) || 0);
  const frameHeight =
    (parseFloat(frameStyles.borderTopWidth) || 0) +
    (parseFloat(frameStyles.borderBottomWidth) || 0);
  const mobileScale = parseFloat(styles.getPropertyValue('--playfield-scale')) || 1;
  const size = calculatePlayfieldSize({
    contentWidth: contentW,
    contentHeight: contentH,
    frameWidth,
    frameHeight,
    gridWidth: GRID_W,
    gridHeight: GRID_H,
    scale: mobileScale,
  });

  ui.gameCanvas.style.width = `${size.width}px`;
  ui.gameCanvas.style.height = `${size.height}px`;
  fitHudNumbers();
}

ui.btnStart.addEventListener('click', startNewGame);
ui.btnResume.addEventListener('click', togglePause);
ui.btnRestartPause.addEventListener('click', startNewGame);
ui.btnRestart.addEventListener('click', startNewGame);
ui.btnPause.addEventListener('click', togglePause);
ui.btnMute.addEventListener('click', toggleSfxMute);
ui.btnMusic.addEventListener('click', toggleMusicMute);
ui.btnPauseSfx.addEventListener('click', toggleSfxMute);
ui.btnPauseBgm.addEventListener('click', toggleMusicMute);

let lastSliderTick = 0;
ui.sliderSfx?.addEventListener('input', (event) => {
  audio.unlock();
  const pct = Number(event.target.value) || 0;
  audio.setSfxVolume(pct / 100);
  saveNumberPref(SFX_VOL_KEY, audio.sfxVolume);
  saveBoolPref(SFX_MUTE_KEY, audio.sfxMuted);
  syncAudioButtons();
  const now = performance.now();
  if (!audio.sfxMuted && now - lastSliderTick > 110) {
    lastSliderTick = now;
    audio.playClick();
  }
});

ui.sliderBgm?.addEventListener('input', (event) => {
  audio.unlock();
  const pct = Number(event.target.value) || 0;
  audio.setMusicVolume(pct / 100);
  saveNumberPref(MUSIC_VOL_KEY, audio.musicVolume);
  saveBoolPref(MUSIC_MUTE_KEY, audio.musicMuted);
  if (!audio.musicMuted) {
    music.setPaused(shouldMuffleMusic());
    music.start();
  }
  syncAudioButtons();
});

window.addEventListener('resize', resizePlayfield);
document.addEventListener('fullscreenchange', resizePlayfield);
document.addEventListener('webkitfullscreenchange', resizePlayfield);
if (typeof ResizeObserver !== 'undefined') {
  new ResizeObserver(resizePlayfield).observe(ui.stageWrap);
}
window.addEventListener('orientationchange', () => setTimeout(resizePlayfield, 120));
const mobileLayoutQuery = window.matchMedia('(max-width: 639px)');
mobileLayoutQuery.addEventListener?.('change', resizePlayfield);

syncAudioButtons();
ui.bestVal.textContent = bestScore.toLocaleString();
syncPreviews();
syncPowerHud();
refreshIdleBanner();
resizePlayfield();
// The pixel font may arrive after the first layout pass. Re-fit once it is
// ready so the fallback font cannot leave an overflowing score behind.
document.fonts?.ready?.then(fitHudNumbers);
document.fonts?.addEventListener?.('loadingdone', fitHudNumbers);

let introCompleted = false;

function resumeMusicIfActive() {
  if (!introCompleted || audio.musicMuted) return;
  if (audio.ctx && audio.ctx.state !== 'running') {
    audio.unlock();
  }
  music.setPaused(shouldMuffleMusic());
  if (!music.running) {
    music.start(0.25);
  }
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    resumeMusicIfActive();
  }
});
window.addEventListener('focus', resumeMusicIfActive);
window.addEventListener('pageshow', resumeMusicIfActive);
window.addEventListener('pointerdown', resumeMusicIfActive, { passive: true });
window.addEventListener('click', resumeMusicIfActive, { passive: true });
window.addEventListener('keydown', resumeMusicIfActive, { passive: true });

playProceduralIntro({
  overlay: ui.introOverlay,
  canvas: ui.introCanvas,
  audio,
  onComplete: () => {
    introCompleted = true;
    resizePlayfield();
    music.setIntensity(1);
    music.setPaused(shouldMuffleMusic());
    if (!audio.musicMuted) {
      music.start(0.45);
    }
  },
});


// Live visual keycap press highlights for Desktop Keyboard Guide
const desktopKeyMap = new Map();
document.querySelectorAll('[data-key-codes]').forEach((el) => {
  const codes = (el.getAttribute('data-key-codes') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const code of codes) {
    if (!desktopKeyMap.has(code)) desktopKeyMap.set(code, []);
    desktopKeyMap.get(code).push(el);
  }
});

function setKeycapActive(code, active) {
  const list = desktopKeyMap.get(code);
  if (!list) return;
  for (const el of list) {
    el.classList.toggle('is-active', active);
  }
}

window.addEventListener('keydown', (e) => setKeycapActive(e.code, true), { passive: true });
window.addEventListener('keyup', (e) => setKeycapActive(e.code, false), { passive: true });
window.addEventListener('blur', () => {
  desktopKeyMap.forEach((list) => list.forEach((el) => el.classList.remove('is-active')));
});

// Register offline-first PWA Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

let lastFrame = performance.now();
function loop(now) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;

  if (gameState === 'playing') {
    engine.update(dt);
    syncHud(dt);
  }

  renderer.render(engine, now);
}

requestAnimationFrame(loop);
