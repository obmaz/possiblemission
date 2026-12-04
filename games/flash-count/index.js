/**
 * Game: 찰나의 카운팅 (FLASH COUNT)
 *
 * A cluster of crisp vector icons flashes briefly in an arena, then vanishes.
 * Players recall how many of the target icon appeared:
 * - Solo (`play: 0`): 4 numeric choices (+ keys 1-4), instant visual verification.
 * - Party (`play: 1`): Giant projector prompt + MC Reveal (`Space`) showing highlighted
 *   targets + Next (`Enter`/`→`).
 */
import { bindScore, frameDeltaMs } from '../../js/core/clock.js';
import { isGameShortcut } from '../../js/core/dom.js';
import { pickSeeded, shuffleSeeded } from '../../js/core/seed.js';
import { mountSetupScreen } from '../../js/core/setup-screen.js';
import {
  FLASH_COUNT_DEFAULT_PRESET,
  FLASH_COUNT_FIELDS,
  FLASH_COUNT_PRESETS,
  flashCountModeId,
  matchFlashCountPreset,
  parseFlashCountMode,
} from './settings.js';

const LAST_MODE_PREF = 'flashCountLastMode';
const READY_SEC = 0.85;
const FEEDBACK_SEC = 1.25;

const COUNT_SYMBOLS = [
  {
    id: 'star',
    label: '별',
    color: '#d97706',
    svg: '<polygon points="32,6 39,23 58,24 43,36 48,55 32,44 16,55 21,36 6,24 25,23" fill="#fbbf24" stroke="#92400e" stroke-width="3" stroke-linejoin="round"/>',
  },
  {
    id: 'heart',
    label: '하트',
    color: '#e11d48',
    svg: '<path d="M32 54 C14 42 8 30 8 20 A13 13 0 0 1 32 14 A13 13 0 0 1 56 20 C56 30 50 42 32 54 Z" fill="#fb7185" stroke="#9f1239" stroke-width="3" stroke-linejoin="round"/>',
  },
  {
    id: 'bolt',
    label: '번개',
    color: '#2563eb',
    svg: '<polygon points="36,6 14,35 30,35 26,58 50,28 34,28" fill="#60a5fa" stroke="#1e40af" stroke-width="3" stroke-linejoin="round"/>',
  },
  {
    id: 'diamond',
    label: '다이아',
    color: '#0891b2',
    svg: '<polygon points="18,12 46,12 58,26 32,56 6,26" fill="#22d3ee" stroke="#155e75" stroke-width="3" stroke-linejoin="round"/><polyline points="6,26 58,26" fill="none" stroke="#155e75" stroke-width="2.5"/>',
  },
  {
    id: 'crown',
    label: '왕관',
    color: '#9333ea',
    svg: '<polygon points="8,50 12,18 24,32 32,12 40,32 52,18 56,50" fill="#c084fc" stroke="#581c87" stroke-width="3" stroke-linejoin="round"/><rect x="8" y="48" width="48" height="7" rx="3" fill="#a855f7" stroke="#581c87" stroke-width="2.5"/>',
  },
  {
    id: 'clover',
    label: '클로버',
    color: '#16a34a',
    svg: '<circle cx="24" cy="22" r="10" fill="#4ade80" stroke="#166534" stroke-width="2.8"/><circle cx="40" cy="22" r="10" fill="#4ade80" stroke="#166534" stroke-width="2.8"/><circle cx="24" cy="38" r="10" fill="#4ade80" stroke="#166534" stroke-width="2.8"/><circle cx="40" cy="38" r="10" fill="#4ade80" stroke="#166534" stroke-width="2.8"/><path d="M32 42 L32 58" stroke="#166534" stroke-width="4" stroke-linecap="round"/>',
  },
];

