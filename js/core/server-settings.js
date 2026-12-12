/**
 * 서버(Firestore REST)에 모든 게임 설정을 저장·불러옵니다. SDK 없이 fetch만 씁니다.
 * 매번 새 nonce로 만든 검증값과 설정을 함께 저장합니다. 불러오기는 비밀번호가 필요 없습니다.
 */
import { FIREBASE_CONFIG } from './firebase-config.js';
import { exportPrefs, replacePrefs } from './storage.js';

const { projectId, apiKey } = FIREBASE_CONFIG;

/** GitHub Pages 배포본에는 DB가 없어 서버 설정을 쓸 수 없습니다. */
export const SERVER_SETTINGS_AVAILABLE = !window.location.hostname.endsWith('github.io');
const DATABASE = `projects/${projectId}/databases/(default)`;
const DB = `${DATABASE}/documents`;
const API = `https://firestore.googleapis.com/v1`;
const SETTINGS_DOC = `${DB}/settings/shared`;
const PROOF_DOC = `${DB}/auth/proof`;

async function call(path, init) {
  if (!apiKey) throw new Error('서버 설정(apiKey)이 아직 연결되지 않았습니다.');
  const response = await fetch(`${API}/${path}${path.includes('?') ? '&' : '?'}key=${apiKey}`, init);
  if (response.status === 403) throw new Error('비밀번호가 올바르지 않습니다.');
  if (response.status === 404) throw new Error('저장된 설정이 없습니다.');
  if (!response.ok) throw new Error(`서버 오류 (${response.status})`);
  return response.json();
}

/** 현재 기기의 설정 전체를 서버에 덮어씁니다. */
export async function saveServerSettings(password) {
  const nonce = crypto.randomUUID();
  const input = new TextEncoder().encode(`${nonce}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  const proof = btoa(String.fromCharCode(...new Uint8Array(digest)));
  const body = {
    writes: [
      {
        update: {
          name: SETTINGS_DOC,
          fields: {
            data: { stringValue: JSON.stringify(exportPrefs()) },
            nonce: { stringValue: nonce },
          },
        },
        updateTransforms: [{ fieldPath: 'savedAt', setToServerValue: 'REQUEST_TIME' }],
      },
      { update: { name: PROOF_DOC, fields: { proof: { bytesValue: proof }, nonce: { stringValue: nonce } } } },
    ],
  };
  await call(`${DATABASE}/documents:commit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** 서버에 저장된 설정으로 이 기기의 설정을 교체합니다. */
export async function loadServerSettings() {
  const doc = await call(SETTINGS_DOC);
  const prefs = JSON.parse(doc.fields.data.stringValue);
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs) || Object.values(prefs).some((value) => typeof value !== 'string')) {
    throw new Error('저장된 설정 형식이 올바르지 않습니다.');
  }
  replacePrefs(prefs);
}
