import assert from 'node:assert/strict';
import { createRng } from '../../js/core/seed.js';
import { generateDobbleRun } from '../../games/dobble/index.js';
import { DOBBLE_PRESETS, parseDobbleMode } from '../../games/dobble/settings.js';
import { generateColorTrapRun } from '../../games/color-trap/index.js';
import { COLOR_TRAP_PRESETS, parseColorTrapMode } from '../../games/color-trap/settings.js';
import { ANZAN_PRESETS, parseAnzanMode } from '../../games/flash-anzan/settings.js';
import { placeQuestions, splitLayout } from '../../games/flash-anzan/layout.js';
import { ANZAN_QUESTIONS } from '../../games/flash-anzan/questions.js';
import anzan from '../../games/flash-anzan/manifest.js';
import { generateFlashCountRun } from '../../games/flash-count/index.js';
import { FLASH_COUNT_PRESETS, parseFlashCountMode } from '../../games/flash-count/settings.js';
import { generateHideSeekRun, tilePeekAt } from '../../games/hide-seek/index.js';
import { HIDE_SEEK_PRESETS, parseHideSeekMode } from '../../games/hide-seek/settings.js';
import { PIXEL_REVEAL_PRESETS, parsePixelRevealMode } from '../../games/pixel-reveal/settings.js';
import { canonicalPhotoQuizMode, parsePhotoQuizMode } from '../../games/photo-quiz/settings.js';
import { parseSpotMode, SPOT_DIFFICULTIES } from '../../games/spot-difference/stages.js';
import { hitTestSpot } from '../../games/spot-difference/round.js';
import { resolveMode } from '../../js/shell/registry.js';
import colorTrap from '../../games/color-trap/manifest.js';
import hideSeek from '../../games/hide-seek/manifest.js';
import spotDifference from '../../games/spot-difference/manifest.js';

const found = { x: 0.4, y: 0.4, r: 0.06, found: true };
const remaining = { x: 0.48, y: 0.4, r: 0.06, found: false };
assert.equal(hitTestSpot([found, remaining], 0.43, 0.4, 0.75, 0.05, 0.02), remaining);
const painted = { ...found, box: [0.4, 0.35, 0.44, 0.45] };
assert.equal(hitTestSpot([painted, remaining], 0.43, 0.4, 0.75, 0.05, 0.02), painted);

for (const { id } of DOBBLE_PRESETS) {
  for (const seed of ['CHECK0', 'CHECK1', 'CHECK2', 'CHECK7']) {
    const run = generateDobbleRun(createRng(`${seed}::dobble::${id}`), parseDobbleMode(id));
    const dealt = new Set();
    for (const { left, right, matchId } of run) {
      const rightIds = new Set(right.map(({ symbol }) => symbol.id));
      assert.deepEqual(left.filter(({ symbol }) => rightIds.has(symbol.id)).map(({ symbol }) => symbol.id), [matchId]);
      for (const { symbol } of [...left, ...right]) dealt.add(symbol.id);
    }
    assert.ok(dealt.has('krri') && dealt.has('ktx'), `${seed}/${id} missing a featured symbol`);
  }
}

for (const preset of COLOR_TRAP_PRESETS) {
  const { id, rounds, timeSec } = preset;
  const expectedGridSizes = id === 'hard' ? [3, 4, 3, 4] : [];
  const run = generateColorTrapRun(createRng(`BALANCE::color-trap::${id}`), parseColorTrapMode(id));
  const grids = run.filter((question) => question.kind === 'grid');
  assert.deepEqual(grids.map(({ gridSize }) => gridSize), expectedGridSizes, `${id} grid mix`);
  assert.ok(timeSec >= (rounds - grids.length) * 4 + expectedGridSizes.reduce((sum, size) => sum + size * 3, 0), `${id} Color Trap time budget`);
  for (const grid of grids) {
    assert.equal(grid.tiles.length, grid.gridSize ** 2);
    const matches = grid.tiles.filter((tile) => tile[grid.askByInk ? 'ink' : 'word'].id === grid.targetColor.id);
    assert.equal(String(matches.length), grid.answerId);
    assert.equal(grid.choices.length, 4);
  }
}

