import { ACTIVATIONS } from '../core/activations.js';
import { paintField } from '../visualization/fields.js';
import { SUM_START } from './scenarios.js';

const VALUE_COLORS = [[98, 133, 186], [247, 247, 252], [32, 137, 113]];
const GRADIENT = 'linear-gradient(90deg, ' + VALUE_COLORS.map(color => 'rgb(' + color.join(', ') + ')').join(', ') + ')';

export function conversionOptions(selected = 'Linear') {
  return `<option value="Linear" ${selected === 'Linear' ? 'selected' : ''}>Linear · そのまま渡す</option>
    <option value="ReLU" ${selected === 'ReLU' ? 'selected' : ''}>ReLU · 負の値を0にする</option>`;
}

export function bindSumControls({ mode, cutoff, units }, shared, schedule) {
  const change = () => {
    shared.selection = {
      activation: mode.value, cutoff: cutoff.valueAsNumber, weights: units.map(unit => Number(unit.checked)),
    };
    schedule();
  };
  mode.addEventListener('change', change);
  cutoff.addEventListener('input', change);
  units.forEach(unit => unit.addEventListener('change', change));
  return () => {
    const selection = shared.selection ?? SUM_START;
    mode.value = selection.activation;
    cutoff.value = selection.cutoff;
    units.forEach((unit, index) => { unit.checked = Boolean(selection.weights[index]); });
    return selection;
  };
}

export function markSummedNeurons(container, weights) {
  container.querySelectorAll('.compact-network-hidden circle')
    .forEach((circle, index) => circle.classList.toggle('is-excluded', weights[index] === 0));
}

export function valueLegend(maximum) {
  return `<div class="neuron-value-legend">
    <div class="scale-gradient" style="background:${GRADIENT}"></div>
    <div class="scale-labels"><span>−${maximum}（負）</span><span>0</span><span>${maximum}（正）</span></div>
  </div>`;
}

export function paintValues(canvas, field, grid, maximum, stride = 1) {
  paintField(canvas, field, grid, { min: -maximum, max: maximum, colors: VALUE_COLORS }, { stride });
}

const MIN = -1.5;
const MAX = 1.5;
const x = value => 42 + (value - MIN) / (MAX - MIN) * 185;
const y = value => 146 - (value - MIN) / (MAX - MIN) * 123;

export const activationGraph = `<svg class="neuron-activation-graph" viewBox="0 0 260 174" role="img">
  <text x="28" y="13">変換後の出力</text>
  <rect x="${x(MIN)}" y="${y(MAX)}" width="185" height="123" class="graph-area"/>
  <path d="M${x(MIN)} ${y(0)}H${x(MAX)} M${x(0)} ${y(MIN)}V${y(MAX)}" class="graph-axis"/>
  <path d="" data-activation-curve class="graph-curve"/>
  <circle data-activation-marker r="4.5" class="graph-marker"/>
  ${[MIN, 0, MAX].map(value => `<text x="${x(value)}" y="159" text-anchor="middle">${value}</text>
    <text x="36" y="${y(value) + 3}" text-anchor="end">${value}</text>`).join('')}
  <text x="228" y="172" text-anchor="end">変換前の入力</text>
</svg>`;

export function updateActivationGraph(graph, activation, input) {
  const { apply } = ACTIVATIONS[activation];
  const output = apply(input);
  graph.querySelector('[data-activation-curve]').setAttribute('d',
    [MIN, 0, MAX].map((value, index) => (index ? 'L' : 'M') + x(value) + ' ' + y(apply(value))).join(' '));
  const marker = graph.querySelector('[data-activation-marker]');
  marker.setAttribute('cx', x(input));
  marker.setAttribute('cy', y(output));
  graph.setAttribute('aria-label', activation + 'の入力と出力。入力' + input + '、出力' + output + '。');
  return output;
}
