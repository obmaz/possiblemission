/** Facilitator popups opened from the lobby: the invite QR and the MC guide. */
import * as audio from '../core/audio.js';
import * as ui from '../core/ui.js';
import { escapeHtml } from '../core/dom.js';
import { dateSeed, getSeedHistory } from '../core/storage.js';
import { getSeed, randomSeed, setSeed } from './room.js';
import { renderQrCode } from '../core/qr.js';
import { loadServerSettings, saveServerSettings } from '../core/server-settings.js?v=6';

export function openSeedModal() {
  const form = document.createElement('form');
  const today = dateSeed();
  const presets = [today, 'MISSION-1', 'ROUND-1', 'ROUND-2', 'ROUND-3', 'ROUND-4', 'ROUND-5'];
  const recent = getSeedHistory().filter((seed) => !presets.includes(seed)).slice(0, 3);
  form.className = 'seed-form';
  form.innerHTML = `
    <label class="workshop-field__label" for="seed-input">룸 시드</label>
    <div class="seed-input-wrap">
      <input id="seed-input" class="arcade-input arcade-input--mono" maxlength="16" autocomplete="off" spellcheck="false" />
      <button type="submit" class="btn-neon-primary">적용</button>
    </div>
    <div class="seed-chips" role="group" aria-label="빠른 시드">
      ${[...presets, ...recent].map((seed) => `<button type="button" class="seed-chip" data-seed="${escapeHtml(seed)}">${seed === today ? '오늘' : escapeHtml(seed)}</button>`).join('')}
      <button type="button" class="seed-chip" data-seed-random>랜덤</button>
    </div>`;
  const input = form.querySelector('input');
  function syncChips() {
    for (const chip of form.querySelectorAll('[data-seed]')) {
      chip.setAttribute('aria-pressed', String(chip.dataset.seed === input.value.trim().toUpperCase()));
    }
  }
  input.value = getSeed();
  syncChips();
  input.addEventListener('input', syncChips);
  form.addEventListener('click', (event) => {
    const chip = event.target.closest('[data-seed], [data-seed-random]');
    if (!chip) return;
    input.value = chip.dataset.seed ?? randomSeed();
    syncChips();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    audio.playClick();
    setSeed(input.value);
    ui.closeModal();
  });
  ui.openModal({ title: '시드 설정', contentEl: form, initialFocus: input });
  input.select();
}

export function openQrModal(seed) {
  const shareUrl = ui.buildShareUrl(seed);
  const wrap = document.createElement('div');
  wrap.className = 'qr-card';
  wrap.innerHTML = `
    <p class="qr-card__lead">
      참가자 스마트폰 카메라로 아래 QR을 스캔하면<br />
      룸 시드 <strong>#${escapeHtml(seed)}</strong> 상태로 즉시 입장합니다!
    </p>
    <div class="qr-frame"><canvas id="qr-invite-canvas" aria-label="룸 시드 초대 QR 코드"></canvas></div>
    <div class="qr-url-box">${escapeHtml(shareUrl)}</div>
    <button type="button" class="btn-neon-primary qr-card__copy" data-copy>🔗 초대 링크 복사하기</button>
  `;

  ui.openModal({ title: `시드 #${seed} 초대 QR`, subtitle: 'INSTANT WORKSHOP JOIN', contentEl: wrap });

  const canvas = wrap.querySelector('canvas');
  try {
    renderQrCode(canvas, shareUrl, { size: 220, fg: '#070914', bg: '#ffffff' });
  } catch {
    canvas.replaceWith(document.createTextNode('URL이 너무 길어 QR을 생성할 수 없습니다.'));
  }

  wrap.querySelector('[data-copy]').addEventListener('click', async () => {
    audio.playClick();
    const ok = await ui.copyToClipboard(shareUrl);
    ui.showToast(ok ? '초대 링크를 복사했습니다!' : '복사에 실패했습니다.', ok ? 'success' : 'warn');
  });
}

const MC_STEPS = [
  {
    title: "모든 참가자에게 동일한 '룸 시드' 공유 (5~100명 동시)",
    desc: '로비의 <strong>진행자 도구 → QR 코드</strong>를 화면에 띄우거나 <strong>초대 링크 복사하기</strong>로 공유하세요. 이 링크로 입장하면 참가자들의 룸 시드가 같아집니다.',
  },
  {
    title: 'MC의 "3, 2, 1, 출격!" 카운트다운에 맞춰 동시 플레이',
    desc: '참가자들은 지정된 게임의 <strong>시작하기</strong>를 누릅니다. 같은 문제를 받으려면 플레이 방식, 난이도와 세부 설정을 맞추세요. 진행자의 신호에 맞춰 시작합니다.',
  },
  {
    title: '결과 화면의 점수로 순위 발표!',
    desc: '게임이 끝나면 각자 화면에 <strong>점수</strong>가 크게 표시됩니다. MC가 점수를 확인해 순위를 발표하세요.',
  },
];

