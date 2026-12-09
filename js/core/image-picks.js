/**
 * Items the player pins into a run. They ride as a `~pick-<id>:<position>,...` suffix on the
 * normal mode id, so a shared link reproduces the same run without becoming a difficulty axis.
 * `position` is 1-based (a specific round) or 0 for "somewhere, at random".
 */
import { shuffleSeeded } from './seed.js';

const PICK_SUFFIX_RE = /~pick-(.+)$/;

export function splitPicks(mode) {
  const raw = String(mode ?? '');
  const match = raw.match(PICK_SUFFIX_RE);
  if (!match) return { core: raw, picks: [] };
  const picks = match[1]
    .split(',')
    .map((entry) => {
      const [id, position] = entry.split(':');
      return { id, position: Number(position) || 0 };
    })
    .filter((p) => p.id);
  return { core: raw.slice(0, match.index), picks };
}

export function encodePicks(core, picks) {
  if (!picks?.length) return core;
  return `${core}~pick-${picks.map((p) => `${p.id}:${p.position}`).join(',')}`;
}

/**
 * Places picked items into `total` round slots, honoring pinned round numbers. Unpicked slots
 * stay null; unknown ids, duplicates and picks that no longer fit are dropped.
 */
export function placePicks(rng, total, picks, items) {
  const byId = new Map(items.map((it) => [it.id, it]));
  const seenIds = new Set();
  const valid = (picks || []).filter((p) => byId.has(p.id) && !seenIds.has(p.id) && seenIds.add(p.id));

  const slots = new Array(total).fill(null);
  const floating = [];
  for (const p of valid) {
    const idx = p.position - 1;
    if (Number.isInteger(idx) && idx >= 0 && idx < total && !slots[idx]) slots[idx] = byId.get(p.id);
    else floating.push(p);
  }

  const openIndexes = shuffleSeeded(rng, slots.map((_, i) => i).filter((i) => !slots[i]));
  for (const p of floating) {
    if (openIndexes.length === 0) break;
    slots[openIndexes.shift()] = byId.get(p.id);
  }
  return slots;
}
