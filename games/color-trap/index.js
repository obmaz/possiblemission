/**
 * Game: 컬러 트랩 (COLOR TRAP / Stroop Challenge)
 *
 * Dual-mode party & solo Stroop challenge:
 * - Solo (`play: 0`): 4-choice buttons (+ keys 1-4), timer, streak combo, wrong cooldown.
 * - Party (`play: 1`): Large projector-ready prompt for 5~100 people shouting together,
 *   spoiler-free until the host reveals the answer (`Space`) or advances (`Enter`/`→`).
 */
import { bindClock, bindScore, frameDeltaMs } from '../../js/core/clock.js';
import { isGameShortcut } from '../../js/core/dom.js';
import { pickSeeded, shuffleSeeded } from '../../js/core/seed.js';
import { WRONG_INPUT_COOLDOWN_MS } from '../../js/core/rules.js';
import { mountSetupScreen } from '../../js/core/setup-screen.js?v=7';
import {
  COLOR_TRAP_DEFAULT_PRESET,
  COLOR_TRAP_FIELDS,
  COLOR_TRAP_PRESETS,
  COLOR_TRAP_RULES,
  colorTrapModeId,
  matchColorTrapPreset,
  parseColorTrapMode,
} from './settings.js';

const LAST_MODE_PREF = 'colorTrapLastMode';
const WRONG_PENALTY_SEC = 2.0;

const TRAP_COLORS = [
  { id: 'red', label: '빨강', hex: '#dc2626', soft: 'rgba(220, 38, 38, 0.12)' },
  { id: 'blue', label: '파랑', hex: '#2563eb', soft: 'rgba(37, 99, 235, 0.12)' },
  { id: 'green', label: '초록', hex: '#16a34a', soft: 'rgba(22, 163, 74, 0.12)' },
  { id: 'yellow', label: '노랑', hex: '#ffe500', soft: 'rgba(255, 229, 0, 0.14)' },
  { id: 'purple', label: '보라', hex: '#9333ea', soft: 'rgba(147, 51, 234, 0.12)' },
  { id: 'orange', label: '주황', hex: '#e06a00', soft: 'rgba(224, 106, 0, 0.12)' },
];

const COLOR_MAP = new Map(TRAP_COLORS.map((c) => [c.id, c]));

