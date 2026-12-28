import { identifyNeuron, NetworkView } from '../../visualization/network-view.js';
import { svgElement as svg } from '../../visualization/svg-element.js';
import { element, format } from '../presentation.js';
import { signed } from './controls.js';
import { guideTiming } from './guide-scenes.js';
import { parameterId, unitLabel } from './model.js';
import { magnitude, scales, sign } from './parameter-views.js';
import { percent } from './observation-map.js';

const stageLegend = [
  'ニューロンは観察点での出力。隠れ層のバーは最大2で固定し、0のニューロンは白抜き。',
  '出力層の橙クラス予測を、図の外にある正解と比較する。',
  '結合線は重み、ニューロンはバイアスの勾配。訓練データ全体から計算。',
  '結合線は重み、ニューロンはバイアスの更新量。',
];
const compactNumber = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 3 });

function meterLabel(value, showSign) {
  const size = Math.abs(value);
  const text = size > 0 && size < 0.01 ? value.toExponential(1) : compactNumber.format(value);
  return showSign && value > 0 ? '+' + text : text;
}

export class StageNetwork {
  constructor(container, legend, select, hover) {
    this.container = container;
    this.legend = legend;
    this.select = select;
    this.onHover = hover;
    this.view = new NetworkView(container, (layer, index) => select(layer, index, null),
      null, null, { selectWeight: select });
    this.legendCopy = element('p', '');
    this.legendScale = element('div', 'optimization-c-symbols');
    this.keys = ['negative', 'zero', 'positive'].map(type => {
      const key = element('span', '');
      key.dataset.sign = type;
      return key;
    });
    this.legendScale.append(...this.keys);
    this.scaleText = element('span', '');
    this.legendScale.append(this.scaleText);
    legend.append(this.legendCopy, this.legendScale);
  }

  layout(network) {
    const active = document.activeElement;
    const focused = this.container.contains(active) ? active.dataset.networkItem : null;
    this.clearAnimation();
    this.view.layout(network);
    this.svg = this.container.querySelector('svg');
    this.nodes = this.view.nodes.map((layer, layerIndex) => layer.map(({ node, image, x, y }, index) => {
      const id = layerIndex ? parameterId(layerIndex, index, null) : null;
      image.remove();
      const label = unitLabel(network.sizes, layerIndex, index);
      node.dataset.networkItem = 'unit-' + layerIndex + '-' + index;
      node.dataset.unit = layerIndex === network.sizes.length - 1 ? 'output' : 'other';
      node.querySelector('.svg-node-label').textContent = label;
      const base = svg('rect', { x: x - 21, y: y - 21, width: 42, height: 42, rx: 4, class: 'optimization-c-node-base' });
      const rail = svg('line', { x1: x - 16, x2: x + 16, y1: y + 10, y2: y + 10, class: 'optimization-c-node-rail' });
      const meter = svg('rect', { x, y: y + 7, width: 0, height: 6, rx: 2, class: 'optimization-c-node-meter' });
      const text = svg('text', { x, y: y + 1, class: 'optimization-c-node-number', 'text-anchor': 'middle' });
      const title = svg('title', {});
      node.prepend(base, rail, meter, text, title);
      if (id) this.bindHover(node, id);
      return { id, node, x, text, meter, title, label };
    }));
    this.edges = this.view.edges.map(edge => {
      const id = parameterId(edge.layerIndex + 1, edge.neuron, edge.input);
      edge.target.dataset.networkItem = id;
      this.bindHover(edge.target, id);
      return { ...edge, id };
    });
    if (focused) {
      [...this.svg.querySelectorAll('[data-network-item]')]
        .find(target => target.dataset.networkItem === focused)?.focus({ preventScroll: true });
    }
  }

  bindHover(target, id) {
    target.addEventListener('pointerenter', () => this.onHover(id));
    target.addEventListener('pointerleave', () => this.onHover(null));
  }

