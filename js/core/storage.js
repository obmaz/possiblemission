/**
 * LocalStorage persistence with an in-memory fallback (private browsing, sandboxed WebViews).
 * Keys are prefixed with `pm_arcade_v1_`.
 */

const PREFIX = 'pm_arcade_v1_';
const KEYS = {
  profile: `${PREFIX}profile`,
  bests: `${PREFIX}pb`,
  seeds: `${PREFIX}seeds`,
  muted: `${PREFIX}muted`,
};

const MAX_SEEDS = 10;
export function dateSeed(date = new Date()) {
  const two = (value) => String(value).padStart(2, '0');
  return two(date.getFullYear() % 100) + two(date.getMonth() + 1) + two(date.getDate());
}
const DEFAULT_NICKNAME = '익명요원';
const NICKNAME_MAX = 12;
const TEAM_MAX = 10;

const memoryFallback = new Map();
const pendingWrites = new Set();

function readRaw(key) {
  if (pendingWrites.has(key)) return memoryFallback.get(key);
  try {
    const value = window.localStorage.getItem(key);
    if (value === null) memoryFallback.delete(key);
    else memoryFallback.set(key, value);
    return value;
  } catch {
    return memoryFallback.get(key) ?? null;
  }
}

function writeRaw(key, value) {
  memoryFallback.set(key, value);
  try {
    window.localStorage.setItem(key, value);
    pendingWrites.delete(key);
  } catch {
    pendingWrites.add(key);
  }
}

function readJson(key, fallback) {
  try {
    return JSON.parse(readRaw(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

const writeJson = (key, value) => writeRaw(key, JSON.stringify(value));

const plainObject = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

/** Normalizes a room seed to uppercase `[A-Z0-9-_]`, at most 16 characters. */
export function normalizeSeed(rawSeed) {
  const cleaned = String(rawSeed ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-')
    .replace(/[^A-Z0-9-_]/g, '')
    .slice(0, 16);
  return cleaned || dateSeed();
}

/** @returns {{ nickname: string, team: string }} */
export function getProfile() {
  const data = plainObject(readJson(KEYS.profile, null));
  return {
    nickname: String(data.nickname ?? '').trim().slice(0, NICKNAME_MAX) || DEFAULT_NICKNAME,
    team: String(data.team ?? '').trim().slice(0, TEAM_MAX),
  };
}

/** Saves the fields that are given and returns the resulting profile. */
export function saveProfile({ nickname, team } = {}) {
  const current = getProfile();
  const saved = {
    nickname: nickname === undefined ? current.nickname : String(nickname).trim().slice(0, NICKNAME_MAX) || DEFAULT_NICKNAME,
    team: team === undefined ? current.team : String(team).trim().slice(0, TEAM_MAX),
  };
  writeJson(KEYS.profile, saved);
  return saved;
}

/**
 * Records a finished run and keeps the personal best per game + mode. Only cleared runs can
 * set a best (a failed attempt never shows a "new record"); a tie is broken by the faster time.
 * @param {{ gameId: string, mode: string, score: number, timeMs: number, cleared: boolean }} run
 * @returns {{ isNewRecord: boolean }}
 */
export function recordRun({ gameId, mode, score, timeMs, cleared }) {
  const bests = plainObject(readJson(KEYS.bests, {}));
  const forGame = plainObject(bests[gameId]);
  const prev = forGame[mode];
  const hasBest = Number.isFinite(prev?.score) && Number.isFinite(prev?.timeMs);
  const isNewRecord = Boolean(cleared) && (!hasBest || score > prev.score || (score === prev.score && timeMs < prev.timeMs));
  if (isNewRecord) {
    bests[gameId] = { ...forGame, [mode]: { score, timeMs } };
    writeJson(KEYS.bests, bests);
  }
  return { isNewRecord };
}

/** Recently used room seeds, newest first. */
export function getSeedHistory() {
  const raw = readJson(KEYS.seeds, []);
  if (!Array.isArray(raw)) return [];
  const seeds = raw.filter((seed) => typeof seed === 'string' && seed === normalizeSeed(seed));
  return [...new Set(seeds)].slice(0, MAX_SEEDS);
}

export function addSeedHistory(seed) {
  const clean = normalizeSeed(seed);
  const others = getSeedHistory().filter((s) => s !== clean);
  writeJson(KEYS.seeds, [clean, ...others].slice(0, MAX_SEEDS));
}

export const getMuted = () => readRaw(KEYS.muted) === '1';

export const setMutedFlag = (muted) => writeRaw(KEYS.muted, muted ? '1' : '0');

/** Small per-device preference (e.g. the last difficulty chosen in a game). */
export const getPref = (key, fallback = '') => readRaw(`${PREFIX}pref_${key}`) ?? fallback;

export const setPref = (key, value) => writeRaw(`${PREFIX}pref_${key}`, String(value));

const PREF_PREFIX = `${PREFIX}pref_`;

function prefKeys() {
  const keys = new Set([...memoryFallback.keys()].filter((key) => key.startsWith(PREF_PREFIX)));
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key.startsWith(PREF_PREFIX)) keys.add(key);
    }
  } catch {
    // localStorage unavailable: the in-memory copy is all there is
  }
  return [...keys];
}

/** Every per-device preference (game setups, banner title …) as `{ name: value }`. */
export function exportPrefs() {
  return Object.fromEntries(prefKeys().map((key) => [key.slice(PREF_PREFIX.length), readRaw(key)]));
}

/** Replaces all preferences with the given `{ name: value }` map. */
export function replacePrefs(prefs) {
  for (const key of prefKeys()) {
    memoryFallback.delete(key);
    pendingWrites.delete(key);
    try {
      window.localStorage.removeItem(key);
    } catch {
      // nothing to remove from
    }
  }
  for (const [name, value] of Object.entries(plainObject(prefs))) setPref(name, value);
}
