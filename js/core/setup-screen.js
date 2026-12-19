/**
 * Shared difficulty/setup screen: solo-party switch (optional), preset cards plus a CUSTOM card,
 * stepper fields, a summary line and a start button. Each game passes its own presets/fields and
 * mode-id codec. Every choice is saved in the browser and restored on the next visit.
 * CUSTOM starts with the default preset's values; changing any detail setting selects it.
 * Games with the switch open in party mode until the player chooses otherwise.
 */
const CUSTOM_ID = 'custom';
const CUSTOM_PRESET = { id: CUSTOM_ID, label: 'CUSTOM', ko: '커스텀' };

function readState(storage, key) {
  try {
    return JSON.parse(storage.getPref(key, '')) ?? {};
  } catch {
    return {};
  }
}

const PLAY_MODES = [
  { id: 0, label: '혼자 (선택지)', desc: '버튼이나 키보드로 직접 정답 선택' },
  { id: 1, label: '다같이 (한 화면)', desc: '한 화면을 보며 먼저 외치는 사람 승리' },
];

const formatValue = (field, value) =>
  field.valueLabels ? field.valueLabels[field.options.indexOf(value)] : `${value}${field.unit}`;

/**
 * @param {HTMLElement} container
 * @param {object} ctx  game context
 * @param {object} cfg
 * @param {string} cfg.gameId          folder id; the root gets `game-<gameId>`
 * @param {string} cfg.title
 * @param {string} cfg.intro           HTML for the one-line intro (use <b> for highlights)
 * @param {object[]} cfg.fields        `{ key, label, unit, options, valueLabels? }`
 * @param {object[]} cfg.presets       `{ id, label, ko, ...field values }`
 * @param {string} cfg.defaultPreset   difficulty before the player has chosen one
 * @param {(p: object, values: object) => string} cfg.presetMeta  text under a preset name
 * @param {(values: object, isCustom: boolean) => string} cfg.describe  summary shown below the fields
 * @param {(mode: string) => object | null} cfg.parseMode
 * @param {(values: object, isCustom: boolean) => string} cfg.modeId
 * @param {(values: object, isCustom: boolean) => string | null} [cfg.startError]  explain incompatible choices before launching
 * @param {string} cfg.prefKey         prefix of the storage key for the saved choices
 * @param {boolean | { label?: string, desc?: string, partyLabel?: string, partyDesc?: string }} [cfg.playSwitch]
 *        show the play-mode switch, optionally overriding either mode's label and description
 * @param {(values: object) => object} [cfg.normalize]  fix up values after every change
 * @param {(field: object, step: number, values: object) => boolean} [cfg.canStep]  extra veto per step
 * @param {(field: object, values: object, isCustom: boolean) => string | null} [cfg.disabledText]  text when a field is inactive
 * @param {(values: object, isCustom: boolean) => void} [cfg.onChange]  called after every render with the live values
 * @returns {{ idle: true, optionsEl: HTMLElement, markCustom: (overrides?: object) => void, refresh: () => void, unmount: () => void }}
 *          `optionsEl` is the "세부 설정" `<details>` panel, exposed so a game can append its own
 *          extra controls into it without reaching into this module's internal markup. Such a
 *          control calls `markCustom()` after the player changes it.
 */
