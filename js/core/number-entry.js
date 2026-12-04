/** Numeric answer form shared by games. Each game decides what a submitted answer means. */
export function createNumberEntry({ label, maxDigits, onSubmit, onKeyClick }) {
  const form = document.createElement('form');
  form.className = 'number-entry';
  form.autocomplete = 'off';
  form.innerHTML = `
    <label class="number-entry__field">
      <span></span>
      <input type="text" inputmode="none" placeholder="?" />
    </label>
    <p class="number-entry__feedback" role="status" aria-live="polite" aria-atomic="true"></p>
    <button type="submit" class="number-entry__submit">확인</button>
    <div class="number-entry__keys" role="group" aria-label="숫자 키패드">
      ${['7', '8', '9', '4', '5', '6', '1', '2', '3', '⌫', '0', 'C'].map((key) => {
        const name = key === '⌫' ? '한 자리 지우기' : key === 'C' ? '모두 지우기' : key;
        return `<button type="button" data-key="${key}" aria-label="${name}">${key}</button>`;
      }).join('')}
    </div>`;
  form.querySelector('label span').textContent = label;
  const input = form.querySelector('input');
  const feedback = form.querySelector('[role="status"]');
  input.maxLength = maxDigits;

  function clearFeedback() {
    feedback.textContent = '';
    input.removeAttribute('aria-invalid');
  }

  function showError(message = '오답입니다.') {
    feedback.textContent = message;
    input.setAttribute('aria-invalid', 'true');
    input.focus({ preventScroll: true });
    input.select();
  }

  form.addEventListener('click', (event) => {
    const key = event.target.closest('[data-key]')?.dataset.key;
    if (!key) return;
    onKeyClick();
    if (key === 'C') input.value = '';
    else if (key === '⌫') input.value = input.value.slice(0, -1);
    else if (feedback.textContent) input.value = key;
    else if (input.value.length < maxDigits) input.value += key;
    clearFeedback();
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
  });
  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '').slice(0, maxDigits);
    clearFeedback();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (input.value === '') showError('숫자를 입력하세요.');
    else onSubmit(Number(input.value));
  });

  return {
    form, input, showError,
    reset() {
      input.value = '';
      clearFeedback();
    },
  };
}
