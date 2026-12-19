/**
 * POSSIBLE MISSION — app bootstrap.
 * Wires the lobby, the game runner and the shared game chrome, and keeps the address bar
 * (`?seed=&game=&mode=`) and the browser Back button in sync with what is on screen.
 */
import * as ui from './core/ui.js';
import { createGameView } from './shell/game-view.js';
import { initFullscreen } from './shell/screen-mode.js';
import { createLobby } from './shell/lobby.js?v=6';
import { getGame, loadGames, resolveMode } from './shell/registry.js?v=7';
import { getSeed, onSeedChange, setSeed } from './shell/room.js';
import { createRunner } from './shell/runner.js?v=7';
import { syncMuteButtons, toggleMute } from './shell/sound.js';

const lobbyView = document.getElementById('lobby-view');
const gameView = document.getElementById('game-view');

/** The game currently on screen (null in the lobby). */
let current = null;
let ignoreNextPopState = false;

/* === URL & history === */

/**
 * Mirrors the screen into the address bar. `push` adds a history entry (lobby → game) so the
 * browser Back button returns to the lobby instead of leaving the site.
 */
function syncUrl({ game, mode, push = false, pinSeed = false } = {}) {
  try {
    const url = new URL(window.location.href);
    // Keep a fresh lobby URL date-free so reloading tomorrow picks the new daily seed.
    if (game || pinSeed || url.searchParams.has('seed')) url.searchParams.set('seed', getSeed());
    if (game) {
      url.searchParams.set('game', game);
      url.searchParams.set('mode', mode);
    } else {
      url.searchParams.delete('game');
      url.searchParams.delete('mode');
    }
    const next = `${url.pathname}${url.search}${url.hash}`;
    const pushedByApp = Boolean(game && (push || window.history.state?.pushedByApp));
    window.history[push ? 'pushState' : 'replaceState']({ pushedByApp }, '', next);
  } catch {
    // Sandboxed frames can forbid the History API
  }
}

function handlePopState() {
  if (ignoreNextPopState) {
    ignoreNextPopState = false;
    syncUrl();
    lobbyView.hidden = false;
    return;
  }
  if (current) {
    exitToLobby({ fromHistory: true });
    return;
  }
  const params = new URLSearchParams(window.location.search);
  setSeed(params.get('seed') || getSeed());
  // Forward navigation to a finished session keeps the lobby and its URL in sync.
  if (params.has('game')) syncUrl();
}

/* === Shell === */

const runner = createRunner({
  view: gameView,
  stage: document.getElementById('game-stage'),
  hooks: {
    onEnter: (entry) => {
      view.enter({ title: getGame(entry.id).title, modeLabel: entry.modeLabel, seed: getSeed() });
    },
    onMounted: (entry) => {
      if (!entry.idle) view.showPause();
    },
    onPauseChange: (paused) => view.setPaused(paused),
    onFinish: () => view.hidePause(),
    onRelaunch: (gameId, mode) => launchGame(getGame(gameId), mode),
    onExit: () => exitToLobby(),
  },
});

const view = createGameView({
  view: gameView,
  runner,
  onExit: () => exitToLobby(),
  onRestart: () => {
    if (!current) return;
    ui.showToast(`#${getSeed()} 시드로 미션을 다시 시작합니다!`, 'info', 1600);
    launchGame(current.game, current.mode);
  },
  onToggleMute: toggleMute,
});

async function launchGame(game, requestedMode, push = !current) {
  if (!game) {
    ui.showToast('존재하지 않는 게임입니다.', 'error');
    return;
  }
  const { id: mode } = resolveMode(game, requestedMode);
  // Retrying / switching difficulty reuses the history entry; entering from the lobby pushes one
  syncUrl({ game: game.id, mode, push });
  current = { game, mode };
  lobbyView.hidden = true;
  await runner.launch(game, mode, getSeed());
}

function exitToLobby({ fromHistory = false } = {}) {
  ui.closeModal(true);
  runner.unmount();
  view.leave();
  current = null;

  // Walk back over the entry pushed at game start so Back never skips the lobby
  if (!fromHistory && window.history.state?.pushedByApp) {
    ignoreNextPopState = true;
    window.history.back();
  } else {
    syncUrl();
    lobbyView.hidden = false;
  }
}

/* === Bootstrap === */

async function init() {
  const params = new URLSearchParams(window.location.search);
  setSeed(params.get('seed') || undefined);
  initFullscreen();

  const games = await loadGames();
  createLobby({
    mounts: {
      hero: document.getElementById('hero-banner'),
      grid: document.getElementById('game-grid'),
    },
    games,
    onLaunch: (game) => launchGame(game, game.defaultMode),
  });
  syncMuteButtons();

  onSeedChange(() => {
    if (!current) syncUrl({ pinSeed: true });
  });
  window.addEventListener('popstate', handlePopState);

  // A fresh deep link needs a lobby entry underneath it. Reload reuses that history pair.
  const linked = getGame(params.get('game'));
  const reuseEntry = linked && window.history.state?.pushedByApp;
  if (!reuseEntry) syncUrl();
  if (linked) launchGame(linked, params.get('mode') || linked.defaultMode, !reuseEntry);
}

init();