/** Generates deterministic Stroop and grid-count questions for a run. */
export function generateColorTrapRun(rng, settings) {
  const { gridSize: baseGridSize, gridEvery, alternateGridSize = baseGridSize } = COLOR_TRAP_RULES[settings.modeMix];
  const questions = [];
  for (let i = 0; i < settings.rounds; i += 1) {
    const useGrid = gridEvery > 0 && (i + 1) % gridEvery === 0;
    if (useGrid) {
      const gridSize = (i + 1) % (2 * gridEvery) === 0 ? alternateGridSize : baseGridSize;
      const targetColor = TRAP_COLORS[Math.floor(rng() * TRAP_COLORS.length)];
      const askByInk = rng() < 0.65;
      const targetCount = gridSize - 1 + Math.floor(rng() * 3);
      const others = TRAP_COLORS.filter((c) => c.id !== targetColor.id);

      const tiles = [];
      for (let t = 0; t < gridSize ** 2; t += 1) {
        const isTarget = t < targetCount;
        if (askByInk) {
          const ink = isTarget ? targetColor : others[Math.floor(rng() * others.length)];
          const wordPool = TRAP_COLORS.filter((c) => c.id !== ink.id);
          const word = wordPool[Math.floor(rng() * wordPool.length)];
          tiles.push({ word, ink });
        } else {
          const word = isTarget ? targetColor : others[Math.floor(rng() * others.length)];
          const inkPool = TRAP_COLORS.filter((c) => c.id !== word.id);
          const ink = inkPool[Math.floor(rng() * inkPool.length)];
          tiles.push({ word, ink });
        }
      }
      const shuffledTiles = shuffleSeeded(rng, tiles);
      const countSet = new Set([targetCount]);
      for (const delta of shuffleSeeded(rng, [-1, 1, 2, -2, 3])) {
        if (countSet.size >= 4) break;
        const cand = targetCount + delta;
        if (cand >= 1 && cand <= gridSize * 2) countSet.add(cand);
      }
      const choices = shuffleSeeded(
        rng,
        [...countSet].map((n) => ({
          id: String(n),
          label: `${n}개`,
          hex: null,
          isCorrect: n === targetCount,
        }))
      );
      questions.push({
        kind: 'grid',
        gridSize,
        askByInk,
        targetColor,
        answerId: String(targetCount),
        answerLabel: `${targetCount}개`,
        tiles: shuffledTiles,
        choices,
      });
      continue;
    }

    // Standard Stroop word question
    const askColor = settings.modeMix === 0 ? true : rng() < 0.65;
    const word = TRAP_COLORS[Math.floor(rng() * TRAP_COLORS.length)];
    const inkPool = TRAP_COLORS.filter((c) => c.id !== word.id);
    const ink = inkPool[Math.floor(rng() * inkPool.length)];
    const answerColor = askColor ? ink : word;
    const distractors = pickSeeded(
      rng,
      TRAP_COLORS.filter((c) => c.id !== answerColor.id),
      3
    );
    const choices = shuffleSeeded(rng, [answerColor, ...distractors]).map((c) => ({
      id: c.id,
      label: c.label,
      hex: c.hex,
      soft: c.soft,
      isCorrect: c.id === answerColor.id,
    }));

    questions.push({
      kind: 'stroop',
      askColor,
      word,
      ink,
      answerId: answerColor.id,
      answerLabel: answerColor.label,
      choices,
    });
  }
  return questions;
}

function describe(s) {
  const playTxt = s.play === 1 ? '다같이 한 화면 진행' : '혼자 선택지 도전';
  const mixTxt = COLOR_TRAP_RULES[s.modeMix].label;
  return `${playTxt} · ${s.rounds}문제 · ${mixTxt}${s.play === 0 ? ` · ${s.timeSec}초` : ''}`;
}

export function mount(container, ctx) {
  const settings = parseColorTrapMode(ctx.mode);
  return settings ? mountGame(container, ctx, settings) : mountSetup(container, ctx);
}

function mountSetup(container, ctx) {
  return mountSetupScreen(container, ctx, {
    gameId: 'color-trap',
    title: '컬러 트랩 · 난이도',
    intro: '글자의 <b>색깔</b>과 <b>뜻</b>이 다릅니다! 헷갈리지 말고 정확히 고르세요.',
    fields: COLOR_TRAP_FIELDS,
    presets: COLOR_TRAP_PRESETS,
    defaultPreset: COLOR_TRAP_DEFAULT_PRESET,
    presetMeta: (p) => `${p.rounds}문제 · ${COLOR_TRAP_RULES[p.modeMix].label}`,
    describe,
    parseMode: parseColorTrapMode,
    modeId: colorTrapModeId,
    prefKey: LAST_MODE_PREF,
    playSwitch: true,
    // Party rounds are paced by the host, so the time limit does not apply
    disabledText: (field, values) => (field.key === 'timeSec' && values.play === 1 ? '사용 안 함' : null),
  });
}

function colorAttributes({ id, hex, soft }) {
  return `data-color="${id}" style="--ct-color:${hex};--ct-color-soft:${soft};"`;
}

/* ============================================================================
 * Active Game (Solo Choices + Party Projector Mode)
 * ========================================================================== */
