/**
 * Game: 사진 주관식 퀴즈 (PHOTO QUIZ)
 *
 * 사진을 보고 단어나 문장을 맞힙니다. 사진이 여러 장이면 3초마다 넘어가고, 누르면 확대됩니다.
 * - Solo (`play: 0`): 직접 입력, 문제당 제한 시간, 초성 힌트(점수 차감).
 * - Party (`play: 1`): 한 화면 진행. Hint(`H`), Reveal(`Space`), Next(`Enter`/`→`).
 */
import { bindClock, bindScore, frameDeltaMs } from '../../js/core/clock.js';
import { isGameShortcut } from '../../js/core/dom.js';
import { WRONG_INPUT_COOLDOWN_MS } from '../../js/core/rules.js';
import { shuffleSeeded } from '../../js/core/seed.js';
import { mountSetupScreen } from '../../js/core/setup-screen.js';
import { answerSlots, hiddenCount, isCorrectAnswer } from './answer.js';
import { QUIZ_ITEMS } from './items.js';
import {
  PHOTO_QUIZ_DEFAULT_PRESET,
  PHOTO_QUIZ_FIELDS,
  PHOTO_QUIZ_PRESETS,
  matchPhotoQuizPreset,
  parsePhotoQuizMode,
  photoQuizModeId,
} from './settings.js';

const LAST_MODE_PREF = 'photoQuizLastMode';
const SLIDE_MS = 3000;
const FEEDBACK_MS = 2200;
const BASE_POINTS = 200;
const SPEED_POINTS = 200;
const HINT_COST = 40;
const MIN_POINTS = 50;
const ZOOM_SCALE = 3;

/** 같은 시드면 같은 출제 순서. */
export function generatePhotoQuizRun(rng) {
  return shuffleSeeded(rng, QUIZ_ITEMS);
}

export function mount(container, ctx) {
  const settings = parsePhotoQuizMode(ctx.mode);
  return settings ? mountGame(container, ctx, settings) : mountSetup(container, ctx);
}

function mountSetup(container, ctx) {
  return mountSetupScreen(container, ctx, {
    gameId: 'photo-quiz',
    title: '사진 주관식 퀴즈 · 난이도',
    intro: '사진을 보고 <b>정답 단어나 문장</b>을 맞히세요.',
    fields: PHOTO_QUIZ_FIELDS,
    presets: PHOTO_QUIZ_PRESETS,
    defaultPreset: PHOTO_QUIZ_DEFAULT_PRESET,
    presetMeta: (p, v) => (v.play === 1 ? `${QUIZ_ITEMS.length}문제` : `${QUIZ_ITEMS.length}문제 · ${p.timeSec}초`),
    describe: (v) =>
      v.play === 1 ? `다같이 한 화면 진행 · ${QUIZ_ITEMS.length}문제` : `혼자 주관식 · ${QUIZ_ITEMS.length}문제 · 문제당 ${v.timeSec}초`,
    parseMode: parsePhotoQuizMode,
    modeId: photoQuizModeId,
    matchPreset: matchPhotoQuizPreset,
    disabledText: (f, v) => (f.key === 'timeSec' && v.play === 1 ? '제한 없음' : null),
    prefKey: LAST_MODE_PREF,
    playSwitch: { label: '혼자 (주관식)', desc: '정답을 직접 입력' },
  });
}

function mountGame(container, ctx, settings) {
  const isParty = settings.play === 1;
  const rounds = generatePhotoQuizRun(ctx.rng);
  const totalRounds = rounds.length;
  const modeLabel =
    (matchPhotoQuizPreset(settings)?.label || `커스텀 ${settings.timeSec}초`) + (isParty ? ' · 다같이' : '');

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
              <button type="button" class="pq-btn" data-pq-reveal>👁️ 정답 공개 (Space)</button>
              <button type="button" class="pq-btn pq-btn--primary" data-pq-next></button>
            </div>`
          : `<form class="pq-form" data-pq-form autocomplete="off">
              <input class="pq-input" data-pq-input type="text" maxlength="40" placeholder="정답 입력" aria-label="정답 입력" enterkeyhint="done" />
              <button type="submit" class="pq-btn pq-btn--primary" data-pq-submit>확인</button>
              <button type="button" class="pq-btn" data-pq-hint>💡 힌트</button>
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
    const words = answerSlots(item(), hints, revealed);
    answerEl.innerHTML = words
      .map(
        (word) =>
          `<span class="pq-word">${word
            .map((slot) => `<span class="pq-slot" data-state="${slot.state}">${slot.text}</span>`)
            .join('')}</span>`
      )
      .join('');
    answerEl.setAttribute(
      'aria-label',
      words.map((word) => word.map((slot) => slot.text || '□').join('')).join(' ')
    );
  }

  function syncControls() {
    const playing = roundState === 'playing';
    hintBtn.disabled = !playing || partyRevealed || hints >= hiddenCount(item());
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
    slides.forEach((img, i) => img.classList.toggle('is-active', i === index));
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
    partyRevealed = false;
    bannerEl.hidden = true;
    roundEl.textContent = `${roundIndex + 1} / ${totalRounds}`;
    statusEl.textContent = '사진을 불러오는 중…';
    slides = item().images.map((src, i) => {
      const img = new Image();
      img.className = 'pq-slide';
      img.alt = `문제 사진 ${i + 1}`;
      img.draggable = false;
      img.src = src;
      return img;
    });
    slidesEl.replaceChildren(...slides);
    dotsEl.innerHTML = slides.length > 1 ? slides.map(() => '<i></i>').join('') : '';
    if (inputEl) inputEl.value = '';
    showSlide(0);
    renderAnswer(false);
    syncControls();
    syncStatus();
  }

  function startWhenImagesAreReady() {
    if (!slides.every((img) => img.complete)) return;
    if (slides.some((img) => !img.naturalWidth)) {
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
    showBanner(correct ? 'success' : 'error', text);
    syncControls();
    syncStatus();
  }

  function finishGame() {
    if (finished || unmounted) return;
    finished = true;
    roundState = 'ended';
    const time = { value: `⏱ ${(activePlayMs / 1000).toFixed(1)}초` };
    ctx.completeGame({
      ranked: !isParty,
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

  function submitAnswer() {
    if (isPaused || finished || roundState !== 'playing') return;
    if (activePlayMs < cooldownUntilMs || !inputEl.value.trim()) return;

    if (isCorrectAnswer(item(), inputEl.value)) {
      const speed = Math.round(SPEED_POINTS * Math.max(0, 1 - roundElapsedMs / timeLimitMs));
      const gained = Math.max(MIN_POINTS, BASE_POINTS + speed - hints * HINT_COST);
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
    showBanner('success', `정답: ${item().answer}`);
    syncControls();
  }

  function advancePartyRound() {
    if (!isParty || isPaused || roundState !== 'playing') return;
    ctx.audio.playClick();
    nextRound();
  }

  function toggleZoom(event) {
    const img = slides[slideIndex];
    if (isZoomed()) {
      photoEl.classList.remove('is-zoomed');
      slideElapsedMs = 0;
      return;
    }
    const rect = slidesEl.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    img.style.transformOrigin = `${x}% ${y}%`;
    img.style.setProperty('--pq-zoom', ZOOM_SCALE);
    photoEl.classList.add('is-zoomed');
  }

  const onClick = (e) => {
    if (isPaused || finished) return;
    if (e.target.closest('[data-pq-hint]')) useHint();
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
