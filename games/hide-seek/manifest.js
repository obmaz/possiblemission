/** Lobby metadata for 숫자 숨바꼭질. */
import { HIDE_SEEK_SETUP_MODE, canonicalHideSeekMode, hideSeekModeLabel } from './settings.js';

export default {
  id: 'hide-seek',
  title: '숫자 숨바꼭질',
  accent: 'crimson',
  tag: '순간 포착',
  players: 'both',
  timeHint: '60~120초',
  summary: '타일 뒤 숨은 숫자 순간 포착',
  defaultMode: HIDE_SEEK_SETUP_MODE,
  modeLabel: hideSeekModeLabel,
  canonicalMode: canonicalHideSeekMode,
  cardArt: `<div class="game-card__tile-art" aria-hidden="true">
      ${[['H', '092'], ['Q', ''], ['A', '160'], ['F', '']]
        .map(([letter, num]) => `<span class="tile-preview"><i>${num}</i><b>${letter}</b></span>`)
        .join('')}
    </div>`,
};