function mountGame(container, ctx, settings) {
  const isParty = settings.play === 1;
  const questions = generateColorTrapRun(ctx.rng, settings);
  const totalRounds = questions.length;
  const modeLabel =
    (matchColorTrapPreset(settings)?.label || `커스텀 ${totalRounds}문제`) + (isParty ? ' · 다같이' : '');

  let unmounted = false;
  let isPaused = false;
  let finished = false;
  let roundIndex = 0;
  let correctCount = 0;
  let wrongTaps = 0;
  let streak = 0;
  let maxStreak = 0;
  let remainingSec = settings.timeSec;
  let activePlayMs = 0;
  let cooldownUntilMs = 0;
  let partyRevealed = false;
  let lastFrameMs = performance.now();
  let lastTickWholeSec = Math.ceil(settings.timeSec);
  let rafId = 0;
  let shakeTimerId = 0;

  const root = document.createElement('div');
  root.className = `game-root game-color-trap ${isParty ? 'is-party' : 'is-solo'}`;
  root.innerHTML = `
    <div class="ct-header">
      <span>색깔과 뜻의 함정</span>
      <div class="ct-badges">
        <span class="ct-combo" data-ct-combo hidden>🔥 x2</span>
        <span class="ct-round-pill" data-ct-round>1 / ${totalRounds}</span>
        ${isParty ? '' : '<span class="pm-score" data-pm-score></span><span class="pm-timer" data-pm-timer></span>'}
      </div>
    </div>

    <div class="ct-stage" data-ct-stage></div>

    <div class="ct-answer-area">
      <div class="ct-directive" data-ct-directive></div>
      <div class="ct-bottom" data-ct-bottom></div>
    </div>
  `;
  container.appendChild(root);

  const directiveEl = root.querySelector('[data-ct-directive]');
  const comboEl = root.querySelector('[data-ct-combo]');
  const roundPillEl = root.querySelector('[data-ct-round]');
  const setTimer = bindClock(root.querySelector('[data-pm-timer]'));
  const setScore = bindScore(root.querySelector('[data-pm-score]'));
  const stageEl = root.querySelector('[data-ct-stage]');
  const bottomEl = root.querySelector('[data-ct-bottom]');

  function computeScore() {
    if (isParty) {
      return roundIndex * 200;
    }
    const base = correctCount * 160;
    const streakBonus = maxStreak * 70;
    const timeBonus = roundIndex >= totalRounds ? Math.round(Math.max(0, remainingSec) * 25) : 0;
    const perfectBonus = roundIndex >= totalRounds && wrongTaps === 0 ? 400 : 0;
    return Math.max(0, base + streakBonus + timeBonus + perfectBonus - wrongTaps * 50);
  }

  function syncStatus() {
    if (isParty) return;
    setTimer(remainingSec);
    setScore(computeScore());
  }

  function triggerShake() {
    stageEl?.classList.remove('is-shaking');
    void stageEl?.offsetWidth;
    stageEl?.classList.add('is-shaking');
    clearTimeout(shakeTimerId);
    shakeTimerId = window.setTimeout(() => stageEl?.classList.remove('is-shaking'), 320);
  }

  function renderStage() {
    const q = questions[roundIndex];
    if (!q) return;
    if (roundPillEl) roundPillEl.textContent = `${roundIndex + 1} / ${totalRounds}`;
    if (comboEl) {
      comboEl.hidden = streak < 2;
      comboEl.textContent = `🔥 x${streak}`;
    }

    if (q.kind === 'grid') {
      const targetHtml = `<span class="ct-target-chip" ${colorAttributes(q.targetColor)}>${q.targetColor.label}</span>`;
      directiveEl.innerHTML = q.askByInk
        ? `${targetHtml} <span>색깔로 칠해진 글자는 몇 개?</span>`
        : `<span>글자 뜻이</span> ${targetHtml}<span>인 타일은 몇 개?</span>`;
      stageEl.innerHTML = `
        <div class="ct-grid-board" style="--ct-grid-size:${q.gridSize};" role="img" aria-label="${q.gridSize}×${q.gridSize} 컬러 트랩 타일">
          ${q.tiles
            .map(
              (t) => `
              <div class="ct-grid-tile" ${colorAttributes(t.ink)}>${t.word.label}</div>`
            )
            .join('')}
        </div>
      `;
    } else {
      directiveEl.innerHTML = q.askColor
        ? '<span class="ct-rule-badge is-color">🎨 글자의 색깔</span>을 말하세요!'
        : '<span class="ct-rule-badge is-word">📝 글자의 단어 뜻</span>을 말하세요!';
      stageEl.innerHTML = `
        <div class="ct-word-card">
          <span class="ct-word" ${colorAttributes(q.ink)}>${q.word.label}</span>
        </div>
      `;
    }
    stageEl.classList.toggle('is-revealed', partyRevealed);
    directiveEl.hidden = partyRevealed;
    if (partyRevealed) {
      const color = COLOR_MAP.get(q.answerId);
      const question = stageEl.innerHTML;
      stageEl.innerHTML = `
        <section class="ct-review-panel ct-review-panel--question" aria-label="문제">
          <h3 class="ct-review-heading">문제</h3>
          <div class="ct-review-rule">${directiveEl.innerHTML}</div>
          <div class="ct-review-content">${question}</div>
        </section>
        <section class="ct-review-panel ct-review-panel--answer ct-solution" aria-label="정답" role="status">
          <h3 class="ct-review-heading">정답</h3>
          <div class="ct-review-rule" aria-hidden="true"></div>
          <div class="ct-review-content">
            <strong class="ct-reveal-pill" ${color ? colorAttributes(color) : ''}>${q.answerLabel}</strong>
          </div>
        </section>`;
    }
  }

  function renderBottom() {
    const q = questions[roundIndex];
    if (!q) return;

    if (!isParty) {
      bottomEl.innerHTML = `
        <div class="ct-choices" role="group" aria-label="정답 선택지">
          ${q.choices
            .map(
              (c, idx) => `
              <button type="button" class="ct-choice" data-choice="${c.id}" ${c.hex ? colorAttributes(c) : ''}>
                <span class="ct-choice__key">${idx + 1}</span>
                ${c.hex ? '<span class="ct-choice__swatch"></span>' : ''}
                <span class="ct-choice__label">${c.label}</span>
              </button>`
            )
            .join('')}
        </div>
        <p class="ct-hint-line">숫자키 1~4로도 선택 가능 · 오답 시 -${WRONG_PENALTY_SEC}초</p>
      `;
      return;
    }

    bottomEl.innerHTML = `
      <div class="ct-party-controls">
        <div class="ct-party-actions">
          <button type="button" class="ct-mc-btn ct-mc-btn--reveal" data-mc-reveal ${partyRevealed ? 'disabled' : ''}>
            ${partyRevealed ? '정답 공개됨' : '👁️ 정답 공개 (Space)'}
          </button>
          <button type="button" class="ct-mc-btn ct-mc-btn--next" data-mc-next>
            ${roundIndex + 1 >= totalRounds ? '🏁 결과 보기 (Enter)' : '다음 문제 → (Enter)'}
          </button>
        </div>
      </div>
    `;
  }

  function renderAll() {
    renderStage();
    renderBottom();
    syncStatus();
  }

  function finishGame(cleared) {
    if (finished || unmounted) return;
    finished = true;
    const details = isParty
      ? [
          { value: `🎙️ ${roundIndex}/${totalRounds} 진행` },
          { value: `⏱ ${(activePlayMs / 1000).toFixed(1)}초` },
        ]
      : [
          { value: `🎨 ${correctCount}/${totalRounds} 정답` },
          { value: `⏱ ${(activePlayMs / 1000).toFixed(1)}초` },
          { value: `🔥 최대 ${maxStreak}연속` },
          { value: `❌ 오답 ${wrongTaps}회` },
        ];
    ctx.completeGame({
      ranked: !isParty,
      score: computeScore(),
      timeMs: Math.round(activePlayMs),
      cleared,
      modeLabel,
      details,
    });
  }

  function handleSoloPick(choiceId) {
    if (isPaused || finished || isParty) return;
    if (activePlayMs < cooldownUntilMs) return;
    const q = questions[roundIndex];
    if (!q) return;

    if (choiceId === q.answerId) {
      correctCount += 1;
      streak += 1;
      maxStreak = Math.max(maxStreak, streak);
      roundIndex += 1;
      ctx.audio.playMatch(streak);
      if (roundIndex >= totalRounds) {
        syncStatus();
        finishGame(true);
      } else {
        renderAll();
      }
      return;
    }

    wrongTaps += 1;
    streak = 0;
    cooldownUntilMs = activePlayMs + WRONG_INPUT_COOLDOWN_MS;
    remainingSec = Math.max(0, remainingSec - WRONG_PENALTY_SEC);
    ctx.audio.playError();
    triggerShake();
    syncStatus();
    if (remainingSec <= 0) {
      finishGame(false);
    }
  }

  function revealPartyAnswer() {
    if (!isParty || partyRevealed) return;
    partyRevealed = true;
    ctx.audio.playHint();
    renderStage();
    renderBottom();
  }

  function advancePartyRound() {
    if (!isParty) return;
    ctx.audio.playClick();
    roundIndex += 1;
    partyRevealed = false;
    if (roundIndex >= totalRounds) finishGame(true);
    else renderAll();
  }

  const onClick = (e) => {
    if (isPaused || finished) return;
    const choiceBtn = e.target.closest('[data-choice]');
    if (choiceBtn) {
      handleSoloPick(choiceBtn.dataset.choice);
      return;
    }
    if (!isParty) return;
    if (e.target.closest('[data-mc-reveal]')) revealPartyAnswer();
    else if (e.target.closest('[data-mc-next]')) advancePartyRound();
  };

  const onKeyDown = (e) => {
    if (isPaused || finished || !isGameShortcut(e)) return;
    if (isParty) {
      if (e.code === 'Space') {
        e.preventDefault();
        revealPartyAnswer();
      } else if (e.key === 'Enter' || e.key === 'ArrowRight') {
        e.preventDefault();
        advancePartyRound();
      }
      return;
    }
    const idx = ['1', '2', '3', '4'].indexOf(e.key);
    if (idx !== -1) {
      const q = questions[roundIndex];
      const choice = q?.choices[idx];
      if (choice) {
        e.preventDefault();
        handleSoloPick(choice.id);
      }
    }
  };

  root.addEventListener('click', onClick);
  window.addEventListener('keydown', onKeyDown);

  const offPause = ctx.onPause((paused) => {
    isPaused = paused;
    if (!paused) lastFrameMs = performance.now();
  });

  function frame(nowMs) {
    if (unmounted || finished) return;
    const dtMs = frameDeltaMs(nowMs, lastFrameMs);
    lastFrameMs = nowMs;
    if (!isPaused) {
      activePlayMs += dtMs;
      if (!isParty) {
        remainingSec = Math.max(0, remainingSec - dtMs / 1000);
        const wholeSec = Math.ceil(remainingSec);
        if (wholeSec !== lastTickWholeSec) {
          lastTickWholeSec = wholeSec;
          if (wholeSec > 0 && wholeSec <= 10) ctx.audio.playTick();
        }
        syncStatus();
        if (remainingSec <= 0) {
          finishGame(false);
          return;
        }
      }
    }
    rafId = requestAnimationFrame(frame);
  }

  renderAll();
  syncStatus();
  rafId = requestAnimationFrame(frame);

  return {
    unmount() {
      unmounted = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (shakeTimerId) clearTimeout(shakeTimerId);
      root.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onKeyDown);
      offPause();
    },
  };
}
