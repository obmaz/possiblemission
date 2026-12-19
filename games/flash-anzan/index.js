/**
 * Game: 플래시 암산 (FLASH ANZAN)
 *
 * Numbers flash one at a time in the same spot; the player keeps a running total
 * and types the sum. A brief blank separates numbers, so a repeated number still
 * reads as two flashes. Same room seed + same settings → same numbers for everyone.
 *
 * CUSTOM에서는 라운드마다 항목 수를 정하고, 커스텀 문제(./questions.js)를 원하는 라운드·순서에
 * 끼워 넣는다. 문장이 번쩍이면 빈칸의 숫자를 합계에 더한다.
 *
 * Modes: `setup` (in-game settings screen), a preset id, or `custom-…`
 * (see ./settings.js). All timing runs on the game clock, so the
 * shell's pause (and its start countdown) freezes everything.
 */
import { ANZAN_DEFAULT_PRESET, ANZAN_FIELDS, ANZAN_PRESETS, anzanModeId, parseAnzanMode } from './settings.js?v=6';
import { bindScore, frameDeltaMs } from '../../js/core/clock.js';
import { createNumberEntry } from '../../js/core/number-entry.js';
import { isGameShortcut } from '../../js/core/dom.js';
import { mountSetupScreen } from '../../js/core/setup-screen.js?v=7';
import { ROUND_ITEM_COUNTS, encodeLayout, hasLayout, placeQuestions, splitLayout } from './layout.js?v=6';
import { ANZAN_QUESTIONS } from './questions.js?v=6';

const READY_SEC = 1.1; // "문제 2 / 5" card before each problem
const FLASH_ON_RATIO = 0.72; // share of each interval the number is visible (rest is blank)
const FEEDBACK_SEC = 2.2;
const LAST_MODE_PREF = 'anzanLastMode';
const LAYOUT_PREF = 'anzanLayout';
const MAX_ANSWER_DIGITS = 7;

/**
 * Deterministic rounds for a seed. Each round flashes `items`: random numbers (no two
 * neighbouring numbers equal) and any custom questions placed there. `numbers` holds the
 * value of every item and `total` is their sum.
 */
export function generateAnzanRun(rng, settings) {
  const min = settings.digits === 1 ? 1 : 10 ** (settings.digits - 1);
  const max = 10 ** settings.digits - 1;
  return placeQuestions(rng, settings, ANZAN_QUESTIONS).map((slots) => {
    let previous = null;
    const items = slots.map((question) => {
      if (question) {
        previous = null;
        return { value: question.total, question };
      }
      let value;
      do value = min + Math.floor(rng() * (max - min + 1));
      while (value === previous);
      previous = value;
      return { value, question: null };
    });
    const numbers = items.map((item) => item.value);
    return { items, numbers, total: numbers.reduce((a, b) => a + b, 0) };
  });
}

/** Points for one correct answer: more digits, more numbers and faster flashes pay more. */
const basePoints = (s) => Math.round((60 * s.digits * s.count) / Math.sqrt(s.intervalSec));

function describe(s, items = `${s.count}개`) {
  const playTxt = s.play === 1 ? '다같이 한 화면 진행' : '혼자 합계 입력';
  return `${playTxt} · ${s.digits}자리 숫자 ${items}가 ${s.intervalSec}초 간격으로 나타납니다 · ${s.problems}문제`;
}

/**
 * @param {HTMLElement} container
 * @param {object} ctx
 */
export function mount(container, ctx) {
  const settings = parseAnzanMode(ctx.mode);
  return settings ? mountGame(container, ctx, { ...settings, layout: splitLayout(ctx.mode).layout }) : mountSetup(container, ctx);
}

