import assert from 'node:assert/strict';

export async function launchCard(page, gameId) {
  const card = page.locator(`.game-card[data-game-id="${gameId}"]`);
  await card.waitFor({ state: 'attached' });
  if (await card.getAttribute('hidden') !== null) await page.click('#hero-games-toggle');
  await card.locator('[data-launch-game]').click();
}

export async function assertFinalAnswerSaved(page) {
  const { game, mode, best, resultOpen } = await page.evaluate(() => {
    const params = new URLSearchParams(location.search);
    const game = params.get('game');
    const mode = params.get('mode');
    const best = JSON.parse(localStorage.getItem('pm_arcade_v1_pb'))?.[game]?.[mode];
    return { game, mode, best, resultOpen: Boolean(document.querySelector('#result-lobby-btn')) };
  });
  assert.ok(best?.score > 0, `${game}/${mode} saves the score on the last answer`);
  assert.equal(resultOpen, false, `${game} shows the solution before the result dialog`);
}
