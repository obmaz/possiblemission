import { assertFinalAnswerSaved, launchCard } from './helpers.mjs';
// Full-play E2E: plays every game to completion using the same seeded generators the
// games use, so any hitbox / determinism / flow regression fails loudly.
// Usage (from tools/e2e):  npm install && npx playwright install chromium && npm test
// Set CHROMIUM_PATH to use an already-installed Chromium instead.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { root, startServer } from './server.mjs';
import { verifyRegressionPaths } from './regressions.mjs';
import { verifyWorkshopPaths } from './workshop.mjs';
import { verifyAssetExpansion } from './asset-expansion.mjs';

const { server, base } = await startServer();
const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const out = {};
const SEED = 'E2E-42';
// Every real run starts with a 3 · 2 · 1 countdown overlay
const afterCountdown = () => page.waitForFunction(() => document.getElementById('stage-countdown')?.hidden, null, { timeout: 8000 });
const resultStatus = () => page.textContent('.result-hero__status').catch(() => null);

/* ---------- Spot difference: setup → every picture on hard, clicked to completion ---------- */
await page.goto(`${base}/?seed=${SEED}`);
await launchCard(page, 'spot-difference');
await page.waitForSelector('.setup');
out.spotCardHasSelect = await page.evaluate(() => !!document.querySelector('.game-card[data-game-id="spot-difference"] select'));
out.spotPresets = await page.$$eval('[data-preset]', (els) => els.map((e) => e.dataset.preset).join(','));
await page.click('#hud-exit-btn');
await page.waitForSelector('#lobby-view');
out.pickerExitNoConfirm = await page.evaluate(() => !document.querySelector('#confirm-leave-btn') && !document.querySelector('#lobby-view').hidden);

const stages = await page.evaluate(async () => (await import('/games/spot-difference/stages.js')).SPOT_STAGES);
const selectSpotStage = async (label) => {
  await page.click('.setup-options > summary');
  const order = ['랜덤 (시드)', ...stages.map((stage) => stage.shortKo)];
  const targetIdx = order.indexOf(label);
  for (let i = 0; i < order.length; i++) {
    const cur = (await page.textContent('[data-field="stageIdx"] [data-value]')).trim();
    const curIdx = order.indexOf(cur);
    if (curIdx === targetIdx) break;
    await page.click(`[data-field="stageIdx"] [data-step="${curIdx < targetIdx ? 1 : -1}"]`);
  }
};

out.spot = {};
for (const { id: stageId, shortKo } of stages) {
  await page.goto(`${base}/?seed=${SEED}`);
  await launchCard(page, 'spot-difference');
  await page.waitForSelector('.setup');
  await page.click('[data-playmode="0"]');
  await selectSpotStage(shortKo);
  await page.click('[data-preset="hard"]');
  await page.click('[data-start]');
  await page.waitForFunction(() => !document.querySelector('[data-sd-loading]') && document.querySelector('[data-sd-canvas="orig"]'));
  await afterCountdown();
  const mode = new URL(page.url()).searchParams.get('mode');
  const targets = await page.evaluate(async ({ seed, mode }) => {
    const { createRng } = await import('/js/core/seed.js');
    const m = await import('/games/spot-difference/round.js');
    const cfg = m.parseModeConfig(mode);
    const rng = createRng(`${seed}::spot-difference::${mode}`);
    return m.resolveRoundData(rng, cfg.stage, cfg.targetCount, cfg.difficulty.id).anomalies.map((a) => ({ x: a.x, y: a.y, label: a.label }));
  }, { seed: SEED, mode });
  const box = await page.locator('[data-sd-canvas="mod"]').boundingBox();
  for (const t of targets) {
    await page.mouse.click(box.x + t.x * box.width, box.y + t.y * box.height);
    await page.waitForTimeout(40);
  }
  await page.waitForSelector('.arcade-modal', { timeout: 4000 }).catch(() => {});
  out.spot[stageId] = `${mode} · ${targets.length} diffs → ${await resultStatus()}`;
}

/* ---------- Spot difference cafe-easy: rendered diffs match anomalies 1:1 ---------- */
{
  await page.goto(`${base}/?seed=${SEED}`);
  await launchCard(page, 'spot-difference');
  await page.waitForSelector('.setup');
  await page.click('[data-playmode="0"]');
  await selectSpotStage('카페');
  await page.click('[data-preset="easy"]');
  await page.click('[data-start]');
  await page.waitForFunction(() => !document.querySelector('[data-sd-loading]') && document.querySelector('[data-sd-canvas="orig"]'));
  await afterCountdown();
  const mode = new URL(page.url()).searchParams.get('mode');
  const check = await page.evaluate(async ({ seed, mode }) => {
    const { createRng } = await import('/js/core/seed.js');
    const m = await import('/games/spot-difference/round.js');
    const cfg = m.parseModeConfig(mode);
    const rng = createRng(`${seed}::spot-difference::${mode}`);
    const anomalies = m.resolveRoundData(rng, cfg.stage, cfg.targetCount, cfg.difficulty.id).anomalies;
    const boxes = anomalies.map((a) => a.box);
    const cOrig = document.querySelector('[data-sd-canvas="orig"]');
    const cMod = document.querySelector('[data-sd-canvas="mod"]');
    const w = cOrig.width;
    const h = cOrig.height;
    const dOrig = cOrig.getContext('2d').getImageData(0, 0, w, h).data;
    const dMod = cMod.getContext('2d').getImageData(0, 0, w, h).data;
    let maxOutsideDelta = 0;
    for (let y = 0; y < h; y += 2) {
      const ny = y / h;
      for (let x = 0; x < w; x += 2) {
        const nx = x / w;
        if (boxes.some((b) => nx >= b[0] - 0.002 && nx <= b[2] + 0.002 && ny >= b[1] - 0.002 && ny <= b[3] + 0.002)) continue;
        const idx = (y * w + x) * 4;
        const delta = Math.max(
          Math.abs(dOrig[idx] - dMod[idx]),
          Math.abs(dOrig[idx + 1] - dMod[idx + 1]),
          Math.abs(dOrig[idx + 2] - dMod[idx + 2])
        );
        if (delta > maxOutsideDelta) maxOutsideDelta = delta;
      }
    }
    return {
      maxOutsideDelta,
      targets: anomalies.map((a) => ({ x: a.x, y: a.y })),
    };
  }, { seed: SEED, mode });
  const box = await page.locator('[data-sd-canvas="mod"]').boundingBox();
  for (const t of check.targets) {
    await page.mouse.click(box.x + t.x * box.width, box.y + t.y * box.height);
    await page.waitForTimeout(40);
  }
  await page.waitForSelector('.arcade-modal', { timeout: 4000 }).catch(() => {});
  out.spotCafeEasyExact = check.maxOutsideDelta <= 2 && /성공/.test((await resultStatus()) || '');
}

/* ---------- 틀린그림찾기 quick start: difficulty only, picture from the room seed ---------- */
await page.goto(`${base}/?seed=${SEED}`);
await launchCard(page, 'spot-difference');
await page.waitForSelector('.setup');
await page.click('[data-playmode="0"]');
await page.click('[data-preset="easy"]');
await page.click('[data-start]');
await page.waitForSelector('[data-sd-canvas="orig"]');
const quickMode1 = new URL(page.url()).searchParams.get('mode');
await page.goto(`${base}/?seed=${SEED}`);
await launchCard(page, 'spot-difference');
await page.waitForSelector('.setup');
await page.click('[data-playmode="0"]');
await page.click('[data-preset="easy"]');
await page.click('[data-start]');
await page.waitForSelector('[data-sd-canvas="orig"]');
out.spotQuickStart = quickMode1 === new URL(page.url()).searchParams.get('mode') && /-easy$/.test(quickMode1) ? quickMode1 : `mismatch ${quickMode1}`;

