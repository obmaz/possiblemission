/**
 * The only file to edit when adding a mini-game: list its folder name here.
 * The lobby shows cards in this order.
 *
 * Each `games/<id>/` folder is self-contained and must provide:
 * - `manifest.js` default export: lobby metadata + `modeLabel(modeId)` (see js/shell/registry.js)
 * - `index.js`    `export function mount(container, ctx)` -> `{ unmount(), idle? }`; `unmount` removes
 *                 listeners and timers (the host empties the stage); `idle: true` marks a chooser screen
 * - `style.css`   styles scoped under `.game-<id>` plus its lobby card artwork
 * - `index.html`  standalone play page for this game alone (`js/standalone.js`)
 */
export const GAME_IDS = [
  'flash-anzan',
  'pixel-reveal',
  'photo-quiz',
  'flash-count',
  'hide-seek',
  'spot-difference',
  'dobble',
  'memory-match',
  'color-trap',
];
