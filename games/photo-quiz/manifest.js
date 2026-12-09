/** Lobby metadata for 사진 주관식 퀴즈. */
import { PHOTO_QUIZ_SETUP_MODE, canonicalPhotoQuizMode, photoQuizModeLabel } from './settings.js?v=5';

export default {
  id: 'photo-quiz',
  title: '사진 주관식 퀴즈',
  accent: 'emerald',
  tag: '관찰·초성',
  players: 'both',
  timeHint: '1~5분',
  summary: '사진 보고 정답 입력하기',
  defaultMode: PHOTO_QUIZ_SETUP_MODE,
  modeLabel: photoQuizModeLabel,
  canonicalMode: canonicalPhotoQuizMode,
  cardArt: `<div class="game-card__photo-quiz-art" aria-hidden="true"><span>📷</span><b>ㅈ</b><b>ㄷ</b></div>`,
};
