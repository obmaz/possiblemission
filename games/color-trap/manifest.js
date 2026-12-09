/** Lobby metadata for 컬러 트랩. */
import { replaceRetiredDifficulty } from '../../js/core/mode-codec.js?v=2';
import { COLOR_TRAP_SETUP_MODE, canonicalColorTrapMode, colorTrapModeLabel } from './settings.js';

export default {
  id: 'color-trap',
  title: '컬러 트랩',
  popular: false,
  accent: 'emerald',
  tag: '순발력·파티',
  players: 'both',
  timeHint: '1~3분',
  summary: '글자 색깔과 뜻 함정',
  defaultMode: COLOR_TRAP_SETUP_MODE,
  modeLabel: colorTrapModeLabel,
  canonicalMode: (mode) => canonicalColorTrapMode(replaceRetiredDifficulty(mode)),
  cardArt: `<div class="game-card__colortrap-art" aria-hidden="true">
      <span class="colortrap-preview__rule">글자의 색깔은?</span>
      <span class="colortrap-preview__word">노랑</span>
    </div>`,
};
