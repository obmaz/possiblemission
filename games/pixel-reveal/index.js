/**
 * Game: 모자이크 줌아웃 (PIXEL REVEAL)
 *
 * Locally optimized 4:3 pictures start heavily pixelated and sharpen smoothly over
 * `revealSec` seconds. Faster guesses earn higher speed bonuses.
 * - Solo (`play: 0`): 4 choices (+ keys 1-4), speed bonus, instant full-picture reveal on solve.
 * - Party (`play: 1`): Shared-screen projector mode with Freeze (`F`), Reveal (`Space`),
 *   Next (`Enter`/`→`).
 */
import { bindClock, bindScore, frameDeltaMs } from '../../js/core/clock.js';
import { isGameShortcut } from '../../js/core/dom.js';
import { pickSeeded, shuffleSeeded } from '../../js/core/seed.js';
import { WRONG_INPUT_COOLDOWN_MS } from '../../js/core/rules.js';
import { mountSetupScreen } from '../../js/core/setup-screen.js';
import { closeModal, openModal } from '../../js/core/ui.js';
import { REVEAL_ITEMS } from './items.js';
import {
  PIXEL_REVEAL_DEFAULT_PRESET,
  PIXEL_REVEAL_FIELDS,
  PIXEL_REVEAL_PRESETS,
  encodePixelRevealPicks,
  matchPixelRevealPreset,
  parsePixelRevealMode,
  pixelRevealModeId,
  pixelRevealPicksOf,
} from './settings.js';

export { REVEAL_ITEMS };

const LAST_MODE_PREF = 'pixelRevealLastMode';
const FEEDBACK_MS = 1050;
const ANSWER_WINDOW_SEC = 3;
const CANVAS_W = 800;
const CANVAS_H = 600;

/**
 * Places `settings.picks` (from the setup screen's image picker) into the round list,
 * honoring any pinned round number, then fills the rest with a seeded random draw.
 * `picks` entries pointing at an unknown id, or past `settings.rounds`, are dropped.
 */
function pickRoundItems(rng, settings) {
  const total = settings.rounds;
  const byId = new Map(REVEAL_ITEMS.map((it) => [it.id, it]));
  const seenIds = new Set();
  const picks = (settings.picks || []).filter((p) => byId.has(p.id) && !seenIds.has(p.id) && seenIds.add(p.id));

  const slots = new Array(total).fill(null);
  const floating = [];
  for (const p of picks) {
    const idx = p.position - 1;
    if (idx >= 0 && idx < total && !slots[idx]) slots[idx] = byId.get(p.id);
    else floating.push(p);
  }

  const usedIds = new Set(slots.filter(Boolean).map((it) => it.id));
  const openIndexes = shuffleSeeded(rng, slots.map((_, i) => i).filter((i) => !slots[i]));
  for (const p of floating) {
    if (usedIds.has(p.id) || openIndexes.length === 0) continue;
    slots[openIndexes.shift()] = byId.get(p.id);
    usedIds.add(p.id);
  }

  const filler = shuffleSeeded(rng, REVEAL_ITEMS.filter((it) => !usedIds.has(it.id)));
  let next = 0;
  for (let i = 0; i < total; i += 1) if (!slots[i]) slots[i] = filler[next++];
  return slots;
}

/** Deterministic round sequence and 4-choice options for a given seed + settings. */
export function generatePixelRevealRun(rng, settings) {
  const picked = pickRoundItems(rng, settings);
  return picked.map((item) => {
    // 여러 이미지가 같은 라벨을 쓸 수 있으므로 보기는 라벨 기준으로 고른다.
    const otherLabels = (items) => [...new Set(items.map((x) => x.label))].filter((l) => l !== item.label);
    const sameCat = otherLabels(REVEAL_ITEMS.filter((x) => x.category === item.category));
    const pool = sameCat.length >= 3 ? sameCat : otherLabels(REVEAL_ITEMS);
    const distractors = pickSeeded(rng, pool, 3);
    const choices = shuffleSeeded(rng, [item.label, ...distractors]).map((label) => ({
      label,
      isCorrect: label === item.label,
    }));
    return { item, choices };
  });
}