/* ---------- 틀린그림찾기 다같이(기억해서 찾기): 기본 60초 외우기 → 중간 시작 → 1장 변형 그림에서 찾기 ---------- */
{
  await page.goto(`${base}/?seed=${SEED}`);
  await launchCard(page, 'spot-difference');
  await page.waitForSelector('.setup');
  await page.click('[data-playmode="1"]');
  await page.click('[data-preset="easy"]');
  await page.click('[data-start]');
  await page.waitForSelector('[data-sd-party-skip]');
  const partyUrl = new URL(page.url()).searchParams.get('mode');
  await page.waitForFunction(() => document.querySelectorAll('[data-sd-loading]').length === 0);
  const memorizeState = await page.evaluate(() => {
    const origCard = document.querySelector('[data-sd-card="orig"]');
    const banner = document.querySelector('[data-sd-party-banner]');
    const footer = document.querySelector('.sd-footer');
    const origRect = origCard.getBoundingClientRect();
    const bannerRect = banner.getBoundingClientRect();
    const footerRect = footer.getBoundingClientRect();
    const origVis = getComputedStyle(origCard).display !== 'none';
    const modHidden = getComputedStyle(document.querySelector('[data-sd-card="mod"]')).display === 'none';
    const noOverlap = origRect.top >= bannerRect.bottom - 1 && origRect.bottom <= footerRect.top + 1;
    const timer = document.querySelector('.pm-timer')?.textContent?.trim();
    return { origVis, modHidden, noOverlap, timer };
  });
  await page.click('[data-sd-party-skip]');
  const beforeMiss = await page.textContent('.pm-timer');
  await page.mouse.click(10, 10);
  const modBox = await page.locator('[data-sd-canvas="mod"]').boundingBox();
  await page.mouse.click(modBox.x + 2, modBox.y + 2);
  await page.waitForTimeout(100);
  const afterMiss = await page.textContent('.pm-timer');
  const findState = await page.evaluate(() => ({
    origHidden: getComputedStyle(document.querySelector('[data-sd-card="orig"]')).display === 'none',
    modVis: getComputedStyle(document.querySelector('[data-sd-card="mod"]')).display !== 'none',
    callout: document.querySelector('[data-sd-callout]')?.textContent?.trim() || '',
  }));
  const parseSec = (t) => (t.includes(':') ? Number(t.split(':')[0]) * 60 + Number(t.split(':')[1]) : parseFloat(t));
  const noPenalty = Math.abs(parseSec(beforeMiss) - parseSec(afterMiss)) <= 1;
  out.spotPartyMemory = {
    ok: /-easy-party-60$/.test(partyUrl || '')
      && memorizeState.origVis
      && memorizeState.modHidden
      && memorizeState.noOverlap
      && /^0[01]:\d{2}$/.test(memorizeState.timer || '')
      && findState.origHidden
      && findState.modVis
      && noPenalty
      && findState.callout.includes('다른 곳이 아니에요'),
    partyUrl,
    memorizeState,
    findState,
    noPenalty,
  };
}

/* ---------- 도블 스피드 매치: projective plane math + KRRI/KTX + setup → full play + result buttons ---------- */
await page.goto(`${base}/?seed=${SEED}`);
await page.waitForSelector('.game-card:visible');
out.noInviteCopyBtn = await page.evaluate(() => !document.getElementById('copy-invite-btn'));
out.heroToolsInBanner = await page.evaluate(() => Boolean(
  document.querySelector('#hero-banner #lobby-mute-btn svg')
  && document.querySelector('#hero-banner .workshop-more summary svg')
));
out.compactCards = await page.evaluate(() => {
  const noOldText = !document.querySelector('.game-card__sub-en, .game-card__hook');
  const titlesInBody = document.querySelectorAll('.game-card__body .game-card__pb-bar .game-card__title').length === 9;
  const summaries = document.querySelectorAll('.game-card__pb-bar .game-card__summary').length === 9;
  const soloOnly = ['dobble', 'memory-match'].every((id) => {
    const c = document.querySelector(`.game-card[data-game-id="${id}"]`);
    return c?.querySelector('[data-player-icon="solo"]') && !c?.querySelector('[data-player-icon="group"]');
  });
  const bothModes = ['spot-difference', 'flash-anzan', 'hide-seek', 'color-trap', 'pixel-reveal', 'flash-count', 'photo-quiz'].every((id) => {
    const c = document.querySelector(`.game-card[data-game-id="${id}"]`);
    return c?.querySelector('[data-player-icon="solo"]') && c?.querySelector('[data-player-icon="group"]');
  });
  return noOldText && titlesInBody && summaries && soloOnly && bothModes;
});
await launchCard(page, 'dobble');
await page.waitForSelector('.setup');
out.dobbleMathValid = await page.evaluate(async () => {
  const { buildProjectiveDeck, generateDobbleRun } = await import('/games/dobble/index.js');
  const { DOBBLE_SYMBOLS } = await import('/games/dobble/symbols.js');
  const { DOBBLE_PRESETS, parseDobbleMode } = await import('/games/dobble/settings.js');
  const { createRng } = await import('/js/core/seed.js');
  const uniformRounds = new Set(DOBBLE_PRESETS.map((p) => p.rounds)).size === 1;
  const hasKrriKtx = DOBBLE_SYMBOLS.some((s) => s.id === 'krri') && DOBBLE_SYMBOLS.some((s) => s.id === 'ktx');
  const decksOk = [5, 7, 9, 11, 13, 16].every((q) => {
    const deck = buildProjectiveDeck(q);
    for (let i = 0; i < deck.length; i += 1) {
      const a = new Set(deck[i]);
      if (a.size !== q + 1) return false;
      for (let j = i + 1; j < deck.length; j += 1) {
        let shared = 0;
        for (const s of deck[j]) if (a.has(s)) shared += 1;
        if (shared !== 1) return false;
      }
    }
    return true;
  });
  const maxRun = generateDobbleRun(createRng('X::dobble::max'), parseDobbleMode('custom-17-15-110-1'));
  const maxIds = new Set(maxRun.flatMap((r) => [...r.left, ...r.right].map((x) => x.symbol.id)));
  return uniformRounds && hasKrriKtx && decksOk && maxRun[0].left.length === 17 && maxIds.has('krri') && maxIds.has('ktx');
});
await page.click('[data-preset="easy"]');
await page.click('[data-start]');
await page.waitForSelector('.db-card');
await afterCountdown();
const dobbleMode = new URL(page.url()).searchParams.get('mode');
const dobbleMatches = await page.evaluate(async ({ seed, mode }) => {
  const { createRng } = await import('/js/core/seed.js');
  const { generateDobbleRun } = await import('/games/dobble/index.js');
  const { parseDobbleMode } = await import('/games/dobble/settings.js');
  return generateDobbleRun(createRng(`${seed}::dobble::${mode}`), parseDobbleMode(mode)).map((r) => r.matchId);
}, { seed: SEED, mode: dobbleMode });
for (const symId of dobbleMatches) {
  await page.click(`[data-db-card="left"] [data-sym="${symId}"]`);
  await page.waitForTimeout(30);
}
await page.waitForSelector('.arcade-modal', { timeout: 4000 }).catch(() => {});
out.dobble = `${await resultStatus()} · ${dobbleMatches.length} rounds`;
out.resultButtons = await page.evaluate(() => {
  const btns = Array.from(document.querySelectorAll('.result-actions > button'));
  const rects = btns.map((b) => b.getBoundingClientRect());
  const sameRow = rects.every((r) => Math.abs(r.top - rects[0].top) < 2);
  const sameSize = rects.every((r) => Math.abs(r.width - rects[0].width) < 2 && Math.abs(r.height - rects[0].height) < 2);
  return { labels: btns.map((b) => b.textContent.trim()), sameRow, sameSize };
});

