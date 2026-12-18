/** Lobby screen: hero banner, room seed and the game cards built from the registry. */
import * as audio from '../core/audio.js';
import * as storage from '../core/storage.js';
import { escapeHtml } from '../core/dom.js';
import { syncFullscreenButtons } from './screen-mode.js';
import { openBannerTitleModal, openMcGuideModal, openQrModal, openSeedModal, openServerSettingsModal } from './host-modals.js?v=6';
import { getSeed, onSeedChange } from './room.js';
import { SERVER_SETTINGS_AVAILABLE } from '../core/server-settings.js?v=6';
import { ICON_SOUND_ON, syncMuteButtons, toggleMute } from './sound.js';

const DEFAULT_HERO_TITLE = { lead: '미니게임으로', accent: '스트레스 해소!' };
const PREF_HERO_TITLE_CUSTOM = 'hero_title_custom';
const PREF_HERO_TITLE_LEAD = 'hero_title_lead';
const PREF_HERO_TITLE_ACCENT = 'hero_title_accent';

function getHeroTitle() {
  if (storage.getPref(PREF_HERO_TITLE_CUSTOM, '') !== '1') return { ...DEFAULT_HERO_TITLE };
  const lead = storage.getPref(PREF_HERO_TITLE_LEAD, '').trim().slice(0, 24);
  const accent = storage.getPref(PREF_HERO_TITLE_ACCENT, '').trim().slice(0, 24);
  if (!lead && !accent) return { ...DEFAULT_HERO_TITLE };
  return { lead, accent };
}

function saveHeroTitle(lead, accent) {
  const cleanLead = String(lead ?? '').trim().slice(0, 24);
  const cleanAccent = String(accent ?? '').trim().slice(0, 24);
  if (!cleanLead && !cleanAccent) {
    resetHeroTitle();
    return;
  }
  storage.setPref(PREF_HERO_TITLE_CUSTOM, '1');
  storage.setPref(PREF_HERO_TITLE_LEAD, cleanLead);
  storage.setPref(PREF_HERO_TITLE_ACCENT, cleanAccent);
}

function resetHeroTitle() {
  storage.setPref(PREF_HERO_TITLE_CUSTOM, '0');
  storage.setPref(PREF_HERO_TITLE_LEAD, '');
  storage.setPref(PREF_HERO_TITLE_ACCENT, '');
}

function renderHeroTitleHtml({ lead, accent }) {
  if (lead && accent) {
    return `${escapeHtml(lead)} <span class="hero-banner__title-accent">${escapeHtml(accent)}</span>`;
  }
  if (lead) return escapeHtml(lead);
  return `<span class="hero-banner__title-accent">${escapeHtml(accent)}</span>`;
}

const ICON_SETTINGS = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`;
const ICON_PLAYER_SOLO = `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="7.5" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0z"/></svg>`;
const ICON_PLAYER_GROUP = `<svg width="21" height="15" viewBox="0 0 28 24" fill="currentColor" aria-hidden="true"><circle cx="6.5" cy="9.5" r="2.9" opacity="0.72"/><path d="M1.5 20.5a5 5 0 0 1 10 0z" opacity="0.72"/><circle cx="21.5" cy="9.5" r="2.9" opacity="0.72"/><path d="M16.5 20.5a5 5 0 0 1 10 0z" opacity="0.72"/><circle cx="14" cy="7.5" r="3.6"/><path d="M7.2 21a6.8 6.8 0 0 1 13.6 0z"/></svg>`;

function renderPlayerIcons(players) {
  const solo = players === 'solo' || players === 'both';
  const group = players === 'party' || players === 'both';
  const label = solo && group ? '1인 및 다같이 플레이 가능' : group ? '다같이 플레이 가능' : '1인 플레이';
  return `
    <span class="game-card__players" aria-label="${label}">
      ${solo ? `<span class="game-card__player-chip" data-player-icon="solo" title="1인 플레이 가능">${ICON_PLAYER_SOLO}</span>` : ''}
      ${group ? `<span class="game-card__player-chip" data-player-icon="group" title="다같이(한 화면) 플레이 가능">${ICON_PLAYER_GROUP}</span>` : ''}
    </span>`;
}

