/**
 * Game: 사진 주관식 퀴즈 (PHOTO QUIZ)
 *
 * 사진을 보고 단어나 문장을 맞힙니다. 사진이 여러 장이면 3초마다 넘어가고, 누르면 확대됩니다.
 * 정답이 적힌 부분은 이미지 힌트를 쓰기 전까지 흐리게 보입니다.
 * - Solo (`play: 0`): 직접 입력, 문제당 제한 시간, 초성·이미지 힌트(점수 차감).
 * - Party (`play: 1`): 한 화면 진행. 초성(`H`), 이미지(`I`), Reveal(`Space`), Next(`Enter`/`→`).
 */
import { bindClock, bindScore, frameDeltaMs } from '../../js/core/clock.js';
import { isGameShortcut } from '../../js/core/dom.js';
import { mountImagePicker } from '../../js/core/image-picker.js';
import { placePicks, splitPicks } from '../../js/core/image-picks.js';
import { WRONG_INPUT_COOLDOWN_MS } from '../../js/core/rules.js';
import { shuffleSeeded } from '../../js/core/seed.js';
import { mountSetupScreen } from '../../js/core/setup-screen.js?v=5';
import { answerSlots, hiddenCount, isCorrectAnswer, plainAnswer } from './answer.js';
import { QUIZ_ITEMS } from './items.js?v=3';
import {
  PHOTO_QUIZ_DEFAULT_PRESET,
  PHOTO_QUIZ_FIELDS,
  PHOTO_QUIZ_PRESETS,
  parsePhotoQuizMode,
  photoQuizModeId,
  photoQuizModeLabel,
} from './settings.js?v=5';

const LAST_MODE_PREF = 'photoQuizLastMode';
const PICKS_PREF = 'photoQuizPicks';
const SLIDE_MS = 3000;
const FEEDBACK_MS = 2200;
const BASE_POINTS = 200;
const SPEED_POINTS = 200;
const HINT_COST = 40;
const IMAGE_HINT_COST = 80;
const MIN_POINTS = 50;
const ZOOM_SCALE = 3;

/** 같은 시드면 같은 출제 순서. */
export function generatePhotoQuizRun(rng, picks = [], rounds) {
  const selected = QUIZ_ITEMS.filter(({ id }) => picks.some((pick) => pick.id === id));
  const total = rounds ?? (selected.length || QUIZ_ITEMS.length);
  if (!selected.length) return shuffleSeeded(rng, QUIZ_ITEMS).slice(0, total);

  const slots = placePicks(rng, total, picks, selected);
  const used = new Set(slots.filter(Boolean));
  const filler = shuffleSeeded(rng, QUIZ_ITEMS.filter((item) => !used.has(item)));
  let next = 0;
  return slots.map((slot) => slot ?? filler[next++]);
}

export function mount(container, ctx) {
  const settings = parsePhotoQuizMode(ctx.mode);
  return settings ? mountGame(container, ctx, settings) : mountSetup(container, ctx);
}