/* ---------- 플래시 암산: countdown, setup → full play ---------- */
await page.goto(`${base}/?seed=${SEED}`);
await launchCard(page, 'flash-anzan');
await page.waitForSelector('.setup');
await page.click('[data-playmode="0"]');
await page.click('[data-preset="easy"]');
await page.click('[data-start]');
await page.waitForSelector('.fa-stage');
out.countdownShown = await page.evaluate(() => !document.getElementById('stage-countdown').hidden);
await afterCountdown();
const sums = await page.evaluate(async (seed) => {
  const { createRng } = await import('/js/core/seed.js');
  const { generateAnzanRun } = await import('/games/flash-anzan/index.js');
  const { parseAnzanMode } = await import('/games/flash-anzan/settings.js');
  return generateAnzanRun(createRng(`${seed}::flash-anzan::easy`), parseAnzanMode('easy')).map((p) => p.total);
}, SEED);
for (const total of sums) {
  await page.waitForSelector('.number-entry:not([hidden])', { timeout: 15000 });
  await page.fill('.number-entry input', String(total));
  await page.keyboard.press('Enter');
  await page.waitForSelector('.number-entry', { state: 'hidden' });
}
await assertFinalAnswerSaved(page);
await page.waitForSelector('.arcade-modal', { timeout: 8000 }).catch(() => {});
out.anzan = `${await resultStatus()} · ${(await page.$$eval('.result-stat-box', (els) => els.map((e) => e.textContent.trim()))).join(' / ')}`;

/* ---------- 플래시 암산 커스텀 구성: per-round sizes, questions at chosen round/order, flashed then summed ---------- */
await page.goto(`${base}/?seed=${SEED}&game=flash-anzan&mode=setup`);
await page.waitForSelector('.setup');
await page.click('[data-playmode="0"]');
await page.click('[data-preset="custom"]');
await page.click('.setup-options > summary');
await page.click('[data-field="problems"] [data-step="-1"]');
await page.click('[data-field="problems"] [data-step="-1"]');
await page.click('[data-field="problems"] [data-step="-1"]');
for (const [round, delta, times] of [[1, -1, 2], [2, 1, 1]]) {
  for (let i = 0; i < times; i += 1) await page.click(`[data-fa-size="${round}"][data-delta="${delta}"]`);
}
// 문제 문구는 자주 바뀌므로 목록에서 읽어 검사한다.
const [first, second, third] = await page.evaluate(async () => (await import('/games/flash-anzan/questions.js')).ANZAN_QUESTIONS
  .slice(0, 3).map(({ id, label }) => ({ id, label })));
for (const [id, round, order] of [[first.id, 1, 1], [second.id, 1, 3], [third.id, 2, 6]]) {
  await page.check(`[data-fa-pick="${id}"]`);
  await page.selectOption(`[data-fa-round="${id}"]`, String(round));
  await page.selectOption(`[data-fa-order="${id}"]`, String(order));
}
await page.click('[data-start]');
await page.waitForSelector('.fa-stage');
await afterCountdown();
const customMode = new URL(page.url()).searchParams.get('mode');
const customRun = await page.evaluate(async ({ seed, mode }) => {
  const { createRng } = await import('/js/core/seed.js');
  const { generateAnzanRun } = await import('/games/flash-anzan/index.js');
  const { parseAnzanMode } = await import('/games/flash-anzan/settings.js');
  const { splitLayout } = await import('/games/flash-anzan/layout.js');
  const settings = { ...parseAnzanMode(mode), layout: splitLayout(mode).layout };
  return generateAnzanRun(createRng(`${seed}::flash-anzan::${mode}`), settings)
    .map((r) => ({ total: r.total, shape: r.items.map((i) => i.question?.id ?? 'n').join(',') }));
}, { seed: SEED, mode: customMode });
await page.evaluate(() => {
  window.flashed = [];
  new MutationObserver(() => {
    const counter = document.querySelector('[data-counter]')?.textContent;
    const question = document.querySelector('[data-question]');
    if (!/^\d+ \/ \d+$/.test(counter)) return;
    const shown = question.hidden ? 'n' : question.getAttribute('aria-label');
    if (window.flashed.at(-1)?.counter !== counter) window.flashed.push({ counter, shown, at: performance.now() });
  }).observe(document.querySelector('.fa-stage'), { subtree: true, childList: true, characterData: true, attributes: true });
});
for (const { total } of customRun) {
  await page.waitForSelector('.number-entry:not([hidden])', { timeout: 25000 });
  await page.fill('.number-entry input', String(total));
  await page.keyboard.press('Enter');
  await page.waitForSelector('.number-entry', { state: 'hidden' });
}
await page.waitForSelector('.arcade-modal', { timeout: 8000 }).catch(() => {});
const flashed = await page.evaluate(() => window.flashed.slice(0, 3).map((f) => f.shown));
// 문장도 표시 간격(1.2초)만큼만 머문다
const questionMs = await page.evaluate(() => window.flashed[1].at - window.flashed[0].at);
// 5동 1층 [5]명홀에서 대괄호 안의 숫자만 합계에 더한다.
const hallTotal = await page.evaluate(async () => (await import('/games/flash-anzan/questions.js')).ANZAN_QUESTIONS
  .find((q) => q.id === 'hall')?.total);
out.anzanCustom = hallTotal === 5 && Math.abs(questionMs - 1200) < 300 && customRun.map((r) => r.shape).join('|') === `${first.id},n,${second.id}|n,n,n,n,n,${third.id}`
  && flashed.join('|') === `${first.label}|n|${second.label}`
  && /^성공/.test((await resultStatus()) || '');
// Presets stay pure sums even while a CUSTOM layout is saved
await page.goto(`${base}/?seed=${SEED}&game=flash-anzan&mode=setup`);
await page.click('[data-preset="easy"]');
await page.click('[data-start]');
await page.waitForSelector('.fa-stage');
out.anzanPresetPure = !new URL(page.url()).searchParams.get('mode').includes('~');

/* ---------- 메모리 매치: lobby → in-game difficulty ---------- */
await page.goto(`${base}/?seed=${SEED}`);
out.lobbyHasSelect = await page.evaluate(() => Boolean(document.querySelector('.game-card select, #hall-of-fame, .game-card__pb-pill')));
await launchCard(page, 'memory-match');
await page.waitForSelector('.setup');
await page.click('[data-preset="easy"]');
await page.click('[data-start]');
await page.waitForSelector('.mm-grid');
out.memoryMode = new URL(page.url()).searchParams.get('mode');

