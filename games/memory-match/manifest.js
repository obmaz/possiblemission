/** Lobby metadata for 메모리 매치. */
import { MEMORY_SETUP_MODE, memoryModeLabel } from './settings.js';

export default {
  id: 'memory-match',
  popular: false,
  title: '메모리 매치',
  accent: 'violet',
  tag: '단기기억',
  players: 'solo',
  timeHint: '60~100초',
  summary: '그림을 외우고 같은 짝 찾기',
  defaultMode: MEMORY_SETUP_MODE,
  modeLabel: memoryModeLabel,
  cardArt: `<div class="game-card__memory-art" aria-hidden="true">
      <div class="memory-preview-tile">🚄</div>
      <div class="memory-preview-tile">⚡</div>
      <div class="memory-preview-tile">💎</div>
    </div>`,
};