function mountSetup(container, ctx) {
  let picker;
  let wasCustom = false;
  let currentRounds;
  const pickedCount = () => picker?.count() ?? 0;
  const setup = mountSetupScreen(container, ctx, {
    gameId: 'photo-quiz',
    title: '사진 주관식 퀴즈 · 난이도',
    intro: '사진을 보고 <b>정답 단어나 문장</b>을 맞히세요.',
    fields: PHOTO_QUIZ_FIELDS,
    presets: PHOTO_QUIZ_PRESETS,
    defaultPreset: PHOTO_QUIZ_DEFAULT_PRESET,
    presetMeta: (p, v) => v.play === 1 ? `${p.rounds}문제` : `${p.rounds}문제 · ${p.timeSec}초`,
    describe: (v, isCustom) => {
      const run = v.play === 1 ? `다같이 한 화면 진행 · ${v.rounds}문제` : `혼자 주관식 · ${v.rounds}문제 · 문제당 ${v.timeSec}초`;
      const random = isCustom && pickedCount() > 0 && pickedCount() < v.rounds;
      return random ? `${run} · 남은 문제는 무작위 출제` : run;
    },
    parseMode: parsePhotoQuizMode,
    modeId: (v, isCustom) => isCustom ? picker.modeId(photoQuizModeId(v, true)) : photoQuizModeId(v),
    canStep: (f, step, v) => f.key !== 'rounds' || step > 0 || v.rounds > pickedCount(),
    disabledText: (f, v) => (f.key === 'timeSec' && v.play === 1 ? '제한 없음' : null),
    prefKey: LAST_MODE_PREF,
    playSwitch: { label: '혼자 (주관식)', desc: '정답을 직접 입력' },
    onChange: (values, isCustom) => {
      currentRounds = values.rounds;
      if (!picker) return;
      if (isCustom && !wasCustom) setup.optionsEl.open = true;
      wasCustom = isCustom;
      picker.setVisible(isCustom);
      picker.render();
    },
  });

  const previousPicks = splitPicks(ctx.previousMode).picks;
  picker = mountImagePicker(ctx, setup, {
    items: QUIZ_ITEMS.map((item) => ({ ...item, src: item.images[0].src })),
    prefKey: PICKS_PREF,
    capacity: () => currentRounds,
    title: '출제할 사진',
    restoreFrom: previousPicks.length ? ctx.previousMode : ctx.storage.getPref(PICKS_PREF, ''),
  });
  const previous = parsePhotoQuizMode(ctx.previousMode);
  if (previous?.presetId === null) setup.markCustom({ ...previous, rounds: Math.max(previous.rounds, picker.count()) });
  else setup.refresh();

  return {
    idle: true,
    unmount() {
      picker.unmount();
      setup.unmount();
    },
  };
}

