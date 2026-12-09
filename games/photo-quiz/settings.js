/**
 * 사진 주관식 퀴즈 settings: EASY / MEDIUM / HARD presets plus solo/party & custom values.
 * Shared by the manifest (mode labels) and the game (setup screen).
 */
import { encodePicks, splitPicks } from '../../js/core/image-picks.js';
import { QUESTION_COUNTS, createModeCodec } from '../../js/core/mode-codec.js?v=5';
import { QUIZ_ITEMS } from './items.js?v=3';

export const PHOTO_QUIZ_SETUP_MODE = 'setup';

export const PHOTO_QUIZ_FIELDS = [
  { key: 'play', label: '플레이 방식', unit: '', options: [0, 1], valueLabels: ['혼자 (주관식)', '다같이 (한 화면)'] },
  { key: 'timeSec', label: '문제당 제한 시간', unit: '초', options: [30, 45, 60, 90, 120] },
  { key: 'rounds', label: '총 문제 수', unit: '문제', options: QUESTION_COUNTS.slice(0, QUIZ_ITEMS.length) },
];

export const PHOTO_QUIZ_PRESETS = [
  { id: 'easy', label: 'EASY', ko: '쉬움', timeSec: 90, rounds: QUIZ_ITEMS.length },
  { id: 'medium', label: 'MEDIUM', ko: '보통', timeSec: 60, rounds: QUIZ_ITEMS.length },
  { id: 'hard', label: 'HARD', ko: '어려움', timeSec: 30, rounds: QUIZ_ITEMS.length },
];

export const PHOTO_QUIZ_DEFAULT_PRESET = 'easy';

const codec = createModeCodec({
  fields: PHOTO_QUIZ_FIELDS,
  presets: PHOTO_QUIZ_PRESETS,
  customLabel: (v) => `${v.rounds}문제`,
  partyDefaults: { timeSec: 90 },
});

export const photoQuizModeId = (values, isCustom) => codec.modeId(values, { forceCustom: isCustom });

export function parsePhotoQuizMode(mode) {
  const { core, picks } = splitPicks(mode);
  const explicit = codec.parse(core);
  const isLegacyCustom = /^custom-\d+-\d+$/.test(core);
  const settings = explicit ?? (isLegacyCustom ? codec.parse(`${core}-${QUIZ_ITEMS.length}`) : null);
  // Older links with picks played only those questions. Keep their mode IDs and round count.
  if (!settings || picks.length === 0 || (explicit && !explicit.presetId)) return settings;
  const pickedCount = QUIZ_ITEMS.filter(({ id }) => picks.some((pick) => pick.id === id)).length;
  return pickedCount ? { ...settings, rounds: pickedCount, presetId: null } : settings;
}

export function photoQuizModeLabel(mode) {
  const settings = parsePhotoQuizMode(mode);
  if (!settings || settings.presetId) return codec.label(splitPicks(mode).core);
  return `커스텀 ${settings.rounds}문제${settings.play === 1 ? ' · 다같이' : ''}`;
}

export function canonicalPhotoQuizMode(mode) {
  const { core, picks } = splitPicks(mode);
  const explicit = codec.parse(core);
  if (explicit?.play !== 1 || explicit.presetId) return mode;
  return encodePicks(photoQuizModeId(explicit, true), picks);
}