function renderHero(root) {
  root.innerHTML = `
    <div class="hero-banner__media" aria-hidden="true">
      <img class="hero-banner__bg" src="./assets/hero-village.webp" alt="" />
      <img class="hero-banner__bg hero-banner__night" src="./assets/hero-sleigh.webp" alt="" />
    </div>
    <div class="hero-banner__brand">
      <img class="hero-banner__logo" src="./assets/brand-logo.svg" alt="Possible Mission" />
    </div>
    <div class="hero-banner__tools">
      <button class="hero-icon-btn" type="button" data-fullscreen-toggle></button>
      <button class="hero-icon-btn" type="button" data-mute-toggle id="lobby-mute-btn">${ICON_SOUND_ON}</button>
      <details class="workshop-more">
        <summary class="hero-icon-btn" aria-label="진행자 도구" title="진행자 도구">${ICON_SETTINGS}</summary>
        <div class="workshop-more__panel">
          <div class="workshop-more__tools">
            <button class="workshop-tool-btn" type="button" data-open="qr">📱 QR 코드</button>
            <button class="workshop-tool-btn workshop-tool-btn--mc" type="button" data-open="mc">🎙️ MC 가이드</button>
            <button class="workshop-tool-btn" type="button" data-open="banner-title">✏️ 배너 타이틀</button>
            <button class="workshop-tool-btn" type="button" data-open="settings-load">☁️ 설정 불러오기</button>
            <button class="workshop-tool-btn" type="button" data-open="settings-save">☁️ 설정 저장하기</button>
          </div>
        </div>
      </details>
    </div>
    <div class="hero-banner__content">
      <h1 class="hero-banner__title">${renderHeroTitleHtml(getHeroTitle())}</h1>
      <p class="hero-banner__desc">
        로그인 없이 <strong>1분 컷</strong>. 같은 <strong>룸 시드</strong>와 게임 설정을 고르면 모두 똑같은 문제로 겨룹니다.
      </p>
      <div class="hero-banner__actions">
        <button id="hero-random-play-btn" class="btn-neon-primary" type="button">⚡ 랜덤 미션 바로 시작</button>
        <div class="hero-banner__library">
          <button id="hero-games-toggle" class="btn-neon-ghost" type="button" aria-controls="game-grid" aria-pressed="false">모든 게임 보기</button>
          <button id="hero-seed-btn" class="hero-banner__seed" type="button" aria-haspopup="dialog">시드 <strong></strong></button>
        </div>
      </div>
    </div>
  `;
}

function renderCard(game) {
  const card = document.createElement('article');
  card.className = `game-card game-card--${game.accent}`;
  card.dataset.gameId = game.id;
  card.innerHTML = `
    <div class="game-card__media">
      ${game.cardArt}
      <div class="game-card__media-scrim" aria-hidden="true"></div>
      <div class="game-card__badges">
        <div class="game-card__badges-left">
          <span class="game-card__tag">${escapeHtml(game.tag)}</span>
          ${renderPlayerIcons(game.players)}
        </div>
        <span class="game-card__time">⏱ ${escapeHtml(game.timeHint)}</span>
      </div>
    </div>
    <div class="game-card__body">
      <div class="game-card__pb-bar">
        <h2 class="game-card__title">${escapeHtml(game.title)}</h2>
        <span class="game-card__summary">${escapeHtml(game.summary)}</span>
      </div>
      <button type="button" class="game-card__play" data-launch-game>
        <span>시작하기</span><span aria-hidden="true">→</span>
      </button>
    </div>
  `;
  return card;
}

