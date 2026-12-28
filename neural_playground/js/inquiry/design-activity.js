export function rangeMarkup({ label, min, max, step = 0.01 }, index) {
  return `<label class="inquiry-slider">
    <span>${label} <output data-inquiry-value="${index}" aria-hidden="true"></output></span>
    <input type="range" data-inquiry-slider="${index}" min="${min}" max="${max}" step="${step}">
  </label>`;
}

export function syncRange(input, value) {
  input.value = value;
  input.previousElementSibling.querySelector('output').value = value.toFixed(input.step === '0.005' ? 3 : 2);
  input.setAttribute('aria-valuetext', String(value));
}

