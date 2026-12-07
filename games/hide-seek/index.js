/**
 * Game: 숫자 숨바꼭질 (NUMBER HIDE & SEEK)
 *
 * Modelled on the "かくれんぼ" room of Fuji-Q Highland's 絶望要塞: one wall screen is
 * covered in tilted letter tiles, and every tile hides a 3-digit number behind it.
 * When a round starts every number is out; then they duck behind their tiles a few at
 * a time and keep peeking out again. The player is told which numbers to find and
 * answers with the LETTER of the tile hiding each number (tap the tile, or type it).
 *
 * Difficulty is fully configurable on an in-game setup screen (mode `setup`): six
 * presets (EASY … GOD) or custom tile count, reveal time, hide batch/interval, peek time
 * and time limit — see ./settings.js. Built for a single screen (e.g. a wall display).
 */
import { bindClock, bindScore, frameDeltaMs } from '../../js/core/clock.js';
import { shuffleSeeded } from '../../js/core/seed.js';
import { mountSetupScreen } from '../../js/core/setup-screen.js';
import { TOUCH_HIT_SLOP, WRONG_INPUT_COOLDOWN_MS } from '../../js/core/rules.js';
import {
  HIDE_SEEK_DEFAULT_PRESET,
  HIDE_SEEK_PRESETS,
  HIDE_SEEK_FIELDS,
  TILE_GRID,
  hideSeekModeId,
  matchHideSeekPreset,
  hideSeekModeLabel,
  parseHideSeekMode,
} from './settings.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
const HANGUL = '가나다라마바사아자차카타파하'.split('');
const PERFECT_BONUS = 500;
// A wrong answer costs time, so guessing is never free
const WRONG_PENALTY_SEC = 3;
const LAST_MODE_PREF = 'hideSeekLastMode';

// Timings (seconds, game clock — everything stops while paused)
const END_OVERLAY_SEC = 1.6;
const PEEK_EASE_SEC = 0.18; // how long a number takes to spring out / slide back in
const DANGER_TIME_SEC = 10;

// Game feel ("juice"): short, readable reactions — never enough to hide the wall
const FX = {
  introSec: 0.45, // tiles spring onto the wall in a wave from the centre
  introSpreadSec: 0.35,
  hoverScale: 0.07,
  pressMs: 140,
  popMs: 520, // a found letter's tiles bounce
  shakeMs: 380, // a wrong tile wobbles
  burstMs: 520, // ring that expands from a found tile
  floaterMs: 950, // "+120", "-3초" text
  flyMs: 430, // found letter flies from the wall into its box
  screenShakeMs: 240,
  screenShakePx: 7,
  sparksPerTile: 7,
  maxSparks: 260,
  clearWaveMs: 600,
};

// Spinning spiral background (INSANE / GOD or the custom toggle)
const SPIRAL_SPACING = 110; // distance between two white bands, logical px
const SPIRAL_SPEED = 0.65; // rad/s

// Logical wall size: the short side is fixed and the long side follows the screen's
// aspect ratio, so the wall always fills the display. Portrait screens swap the grid.
const WALL_SHORT_SIDE = 900;
const PORTRAIT_ASPECT = 0.87;
const WALL_PAD = 46;
const TILE_HALF_FACTOR = 0.235;
const NUM_RISE_FACTOR = 1.55;
const NUM_SIZE_FACTOR = 0.27;

/** Points per found number grow with tile density, shorter reveal, and hidden ratio. */
function basePoints(settings) {
  const density = settings.tiles / 24; // 1 … 5.25
  const speed = 5 / settings.revealSec; // 1 … 3.3
  const hiddenRatio = settings.hideBatch / 9; // 0.11 … 1.0
  const duty = settings.hideSec / (settings.hideSec + settings.peekSec);
  return Math.round((200 + 60 * density + 60 * speed) * (1 + hiddenRatio * duty) * (settings.spiral ? 1.2 : 1));
}

/**
 * Pure deterministic generator: same rng seed + settings → same letters, numbers,
 * tilts, rotation order and targets on every device. One wall per game.
 * @param {() => number} rng
 * @param {object} settings - parsed values from parseHideSeekMode()
 */
export function generateHideSeekRun(rng, settings) {
  const [cols, rows] = TILE_GRID[settings.tiles];
  const count = cols * rows;
  const { hideBatch } = settings;
  const symbols = settings.hangul ? [...LETTERS, ...HANGUL] : LETTERS;
  // Every symbol owns exactly one number, so duplicate letters hide the same number
  const numberPool = shuffleSeeded(
    rng,
    Array.from({ length: 1000 }, (_, n) => String(n).padStart(3, '0'))
  );
  const numberOf = Object.fromEntries(symbols.map((sym, i) => [sym, numberPool[i]]));
  const tiles = Array.from({ length: count }, (_, index) => {
    const letter = symbols[Math.floor(rng() * symbols.length)];
    return { index, letter, number: numberOf[letter] };
  }).map((tile) => ({
    ...tile,
    angle: Math.round((rng() - 0.5) * 86),
    size: 0.72 + rng() * 0.28, // fraction of the cell
    jx: (rng() - 0.5) * 0.72, // wide scatter inside and across cells
    jy: (rng() - 0.5) * 0.68,
    hideRank: tile.index,
  }));
  // Numbers disappear in non-overlapping round-robin batches of `hideBatch`, in a seeded order
  shuffleSeeded(rng, tiles).forEach((tile, rank) => {
    tile.hideRank = rank;
  });
  // `targetCount` different symbols to find
  const seen = new Set();
  const targets = shuffleSeeded(rng, tiles)
    .filter((tile) => !seen.has(tile.letter) && seen.add(tile.letter))
    .slice(0, settings.targetCount)
    .map((tile) => ({ number: tile.number, letter: tile.letter, solved: false }));
  return { cols, rows, count, hideBatch, tiles, targets };
}

/**
 * Returns 0 (hidden behind tile) … 1 (fully visible) at time `t`.
 * Each wave staggers its tiles, then leaves the whole wall visible for `peekSec`.
 */
