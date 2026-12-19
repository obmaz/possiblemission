import assert from 'node:assert/strict';

const SEED = 'WORKSHOP-42';
const afterCountdown = (page) => page.waitForFunction(() => !document.getElementById('game-stage').inert);

const layoutOf = (page, selector) => page.locator(selector).evaluateAll((elements) => elements.map((el) => {
  const { x, y, width, height } = el.getBoundingClientRect();
  return [x, y, width, height];
}));

/** Choices survive a reload; changing a detail selects CUSTOM, which starts as a copy of EASY. */
async function checkSavedSettings(browser, base) {
  const page = await browser.newPage();
  const checked = (selector) => page.getAttribute(selector, 'aria-checked');
  const value = (key) => page.textContent(`[data-field="${key}"] [data-value]`);
  try {
    await page.goto(`${base}/?game=flash-anzan&mode=setup`);
    await page.locator('.setup').waitFor();
    assert.deepEqual(await page.$$eval('[data-preset]', (els) => els.map((el) => el.dataset.preset)),
      ['easy', 'medium', 'hard', 'custom']);
    assert.equal(await page.textContent('[data-preset="custom"] .setup-preset__meta'), '1자리 · 라운드별 · 1.2초');
    await page.click('[data-playmode="0"]');
    await page.click('[data-preset="medium"]');
    await page.reload();
    await page.locator('.setup').waitFor();
    assert.equal(await checked('[data-playmode="0"]'), 'true');
    assert.equal(await checked('[data-preset="medium"]'), 'true');
    await page.click('.setup-options > summary');
    await page.click('[data-field="count"] [data-step="1"]');
    assert.equal(await checked('[data-preset="custom"]'), 'true');
    await page.click('[data-field="problems"] [data-step="1"]');
    assert.equal(await value('problems'), '6문제', 'question count moves one at a time');
    await page.check('[data-fa-pick="founded"]');
    await page.selectOption('[data-fa-round="founded"]', '6');
    await page.selectOption('[data-fa-order="founded"]', '8');
    await page.reload();
    await page.locator('.setup').waitFor();
    await page.click('.setup-options > summary');
    assert.equal(await checked('[data-preset="custom"]'), 'true');
    assert.equal(await value('count'), '라운드별 설정');
    assert.equal(await page.isDisabled('[data-field="count"] [data-step="1"]'), true);
    assert.equal(await page.textContent('[data-fa-size-value="1"]'), '10개');
    assert.equal(await page.isChecked('[data-fa-pick="founded"]'), true);
    await page.click('[data-preset="easy"]');
    assert.equal(await value('count'), '5개');
    await page.click('[data-preset="custom"]');
    assert.equal(await page.getAttribute('.setup-options', 'open'), null, 'choosing CUSTOM closes previously opened details');
    await page.click('.setup-options > summary');
    assert.equal(await page.textContent('[data-fa-size-value="1"]'), '10개', 'CUSTOM keeps its own values');
    assert.equal(await page.inputValue('[data-fa-round="founded"]'), '6');
    assert.equal(await page.inputValue('[data-fa-order="founded"]'), '8');
    await page.check('[data-fa-pick="hall"]');
    assert.equal(await page.locator('[data-fa-order="hall"] option:last-child').getAttribute('value'), '10');
    await page.click('[data-fa-size="6"][data-delta="1"]');
    for (const id of ['founded', 'hall']) await page.selectOption(`[data-fa-order="${id}"]`, '11');
    await page.click('[data-start]');
    await page.locator('.arcade-toast--warn').waitFor({ timeout: 2000 });
    assert.equal(new URL(page.url()).searchParams.get('mode'), 'setup', 'two questions cannot occupy the only eleventh slot');

    await page.goto(base);
    await page.click('.workshop-more summary');
    await page.click('[data-open="banner-title"]');
    await page.fill('#banner-title-lead-input', '저장되는');
    await page.fill('#banner-title-accent-input', '타이틀');
    await page.press('#banner-title-accent-input', 'Enter');
    await page.reload();
    await page.locator('.hero-banner__title').waitFor();
    assert.equal((await page.textContent('.hero-banner__title')).trim(), '저장되는 타이틀');
  } finally {
    await page.close();
  }
}