/**
 * Builds the lobby inside its hero and game grid.
 * @param {object} opts
 * @param {{ hero: HTMLElement, grid: HTMLElement }} opts.mounts
 * @param {object[]} opts.games  registry manifests
 * @param {(game: object) => void} opts.onLaunch  start a game (its default mode)
 */
export function createLobby({ mounts, games, onLaunch }) {
  renderHero(mounts.hero);
  mounts.grid.replaceChildren(...games.map(renderCard));
  let showAll = false;
  const visibleGames = () => games.filter((game) => showAll || game.popular !== false);
  const toggle = mounts.hero.querySelector('#hero-games-toggle');
  function syncGameList() {
    mounts.grid.querySelectorAll('[data-game-id]').forEach((card) => {
      card.hidden = !showAll && games.find((game) => game.id === card.dataset.gameId).popular === false;
    });
    mounts.grid.setAttribute('aria-label', showAll ? '모든 게임' : '인기 게임');
    toggle.textContent = showAll ? '인기 게임 보기' : '모든 게임 보기';
    toggle.setAttribute('aria-pressed', String(showAll));
  }
  toggle.addEventListener('click', () => {
    audio.playClick();
    showAll = !showAll;
    syncGameList();
  });
  syncGameList();
  syncMuteButtons();
  syncFullscreenButtons();

  const seedButton = mounts.hero.querySelector('#hero-seed-btn');
  const seedValue = seedButton.querySelector('strong');
  seedValue.textContent = getSeed();
  onSeedChange((seed) => { seedValue.textContent = seed; });
  seedButton.addEventListener('click', () => {
    audio.playClick();
    openSeedModal();
  });

  /* --- hero actions --- */
  mounts.hero.querySelector('#hero-random-play-btn').addEventListener('click', () => {
    audio.playClick();
    const pool = visibleGames();
    onLaunch(pool[Math.floor(Math.random() * pool.length)]);
  });
  mounts.hero.querySelector('[data-open="qr"]').addEventListener('click', () => {
    audio.playClick();
    openQrModal(getSeed());
  });
  mounts.hero.querySelector('[data-open="mc"]').addEventListener('click', () => {
    audio.playClick();
    openMcGuideModal();
  });
  mounts.hero.querySelector('[data-open="banner-title"]').addEventListener('click', () => {
    audio.playClick();
    const syncTitle = () => {
      mounts.hero.querySelector('.hero-banner__title').innerHTML = renderHeroTitleHtml(getHeroTitle());
    };
    mounts.hero.querySelector('.workshop-more').open = false;
    openBannerTitleModal({
      current: getHeroTitle(),
      defaults: DEFAULT_HERO_TITLE,
      onSave: (lead, accent) => {
        saveHeroTitle(lead, accent);
        syncTitle();
      },
      onReset: () => {
        resetHeroTitle();
        syncTitle();
      },
    });
  });
  for (const mode of ['load', 'save']) {
    const button = mounts.hero.querySelector(`[data-open="settings-${mode}"]`);
    if (!SERVER_SETTINGS_AVAILABLE) {
      button.disabled = true;
      button.title = '이 주소에서는 서버 설정을 사용할 수 없습니다 (Firebase 주소에서 사용)';
    }
    button.addEventListener('click', () => {
      audio.playClick();
      mounts.hero.querySelector('.workshop-more').open = false;
      openServerSettingsModal(mode);
    });
  }
  mounts.hero.querySelector('#lobby-mute-btn').addEventListener('click', toggleMute);

  /* --- game cards --- */
  mounts.grid.addEventListener('click', (e) => {
    const card = e.target.closest('.game-card');
    if (!card || !e.target.closest('[data-launch-game]')) return;
    audio.playClick();
    onLaunch(games.find((g) => g.id === card.dataset.gameId));
  });

  // Host-tools popover: close on outside click or Escape
  const tools = mounts.hero.querySelector('.workshop-more');
  document.addEventListener('click', (e) => {
    if (tools.open && !tools.contains(e.target)) tools.open = false;
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') tools.open = false;
  });
}