export function tilePeekAt(wall, settings, tile, t) {
  if (t < PEEK_EASE_SEC) return Math.max(0, Math.min(1, t / PEEK_EASE_SEC));
  if (t < settings.revealSec) return 1;

  const { hideSec, peekSec } = settings;
  const { hideBatch, count } = wall;
  const stagger = Math.min(0.16, hideSec / (2 * hideBatch));
  const waveDuration = hideSec + (hideBatch - 1) * stagger + peekSec;
  const cycle = Math.ceil(count / hideBatch) * waveDuration;
  const elapsed = t - settings.revealSec;

  // Before a tile's first scheduled turn, keep it visible (never hide all `b` on start)
  const firstStart = Math.floor(tile.hideRank / hideBatch) * waveDuration
    + (tile.hideRank % hideBatch) * stagger;
  if (elapsed <= firstStart) return 1;

  const localT = (elapsed - firstStart) % cycle;
  if (localT >= hideSec) return 1;

  const ease = Math.min(PEEK_EASE_SEC, hideSec * 0.4);
  if (localT < ease) return 1 - localT / ease;
  if (localT > hideSec - ease) return 1 - (hideSec - localT) / ease;
  return 0;
}

/** Canvas colours come from the shared design tokens so the wall matches the shell. */
function readPalette(el) {
  const css = getComputedStyle(el);
  const pick = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  return {
    neon: pick('--neon-emerald', '#3fbf92'),
    danger: pick('--neon-crimson', '#e06767'),
    gold: pick('--neon-gold', '#d9a21b'),
    text: pick('--text-on-image', '#f6f8fc'),
    // Deep green wall, like the reference photo: lit in the middle, darker at the edges
    wallCenter: '#1e4a3f',
    wallEdge: '#0e241f',
    tile: '#e9eee9',
    tileShade: '#d9e2dc',
    tileRim: '#ffffff',
    tileInset: 'rgba(60, 72, 68, 0.5)',
    tileGlow: 'rgba(225, 255, 240, 0.32)',
    letter: '#28302c',
    solvedLetter: '#0f6e4f',
    number: '#f4faf6',
    numberGlow: 'rgba(200, 255, 230, 0.7)',
  };
}

const clamp01 = (t) => Math.max(0, Math.min(1, t));
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
/** Overshoots a little before settling — the "spring" in pops and peeks. */
function easeOutBack(t) {
  const c1 = 1.70158;
  return 1 + (c1 + 1) * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

/** `rgba()` of a hex colour, for fading feedback colours. */
function withAlpha(hex, a) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex.trim());
  if (!m) return hex;
  return `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${a})`;
}

function roundedRect(g, x, y, w, h, r) {
  g.beginPath();
  if (typeof g.roundRect === 'function') g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h);
}

/** One-line plain-language summary of a set of values. */
function describe(s) {
  const extras = [s.hangul ? '한글 포함' : '', s.spiral ? '회오리 배경' : ''].filter(Boolean).join(' · ');
  const limit = s.play === 1 ? '' : ` · 제한 ${s.timeSec}초`;
  return `타일 ${s.tiles}개 · 정답 ${s.targetCount}개 · 처음 ${s.revealSec}초 공개 · 최대 ${s.hideBatch}개가 ${s.hideSec}초씩 숨음 · 매번 ${s.peekSec}초 동안 모두 공개${limit}${extras ? ` · ${extras}` : ''}`;
}

/**
 * @param {HTMLElement} container
 * @param {object} ctx
 * @returns {{ unmount: () => void, idle?: boolean }}
 */
export function mount(container, ctx) {
  const settings = parseHideSeekMode(ctx.mode);
  return settings ? mountGame(container, ctx, settings) : mountSetup(container, ctx);
}

function mountSetup(container, ctx) {
  return mountSetupScreen(container, ctx, {
    gameId: 'hide-seek',
    title: '숫자 숨바꼭질 · 난이도',
    intro: '숨어 있는 숫자들의 <b>글자</b>를 맞히세요.',
    fields: HIDE_SEEK_FIELDS,
    presets: HIDE_SEEK_PRESETS,
    defaultPreset: HIDE_SEEK_DEFAULT_PRESET,
    presetMeta: (p) => `타일 ${p.tiles} · 정답 ${p.targetCount}개 · 최대 숨김 ${p.hideBatch}개`,
    describe,
    parseMode: parseHideSeekMode,
    modeId: hideSeekModeId,
    matchPreset: matchHideSeekPreset,
    prefKey: LAST_MODE_PREF,
    playSwitch: {
      label: '혼자 (개별 확인)',
      desc: '글자를 입력하면 한 칸씩 바로 판정',
      partyDesc: '세 답을 모두 입력한 뒤 한 번에 확인',
    },
    disabledText: (field, values) => field.key === 'timeSec' && values.play === 1 ? '사용 안 함' : null,
  });
}

/* ============================================================================
 * The game: one wall, three numbers to find in any order
 * ========================================================================== */