  draw(network, readings, stage, frame) {
    const mode = stage === 2 ? 'gradient' : stage === 3 ? 'change' : 'value';
    this.svg.dataset.stage = stage;
    this.legendCopy.textContent = stageLegend[stage] ?? '学習工程を進めると、観察点の出力や全パラメータの変化が図に現れる。';
    const { plus, minus, max } = scales[mode];
    [this.keys[0].textContent, this.keys[1].textContent, this.keys[2].textContent] =
      ['− ' + minus, '· 0', '+ ' + plus];
    this.scaleText.textContent = (mode === 'value' ? '結合線は重み' : '線・バーの固定範囲') + ' ±' + format(max);
    const showOutputs = stage === 0 || stage === 1;
    for (const edge of this.edges) {
      const value = readings.get(edge.id)[mode];
      edge.line.dataset.sign = sign(value);
      edge.line.setAttribute('stroke-width', 0.8 + 4.5 * magnitude(value, mode));
      edge.target.setAttribute('aria-label', this.edgeLabel(network, edge, value));
    }
    this.nodes.forEach((layer, level) => layer.forEach((entry, index) => {
      const output = frame.output[level][index];
      const final = level === network.sizes.length - 1;
      const value = showOutputs ? output : mode !== 'value' && entry.id ? readings.get(entry.id)[mode] : undefined;
      const label = showOutputs && final ? compactNumber.format(output * 100) + '%' :
        value === undefined ? '' : meterLabel(value, !showOutputs);
      const fraction = showOutputs ? Math.min(1, Math.abs(output) / (level === 0 || final ? 1 : 2)) :
        value === undefined ? 0 : magnitude(value, mode);
      const centered = !showOutputs || level === 0;
      const span = centered ? 16 : 32;
      const start = centered ? entry.x - (value < 0 ? span * fraction : 0) : entry.x - 16;
      entry.text.textContent = label;
      const precise = showOutputs && final ? percent(output) : value === undefined ? '' :
        showOutputs ? format(value) : signed(value);
      entry.title.textContent = entry.label + (precise ? '　' + precise : '');
      entry.node.dataset.sign = showOutputs && level > 0 ? 'activity' : sign(value);
      entry.node.dataset.inactive = String(showOutputs && level > 0 && !final && value === 0);
      entry.node.querySelector('.optimization-c-node-rail').style.visibility = value === undefined ? 'hidden' : '';
      entry.meter.setAttribute('x', start);
      entry.meter.setAttribute('width', span * fraction);
      const { name } = identifyNeuron(network, level, index);
      entry.node.setAttribute('aria-label', name + (label ? '　' + label : ''));
    }));
  }

  edgeLabel(network, { layerIndex, input, neuron }, value) {
    return unitLabel(network.sizes, layerIndex, input) + ' → ' + unitLabel(network.sizes, layerIndex + 1, neuron) +
      ' の重み' + (value === undefined ? '' : '　' + signed(value));
  }

  highlight(selection, hovered) {
    this.view.markSelection(selection.input === null ? selection : {});
    const selected = parameterId(selection.layer, selection.index, selection.input);
    for (const { id, target, line } of this.edges) {
      target.setAttribute('aria-pressed', String(id === selected));
      line.classList.toggle('is-selected', id === selected);
      line.classList.toggle('is-hovered', id === hovered);
    }
    for (const entry of this.nodes.flat()) {
      entry.node.classList.toggle('is-hovered', entry.id !== null && entry.id === hovered);
    }
  }

  animate(direction) {
    this.clearAnimation();
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !this.svg) return;
    const group = svg('g', { class: 'optimization-c-motion', 'aria-hidden': 'true' });
    const reverse = direction === 'backward';
    const last = this.nodes.length - 2;
    for (const { line, layerIndex } of this.edges) {
      const pulse = line.cloneNode();
      pulse.setAttribute('pathLength', '100');
      pulse.setAttribute('class', reverse ? 'optimization-c-flow-back' : 'optimization-c-flow-forward');
      pulse.style.animationDelay = (reverse ? last - layerIndex : layerIndex) * guideTiming.flowOffset + 'ms';
      group.append(pulse);
    }
    if (!group.childElementCount) return;
    this.svg.append(group);
    this.motion = group;
    Promise.allSettled(group.getAnimations({ subtree: true }).map(animation => animation.finished))
      .then(() => { if (this.motion === group) this.clearAnimation(); });
  }

  clearAnimation() {
    this.motion?.remove();
    this.motion = null;
  }
}
