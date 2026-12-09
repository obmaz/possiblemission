import { encodePicks, splitPicks } from './image-picks.js';
import { closeModal, openModal } from './ui.js';

/** Add a thumbnail picker and round positions to the shared setup details. */
export function mountImagePicker(ctx, setup, {
  items,
  prefKey,
  capacity,
  roundCount = capacity,
  categoryLabels = {},
  title = '정답으로 꼭 넣을 이미지',
  restoreFrom = ctx.previousMode ?? ctx.storage.getPref(prefKey, ''),
}) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const seen = new Set();
  let picks = splitPicks(restoreFrom).picks.filter(({ id }) => byId.has(id) && !seen.has(id) && seen.add(id));
  let modalOpen = false;

  const pickerEl = document.createElement('div');
  pickerEl.className = 'setup-extra';
  pickerEl.innerHTML = `
    <div class="image-pick__head">
      <span class="setup-field__label">${title}</span>
      <span class="image-pick__count" data-image-pick-count></span>
    </div>
    <button type="button" class="setup-stepper__btn image-pick__open" data-image-pick-open>+ 이미지 선택</button>
    <ul class="setup-list" data-image-pick-list></ul>
  `;
  setup.optionsEl.appendChild(pickerEl);

  const listEl = pickerEl.querySelector('[data-image-pick-list]');
  const countEl = pickerEl.querySelector('[data-image-pick-count]');
  const pickCountText = () => `${picks.length} / ${capacity()}개 지정됨`;

  function positionOptionsHtml(selected) {
    const options = ['<option value="0">랜덤</option>'];
    for (let n = 1; n <= roundCount(picks.length); n += 1) options.push(`<option value="${n}"${selected === n ? ' selected' : ''}>${n}번째</option>`);
    return options.join('');
  }

  // Rebuilds the grid's checked state in place, so toggling inside the modal doesn't reopen it.
  function syncGridChecks(gridEl) {
    const pickedIds = new Set(picks.map((p) => p.id));
    const isFull = picks.length >= capacity();
    for (const card of gridEl.querySelectorAll('[data-pick-card]')) {
      const checked = pickedIds.has(card.dataset.pickCard);
      card.setAttribute('aria-pressed', String(checked));
      card.disabled = !checked && isFull;
    }
  }

  function openPickerModal() {
    const grid = document.createElement('div');
    grid.className = 'image-pick-modal';
    const countLine = document.createElement('p');
    countLine.className = 'image-pick-modal__count';
    grid.appendChild(countLine);
    const groups = new Map();
    for (const item of items) {
      if (!groups.has(item.category)) groups.set(item.category, []);
      groups.get(item.category).push(item);
    }
    grid.insertAdjacentHTML('beforeend', [...groups.entries()]
      .map(
        ([cat, items]) => `
      <section class="image-pick-modal__group">
        ${cat ? `<h3 class="image-pick-modal__group-title">${categoryLabels[cat] || cat}</h3>` : ''}
        <div class="image-pick-modal__grid">
          ${items
            .map(
              (it) => `
            <button type="button" class="image-pick-card" data-pick-card="${it.id}" aria-pressed="false">
              <img class="image-pick-card__thumb" src="${it.src}" alt="" loading="lazy" decoding="async" />
              <span class="image-pick-card__label">${it.label}</span>
              <span class="image-pick-card__check" aria-hidden="true">✓</span>
            </button>`
            )
            .join('')}
        </div>
      </section>`
      )
      .join(''));
    const refresh = () => {
      syncGridChecks(grid);
      countLine.textContent = pickCountText();
    };
    refresh();

    grid.addEventListener('click', (e) => {
      const card = e.target.closest('[data-pick-card]');
      if (!card || card.disabled) return;
      const id = card.dataset.pickCard;
      const already = picks.some((p) => p.id === id);
      picks = already ? picks.filter((p) => p.id !== id) : [...picks, { id, position: 0 }];
      ctx.audio.playClick();
      setup.markCustom();
      refresh();
    });

    openModal({
      title: `${title} 선택`,
      contentEl: grid,
      className: 'image-pick-modal-dialog',
      onClose: () => { modalOpen = false; },
    });
    modalOpen = true;
  }

  function render() {
    for (const p of picks) if (p.position > roundCount(picks.length)) p.position = 0;

    listEl.innerHTML = picks
      .map((p) => {
        const item = byId.get(p.id);
        return `
          <li class="setup-list__item" data-pick-id="${item.id}">
            <span class="setup-list__label image-pick__label">${item.label}</span>
            <select class="setup-select" data-image-pick-pos data-pick-id="${item.id}" aria-label="${item.label} 등장 순서">${positionOptionsHtml(p.position)}</select>
            <button type="button" class="image-pick__remove" data-image-pick-remove data-pick-id="${item.id}" aria-label="${item.label} 제거">✕</button>
          </li>`;
      })
      .join('');

    countEl.textContent = pickCountText();
    ctx.storage.setPref(prefKey, encodePicks('', picks));
  }

  const onPickClick = (e) => {
    if (e.target.closest('[data-image-pick-open]')) {
      ctx.audio.playClick();
      openPickerModal();
      return;
    }
    const removeBtn = e.target.closest('[data-image-pick-remove]');
    if (removeBtn) {
      picks = picks.filter((p) => p.id !== removeBtn.dataset.pickId);
      ctx.audio.playClick();
      setup.markCustom();
    }
  };
  const onPickChange = (e) => {
    const posSelect = e.target.closest('[data-image-pick-pos]');
    if (!posSelect) return;
    const mine = picks.find((p) => p.id === posSelect.dataset.pickId);
    if (!mine) return;
    const newPos = Number(posSelect.value);
    // Two picks can't share a round: swap positions with whoever already holds it.
    if (newPos !== 0) {
      const clash = picks.find((p) => p !== mine && p.position === newPos);
      if (clash) clash.position = mine.position;
    }
    mine.position = newPos;
    setup.markCustom();
  };
  pickerEl.addEventListener('click', onPickClick);
  pickerEl.addEventListener('change', onPickChange);

  return {
    count: () => picks.length,
    modeId: (mode) => encodePicks(mode, picks),
    render,
    setVisible(visible) {
      pickerEl.hidden = !visible;
    },
    unmount() {
      pickerEl.removeEventListener('click', onPickClick);
      pickerEl.removeEventListener('change', onPickChange);
      if (modalOpen) closeModal(true);
    },
  };
}