function mountSetup(container, ctx) {
  const previous = parseAnzanMode(ctx.previousMode);
  const fromRun = splitLayout(ctx.previousMode).layout;
  const resumeCustom = previous && (!previous.presetId || hasLayout(fromRun));
  const layout = resumeCustom ? fromRun : splitLayout(ctx.storage.getPref(LAYOUT_PREF, '')).layout;
  const availableIds = new Set(ANZAN_QUESTIONS.map((q) => q.id));
  layout.picks = layout.picks.filter(({ id }) => availableIds.delete(id));
  let current = { problems: 0, count: 0 };
  let renderLayout = () => {};

  const setup = mountSetupScreen(container, ctx, {
    gameId: 'flash-anzan',
    title: '플래시 암산 · 난이도',
    intro: '숫자가 하나씩 번쩍입니다. 머릿속으로 더해서 <b>합계</b>를 맞히세요.',
    fields: ANZAN_FIELDS,
    presets: ANZAN_PRESETS,
    defaultPreset: ANZAN_DEFAULT_PRESET,
    presetMeta: (p) => `${p.digits}자리 ${p.id === 'custom' ? '· 라운드별' : `× ${p.count}개`} · ${p.intervalSec}초`,
    describe: (values, isCustom) => describe(values, isCustom ? '라운드별 개수' : `${values.count}개`),
    // CUSTOM의 개수는 아래 "라운드별 항목 수"가 정한다.
    disabledText: (field, values, isCustom) => (isCustom && field.key === 'count' ? '라운드별 설정' : null),
    parseMode: parseAnzanMode,
    startError: (values, isCustom) => {
      if (!isCustom || !layout.picks.length) return null;
      const rounds = placeQuestions(ctx.rng, { ...values, layout }, ANZAN_QUESTIONS);
      if (rounds.some((slots, i) => slots.length > roundSize(i + 1)) || rounds.flat().filter(Boolean).length < layout.picks.length) {
        return '커스텀 문제를 모두 넣을 수 없습니다. 라운드별 항목 수를 늘리거나 순서를 조정하세요.';
      }
      return null;
    },
    modeId: (values, isCustom) => (isCustom ? encodeLayout(anzanModeId(values), layout) : anzanModeId(values)),
    prefKey: LAST_MODE_PREF,
    playSwitch: { label: ANZAN_FIELDS[0].valueLabels[0], desc: '직접 합계를 입력해 맞히기' },
    onChange: (values, isCustom) => {
      current = values;
      renderLayout(isCustom);
    },
  });

  const el = document.createElement('div');
  el.className = 'setup-extra fa-layout';
  el.innerHTML = `
    <p class="fa-layout__note">라운드 구성과 커스텀 문제는 <b>CUSTOM</b>에서 적용됩니다.</p>
    <span class="setup-field__label">라운드별 항목 수</span>
    <ul class="setup-list" data-fa-rounds></ul>
    <span class="setup-field__label">커스텀 문제 넣기</span>
    <ul class="setup-list">
      ${ANZAN_QUESTIONS.map((q) => `
        <li class="setup-list__item fa-layout__item">
          <label class="setup-list__label fa-layout__label"><input type="checkbox" data-fa-pick="${q.id}" /><span>${q.label}</span></label>
          <select class="setup-select" data-fa-round="${q.id}" aria-label="${q.label} 라운드"></select>
          <select class="setup-select" data-fa-order="${q.id}" aria-label="${q.label} 순서"></select>
        </li>`).join('')}
    </ul>
  `;
  setup.optionsEl.appendChild(el);

  const roundSize = (round) => layout.counts[round - 1] || current.count;
  const options = (length, unit) =>
    `<option value="0">랜덤</option>${Array.from({ length }, (_, i) => `<option value="${i + 1}">${i + 1}${unit}</option>`).join('')}`;

  /** "커스텀 문장 → 숫자 → …" 로 한 라운드의 순서를 미리 보여준다. */
  function previewOf(round, picks) {
    const mine = picks.filter((p) => p.round === round);
    const slots = new Array(roundSize(round)).fill('숫자');
    for (const pick of mine) {
      if (pick.order) slots[pick.order - 1] = ANZAN_QUESTIONS.find((q) => q.id === pick.id).label;
    }
    const floating = mine.filter((p) => !p.order).length;
    return slots.join(' → ') + (floating ? ` (순서 랜덤 커스텀 ${floating}개)` : '');
  }

  renderLayout = (isCustom) => {
    // 프리셋 미리보기가 더 긴 CUSTOM 구성의 라운드·순서를 지우지 않도록 한다.
    const maxSize = Math.max(...Array.from({ length: current.problems }, (_, i) => roundSize(i + 1)));
    const picks = layout.picks.map(({ id, round, order }) => {
      if (round > current.problems) round = 0;
      if (order > (round ? roundSize(round) : maxSize)) order = 0;
      return { id, round, order };
    });
    if (isCustom) {
      layout.picks = picks;
      ctx.storage.setPref(LAYOUT_PREF, encodeLayout('', layout));
    }
    el.querySelector('[data-fa-rounds]').innerHTML = Array.from({ length: current.problems }, (_, i) => {
      const round = i + 1;
      const size = roundSize(round);
      return `
        <li class="setup-list__item fa-layout__item">
          <span class="setup-list__label fa-layout__label">${round}번째 문제</span>
          <div class="setup-stepper">
            <button type="button" class="setup-stepper__btn" data-fa-size="${round}" data-delta="-1" aria-label="${round}번째 문제 항목 줄이기" ${size <= 1 ? 'disabled' : ''}>−</button>
            <output class="setup-stepper__value" data-fa-size-value="${round}">${size}개</output>
            <button type="button" class="setup-stepper__btn" data-fa-size="${round}" data-delta="1" aria-label="${round}번째 문제 항목 늘리기" ${size >= ROUND_ITEM_COUNTS.length ? 'disabled' : ''}>+</button>
          </div>
          <span class="fa-layout__preview">${previewOf(round, picks)}</span>
        </li>`;
    }).join('');

    for (const q of ANZAN_QUESTIONS) {
      const pick = picks.find((p) => p.id === q.id);
      el.querySelector(`[data-fa-pick="${q.id}"]`).checked = Boolean(pick);
      const roundSelect = el.querySelector(`[data-fa-round="${q.id}"]`);
      roundSelect.innerHTML = options(current.problems, '번째 문제');
      roundSelect.value = String(pick?.round ?? 0);
      roundSelect.disabled = !pick;
      const orderSelect = el.querySelector(`[data-fa-order="${q.id}"]`);
      orderSelect.innerHTML = options(pick?.round ? roundSize(pick.round) : maxSize, '번');
      orderSelect.value = String(pick?.order ?? 0);
      orderSelect.disabled = !pick;
    }
  };
  if (resumeCustom) setup.markCustom(previous);
  else setup.refresh();

  const commit = () => {
    ctx.audio.playClick();
    setup.markCustom();
  };

  const onChange = (e) => {
    const { faPick, faRound, faOrder } = e.target.dataset;
    const id = faPick ?? faRound ?? faOrder;
    if (!id) return;
    if (faPick) {
      layout.picks = e.target.checked
        ? [...layout.picks, { id, round: 0, order: 0 }]
        : layout.picks.filter((p) => p.id !== id);
    } else {
      const mine = layout.picks.find((p) => p.id === id);
      const before = { round: mine.round, order: mine.order };
      mine[faRound ? 'round' : 'order'] = Number(e.target.value);
      // 같은 라운드의 같은 순서는 하나뿐이므로 기존 문제와 맞바꾼다.
      const clash = mine.round && mine.order
        && layout.picks.find((p) => p !== mine && p.round === mine.round && p.order === mine.order);
      if (clash) Object.assign(clash, before);
    }
    commit();
  };
  const onClick = (e) => {
    const button = e.target.closest('[data-fa-size]');
    if (!button) return;
    const round = Number(button.dataset.faSize);
    layout.counts = Array.from({ length: Math.max(layout.counts.length, round) }, (_, i) => layout.counts[i] || 0);
    layout.counts[round - 1] = roundSize(round) + Number(button.dataset.delta);
    commit();
  };
  el.addEventListener('change', onChange);
  el.addEventListener('click', onClick);

  return {
    idle: true,
    unmount() {
      el.removeEventListener('change', onChange);
      el.removeEventListener('click', onClick);
      setup.unmount();
    },
  };
}

