import { launchCard } from './helpers.mjs';
import assert from 'node:assert/strict';

async function checkMemoryAndNavigation(page, base) {
  await page.goto(`${base}/games/dobble/index.html?seed=REVIEW42&mode=unknown`);
  await page.locator('.setup').waitFor();
  const standaloneUrl = page.url();
  assert.equal(new URL(standaloneUrl).searchParams.get('mode'), 'setup');
  await page.click('.game-hud a');
  await page.locator('.game-card:visible').first().waitFor();
  assert.equal(new URL(page.url()).searchParams.get('seed'), 'REVIEW42');

  await launchCard(page, 'memory-match');
  await page.focus('[data-preset="medium"]');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await page.getAttribute('[data-preset="easy"]', 'aria-checked'), 'true');
  await page.click('[data-start]');
  await page.locator('.mm-grid').waitFor();
  const historyLength = await page.evaluate(() => history.length);
  await page.reload();
  await page.locator('.mm-grid').waitFor();
  assert.equal(await page.evaluate(() => history.length), historyLength);
  await page.waitForFunction(() => !document.getElementById('game-stage').inert);
  await page.focus('#hud-pause-btn');
  await page.keyboard.press('Space');
  await page.locator('#pause-curtain').waitFor();
  assert.equal(await page.getAttribute('#game-stage', 'inert'), '');
  assert.equal(await page.locator('.mm-card.is-preview').count(), 12);
  const pairs = await page.locator('.mm-card').evaluateAll((cards) => {
    const groups = new Map();
    for (const card of cards) {
      const label = card.getAttribute('aria-label').split(': ')[1];
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push(card.dataset.index);
    }
    return [...groups.values()];
  });
  assert.equal(pairs.length, 6);
  assert.ok(pairs.every((pair) => pair.length === 2));
  await page.click('[data-resume]');
  await page.click('[data-mm-preview-skip]');
  const card = (index) => page.locator(`.mm-card[data-index="${index}"]`);
  await card(pairs[0][0]).click();
  await card(pairs[1][0]).click();
  await page.locator('.mm-card.is-mismatch').first().waitFor({ state: 'hidden' });
  for (const [a, b] of pairs) {
    await card(a).click();
    await card(b).click();
  }
  const best = await page.evaluate(() => JSON.parse(localStorage.getItem('pm_arcade_v1_pb'))?.['memory-match']?.easy);
  assert.ok(best?.score > 0, 'the final match commits the record before the celebration ends');
  await page.locator('#result-lobby-btn').waitFor();
  assert.equal(await page.locator('.result-hero__status').textContent(), '성공');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'result-lobby-btn');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'result-retry-btn');
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'result-lobby-btn');
  await page.keyboard.press('Enter');
  await page.locator('#lobby-view').waitFor();
  await page.goBack();
  await page.locator('.setup').waitFor();
  assert.equal(page.url(), standaloneUrl);
}

