/**
 * 커스텀 문제. `[ ]` 안의 숫자가 그 문제의 값이며 화면에는 자릿수만큼 ㅁ 칸으로 보입니다.
 * 숫자처럼 한 번 번쩍이고, 플레이어는 값을 떠올려 합계에 더합니다.
 * 칸이 여러 곳이면 각 칸의 숫자를 더한 값입니다(`[5]동 [1]층` → 6).
 * CUSTOM의 세부 설정에서 라운드와 순서를 정해 넣습니다.
 */
const RAW_QUESTIONS = [
  ['founded', '철도연 설립년도는 199[6]'],
  ['anniversary', '올해는 창립 [3]0 주년'],
  ['sagong', '사공명 원장님은 제[1]0대 원장'],
  ['office-floor', '원장실은 1동 [4]층'],
  ['hall', '여기는 5동 1층 [5]명홀'],
  ['here-address', '여기는 의왕시 철도 박물관로 17[6]'],
];

export const ANZAN_QUESTIONS = RAW_QUESTIONS.map(([id, text]) => {
  // split 결과의 홀수 번째가 `[ ]` 안의 숫자다.
  const parts = text.split(/\[(\d+)\]/);
  const total = parts.filter((_, i) => i % 2).reduce((sum, digits) => sum + Number(digits), 0);
  const label = parts.map((part, i) => (i % 2 ? 'ㅁ'.repeat(part.length) : part)).join('');
  return { id, parts, total, label };
});