/* ---------- 숫자 숨바꼭질: setup screen → custom settings → full play ---------- */
await page.goto(`${base}/?seed=${SEED}`);
await launchCard(page, 'hide-seek');
await page.waitForSelector('.setup');
await page.click('[data-playmode="0"]');
out.hideSeekPresets = await page.$$eval('[data-preset]', (els) => els.map((e) => e.dataset.preset).join(','));
await page.click('[data-preset="hard"]');
// One step longer reveal turns the HARD preset into custom settings
await page.click('.setup-options > summary');
await page.click('[data-field="revealSec"] [data-step="1"]');
await page.click('[data-start]');
await page.waitForSelector('[data-df-canvas]');
const hsMode = new URL(page.url()).searchParams.get('mode');
out.hideSeekMode = hsMode;
out.hideSeekSpiral = await page.locator('[data-df-wrap][data-spiral]').count();
const plan = await page.evaluate(async ({ seed, mode }) => {
  const { createRng } = await import('/js/core/seed.js');
  const { generateHideSeekRun } = await import('/games/hide-seek/index.js');
  const { parseHideSeekMode } = await import('/games/hide-seek/settings.js');
  return generateHideSeekRun(createRng(`${seed}::hide-seek::${mode}`), parseHideSeekMode(mode)).targets.map((t) => t.letter);
}, { seed: SEED, mode: hsMode });
const timerText = () => page.textContent('.pm-timer');
const toSec = (t) => (t.includes(':') ? Number(t.split(':')[0]) * 60 + Number(t.split(':')[1]) : parseFloat(t));
await afterCountdown();
// A wrong letter typed into a number's box costs WRONG_PENALTY_SEC (3 s)
const wrong = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').find((l) => !plan.includes(l));
const before = toSec(await timerText());
await page.fill('[data-box="2"]', wrong);
await page.waitForTimeout(150);
out.hideSeekWrongPenaltySec = Math.round(before - toSec(await timerText()));
out.hideSeekBoxMaxLength = await page.getAttribute('[data-box="0"]', 'maxlength');
await page.waitForTimeout(500); // wrong-answer input cooldown (450 ms)
// Any order: answer the last number first
for (const i of [2, 0, 1]) {
  await page.fill(`[data-box="${i}"]`, plan[i]);
  await page.waitForTimeout(80);
}
await page.waitForSelector('.arcade-modal', { timeout: 6000 }).catch(() => {});
out.hideSeek = `${await page.textContent('.result-hero__status').catch(() => '?')} · ${await page.textContent('.result-hero__score').catch(() => '?')}`;
out.resultClosable = await page.evaluate(() => Boolean(document.querySelector('.arcade-modal__close')));
out.resultHasCopyButton = await page.evaluate(() => Boolean(document.querySelector('#result-copy-btn, .result-preview-line, .result-stat-box__label')));
out.resultStats = await page.$$eval('.result-stat-box', (els) => els.map((e) => e.textContent.trim()));
// "난이도 바꾸기" goes back to the setup screen
await page.click('#result-change-btn');
out.hideSeekChangeDifficulty = Boolean(await page.waitForSelector('.setup', { timeout: 4000 }).catch(() => null));
// Same symbol → same number on every tile; the largest board mixes Hangul
out.hideSeekRules = await page.evaluate(async () => {
  const { createRng } = await import('/js/core/seed.js');
  const { generateHideSeekRun } = await import('/games/hide-seek/index.js');
  const { parseHideSeekMode } = await import('/games/hide-seek/settings.js');
  const run = generateHideSeekRun(createRng('X::hide-seek::max'), parseHideSeekMode('custom-0-104-4-40-7-28-5-120-1-1'));
  const map = new Map();
  const consistent = run.tiles.every((t) => (map.has(t.letter) ? map.get(t.letter) === t.number : (map.set(t.letter, t.number), true)));
  const hangul = run.tiles.some((t) => /[가-힣]/.test(t.letter));
  const easy = generateHideSeekRun(createRng('X::hide-seek::easy'), parseHideSeekMode('easy'));
  const noHangulOnEasy = easy.tiles.every((t) => /[A-Z]/.test(t.letter));
  const { tilePeekAt } = await import('/games/hide-seek/index.js');
  const maxCfg = parseHideSeekMode('custom-0-104-4-40-7-28-5-120-1-1');
  const ranks = new Set(run.tiles.map((t) => t.hideRank));
  const fullReveal = run.tiles.every((t) => tilePeekAt(run, maxCfg, t, 0.5) === 1);
  const paced = ranks.size === run.tiles.length && maxCfg.revealSec >= 1.5 && run.hideBatch === maxCfg.hideBatch && run.hideBatch < run.tiles.length && fullReveal;
  return consistent && hangul && noHangulOnEasy && paced;
});
// A fresh launch from the lobby always starts in setup.
await page.goto(`${base}/?seed=${SEED}`);
await launchCard(page, 'hide-seek');
out.hideSeekSetupAgain = Boolean(await page.waitForSelector('.setup', { timeout: 4000 }).catch(() => null));
// The setup screen comes back with the custom settings used last
out.hideSeekRestoresCustom = (await page.getAttribute('[data-preset="custom"]', 'aria-checked')) === 'true';

/* ---------- Determinism: same seed+mode twice → same layout ---------- */
out.deterministic = await page.evaluate(async () => {
  const { createRng } = await import('/js/core/seed.js');
  const df = await import('/games/hide-seek/index.js');
  const sd = await import('/games/spot-difference/round.js');
  const { parseHideSeekMode } = await import('/games/hide-seek/settings.js');
  const max = parseHideSeekMode('custom-0-104-4-40-7-28-5-120-1-1');
  const a = JSON.stringify(df.generateHideSeekRun(createRng('X::hide-seek::max'), max));
  const b = JSON.stringify(df.generateHideSeekRun(createRng('X::hide-seek::max'), max));
  const cfg = sd.parseModeConfig('cafe-hard');
  const pick = () => JSON.stringify(sd.resolveRoundData(createRng('X::spot-difference::cafe-hard'), cfg.stage, 9, 'hard').anomalies.map((s) => s.id));
  return a === b && pick() === pick();
});

/* ---------- Hide & Seek invariant: staggered hiding, hidden count <= hideBatch, never all at once ---------- */
out.hideSeekWaveInvariant = await page.evaluate(async () => {
  const { createRng } = await import('/js/core/seed.js');
  const { HIDE_SEEK_PRESETS, parseHideSeekMode } = await import('/games/hide-seek/settings.js');
  const { generateHideSeekRun, tilePeekAt } = await import('/games/hide-seek/index.js');

  for (const preset of HIDE_SEEK_PRESETS) {
    const settings = parseHideSeekMode(preset.id);
    const wall = generateHideSeekRun(createRng(`WAVE-TEST::hide-seek::${preset.id}`), settings);
    const seenHiddenCount = new Array(wall.tiles.length).fill(0);
    const fullyVisibleCount = new Array(wall.tiles.length).fill(0);

    // Immediately after revealSec, only 1 tile should begin hiding (never all hideBatch at once)
    let startHidden = 0;
    for (let i = 0; i < wall.tiles.length; i++) {
      if (tilePeekAt(wall, settings, wall.tiles[i], settings.revealSec + 0.05) < 0.999) startHidden++;
    }
    if (startHidden > 1) {
      return `${preset.id}: ${startHidden} tiles hid immediately after revealSec`;
    }

    for (let t = settings.revealSec; t <= settings.timeSec; t += 0.05) {
      let hiddenCount = 0;
      for (let i = 0; i < wall.tiles.length; i++) {
        const v = tilePeekAt(wall, settings, wall.tiles[i], t);
        if (v < 0.999) {
          hiddenCount++;
          seenHiddenCount[i]++;
        } else {
          fullyVisibleCount[i]++;
        }
      }
      if (hiddenCount > settings.hideBatch) {
        return `${preset.id}: hiddenCount ${hiddenCount} > hideBatch ${settings.hideBatch} at t=${t.toFixed(2)}`;
      }
    }
    if (seenHiddenCount.some((c) => c === 0) || fullyVisibleCount.some((c) => c === 0)) {
      return `${preset.id}: some tiles never hid or never returned during round`;
    }
  }
  return 'ok';
});

