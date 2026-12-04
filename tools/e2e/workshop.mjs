import assert from 'node:assert/strict';

const SEED = 'WORKSHOP-42';
const afterCountdown = (page) => page.waitForFunction(() => !document.getElementById('game-stage').inert);

async function checkLobbyAndDefaults(page, base) {
  await page.goto(base);
  await page.locator('.game-card:visible').first().waitFor();
  const visible = () => page.locator('.game-card:visible').evaluateAll((cards) => cards.map((card) => card.dataset.gameId));
  assert.deepEqual(await visible(), ['flash-anzan', 'hide-seek', 'color-trap', 'pixel-reveal', 'flash-count']);
  await page.click('#hero-games-toggle');
  assert.equal((await visible()).length, 8);
  assert.equal(await page.locator('#hero-games-toggle').textContent(), '인기 게임 보기');
  await page.click('#hero-games-toggle');
  assert.equal((await visible()).length, 5);
  const preferences = {
    'spot-difference': 'spotDiffLastMode', dobble: 'dobbleLastMode',
    'flash-anzan': 'anzanLastMode', 'memory-match': 'memoryMatchLastMode',
    'hide-seek': 'hideSeekLastMode', 'color-trap': 'colorTrapLastMode',
    'pixel-reveal': 'pixelRevealLastMode', 'flash-count': 'flashCountLastMode',
  };
  await page.evaluate(async (prefs) => {
    const storage = await import('/js/core/storage.js');
    for (const key of Object.values(prefs)) storage.setPref(key, 'hard');
  }, preferences);
  for (const id of Object.keys(preferences)) {
    await page.goto(`${base}/?game=${id}&mode=setup`);
    await page.locator('.setup').waitFor();
    assert.equal(await page.getAttribute('[data-preset="easy"]', 'aria-checked'), 'true', `${id} starts at EASY after a saved HARD run`);
  }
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
    const input = page.locator(anzan ? '[data-input]' : '[data-count-input]');
    await input.waitFor();
    await input.fill(String(answer + 1));
    await input.press('Enter');
    await page.locator(anzan ? '[data-answer-feedback]' : '[data-count-feedback]').filter({ hasText: '오답' }).waitFor();
    assert.equal(await input.isVisible(), true, `${id} allows immediate retry`);
    assert.equal(await page.locator('[data-mc-reveal]').isEnabled(), true, `${id} does not reveal an incorrect answer`);
    await input.fill(String(answer));
    await input.press('Enter');
    await page.locator(anzan ? '.fa-counter' : '.fc-solution').filter({ hasText: '정답!' }).waitFor();
    assert.equal(await page.locator('[data-mc-reveal]').isDisabled(), true);
    assert.equal(await page.locator(anzan ? '.fa-caption' : '.fc-review__picture .fc-icon-grid').isVisible(), true, `${id} keeps the problem visible beside the solution`);
    assert.equal(await page.locator(anzan ? '.fa-number' : '.fc-solution strong').textContent(), anzan ? String(answer) : `${answer}개`);
    await page.click('[data-mc-next]');
    assert.match(await page.locator(anzan ? '[data-problem]' : '[data-fc-round]').textContent(), /2\s*\//);
  }
  await page.goto(`${base}/?game=flash-count&mode=easy&seed=${SEED}`);
  await page.locator('[data-count-input]').waitFor();
  await page.fill('[data-count-input]', '999');
  await page.locator('[data-count-input]').press('Enter');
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
  const button = page.locator('[data-party-check]');
  await page.fill('[data-box="0"]', letters[0]);
  await page.fill('[data-box="1"]', letters[1]);
  assert.equal(await button.isDisabled(), true);
  assert.equal(await page.locator('.df-target.is-solved').count(), 0);
  const wrong = letters[2] === 'Z' ? 'Y' : 'Z';
  await page.fill('[data-box="2"]', wrong);
  const score = await page.locator('[data-pm-score]').textContent();
  const timer = await page.locator('[data-pm-timer]').textContent();
  await button.click();
  assert.match(await page.locator('[data-party-feedback]').textContent(), /^오답입니다\. 세 답을 다시 확인하세요\.$/);
  assert.equal(await page.locator('.df-target.is-solved, .df-target.is-wrong, .df-target input:disabled').count(), 0, 'no partial correctness is disclosed');
  assert.deepEqual(await page.locator('[data-box]').evaluateAll((boxes) => boxes.map((box) => box.value)), [letters[0], letters[1], wrong]);
  assert.equal(await page.locator('[data-pm-score]').textContent(), score);
  const seconds = (text) => text.split(':').reduce((sum, n) => sum * 60 + Number(n), 0);
  assert.ok(seconds(timer) - seconds(await page.locator('[data-pm-timer]').textContent()) <= 1, 'a wrong set has no time penalty');
  await page.fill('[data-box="2"]', '');
  assert.equal(await button.isDisabled(), true);
  await page.fill('[data-box="2"]', letters[2]);
  await button.click();
  assert.equal(await page.locator('.df-target.is-solved').count(), 3);
  await page.locator('.result-hero__status').filter({ hasText: '성공' }).waitFor();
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
}

export async function verifyWorkshopPaths(browser, base) {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  try {
    await checkLobbyAndDefaults(page, base);
    await checkNumericAnswers(page, base);
    await checkCombinedAnswers(page, base);
    await checkSpotPartyNoPenalty(page, base);
    await checkTouchLayout(browser, base);
    assert.deepEqual(errors, []);
    console.log('Workshop lobby, EASY defaults, numeric input, combined answers and touch layout passed.');
  } finally {
    await page.close();
  }
}
