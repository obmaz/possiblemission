/**
 * Entry for a game's own page (`games/<id>/index.html`): runs that one game without the lobby.
 * URL: `?seed=ROOM-1&mode=<mode id>` (both optional). Leaving the game returns to the arcade lobby.
 */
import { initFullscreen } from './shell/screen-mode.js';
import { importGameManifest, resolveMode } from './shell/registry.js?v=5';
import { createRunner } from './shell/runner.js?v=5';
import { getSeed, setSeed } from './shell/room.js';

const id = document.body.dataset.game;
const { default: manifest } = await importGameManifest(id);
const game = { ...manifest, id };

const params = new URLSearchParams(window.location.search);
setSeed(params.get('seed') || undefined);
initFullscreen();
const lobbyUrl = new URL('../../', window.location.href);
lobbyUrl.searchParams.set('seed', getSeed());
document.querySelector('.game-hud a').href = lobbyUrl.href;

function syncUrl(mode) {
  const url = new URL(window.location.href);
  url.searchParams.set('seed', getSeed());
  url.searchParams.set('mode', mode);
  try {
    window.history.replaceState(null, '', url);
  } catch {
    // Some embedded pages can play the game but cannot update their address bar.
  }
}

function launch(requestedMode) {
  const { id: mode } = resolveMode(game, requestedMode);
  syncUrl(mode);
  return runner.launch(game, mode, getSeed());
}

const runner = createRunner({
  view: document.getElementById('game-view'),
  stage: document.getElementById('game-stage'),
  hooks: {
    onRelaunch: (_gameId, mode) => launch(mode),
    onExit: () => {
      window.location.href = lobbyUrl.href;
    },
  },
});

launch(params.get('mode') || game.defaultMode);