function mountGame(container, ctx, settings) {
  const isParty = settings.play === 1;
  const rounds = generatePhotoQuizRun(ctx.rng, splitPicks(ctx.mode).picks, settings.rounds);
  const totalRounds = rounds.length;
  const modeLabel = photoQuizModeLabel(ctx.mode);

  let unmounted = false;
  let isPaused = false;
  let finished = false;
  let roundIndex = 0;
  let roundElapsedMs = 0;
  let slideElapsedMs = 0;
  let slideIndex = 0;
  let feedbackElapsedMs = 0;
  let activePlayMs = 0;
  let cooldownUntilMs = 0;
  let hints = 0;
  let imageHintUsed = false;
  let totalHints = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let score = 0;
  let roundState = 'loading'; // loading | load-error | playing | feedback | ended
  let partyRevealed = false;
  let shakeTimerId = 0;
  let slides = [];
  let lastFrameMs = performance.now();
  let rafId = 0;

  const root = document.createElement('div');
  root.className = `game-root game-photo-quiz ${isParty ? 'is-party' : 'is-solo'}`;
  root.innerHTML = `
    <div class="pq-header">
      <div class="pq-status" data-pq-status role="status"></div>
      <div class="pq-badges">
        <span class="pq-round-pill" data-pq-round></span>
        ${isParty ? '' : '<span class="pm-score" data-pm-score></span><span class="pm-timer" data-pm-timer></span>'}
      </div>
    </div>
    <div class="pq-photo" data-pq-photo>
      <div class="pq-photo__slides" data-pq-slides></div>
      <div class="pq-dots" data-pq-dots aria-hidden="true"></div>
      <div class="pq-banner" data-pq-banner role="status" hidden></div>
    </div>
    <div class="pq-answer" data-pq-answer></div>
    <div class="pq-bottom">
      ${
        isParty
          ? `<div class="pq-controls">
              <button type="button" class="pq-btn" data-pq-hint>💡 초성 힌트 (H)</button>
              <button type="button" class="pq-btn" data-pq-image-hint>🔍 이미지 힌트 (I)</button>
              <button type="button" class="pq-btn" data-pq-reveal>👁️ 정답 공개 (Space)</button>
              <button type="button" class="pq-btn pq-btn--primary" data-pq-next></button>
            </div>`
          : `<form class="pq-form" data-pq-form autocomplete="off">
              <input class="pq-input" data-pq-input type="text" maxlength="40" placeholder="정답 입력" aria-label="정답 입력" enterkeyhint="done" />
              <button type="submit" class="pq-btn pq-btn--primary" data-pq-submit>확인</button>
              <button type="button" class="pq-btn" data-pq-hint>💡 초성 힌트</button>
              <button type="button" class="pq-btn" data-pq-image-hint>🔍 이미지 힌트</button>
            </form>`
      }
      <button type="button" class="pq-btn pq-btn--primary" data-pq-retry hidden>사진 다시 불러오기</button>
    </div>
  `;
  container.appendChild(root);

  const $ = (selector) => root.querySelector(selector);
  const statusEl = $('[data-pq-status]');
  const roundEl = $('[data-pq-round]');
  const photoEl = $('[data-pq-photo]');
  const slidesEl = $('[data-pq-slides]');
  const dotsEl = $('[data-pq-dots]');
  const bannerEl = $('[data-pq-banner]');
  const answerEl = $('[data-pq-answer]');
  const formEl = $('[data-pq-form]');
  const inputEl = $('[data-pq-input]');
  const hintBtn = $('[data-pq-hint]');
  const imageHintBtn = $('[data-pq-image-hint]');
  const retryBtn = $('[data-pq-retry]');
  const setTimer = bindClock($('[data-pm-timer]'));
  const setScore = bindScore($('[data-pm-score]'));

  const item = () => rounds[roundIndex];
  const timeLimitMs = settings.timeSec * 1000;
  const isZoomed = () => photoEl.classList.contains('is-zoomed');

  function syncStatus() {
    if (isParty) return;
    setTimer((timeLimitMs - roundElapsedMs) / 1000);
    setScore(score);
  }

  function renderAnswer(revealed) {
    const lines = answerSlots(item(), hints, revealed);
    const slotHtml = (slot) => `<span class="pq-slot" data-state="${slot.state}">${slot.text}</span>`;
    const wordHtml = (word) => `<span class="pq-word">${word.map(slotHtml).join('')}</span>`;
    answerEl.innerHTML = lines.map((line) => `<div class="pq-line">${line.map(wordHtml).join('')}</div>`).join('');
    answerEl.dataset.lines = lines.length;
    answerEl.setAttribute(
      'aria-label',
      lines.map((line) => line.map((word) => word.map((slot) => slot.text || '□').join('')).join(' ')).join(' / ')
    );
  }

  function unblur() {
    photoEl.classList.add('is-unblurred');
  }

  /** 사진 한 장과, 가릴 영역만큼 잘라 흐리게 겹친 복사본. */
  function createSlide({ src, blur }, index) {
    const slide = document.createElement('div');
    slide.className = 'pq-slide';
    const img = new Image();
    img.alt = `문제 사진 ${index + 1}`;
    img.draggable = false;
    img.src = src;
    slide.appendChild(img);
    for (const [x, y, w, h] of blur) {
      const region = document.createElement('span');
      region.className = 'pq-blur';
      region.style.cssText = `left:${x}%;top:${y}%;width:${w}%;height:${h}%`;
      const copy = img.cloneNode();
      copy.alt = '';
      copy.style.cssText = `left:${(-x / w) * 100}%;top:${(-y / h) * 100}%;width:${10000 / w}%;height:${10000 / h}%`;
      region.appendChild(copy);
      slide.appendChild(region);
    }
    return slide;
  }

  function syncControls() {
    const playing = roundState === 'playing';
    hintBtn.disabled = !playing || partyRevealed || hints >= hiddenCount(item());
    imageHintBtn.disabled = !playing || partyRevealed || imageHintUsed || !item().images.some((i) => i.blur.length);
    retryBtn.hidden = roundState !== 'load-error';
    if (isParty) {
      const nextBtn = $('[data-pq-next]');
      $('[data-pq-reveal]').disabled = !playing || partyRevealed;
      nextBtn.disabled = !playing;
      nextBtn.textContent = roundIndex + 1 >= totalRounds ? '🏁 결과 (Enter)' : '다음 → (Enter)';
      return;
    }
    $('[data-pq-submit]').disabled = !playing;
    inputEl.readOnly = !playing;
  }

  function showSlide(index) {
    slideIndex = index;
    slideElapsedMs = 0;
    photoEl.classList.remove('is-zoomed');
    slides.forEach((slide, i) => slide.classList.toggle('is-active', i === index));
    [...dotsEl.children].forEach((dot, i) => dot.classList.toggle('is-active', i === index));
  }

  function focusInput() {
    // 터치 기기에서는 자동 포커스가 키보드를 띄워 사진을 가립니다.
    if (!isParty && !isPaused && window.matchMedia('(pointer: fine)').matches) inputEl.focus({ preventScroll: true });
  }

  function startRound() {
    roundState = 'loading';
    roundElapsedMs = 0;
    feedbackElapsedMs = 0;
    hints = 0;
    imageHintUsed = false;
    partyRevealed = false;
    photoEl.classList.remove('is-unblurred');
    bannerEl.hidden = true;
    roundEl.textContent = `${roundIndex + 1} / ${totalRounds}`;
    statusEl.textContent = '사진을 불러오는 중…';
    slides = item().images.map(createSlide);
    slidesEl.replaceChildren(...slides);
    dotsEl.innerHTML = slides.length > 1 ? slides.map(() => '<i></i>').join('') : '';
    if (inputEl) inputEl.value = '';
    showSlide(0);
    renderAnswer(false);
    syncControls();
    syncStatus();
  }

  function startWhenImagesAreReady() {
    const images = slides.map((slide) => slide.querySelector('img'));
    if (!images.every((img) => img.complete)) return;
    if (images.some((img) => !img.naturalWidth)) {
      roundState = 'load-error';
      statusEl.textContent = '사진을 불러오지 못했습니다.';
    } else {
      roundState = 'playing';
      statusEl.textContent = '사진을 누르면 확대됩니다.';
    }
    syncControls();
    focusInput();
  }

  function showBanner(tone, text) {
    bannerEl.hidden = false;
    bannerEl.dataset.tone = tone;
    bannerEl.textContent = text;
  }

  function enterFeedback(correct, text) {
    roundState = 'feedback';
    feedbackElapsedMs = 0;
    statusEl.textContent = '';
    renderAnswer(true);
    unblur();
    showBanner(correct ? 'success' : 'error', text);
    syncControls();
    syncStatus();
    if (roundIndex + 1 === totalRounds) finishGame(FEEDBACK_MS);
  }

  function finishGame(resultDelayMs = 0) {
    if (finished || unmounted) return;
    finished = true;
    roundState = 'ended';
    const time = { value: `⏱ ${(activePlayMs / 1000).toFixed(1)}초` };
    ctx.completeGame({
      ranked: !isParty,
      resultDelayMs,
      score,
      timeMs: Math.round(activePlayMs),
      cleared: isParty || correctCount >= Math.ceil(totalRounds * 0.5),
      modeLabel,
      details: isParty
        ? [{ value: `🖼️ ${totalRounds}문제 진행` }, time]
        : [
            { value: `🖼️ ${correctCount}/${totalRounds} 정답` },
            time,
            { value: `💡 힌트 ${totalHints}회` },
            { value: `❌ 오답 ${wrongCount}회` },
          ],
    });
  }

  function nextRound() {
    roundIndex += 1;
    if (roundIndex >= totalRounds) finishGame();
    else startRound();
  }

  function useHint() {
    if (isPaused || roundState !== 'playing' || partyRevealed || hints >= hiddenCount(item())) return;
    hints += 1;
    totalHints += 1;
    ctx.audio.playHint();
    renderAnswer(false);
    syncControls();
    focusInput();
  }

  function useImageHint() {
    if (isPaused || imageHintBtn.disabled) return;
    imageHintUsed = true;
    totalHints += 1;
    ctx.audio.playHint();
    unblur();
    syncControls();
    focusInput();
  }

  function submitAnswer() {
    if (isPaused || finished || roundState !== 'playing') return;
    if (activePlayMs < cooldownUntilMs || !inputEl.value.trim()) return;

    if (isCorrectAnswer(item(), inputEl.value)) {
      const speed = Math.round(SPEED_POINTS * Math.max(0, 1 - roundElapsedMs / timeLimitMs));
      const gained = Math.max(MIN_POINTS, BASE_POINTS + speed - hints * HINT_COST - (imageHintUsed ? IMAGE_HINT_COST : 0));
      score += gained;
      correctCount += 1;
      ctx.audio.playMatch(correctCount);
      enterFeedback(true, `✨ 정답! (+${gained}점)`);
      return;
    }

    wrongCount += 1;
    cooldownUntilMs = activePlayMs + WRONG_INPUT_COOLDOWN_MS;
    ctx.audio.playError();
    statusEl.textContent = '❌ 아쉬워요! 다시 입력해 보세요.';
    formEl.classList.remove('is-shaking');
    void formEl.offsetWidth;
    formEl.classList.add('is-shaking');
    clearTimeout(shakeTimerId);
    shakeTimerId = window.setTimeout(() => formEl.classList.remove('is-shaking'), 320);
    inputEl.select();
  }

  function revealPartyAnswer() {
    if (!isParty || isPaused || roundState !== 'playing' || partyRevealed) return;
    partyRevealed = true;
    statusEl.textContent = '';
    ctx.audio.playHint();
    renderAnswer(true);
    unblur();
    showBanner('success', `정답: ${plainAnswer(item())}`);
    syncControls();
  }

  function advancePartyRound() {
    if (!isParty || isPaused || roundState !== 'playing') return;
    ctx.audio.playClick();
    nextRound();
  }

  function toggleZoom(event) {
    const slide = slides[slideIndex];
    if (isZoomed()) {
      photoEl.classList.remove('is-zoomed');
      slideElapsedMs = 0;
      return;
    }
    const rect = slidesEl.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    slide.style.transformOrigin = `${x}% ${y}%`;
    slide.style.setProperty('--pq-zoom', ZOOM_SCALE);
    photoEl.classList.add('is-zoomed');
  }

  const onClick = (e) => {
    if (isPaused || finished) return;
    if (e.target.closest('[data-pq-hint]')) useHint();
    else if (e.target.closest('[data-pq-image-hint]')) useImageHint();
    else if (e.target.closest('[data-pq-reveal]')) revealPartyAnswer();
    else if (e.target.closest('[data-pq-next]')) advancePartyRound();
    else if (e.target.closest('[data-pq-retry]')) startRound();
    else if (e.target.closest('[data-pq-slides]') && roundState !== 'loading') toggleZoom(e);
  };

  const onSubmit = (e) => {
    e.preventDefault();
    submitAnswer();
  };

  const onKeyDown = (e) => {
    if (!isParty || isPaused || finished || !isGameShortcut(e)) return;
    if (e.code === 'Space') {
      e.preventDefault();
      revealPartyAnswer();
    } else if (e.key === 'Enter' || e.key === 'ArrowRight') {
      e.preventDefault();
      advancePartyRound();
    } else if (e.code === 'KeyH') {
      e.preventDefault();
      useHint();
    } else if (e.code === 'KeyI') {
      e.preventDefault();
      useImageHint();
    }
  };

  root.addEventListener('click', onClick);
  formEl?.addEventListener('submit', onSubmit);
  window.addEventListener('keydown', onKeyDown);

  const offPause = ctx.onPause((paused) => {
    isPaused = paused;
    if (paused) return;
    lastFrameMs = performance.now();
    focusInput();
  });

  function frame(nowMs) {
    if (unmounted || finished) return;
    const dtMs = frameDeltaMs(nowMs, lastFrameMs);
    lastFrameMs = nowMs;

    if (!isPaused) {
      if (roundState === 'loading') {
        startWhenImagesAreReady();
      } else if (roundState !== 'load-error') {
        activePlayMs += dtMs;
        if (slides.length > 1 && !isZoomed()) {
          slideElapsedMs += dtMs;
          if (slideElapsedMs >= SLIDE_MS) showSlide((slideIndex + 1) % slides.length);
        }
        if (roundState === 'playing' && !isParty) {
          roundElapsedMs = Math.min(timeLimitMs, roundElapsedMs + dtMs);
          syncStatus();
          if (roundElapsedMs >= timeLimitMs) {
            ctx.audio.playError();
            enterFeedback(false, '⏰ 시간 초과!');
          }
        } else if (roundState === 'feedback') {
          feedbackElapsedMs += dtMs;
          if (feedbackElapsedMs >= FEEDBACK_MS) nextRound();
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
      clearTimeout(shakeTimerId);
      root.removeEventListener('click', onClick);
      formEl?.removeEventListener('submit', onSubmit);
      window.removeEventListener('keydown', onKeyDown);
      offPause();
    },
  };
}