function describe(s) {
  const playTxt = s.play === 1 ? '다같이 한 화면 진행' : '혼자 선택지 도전';
  const answerWindow = s.play === 0 ? ` · 선명해진 뒤 ${ANSWER_WINDOW_SEC}초까지 선택 가능` : '';
  return `${playTxt} · ${s.rounds}문제 · ${s.revealSec}초간 선명해짐 (${s.startGrid}칸 시작)${answerWindow}`;
}

export function mount(container, ctx) {
  const settings = parsePixelRevealMode(ctx.mode);
  return settings ? mountGame(container, ctx, { ...settings, picks: pixelRevealPicksOf(ctx.mode) }) : mountSetup(container, ctx);
}

const CATEGORY_LABEL = { animal: '동물', food: '음식', landmark: '랜드마크', nature: '자연', vehicle: '탈것', object: '사물', custom: '기타' };

/**
 * Lets the player pin specific images into the round list before starting: each pick is
 * either "랜덤" (guaranteed to appear, order unspecified) or a fixed round number. Picks
 * live outside the stepper `fields` — `modeId`/`parseMode` below carry them as a mode-id
 * suffix (see settings.js) so they survive a shared link without becoming a difficulty axis.
 */
function mountSetup(container, ctx) {
  const validIds = new Set(REVEAL_ITEMS.map((it) => it.id));
  const restoreFrom = ctx.previousMode ?? ctx.storage.getPref(LAST_MODE_PREF, '');
  let picks = pixelRevealPicksOf(restoreFrom).filter((p) => validIds.has(p.id));
  let currentRounds = (PIXEL_REVEAL_PRESETS.find((p) => p.id === PIXEL_REVEAL_DEFAULT_PRESET) ?? PIXEL_REVEAL_PRESETS[0]).rounds;
  let renderPicker = () => {};

  const setup = mountSetupScreen(container, ctx, {
    gameId: 'pixel-reveal',
    title: '모자이크 줌아웃 · 난이도',
    intro: `선명해지는 <b>그림의 정체</b>를 맞히세요. <a href="${new URL('./credits.html', import.meta.url).href}" target="_blank" rel="noopener">사진 출처</a>`,
    fields: PIXEL_REVEAL_FIELDS,
    presets: PIXEL_REVEAL_PRESETS,
    defaultPreset: PIXEL_REVEAL_DEFAULT_PRESET,
    presetMeta: (p) => `${p.rounds}문제 · ${p.revealSec}초 · ${p.startGrid}칸`,
    describe: (values) => describe(values) + (picks.length ? ` · 지정 이미지 ${picks.length}개` : ''),
    parseMode: parsePixelRevealMode,
    modeId: (values) => encodePixelRevealPicks(pixelRevealModeId(values), picks),
    matchPreset: matchPixelRevealPreset,
    prefKey: LAST_MODE_PREF,
    playSwitch: true,
    onChange: (values) => {
      currentRounds = values.rounds;
      renderPicker();
    },
  });

  const pickerEl = document.createElement('div');
  pickerEl.className = 'pr-pick';
  pickerEl.innerHTML = `
    <div class="pr-pick__head">
      <span class="setup-field__label">정답으로 꼭 넣을 이미지</span>
      <span class="pr-pick__count" data-pr-pick-count></span>
    </div>
    <button type="button" class="setup-stepper__btn pr-pick__open" data-pr-pick-open>+ 이미지 선택</button>
    <ul class="pr-pick__list" data-pr-pick-list></ul>
  `;
  setup.optionsEl.appendChild(pickerEl);

  const listEl = pickerEl.querySelector('[data-pr-pick-list]');
  const countEl = pickerEl.querySelector('[data-pr-pick-count]');
  const pickCountText = () => `${picks.length} / ${currentRounds}개 지정됨`;

  function positionOptionsHtml(selected) {
    const options = ['<option value="0">랜덤</option>'];
    for (let n = 1; n <= currentRounds; n += 1) options.push(`<option value="${n}"${selected === n ? ' selected' : ''}>${n}번째</option>`);
    return options.join('');
  }

  // Rebuilds the grid's checked state in place, so toggling inside the modal doesn't reopen it.
  function syncGridChecks(gridEl) {
    const pickedIds = new Set(picks.map((p) => p.id));
    const isFull = picks.length >= currentRounds;
    for (const card of gridEl.querySelectorAll('[data-pick-card]')) {
      const checked = pickedIds.has(card.dataset.pickCard);
      card.setAttribute('aria-pressed', String(checked));
      card.disabled = !checked && isFull;
    }
  }

  function openPickerModal() {
    const grid = document.createElement('div');
    grid.className = 'pr-pick-modal';
    const countLine = document.createElement('p');
    countLine.className = 'pr-pick-modal__count';
    grid.appendChild(countLine);
    const groups = new Map();
    for (const item of REVEAL_ITEMS) {
      if (!groups.has(item.category)) groups.set(item.category, []);
      groups.get(item.category).push(item);
    }
    grid.insertAdjacentHTML('beforeend', [...groups.entries()]
      .map(
        ([cat, items]) => `
      <section class="pr-pick-modal__group">
        <h3 class="pr-pick-modal__group-title">${CATEGORY_LABEL[cat] || cat}</h3>
        <div class="pr-pick-modal__grid">
          ${items
            .map(
              (it) => `
            <button type="button" class="pr-pick-card" data-pick-card="${it.id}" aria-pressed="false">
              <img class="pr-pick-card__thumb" src="${it.src}" alt="" loading="lazy" decoding="async" />
              <span class="pr-pick-card__label">${it.label}</span>
              <span class="pr-pick-card__check" aria-hidden="true">✓</span>
            </button>`
            )
            .join('')}
        </div>
      </section>`
      )
      .join(''));
    const refresh = () => {
      syncGridChecks(grid);
      countLine.textContent = pickCountText();
      renderPicker();
    };
    refresh();

    grid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-pick-card]');
      if (!card || card.disabled) return;
      const id = card.dataset.pickCard;
      const already = picks.some((p) => p.id === id);
      picks = already ? picks.filter((p) => p.id !== id) : [...picks, { id, position: 0 }];
      ctx.audio.playClick();
      refresh();
    });

    openModal({ title: '정답으로 꼭 넣을 이미지 선택', contentEl: grid, className: 'pr-pick-modal-dialog' });
  }

  renderPicker = () => {
    for (const p of picks) if (p.position > currentRounds) p.position = 0;

    listEl.innerHTML = picks
      .map((p) => {
        const item = REVEAL_ITEMS.find((it) => it.id === p.id);
        return `
          <li class="pr-pick__item" data-pick-id="${item.id}">
            <span class="pr-pick__label">${item.label}</span>
            <select class="pr-pick__pos" data-pr-pick-pos data-pick-id="${item.id}" aria-label="${item.label} 등장 순서">${positionOptionsHtml(p.position)}</select>
            <button type="button" class="pr-pick__remove" data-pr-pick-remove data-pick-id="${item.id}" aria-label="${item.label} 제거">✕</button>
          </li>`;
      })
      .join('');

    countEl.textContent = pickCountText();
  };
  renderPicker();

  const onPickClick = (e) => {
    if (e.target.closest('[data-pr-pick-open]')) {
      ctx.audio.playClick();
      openPickerModal();
      return;
    }
    const removeBtn = e.target.closest('[data-pr-pick-remove]');
    if (removeBtn) {
      picks = picks.filter((p) => p.id !== removeBtn.dataset.pickId);
      ctx.audio.playClick();
      renderPicker();
    }
  };
  const onPickChange = (e) => {
    const posSelect = e.target.closest('[data-pr-pick-pos]');
    if (!posSelect) return;
    const mine = picks.find((p) => p.id === posSelect.dataset.pickId);
    if (!mine) return;
    const newPos = Number(posSelect.value);
    // Two picks can't share a round: swap positions with whoever already holds it.
    if (newPos !== 0) {
      const clash = picks.find((p) => p !== mine && p.position === newPos);
      if (clash) clash.position = mine.position;
    }
    mine.position = newPos;
    renderPicker();
  };
  pickerEl.addEventListener('click', onPickClick);
  pickerEl.addEventListener('change', onPickChange);

  return {
    idle: true,
    unmount() {
      pickerEl.removeEventListener('click', onPickClick);
      pickerEl.removeEventListener('change', onPickChange);
      closeModal(true);
      setup.unmount();
    },
  };
}

