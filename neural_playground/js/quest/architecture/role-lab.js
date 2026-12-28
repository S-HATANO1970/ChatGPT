import { DecisionMap } from '../../visualization/decision-map.js';
import { FieldPreview } from '../../visualization/field-preview.js';
import { forwardFlow } from '../../visualization/forward-flow.js';
import { featureIcon, getScale, paintField, sampleFields } from '../../visualization/fields.js';
import { evaluateModel } from '../../core/metrics.js';
import { svgElement as svg } from '../../visualization/svg-element.js';
import { singleCourseTransfer } from '../../course/course-transfer.js';
import { element, format } from '../presentation.js';
import { datasetThumbnail } from '../activation/figures.js';
import { createFeatureExperiment } from './feature-experiment.js';
import { layerRolePreset as preset } from './feature-preset.js';

export class RoleLab {
  constructor(root, transfer) {
    this.find = id => root.querySelector('#role-' + id);
    this.experiment = createFeatureExperiment(preset);
    this.canvas = this.find('map');
    this.map = new DecisionMap(this.canvas);
    this.preview = new FieldPreview(this.map, this.find('result-title'));
    this.outputPreview = this.find('output-preview');
    this.preview.bind(this.outputPreview, { layer: 2, index: 0 });
    this.find('data').append(datasetThumbnail(this.experiment.state.data.points));
    for (const feature of this.experiment.state.network.features) {
      const figure = element('figure', '');
      const image = featureIcon(feature);
      image.className = 'feature-thumbnail';
      image.tabIndex = 0;
      image.setAttribute('role', 'img');
      image.setAttribute('aria-label', feature.label + ' の出力');
      this.preview.bind(figure, { feature }, image, image);
      figure.append(image, element('figcaption', '', feature.label));
      this.find('input-previews').append(figure);
    }
    this.cards = this.experiment.features.map((feature, index) => this.makeCard(feature, index));
    this.find('features').append(...this.cards.map(card => card.item));
    this.find('reset').addEventListener('click', () => {
      this.preview.clear();
      this.experiment.features.forEach((feature, index) => {
        Object.assign(feature, { rotation: 0, position: feature.offset, enabled: preset.neurons[index].enabled });
      });
      this.refresh('初期設定で、4つの特徴と分類領域を見比べましょう。');
    });
    this.find('transfer').addEventListener('click', () => transfer({
      ...singleCourseTransfer(this.experiment.state), origin: '探求ラボ LAB 02',
    }));
    this.refresh('H1〜H4を開き、どの領域に反応するか見比べましょう。');
    const observer = new ResizeObserver(() => this.draw());
    observer.observe(this.find('flow'));
    window.addEventListener('scroll', () => this.drawWires(), { passive: true });
  }

  makeCard(feature, index) {
    const item = element('div', 'feature-item');
    const row = element('div', 'feature-row');
    const button = element('button', 'feature-card');
    button.type = 'button';
    const thumbnail = element('canvas', 'feature-thumbnail');
    thumbnail.setAttribute('aria-hidden', 'true');
    const title = element('span', '');
    const description = element('span', 'feature-description');
    title.append(element('strong', '', feature.name + '　' + feature.role), description);
    button.append(thumbnail, title);
    this.preview.bind(button, { layer: 1, index });
    const detail = element('section', 'feature-detail');
    detail.id = 'role-feature-' + index;
    detail.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    button.setAttribute('aria-controls', detail.id);
    const image = element('canvas', '');
    image.setAttribute('role', 'img');
    image.setAttribute('aria-label', feature.name + ' の出力図。右がx₁の正、上がx₂の正。');
    const figure = element('div', 'feature-zoom');
    const arrow = svg('svg', {viewBox: '0 0 100 100', 'aria-hidden': 'true'});
    const direction = svg('path', {d:'M50 50H82M75 45L82 50L75 55'});
    arrow.append(direction);
    figure.append(image, arrow);
    const settings = element('div', '');
    const parameters = element('p', 'feature-parameters');
    const reset = element('button', 'button secondary', 'このニューロンを初期状態に戻す');
    reset.type = 'button';
    const change = () => this.refresh(feature.enabled
      ? 'この特徴の出力図と分類領域を見比べましょう。他の3つの出力図は同じです。'
      : 'この特徴の出力図は変わります。出力層では利用していないため、分類結果は同じです。');
    const rotation = this.slider('初期方向からの回転', preset.controls.angleRange, preset.controls.angleStep, '°', value => {
      feature.rotation = value;
      change();
    });
    const position = this.slider('反応し始める位置', preset.controls.offsetRange, preset.controls.offsetStep, '', value => {
      feature.position = value;
      change();
    });
    reset.addEventListener('click', () => {
      feature.rotation = 0;
      feature.position = feature.offset;
      change();
    });
    settings.append(rotation.label, position.label, parameters,
      element('p', 'feature-description', '方向は長さ1の重みベクトルで表します。反応位置の符号を反転した値がバイアスです。'), reset);
    detail.append(element('h3', '', feature.name + ' の働きを詳しく調べる'), figure, settings);
    const connection = element('label', 'feature-connection');
    const checkbox = element('input', '');
    checkbox.type = 'checkbox';
    checkbox.setAttribute('aria-label', feature.name + ' の特徴を利用する');
    const connectionText = element('span', '');
    checkbox.addEventListener('change', () => {
      feature.enabled = checkbox.checked;
      this.refresh('4つの出力図は同じです。出力層が組み合わせる特徴と、分類領域を見比べましょう。');
    });
    connection.append(checkbox, connectionText);
    row.append(button, connection);
    item.append(row, detail);
    button.addEventListener('click', () => {
      const open = detail.hidden;
      for (const card of this.cards) {
        card.detail.hidden = true;
        card.button.setAttribute('aria-expanded', 'false');
      }
      detail.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
      this.find('hint').textContent = open ? feature.name + ' が反応する領域を、他の特徴と見比べましょう。' : '各特徴の出力図を見比べましょう。';
      this.draw(true);
    });
    return { item, button, row, thumbnail, detail, description, image, direction, parameters, checkbox, connection, connectionText, rotation, position };
  }