async function checkLobbyAndDefaults(page, base) {
  await page.goto(base);
  await page.locator('.game-card:visible').first().waitFor();
  const visible = () => page.locator('.game-card:visible').evaluateAll((cards) => cards.map((card) => card.dataset.gameId));
  assert.deepEqual(await visible(), ['flash-anzan', 'pixel-reveal', 'photo-quiz', 'flash-count', 'hide-seek']);
  await page.click('#hero-games-toggle');
  assert.equal((await visible()).length, 9);
  assert.equal(await page.locator('#hero-games-toggle').textContent(), '인기 게임 보기');
  await page.click('#hero-games-toggle');
  assert.equal((await visible()).length, 5);
  const today = await page.evaluate(() => {
    const d = new Date();
    return [d.getFullYear() % 100, d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('');
  });
  const seed = page.locator('#hero-seed-btn');
  assert.equal(await seed.locator('strong').textContent(), today);
  assert.equal(await page.locator('#player-nick-input, #player-team-input').count(), 0);
  await seed.click();
  await page.fill('#seed-input', 'draft');
  await page.keyboard.press('Escape');
  assert.equal(await seed.locator('strong').textContent(), today);
  await seed.click();
  await page.fill('#seed-input', 'room 15');
  await page.locator('#seed-input').press('Enter');
  assert.equal(await seed.locator('strong').textContent(), 'ROOM-15');
  assert.equal(new URL(page.url()).searchParams.get('seed'), 'ROOM-15');
  const gameIds = [
    'spot-difference', 'dobble', 'flash-anzan', 'memory-match', 'hide-seek',
    'color-trap', 'pixel-reveal', 'flash-count', 'photo-quiz',
  ];
  await page.setViewportSize({ width: 375, height: 667 });
  for (const id of gameIds) {
    await page.goto(`${base}/?game=${id}&mode=setup`);
    await page.locator('.setup').waitFor();
    assert.equal(await page.getAttribute('[data-preset="easy"]', 'aria-checked'), 'true', `${id} starts at EASY before the player chooses`);
    assert.equal(await page.locator('.setup-options').getAttribute('open'), null);
    if (await page.locator('[data-playmode]').count()) {
      assert.equal(await page.getAttribute('[data-playmode="1"]', 'aria-checked'), 'true', `${id} opens in party mode`);
    }
    const start = await page.locator('[data-start]').boundingBox();
    assert.ok(start.y >= 0 && start.y + start.height <= 667, `${id} has a visible quick start`);
    await page.click('[data-preset="custom"]');
    assert.equal(await page.getAttribute('.setup-options', 'open'), null, `${id} keeps CUSTOM details collapsed`);
    await page.click('[data-preset="easy"]');
    if (id === 'spot-difference') {
      await page.click('[data-playmode="1"]');
      assert.match(await page.locator('[data-preset="easy"]').textContent(), /5곳 · 60초 외우기/);
      await page.click('.setup-options > summary');
      await page.click('[data-field="memorizeSec"] [data-step="-1"]');
      assert.match(await page.locator('[data-preset="easy"]').textContent(), /5곳 · 45초 외우기/);
    }
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  const legacy = await page.evaluate(async () => {
    const { parseHideSeekMode, hideSeekModeId } = await import('/games/hide-seek/settings.js');
    const solo = parseHideSeekMode('custom-60-40-4-20-11-60-0-0');
    return { solo, party: parseHideSeekMode(hideSeekModeId({ ...solo, play: 1 })) };
  });
  assert.equal(legacy.solo.play, 0);
  assert.equal(legacy.solo.tiles, 60);
  assert.equal(legacy.party.play, 1);
  assert.equal(legacy.party.tiles, 60);
}

async function checkNumericAnswers(page, base) {
  for (const id of ['flash-anzan', 'flash-count']) {
    await page.goto(`${base}/?game=${id}&mode=easy-party&seed=${SEED}`);
    await page.locator('.game-root').waitFor();
    await afterCountdown(page);
    const anzan = id === 'flash-anzan';
    const answer = await page.evaluate(async ({ id, seed, anzan }) => {
      const { createRng } = await import('/js/core/seed.js');
      const game = await import(`/games/${id}/index.js`);
      const settings = await import(`/games/${id}/settings.js`);
      const parsed = (anzan ? settings.parseAnzanMode : settings.parseFlashCountMode)('easy-party');
      const run = (anzan ? game.generateAnzanRun : game.generateFlashCountRun)(createRng(`${seed}::${id}::easy-party`), parsed);
      return anzan ? run[0].total : run[0].targetCount;
    }, { id, seed: SEED, anzan });
    const input = page.locator('.number-entry input');
    await input.waitFor();
    await input.fill(String(answer + 1));
    const controls = '.number-entry input, .number-entry button, [data-mc-next]';
    const before = await layoutOf(page, controls);
    await input.press('Enter');
    await page.locator('.number-entry__feedback').filter({ hasText: '오답' }).waitFor();
    assert.deepEqual(await layoutOf(page, controls), before, id + ' keeps input and controls in place');
    assert.equal(await input.isVisible(), true, `${id} allows immediate retry`);
    assert.equal(await page.locator('[data-mc-reveal]').isEnabled(), true, `${id} does not reveal an incorrect answer`);
    for (const digit of String(answer)) await page.locator(`[data-key="${digit}"]`).click();
    assert.equal(await input.inputValue(), String(answer));
    assert.equal(await page.locator('.number-entry__feedback').textContent(), '');
    await page.locator('.number-entry__submit').click();
    await page.locator(anzan ? '.fa-counter' : '.fc-solution').filter({ hasText: '정답!' }).waitFor();
    assert.equal(await page.locator('[data-mc-reveal]').isDisabled(), true);
    assert.equal(await page.locator(anzan ? '.fa-caption' : '.fc-review__picture .fc-icon-grid').isVisible(), true, `${id} keeps the problem visible beside the solution`);
    assert.equal(await page.locator(anzan ? '.fa-number' : '.fc-solution strong').textContent(), anzan ? String(answer) : `${answer}개`);
    await page.click('[data-mc-next]');
    assert.match(await page.locator(anzan ? '[data-problem]' : '[data-fc-round]').textContent(), /2\s*\//);
  }
  await page.goto(`${base}/?game=flash-count&mode=easy&seed=${SEED}`);
  await page.locator('.number-entry input').waitFor();
  await page.fill('.number-entry input', '999');
  await page.locator('.number-entry input').press('Enter');
  await page.locator('.fc-solution').filter({ hasText: '오답' }).waitFor();
}

async function checkCombinedAnswers(page, base) {
  await page.goto(`${base}/?game=hide-seek&mode=easy-party&seed=${SEED}`);
  await page.locator('[data-box]').first().waitFor();
  await afterCountdown(page);
  const letters = await page.evaluate(async (seed) => {
    const { createRng } = await import('/js/core/seed.js');
    const { generateHideSeekRun } = await import('/games/hide-seek/index.js');
    const { parseHideSeekMode } = await import('/games/hide-seek/settings.js');
    return generateHideSeekRun(createRng(`${seed}::hide-seek::easy-party`), parseHideSeekMode('easy-party')).targets.map((t) => t.letter);
  }, SEED);
  const last = letters.length - 1;
  const button = page.locator('[data-party-check]');
  assert.equal(await button.textContent(), '정답 확인');
  assert.equal(await page.locator('.df-help, .df-footer').count(), 0);
  assert.equal(await page.locator('[data-pm-timer]').isVisible(), false);
  for (let i = 0; i < last; i += 1) await page.fill(`[data-box="${i}"]`, letters[i]);
  assert.equal(await button.isDisabled(), true);
  assert.equal(await page.locator('.df-target.is-solved').count(), 0);
  const wrong = letters[last] === 'Z' ? 'Y' : 'Z';
  await page.fill(`[data-box="${last}"]`, wrong);
  const score = await page.locator('[data-pm-score]').textContent();
  const controls = '[data-box], [data-party-check], [data-df-hint], [data-df-canvas]';
  const before = await layoutOf(page, controls);
  await button.click();
  assert.deepEqual(await layoutOf(page, controls), before);
  assert.equal(await page.locator('[data-party-feedback]').textContent(), '오답입니다.');
  assert.equal(await page.locator('.df-target.is-solved, .df-target.is-wrong, .df-target input:disabled').count(), 0, 'no partial correctness is disclosed');
  assert.deepEqual(await page.locator('[data-box]').evaluateAll((boxes) => boxes.map((box) => box.value)), [...letters.slice(0, last), wrong]);
  assert.equal(await page.locator('[data-pm-score]').textContent(), score);
  await page.fill(`[data-box="${last}"]`, '');
  assert.equal(await button.isDisabled(), true);
  await page.fill(`[data-box="${last}"]`, letters[last]);
  await button.click();
  assert.equal(await page.locator('.df-target.is-solved').count(), letters.length);
  await page.locator('.result-hero__status').filter({ hasText: '진행 완료' }).waitFor();
  assert.equal(await page.locator('.result-hero__score, .new-record-pill').count(), 0);
  const partyRecord = await page.evaluate(() => JSON.parse(localStorage.getItem('pm_arcade_v1_pb') || '{}')['hide-seek']?.['easy-party']);
  assert.equal(partyRecord, undefined);
  await page.click('#result-change-btn');
  assert.equal(await page.getAttribute('[data-playmode="1"]', 'aria-checked'), 'true');
  await page.click('[data-preset="medium"]');
  await page.click('[data-start]');
  assert.equal(new URL(page.url()).searchParams.get('mode'), 'medium-party');
}

async function checkTouchLayout(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1024, height: 700 }, isMobile: true, hasTouch: true });
  try {
    const page = await context.newPage();
    for (const size of [{ width: 1024, height: 700 }, { width: 932, height: 430 }, { width: 375, height: 580 }]) {
      await page.setViewportSize(size);
      await page.goto(`${base}/?game=color-trap&mode=easy&seed=${SEED}`);
      await page.locator('.ct-choices').waitFor();
      const layout = await page.evaluate(() => {
        const directive = document.querySelector('.ct-directive').getBoundingClientRect();
        const choices = document.querySelector('.ct-choices').getBoundingClientRect();
        const buttons = [...document.querySelectorAll('.game-hud__actions > button:not([hidden]), #hud-more-btn')];
        const rects = buttons.map((button) => button.getBoundingClientRect());
        return {
          near: choices.top - directive.bottom >= -1 && choices.top - directive.bottom <= 16,
          disjoint: rects.every((rect, i) => !rects[i + 1] || rect.right <= rects[i + 1].left + 1),
          labelsFit: buttons.every((button) => button.scrollWidth <= button.clientWidth + 2),
          boardFits: document.querySelector('.game-root').scrollHeight <= document.querySelector('.game-root').clientHeight + 1,
        };
      });
      assert.deepEqual(layout, { near: true, disjoint: true, labelsFit: true, boardFits: true }, `${size.width}×${size.height} touch layout`);
    }
    await page.goto(`${base}/?game=color-trap&mode=easy-party&seed=${SEED}`);
    await page.locator('.ct-word').waitFor();
    await afterCountdown(page);
    await page.click('[data-mc-reveal]');
    assert.equal(await page.locator('.ct-stage .ct-word').isVisible(), true);
    assert.equal(await page.locator('.ct-stage .ct-solution').isVisible(), true);
    assert.deepEqual(await page.locator('.ct-review-heading').allTextContents(), ['문제', '정답']);
    const panels = await page.locator('.ct-review-panel').evaluateAll((els) => els.map((el) => ({ width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height })));
    assert.ok(Math.abs(panels[0].width - panels[1].width) <= 1 && Math.abs(panels[0].height - panels[1].height) <= 1);
    await page.setViewportSize({ width: 667, height: 375 });
    await page.goto(`${base}/?game=color-trap&mode=custom-1-20-190-5&seed=${SEED}`);
    await page.locator('.ct-stage').waitFor();
    await afterCountdown(page);
    await page.click('[data-mc-next]');
    await page.click('[data-mc-reveal]');
    const gridFits = await page.locator('.ct-grid-tile, .ct-reveal-pill').evaluateAll((els) => els.every((el) => {
      const rect = el.getBoundingClientRect();
      const panel = el.closest('.ct-review-panel').getBoundingClientRect();
      return rect.top >= panel.top && rect.bottom <= panel.bottom + 1 && parseFloat(getComputedStyle(el).fontSize) <= rect.height;
    }));
    assert.equal(gridFits, true, 'the revealed largest grid and answer fit their panels in short landscape');
    const withinScreen = (selector) => page.locator(selector).evaluateAll((els) =>
      els.length > 0 && els.every((el) => {
        const rect = el.getBoundingClientRect();
        return rect.height > 0 && rect.top >= 0 && rect.bottom <= innerHeight + 1;
      }));
    await page.goto(`${base}/?game=memory-match&mode=hard`);
    await page.locator('.mm-card.is-preview').first().waitFor();
    await afterCountdown(page);
    assert.equal(await withinScreen('.mm-card'), true, 'all cards fit during memorization');
    await page.click('[data-mm-preview-skip]');
    assert.equal(await withinScreen('.mm-card'), true, 'all cards fit after the preview');
    await page.goto(`${base}/?game=flash-count&mode=easy-party`);
    await page.locator('.number-entry input').waitFor();
    assert.equal(await page.locator('[data-fc-status]').innerText(), '');
    await page.fill('.number-entry input', '999');
    await page.locator('.number-entry input').press('Enter');
    assert.equal(await withinScreen('.number-entry input, .number-entry__feedback, [data-mc-reveal], [data-mc-next]'), true);
  } finally {
    await context.close();
  }
}

