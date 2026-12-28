import { featureDefinitions } from '../core/input-features.js';
import { featureIcon, getScale, paintField } from './fields.js';
import { svgElement as element } from './svg-element.js';
import { forwardFlow } from './forward-flow.js';

const TILE = 42;

export function identifyNeuron(network, layer, index) {
  const feature = network.features?.[index];
  if (layer === 0 && feature) return { name: '入力層 · ' + feature.label, short: feature.label, activation: '入力特徴量' };
  if (layer === 0) return { name: '入力層 · x' + (index + 1), short: 'x' + (index + 1), activation: '入力値' };
  if (layer === network.sizes.length - 1) {
    return { name: '出力層 · クラス 1 の予測', short: '予測', activation: 'Sigmoid' };
  }
  return { name: '隠れ層 ' + layer + ' · ニューロン ' + (index + 1), short: String(index + 1), activation: network.activation };
}

export class NetworkView {
  constructor(container, select, structure, preview, { selectWeight } = {}) {
    this.container = container;
    this.select = select;
    this.structure = structure;
    this.preview = preview;
    this.selectWeight = selectWeight;
    this.thumbnail = document.createElement('canvas');
  }

  layout(network, editable = false, empty = false) {
    this.stopForwardFlow();
    this.preview?.clear();
    const interactive = editable && this.structure;
    const offeredFeatures = interactive ? this.structure.offeredFeatures ?? featureDefinitions : [];
    this.structureButtons = [];
    const width = Math.max(this.container.clientWidth - 24, network.sizes.length * (interactive ? 132 : 83));
    const height = Math.max(166, (interactive ? 68 : 45) + Math.max(...network.sizes, offeredFeatures.length) * 63);
    const stepX = width / network.sizes.length;
    const lastLayer = network.sizes.length - 1;
    const positions = network.sizes.map((size, layer) =>
      Array.from({ length: size }, (_, index) => ({
        x: stepX * (layer + 0.5),
        y: (interactive ? 38 : 26) + (height - 36) / 2 + (index - (size - 1) / 2) * 63 - 5,
      })));

    const featurePositions = offeredFeatures.map((feature, index) => ({
      feature, x: stepX / 2, y: 64 + index * 63,
    }));
    if (interactive) positions[0] = network.inputFeatures.map(id => featurePositions.find(({ feature }) => feature.id === id));
    const svg = element('svg', { width, height, viewBox: [0, 0, width, height].join(' '), role: 'group', 'aria-label': '層とニューロン' });
    const edges = element('g', { 'aria-hidden': 'true' });
    const edgeTargets = element('g', { 'aria-label': '結合の重み' });
    this.edges = [];
    this.empty = empty;
    positions.slice(1).forEach((layer, layerIndex) => {
      if (empty && (layerIndex === 0 || !this.structure?.keepEmptyFrames)) return;
      layer.forEach(({ x, y }, neuron) => {
        positions[layerIndex].forEach((from, input) => {
          const line = element('line', { x1: from.x + (interactive && layerIndex === 0 ? 61 : TILE / 2), y1: from.y, x2: x - TILE / 2, y2: y, 'stroke-linecap': 'round' });
          edges.append(line);
          const edge = { line, layerIndex, neuron, input };
          if (this.selectWeight) {
            const target = line.cloneNode();
            const source = identifyNeuron(network, layerIndex, input).name;
            const destination = identifyNeuron(network, layerIndex + 1, neuron).name;
            target.setAttribute('class', 'network-weight-target');
            target.setAttribute('role', 'button');
            target.setAttribute('tabindex', '0');
            target.setAttribute('aria-label', source + ' → ' + destination + ' の重み');
            target.addEventListener('click', () => this.selectWeight(layerIndex + 1, neuron, input));
            target.addEventListener('keydown', event => {
              if (event.key !== 'Enter' && event.key !== ' ') return;
              event.preventDefault();
              this.selectWeight(layerIndex + 1, neuron, input);
            });
            edge.target = target;
            edgeTargets.append(target);
          }
          this.edges.push(edge);
        });
      });
    });
    svg.append(edges);
    this.connectionGroup = edges;
    if (this.selectWeight) svg.append(edgeTargets);

    this.headings = [];
    this.nodes = positions.map((layer, layerIndex) => {
      const heading = layerIndex === 0 ? '入力層' : layerIndex === lastLayer ? '出力層' : '隠れ層 ' + layerIndex;
      const caption = element('text', { x: layer[0].x, y: 21, 'text-anchor': 'middle', class: 'svg-layer' }, heading);
      this.headings.push(caption);
      svg.append(caption);
      if (layerIndex === 0 && (interactive || empty)) return [];
      if (empty && !this.structure?.keepEmptyFrames) return [];
      if (interactive && this.structure.layerControls && layerIndex < lastLayer) {
        const control = this.structure.layerControls(layerIndex - 1, layer.length);
        this.structureButtons.push(...control.querySelectorAll('button'));
        const host = element('foreignObject', { x: layer[0].x - 60, y: 25, width: 120, height: 28 });
        host.append(control);
        svg.append(host);
      }
      const entries = [];
      layer.forEach(({ x, y }, index) => {
        const { name, short } = identifyNeuron(network, layerIndex, index);
        const tile = { x: x - TILE / 2, y: y - TILE / 2, width: TILE, height: TILE };
        const node = element('g', { class: empty ? 'neuron-empty' : this.select ? 'neuron-node' : 'neuron-preview' });
        node.append(element('rect', { ...tile, rx: 2, class: 'tile-outline' }));
        node.append(element('text', { x, y: y + TILE / 2 + 13, 'text-anchor': 'middle', class: 'svg-node-label' }, short));
        svg.append(node);
        if (empty) return;
        if (this.select || this.preview) {
          node.setAttribute('tabindex', '0');
          node.setAttribute('aria-label', name);
        }
        if (this.select) {
          node.setAttribute('role', 'button');
          node.addEventListener('click', () => this.select(layerIndex, index));
          node.addEventListener('keydown', event => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            event.preventDefault();
            this.select(layerIndex, index);
          });
        }
        const image = element('image', { ...tile, 'aria-hidden': 'true' });
        node.prepend(image);
        this.preview?.bind(node, { layer: layerIndex, index });
        entries.push({ node, image, x, y });
      });
      return entries;
    });
    for (const { feature, x, y } of featurePositions) {
      const area = { x: x - 61, y: y - 26, width: 122, height: 55 };
      const host = element('foreignObject', area);
      const button = document.createElement('button');
      const enabled = !empty && network.inputFeatures.includes(feature.id);
      button.className = 'structure-feature';
      button.type = 'button';
      button.title = feature.description;
      button.setAttribute('aria-pressed', String(enabled));
      button.setAttribute('aria-label', feature.label);
      if (this.structure.canToggleFeature?.(feature.id) === false) button.dataset.limit = 'true';
      button.disabled = button.dataset.limit === 'true';
      button.addEventListener('click', () => this.structure.toggleFeature(feature.id));
      button.append(featureIcon(feature), (enabled ? '☑ ' : '☐ ') + feature.label);
      host.append(button);
      if (this.preview) {
        const group = element('g', { class: 'feature-preview-trigger' });
        group.append(element('rect', { ...area, fill: 'transparent', 'aria-hidden': 'true' }), host);
        this.preview.bind(group, { feature }, button, button);
        svg.append(group);
      } else {
        svg.append(host);
      }
      this.structureButtons.push(button);
    }
    const focused = this.nodes && this.container.contains(document.activeElement)
      ? document.activeElement.getAttribute('aria-label')
      : null;
    this.container.replaceChildren(svg);
    if (focused) {
      const replacement = [...this.structureButtons, ...edgeTargets.children, ...this.nodes.flat().map(({ node }) => node)]
        .find(node => node.getAttribute('aria-label') === focused);
      replacement?.focus({ preventScroll: true });
    }
  }

  setStructureLocked(locked) {
    for (const button of this.structureButtons ?? []) button.disabled = locked || button.dataset.limit === 'true';
  }

  update(network, samples, scales) {
    const parameters = network.getParameters();
    const maximum = Math.max(1, ...parameters.flatMap(layer => layer.flatMap(neuron => neuron.weights.map(Math.abs))));
    for (const { line, layerIndex, neuron, input } of this.edges) {
      const weight = parameters[layerIndex][neuron].weights[input];
      line.setAttribute('stroke', weight === 0 ? '#aaa1b5' : weight > 0 ? '#8056c2' : '#cf774c');
      line.setAttribute('stroke-width', 0.55 + 3.4 * Math.abs(weight) / maximum);
      line.setAttribute('opacity', weight === 0 ? 0.35 : 0.78);
    }
    this.nodes.forEach((layer, layerIndex) => {
      layer.forEach(({ image }, index) => {
        const scale = scales?.[layerIndex] ?? getScale(network, layerIndex, samples.maximum, index, samples.domain);
        paintField(this.thumbnail, samples.fields[layerIndex][index], samples.size, scale, { stride: 3 });
        image.setAttribute('href', this.thumbnail.toDataURL());
      });
    });
  }

  stopForwardFlow() {
    this.flow?.remove();
    this.flow = null;
  }

  playForwardFlow() {
    // Keep a wave intact even when training redraws weights faster than one layer per frame.
    if (!this.empty && this.edges && !this.flow?.isConnected && this.container.clientWidth) {
      this.flow = forwardFlow(this.connectionGroup, this.edges);
    }
  }

  markSelection({ layer, index }) {
    this.nodes.forEach((entries, layerIndex) => {
      entries.forEach(({ node }, neuron) => node.setAttribute('aria-pressed', layerIndex === layer && neuron === index));
    });
  }

  markObservation({ layer, index, inputs }, values, format) {
    this.headings.forEach((caption, position) => caption.classList.toggle('quest-layer-focus', position === layer));
    this.edges.forEach(({ line, layerIndex, neuron, input }) => {
      line.classList.toggle('quest-edge-focus', layer === 0 ? layerIndex === 0 :
        layerIndex + 1 === layer && neuron === index && inputs.includes(input));
    });
    this.nodes.forEach((entries, position) => entries.forEach((entry, neuron) => {
      entry.node.classList.toggle('quest-node-focus', position === layer && (layer === 0 || neuron === index));
      entry.value ??= entry.node.appendChild(element('text', {
        x: entry.x, y: entry.y + TILE / 2 + 26, 'text-anchor': 'middle', class: 'quest-node-value',
      }));
      entry.value.textContent = format(values[position][neuron]);
    }));
  }
}