export function openMcGuideModal() {
  const wrap = document.createElement('div');
  wrap.className = 'mc-steps';
  wrap.innerHTML = MC_STEPS.map(
    (step, i) => `
    <div class="mc-step">
      <div class="mc-step__num">${i + 1}</div>
      <div>
        <div class="mc-step__title">${step.title}</div>
        <div class="mc-step__desc">${step.desc}</div>
      </div>
    </div>`
  ).join('');

  ui.openModal({ title: 'MC 워크샵 진행 가이드', subtitle: 'ZERO-BACKEND 100-PLAYER SYNC', contentEl: wrap });
}

export function openBannerTitleModal({ current, defaults, onSave, onReset }) {
  const form = document.createElement('form');
  form.style.cssText = 'display: flex; flex-direction: column; gap: 14px;';
  form.innerHTML = `
    <p style="margin: 0; color: var(--text-secondary); font-size: 0.9rem;">
      로비 상단 배너의 큰 제목을 원하는 문구로 바꿀 수 있습니다. 한 칸만 입력해도 됩니다.
    </p>
    <label class="workshop-field">
      <span class="workshop-field__label">기본 문구</span>
      <input
        id="banner-title-lead-input"
        class="arcade-input"
        type="text"
        maxlength="24"
        placeholder="${escapeHtml(defaults.lead)}"
        value="${escapeHtml(current.lead)}"
      />
    </label>
    <label class="workshop-field">
      <span class="workshop-field__label">강조 문구 (컬러 포인트)</span>
      <input
        id="banner-title-accent-input"
        class="arcade-input"
        type="text"
        maxlength="24"
        placeholder="${escapeHtml(defaults.accent)}"
        value="${escapeHtml(current.accent)}"
      />
    </label>
    <div style="display: flex; gap: 10px; justify-content: flex-end; margin-top: 4px;">
      <button id="banner-title-reset-btn" class="workshop-tool-btn" type="button">기본값 복원</button>
      <button class="btn-neon-primary" type="submit">저장하기</button>
    </div>
  `;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    audio.playClick();
    const lead = form.querySelector('#banner-title-lead-input')?.value ?? '';
    const accent = form.querySelector('#banner-title-accent-input')?.value ?? '';
    onSave(lead, accent);
    ui.closeModal(true);
    ui.showToast('배너 타이틀을 저장했습니다.', 'success', 1600);
  });

  form.querySelector('#banner-title-reset-btn')?.addEventListener('click', () => {
    audio.playClick();
    onReset();
    ui.closeModal(true);
    ui.showToast('기본 배너 타이틀로 복원했습니다.', 'info', 1600);
  });

  ui.openModal({
    title: '배너 타이틀 설정',
    subtitle: 'HERO BANNER TITLE',
    contentEl: form,
    initialFocus: form.querySelector('#banner-title-lead-input'),
  });
}

/** 서버 설정 저장(비밀번호 필요) / 불러오기. 불러오면 새 설정이 적용되도록 페이지를 새로 고칩니다. */
export function openServerSettingsModal(mode) {
  const saving = mode === 'save';
  const form = document.createElement('form');
  form.style.cssText = 'display: flex; flex-direction: column; gap: 14px;';
  form.innerHTML = `
    <p style="margin: 0; color: var(--text-secondary); font-size: 0.9rem;">
      ${saving ? '이 기기의 모든 게임 설정을 <b>현재 상태 그대로</b> 서버에 저장합니다. 서버의 기존 설정은 덮어씌워집니다.'
        : '서버에 저장된 설정으로 <b>이 기기의 설정을 교체</b>합니다. 적용을 위해 화면이 새로 고쳐집니다.'}
    </p>
    ${saving ? '<label class="workshop-field"><span class="workshop-field__label">비밀번호</span><input class="arcade-input" type="password" inputmode="numeric" autocomplete="off" required /></label>' : ''}
    <div style="display: flex; gap: 10px; justify-content: flex-end;">
      <button class="btn-neon-primary" type="submit">${saving ? '설정 저장하기' : '설정 불러오기'}</button>
    </div>`;
  const input = form.querySelector('input');
  const submit = form.querySelector('button[type="submit"]');
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    audio.playClick();
    submit.disabled = true;
    try {
      if (saving) await saveServerSettings(input.value.trim());
      else await loadServerSettings();
    } catch (error) {
      submit.disabled = false;
      ui.showToast(error.message, 'error');
      return;
    }
    ui.closeModal(true);
    if (saving) {
      ui.showToast('서버에 설정을 저장했습니다.', 'success', 1800);
    } else {
      window.location.reload();
    }
  });
  ui.openModal({
    title: saving ? '설정 저장하기' : '설정 불러오기',
    subtitle: 'SERVER SETTINGS',
    contentEl: form,
    initialFocus: input ?? submit,
  });
}
