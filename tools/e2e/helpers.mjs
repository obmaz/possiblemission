export async function launchCard(page, gameId) {
  const card = page.locator(`.game-card[data-game-id="${gameId}"]`);
  await card.waitFor({ state: 'attached' });
  if (await card.getAttribute('hidden') !== null) await page.click('#hero-games-toggle');
  await card.locator('[data-launch-game]').click();
}
