/**
 * 문제 목록. 문제를 늘릴 때는 사진을 ./assets/ 에 넣고 한 줄만 추가합니다.
 * - `images`: 같은 문제의 사진들(2장 이상이면 자동 슬라이드)
 * - `answer`: 띄어쓰기로 단어를 나눈 정답
 * - `shown`: 처음부터 보여주는 단어
 */
const RAW_ITEMS = [
  { id: 'hanvit1', answer: '한빛', images: ['hanvit1_1', 'hanvit1_2'] },
  { id: 'stone1', answer: '더 빠른 더 안전한', shown: ['더'], images: ['stone1_1', 'stone1_2'] },
  { id: 'stone2', answer: '선도 봉사 변화', images: ['stone2'] },
];

export const QUIZ_ITEMS = RAW_ITEMS.map(({ id, answer, shown = [], images }) => ({
  id,
  answer,
  shown,
  images: images.map((name) => new URL(`./assets/${name}.jpg`, import.meta.url).href),
}));
