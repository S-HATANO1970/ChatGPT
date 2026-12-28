import { DISTRIBUTIONS, EXPERIMENT_DOMAIN, generateDataset } from '../core/dataset.js';
import { POINT_COLORS } from '../visualization/decision-map.js';
import { ACTIVATIONS } from '../core/activations.js';
import { svgElement as svg } from '../visualization/svg-element.js';

// Keep the thumbnails stable when the experiment's seed or noise changes.
function thumbnail(pattern) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 168;
  canvas.setAttribute('aria-hidden', 'true');
  const ctx = canvas.getContext('2d');
  const { points } = generateDataset({
    pattern, domain: EXPERIMENT_DOMAIN, count: 160, seed: 42, trainRatio: 1, noise: 0,
  });
  ctx.translate(84, 84);
  ctx.scale(78 / EXPERIMENT_DOMAIN, -78 / EXPERIMENT_DOMAIN);
  for (const { x1, x2, label } of points) {
    ctx.beginPath();
    ctx.arc(x1, x2, 0.28, 0, 2 * Math.PI);
    ctx.fillStyle = POINT_COLORS[label];
    ctx.fill();
  }
  return canvas;
}

export function distributionPicker(fieldset, onChange) {
  return iconPicker(fieldset, Object.entries(DISTRIBUTIONS), thumbnail, onChange);
}

function activationCurve(key) {
  const graph = svg('svg', { viewBox: '0 0 56 56', 'aria-hidden': 'true' });
  const origin = key === 'Sigmoid' ? 44 : 28;
  const scale = { Linear: 6, ReLU: 6, Tanh: 19, Sigmoid: 34 }[key];
  const points = Array.from({ length: 81 }, (_, i) => {
    const x = (i - 40) / 10;
    return [28 + 6 * x, origin - scale * ACTIVATIONS[key].apply(x)].join(',');
  });
  graph.append(
    svg('path', { d: 'M3 ' + origin + 'H53 M28 3V53', stroke: '#c8c2d6' }),
    svg('polyline', { points: points.join(' '), fill: 'none', stroke: 'var(--accent)',
      'stroke-width': 2.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }),
  );
  return graph;
}

export function activationPicker(fieldset, onChange) {
  return iconPicker(fieldset, Object.keys(ACTIVATIONS).map(key => [key, key]), activationCurve, onChange);
}

function iconPicker(fieldset, entries, drawIcon, onChange) {
  const choices = document.createElement('div');
  choices.className = 'icon-options';
  for (const [value, title] of entries) {
    const label = document.createElement('label');
    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = fieldset.id + '-choice';
    radio.value = value;
    radio.className = 'sr-only';
    radio.addEventListener('change', () => onChange(value));
    label.append(radio, drawIcon(value), title);
    choices.append(label);
  }
  fieldset.append(choices);
  return value => {
    for (const radio of fieldset.elements) radio.checked = radio.value === value;
  };
}
