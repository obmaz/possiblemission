/** Lobby metadata for 틀린그림찾기. Kept free of heavy imports so the lobby loads fast. */
import { SPOT_SETUP_MODE, parseSpotMode, spotAsset, spotModeId, spotModeLabel } from './stages.js';

export default {
  id: 'spot-difference',
  popular: false,
  title: '틀린그림찾기',
  accent: 'magenta',
  tag: '매의 눈',
  players: 'both',
  timeHint: '90~120초',
  summary: '카페 20장 조합·캠프 2종',
  defaultMode: SPOT_SETUP_MODE,
  modeLabel: spotModeLabel,
  canonicalMode(mode) {
    const values = parseSpotMode(mode);
    return values?.party ? spotModeId(values) : mode;
  },
  cardArt: `<img class="game-card__img" src="${spotAsset('cafe.jpg')}" alt="" loading="lazy" />`,
};
