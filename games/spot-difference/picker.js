/**
 * Entry screen for 틀린그림찾기 using the shared setup-screen component.
 * Supports solo (side-by-side) and party (memorize 1 image, then find on the changed image),
 * EASY / MEDIUM / HARD presets, picture selection, and custom steppers.
 */
import { mountSetupScreen } from '../../js/core/setup-screen.js';
import {
  SPOT_DEFAULT_PRESET,
  SPOT_DIFFICULTIES,
  SPOT_FIELDS,
  matchSpotPreset,
  parseSpotMode,
  spotModeId,
  stageChoiceLabel,
} from './stages.js';

const LAST_MODE_PREF = 'spotDiffLastMode';

function describe(v) {
  const stage = stageChoiceLabel(v.stageIdx);
  if (v.play === 1) {
    return `${stage} · 다같이 · 외우기 ${v.memorizeSec}초 · 차이 ${v.count}곳`;
  }
  return `${stage} · 혼자 · 차이 ${v.count}곳 · 제한 ${v.timeSec}초`;
}

export function mountPicker(container, ctx) {
  return mountSetupScreen(container, ctx, {
    gameId: 'spot-difference',
    title: '틀린그림찾기 · 난이도',
    intro: '그림에서 <b>달라진 곳</b>을 찾으세요.',
    fields: SPOT_FIELDS,
    presets: SPOT_DIFFICULTIES,
    defaultPreset: SPOT_DEFAULT_PRESET,
    presetMeta: (p, v) => v.play === 1
      ? `차이 ${p.count}곳 · ${p.count === v.count ? v.memorizeSec : p.memorizeSec}초 외우기`
      : `차이 ${p.count}곳 · ${p.timeSec}초`,
    describe,
    parseMode: parseSpotMode,
    modeId: spotModeId,
    matchPreset: matchSpotPreset,
    prefKey: LAST_MODE_PREF,
    playSwitch: {
      label: '혼자 (좌우 비교)',
      desc: '두 그림을 나란히 보며 다른 곳 찾기',
      partyLabel: '다같이 (기억해서 찾기)',
      partyDesc: '원래 그림을 외운 뒤 달라진 곳 찾기',
    },
    disabledText: (field, values) => field.key === 'memorizeSec' && values.play === 0
      ? '다같이 전용'
      : field.key === 'timeSec' && values.play === 1 ? '사용 안 함' : null,
  });
}
