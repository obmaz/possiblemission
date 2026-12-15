/**
 * 문제 목록. 문제를 늘릴 때는 사진을 ./assets/ 에 넣고 항목을 추가합니다.
 * - `answer`: `[ ]`로 감싼 글자만 ㅁ 칸이 되고 나머지는 그대로 보입니다. `\n`은 줄바꿈.
 * - `images`: 같은 문제의 사진들(2장 이상이면 자동 슬라이드)
 *   `blur`: 이미지 힌트 전까지 흐리게 가릴 영역 [왼쪽, 위, 너비, 높이] (사진 크기에 대한 %)
 */
const RAW_ITEMS = [
  {
    id: 'hanvit1',
    label: '한빛 쉼터',
    answer: '[한빛]쉼터',
    images: [
      { name: 'hanvit1_1', blur: [[28.3, 57, 12.5, 3.2], [66.8, 70.6, 7.3, 2.2]] },
      { name: 'hanvit1_2', blur: [[10.6, 28.2, 12, 4.4], [80.2, 44, 10.2, 2.8]] },
    ],
  },
  {
    id: 'stone1',
    label: '철도기술 표어 비석',
    answer: '더 [빠른] 더 [안전한]\n인간과 함께하는 철도기술',
    images: [
      { name: 'stone1_1', blur: [[60, 43, 16, 3.9]] },
      { name: 'stone1_2', blur: [[37, 39.9, 23.2, 5]] },
    ],
  },
  {
    id: 'stone2',
    label: '연구원 표어 비석',
    answer: '[선도]하는 연구원\n[봉사]하는 연구원\n[변화]하는 연구원',
    images: [{ name: 'stone2', blur: [[44.5, 44.5, 8.6, 21.5]] }],
  },
  {
    id: 'krri-park',
    label: '공원 안내판',
    answer: '[R&D] 파크',
    images: [{ name: 'krri_park', blur: [[64.9, 23.4, 6, 3.6]] }],
  },
  {
    id: 'solhyang',
    label: '쉼터 안내판',
    answer: '[솔향]쉼터',
    images: [{ name: 'solhyang', blur: [[41.4, 70.8, 8.6, 2.8]] }],
  },
];

export const QUIZ_ITEMS = RAW_ITEMS.map((item) => ({
  ...item,
  images: item.images.map(({ name, blur = [] }) => ({
    src: new URL(`./assets/${name}.jpg`, import.meta.url).href,
    blur,
  })),
}));