/* ============================================================================
 * Active Game
 * ========================================================================== */
function mountGame(container, ctx, settings) {
  const isParty = settings.play === 1;
  const roundLimitSec = settings.revealSec + (isParty ? 0 : ANSWER_WINDOW_SEC);
  const rounds = generatePixelRevealRun(ctx.rng, settings);
  const totalRounds = rounds.length;
  const modeLabel =
    (matchPixelRevealPreset(settings)?.label || `커스텀 ${totalRounds}문제`) + (isParty ? ' · 다같이' : '');

  let unmounted = false;
  let isPaused = false;
  let finished = false;
  let roundIndex = 0;
  let roundElapsedSec = 0;
  let activePlayMs = 0;
  let correctCount = 0;
  let wrongTaps = 0;
  let score = 0;
  let streak = 0;
  let maxStreak = 0;
  let cooldownUntilMs = 0;
  let roundState = 'loading'; // loading | load-error | revealing | feedback | ended
  let renderedGridWidth = 0;
  let feedbackElapsedMs = 0;
  let shakeTimerId = 0;
  let partyFrozen = false;
  let partyRevealed = false;
  let lastFrameMs = performance.now();
  let rafId = 0;

  // Keep only the current and next pictures decoded, regardless of pool/run size.
  const imageCache = new Map();
  function loadImage(item, force = false) {
    if (!force && imageCache.has(item.id)) return;
    const img = new Image();
    img.decoding = 'async';
    img.src = item.src;
    imageCache.set(item.id, img);
  }

  function prepareImages() {
    const upcoming = rounds.slice(roundIndex, roundIndex + 2);
    const keep = new Set(upcoming.map(({ item }) => item.id));
    for (const id of imageCache.keys()) {
      if (!keep.has(id)) imageCache.delete(id);
    }
    upcoming.forEach(({ item }) => loadImage(item));
  }

  const offscreen = document.createElement('canvas');
  const offCtx = offscreen.getContext('2d');

  const root = document.createElement('div');
  root.className = `game-root game-pixel-reveal ${isParty ? 'is-party' : 'is-solo'}`;
  root.innerHTML = `
    <div class="pr-header">
      <div class="pr-status" data-pr-status>서서히 선명해지는 그림의 정체를 맞히세요!</div>
      <div class="pr-badges">
        <span class="pr-bonus-pill" data-pr-bonus ${isParty ? 'hidden' : ''}></span>
        <span class="pr-round-pill" data-pr-round>1 / ${totalRounds}</span>
        ${isParty ? '' : '<span class="pm-score" data-pm-score></span><span class="pm-timer" data-pm-timer></span>'}
      </div>
    </div>

    <div class="pr-canvas-wrap" data-pr-wrap>
      <canvas class="pr-canvas" data-pr-canvas width="${CANVAS_W}" height="${CANVAS_H}" aria-label="모자이크 줌아웃 캔버스"></canvas>
      <div class="pr-answer-banner" data-pr-banner role="status" hidden></div>
    </div>

    <div class="pr-meter">
      <div class="pr-meter__fill" data-pr-meter style="width: 0%;"></div>
    </div>

    <div class="pr-bottom" data-pr-bottom></div>
  `;
  container.appendChild(root);

  const statusEl = root.querySelector('[data-pr-status]');
  const bonusEl = root.querySelector('[data-pr-bonus]');
  const roundPillEl = root.querySelector('[data-pr-round]');
  const setTimer = bindClock(root.querySelector('[data-pm-timer]'));
  const setScore = bindScore(root.querySelector('[data-pm-score]'));
  const wrapEl = root.querySelector('[data-pr-wrap]');
  const canvas = root.querySelector('[data-pr-canvas]');
  const ctx2d = canvas.getContext('2d');
  const bannerEl = root.querySelector('[data-pr-banner]');
  const meterEl = root.querySelector('[data-pr-meter]');
  const bottomEl = root.querySelector('[data-pr-bottom]');

  function currentSpeedBonus() {
    const ratio = Math.max(0, 1 - roundElapsedSec / settings.revealSec);
    return Math.round(120 + ratio * 280);
  }

  function computeTotalScore() {
    if (isParty) {
      return roundIndex * 200;
    }
    return score;
  }

  /** The solo timer includes time to answer once the picture is sharp. */
  function syncStatus() {
    setTimer(roundLimitSec - roundElapsedSec);
    setScore(score);
    if (!isParty) {
      const bonus = `⚡ +${currentSpeedBonus()}점`;
      if (bonusEl.textContent !== bonus) bonusEl.textContent = bonus;
    }
  }

  function drawCurrentFrame() {
    const r = rounds[roundIndex];
    if (!r) return;
    const img = imageCache.get(r.item.id);
    if (!img || !img.complete || img.naturalWidth === 0) {
      ctx2d.fillStyle = '#e2e8f0';
      ctx2d.fillRect(0, 0, CANVAS_W, CANVAS_H);
      return;
    }

    const full = roundState === 'feedback' || partyRevealed || roundElapsedSec >= settings.revealSec;
    const p = Math.max(0, Math.min(1, roundElapsedSec / settings.revealSec));
    // Exponential sharpening so early stages remain challenging and final seconds become crisp
    const gridW = full ? CANVAS_W : Math.round(settings.startGrid * (180 / settings.startGrid) ** (p * p * 0.65 + p * 0.35));
    if (gridW === renderedGridWidth) return;
    renderedGridWidth = gridW;
    if (full) {
      ctx2d.imageSmoothingEnabled = true;
      ctx2d.drawImage(img, 0, 0, CANVAS_W, CANVAS_H);
      return;
    }
    const gridH = Math.max(3, Math.round((gridW * CANVAS_H) / CANVAS_W));

    offscreen.width = gridW;
    offscreen.height = gridH;
    offCtx.imageSmoothingEnabled = true;
    offCtx.drawImage(img, 0, 0, gridW, gridH);

    ctx2d.imageSmoothingEnabled = false;
    ctx2d.clearRect(0, 0, CANVAS_W, CANVAS_H);
    ctx2d.drawImage(offscreen, 0, 0, gridW, gridH, 0, 0, CANVAS_W, CANVAS_H);
  }

  function renderBottom() {
    const r = rounds[roundIndex];
    if (!r) return;
    if (roundState === 'load-error') {
      bottomEl.innerHTML = '<button type="button" class="btn-neon-primary" data-retry-image>그림 다시 불러오기</button>';
      return;
    }

    if (roundState === 'feedback') {
      bottomEl.replaceChildren();
      return;
    }

    if (!isParty) {
      bottomEl.innerHTML = `
        <div class="pr-choices" role="group" aria-label="정답 선택지">
          ${r.choices
            .map(
              (c, idx) => `
              <button type="button" class="pr-choice" data-choice="${c.label}" ${roundState !== 'revealing' ? 'disabled' : ''}>
                <span class="pr-choice__key">${idx + 1}</span>
                <span class="pr-choice__label">${c.label}</span>
              </button>`
            )
            .join('')}
        </div>
      `;
      return;
    }

    const unavailable = roundState === 'revealing' ? '' : 'disabled';
    const revealControls = partyRevealed ? 'hidden disabled' : unavailable;
    bottomEl.innerHTML = `
      <div class="pr-party-controls">
        <button type="button" class="pr-mc-btn" data-mc-freeze ${revealControls}>
          ${partyFrozen ? '▶ 재개 (F)' : '⏸ 멈춤 (F)'}
        </button>
        <button type="button" class="pr-mc-btn pr-mc-btn--reveal" data-mc-reveal ${revealControls}>
          👁️ 정답 공개 (Space)
        </button>
        <button type="button" class="pr-mc-btn pr-mc-btn--next" data-mc-next ${unavailable}>
          ${roundIndex + 1 >= totalRounds ? '🏁 결과 (Enter)' : '다음 → (Enter)'}
        </button>
      </div>
    `;
  }

  function startRound() {
    prepareImages();
    roundElapsedSec = 0;
    feedbackElapsedMs = 0;
    renderedGridWidth = 0;
    roundState = 'loading';
    partyFrozen = false;
    partyRevealed = false;
    if (bannerEl) {
      bannerEl.hidden = true;
      bannerEl.textContent = '';
      bannerEl.dataset.tone = '';
    }
    if (roundPillEl) roundPillEl.textContent = `${roundIndex + 1} / ${totalRounds}`;
    statusEl.textContent = '그림을 불러오는 중…';
    meterEl.style.width = '0%';
    drawCurrentFrame();
    renderBottom();
    syncStatus();
  }

  function startWhenImageIsReady() {
    const img = imageCache.get(rounds[roundIndex].item.id);
    if (!img.complete) return;
    if (!img.naturalWidth) {
      roundState = 'load-error';
      statusEl.textContent = '그림을 불러오지 못했습니다.';
      renderBottom();
      return;
    }
    roundState = 'revealing';
    statusEl.textContent = '서서히 선명해지는 그림의 정체를 맞히세요!';
    drawCurrentFrame();
    renderBottom();
  }

  function finishGame() {
    if (finished || unmounted) return;
    finished = true;
    roundState = 'ended';
    const cleared = isParty ? true : correctCount >= Math.ceil(totalRounds * 0.5);
    const details = isParty
      ? [
          { value: `🖼️ ${totalRounds}문제 진행` },
          { value: `⏱ ${(activePlayMs / 1000).toFixed(1)}초` },
        ]
      : [
          { value: `🖼️ ${correctCount}/${totalRounds} 정답` },
          { value: `⏱ ${(activePlayMs / 1000).toFixed(1)}초` },
          { value: `🔥 최대 ${maxStreak}연속` },
          { value: `❌ 오답 ${wrongTaps}회` },
        ];
    ctx.completeGame({
      ranked: !isParty,
      score: computeTotalScore(),
      timeMs: Math.round(activePlayMs),
      cleared,
      modeLabel,
      details,
    });
  }

  function enterFeedback(correct, customLabel = '') {
    const r = rounds[roundIndex];
    roundState = 'feedback';
    statusEl.textContent = '';
    feedbackElapsedMs = 0;
    drawCurrentFrame();
    if (bannerEl) {
      bannerEl.hidden = false;
      bannerEl.dataset.tone = correct ? 'success' : 'error';
      bannerEl.textContent = customLabel || `${correct ? '✨ 정답!' : '⏰ 시간 초과!'} ${r.item.label}`;
    }
    renderBottom();
    syncStatus();
  }

  function handleSoloPick(label) {
    if (isPaused || finished || isParty || roundState !== 'revealing') return;
    if (activePlayMs < cooldownUntilMs) return;
    const r = rounds[roundIndex];
    if (!r) return;

    if (label === r.item.label) {
      const gained = currentSpeedBonus() + streak * 40;
      score += gained;
      correctCount += 1;
      streak += 1;
      maxStreak = Math.max(maxStreak, streak);
      ctx.audio.playMatch(streak);
      enterFeedback(true, `✨ 정답! ${r.item.label} (+${gained}점)`);
      return;
    }

    wrongTaps += 1;
    streak = 0;
    cooldownUntilMs = activePlayMs + WRONG_INPUT_COOLDOWN_MS;
    roundElapsedSec = Math.min(roundLimitSec, roundElapsedSec + 1.5);
    ctx.audio.playError();
    wrapEl?.classList.remove('is-shaking');
    void wrapEl?.offsetWidth;
    wrapEl?.classList.add('is-shaking');
    clearTimeout(shakeTimerId);
    shakeTimerId = window.setTimeout(() => wrapEl?.classList.remove('is-shaking'), 320);
    if (statusEl) statusEl.textContent = '❌ 아쉬워요! 다시 골라보세요 (+1.5초 진행)';
  }

  function togglePartyFreeze() {
    if (!isParty || partyRevealed || roundState !== 'revealing') return;
    partyFrozen = !partyFrozen;
    ctx.audio.playClick();
    renderBottom();
  }

  function revealPartyAnswer() {
    if (!isParty || partyRevealed || roundState !== 'revealing') return;
    partyRevealed = true;
    statusEl.textContent = '';
    partyFrozen = true;
    ctx.audio.playHint();
    bannerEl.hidden = false;
    bannerEl.dataset.tone = 'success';
    bannerEl.textContent = `정답: ${rounds[roundIndex].item.label}`;
    drawCurrentFrame();
    renderBottom();
  }

  function advancePartyRound() {
    if (!isParty || roundState !== 'revealing') return;
    ctx.audio.playClick();
    roundIndex += 1;
    if (roundIndex >= totalRounds) finishGame();
    else startRound();
  }

  const onClick = (e) => {
    if (isPaused || finished) return;
    if (roundState === 'load-error' && e.target.closest('[data-retry-image]')) {
      loadImage(rounds[roundIndex].item, true);
      startRound();
      return;
    }
    const choiceBtn = e.target.closest('[data-choice]');
    if (choiceBtn) {
      handleSoloPick(choiceBtn.dataset.choice);
      return;
    }
    if (!isParty) return;
    if (e.target.closest('[data-mc-freeze]')) togglePartyFreeze();
    else if (e.target.closest('[data-mc-reveal]')) revealPartyAnswer();
    else if (e.target.closest('[data-mc-next]')) advancePartyRound();
  };

  const onKeyDown = (e) => {
    if (isPaused || finished || roundState !== 'revealing' || !isGameShortcut(e)) return;
    if (isParty) {
      if (e.code === 'Space') {
        e.preventDefault();
        revealPartyAnswer();
      } else if (e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        advancePartyRound();
      } else if (e.code === 'KeyF' || e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        togglePartyFreeze();
      }
      return;
    }
    const idx = ['1', '2', '3', '4'].indexOf(e.key);
    if (idx !== -1) {
      const choice = rounds[roundIndex]?.choices[idx];
      if (choice) {
        e.preventDefault();
        handleSoloPick(choice.label);
      }
    }
  };

  root.addEventListener('click', onClick);
  window.addEventListener('keydown', onKeyDown);

  const offPause = ctx.onPause((paused) => {
    isPaused = paused;
    if (!isPaused) lastFrameMs = performance.now();
  });

  function frame(nowMs) {
    if (unmounted || finished) return;
    const dtMs = frameDeltaMs(nowMs, lastFrameMs);
    lastFrameMs = nowMs;

    if (!isPaused) {
      if (roundState !== 'loading' && roundState !== 'load-error') activePlayMs += dtMs;
      if (roundState === 'loading') {
        startWhenImageIsReady();
      } else if (roundState === 'revealing' && !partyFrozen) {
        roundElapsedSec = Math.min(roundLimitSec, roundElapsedSec + dtMs / 1000);
        const pct = Math.min(100, (roundElapsedSec / settings.revealSec) * 100);
        meterEl.style.width = `${pct.toFixed(1)}%`;
        drawCurrentFrame();
        syncStatus();

        if (!isParty && roundElapsedSec >= roundLimitSec) {
          streak = 0;
          ctx.audio.playError();
          enterFeedback(false);
        }
      } else if (roundState === 'feedback') {
        feedbackElapsedMs += dtMs;
        if (feedbackElapsedMs >= FEEDBACK_MS) {
          roundIndex += 1;
          if (roundIndex >= totalRounds) finishGame();
          else startRound();
        }
      }
    }
    rafId = requestAnimationFrame(frame);
  }

  startRound();
  rafId = requestAnimationFrame(frame);

  return {
    unmount() {
      unmounted = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (shakeTimerId) clearTimeout(shakeTimerId);
      root.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKeyDown);
      imageCache.clear();
      offPause();
    },
  };
}
