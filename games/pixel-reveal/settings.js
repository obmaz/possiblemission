/**
 * 모자이크 줌아웃 (PIXEL REVEAL) settings: 6 presets plus solo/party mode plus custom values.
 * Shared by the manifest (mode labels) and the game (setup screen, run generation).
 */
import { createModeCodec } from '../../js/core/mode-codec.js';

export const PIXEL_REVEAL_SETUP_MODE = 'setup';

export const PIXEL_REVEAL_FIELDS = [
  { key: 'play', label: '플레이 방식', unit: '', options: [0, 1], valueLabels: ['혼자 (선택지)', '다같이 (한 화면)'] },
  { key: 'rounds', label: '문제 수', unit: '문제', options: [4, 6, 8, 10, 12] },
  { key: 'revealSec', label: '선명해지는 시간', unit: '초', options: [8, 10, 12, 15] },
  { key: 'startGrid', label: '초기 모자이크 칸', unit: '칸', options: [4, 6, 8, 10, 12, 14] },
];

export const PIXEL_REVEAL_PRESETS = [
  { id: 'easy', label: 'EASY', ko: '쉬움', rounds: 4, revealSec: 15, startGrid: 14 },
  { id: 'medium', label: 'MEDIUM', ko: '보통', rounds: 6, revealSec: 15, startGrid: 12 },
  { id: 'hard', label: 'HARD', ko: '어려움', rounds: 6, revealSec: 15, startGrid: 10 },
  { id: 'extreme', label: 'EXTREME', ko: '극한', rounds: 8, revealSec: 15, startGrid: 8 },
  { id: 'insane', label: 'INSANE', ko: '광기', rounds: 8, revealSec: 15, startGrid: 6 },
  { id: 'god', label: 'GOD', ko: '신', rounds: 8, revealSec: 15, startGrid: 4 },
];

export const PIXEL_REVEAL_DEFAULT_PRESET = 'easy';

const codec = createModeCodec({
  fields: PIXEL_REVEAL_FIELDS,
  presets: PIXEL_REVEAL_PRESETS,
  customLabel: (v) => `${v.rounds}문제`,
});

export const matchPixelRevealPreset = codec.matchPreset;
export const pixelRevealModeId = codec.modeId;

/**
 * Picked images ride as a `~pick-<id>:<position>,...` suffix on top of the normal
 * preset/custom mode id, so a shared link still reproduces the exact same board.
 * `position` is 1-based (a specific round) or 0 for "somewhere, at random".
 * `parsePixelRevealMode` / `pixelRevealModeLabel` strip it transparently, so every
 * existing caller keeps working whether or not a mode id carries picks.
 */
const PICK_SUFFIX_RE = /~pick-(.+)$/;

function splitPixelRevealPicks(mode) {
  const raw = String(mode ?? '');
  const match = raw.match(PICK_SUFFIX_RE);
  if (!match) return { core: raw, picks: [] };
  const picks = match[1]
    .split(',')
    .map((entry) => {
      const [id, position] = entry.split(':');
      return { id, position: Number(position) || 0 };
    })
    .filter((p) => p.id);
  return { core: raw.slice(0, match.index), picks };
}

export function encodePixelRevealPicks(core, picks) {
  if (!picks?.length) return core;
  return `${core}~pick-${picks.map((p) => `${p.id}:${p.position}`).join(',')}`;
}

export const parsePixelRevealMode = (mode) => codec.parse(splitPixelRevealPicks(mode).core);
export const pixelRevealModeLabel = (mode) => codec.label(splitPixelRevealPicks(mode).core);
export const pixelRevealPicksOf = (mode) => splitPixelRevealPicks(mode).picks;