export function mountSetupScreen(container, ctx, cfg) {
  const { fields, presets } = cfg;
  const stepperFields = cfg.playSwitch ? fields.filter((f) => f.key !== 'play') : fields;
  const normalize = cfg.normalize || ((v) => v);

  const previous = cfg.parseMode(ctx.previousMode);
  const stateKey = `${cfg.prefKey}Setup`;
  const saved = readState(ctx.storage, stateKey);
  const cards = [...presets, CUSTOM_PRESET];
  const settingFields = fields.filter((f) => f.key !== 'play');
  // Keeps only values that are still offered, so an old save never produces an invalid mode.
  const settingsOf = (source) =>
    Object.fromEntries(settingFields.filter((f) => f.options.includes(source?.[f.key])).map((f) => [f.key, source[f.key]]));

  const defaults = presets.find((p) => p.id === cfg.defaultPreset);
  const base = {
    ...Object.fromEntries(settingFields.map((f) => [f.key, f.options[0]])),
    ...settingsOf(previous),
    ...settingsOf(defaults),
  };
  let custom = { ...base, ...settingsOf(saved.custom) };
  let selected = cards.some((c) => c.id === saved.selected) ? saved.selected : cfg.defaultPreset;
  let values = {
    ...base,
    ...settingsOf(saved.values),
    ...(selected === CUSTOM_ID ? custom : settingsOf(presets.find((p) => p.id === selected))),
  };
  if (fields.some((f) => f.key === 'play')) {
    const fallback = cfg.playSwitch ? 1 : 0;
    values.play = previous?.play ?? ([0, 1].includes(saved.play) ? saved.play : fallback);
  }
  values = normalize(values);

  const playLabels = typeof cfg.playSwitch === 'object' ? cfg.playSwitch : {};
  const playSwitchHtml = cfg.playSwitch
    ? `<div class="setup-playmode" role="radiogroup" aria-label="플레이 방식">
        ${PLAY_MODES.map((m) => {
          const label = (m.id === 0 ? playLabels.label : playLabels.partyLabel) || m.label;
          const desc = (m.id === 0 ? playLabels.desc : playLabels.partyDesc) || m.desc;
          return `<button type="button" class="setup-playmode__btn" role="radio" data-playmode="${m.id}">
            <span class="setup-playmode__title">${label}</span>
            <span class="setup-playmode__desc">${desc}</span>
          </button>`;
        }).join('')}
      </div>`
    : '';

  const root = document.createElement('div');
  root.className = `game-root game-${cfg.gameId} setup`;
  root.innerHTML = `
    <div class="setup__head">
      <h2 class="setup__title">${cfg.title}</h2>
      <p class="setup__sub">${cfg.intro}</p>
    </div>
    ${playSwitchHtml}
    <div class="setup-presets" role="radiogroup" aria-label="난이도 프리셋">
      ${cards.map((p) => `
        <button type="button" class="setup-preset setup-preset--${p.id}" role="radio" data-preset="${p.id}">
          <span class="setup-preset__name">${p.label}</span>
          <span class="setup-preset__ko">${p.ko}</span>
          <span class="setup-preset__meta"></span>
        </button>`).join('')}
    </div>
    <button type="button" class="setup__start" data-start>시작하기 <span aria-hidden="true">→</span></button>
    <details class="setup-options">
      <summary>세부 설정<span data-custom-label></span></summary>
      <div class="setup-fields">
        ${stepperFields
          .map(
            (f) => `
          <div class="setup-field" data-field="${f.key}">
            <span class="setup-field__label">${f.label}</span>
            <div class="setup-stepper">
              <button type="button" class="setup-stepper__btn" data-step="-1" aria-label="${f.label} 줄이기">−</button>
              <output class="setup-stepper__value" data-value></output>
              <button type="button" class="setup-stepper__btn" data-step="1" aria-label="${f.label} 늘리기">+</button>
            </div>
          </div>`
          )
          .join('')}
        <p class="setup-summary" data-summary></p>
      </div>
    </details>
  `;
  container.appendChild(root);
  const optionsEl = root.querySelector('.setup-options');

  const setChecked = (btn, on) => {
    btn.classList.toggle('is-active', on);
    btn.setAttribute('aria-checked', String(on));
  };

  const save = () =>
    ctx.storage.setPref(stateKey, JSON.stringify({ selected, play: values.play, values: settingsOf(values), custom }));

  function render() {
    root.querySelectorAll('[data-playmode]').forEach((btn) => setChecked(btn, Number(btn.dataset.playmode) === values.play));
    root.querySelectorAll('[data-preset]').forEach((btn, i) => {
      const card = cards[i].id === CUSTOM_ID ? { ...cards[i], ...custom } : cards[i];
      setChecked(btn, selected === card.id);
      btn.querySelector('.setup-preset__meta').textContent = cfg.presetMeta(card, values);
    });
    root.querySelector('[data-custom-label]').textContent = selected === CUSTOM_ID ? ' · 커스텀' : '';
    root.querySelectorAll('[role="radiogroup"]').forEach((group) => {
      const checked = group.querySelector('[aria-checked="true"]') || group.firstElementChild;
      for (const radio of group.children) radio.tabIndex = radio === checked ? 0 : -1;
    });
    for (const f of stepperFields) {
      const row = root.querySelector(`[data-field="${f.key}"]`);
      const idx = f.options.indexOf(values[f.key]);
      const inactive = cfg.disabledText?.(f, values, selected === CUSTOM_ID) ?? null;
      row.classList.toggle('is-disabled', inactive !== null);
      row.querySelector('[data-value]').textContent = inactive ?? formatValue(f, values[f.key]);
      row.querySelector('[data-step="-1"]').disabled = inactive !== null || idx <= 0 || cfg.canStep?.(f, -1, values) === false;
      row.querySelector('[data-step="1"]').disabled =
        inactive !== null || idx >= f.options.length - 1 || cfg.canStep?.(f, 1, values) === false;
    }
    const name = selected === CUSTOM_ID ? '커스텀' : presets.find((p) => p.id === selected).label;
    root.querySelector('[data-summary]').textContent = `${name} · ${cfg.describe(values, selected === CUSTOM_ID)}`;
    cfg.onChange?.(values, selected === CUSTOM_ID);
  }

  const commit = () => {
    if (selected === CUSTOM_ID) custom = settingsOf(values);
    render();
    save();
  };

  const markCustom = (overrides) => {
    selected = CUSTOM_ID;
    if (overrides) values = normalize({ ...values, ...settingsOf(overrides) });
    commit();
  };

  const update = (next) => {
    values = normalize({ ...values, ...next });
    ctx.audio.playClick();
    commit();
  };

  const onClick = (e) => {
    const playBtn = e.target.closest('[data-playmode]');
    const presetBtn = e.target.closest('[data-preset]');
    const stepBtn = e.target.closest('[data-step]');
    if (playBtn) {
      update({ play: Number(playBtn.dataset.playmode) });
    } else if (presetBtn) {
      if (presetBtn.dataset.preset === CUSTOM_ID) optionsEl.open = false;
      if (presetBtn.getAttribute('aria-checked') === 'true') return;
      selected = presetBtn.dataset.preset;
      update(selected === CUSTOM_ID ? custom : settingsOf(presets.find((p) => p.id === selected)));
    } else if (stepBtn) {
      const field = fields.find((f) => f.key === stepBtn.closest('[data-field]').dataset.field);
      const idx = field.options.indexOf(values[field.key]) + Number(stepBtn.dataset.step);
      if (idx >= 0 && idx < field.options.length) {
        selected = CUSTOM_ID;
        update({ [field.key]: field.options[idx] });
      }
    } else if (e.target.closest('[data-start]')) {
      ctx.audio.playClick();
      const isCustom = selected === CUSTOM_ID;
      const error = cfg.startError?.(values, isCustom);
      if (error) {
        ctx.ui.showToast(error, 'warn', 4000);
        return;
      }
      ctx.switchMode(cfg.modeId(values, isCustom));
    }
  };

  root.addEventListener('click', onClick);
  const onRadioKey = (e) => {
    const group = e.target.closest('[role="radiogroup"]');
    if (!group || e.altKey || e.ctrlKey || e.metaKey) return;
    const radios = [...group.children];
    const i = radios.indexOf(e.target);
    if (i < 0) return;
    const next = {
      ArrowLeft: i - 1, ArrowUp: i - 1, ArrowRight: i + 1, ArrowDown: i + 1,
      Home: 0, End: radios.length - 1,
    }[e.key];
    if (!Number.isInteger(next)) return;
    e.preventDefault();
    const radio = radios[(next + radios.length) % radios.length];
    radio.click();
    radio.focus();
  };
  root.addEventListener('keydown', onRadioKey);
  render();
  root.querySelector('[data-start]').focus({ preventScroll: true });

  return {
    idle: true,
    optionsEl,
    markCustom,
    refresh: render,
    unmount() {
      root.removeEventListener('click', onClick);
      root.removeEventListener('keydown', onRadioKey);
    },
  };
}