/* ---------- Short mobile & landscape viewports: HUD does not overlap stage + SVG icons ---------- */
{
  const checkViewport = async (width, height, gameId, titleSel) => {
    await page.setViewportSize({ width, height });
    await page.goto(`${base}/?seed=${SEED}`);
    await launchCard(page, gameId);
    await page.waitForSelector(titleSel);
    return page.evaluate((sel) => {
      const hud = document.getElementById('game-hud').getBoundingClientRect();
      const root = document.querySelector('#game-stage .game-root').getBoundingClientRect();
      const title = document.querySelector(sel).getBoundingClientRect();
      const hasIcons = Boolean(
        document.querySelector('#hud-exit-btn svg')
        && document.querySelector('#hud-pause-btn svg')
        && document.querySelector('#hud-more-btn svg')
      );
      return {
        ok: hasIcons && root.top >= hud.bottom - 1 && title.top >= hud.bottom - 1,
        hasIcons,
        hudBottom: Math.round(hud.bottom),
        rootTop: Math.round(root.top),
        titleTop: Math.round(title.top),
      };
    }, titleSel);
  };
  const mob = await checkViewport(375, 580, 'hide-seek', '.setup__title');
  const land = await checkViewport(667, 375, 'flash-anzan', '.setup__title');
  const shortDesktop = await checkViewport(932, 430, 'hide-seek', '.setup__title');
  out.mobileHudNoOverlap = { ok: mob.ok && land.ok && shortDesktop.ok, mob, land, shortDesktop };
  await page.setViewportSize({ width: 1440, height: 900 });
}

/* ---------- 컬러 트랩: setup → solo full play + party mode check ---------- */
await page.goto(`${base}/?seed=${SEED}`);
await launchCard(page, 'color-trap');
await page.waitForSelector('.setup');
await page.click('[data-playmode="0"]');
await page.click('[data-preset="easy"]');
await page.click('[data-start]');
await page.waitForSelector('.ct-stage');
await afterCountdown();
const ctMode = new URL(page.url()).searchParams.get('mode');
const ctAnswers = await page.evaluate(async ({ seed, mode }) => {
  const { createRng } = await import('/js/core/seed.js');
  const { generateColorTrapRun } = await import('/games/color-trap/index.js');
  const { parseColorTrapMode } = await import('/games/color-trap/settings.js');
  return generateColorTrapRun(createRng(`${seed}::color-trap::${mode}`), parseColorTrapMode(mode)).map((q) => q.answerId);
}, { seed: SEED, mode: ctMode });
for (const ans of ctAnswers) {
  if (ans === 'orange' && !out.colorTrapOrange) {
    out.colorTrapOrange = await page.evaluate(() => ({
      word: getComputedStyle(document.querySelector('.ct-word')).color,
      swatch: getComputedStyle(document.querySelector('[data-choice="orange"] .ct-choice__swatch')).backgroundColor,
    }));
  }
  await page.click(`[data-choice="${ans}"]`);
  await page.waitForTimeout(30);
}
await page.waitForSelector('.arcade-modal', { timeout: 4000 }).catch(() => {});
out.colorTrapSolo = `${await resultStatus()} · ${ctAnswers.length}q`;

await page.goto(`${base}/?seed=${SEED}`);
await launchCard(page, 'color-trap');
await page.waitForSelector('.setup');
await page.click('[data-playmode="1"]');
await page.click('[data-preset="easy"]');
await page.click('[data-start]');
await page.waitForSelector('.ct-party-controls');
await afterCountdown();
await page.click('[data-mc-reveal]');
out.colorTrapParty = await page.evaluate(() => Boolean(document.querySelector('.ct-reveal-pill') && !document.querySelector('.party-team-btn')));
out.colorTrapYellow = await page.evaluate(() => {
  const word = getComputedStyle(document.querySelector('.ct-word'));
  const answer = getComputedStyle(document.querySelector('.ct-reveal-pill'));
  return {
    word: word.color,
    outlined: parseFloat(word.webkitTextStrokeWidth) > 0,
    answer: answer.backgroundColor,
  };
});

await page.setViewportSize({ width: 667, height: 375 });
await page.goto(`${base}/?seed=${SEED}&game=color-trap&mode=custom-1-20-190-5`);
await page.waitForSelector('.ct-word');
await afterCountdown();
await page.focus('[data-mc-reveal]');
await page.keyboard.press('Enter');
out.colorTrapFocusedReveal = await page.locator('.ct-solution .ct-reveal-pill').isVisible();
await page.click('[data-mc-next]');
out.colorTrapMax = await page.locator('.ct-stage').evaluate((stage) => {
  const tiles = [...stage.querySelectorAll('.ct-grid-tile')];
  const frame = stage.getBoundingClientRect();
  return tiles.length === 16 && tiles.every((tile) => {
    const rect = tile.getBoundingClientRect();
    return rect.top >= frame.top - 1 && rect.bottom <= frame.bottom + 1;
  });
});
await page.setViewportSize({ width: 1440, height: 900 });

/* ---------- 플래시 암산 다같이(한 화면) 모드 ---------- */
await page.goto(`${base}/?seed=${SEED}&game=flash-anzan&mode=easy-party`);
await page.waitForSelector('.fa-stage');
out.anzanParty = await page.evaluate(() => Boolean(document.querySelector('.game-flash-anzan.is-party') && document.querySelector('.fa-party-panel')));

/* ---------- 모자이크 줌아웃: 113-image pool + setup → solo full play + party no-overlap layout check ---------- */
out.pixelRevealPool = await page.evaluate(async () => {
  const { REVEAL_ITEMS } = await import('/games/pixel-reveal/items.js');
  const ids = new Set(REVEAL_ITEMS.map((x) => x.id));
  const labels = new Set(REVEAL_ITEMS.map((x) => x.label));
  const statuses = await Promise.all(REVEAL_ITEMS.map((x) => fetch(x.src, { method: 'HEAD' }).then((r) => r.status)));
  return { count: REVEAL_ITEMS.length, uniqueIds: ids.size, uniqueLabels: labels.size, allOk: statuses.every((s) => s === 200) };
});
await page.goto(`${base}/?seed=${SEED}`);
await launchCard(page, 'pixel-reveal');
await page.waitForSelector('.setup');
await page.click('[data-playmode="1"]');
await page.click('[data-preset="easy"]');
await page.click('[data-start]');
await page.waitForSelector('.pr-canvas');
await afterCountdown();
out.pixelRevealNoOverlap = await page.evaluate(() => {
  const c = document.querySelector('[data-pr-canvas]').getBoundingClientRect();
  const m = document.querySelector('.pr-meter').getBoundingClientRect();
  const b = document.querySelector('.pr-bottom').getBoundingClientRect();
  const h = document.querySelector('.pr-header').getBoundingClientRect();
  return c.top >= h.bottom - 1 && c.bottom <= m.top + 1 && m.bottom <= b.top + 1 && !document.querySelector('.party-team-btn');
});