/** Deterministic Flash Count problem sequence for a given seed + settings. */
export function generateFlashCountRun(rng, settings) {
  const problems = [];
  const columns = Math.ceil(Math.sqrt(settings.totalIcons));
  const rows = Math.ceil(settings.totalIcons / columns);
  const slots = Array.from({ length: columns * rows }, (_, i) => i);
  for (let i = 0; i < settings.rounds; i += 1) {
    const active = pickSeeded(rng, COUNT_SYMBOLS, settings.kinds);
    const target = active[0];
    const avg = Math.max(2, Math.round(settings.totalIcons / settings.kinds));
    const maxAllowed = settings.totalIcons - (settings.kinds - 1);
    const offset = Math.floor(rng() * 5) - 2; // -2..+2
    const targetCount = Math.max(2, Math.min(maxAllowed, avg + offset));

    const icons = [];
    for (let k = 0; k < targetCount; k += 1) icons.push(target);

    const others = active.slice(1);
    let rem = settings.totalIcons - targetCount;
    for (let j = 0; j < others.length; j += 1) {
      const leftKinds = others.length - j - 1;
      const share =
        j === others.length - 1
          ? rem
          : Math.max(1, Math.min(rem - leftKinds, Math.round(rem / (others.length - j)) + (rng() < 0.5 ? 1 : -1)));
      for (let k = 0; k < share; k += 1) icons.push(others[j]);
      rem -= share;
    }

    const shuffledIcons = shuffleSeeded(rng, icons);
    const shuffledSlots = shuffleSeeded(rng, slots);
    const nodes = shuffledIcons.map((sym, idx) => ({
      symbol: sym,
      slot: shuffledSlots[idx],
      isTarget: sym.id === target.id,
    }));

    const choiceSet = new Set([targetCount]);
    for (const delta of shuffleSeeded(rng, [-2, -1, 1, 2, -3, 3, 4])) {
      if (choiceSet.size >= 4) break;
      const cand = targetCount + delta;
      if (cand >= 1 && cand <= settings.totalIcons) choiceSet.add(cand);
    }
    const choices = shuffleSeeded(
      rng,
      [...choiceSet].map((count) => ({ count, isCorrect: count === targetCount }))
    );

    problems.push({ target, targetCount, columns, rows, nodes, choices });
  }
  return problems;
}

const previewsTarget = (settings) => settings.kinds <= 3;

function describe(s) {
  const playTxt = s.play === 1 ? '다같이 한 화면 진행' : '혼자 선택지 도전';
  const cue = previewsTarget(s) ? '목표 먼저 공개' : '목표 나중에 공개';
  return `${playTxt} · ${s.rounds}문제 · ${s.totalIcons}개 (${s.kinds}종류) · ${s.flashSec}초 노출 · ${cue}`;
}

export function mount(container, ctx) {
  const settings = parseFlashCountMode(ctx.mode);
  return settings ? mountGame(container, ctx, settings) : mountSetup(container, ctx);
}

function mountSetup(container, ctx) {
  return mountSetupScreen(container, ctx, {
    gameId: 'flash-count',
    title: '찰나의 카운팅 · 난이도',
    intro: '잠깐 나타났다가 사라지는 아이콘 중 <b>목표 그림이 몇 개였는지</b> 기억하세요!',
    fields: FLASH_COUNT_FIELDS,
    presets: FLASH_COUNT_PRESETS,
    defaultPreset: FLASH_COUNT_DEFAULT_PRESET,
    presetMeta: (p) => `${p.totalIcons}개(${p.kinds}종) · ${p.flashSec}초`,
    describe,
    parseMode: parseFlashCountMode,
    modeId: flashCountModeId,
    matchPreset: matchFlashCountPreset,
    prefKey: LAST_MODE_PREF,
    playSwitch: true,
  });
}

/* ============================================================================
 * Active Game
 * ========================================================================== */