  slider(name, range, step, unit, change) {
    const label = element('label', 'feature-slider', name);
    const value = element('output', '');
    const input = element('input', '');
    Object.assign(input, { type: 'range', min: range[0], max: range[1], step });
    input.addEventListener('input', () => change(input.valueAsNumber));
    label.append(value, input);
    return { label, set(number) { input.value = number; value.textContent = format(number) + unit; } };
  }

  refresh(hint) {
    this.experiment.update();
    const { state, features } = this.experiment;
    const samples = sampleFields(state.network, 97);
    const scale = getScale(state.network, 1, Math.SQRT2 - preset.controls.offsetRange[0]);
    const outputScale = getScale(state.network, 2, samples.maximum);
    paintField(this.outputPreview, samples.fields[2][0], samples.size, outputScale, { stride: 3 });
    this.cards.forEach((card, index) => {
      const feature = features[index];
      const neuron = state.network.getNeuron(1, index);
      const values = samples.fields[1][index];
      paintField(card.thumbnail, values, samples.size, scale);
      paintField(card.image, values, samples.size, scale);
      card.direction.setAttribute('transform', 'rotate(' + -(feature.angle + feature.rotation) + ' 50 50)');
      card.description.textContent = feature.rotation || feature.position !== feature.offset
        ? '上の役割は初期設定 · 設定変更済み' : feature.description;
      card.rotation.set(feature.rotation);
      card.position.set(feature.position);
      card.parameters.textContent = 'w₁ = ' + format(neuron.weights[0]) + '　w₂ = ' + format(neuron.weights[1]) + '　b = ' + format(neuron.bias);
      card.checkbox.checked = feature.enabled;
      card.connection.dataset.enabled = String(feature.enabled);
      card.connectionText.textContent = feature.enabled ? '利用する' : '利用しない';
    });
    const { train, test } = evaluateModel(state);
    this.find('score').textContent = '正解率 ' + format(100 * (train.correct + test.correct) / state.data.points.length) +
      '%　·　利用中 ' + features.filter(feature => feature.enabled).length + ' / ' + features.length;
    const weights = state.network.getNeuron(2, 0);
    this.find('formula').textContent = 'z = ' + weights.weights.map((weight, index) =>
      (index && weight >= 0 ? '+' : '') + format(weight) + '×' + features[index].name).join(' ') +
      (weights.bias >= 0 ? ' +' : ' ') + format(weights.bias);
    this.find('hint').textContent = hint;
    this.map.update(samples, state.threshold, 'regions');
    this.preview.update(state.network, samples, [null, scale, outputScale]);
    this.draw(true);
  }

  draw(animate = false) {
    this.map.draw(this.experiment.state.data.points, false);
    this.drawWires(animate);
  }

  drawWires(animate = false) {
    const flow = this.find('flow');
    if (!flow.clientWidth) return;
    const bounds = flow.getBoundingClientRect();
    const center = node => {
      const box = node.getBoundingClientRect();
      return { left: box.left - bounds.left, right: box.right - bounds.left, y: (box.top + box.bottom) / 2 - bounds.top };
    };
    const source = center(this.find('inputs'));
    const target = center(this.find('output'));
    const result = center(this.find('result'));
    const wires = this.find('wires');
    wires.setAttribute('viewBox', '0 0 ' + bounds.width + ' ' + bounds.height);
    const edges = [];
    const connect = (from, to, layerIndex, enabled = true) => {
      const mid = (from.right + to.left) / 2;
      const line = svg('path', { d: 'M' + from.right + ',' + from.y + ' H' + mid + ' V' + to.y + ' H' + to.left,
        class: enabled ? 'feature-wire' : 'feature-wire feature-wire-off' });
      if (enabled) edges.push({ line, layerIndex });
      return line;
    };
    const paths = this.cards.flatMap(({ button, connection, checkbox }) => [
      connect(source, center(button), 0), connect(center(connection), target, 1, checkbox.checked),
    ]);
    paths.push(connect(target, result, 2));
    // Scroll and resize callbacks can run during a wave. Preserve it on unchanged wires.
    const geometry = paths.map(path => path.getAttribute('d') + path.getAttribute('class')).join('|');
    if (geometry !== this.geometry) {
      this.geometry = geometry;
      this.connections = svg('g', {});
      this.connections.append(...paths);
      wires.replaceChildren(this.connections);
    }
    if (animate && wires.clientWidth && !this.flow?.isConnected) {
      this.flow = forwardFlow(this.connections, edges);
    }
  }
}