async function checkImageRecovery(page, base) {
  const images = '**/games/pixel-reveal/assets/*.jpg';
  await page.route(images, (route) => route.abort());
  await page.goto(`${base}/?game=pixel-reveal&mode=easy-party&seed=REVIEW42`);
  await page.locator('[data-retry-image]').waitFor();
  const round = page.locator('[data-pr-round]');
  assert.equal(await round.textContent(), '1 / 4');
  await page.waitForTimeout(1200);
  assert.equal(await round.textContent(), '1 / 4');
  assert.equal(await page.locator('#result-lobby-btn').count(), 0);
  await page.unroute(images);
  await page.click('[data-retry-image]');
  await page.locator('[data-mc-reveal]:enabled').waitFor();
  await page.click('[data-mc-reveal]');
  assert.equal(await round.textContent(), '1 / 4');
  const expectedAnswer = await page.evaluate(async () => {
    const { createRng } = await import('/js/core/seed.js');
    const { generatePixelRevealRun } = await import('/games/pixel-reveal/index.js');
    const { parsePixelRevealMode } = await import('/games/pixel-reveal/settings.js');
    return generatePixelRevealRun(createRng('REVIEW42::pixel-reveal::easy-party'), parsePixelRevealMode('easy-party'))[0].item.label;
  });
  assert.equal(await page.locator('[data-pr-banner]').textContent(), `정답: ${expectedAnswer}`);
  assert.equal(await page.locator('[data-pr-status]').textContent(), '');
  assert.equal((await page.locator('.game-root').innerText()).split(expectedAnswer).length - 1, 1);

  const spotImages = '**/games/spot-difference/assets/cafe/*.jpg';
  await page.route(spotImages, (route) => route.abort());
  await page.goto(`${base}/?game=spot-difference&mode=cafe-hard&seed=REVIEW42`);
  const retry = page.locator('[data-sd-loading] button').first();
  await retry.waitFor();
  await page.unroute(spotImages);
  await retry.click();
  await page.locator('[data-sd-loading]').first().waitFor({ state: 'detached' });
  await page.waitForFunction(() => !document.getElementById('game-stage').inert);
  // This visible patch of the vase is inside the composited photo box and outside its old circle.
  const canvas = page.locator('[data-sd-canvas="mod"]');
  const rect = await canvas.boundingBox();
  const x = rect.x + rect.width * 0.035;
  const y = rect.y + rect.height * 0.501116;
  await page.mouse.click(x, y);
  assert.equal(await page.locator('[data-sd-count]').textContent(), '1 / 9');
  await page.mouse.click(x, y);
  assert.equal(await page.locator('[data-sd-count]').textContent(), '1 / 9');
  await page.keyboard.press('h');
  await page.click('#hud-pause-btn');
  await page.waitForTimeout(3700);
  assert.equal(await page.locator('.sd-dot.is-hinted').count(), 1);
  await page.click('[data-resume]');
  await page.locator('.sd-dot.is-hinted').waitFor({ state: 'detached', timeout: 5500 });
}

async function checkPendingLaunch(page, base) {
  let release;
  const hold = new Promise((resolve) => { release = resolve; });
  const isDobbleModule = (url) => new URL(url).pathname.endsWith('/games/dobble/index.js');
  await page.route(isDobbleModule, async (route) => {
    await hold;
    await route.abort();
  });
  await page.goto(`${base}/?seed=REVIEW42`);
  const pending = page.waitForRequest((request) => isDobbleModule(request.url()));
  await launchCard(page, 'dobble');
  await pending;
  try {
    await page.click('#hud-exit-btn');
    await launchCard(page, 'color-trap');
    await page.locator('.game-color-trap.setup').waitFor();
  } finally {
    release();
  }
  await page.click('[data-start]');
  await page.locator('.game-color-trap [data-ct-stage]').waitFor();
  assert.equal(new URL(page.url()).searchParams.get('game'), 'color-trap');
}

async function checkCachedPhotoModules(page, base) {
  const viewport = page.viewportSize();
  const oldSetupUrl = (url) => url.pathname.endsWith('/js/core/setup-screen.js') && !url.search;
  const photoModules = (url) => !url.search && /\/games\/(photo-quiz|pixel-reveal)\/(index|manifest|settings)\.js$/.test(url.pathname);
  await page.route(oldSetupUrl, async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace('    refresh: render,', '');
    await route.fulfill({ response, body });
  });
  await page.route(photoModules, (route) => route.abort());
  try {
    await page.setViewportSize({ width: 320, height: 700 });
    for (const [game, photo] of [['pixel-reveal', '.pr-canvas'], ['photo-quiz', '.pq-slide img']]) {
      await page.goto(`${base}/?seed=CACHECHECK`);
      await launchCard(page, game);
      await page.locator(`.game-${game}.setup`).waitFor({ timeout: 5000 });
      if (game === 'photo-quiz') await page.click('[data-preset="custom"]');
      await page.click('.setup-options > summary');
      const labelFits = await page.locator('[data-image-pick-open]').evaluate((button) => {
        const range = document.createRange();
        range.selectNodeContents(button);
        const label = range.getBoundingClientRect();
        const bounds = button.getBoundingClientRect();
        return label.top >= bounds.top && label.bottom <= bounds.bottom
          && label.left >= bounds.left && label.right <= bounds.right;
      });
      assert.ok(labelFits, `${game} keeps the image picker label inside the button on a narrow screen`);
      if (game === 'photo-quiz') {
        for (let i = 0; i < 4; i += 1) await page.click('[data-field="rounds"] [data-step="-1"]');
        await page.click('[data-image-pick-open]');
        await page.click('[data-pick-card="stone2"]');
        await page.keyboard.press('Escape');
      }
      await page.click('[data-start]');
      await page.locator(photo).first().waitFor({ timeout: 5000 });
      if (game === 'photo-quiz') assert.equal(await page.textContent('[data-pq-round]'), '1 / 1');
    }
  } finally {
    await page.unroute(oldSetupUrl);
    await page.unroute(photoModules);
    await page.setViewportSize(viewport);
  }
}

