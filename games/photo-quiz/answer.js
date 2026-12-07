/** 정답 칸·초성 힌트·채점. DOM 없이 동작합니다. */
const INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
const HANGUL_BASE = 0xac00;
const HANGUL_LAST = 0xd7a3;
const SYLLABLES_PER_INITIAL = 588;

function initialOf(char) {
  const code = char.charCodeAt(0);
  if (code < HANGUL_BASE || code > HANGUL_LAST) return char;
  return INITIALS[Math.floor((code - HANGUL_BASE) / SYLLABLES_PER_INITIAL)];
}

const normalize = (text) => String(text).normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();

/** 가려진 글자 수(= 받을 수 있는 힌트 수). */
export function hiddenCount({ answer, shown }) {
  return answer.split(' ').filter((word) => !shown.includes(word)).join('').length;
}

/**
 * 단어별 칸 목록. 앞에서부터 `hints`개의 가려진 칸에는 초성이 들어갑니다.
 * @returns {{ text: string, state: 'shown' | 'hint' | 'blank' }[][]}
 */
export function answerSlots({ answer, shown }, hints = 0, revealed = false) {
  let left = hints;
  return answer.split(' ').map((word) => {
    const open = revealed || shown.includes(word);
    return [...word].map((char) => {
      if (open) return { text: char, state: 'shown' };
      if (left <= 0) return { text: '', state: 'blank' };
      left -= 1;
      return { text: initialOf(char), state: 'hint' };
    });
  });
}

/** 띄어쓰기·문장부호는 무시하며, 처음부터 보인 단어는 빼고 입력해도 정답입니다. */
export function isCorrectAnswer({ answer, shown }, input) {
  const typed = normalize(input);
  const hiddenOnly = answer.split(' ').filter((word) => !shown.includes(word)).join('');
  return typed === normalize(answer) || typed === normalize(hiddenOnly);
}