async function checkSpotPartyNoPenalty(page, base) {
  const mode = 'cafe-easy-party-60';
  await page.goto(`${base}/?game=spot-difference&mode=${mode}&seed=${SEED}`);
  await page.locator('[data-sd-loading]').waitFor({ state: 'detached' });
  await afterCountdown(page);
  await page.click('[data-sd-party-skip]');
  const scores = await page.evaluate(async ({ seed, mode }) => {
    const { createRng } = await import('/js/core/seed.js');
    const { parseModeConfig, resolveRoundData } = await import('/games/spot-difference/round.js');
    const cfg = parseModeConfig(mode);
    const targets = resolveRoundData(createRng(`${seed}::spot-difference::${mode}`), cfg.stage, cfg.targetCount, cfg.difficulty.id).anomalies;
    const canvas = document.querySelector('[data-sd-canvas="mod"]');
    const tap = (x, y) => {
      const rect = canvas.getBoundingClientRect();
      canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse', clientX: rect.left + x * rect.width, clientY: rect.top + y * rect.height }));
    };
    const score = () => Number(document.querySelector('[data-pm-score]').textContent.replace(/\D/g, ''));
    tap(targets[0].x, targets[0].y);
    const before = score();
    tap(0.001, 0.001);
    const after = score();
    tap(targets[1].x, targets[1].y);
    return { before, after, next: score() };
  }, { seed: SEED, mode });
  assert.ok(scores.before >= 600);
  assert.equal(scores.after, scores.before, 'party misses do not deduct score');
  assert.ok(scores.next - scores.after >= 720, 'party misses preserve the streak and allow an immediate correct tap');
  assert.equal(await page.locator('[data-pm-score]').isVisible(), false);
}