async function checkImageSelections(page, base) {
  await page.goto(`${base}/?game=pixel-reveal&mode=setup`);
  await page.click('[data-preset="medium"]');
  await page.click('.setup-options > summary');
  await page.click('[data-image-pick-open]');
  const ids = ['panda', 'lion', 'tiger', 'krri', 'zebra'];
  for (const id of ids) await page.click(`[data-pick-card="${id}"]`);
  await page.keyboard.press('Escape');
  const down = page.locator('[data-field="rounds"] [data-step="-1"]');
  await down.click();
  assert.ok(await down.isDisabled(), 'a chosen picture needs a round');
  await page.click('[data-preset="easy"]');
  await page.click('.setup-options > summary');
  await page.click('[data-start]');
  await page.locator('.arcade-toast--warn').waitFor({ timeout: 2000 });
  assert.equal(new URL(page.url()).searchParams.get('mode'), 'setup', 'a shorter preset must not discard pictures');
  assert.equal(await page.getAttribute('.setup-options', 'open'), null, 'a warning leaves details collapsed');
  await page.click('.setup-options > summary');
  await page.click('[data-field="rounds"] [data-step="1"]');
  await page.click('[data-start]');
  await page.locator('[data-pr-canvas]').waitFor();
  assert.equal(await page.textContent('[data-pr-round]'), '1 / 5');
  const mode = new URL(page.url()).searchParams.get('mode');
  assert.ok(mode.endsWith(`~pick-${ids.map((id) => `${id}:0`).join(',')}`));

  // A shared, all-random CUSTOM run must not inherit another run's pinned photos.
  await page.evaluate(() => localStorage.setItem('pm_arcade_v1_pref_photoQuizPicks', '~pick-hanvit1:1,stone2:2'));
  await page.goto(`${base}/?game=photo-quiz&mode=custom-1-90-1`);
  await page.click('[data-pq-next]:enabled');
  await page.click('#result-change-btn');
  assert.equal(await page.getAttribute('.setup-options', 'open'), null, 'returning from a custom round keeps details collapsed');
  await page.click('.setup-options > summary');
  await page.locator('[data-image-pick-open]').waitFor();
  assert.equal(await page.textContent('[data-field="rounds"] [data-value]'), '1문제');
  assert.equal(await page.locator('[data-image-pick-list] li').count(), 0);
}

async function checkStorage(page) {
  const values = await page.evaluate(async () => {
    const storage = await import('/js/core/storage.js');
    storage.saveProfile({ nickname: 'before' });
    const write = Storage.prototype.setItem;
    let during;
    try {
      Storage.prototype.setItem = () => { throw new DOMException('quota', 'QuotaExceededError'); };
      storage.saveProfile({ nickname: 'after' });
      during = storage.getProfile().nickname;
    } finally {
      Storage.prototype.setItem = write;
    }
    storage.saveProfile({ team: 'A' });
    const persisted = JSON.parse(localStorage.getItem('pm_arcade_v1_profile'));
    localStorage.setItem('pm_arcade_v1_seeds', JSON.stringify(['ROOM-2', 'Room 3', 123, 'ROOM-2']));
    return { during, persisted, history: storage.getSeedHistory() };
  });
  assert.deepEqual(values, { during: 'after', persisted: { nickname: 'after', team: 'A' }, history: ['ROOM-2'] });
}

export async function verifyRegressionPaths(browser, base) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  try {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await checkMemoryAndNavigation(page, base);
    await checkStorage(page);
    await checkPendingLaunch(page, base);
    await checkImageRecovery(page, base);
    await checkCachedPhotoModules(page, base);
    await checkImageSelections(page, base);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
