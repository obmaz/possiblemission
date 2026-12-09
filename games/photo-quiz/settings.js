/**
 * 사진 주관식 퀴즈 settings: EASY / MEDIUM / HARD presets plus solo/party & custom values.
 * Shared by the manifest (mode labels) and the game (setup screen).
 */
import { encodePicks, splitPicks } from '../../js/core/image-picks.js';
import { createModeCodec } from '../../js/core/mode-codec.js';

export const PHOTO_QUIZ_SETUP_MODE = 'setup';

export const PHOTO_QUIZ_FIELDS = [
  { key: 'play', label: '플레이 방식', unit: '', options: [0, 1], valueLabels: ['혼자 (주관식)', '다같이 (한 화면)'] },
  { key: 'timeSec', label: '문제당 제한 시간', unit: '초', options: [30, 45, 60, 90, 120] },
];

export const PHOTO_QUIZ_PRESETS = [
  { id: 'easy', label: 'EASY', ko: '쉬움', timeSec: 90 },
  { id: 'medium', label: 'MEDIUM', ko: '보통', timeSec: 60 },
  { id: 'hard', label: 'HARD', ko: '어려움', timeSec: 30 },
];

export const PHOTO_QUIZ_DEFAULT_PRESET = 'easy';

const codec = createModeCodec({
  fields: PHOTO_QUIZ_FIELDS,
  presets: PHOTO_QUIZ_PRESETS,
  customLabel: (v) => `${v.timeSec}초`,
  partyDefaults: { timeSec: 90 },
});

export const photoQuizModeId = codec.modeId;
export const parsePhotoQuizMode = (mode) => codec.parse(splitPicks(mode).core);

export function photoQuizModeLabel(mode) {
  const { core, picks } = splitPicks(mode);
  const label = codec.label(core);
  const settings = picks.length && codec.parse(core);
  if (!settings) return label;
  return `커스텀 사진${settings.play === 1 ? ' · 다같이' : ''}`;
}

export function canonicalPhotoQuizMode(mode) {
  const { core, picks } = splitPicks(mode);
  return encodePicks(codec.canonicalMode(core), picks);
}