for (const presets of [COLOR_TRAP_PRESETS, DOBBLE_PRESETS, ANZAN_PRESETS, FLASH_COUNT_PRESETS, HIDE_SEEK_PRESETS, PIXEL_REVEAL_PRESETS]) {
  assert.deepEqual(presets.map(({ id }) => id), ['easy', 'medium', 'hard']);
}
assert.equal(parseHideSeekMode('hard').hangul, 1);
assert.equal(parseHideSeekMode('hard').spiral, 1);
assert.equal(resolveMode(hideSeek, 'insane-party').id, 'hard-party');
assert.ok(ANZAN_PRESETS.every(({ digits, intervalSec }) => intervalSec >= (digits === 3 ? 2 : 1.2)));
assert.ok(FLASH_COUNT_PRESETS.every(({ totalIcons, flashSec }) => flashSec >= totalIcons / 7));
assert.ok(PIXEL_REVEAL_PRESETS.every(({ startGrid }, i, presets) => i === 0 || startGrid < presets[i - 1].startGrid));
assert.ok(PIXEL_REVEAL_PRESETS.every(({ revealSec }) => revealSec === 15));
const legacyPhotoMode = 'easy-party~pick-stone2:1';
assert.equal(canonicalPhotoQuizMode(legacyPhotoMode), legacyPhotoMode);
assert.equal(parsePhotoQuizMode(legacyPhotoMode).rounds, 1);
assert.equal(parsePhotoQuizMode('custom-0-45~pick-stone2:1').timeSec, 45);
assert.equal(parsePhotoQuizMode('custom-0-45~pick-stone2:1').rounds, 1);
assert.equal(parsePhotoQuizMode('custom-0-45').rounds, 5);
const photoMode = 'custom-1-90-5~pick-stone2:1';
assert.equal(canonicalPhotoQuizMode(photoMode), photoMode);
assert.equal(parsePhotoQuizMode(photoMode).rounds, 5);
assert.ok(SPOT_DIFFICULTIES.every(({ timeSec }, i, presets) => i === 0 || timeSec >= presets[i - 1].timeSec));

for (const { id, totalIcons } of FLASH_COUNT_PRESETS) {
  const run = generateFlashCountRun(createRng(`BALANCE::flash-count::${id}`), parseFlashCountMode(id));
  for (const { nodes, targetCount, columns, rows, choices } of run) {
    assert.equal(nodes.length, totalIcons);
    assert.equal(nodes.filter((node) => node.isTarget).length, targetCount);
    assert.equal(new Set(nodes.map((node) => node.slot)).size, totalIcons);
    assert.ok(nodes.every(({ slot }) => slot >= 0 && slot < columns * rows));
    assert.equal(new Set(choices.map(({ count }) => count)).size, 4);
  }
}

for (const { id } of HIDE_SEEK_PRESETS) {
  const settings = parseHideSeekMode(id);
  const wall = generateHideSeekRun(createRng(`BALANCE::hide-seek::${id}`), settings);
  let visibleRun = 0;
  let longestVisibleRun = 0;
  for (let time = settings.revealSec + 0.1; time <= settings.revealSec + 12; time += 0.05) {
    const hidden = wall.tiles.filter((tile) => tilePeekAt(wall, settings, tile, time) < 1).length;
    assert.ok(hidden <= settings.hideBatch, `${id} hide batch cap`);
    visibleRun = hidden === 0 ? visibleRun + 0.05 : 0;
    longestVisibleRun = Math.max(visibleRun, longestVisibleRun);
  }
  assert.ok(longestVisibleRun >= settings.peekSec - 0.05, `${id} full-wall peek window`);
}

assert.equal(parseColorTrapMode('custom-0-20-45-2').timeSec, 45);
assert.equal(parseAnzanMode('custom-0-3-15-3-5').intervalSec, 0.3);
assert.equal(resolveMode(anzan, 'setup~lay-1_hall:1:1').id, 'setup');
const anzanSlots = (suffix, seed) => {
  const mode = `custom-1-1-5-12-2~lay-${suffix}`;
  const settings = { ...parseAnzanMode(mode), layout: splitLayout(mode).layout };
  const rng = createRng(`${seed}::flash-anzan::${mode}`);
  return placeQuestions(rng, settings, ANZAN_QUESTIONS).map((slots) => slots.map((q) => q?.id ?? null));
};
for (const order of ['2.5', '16', 'Infinity']) {
  assert.deepEqual(anzanSlots(`1.1_hall:1:${order}`, 'BOUNDS'), [['hall'], [null]]);
}
for (let i = 0; i < 100; i += 1) {
  // Only the first round has a second slot. A random placement there must be movable.
  const slots = anzanSlots('2.1_founded:1:0,hall:0:2', `CHECK${i}`);
  assert.deepEqual(slots, [['founded', 'hall'], [null]]);
}
const flexible = '2.2_hall:0:0,founded:2:0';
assert.deepEqual(anzanSlots(flexible, 'REPLAY'), anzanSlots(flexible, 'REPLAY'));
assert.equal(parseFlashCountMode('custom-0-10-10-26-5').flashSec, 1);
assert.equal(parsePixelRevealMode('custom-0-8-8-6').revealSec, 8);
assert.equal(parseSpotMode('custom-0-1-9-75-60').timeSec, 75);
assert.equal(parseSpotMode('custom-0-1.5-9-75-60'), null);

for (const [game, oldLink, equivalent] of [
  [colorTrap, 'custom-1-10-55-0', 'custom-1-10-60-0'],
  [colorTrap, 'custom-1-8-45-0', 'easy-party'],
  [hideSeek, 'custom-1-24-2-40-2-15-20-30-0-0', 'easy-party'],
  [spotDifference, 'custom-1-1-5-75-45', 'cafe-easy-party-45'],
]) {
  assert.equal(resolveMode(game, oldLink).id, equivalent, `${game.id} ignores the unused party time limit`);
}
assert.equal(resolveMode(colorTrap, 'custom-0-10-55-0').id, 'custom-0-10-55-0');

console.log('Game balance checks passed.');
