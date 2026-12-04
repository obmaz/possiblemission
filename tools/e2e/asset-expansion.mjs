import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { root } from './server.mjs';

export async function verifyAssetExpansion(browser, base) {
  const credits = JSON.parse(fs.readFileSync(path.join(root, 'games/pixel-reveal/photo-credits.json'), 'utf8'));
  assert.equal(credits.photos.length, 100);
  assert.equal(new Set(credits.photos.map((photo) => photo.sha256)).size, 100);
  assert.ok(credits.photos.reduce((sum, photo) => sum + photo.bytes, 0) < 7 * 1024 * 1024);
  for (const photo of credits.photos) {
    const bytes = fs.readFileSync(path.join(root, 'games/pixel-reveal', photo.path));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), photo.sha256, photo.id);
    assert.equal(bytes.length, photo.bytes);
    assert.ok(photo.bytes <= 120000);
    assert.ok(photo.author && photo.sourceUrl.startsWith('https://commons.wikimedia.org/wiki/File:'));
    assert.match(photo.license, /^(CC BY|CC0|Public domain)/);
    assert.ok(photo.licenseUrl.startsWith('https://creativecommons.org/'));
  }
  const page = await browser.newPage();
  const requests = [];
  page.on('request', (request) => {
    if (request.method() === 'GET' && /\/pixel-reveal\/assets\/.*\.jpg/.test(request.url())) requests.push(request.url());
  });
  try {
    await page.goto(`${base}/games/pixel-reveal/credits.html`);
    assert.equal(await page.locator('tbody tr').count(), 100);
    const iconUrl = await page.locator('link[rel="icon"]').evaluate((link) => link.href);
    const icon = await page.request.get(iconUrl);
    assert.equal(icon.status(), 200);
    assert.match(await icon.text(), /viewBox="0 0 48 48"/);
    await page.goto(`${base}/games/pixel-reveal/index.html?mode=custom-1-12-15-4&seed=ASSET-42`);
    await page.locator('[data-mc-reveal]:enabled').waitFor();
    await page.waitForLoadState('networkidle');
    assert.equal(new Set(requests).size, 2, 'a twelve-round run initially fetches only two photos');
    for (let round = 0; round < 3; round += 1) {
      await page.click('[data-mc-next]');
      await page.locator('[data-mc-reveal]:enabled').waitFor();
    }
    await page.waitForLoadState('networkidle');
    assert.equal(new Set(requests).size, 5, 'advancing one round fetches only the next picture');
    const imageInfo = await page.evaluate(async () => {
      const { REVEAL_ITEMS } = await import('/games/pixel-reveal/items.js');
      const extras = REVEAL_ITEMS.slice(100);
      for (const item of extras) {
        const image = new Image();
        image.src = item.src;
        await image.decode();
        if (image.naturalWidth !== 800 || image.naturalHeight !== 600) throw new Error(item.id);
      }
      return REVEAL_ITEMS.length;
    });
    assert.equal(imageInfo, 200);
    console.log('Asset expansion passed: 100 credited/optimized photos, 200 total, two-picture preload and SVG favicon.');
  } finally {
    await page.close();
  }
}