await page.goto(`${base}/?seed=${SEED}`);
await launchCard(page, 'pixel-reveal');
await page.waitForSelector('.setup');
await page.click('[data-playmode="0"]');
await page.click('[data-preset="easy"]');
await page.click('[data-start]');
await page.waitForSelector('.pr-canvas');
await afterCountdown();
const prMode = new URL(page.url()).searchParams.get('mode');
const prAnswers = await page.evaluate(async ({ seed, mode }) => {
  const { createRng } = await import('/js/core/seed.js');
  const { generatePixelRevealRun } = await import('/games/pixel-reveal/index.js');
  const { parsePixelRevealMode } = await import('/games/pixel-reveal/settings.js');
  return generatePixelRevealRun(createRng(`${seed}::pixel-reveal::${mode}`), parsePixelRevealMode(mode)).map((r) => r.item.label);
}, { seed: SEED, mode: prMode });
await page.waitForFunction(() => parseFloat(document.querySelector('[data-pr-meter]').style.width) >= 100);
out.pixelRevealAnswerWindow = await page.locator('.pr-choice:not([disabled])').count() === 4;
for (const [round, label] of prAnswers.entries()) {
  const correct = page.locator(`[data-choice="${label}"]:not([disabled])`);
  await correct.waitFor({ timeout: 5000 });
  if (round === 1) {
    const key = await correct.locator('.pr-choice__key').textContent();
    await page.locator(`.pr-choice:not([data-choice="${label}"])`).first().click();
    await page.waitForTimeout(500);
    await page.keyboard.press(key.trim());
    await page.locator('.pr-answer-banner[data-tone="success"]').waitFor({ timeout: 3000 });
  } else {
    await correct.click();
  }
}
await assertFinalAnswerSaved(page);
await page.waitForSelector('.arcade-modal', { timeout: 5000 }).catch(() => {});
out.pixelRevealSolo = `${await resultStatus()} · ${prAnswers.length}q`;

/* ---------- 찰나의 카운팅: setup → solo full play + party mode check ---------- */
await page.goto(`${base}/?seed=${SEED}`);
await launchCard(page, 'flash-count');
await page.waitForSelector('.setup');
await page.click('[data-playmode="0"]');
await page.click('[data-preset="easy"]');
await page.click('.setup-options > summary');
await page.click('[data-field="flashSec"] [data-step="1"]');
await page.click('[data-start]');
await page.waitForSelector('.fc-arena');
await afterCountdown();
const fcMode = new URL(page.url()).searchParams.get('mode');
const fcAnswers = await page.evaluate(async ({ seed, mode }) => {
  const { createRng } = await import('/js/core/seed.js');
  const { generateFlashCountRun } = await import('/games/flash-count/index.js');
  const { parseFlashCountMode } = await import('/games/flash-count/settings.js');
  return generateFlashCountRun(createRng(`${seed}::flash-count::${mode}`), parseFlashCountMode(mode)).map((p) => p.targetCount);
}, { seed: SEED, mode: fcMode });
for (const cnt of fcAnswers) {
  await page.waitForSelector(`[data-count="${cnt}"]`, { timeout: 8000 });
  await page.click(`[data-count="${cnt}"]`);
}
await assertFinalAnswerSaved(page);
await page.waitForSelector('.arcade-modal', { timeout: 5000 }).catch(() => {});
out.flashCountSolo = `${await resultStatus()} · ${fcAnswers.length}q`;

await page.setViewportSize({ width: 844, height: 390 });
await page.goto(`${base}/?seed=${SEED}&game=flash-count&mode=custom-1-10-45-26-5`);
await page.waitForSelector('.fc-arena');
await afterCountdown();
await page.keyboard.press('Enter');
await page.waitForSelector('.fc-icon-grid');
out.flashCountMax = await page.evaluate(() => {
  const boxes = [...document.querySelectorAll('.fc-icon svg')].map((icon) => icon.getBoundingClientRect());
  const overlaps = boxes.some((box, i) => boxes.slice(i + 1).some((other) =>
    box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom));
  return boxes.length === 26 && !overlaps && document.querySelector('[data-fc-round]').textContent === '1 / 10';
});
await page.setViewportSize({ width: 1440, height: 900 });

/* ---------- 사진 주관식 퀴즈: blanks, initial-consonant hints, slideshow, solo clear + party reveal ---------- */
await page.goto(`${base}/?seed=${SEED}&game=photo-quiz&mode=easy`);
await page.waitForSelector('.pq-slot');
await afterCountdown();
const quiz = await page.evaluate(async ({ seed }) => {
  const { createRng } = await import('/js/core/seed.js');
  const { generatePhotoQuizRun } = await import('/games/photo-quiz/index.js');
  const { answerSlots, hiddenCount, isCorrectAnswer, plainAnswer } = await import('/games/photo-quiz/answer.js');
  const { QUIZ_ITEMS } = await import('/games/photo-quiz/items.js');
  const render = (item, hints) => answerSlots(item, hints)
    .map((line) => line.map((w) => w.map((s) => s.text || '□').join('')).join(' ')).join(' / ');
  const [hanvit, stone1, stone2] = QUIZ_ITEMS;
  return {
    rules: render(hanvit, 0) === '□□쉼터' && render(hanvit, 1) === 'ㅎ□쉼터' && render(hanvit, 2) === 'ㅎㅂ쉼터'
      && render(stone1, 0) === '더 □□ 더 □□□ / 인간과 함께하는 철도기술'
      && render(stone1, 3) === '더 ㅃㄹ 더 ㅇ□□ / 인간과 함께하는 철도기술' && hiddenCount(stone1) === 5
      && render(stone2, 0) === '□□하는 연구원 / □□하는 연구원 / □□하는 연구원'
      && isCorrectAnswer(stone1, '더빠른 더 안전한') && isCorrectAnswer(stone1, '빠른 안전한')
      && isCorrectAnswer(stone2, '선도, 봉사, 변화') && !isCorrectAnswer(stone2, '봉사 선도 변화'),
    run: generatePhotoQuizRun(createRng(`${seed}::photo-quiz::easy`)).map((i) => ({ answer: plainAnswer(i), photos: i.images.length })),
  };
}, { seed: SEED });
out.photoQuizRules = quiz.rules;
for (const [index, { answer, photos }] of quiz.run.entries()) {
  await page.waitForFunction((n) => document.querySelector('[data-pq-round]').textContent.startsWith(`${n} /`)
    && !document.querySelector('[data-pq-submit]').disabled, index + 1);
  if (photos > 1) {
    await page.waitForFunction(() => document.querySelectorAll('.pq-slide')[1].classList.contains('is-active'), null, { timeout: 6000 });
  }
  await page.fill('[data-pq-input]', answer);
  await page.press('[data-pq-input]', 'Enter');
}
await assertFinalAnswerSaved(page);
await page.waitForSelector('.arcade-modal', { timeout: 6000 }).catch(() => {});
out.photoQuizSolo = `${await resultStatus()} · ${quiz.run.length}q`;

await page.goto(`${base}/?seed=${SEED}&game=photo-quiz&mode=easy-party`);
await page.waitForSelector('.pq-slot');
await afterCountdown();
await page.waitForSelector('[data-pq-reveal]:not([disabled])');
await page.keyboard.press('h');
const partyHint = await page.locator('.pq-slot[data-state="hint"]').count();
const blurred = await page.locator('.pq-slide.is-active .pq-blur').first().isVisible();
await page.keyboard.press('i');
const unblurred = blurred && !(await page.locator('.pq-slide.is-active .pq-blur').first().isVisible());
await page.keyboard.press('Space');
out.photoQuizParty = partyHint === 1 && unblurred
  && (await page.locator('.pq-slot[data-state="blank"], .pq-slot[data-state="hint"]').count()) === 0
  && (await page.isVisible('[data-pq-banner]'));