function mountGame(container, ctx, settings) {
  const isParty = settings.play === 1;
  const showTarget = previewsTarget(settings);
  const problems = generateFlashCountRun(ctx.rng, settings);
  const totalRounds = problems.length;
  const modeLabel =
    (matchFlashCountPreset(settings)?.label || `커스텀 ${totalRounds}문제`) + (isParty ? ' · 다같이' : '');

  let unmounted = false;
  let isPaused = false;
  let finished = false;
  let roundIndex = 0;
  let phase = 'ready'; // ready | flash | ask | feedback | ended
  let phaseClock = 0;
  let activePlayMs = 0;
  let answerStartMs = 0;
  let answerTimeMs = 0;
  let correctCount = 0;
  let wrongTaps = 0;
  let score = 0;
  let streak = 0;
  let maxStreak = 0;
  let partyRevealed = false;
  let answerFeedback = '';
  let lastFrameMs = performance.now();
  let rafId = 0;

  const root = document.createElement('div');
  root.className = `game-root game-flash-count ${isParty ? 'is-party' : 'is-solo'}`;
  root.innerHTML = `
    <div class="fc-header">
      <div class="fc-status" data-fc-status>잠시 후 아이콘들이 번쩍입니다!</div>
      <div class="fc-badges">
        <span class="fc-combo" data-fc-combo hidden>🔥 x2</span>
        <span class="fc-round-pill" data-fc-round>1 / ${totalRounds}</span>
        ${isParty ? '' : '<span class="pm-score" data-pm-score></span>'}
      </div>
    </div>

    <div class="fc-arena" data-fc-arena></div>

    <div class="fc-meter">
      <div class="fc-meter__fill" data-fc-meter style="width: 100%;"></div>
    </div>

    <div class="fc-bottom" data-fc-bottom></div>
  `;
  container.appendChild(root);

  const statusEl = root.querySelector('[data-fc-status]');
  const comboEl = root.querySelector('[data-fc-combo]');
  const roundPillEl = root.querySelector('[data-fc-round]');
  const setScore = bindScore(root.querySelector('[data-pm-score]'));
  const arenaEl = root.querySelector('[data-fc-arena]');
  const meterEl = root.querySelector('[data-fc-meter]');
  const bottomEl = root.querySelector('[data-fc-bottom]');

  function computeTotalScore() {
    if (isParty) return roundIndex * 200;
    return score;
  }

  function renderArena() {
    const p = problems[roundIndex];
    if (!p) return;
    const cue = showTarget ? `「${p.target.label}」 아이콘의 개수를 세세요!` : '어떤 아이콘이 몇 개 나오는지 기억하세요!';

    if (phase === 'ready') {
      statusEl.textContent = cue;
      arenaEl.innerHTML = `<div class="fc-ready-card"><span>문제 ${roundIndex + 1} / ${totalRounds}</span><strong>집중!</strong></div>`;
      return;
    }

    if (phase === 'ask' && !(isParty && partyRevealed)) {
      if (statusEl) statusEl.textContent = `방금 본 「${p.target.label}」 아이콘은 몇 개였을까요?`;
      arenaEl.innerHTML = `
        <div class="fc-question">
          <div class="fc-question__icon">
            <svg viewBox="0 0 64 64" aria-hidden="true">${p.target.svg}</svg>
          </div>
          <p class="fc-question__text">방금 화면의 <strong style="color:${p.target.color};">${p.target.label}</strong> 개수는?</p>
        </div>
      `;
      return;
    }

    const showingAnswer = phase !== 'flash';
    statusEl.textContent = showingAnswer ? `정답: 「${p.target.label}」 ${p.targetCount}개!` : cue;
    const grid = `
      <div class="fc-icon-grid" style="--fc-columns:${p.columns};--fc-rows:${p.rows};" aria-hidden="true">
        ${p.nodes.map((node) => {
          const row = Math.floor(node.slot / p.columns) + 1;
          const column = node.slot % p.columns + 1;
          const highlight = showingAnswer ? (node.isTarget ? 'is-target' : 'is-dim') : '';
          return `<div class="fc-icon ${highlight}" style="grid-area:${row}/${column};">
            <svg viewBox="0 0 64 64">${node.symbol.svg}</svg>
          </div>`;
        }).join('')}
      </div>
    `;
    arenaEl.innerHTML = showingAnswer ? `
      <div class="fc-review">
        <div class="fc-review__picture">${grid}</div>
        <div class="fc-solution" role="status">
          <span>${answerFeedback || '정답 공개'}</span>
          <p>「${p.target.label}」은 몇 개?</p>
          <strong>${p.targetCount}개</strong>
        </div>
      </div>` : grid;
  }

  function renderBottom() {
    const p = problems[roundIndex];
    if (!p) return;
    const inputForm = `<form class="fc-answer" data-count-form autocomplete="off">
      <label for="fc-count-input">개수 입력</label>
      <input id="fc-count-input" data-count-input inputmode="numeric" pattern="[0-9]*" maxlength="3" aria-label="아이콘 개수 입력" placeholder="?" />
      <button type="submit" class="fc-mc-btn fc-mc-btn--next">확인</button>
      <p data-count-feedback role="status"></p>
    </form>`;

    if (!isParty) {
      if (phase !== 'ask') {
        bottomEl.innerHTML = `<p class="fc-wait-note">${phase === 'flash' ? '아이콘을 세는 중...' : phase === 'ready' ? '준비 중...' : '다음 문제로 이동합니다...'}</p>`;
        return;
      }
      bottomEl.innerHTML = `
        ${inputForm}
        <div class="fc-choices" role="group" aria-label="개수 선택지">
          ${p.choices
            .map(
              (c, idx) => `
              <button type="button" class="fc-choice" data-count="${c.count}">
                <span class="fc-choice__key">${idx + 1}</span>
                <span class="fc-choice__val">${c.count}개</span>
              </button>`
            )
            .join('')}
        </div>
      `;
      return;
    }

    bottomEl.innerHTML = `
      ${phase === 'ask' && !partyRevealed ? inputForm : ''}
      <div class="fc-party-controls">
        <div class="fc-party-status">
          ${
            partyRevealed
              ? `정답: <strong style="color:${p.target.color};">${p.target.label} ${p.targetCount}개</strong>`
              : phase === 'ask'
                ? '개수를 입력해 확인하세요 · 오답 페널티 없음'
                : '👀 화면 집중!'
          }
        </div>
        <div class="fc-party-actions">
          <button type="button" class="fc-mc-btn" data-mc-reveal ${phase !== 'ask' || partyRevealed ? 'disabled' : ''}>
            👁️ 정답 공개 (Space)
          </button>
          <button type="button" class="fc-mc-btn fc-mc-btn--next" data-mc-next ${phase !== 'ask' ? 'disabled' : ''}>
            ${roundIndex + 1 >= totalRounds ? '🏁 결과 (Enter)' : '다음 → (Enter)'}
          </button>
        </div>
      </div>
    `;
  }

  function enterPhase(next) {
    phase = next;
    phaseClock = 0;
    if (roundPillEl) roundPillEl.textContent = `${roundIndex + 1} / ${totalRounds}`;
    if (comboEl) {
      comboEl.hidden = streak < 2;
      comboEl.textContent = `🔥 x${streak}`;
    }
    if (next === 'ready') {
      partyRevealed = false;
      answerFeedback = '';
      if (meterEl) meterEl.style.width = '100%';
    } else if (next === 'flash') {
      ctx.audio.playTick();
    } else if (next === 'ask') {
      answerStartMs = activePlayMs;
      if (meterEl) meterEl.style.width = '0%';
    }
    renderArena();
    renderBottom();
    setScore(score);
  }

  function finishGame() {
    if (finished || unmounted) return;
    finished = true;
    phase = 'ended';
    const cleared = isParty ? true : correctCount >= Math.ceil(totalRounds * 0.5);
    const details = isParty
      ? [
          { value: `⭐ ${totalRounds}문제 진행` },
          { value: `⏱ ${(activePlayMs / 1000).toFixed(1)}초` },
        ]
      : [
          { value: `⭐ ${correctCount}/${totalRounds} 정답` },
          { value: `⏱ 평균 ${(answerTimeMs / Math.max(1, totalRounds) / 1000).toFixed(1)}초` },
          { value: `🔥 최대 ${maxStreak}연속` },
          { value: `❌ 오답 ${wrongTaps}회` },
        ];
    ctx.completeGame({
      score: computeTotalScore(),
      timeMs: Math.round(activePlayMs),
      cleared,
      modeLabel,
      details,
    });
  }

  function handleSoloAnswer(pickedCount) {
    if (isPaused || finished || isParty || phase !== 'ask') return;
    const p = problems[roundIndex];
    if (!p) return;

    answerTimeMs += activePlayMs - answerStartMs;
    answerFeedback = pickedCount === p.targetCount ? '정답!' : `오답 · 입력 ${pickedCount}개`;
    if (pickedCount === p.targetCount) {
      correctCount += 1;
      streak += 1;
      maxStreak = Math.max(maxStreak, streak);
      const pts = Math.round(160 + settings.totalIcons * 6 + streak * 40);
      score += pts;
      ctx.audio.playMatch(streak);
    } else {
      wrongTaps += 1;
      streak = 0;
      ctx.audio.playError();
    }

    enterPhase('feedback');
  }

  function revealPartyAnswer() {
    if (!isParty || phase !== 'ask' || partyRevealed) return;
    partyRevealed = true;
    ctx.audio.playHint();
    renderArena();
    renderBottom();
  }

  function advancePartyRound() {
    if (!isParty || phase !== 'ask') return;
    ctx.audio.playClick();
    roundIndex += 1;
    if (roundIndex >= totalRounds) finishGame();
    else enterPhase('ready');
  }

  const onCountSubmit = (e) => {
    e.preventDefault();
    if (isPaused || finished || phase !== 'ask' || partyRevealed) return;
    const input = bottomEl.querySelector('[data-count-input]');
    const raw = input.value.trim();
    if (!/^\d+$/.test(raw)) return;
    const picked = Number(raw);
    if (!isParty) {
      handleSoloAnswer(picked);
    } else if (picked === problems[roundIndex].targetCount) {
      answerFeedback = '정답!';
      revealPartyAnswer();
    } else {
      ctx.audio.playError();
      bottomEl.querySelector('[data-count-feedback]').textContent = '오답입니다. 다시 입력하세요.';
      input.select();
    }
  };

  const onClick = (e) => {
    if (isPaused || finished) return;
    const choiceBtn = e.target.closest('[data-count]');
    if (choiceBtn) {
      handleSoloAnswer(Number(choiceBtn.dataset.count));
      return;
    }
    if (!isParty) return;
    if (e.target.closest('[data-mc-reveal]')) revealPartyAnswer();
    else if (e.target.closest('[data-mc-next]')) advancePartyRound();
  };

  const onKeyDown = (e) => {
    if (isPaused || finished || phase !== 'ask' || !isGameShortcut(e)) return;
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
      const choice = problems[roundIndex]?.choices[idx];
      if (choice) {
        e.preventDefault();
        handleSoloAnswer(choice.count);
      }
    }
  };

  root.addEventListener('click', onClick);
  root.addEventListener('submit', onCountSubmit);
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
      activePlayMs += dtMs;
      phaseClock += dtMs / 1000;
      if (phase === 'ready' && phaseClock >= READY_SEC) {
        enterPhase('flash');
      } else if (phase === 'flash') {
        const remRatio = Math.max(0, 1 - phaseClock / settings.flashSec);
        if (meterEl) meterEl.style.width = `${(remRatio * 100).toFixed(1)}%`;
        if (phaseClock >= settings.flashSec) {
          enterPhase('ask');
        }
      } else if (phase === 'feedback' && phaseClock >= FEEDBACK_SEC) {
        roundIndex += 1;
        if (roundIndex >= totalRounds) finishGame();
        else enterPhase('ready');
      }
    }
    rafId = requestAnimationFrame(frame);
  }

  enterPhase('ready');
  rafId = requestAnimationFrame(frame);

  return {
    unmount() {
      unmounted = true;
      if (rafId) cancelAnimationFrame(rafId);
      root.removeEventListener('click', onClick);
      root.removeEventListener('submit', onCountSubmit);
      window.removeEventListener('keydown', onKeyDown);
      offPause();
    },
  };
}