async function checkTogetherControls(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1024, height: 700 }, hasTouch: true, isMobile: true });
  try {
    const page = await context.newPage();
    await page.goto(`${base}/?game=hide-seek&mode=easy-party&seed=${SEED}`);
    await page.locator('[data-df-hint]').waitFor();
    await afterCountdown(page);
    for (const size of [{ width: 1024, height: 700 }, { width: 932, height: 430 }, { width: 375, height: 580 }, { width: 320, height: 568 }]) {
      await page.setViewportSize(size);
      const beside = await page.evaluate(() => {
        const targets = document.querySelector('.df-targets').getBoundingClientRect();
        const buttons = document.querySelector('.df-actions').getBoundingClientRect();
        return buttons.left >= targets.right - 1 && buttons.top < targets.bottom && targets.top < buttons.bottom;
      });
      assert.equal(beside, true, `answer/hint buttons sit beside the targets at ${size.width}px`);
    }
    await page.setViewportSize({ width: 1024, height: 700 });
    const yellowPixels = () => page.locator('[data-df-canvas]').evaluate((canvas) => {
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 16) if (pixels[i] > 210 && pixels[i + 1] > 145 && pixels[i + 2] < 180) count += 1;
      return count;
    });
    const before = await yellowPixels();
    await page.click('[data-df-hint]');
    await page.waitForFunction((minimum) => {
      const canvas = document.querySelector('[data-df-canvas]');
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      let count = 0;
      for (let i = 0; i < pixels.length; i += 16) if (pixels[i] > 210 && pixels[i + 1] > 145 && pixels[i + 2] < 180) count += 1;
      return count > minimum;
    }, before + 10, { timeout: 4000 });
    assert.equal(await page.locator('.df-target.is-hinted').count(), 1);
    assert.ok(await yellowPixels() > before + 10, 'the hinted tile is visibly gold on the canvas');
    const boxCount = await page.locator('[data-box]').count();
    assert.deepEqual(await page.locator('[data-box]').evaluateAll((boxes) => boxes.map((box) => box.value)), new Array(boxCount).fill(''));
    const firstHint = await page.locator('.df-target.is-hinted').getAttribute('data-target');
    await page.click('[data-df-hint]');
    assert.notEqual(await page.locator('.df-target.is-hinted').getAttribute('data-target'), firstHint);
    await page.locator('[data-box="0"]').tap();
    const typed = 'ABCDEFGH'.slice(0, boxCount);
    for (const letter of typed) await page.keyboard.insertText(letter);
    assert.deepEqual(await page.locator('[data-box]').evaluateAll((boxes) => boxes.map((box) => box.value)), typed.split(''));
    assert.equal(await page.locator('[data-party-check]').isEnabled(), true);

    await page.goto(`${base}/?game=flash-anzan&mode=easy-party&seed=${SEED}`);
    await page.locator('.number-entry:not([hidden])').waitFor();
    assert.equal(await page.locator('.number-entry__keys').isVisible(), true);
    assert.equal(await page.locator('.number-entry input').getAttribute('inputmode'), 'none');
    await page.click('[data-key="7"]');
    await page.click('[data-key="8"]');
    await page.click('[data-key="⌫"]');
    assert.equal(await page.locator('.number-entry input').inputValue(), '7');
    await page.click('[data-key="C"]');
    await page.click('[data-key="0"]');
    await page.click('.number-entry__submit');
    assert.match(await page.locator('.number-entry__feedback').textContent(), /오답/);
    await page.click('[data-key="2"]');
    assert.equal(await page.locator('.number-entry input').inputValue(), '2');
    assert.equal(await page.locator('.number-entry__feedback').textContent(), '');
    await page.setViewportSize({ width: 375, height: 580 });
    assert.equal(await page.locator('.number-entry__keys').isVisible(), true);
  } finally {
    await context.close();
  }
}