/* ---------- 사진 주관식 퀴즈: set total, pin two photos, fill a third and replay the shared link ---------- */
await page.goto(`${base}/?seed=${SEED}&game=photo-quiz&mode=setup`);
await page.click('[data-preset="custom"]');
await page.click('.setup-options > summary');
const quizRoundsDown = page.locator('[data-field="rounds"] [data-step="-1"]');
await quizRoundsDown.click();
await quizRoundsDown.click();
await quizRoundsDown.click();
await page.click('[data-image-pick-open]');
await page.click('[data-pick-card="hanvit1"]');
await page.click('[data-pick-card="stone2"]');
await page.keyboard.press('Escape');
const quizMinimumRespected = await quizRoundsDown.isDisabled();
await page.click('[data-field="rounds"] [data-step="1"]');
await page.selectOption('[data-image-pick-pos][data-pick-id="stone2"]', '1');
await page.selectOption('[data-image-pick-pos][data-pick-id="hanvit1"]', '3');
await page.reload();
await page.waitForSelector('[data-preset="custom"][aria-checked="true"]');
const quizPickRestored = !(await page.isVisible('[data-image-pick-open]'))
  && await page.inputValue('[data-image-pick-pos][data-pick-id="stone2"]') === '1'
  && await page.locator('[data-image-pick-list] li').count() === 2
  && (await page.textContent('[data-field="rounds"] [data-value]')).trim() === '3문제';
await page.click('[data-start]');
await page.waitForSelector('.pq-slide img');
const quizPickUrl = page.url();
await page.goto(quizPickUrl);
await page.waitForSelector('[data-pq-reveal]:not([disabled])');
await afterCountdown();
const quizPickedFirst = (await page.getAttribute('.pq-slide img', 'src')).endsWith('/stone2.jpg')
  && (await page.textContent('[data-pq-round]')).trim() === '1 / 3';
await page.click('[data-pq-reveal]');
await page.click('[data-pq-next]');
await page.waitForFunction(() => document.querySelector('[data-pq-round]').textContent.trim() === '2 / 3');
const quizRandom = !/\/(?:stone2|hanvit1_1)\.jpg$/.test(await page.getAttribute('.pq-slide img', 'src'));
await page.click('[data-pq-reveal]');
await page.click('[data-pq-next]');
await page.waitForFunction(() => document.querySelector('[data-pq-round]').textContent.trim() === '3 / 3');
out.photoQuizPicks = quizMinimumRespected && quizPickRestored && quizPickedFirst && quizRandom
  && new URL(quizPickUrl).searchParams.get('mode') === 'custom-1-90-3~pick-hanvit1:3,stone2:1'
  && (await page.getAttribute('.pq-slide img', 'src')).endsWith('/hanvit1_1.jpg');

/* ---------- Shared chrome: no timer/score in the top bar, fullscreen toggle, hide / show layout ---------- */
await page.goto(`${base}/?seed=${SEED}&game=dobble&mode=easy`);
await page.waitForSelector('.db-card');
await afterCountdown();
out.chrome = await page.evaluate(async () => {
  const visible = (el) => Boolean(el) && !el.hidden && el.getBoundingClientRect().width > 0;
  const fsSupported = Boolean(document.fullscreenEnabled);
  const shell = {
    hudMatchesStageWidth: Math.abs(document.getElementById('game-hud').getBoundingClientRect().width - document.querySelector('#game-stage > .game-root').getBoundingClientRect().width) <= 2,
    noSharedTimerOrScore: !document.querySelector('#game-hud .pm-timer, #game-hud .pm-score, #hud-timer, #hud-score'),
    gameOwnsTimer: Boolean(document.querySelector('#game-stage .pm-timer')) && Boolean(document.querySelector('#game-stage .pm-score')),
    fullscreenButton: !fsSupported || (visible(document.getElementById('hud-fullscreen-btn')) && /전체화면/.test(document.getElementById('hud-fullscreen-btn').textContent)),
    layoutButtonNextToFullscreen: document.getElementById('hud-fullscreen-btn').nextElementSibling?.id === 'hud-layout-btn',
  };
  return shell;
});
// Headless Chromium cannot really enter fullscreen, so stub the API and verify the button wiring
await page.evaluate(() => {
  let fake = null;
  Object.defineProperty(document, 'fullscreenElement', { get: () => fake, configurable: true });
  document.documentElement.requestFullscreen = async () => { fake = document.documentElement; document.dispatchEvent(new Event('fullscreenchange')); };
  document.exitFullscreen = async () => { fake = null; document.dispatchEvent(new Event('fullscreenchange')); };
});
const fsLabel = () => page.textContent('#hud-fullscreen-btn');
await page.click('#hud-fullscreen-btn');
out.chrome.fullscreenEntered = /축소하기/.test(await fsLabel());
await page.click('#hud-fullscreen-btn');
out.chrome.fullscreenExited = /전체화면/.test(await fsLabel());
const stageHeight = () => page.evaluate(() => document.getElementById('game-stage').getBoundingClientRect().height);
const heightWithBar = await stageHeight();
await page.click('#hud-layout-btn');
out.chrome.hidden = await page.evaluate(() => {
  const shown = (sel) => document.querySelector(sel).getBoundingClientRect().width > 0;
  return document.getElementById('game-view').dataset.layout === 'hidden'
    && !shown('#hud-game-title') && !shown('#hud-pause-btn') && !shown('#hud-more-btn')
    && shown('#hud-layout-btn') && /보이기/.test(document.getElementById('hud-layout-btn').getAttribute('aria-label'));
});
out.chrome.stageGrew = (await stageHeight()) > heightWithBar + 10;
await page.click('#hud-layout-btn');
out.chrome.restored = await page.evaluate(() => document.getElementById('hud-game-title').getBoundingClientRect().width > 0 && document.getElementById('game-view').dataset.layout === 'shown');

/* ---------- Registry: every games/<id>/ folder is complete and registered ---------- */
out.registry = await page.evaluate(async () => {
  const { GAME_IDS } = await import('/games/registry.js');
  const cards = [...document.querySelectorAll('.game-card')].map((card) => card.dataset.gameId);
  return { ids: GAME_IDS, cards };
});
out.registryFolders = (() => {
  const gamesDir = path.join(root, 'games');
  const onDisk = fs
    .readdirSync(gamesDir)
    .filter((n) => !n.startsWith('_') && fs.statSync(path.join(gamesDir, n)).isDirectory());
  const missing = [];
  for (const id of onDisk) {
    for (const file of ['manifest.js', 'index.js', 'style.css', 'index.html']) {
      if (!fs.existsSync(path.join(gamesDir, id, file))) missing.push(`${id}/${file}`);
    }
  }
  return { onDisk, missing };
})();
// Each game folder also runs on its own (games/<id>/index.html), without the lobby
out.standalone = {};
for (const id of await page.evaluate(async () => (await import('/games/registry.js')).GAME_IDS)) {
  await page.goto(`${base}/games/${id}/index.html?seed=${SEED}`);
  const mounted = await page.waitForSelector('#game-stage .game-root', { timeout: 6000 }).catch(() => null);
  out.standalone[id] = Boolean(mounted) && (await page.evaluate(() => !document.querySelector('.game-card, #game-hud')));
}