function mountGame(container, ctx, settings) {
  const isParty = settings.play === 1;
  const wall = generateHideSeekRun(ctx.rng, settings);
  const { targets } = wall;
  const pts = basePoints(settings);

  const root = document.createElement('div');
  root.className = `game-root game-hide-seek df-play${isParty ? ' is-party' : ''}`;
  root.toggleAttribute('data-dense', wall.count >= 72);
  root.innerHTML = `
    <header class="df-console">
      <div class="df-stats" ${isParty ? 'hidden' : ''}>
        <span class="pm-score" data-pm-score></span>
        <span class="pm-timer" data-pm-timer>--:--</span>
      </div>
      <div class="df-targets" data-df-targets>
        ${targets
          .map(
            (t, i) => `
          <label class="df-target" data-target="${i}">
            <span class="df-target__num">${t.number}</span>
            <input class="df-target__box" data-box="${i}" maxlength="1" autocomplete="off" spellcheck="false" ${isParty ? 'form="df-answer-form"' : ''}
              aria-label="${t.number}을(를) 숨긴 글자" />
          </label>`
          )
          .join('')}
      </div>
      <div class="df-actions">
        <form id="df-answer-form" class="df-party-check" data-party-form ${isParty ? '' : 'hidden'}>
          <button type="submit" class="btn-neon-primary" data-party-check disabled>정답 확인</button>
        </form>
        <button type="button" class="btn-neon-ghost" data-df-hint>힌트 보기</button>
        ${isParty ? '<p class="df-feedback" data-party-feedback role="status"></p>' : ''}
      </div>
      <div class="df-timebar" aria-hidden="true" ${isParty ? 'hidden' : ''}><span data-df-timebar></span></div>
    </header>
    <div class="df-wall-wrap" data-df-wrap${settings.spiral ? ' data-spiral' : ''}>
      <canvas class="df-wall" data-df-canvas aria-label="글자 타일 벽. 숫자를 숨긴 타일을 누르세요."></canvas>
      <div class="df-overlay" data-df-overlay hidden>
        <h2 class="df-overlay__title" data-df-overlay-title></h2>
        <p class="df-overlay__body" data-df-overlay-body></p>
      </div>
    </div>
  `;
  container.appendChild(root);

  const boxes = [...root.querySelectorAll('[data-box]')];
  const partyForm = root.querySelector('[data-party-form]');
  const partyCheck = root.querySelector('[data-party-check]');
  const partyFeedback = root.querySelector('[data-party-feedback]');
  const hintButton = root.querySelector('[data-df-hint]');
  let composing = false;
  const slots = boxes.map((b) => b.closest('.df-target'));
  const timebarEl = root.querySelector('[data-df-timebar]');
  const setTimer = bindClock(root.querySelector('[data-pm-timer]'));
  const setScore = bindScore(root.querySelector('[data-pm-score]'));
  const wrapEl = root.querySelector('[data-df-wrap]');
  const canvas = root.querySelector('[data-df-canvas]');
  const overlayEl = root.querySelector('[data-df-overlay]');
  const overlayTitleEl = root.querySelector('[data-df-overlay-title]');
  const overlayBodyEl = root.querySelector('[data-df-overlay-body]');
  const g = canvas.getContext('2d');
  const color = readPalette(root);
  const finePointer = !window.matchMedia?.('(pointer: coarse)').matches;
  const reduceMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

  // --- Run state ---------------------------------------------------------------
  let phase = 'play'; // play | clear | fail | ended
  let clock = 0; // seconds since numbers appeared (drives reveal, hiding, peeking)
  let phaseClock = 0;
  let penaltySec = 0;
  let activeMs = 0; // drives every animation; frozen while paused
  let playMs = 0; // time actually spent playing (the result's time)
  let activeBox = 0; // the box a tapped tile answers
  let score = 0;
  let streak = 0;
  let mistakes = 0;
  let cooldownUntil = 0; // activeMs; blocks rapid-fire guessing after a miss
  let solved = 0;
  let hintedTile = -1;
  let hintCursor = 0;
  let spin = 0;
  const solvedLetters = new Set();

  // --- Juice state ---------------------------------------------------------------
  const tileAnims = new Map(); // tileIndex -> { kind: 'pop' | 'shake', t0, tint }
  const hoverMix = new Float32Array(wall.tiles.length); // 0…1 per tile, eased
  let hoverTile = -1;
  let press = null; // { tile, t0 }
  let bursts = []; // { x, y, r, t0, tint }
  let sparks = []; // { x, y, vx, vy, life, max, tint, size }
  let floaters = []; // { text, x, y, t0, tint, size }
  let screenShake = null; // { t0, amp }
  let endMix = 0; // 0 → 1 as the wall dims after a time-out

  let isPaused = false;
  let finished = false;
  let unmounted = false;
  let rafId = 0;
  let lastTs = performance.now();

  // --- Wall geometry ---------------------------------------------------------------
  let logical = { w: 1600, h: WALL_SHORT_SIDE };
  let portrait = false;
  let view = { scale: 1, ox: 0, oy: 0, cssW: 1, cssH: 1, dpr: 1 };
  let geometry = []; // tile index -> { x, y, half, angleRad, cell, introDelay }
  let gradients = null; // cached per logical size

  function buildGeometry() {
    const cols = portrait ? wall.rows : wall.cols;
    const rows = portrait ? wall.cols : wall.rows;
    const cellW = (logical.w - WALL_PAD * 2) / cols;
    const cellH = (logical.h - WALL_PAD * 2) / rows;
    const cell = Math.min(cellW, cellH);
    const maxDist = Math.hypot(logical.w / 2, logical.h / 2);
    const numSize = cell * NUM_SIZE_FACTOR;
    const numHalfW = numSize * 1.15;
    const numHalfH = numSize * 0.62;
    const pts = wall.tiles.map((tile) => {
      const i = tile.index;
      const c = portrait ? Math.floor(i / wall.cols) : i % wall.cols;
      const row = portrait ? i % wall.cols : Math.floor(i / wall.cols);
      // Staggered row/col offsets + wide seeded jitter break up the grid lines
      const staggerX = row % 2 === 1 ? 0.16 : -0.16;
      const staggerY = c % 2 === 1 ? 0.14 : -0.14;
      const half = cell * tile.size * TILE_HALF_FACTOR;
      const angleRad = (tile.angle * Math.PI) / 180;
      // Axis-aligned half-extent of the rotated square tile
      const tileBoxHalf = half * (Math.abs(Math.cos(angleRad)) + Math.abs(Math.sin(angleRad))) + cell * 0.02;
      return {
        x: WALL_PAD + (c + 0.5 + staggerX + tile.jx) * cellW,
        y: WALL_PAD + (row + 0.6 + staggerY + tile.jy) * cellH,
        half,
        angleRad,
        tileR: half * Math.SQRT2 + cell * 0.025,
        tileBoxHalf,
        numOffsetY: half * NUM_RISE_FACTOR + numSize * 0.35,
      };
    });

    const clampBounds = (p) => {
      const padX = Math.max(WALL_PAD + p.tileBoxHalf, WALL_PAD + numHalfW);
      const padTop = WALL_PAD + p.numOffsetY + numHalfH;
      const padBot = WALL_PAD + p.tileBoxHalf;
      p.x = Math.max(padX, Math.min(logical.w - padX, p.x));
      p.y = Math.max(padTop, Math.min(logical.h - padBot, p.y));
    };

    const separateBoxes = (a, ax, ay, ahw, ahh, b, bx, by, bhw, bhh) => {
      const dx = bx - ax;
      const dy = by - ay;
      const ox = ahw + bhw - Math.abs(dx);
      const oy = ahh + bhh - Math.abs(dy);
      if (ox <= 0 || oy <= 0) return;
      if (ox < oy) {
        const sx = (dx >= 0 ? 1 : -1) * ox * 0.5;
        a.x -= sx;
        b.x += sx;
      } else {
        const sy = (dy >= 0 ? 1 : -1) * oy * 0.5;
        a.y -= sy;
        b.y += sy;
      }
    };

    // Relaxation pass: prevent overlap between tiles, between numbers, and between a tile and another's number
    for (let iter = 0; iter < 24; iter++) {
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 1; j < pts.length; j++) {
          const a = pts[i];
          const b = pts[j];
          // 1) Rotated tile vs rotated tile
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const minSep = a.tileR + b.tileR;
          const distSq = dx * dx + dy * dy;
          if (distSq < minSep * minSep) {
            const dist = Math.sqrt(distSq) || 0.001;
            const push = (minSep - dist) * 0.5;
            const ux = dx / dist;
            const uy = dy / dist;
            a.x -= ux * push;
            a.y -= uy * push;
            b.x += ux * push;
            b.y += uy * push;
          }
          // 2) Number A vs Tile B & Number B vs Tile A
          separateBoxes(a, a.x, a.y - a.numOffsetY, numHalfW, numHalfH, b, b.x, b.y, b.tileBoxHalf, b.tileBoxHalf);
          separateBoxes(b, b.x, b.y - b.numOffsetY, numHalfW, numHalfH, a, a.x, a.y, a.tileBoxHalf, a.tileBoxHalf);
          // 3) Number A vs Number B
          separateBoxes(a, a.x, a.y - a.numOffsetY, numHalfW, numHalfH, b, b.x, b.y - b.numOffsetY, numHalfW, numHalfH);
        }
      }
      for (let i = 0; i < pts.length; i++) clampBounds(pts[i]);
    }

    geometry = pts.map((p) => ({
      x: p.x,
      y: p.y,
      half: p.half,
      angleRad: p.angleRad,
      cell,
      // 0…1 distance from the centre: the intro and the clear wave ripple outward
      ring: Math.hypot(p.x - logical.w / 2, p.y - logical.h / 2) / maxDist,
    }));
    gradients = null;
  }

  function resize() {
    const rect = wrapEl.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const aspect = rect.width / rect.height;
    portrait = aspect < PORTRAIT_ASPECT;
    const next = portrait
      ? { w: WALL_SHORT_SIDE, h: Math.round(WALL_SHORT_SIDE / Math.max(aspect, 0.45)) }
      : { w: Math.round(WALL_SHORT_SIDE * Math.min(Math.max(aspect, 1), 2.6)), h: WALL_SHORT_SIDE };
    if (next.w !== logical.w || next.h !== logical.h || geometry.length === 0) {
      logical = next;
      buildGeometry();
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.min(rect.width / logical.w, rect.height / logical.h);
    view = {
      scale,
      ox: (rect.width - logical.w * scale) / 2,
      oy: (rect.height - logical.h * scale) / 2,
      cssW: rect.width,
      cssH: rect.height,
      dpr,
    };
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
  }

  /** Where logical point (x, y) is on the page — for DOM effects that leave the wall. */
  function toClient(x, y) {
    const rect = canvas.getBoundingClientRect();
    return { x: rect.left + view.ox + x * view.scale, y: rect.top + view.oy + y * view.scale };
  }

  // --- DOM sync --------------------------------------------------------------------
  const remainingSec = () => Math.max(0, settings.timeSec - clock - penaltySec);

  function syncStatus() {
    if (!isParty) {
      const remaining = remainingSec();
      timebarEl.style.setProperty('--df-time', (remaining / settings.timeSec).toFixed(4));
      timebarEl.dataset.state = remaining <= DANGER_TIME_SEC ? 'danger' : 'normal';
      setTimer(remaining);
    }
    setScore(score);
  }

  function showHint() {
    if (isPaused || finished || phase !== 'play') return;
    const openTargets = targets.filter((target) => !target.solved);
    if (!openTargets.length) return;
    // Hints never inspect entered answers, so they cannot disclose partial correctness.
    const target = openTargets[hintCursor % openTargets.length];
    hintCursor += 1;
    hintedTile = wall.tiles.find((tile) => tile.letter === target.letter).index;
    slots.forEach((slot, i) => slot.classList.toggle('is-hinted', targets[i] === target));
    ctx.audio.playHint();
  }

  function showOverlay(title, body, tone) {
    overlayTitleEl.textContent = title;
    overlayBodyEl.textContent = body;
    overlayEl.dataset.tone = tone;
    overlayEl.hidden = false;
  }

  /** Restarts a one-shot CSS animation class. */
  function replayClass(el, cls) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  const firstOpenBox = () => targets.findIndex((t) => !t.solved);

  function focusBox(i, moveFocus = finePointer) {
    activeBox = i;
    slots.forEach((slot, k) => slot.classList.toggle('is-active', k === i && !targets[k].solved));
    if (moveFocus && i >= 0) boxes[i].focus({ preventScroll: true });
  }

  // --- Effects -----------------------------------------------------------------------
  function addFloater(text, x, y, tint, size = 40) {
    // Keep the text on the wall even above a top-row tile (it rises ~46 px)
    floaters.push({ text, x, y: Math.max(y, size + 60), t0: activeMs, tint, size });
  }

  function addBurst(tileIndex, tint, delayMs = 0) {
    const p = geometry[tileIndex];
    bursts.push({ x: p.x, y: p.y, r: p.half, t0: activeMs + delayMs, tint });
    if (reduceMotion) return;
    for (let k = 0; k < FX.sparksPerTile && sparks.length < FX.maxSparks; k += 1) {
      const a = Math.random() * Math.PI * 2;
      const v = 220 + Math.random() * 260;
      sparks.push({
        x: p.x,
        y: p.y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 120,
        life: 0,
        max: 0.45 + Math.random() * 0.3,
        delay: delayMs / 1000,
        tint,
        size: 3 + Math.random() * 4,
      });
    }
  }

  function shakeScreen(amp = FX.screenShakePx) {
    if (!reduceMotion) screenShake = { t0: activeMs, amp };
  }

  /** The found letter flies from the wall into its answer box, which pops on landing. */
  function flyToBox(i, tileIndex, letter) {
    const slot = slots[i];
    if (reduceMotion || typeof document.body.animate !== 'function') {
      replayClass(slot, 'is-landed');
      return;
    }
    const p = geometry[tileIndex];
    const from = toClient(p.x, p.y);
    const to = boxes[i].getBoundingClientRect();
    const base = root.getBoundingClientRect();
    const fly = document.createElement('span');
    fly.className = 'df-fly';
    fly.textContent = letter;
    root.appendChild(fly);
    const dx = to.left + to.width / 2 - from.x;
    const dy = to.top + to.height / 2 - from.y;
    fly.style.left = `${from.x - base.left}px`;
    fly.style.top = `${from.y - base.top}px`;
    const anim = fly.animate(
      [
        { transform: 'translate(-50%, -50%) scale(1.25)', opacity: 1 },
        { transform: `translate(calc(-50% + ${dx * 0.55}px), calc(-50% + ${dy * 0.45 - 40}px)) scale(1.1)`, opacity: 1, offset: 0.55 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(0.8)`, opacity: 0.9 },
      ],
      { duration: FX.flyMs, easing: 'cubic-bezier(0.5, 0, 0.75, 0.6)' }
    );
    anim.onfinish = () => {
      fly.remove();
      if (!unmounted) replayClass(slot, 'is-landed');
    };
  }

  // --- Flow --------------------------------------------------------------------------
  function finishRun(cleared) {
    ctx.completeGame({
      ranked: !isParty,
      score,
      timeMs: Math.round(playMs),
      cleared,
      resultDelayMs: END_OVERLAY_SEC * 1000,
      details: [
        { value: `🔢 ${solved}/${targets.length} 숫자` },
        { value: `⏱ ${(playMs / 1000).toFixed(1)}초` },
        { value: isParty ? '🤝 세 답 함께 확인' : `❌ 오답 ${mistakes}회` },
        { value: `🎚 ${hideSeekModeLabel(ctx.mode)}` },
      ],
    });
  }

  function endPhase(next) {
    phase = next;
    phaseClock = 0;
    hoverTile = -1;
    canvas.style.cursor = '';
    boxes.forEach((b) => {
      b.disabled = true;
    });
    if (next === 'clear') {
      const bonus = isParty ? 0 : Math.round(remainingSec() * 60) + (mistakes === 0 ? PERFECT_BONUS : 0);
      score += bonus;
      // Celebration: every tile bounces in a wave from the centre
      for (const tile of wall.tiles) {
        const p = geometry[tile.index];
        tileAnims.set(tile.index, { kind: 'pop', t0: activeMs + p.ring * FX.clearWaveMs, tint: color.neon });
        if (solvedLetters.has(tile.letter)) addBurst(tile.index, color.neon, p.ring * FX.clearWaveMs);
      }
      showOverlay('모두 찾았습니다!', isParty ? targets.map((t) => `${t.number} → ${t.letter}`).join('   ·   ') : `남은 시간 보너스 +${bonus.toLocaleString('en-US')}`, 'success');
    } else {
      shakeScreen(10);
      showOverlay('시간 초과!', `${solved}/${targets.length}개 찾음`, 'danger');
    }
    partyCheck.disabled = true;
    hintButton.disabled = true;
    syncStatus();
    finishRun(next === 'clear');
  }

  /** Answers target `i` with `letter`; `tileIndex` is set when a tile was tapped. */
  function answer(i, letter, tileIndex = -1) {
    if (finished || isPaused || phase !== 'play') return;
    const target = targets[i];
    if (!target || target.solved) return;
    const box = boxes[i];
    const slot = slots[i];
    if (isParty) {
      box.value = letter;
      partyFeedback.textContent = '';
      partyCheck.disabled = composing || boxes.some((b) => !b.value.trim());
      const empty = boxes.findIndex((b) => !b.value.trim());
      focusBox(empty >= 0 ? empty : (i + 1) % boxes.length, tileIndex < 0 || finePointer);
      return;
    }
    if (activeMs < cooldownUntil) {
      box.value = '';
      return;
    }
    if (letter === target.letter) {
      target.solved = true;
      if (wall.tiles[hintedTile]?.letter === target.letter) {
        hintedTile = -1;
        slots.forEach((s) => s.classList.remove('is-hinted'));
      }
      solved += 1;
      streak += 1;
      const gained = pts + (streak >= 2 ? 60 * Math.min(streak, 9) : 0);
      score += gained;
      ctx.audio.playMatch(streak);
      box.value = target.letter;
      box.disabled = true;
      slot.classList.add('is-solved');
      solvedLetters.add(target.letter);
      // Every tile with this letter bounces and bursts, nearest to the tap first
      const origin = tileIndex >= 0 ? geometry[tileIndex] : null;
      let flyFrom = tileIndex;
      for (const tile of wall.tiles) {
        if (tile.letter !== target.letter) continue;
        if (flyFrom < 0) flyFrom = tile.index;
        const p = geometry[tile.index];
        const delay = origin ? Math.min(220, Math.hypot(p.x - origin.x, p.y - origin.y) * 0.25) : 0;
        tileAnims.set(tile.index, { kind: 'pop', t0: activeMs + delay, tint: color.neon });
        addBurst(tile.index, color.neon, delay);
      }
      const at = geometry[flyFrom];
      addFloater(`+${gained}`, at.x, at.y - at.half * 2.2, color.neon, 44);
      if (streak >= 2) addFloater(`${streak} COMBO`, at.x, at.y - at.half * 2.2 - 46, color.gold, 28);
      flyToBox(i, flyFrom, target.letter);
      if (solved >= targets.length) endPhase('clear');
      else focusBox(firstOpenBox(), tileIndex < 0 || finePointer);
    } else {
      penaltySec += WRONG_PENALTY_SEC;
      cooldownUntil = activeMs + WRONG_INPUT_COOLDOWN_MS;
      streak = 0;
      mistakes += 1;
      ctx.audio.playError();
      box.value = '';
      replayClass(slot, 'is-wrong');
      replayClass(timebarEl.parentElement, 'is-hit');
      shakeScreen();
      if (tileIndex >= 0) {
        const p = geometry[tileIndex];
        tileAnims.set(tileIndex, { kind: 'shake', t0: activeMs, tint: color.danger });
        addFloater(`-${WRONG_PENALTY_SEC}초`, p.x, p.y - p.half * 2.2, color.danger, 40);
      } else {
        addFloater(`${letter} 아님  -${WRONG_PENALTY_SEC}초`, logical.w / 2, logical.h - 80, color.danger, 40);
      }
    }
    syncStatus();
  }

  // --- Drawing ---------------------------------------------------------------------
  /** 0 (hidden behind the tile) … 1 (fully out above it) at time `t`. */
  function peekAmount(tile, t) {
    return tilePeekAt(wall, settings, tile, t);
  }

  /** Black-and-white spiral turning so the bands flow toward the centre. */
  function drawSpiral() {
    g.fillStyle = '#0b0b0b';
    g.fillRect(0, 0, logical.w, logical.h);
    const cx = logical.w / 2;
    const cy = logical.h / 2;
    const k = SPIRAL_SPACING / (Math.PI * 2);
    const maxTheta = Math.hypot(logical.w, logical.h) / 2 / k + Math.PI * 2;
    g.save();
    g.strokeStyle = '#f2f2f2';
    g.lineWidth = SPIRAL_SPACING / 2;
    g.lineCap = 'butt';
    g.beginPath();
    for (let th = 0; th <= maxTheta; th += 0.06) {
      const r = k * th;
      const a = th + spin;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (th === 0) g.moveTo(x, y);
      else g.lineTo(x, y);
    }
    g.stroke();
    g.restore();
  }

  function ensureGradients() {
    if (gradients) return gradients;
    const cx = logical.w / 2;
    const cy = logical.h / 2;
    const far = Math.hypot(cx, cy);
    const wallGrad = g.createRadialGradient(cx, cy * 0.85, 0, cx, cy, far);
    wallGrad.addColorStop(0, color.wallCenter);
    wallGrad.addColorStop(1, color.wallEdge);
    const vignette = g.createRadialGradient(cx, cy, far * 0.45, cx, cy, far);
    vignette.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vignette.addColorStop(1, 'rgba(0, 0, 0, 0.38)');
    const danger = g.createRadialGradient(cx, cy, far * 0.5, cx, cy, far);
    danger.addColorStop(0, withAlpha(color.danger, 0));
    danger.addColorStop(1, withAlpha(color.danger, 0.5));
    gradients = { wallGrad, vignette, danger };
    return gradients;
  }

  function drawWall() {
    const grads = ensureGradients();
    if (settings.spiral) {
      drawSpiral();
    } else {
      g.fillStyle = grads.wallGrad;
      g.fillRect(0, 0, logical.w, logical.h);
    }
  }

  /** Frame, vignette and the low-time pulse — drawn over the tiles. */
  function drawFrame() {
    const grads = ensureGradients();
    g.fillStyle = grads.vignette;
    g.fillRect(0, 0, logical.w, logical.h);
    if (!isParty && phase === 'play' && remainingSec() <= DANGER_TIME_SEC) {
      const beat = 0.5 + 0.5 * Math.sin((activeMs / 1000) * Math.PI * 2 * 1.4);
      g.save();
      g.globalAlpha = 0.25 + 0.35 * beat;
      g.fillStyle = grads.danger;
      g.fillRect(0, 0, logical.w, logical.h);
      g.restore();
    }
    g.save();
    g.strokeStyle = withAlpha(color.neon, 0.7);
    g.lineWidth = 3;
    g.shadowColor = color.neon;
    g.shadowBlur = 18;
    roundedRect(g, 9, 9, logical.w - 18, logical.h - 18, 14);
    g.stroke();
    g.restore();
  }

  /** Scale and extra rotation of a tile from the intro, hover, press and feedback. */
  function tileMotion(tile, p) {
    let scale = 1;
    let rot = 0;
    let tint = null;
    let tintMix = 0;
    if (!reduceMotion) {
      const t = (clock - p.ring * FX.introSpreadSec) / FX.introSec;
      if (t < 1) scale *= easeOutBack(clamp01(t));
    }
    scale *= 1 + FX.hoverScale * hoverMix[tile.index];
    if (press && press.tile === tile.index) {
      const k = (activeMs - press.t0) / FX.pressMs;
      if (k < 1) scale *= 1 - 0.1 * (1 - k);
    }
    const anim = tileAnims.get(tile.index);
    if (anim) {
      const dur = anim.kind === 'pop' ? FX.popMs : FX.shakeMs;
      const k = (activeMs - anim.t0) / dur;
      if (k >= 1) {
        tileAnims.delete(tile.index);
      } else if (k >= 0) {
        tint = anim.tint;
        tintMix = 1 - k;
        if (anim.kind === 'pop') scale *= 1 + (reduceMotion ? 0 : 0.32) * Math.sin(Math.PI * k) * (1 - k * 0.4);
        else if (!reduceMotion) rot = Math.sin(k * Math.PI * 7) * (1 - k) * 0.2;
      }
    }
    return { scale, rot, tint, tintMix };
  }

  /**
   * Tile + number styled after the real wall: a back-lit, light panel with a white rim
   * and a thin inner frame, an upright light-weight letter, and a small glowing
   * number that springs out from behind it.
   */
  function drawTile(tile, p, peekRaw) {
    const m = tileMotion(tile, p);
    if (m.scale < 0.02) return;
    const s = p.half * m.scale;
    const done = solvedLetters.has(tile.letter);
    const hinted = tile.index === hintedTile && !done;
    const hover = hoverMix[tile.index];
    const peek = done ? 0 : peekRaw * clamp01(m.scale);

    // Number first, so the tile covers it until it springs up and out from behind
    if (peek > 0.01) {
      const rise = p.half * NUM_RISE_FACTOR * easeOutBack(peek);
      const size = Math.round(p.cell * NUM_SIZE_FACTOR);
      g.save();
      g.globalAlpha = Math.min(1, peek * 1.4);
      g.font = `700 ${size}px "Space Grotesk", "Pretendard Variable", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      if (settings.spiral) {
        // A dark tag keeps the light number readable over the white spiral bands
        const w = g.measureText(tile.number).width + size * 0.6;
        g.fillStyle = 'rgba(10, 10, 10, 0.88)';
        roundedRect(g, p.x - w / 2, p.y - rise - size * 0.98, w, size * 1.25, size * 0.3);
        g.fill();
      }
      g.shadowColor = color.numberGlow;
      g.shadowBlur = size * 0.24;
      g.fillStyle = color.number;
      g.fillText(tile.number, p.x, p.y - rise);
      g.restore();
    }

    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.angleRad + m.rot);
    // Back-lit glow: brighter under the cursor and while reacting
    g.shadowColor = hinted ? color.gold : m.tint ? withAlpha(m.tint, 0.5 + 0.5 * m.tintMix) : color.tileGlow;
    g.shadowBlur = s * (0.3 + 0.35 * hover + 0.9 * m.tintMix);
    g.shadowOffsetY = s * 0.06;
    // Panel with a soft top-lit shade
    const shade = g.createLinearGradient(0, -s, 0, s);
    shade.addColorStop(0, hinted ? '#fff0a6' : color.tile);
    shade.addColorStop(1, hinted ? '#ffd35c' : color.tileShade);
    g.fillStyle = shade;
    roundedRect(g, -s, -s, s * 2, s * 2, s * 0.16);
    g.fill();
    g.shadowColor = 'transparent';
    // White rim, or the feedback colour while reacting
    g.lineWidth = s * (0.09 + 0.07 * m.tintMix);
    g.strokeStyle = hinted ? color.gold : m.tint && m.tintMix > 0.05 ? m.tint : color.tileRim;
    g.stroke();
    // Thin inner frame — green once its letter is found
    g.lineWidth = Math.max(1, s * (done ? 0.07 : 0.045));
    g.strokeStyle = hinted ? color.gold : done ? color.neon : color.tileInset;
    roundedRect(g, -s * 0.72, -s * 0.72, s * 1.44, s * 1.44, s * 0.08);
    g.stroke();
    g.restore();

    // Upright, light-weight letter
    g.fillStyle = hinted ? '#553b00' : done ? color.solvedLetter : color.letter;
    g.font = `${done ? 700 : 500} ${Math.round(s * 0.92)}px "Space Grotesk", "Pretendard Variable", "Noto Sans KR", sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(tile.letter, p.x, p.y + s * 0.04);
  }

  function drawEffects(dt) {
    // Rings
    bursts = bursts.filter((b) => activeMs - b.t0 < FX.burstMs);
    for (const b of bursts) {
      const k = (activeMs - b.t0) / FX.burstMs;
      if (k < 0) continue;
      g.save();
      g.globalAlpha = 1 - k;
      g.strokeStyle = b.tint;
      g.lineWidth = 2 + 6 * (1 - k);
      g.beginPath();
      g.arc(b.x, b.y, b.r * (1.1 + 1.8 * easeOutCubic(k)), 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
    // Sparks
    for (const sp of sparks) {
      if (sp.delay > 0) {
        sp.delay -= dt;
        continue;
      }
      sp.life += dt;
      sp.vx *= 0.96;
      sp.vy = sp.vy * 0.96 + 900 * dt;
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
    }
    sparks = sparks.filter((sp) => sp.life < sp.max);
    for (const sp of sparks) {
      if (sp.delay > 0) continue;
      g.globalAlpha = 1 - sp.life / sp.max;
      g.fillStyle = sp.tint;
      g.fillRect(sp.x - sp.size / 2, sp.y - sp.size / 2, sp.size, sp.size);
    }
    g.globalAlpha = 1;
    // Floating text
    floaters = floaters.filter((f) => activeMs - f.t0 < FX.floaterMs);
    for (const f of floaters) {
      const k = (activeMs - f.t0) / FX.floaterMs;
      const pop = easeOutBack(clamp01(k / 0.25));
      g.save();
      g.globalAlpha = k < 0.6 ? 1 : 1 - (k - 0.6) / 0.4;
      g.translate(f.x, f.y - 46 * easeOutCubic(k));
      g.scale(pop, pop);
      g.font = `800 ${f.size}px "Outfit", "Pretendard Variable", sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineJoin = 'round';
      g.lineWidth = f.size * 0.18;
      g.strokeStyle = 'rgba(6, 18, 14, 0.85)';
      g.strokeText(f.text, 0, 0);
      g.fillStyle = f.tint;
      g.fillText(f.text, 0, 0);
      g.restore();
    }
  }

  function draw(dt) {
    const { scale, ox, oy, dpr } = view;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, view.cssW, view.cssH);
    let sx = 0;
    let sy = 0;
    if (screenShake) {
      const k = (activeMs - screenShake.t0) / FX.screenShakeMs;
      if (k >= 1) screenShake = null;
      else {
        sx = (Math.random() * 2 - 1) * screenShake.amp * (1 - k);
        sy = (Math.random() * 2 - 1) * screenShake.amp * (1 - k);
      }
    }
    g.setTransform(dpr * scale, 0, 0, dpr * scale, dpr * (ox + sx * scale), dpr * (oy + sy * scale));
    drawWall();
    const showNumbers = phase === 'play';
    g.save();
    if (endMix > 0) g.globalAlpha = 1 - 0.55 * endMix;
    for (const tile of wall.tiles) {
      drawTile(tile, geometry[tile.index], showNumbers ? peekAmount(tile, clock) : 0);
    }
    g.restore();
    drawFrame();
    drawEffects(dt);
  }

  // --- Loop ------------------------------------------------------------------------
  function step(now) {
    if (unmounted) return;
    const dt = frameDeltaMs(now, lastTs) / 1000;
    lastTs = now;
    const running = !isPaused && !finished;

    if (running) {
      activeMs += dt * 1000;
      if (settings.spiral && !reduceMotion) spin += dt * SPIRAL_SPEED;
      for (let i = 0; i < hoverMix.length; i += 1) {
        const goal = i === hoverTile ? 1 : 0;
        if (hoverMix[i] !== goal) {
          hoverMix[i] += (goal - hoverMix[i]) * Math.min(1, dt * 14);
          if (Math.abs(goal - hoverMix[i]) < 0.01) hoverMix[i] = goal;
        }
      }
      if (phase === 'play') {
        clock += dt;
        playMs += dt * 1000;
        if (!isParty) {
          const remaining = remainingSec();
          if (remaining <= 5 && Math.ceil(remaining) !== Math.ceil(remaining + dt)) ctx.audio.playTick();
          if (remaining <= 0) endPhase('fail');
        }
        if (phase === 'play') syncStatus();
      } else {
        phaseClock += dt;
        if (phase === 'fail') endMix = Math.min(1, endMix + dt * 2.5);
        if (phaseClock >= END_OVERLAY_SEC) finished = true;
      }
    }
    if (running) draw(dt);
    if (!finished) rafId = requestAnimationFrame(step);
  }

  // --- Input -----------------------------------------------------------------------
  function tileAt(clientX, clientY, isTouch) {
    const rect = canvas.getBoundingClientRect();
    const lx = (clientX - rect.left - view.ox) / view.scale;
    const ly = (clientY - rect.top - view.oy) / view.scale;
    const slop = isTouch ? TOUCH_HIT_SLOP * Math.min(logical.w, logical.h) : 0;
    let nearest = -1;
    let nearestDistance = slop;
    // Prefer a direct hit before considering any nearby touch targets.
    for (let i = geometry.length - 1; i >= 0; i -= 1) {
      const p = geometry[i];
      const dx = lx - p.x;
      const dy = ly - p.y;
      const cos = Math.cos(-p.angleRad);
      const sin = Math.sin(-p.angleRad);
      const ux = dx * cos - dy * sin;
      const uy = dx * sin + dy * cos;
      if (Math.abs(ux) <= p.half && Math.abs(uy) <= p.half) return i;
      if (isTouch) {
        const distance = Math.hypot(Math.max(0, Math.abs(ux) - p.half), Math.max(0, Math.abs(uy) - p.half));
        if (distance < nearestDistance) {
          nearest = i;
          nearestDistance = distance;
        }
      }
    }
    return nearest;
  }

  const onWallClick = (e) => {
    if (isPaused || phase !== 'play') return;
    const idx = tileAt(e.clientX, e.clientY, e.pointerType === 'touch' || (!e.pointerType && !finePointer));
    if (idx < 0) return;
    press = { tile: idx, t0: activeMs };
    if (targets[activeBox]?.solved) activeBox = firstOpenBox();
    if (activeBox >= 0) answer(activeBox, wall.tiles[idx].letter, idx);
    if (finePointer && activeBox >= 0) boxes[activeBox].focus({ preventScroll: true });
  };

  const onPointerMove = (e) => {
    if (e.pointerType !== 'mouse' || phase !== 'play') return;
    const idx = tileAt(e.clientX, e.clientY, false);
    if (idx === hoverTile) return;
    hoverTile = idx;
    canvas.style.cursor = idx >= 0 ? 'pointer' : 'default';
  };

  const onPointerLeave = () => {
    hoverTile = -1;
  };

  /** A box holds one symbol; party mode waits for the combined confirmation. */
  function checkBox(i) {
    if (finished || isPaused || phase !== 'play') return;
    const box = boxes[i];
    const value = [...box.value.trim().toUpperCase()].pop() || '';
    box.value = value;
    if (isParty) partyFeedback.textContent = '';
    if (!value) {
      if (isParty) partyCheck.disabled = true;
      return;
    }
    if (!LETTERS.includes(value) && !HANGUL.includes(value)) {
      box.value = '';
      if (isParty) partyCheck.disabled = true;
      replayClass(slots[i], 'is-wrong');
      addFloater('알파벳이나 가~하 한 글자만', logical.w / 2, logical.h - 80, color.danger, 34);
      return;
    }
    answer(i, value);
  }

  const onBoxInput = (e) => {
    if (e.isComposing) return; // Hangul is checked when composition ends
    checkBox(Number(e.target.dataset.box));
  };
  const onBoxComposing = () => {
    composing = true;
    if (isParty) partyCheck.disabled = true;
  };
  const onBoxComposed = (e) => {
    composing = false;
    checkBox(Number(e.target.dataset.box));
  };
  const onPartySubmit = (e) => {
    e.preventDefault();
    if (!isParty || isPaused || finished || phase !== 'play' || composing) return;
    const answers = boxes.map((b) => b.value.trim().toUpperCase());
    if (answers.some((value) => !value)) return;
    if (!targets.every((target, i) => target.letter === answers[i])) {
      ctx.audio.playError();
      partyFeedback.textContent = '오답입니다.';
      return;
    }
    solved = targets.length;
    score = pts * solved;
    targets.forEach((target, i) => {
      target.solved = true;
      solvedLetters.add(target.letter);
      slots[i].classList.remove('is-active');
      slots[i].classList.add('is-solved');
    });
    partyFeedback.textContent = '정답입니다!';
    ctx.audio.playMatch(1);
    endPhase('clear');
  };
  const onBoxFocus = (e) => {
    focusBox(Number(e.target.dataset.box), false);
    e.target.select();
  };
  const onSlotAnimEnd = (e) => e.currentTarget.classList.remove('is-wrong', 'is-landed');

  const offPause = ctx.onPause((paused) => {
    isPaused = paused;
    if (!paused) lastTs = performance.now();
  });

  const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(resize) : null;
  resizeObserver?.observe(wrapEl);
  window.addEventListener('resize', resize);
  canvas.addEventListener('click', onWallClick);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerleave', onPointerLeave);
  partyForm.addEventListener('submit', onPartySubmit);
  hintButton.addEventListener('click', showHint);
  for (const box of boxes) {
    box.addEventListener('input', onBoxInput);
    box.addEventListener('compositionend', onBoxComposed);
    box.addEventListener('compositionstart', onBoxComposing);
    box.addEventListener('focus', onBoxFocus);
  }
  for (const slot of slots) slot.addEventListener('animationend', onSlotAnimEnd);

  resize();
  focusBox(0);
  syncStatus();
  rafId = requestAnimationFrame(step);

  return {
    unmount() {
      unmounted = true;
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      window.removeEventListener('resize', resize);
      offPause();
      canvas.removeEventListener('click', onWallClick);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerleave', onPointerLeave);
      partyForm.removeEventListener('submit', onPartySubmit);
      hintButton.removeEventListener('click', showHint);
      for (const box of boxes) {
        box.removeEventListener('input', onBoxInput);
        box.removeEventListener('compositionend', onBoxComposed);
        box.removeEventListener('compositionstart', onBoxComposing);
        box.removeEventListener('focus', onBoxFocus);
      }
      for (const slot of slots) slot.removeEventListener('animationend', onSlotAnimEnd);
    },
  };
}
