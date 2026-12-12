// Run with firebase emulators:exec --only firestore --project demo-possible-mission "node tools/e2e/verify-settings.mjs"
import assert from 'node:assert/strict';
import { FIREBASE_CONFIG } from '../../js/core/firebase-config.js';
import { getPref, setPref } from '../../js/core/storage.js';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^(127\.0\.0\.1|localhost):\d+$/, 'Use a local Firestore emulator');
const project = 'demo-possible-mission';
const documents = `http://${host}/v1/projects/${project}/databases/(default)/documents`;
const request = globalThis.fetch;
const password = crypto.randomUUID();
const adminWrite = async (path, fields) => {
  const response = await request(`${documents}/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  assert.equal(response.status, 200, await response.text());
};
await adminWrite('auth/pw', { pw: { stringValue: password } });

const store = new Map();
globalThis.window = {
  location: { hostname: 'localhost' },
  localStorage: {
    get length() { return store.size; },
    key: (i) => [...store.keys()][i],
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
    removeItem: (key) => store.delete(key),
  },
};

// Exercise the actual client while routing every request to the local demo project.
let lastCommit;
globalThis.fetch = (url, init) => {
  if (!init) {
    assert.ok(new URL(url).pathname.endsWith('/documents/settings/shared'));
    return request(`${documents}/settings/shared`);
  }
  assert.ok(new URL(url).pathname.endsWith('/documents:commit'));
  const body = init.body.replaceAll(`projects/${FIREBASE_CONFIG.projectId}/`, `projects/${project}/`);
  assert.ok(!body.includes(password));
  lastCommit = JSON.parse(body);
  return request(`${documents}:commit`, { ...init, body });
};
const { loadServerSettings, saveServerSettings } = await import('../../js/core/server-settings.js');
setPref('title', '첫 번째');
await saveServerSettings(password);
setPref('title', '두 번째');
await assert.rejects(saveServerSettings('invalid'), /비밀번호/);
await loadServerSettings();
assert.equal(getPref('title'), '첫 번째');
setPref('title', '세 번째');
await saveServerSettings(password);
setPref('title', 'local');
await loadServerSettings();
assert.equal(getPref('title'), '세 번째');

for (const path of ['auth/pw', 'auth/proof', 'settings']) {
  assert.equal((await request(`${documents}/${path}`)).status, 403, path);
}
const denied = async (writes) => {
  const response = await request(`${documents}:commit`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }),
  });
  assert.equal(response.status, 403);
};
await denied(lastCommit.writes);
await denied([lastCommit.writes[0]]);
await denied([lastCommit.writes[1]]);
await adminWrite('settings/shared', { data: { stringValue: '[]' } });
await assert.rejects(loadServerSettings(), /설정 형식/);
assert.equal(getPref('title'), '세 번째');
await saveServerSettings(password);
console.log('Settings save, update, load, access controls and invalid import passed on the emulator.');