out.consoleErrors = errors;
await verifyRegressionPaths(browser, base);
await verifyWorkshopPaths(browser, base);
await verifyAssetExpansion(browser, base);
console.log(JSON.stringify(out, null, 2));
await browser.close();
server.close();

// Fail the run on any regression
const failures = [];
const cleared = (v) => typeof v === 'string' && v.includes('성공');
Object.entries(out.spot).forEach(([k, v]) => cleared(v) || failures.push(`spot ${k}: ${v}`));
if (!cleared(out.hideSeek)) failures.push(`hide-seek: ${out.hideSeek}`);
if (out.hideSeekBoxMaxLength !== '1') failures.push('answer box accepts more than one character');
if (out.resultClosable) failures.push('result modal can be dismissed');
// The clock shows whole seconds (rounded up), so a 3 s penalty can read as 3 or 4
if (![3, 4].includes(out.hideSeekWrongPenaltySec)) failures.push(`wrong answer penalty: ${out.hideSeekWrongPenaltySec}s`);
if (out.resultHasCopyButton) failures.push('result modal still shows copy / labels');
if (!out.hideSeekRules) failures.push('hide & seek symbol/number rules');
if (!/-easy$/.test(out.spotQuickStart)) failures.push(`spot quick start: ${out.spotQuickStart}`);
if (out.lobbyHasSelect) failures.push('lobby still shows a select / hall of fame / record pill');
if (out.memoryMode !== 'easy') failures.push(`memory in-game difficulty: ${out.memoryMode}`);
if (!out.hideSeekChangeDifficulty) failures.push('result "난이도 바꾸기" did not open setup');
if (!out.hideSeekSetupAgain) failures.push('lobby start skipped the hide & seek setup');
if (!out.countdownShown) failures.push('no start countdown');
if (!/^성공 · 🧮 5\/5 정답/.test(out.anzan || '')) failures.push(`flash anzan: ${out.anzan}`);
if (out.spotCardHasSelect || out.spotPresets !== 'easy,medium,hard,custom' || !out.pickerExitNoConfirm) failures.push('spot setup flow');
if (!out.spotCafeEasyExact) failures.push('spot cafe-easy 1:1 visual/logic match');
if (!out.spotPartyMemory?.ok) failures.push(`spot party memory mode: ${JSON.stringify(out.spotPartyMemory)}`);
if (!out.dobbleMathValid || !cleared(out.dobble)) failures.push(`dobble: ${out.dobbleMathValid} / ${out.dobble}`);
if (!out.noInviteCopyBtn || !out.heroToolsInBanner || !out.compactCards) failures.push('lobby hero tools / compact cards');
if (!out.mobileHudNoOverlap?.ok) failures.push(`mobile HUD overlap or icons: ${JSON.stringify(out.mobileHudNoOverlap)}`);
if (out.resultButtons?.labels?.join(',') !== '로비,난이도 변경,재도전' || !out.resultButtons?.sameRow || !out.resultButtons?.sameSize) {
  failures.push(`resultButtons: ${JSON.stringify(out.resultButtons)}`);
}
if (!out.deterministic) failures.push('determinism');
if (out.hideSeekPresets !== 'easy,medium,hard,custom') failures.push('hide & seek presets');
if (!/^custom-0-60-3-50-4-20-11-60-1-1$/.test(out.hideSeekMode || '')) failures.push(`hide & seek custom mode: ${out.hideSeekMode}`);
if (out.hideSeekSpiral !== 1) failures.push('hide & seek HARD spiral');
if (out.hideSeekWaveInvariant !== 'ok') failures.push(`hide & seek wave invariant: ${out.hideSeekWaveInvariant}`);
if (!out.hideSeekRestoresCustom) failures.push('hide & seek setup did not reset to EASY');
if (!cleared(out.colorTrapSolo) || !out.colorTrapParty) failures.push(`color-trap: ${out.colorTrapSolo} / party=${out.colorTrapParty}`);
const brightYellow = 'rgb(255, 229, 0)';
if (out.colorTrapYellow.word !== brightYellow || !out.colorTrapYellow.outlined || out.colorTrapYellow.answer !== brightYellow) {
  failures.push(`color-trap yellow: ${JSON.stringify(out.colorTrapYellow)}`);
}
const orange = 'rgb(224, 106, 0)';
if (out.colorTrapOrange?.word !== orange || out.colorTrapOrange?.swatch !== orange) failures.push('color-trap orange');
if (!out.colorTrapFocusedReveal || !out.colorTrapMax) failures.push('color-trap keyboard reveal or largest board');
if (!out.anzanCustom || !out.anzanPresetPure) failures.push('flash-anzan custom layout');
if (!out.anzanParty) failures.push('flash-anzan party mode');
if (!out.pixelRevealNoOverlap || !cleared(out.pixelRevealSolo)) failures.push(`pixel-reveal: overlapOk=${out.pixelRevealNoOverlap} / ${out.pixelRevealSolo}`);
if (!out.pixelRevealAnswerWindow) failures.push('pixel-reveal: choices unavailable when picture becomes clear');
if (out.pixelRevealPool?.count !== 113 || out.pixelRevealPool?.uniqueIds !== 113 || out.pixelRevealPool?.uniqueLabels !== 112 || !out.pixelRevealPool?.allOk) {
  failures.push(`pixel-reveal pool: ${JSON.stringify(out.pixelRevealPool)}`);
}
if (!out.photoQuizRules || !cleared(out.photoQuizSolo) || !out.photoQuizParty) {
  failures.push(`photo-quiz: rules=${out.photoQuizRules} solo=${out.photoQuizSolo} party=${out.photoQuizParty}`);
}
if (!out.photoQuizPicks) failures.push('photo-quiz custom photo selection');
if (!cleared(out.flashCountSolo)) failures.push(`flash-count: ${out.flashCountSolo}`);
if (!out.flashCountMax) failures.push('flash-count largest board: icons overlap or Enter skipped the prompt');
if (!out.chrome?.hudMatchesStageWidth || !out.chrome?.noSharedTimerOrScore || !out.chrome?.gameOwnsTimer) failures.push(`game owns timer/score or width mismatch: ${JSON.stringify(out.chrome)}`);
if (!out.chrome?.fullscreenButton || !out.chrome?.layoutButtonNextToFullscreen) failures.push(`fullscreen / layout buttons: ${JSON.stringify(out.chrome)}`);
if (out.chrome?.fullscreenEntered === false || out.chrome?.fullscreenExited === false) failures.push(`fullscreen toggle: ${JSON.stringify(out.chrome)}`);
if (!out.chrome?.hidden || !out.chrome?.stageGrew || !out.chrome?.restored) failures.push(`hide / show layout: ${JSON.stringify(out.chrome)}`);
if (out.registry.cards.join() !== out.registry.ids.join()) failures.push(`registry: ${JSON.stringify(out.registry)}`);
if (out.registryFolders.missing.length || out.registryFolders.onDisk.sort().join() !== [...out.registry.ids].sort().join()) failures.push(`games folders: ${JSON.stringify(out.registryFolders)}`);
if (Object.values(out.standalone || {}).some((ok) => !ok) || !Object.keys(out.standalone || {}).length) failures.push(`standalone game pages: ${JSON.stringify(out.standalone)}`);
if (out.consoleErrors.length) failures.push(`console errors: ${out.consoleErrors.length}`);
if (failures.length) {
  console.error(`\nFAILED:\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
console.log('\nAll checks passed.');
