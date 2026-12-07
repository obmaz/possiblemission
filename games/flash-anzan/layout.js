/**
 * CUSTOM 라운드 구성: 라운드마다 번쩍이는 항목 수와, 커스텀 문제를 넣을 라운드·순서.
 * 공유 링크가 같은 판을 재현하도록 `~lay-<개수.개수>_<id>:<라운드>:<순서>,...`로 모드 id에 붙습니다.
 * 개수 0은 "숫자 개수" 설정을 따르고, 라운드·순서 0은 랜덤입니다.
 */
import { pickSeeded } from '../../js/core/seed.js';

export const ROUND_ITEM_COUNTS = Array.from({ length: 15 }, (_, i) => i + 1);

const LAYOUT_RE = /~lay-([\d.]*)_(.*)$/;

const emptyLayout = () => ({ counts: [], picks: [] });

export const hasLayout = (layout) => Boolean(layout?.picks.length || layout?.counts.some(Boolean));

export function splitLayout(mode) {
  const raw = String(mode ?? '');
  const match = raw.match(LAYOUT_RE);
  if (!match) return { core: raw, layout: emptyLayout() };
  const counts = match[1]
    .split('.')
    .map((n) => (ROUND_ITEM_COUNTS.includes(Number(n)) ? Number(n) : 0));
  const picks = match[2]
    .split(',')
    .filter(Boolean)
    .map((entry) => {
      const [id, round, order] = entry.split(':');
      return { id, round: Number(round) || 0, order: Number(order) || 0 };
    });
  return { core: raw.slice(0, match.index), layout: { counts, picks } };
}

export function encodeLayout(core, layout) {
  if (!hasLayout(layout)) return core;
  const counts = Array.from(layout.counts, (n) => n || 0).join('.');
  const picks = layout.picks.map((p) => `${p.id}:${p.round}:${p.order}`).join(',');
  return `${core}~lay-${counts}_${picks}`;
}

/**
 * 라운드별 칸 배열을 만듭니다. 커스텀 문제가 들어간 칸에는 그 문제, 숫자 칸에는 null.
 * 지정한 순서가 라운드 개수보다 뒤면 라운드를 늘려 지정을 지킵니다.
 */
export function placeQuestions(rng, settings, questions) {
  const { counts, picks } = settings.layout ?? emptyLayout();
  const byId = new Map(questions.map((q) => [q.id, q]));
  const seen = new Set();
  const valid = picks.filter((p) => byId.has(p.id) && !seen.has(p.id) && seen.add(p.id));

  const rounds = Array.from({ length: settings.problems }, (_, i) => {
    const mine = valid.filter((p) => p.round === i + 1);
    const size = Math.max(counts[i] || settings.count, mine.length, ...mine.map((p) => p.order));
    return new Array(size).fill(null);
  });

  // 지정이 구체적인 것부터 자리를 잡는다: 라운드+순서 → 라운드만 → 순서만 → 완전 랜덤.
  const rank = (p) => (p.round ? 0 : 2) + (p.order ? 0 : 1);
  for (const pick of [...valid].sort((a, b) => rank(a) - rank(b))) {
    const open = [];
    rounds.forEach((slots, r) => {
      if (pick.round && pick.round !== r + 1) return;
      slots.forEach((slot, i) => {
        if (!slot && (!pick.order || pick.order === i + 1)) open.push([r, i]);
      });
    });
    if (open.length === 0) continue;
    const [r, i] = pickSeeded(rng, open, 1)[0];
    rounds[r][i] = byId.get(pick.id);
  }
  return rounds;
}
