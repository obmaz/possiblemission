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

/** `[ ]` 표기를 줄 → 단어 → 글자로 풉니다. */
function parseAnswer(answer) {
  let hidden = false;
  return answer.split('\n').map((line) =>
    line.split(' ').map((word) => {
      const chars = [];
      for (const char of word) {
        if (char === '[') hidden = true;
        else if (char === ']') hidden = false;
        else chars.push({ char, hidden });
      }
      return chars;
    })
  );
}

const hiddenChars = (line) => line.flat().filter((c) => c.hidden).map((c) => c.char);

/** 표기 없는 정답 문장. */
export const plainAnswer = ({ answer }) => answer.replace(/[[\]]/g, '');

/** 가려진 글자 수(= 받을 수 있는 초성 힌트 수). */
export function hiddenCount({ answer }) {
  return parseAnswer(answer).flatMap(hiddenChars).length;
}

/**
 * 줄·단어별 칸 목록. 앞에서부터 `hints`개의 가려진 칸에는 초성이 들어갑니다.
 * @returns {{ text: string, state: 'shown' | 'answer' | 'hint' | 'blank' }[][][]}
 */
export function answerSlots({ answer }, hints = 0, revealed = false) {
  let left = hints;
  return parseAnswer(answer).map((line) =>
    line.map((word) =>
      word.map(({ char, hidden }) => {
        if (!hidden) return { text: char, state: 'shown' };
        if (revealed) return { text: char, state: 'answer' };
        if (left <= 0) return { text: '', state: 'blank' };
        left -= 1;
        return { text: initialOf(char), state: 'hint' };
      })
    )
  );
}

/**
 * 띄어쓰기·문장부호는 무시합니다. 빈칸 글자만, 빈칸이 있는 줄 전체, 문장 전체 중
 * 어느 것을 입력해도 정답입니다.
 */
export function isCorrectAnswer(item, input) {
  const lines = parseAnswer(item.answer);
  const quizLines = lines.filter((line) => hiddenChars(line).length > 0);
  const text = (chosen) => chosen.flat(2).map((c) => c.char).join('');
  const accepted = [lines.flatMap(hiddenChars).join(''), text(quizLines), text(lines)];
  return accepted.some((candidate) => normalize(candidate) === normalize(input));
}