/* ============================================================================
 * The game
 * ========================================================================== */
function mountGame(container, ctx, settings) {
  const isParty = settings.play === 1;
  const problems = generateAnzanRun(ctx.rng, settings);

  const root = document.createElement('div');
  root.className = `game-root game-flash-anzan ${isParty ? 'is-party' : ''}`;
  root.innerHTML = `
    <div class="fa-header">
      <span class="fa-header__problem" data-problem></span>
      <span class="pm-score" data-pm-score ${isParty ? 'hidden' : ''}></span>
    </div>
    <div class="fa-stage" data-stage>
      <p class="fa-counter" data-counter></p>
      <div class="fa-number" data-number aria-live="off"></div>
      <p class="fa-question" data-question hidden></p>
      <p class="fa-caption" data-caption></p>
    </div>
    <div class="fa-party-panel" data-party-panel hidden>
      <div class="fa-party-panel__actions">
        <button type="button" class="fa-mc-btn" data-mc-reveal>👁️ 정답 공개 (Space)</button>
        <button type="button" class="fa-mc-btn fa-mc-btn--next" data-mc-next>다음 문제 → (Enter)</button>
      </div>
    </div>
  `;
  container.appendChild(root);

  const problemEl = root.querySelector('[data-problem]');
  const setScore = bindScore(root.querySelector('[data-pm-score]'));
  const stageEl = root.querySelector('[data-stage]');
  const counterEl = root.querySelector('[data-counter]');
  const numberEl = root.querySelector('[data-number]');
  const captionEl = root.querySelector('[data-caption]');
  const questionEl = root.querySelector('[data-question]');
  const partyPanel = root.querySelector('[data-party-panel]');
  const mcRevealBtn = root.querySelector('[data-mc-reveal]');
  const mcNextBtn = root.querySelector('[data-mc-next]');
  const finePointer = !window.matchMedia?.('(pointer: coarse)').matches;
  const entry = createNumberEntry({
    label: '합계 입력', maxDigits: MAX_ANSWER_DIGITS, onSubmit: submit, onKeyClick: ctx.audio.playClick,
  });
  partyPanel.before(entry.form);

  let problemIdx = 0;
  let phase = 'ready'; // ready | flash | answer | feedback | ended
  let phaseClock = 0;
  let activeMs = 0;
  let answerStartMs = 0;
  let answerTimeMs = 0;
  let correctCount = 0;
  let score = 0;
  let streak = 0;
  let shownFlash = '';
  let partyRevealed = false;
  let isPaused = false;
  let finished = false;
  let unmounted = false;
  let rafId = 0;
  let lastTs = performance.now();

  const problem = () => problems[problemIdx];

  function syncStatus() {
    problemEl.textContent = `문제 ${Math.min(problemIdx + 1, problems.length)} / ${problems.length}`;
    setScore(score);
  }

  /** 커스텀 문제 문장. 번쩍일 때는 값 자릿수만큼 빈칸, 정답 화면에서는 채워서 보여준다. */
  function questionHtml({ parts }, revealed) {
    const box = (digit) => `<span class="fa-box">${revealed ? digit : ''}</span>`;
    return parts
      .map((part, i) => (i % 2 ? `<span class="fa-boxes">${[...part].map(box).join('')}</span>` : part))
      .join('');
  }

  function showQuestions(questions, revealed) {
    questionEl.innerHTML = questions.map((q) => `<span class="fa-question__line">${questionHtml(q, revealed)}</span>`).join('');
    questionEl.setAttribute('aria-label', questions.map((q) => (revealed ? q.parts.join('') : q.label)).join(', '));
    questionEl.hidden = questions.length === 0;
  }

  /** 정답 화면: 합계와 식, 그리고 나왔던 커스텀 문제의 답. */
  function showSolution(counter, tone) {
    stageEl.hidden = false;
    setStage(
      counter,
      problem().total.toLocaleString('en-US'),
      problem().numbers.map((n) => n.toLocaleString('en-US')).join(' + '),
      tone
    );
    showQuestions(problem().items.flatMap((item) => (item.question ? [item.question] : [])), true);
  }

  /** `elapsed`초 시점에 보여야 하는 항목. 숫자와 문장 모두 표시 간격을 따른다. */
  function flashAt(elapsed) {
    const index = Math.floor(elapsed / settings.intervalSec);
    const item = problem().items[index];
    if (!item) return null;
    return { index, item, visible: elapsed - index * settings.intervalSec < settings.intervalSec * FLASH_ON_RATIO };
  }

  function setStage(counter, number, caption, tone = '') {
    questionEl.hidden = true;
    numberEl.hidden = false;
    counterEl.textContent = counter;
    numberEl.textContent = number;
    captionEl.textContent = caption;
    stageEl.dataset.tone = tone;
  }

  function enter(next) {
    phase = next;
    phaseClock = 0;
    if (next === 'ready') {
      shownFlash = '';
      partyRevealed = false;
      entry.form.hidden = true;
      partyPanel.hidden = true;
      stageEl.hidden = false;
      const { items } = problem();
      const caption = items.some((item) => item.question)
        ? `${items.length}개가 차례로 나타납니다 · 문장은 빈칸의 숫자를 더하세요`
        : describe({ ...settings, count: items.length });
      setStage(`문제 ${problemIdx + 1} / ${problems.length}`, '준비', caption, 'ready');
    } else if (next === 'flash') {
      partyPanel.hidden = true;
      setStage('', '', '');
    } else if (next === 'answer') {
      answerStartMs = activeMs;
      entry.reset();
      entry.form.hidden = false;
      stageEl.hidden = true;
      if (isParty) {
        partyPanel.hidden = false;
        if (mcRevealBtn) mcRevealBtn.disabled = false;
        if (mcNextBtn) mcNextBtn.textContent = problemIdx + 1 >= problems.length ? '🏁 결과 보기 (Enter)' : '다음 문제 → (Enter)';
      } else {
        partyPanel.hidden = true;
        if (finePointer) entry.input.focus({ preventScroll: true });
      }
    }
    syncStatus();
  }

  function revealPartyAnswer() {
    if (!isParty || phase !== 'answer' || partyRevealed) return;
    partyRevealed = true;
    entry.form.hidden = true;
    ctx.audio.playMatch(1);
    if (mcRevealBtn) mcRevealBtn.disabled = true;
    showSolution('정답 공개!', 'correct');
  }

  function advancePartyProblem() {
    if (!isParty || phase !== 'answer') return;
    ctx.audio.playClick();
    problemIdx += 1;
    if (problemIdx >= problems.length) finish();
    else enter('ready');
  }

  function finish(resultDelayMs = 0) {
    if (finished) return;
    finished = true;
    phase = 'ended';
    const sizes = problems.map((round) => round.items.length);
    const [fewest, most] = [Math.min(...sizes), Math.max(...sizes)];
    const countLabel = fewest === most ? `${most}개` : `${fewest}~${most}개`;
    ctx.completeGame({
      ranked: !isParty,
      resultDelayMs,
      score: isParty ? problems.length * 200 : score,
      timeMs: Math.round(activeMs),
      // Clearing means getting at least 60% of the problems right
      cleared: isParty ? true : correctCount >= Math.ceil(problems.length * 0.6),
      details: isParty
        ? [
            { value: `🎙️ ${problems.length}문제 진행` },
            { value: `⏱ ${(activeMs / 1000).toFixed(1)}초` },
            { value: `🔢 ${settings.digits}자리 × ${countLabel}` },
            { value: `⚡ ${settings.intervalSec}초 간격` },
          ]
        : [
            { value: `🧮 ${correctCount}/${problems.length} 정답` },
            { value: `⏱ 평균 ${(answerTimeMs / problems.length / 1000).toFixed(1)}초` },
            { value: `🔢 ${settings.digits}자리 × ${countLabel}` },
            { value: `⚡ ${settings.intervalSec}초 간격` },
          ],
    });
  }

  function submit(value) {
    if (phase !== 'answer' || isPaused || finished || partyRevealed) return;
    const took = activeMs - answerStartMs;
    const ok = value === problem().total;
    if (isParty) {
      if (ok) {
        revealPartyAnswer();
        counterEl.textContent = '정답!';
      } else {
        ctx.audio.playError();
        entry.showError();
      }
      return;
    }
    answerTimeMs += took;
    if (ok) {
      correctCount += 1;
      streak += 1;
      // Quick answers earn up to +50%
      const points = basePoints({ ...settings, count: problem().items.length });
      const speedBonus = Math.round(points * 0.5 * Math.max(0, 1 - took / 10000));
      score += points + speedBonus + (streak >= 2 ? 50 * Math.min(streak, 5) : 0);
      ctx.audio.playMatch(streak);
    } else {
      streak = 0;
      ctx.audio.playError();
    }
    entry.form.hidden = true;
    showSolution(ok ? '정답!' : `오답 · 입력 ${value.toLocaleString('en-US')}`, ok ? 'correct' : 'wrong');
    phase = 'feedback';
    phaseClock = 0;
    syncStatus();
    if (problemIdx + 1 === problems.length) finish(FEEDBACK_SEC * 1000);
  }

  function step(now) {
    if (unmounted || finished) return;
    rafId = requestAnimationFrame(step);
    const dt = frameDeltaMs(now, lastTs) / 1000;
    lastTs = now;
    if (isPaused) return;
    activeMs += dt * 1000;
    phaseClock += dt;

    if (phase === 'ready' && phaseClock >= READY_SEC) {
      enter('flash');
    } else if (phase === 'flash') {
      const flash = flashAt(phaseClock);
      if (!flash) {
        enter('answer');
        return;
      }
      const { index, item, visible } = flash;
      // 보이는 내용이 바뀔 때만 다시 그린다.
      const key = `${index}:${visible}`;
      if (key === shownFlash) return;
      shownFlash = key;
      if (visible) ctx.audio.playTick();
      const counter = `${index + 1} / ${problem().items.length}`;
      if (!item.question) {
        setStage(counter, visible ? item.value.toLocaleString('en-US') : '', '');
      } else {
        setStage(counter, '', '');
        numberEl.hidden = true;
        if (visible) showQuestions([item.question], false);
      }
    } else if (phase === 'feedback' && phaseClock >= FEEDBACK_SEC) {
      problemIdx += 1;
      enter('ready');
    }
  }

  // --- Input -------------------------------------------------------------------------
  const offPause = ctx.onPause((paused) => {
    isPaused = paused;
    if (!paused) lastTs = performance.now();
  });

  const onPartyClick = (e) => {
    if (!isParty || isPaused || finished) return;
    if (e.target.closest('[data-mc-reveal]')) revealPartyAnswer();
    else if (e.target.closest('[data-mc-next]')) advancePartyProblem();
  };
  const onPartyKey = (e) => {
    if (!isParty || isPaused || finished || phase !== 'answer' || !isGameShortcut(e)) return;
    if (e.code === 'Space') {
      e.preventDefault();
      revealPartyAnswer();
    } else if (e.key === 'Enter' || e.key === 'ArrowRight') {
      e.preventDefault();
      advancePartyProblem();
    }
  };

  partyPanel.addEventListener('click', onPartyClick);
  window.addEventListener('keydown', onPartyKey);

  enter('ready');
  rafId = requestAnimationFrame(step);

  return {
    unmount() {
      unmounted = true;
      cancelAnimationFrame(rafId);
      partyPanel.removeEventListener('click', onPartyClick);
      window.removeEventListener('keydown', onPartyKey);
      offPause();
    },
  };
}