async function checkUnlimitedParty(page, base) {
  await page.goto(base);
  await page.locator('.game-card:visible').first().waitFor();
  const state = await page.evaluate(async () => {
    const { mount } = await import('/games/hide-seek/index.js');
    const { createRng } = await import('/js/core/seed.js');
    const container = document.createElement('div');
    container.style.cssText = 'width:1000px;height:600px';
    document.body.appendChild(container);
    const originalRaf = window.requestAnimationFrame;
    const originalCancel = window.cancelAnimationFrame;
    let nextFrame;
    let finished = false;
    window.requestAnimationFrame = (fn) => { nextFrame = fn; return 1; };
    window.cancelAnimationFrame = () => {};
    let instance;
    try {
      instance = mount(container, {
        mode: 'easy-party', rng: createRng('UNLIMITED'),
        audio: new Proxy({}, { get: () => () => {} }),
        onPause: (fn) => { fn(false); return () => {}; },
        completeGame: () => { finished = true; },
      });
      let now = performance.now();
      for (let frame = 0; frame < 850; frame += 1) { now += 120; nextFrame(now); }
      container.querySelector('[data-df-hint]').click();
      return {
        finished,
        inputsEnabled: [...container.querySelectorAll('[data-box]')].every((box) => !box.disabled),
        hintWorks: container.querySelectorAll('.is-hinted').length === 1,
      };
    } finally {
      instance?.unmount();
      container.remove();
      window.requestAnimationFrame = originalRaf;
      window.cancelAnimationFrame = originalCancel;
    }
  });
  assert.deepEqual(state, { finished: false, inputsEnabled: true, hintWorks: true }, 'party play continues beyond the 90-second solo limit');
}

export async function verifyWorkshopPaths(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await checkSavedSettings(browser, base);
    await checkLobbyAndDefaults(page, base);
    await checkNumericAnswers(page, base);
    await checkCombinedAnswers(page, base);
    await checkSpotPartyNoPenalty(page, base);
    await checkTouchLayout(browser, base);
    await checkTogetherControls(browser, base);
    await checkUnlimitedParty(page, base);
    assert.deepEqual(errors, []);
    console.log('Workshop lobby, EASY defaults, numeric input, combined answers and touch layout passed.');
  } finally {
    await page.close();
  }
}
