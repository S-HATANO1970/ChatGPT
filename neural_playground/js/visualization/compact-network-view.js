import { svgElement } from './svg-element.js';
import { forwardFlow } from './forward-flow.js';

export class CompactNetworkView {
  constructor(container, modelName, { firstHiddenLabels = [], firstHiddenName = '隠れ1' } = {}) {
    this.container = container;
    this.modelName = modelName;
    this.firstHiddenLabels = firstHiddenLabels;
    this.firstHiddenName = firstHiddenName;
  }

  update(sizes, visible, inputLabels = []) {
    this.container.hidden = !visible;
    if (!visible) return;
    const structure = JSON.stringify([sizes, inputLabels]);
    if (this.structure === structure) return;
    this.structure = structure;

    const lastLayer = sizes.length - 1;
    const left = inputLabels.length ? 17 : 9;
    const layers = sizes.map((size, index) => {
      const kind = index === 0 ? 'input' : index === lastLayer ? 'output' : 'hidden';
      const label = kind === 'input' ? '入力層' : kind === 'output' ? '出力層' : index === 1 ? this.firstHiddenName : '隠れ' + index;
      return {
        x: (left + (91 - left) * index / lastLayer) + '%',
        positions: Array.from({ length: size }, (_, neuron) => 68 + (neuron - (size - 1) / 2) * 11),
        kind,
        label,
      };
    });
    const hidden = sizes.slice(1, -1);
    const description = hidden.length ? '隠れ層は入力側から ' + hidden.join('、') + ' 個' : '隠れ層なし';
    const svg = svgElement('svg', {
      role: 'img',
      'aria-label': (this.modelName ? 'モデル' + this.modelName + 'の' : '') +
        'ネットワーク構造。入力層 ' + sizes[0] + ' 個、' +
        description + '、出力層 ' + sizes[lastLayer] + ' 個。',
    });
    const connections = svgElement('g', { class: 'compact-network-edges' });
    layers.slice(1).forEach((layer, index) => {
      const previous = layers[index];
      for (const from of previous.positions) {
        for (const to of layer.positions) {
          connections.append(svgElement('line', { x1: previous.x, y1: from, x2: layer.x, y2: to, 'data-incoming-layer': index + 1 }));
        }
      }
    });
    svg.append(connections);
    for (const [index, { x, positions, kind, label }] of layers.entries()) {
      const group = svgElement('g', { class: 'compact-network-' + kind, 'data-network-layer': index });
      group.append(svgElement('text', { x, y: 17, 'text-anchor': 'middle' }, label));
      for (const [neuron, y] of positions.entries()) {
        group.append(svgElement('circle', { cx: x, cy: y, r: 4 }));
        if (kind === 'input' && inputLabels[neuron]) {
          group.append(svgElement('text', { x, y: y + 3, dx: -8, 'text-anchor': 'end' }, inputLabels[neuron]));
        }
        const caption = index === 1 && kind === 'hidden' ? this.firstHiddenLabels[neuron] : undefined;
        if (caption) group.append(svgElement('text', { x, y: y + 3, dx: 8, class: 'compact-network-node-label' }, caption));
      }
      svg.append(group);
    }
    this.container.replaceChildren(svg);
  }

  playForwardFlow() {
    const connections = this.container.querySelector('.compact-network-edges');
    if (!connections || this.flow?.isConnected || !this.container.clientWidth) return;
    const edges = Array.from(connections.children, line => ({
      line, layerIndex: Number(line.dataset.incomingLayer) - 1,
    }));
    this.flow = forwardFlow(connections, edges);
  }

  stopForwardFlow() {
    this.flow?.remove();
    this.flow = null;
  }

  highlightLayer(layer) {
    this.container.querySelectorAll('[data-incoming-layer]').forEach(line =>
      line.classList.toggle('network-layer-focus', Number(line.dataset.incomingLayer) === layer));
    this.container.querySelectorAll('[data-network-layer]').forEach(group =>
      group.classList.toggle('network-layer-focus', Number(group.dataset.networkLayer) === layer));
  }
}
