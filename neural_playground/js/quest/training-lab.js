import { evaluateModel } from '../core/metrics.js';
import { singleCourseTransfer } from '../course/course-transfer.js';
import { SlicedRunner } from '../ui/sliced-runner.js';
import { DecisionMap } from '../visualization/decision-map.js';
import { FieldPreview } from '../visualization/field-preview.js';
import { paintField, sampleFields } from '../visualization/fields.js';
import { drawLearningCurve } from '../visualization/learning-curve.js';
import { identifyNeuron, NetworkView } from '../visualization/network-view.js';
import { element, fieldScales, format } from './presentation.js';

export function mountTrainingWorkspace(root, prefix) {
  const view = document.getElementById('quest-training-template').content.cloneNode(true);
  for (const node of view.querySelectorAll('[id], [aria-labelledby]')) {
    if (node.id) node.id = node.id.replace(/^quest-/, prefix + '-');
    if (node.hasAttribute('aria-labelledby')) {
      node.setAttribute('aria-labelledby', node.getAttribute('aria-labelledby').replace(/^quest-/, prefix + '-'));
    }
  }
  root.querySelector('[data-training-workspace]').append(view);
}

const labels = { ready: '実験条件の設定中', running: '学習実行中', paused: '一時停止中', complete: '学習完了' };
const startLabels = { ready: '実験開始', running: '一時停止', paused: '再開', complete: 'もう一度実験' };

export class TrainingLab {
  constructor(root, openTransfer, prefix) {
    this.root = root;
    this.find = id => root.querySelector('#' + prefix + '-' + id);
    this.networkContainer = this.find('network');
    this.mapCanvas = this.find('map');
    this.lossCanvas = this.find('loss-curve');
    this.map = new DecisionMap(this.mapCanvas);
    this.preview = new FieldPreview(this.map, this.find('result-title'));
    this.network = new NetworkView(this.networkContainer, (layer, index) => {
      this.selection = { layer, index };
      this.network.playForwardFlow();
      this.renderDetail();
    }, undefined, this.preview);
    this.find('transfer').addEventListener('click', () => {
      openTransfer({ ...singleCourseTransfer(this.run.state, this.run.trainer), origin: '探求ラボ' });
    });
    this.runner = new SlicedRunner(() => this.refresh(), message => {
      this.find('run-error').textContent = '学習を停止しました。' + message;
      this.find('run-error').hidden = false;
      this.failed = true;
      this.status = 'paused';
    });
    this.find('run-toggle').addEventListener('click', () => this.toggleRun());
    this.find('run-reset').addEventListener('click', () => this.prepare());
  }

  observe() {
    const observer = new ResizeObserver(() => this.draw());
    observer.observe(this.networkContainer);
    observer.observe(this.mapCanvas);
    observer.observe(this.lossCanvas);
  }

  prepare(run) {
    this.preview.clear();
    this.runner.stop(false);
    this.run = run;
    this.status = 'ready';
    this.failed = false;
    this.find('run-error').hidden = true;
    this.refresh();
  }

  toggleRun() {
    if (this.status === 'running') {
      this.pause();
      return;
    }
    if (this.failed) return;
    if (this.status === 'complete') this.prepare();
    const starting = this.status === 'ready';
    this.status = 'running';
    this.runner.start(this.run, this.run.updatesPerSecond, this.run.intervalMs);
    if (starting) this.find('run-controls').scrollIntoView({ block: 'start' });
  }

  pause() {
    if (this.status !== 'running') return;
    this.status = 'paused';
    this.runner.stop();
  }

  refresh() {
    const { state, trainer, epochs, active } = this.run;
    const finished = this.status === 'running' && !active;
    if (finished) this.status = 'complete';
    const running = this.status === 'running';
    const ready = this.status === 'ready';
    for (const card of this.choiceCards) card.disabled = running;
    const toggle = this.find('run-toggle');
    toggle.disabled = this.failed;
    if (toggle.textContent !== startLabels[this.status]) toggle.textContent = startLabels[this.status];
    this.find('run-reset').disabled = ready;
    const status = this.find('run-status');
    if (status.textContent !== labels[this.status]) status.textContent = labels[this.status];
    this.find('transfer').disabled = running || this.failed;
    this.find('progress').max = epochs;
    this.find('progress').value = trainer.epochs;
    this.find('epoch').textContent = trainer.epochs + ' / ' + epochs;
    this.find('map-note').textContent = ready
      ? '実験を始めると、点の上にモデルの予測が表示されます。'
      : '背景の色はモデルの予測、丸い点は実際のクラスです。';
    this.find('boundary-key').hidden = ready;
    this.find('loss-panel').hidden = ready;

    const { network, threshold, data } = state;
    this.samples = sampleFields(network, 65);
    this.scales = fieldScales(network);
    this.map.update(this.samples, threshold, ready ? 'data' : 'regions');
    this.points = data.points.map(point => ({ ...point, marked: point === this.probe }));
    if (ready) {
      this.find('loss').textContent = '—';
      this.find('score').textContent = '—';
    } else {
      const { train, test } = evaluateModel(state);
      const correct = train.correct + test.correct;
      this.find('loss').textContent = format(train.loss);
      this.find('score').textContent = format(100 * correct / data.points.length) + '%（' +
        correct + ' / ' + data.points.length + ' 点）';
    }
    this.draw(true);
    if (finished) this.onComplete?.();
  }

  draw(force = false) {
    if (this.root.hidden || !this.run) return;
    const { network } = this.run.state;
    const width = this.networkContainer.clientWidth;
    if (width !== this.layoutWidth) {
      this.layoutWidth = width;
      this.network.layout(network);
      force = true;
    }
    if (force) {
      this.network.update(network, this.samples, this.scales);
      this.network.playForwardFlow();
      this.renderDetail();
    }
    const chartWidth = this.mapCanvas.clientWidth;
    if (force || chartWidth !== this.chartWidth) {
      this.chartWidth = chartWidth;
      this.preview.update(network, this.samples, this.scales);
      this.map.draw(this.points, false);
    }
    const lossWidth = this.lossCanvas.clientWidth;
    if (lossWidth && (force || lossWidth !== this.lossWidth)) {
      this.lossWidth = lossWidth;
      const { history } = this.run.trainer;
      drawLearningCurve(this.lossCanvas, history, 'loss', [
        { key: 'train', stroke: '#694cbc', dash: [], history },
      ]);
    }
  }

  renderDetail() {
    const { layer, index } = this.selection;
    const { network } = this.run.state;
    const { x1, x2 } = this.probe;
    const logits = network.sizes.slice(1).map(size => new Float64Array(size));
    const values = network.forward(x1, x2, network.createBuffer(), logits);
    const { name, activation } = identifyNeuron(network, layer, index);
    this.network.markSelection(this.selection);
    this.find('neuron-name').textContent = name;
    this.find('neuron-function').textContent = activation === 'Linear' ? '活性化なし（Identity）' : activation;
    this.find('probe').textContent = '分類図の四角で囲んだ観察点　(x1, x2) = (' + format(x1) + ', ' + format(x2) + ')';

    const rows = [];
    if (layer > 0) {
      const { weights, bias } = network.getNeuron(layer, index);
      const inputs = Array.from(values[layer - 1]);
      rows.push(
        ['前の層から来る値', inputs.map((value, position) =>
          (layer === 1 ? 'x' : 'N') + (position + 1) + ' = ' + format(value)).join('　')],
        ['重み（入力と同じ順序）', weights.map(format).join('　')],
        ['バイアス', format(bias)],
        ['変換前 z（重み付き和 ＋ バイアス）', format(logits[layer - 1][index])],
      );
    }
    rows.push([layer === 0 ? '入力値' : '変換後 f(z)', format(values[layer][index])]);
    this.find('calculation').replaceChildren(...rows.map(([title, value]) => {
      const row = element('div', 'quest-calc-row');
      row.append(element('dt', '', title), element('dd', '', value));
      return row;
    }));

    const scale = this.scales[layer];
    paintField(this.find('neuron-map'), this.samples.fields[layer][index], this.samples.size, scale);
    this.find('neuron-gradient').style.background =
      'linear-gradient(90deg, ' + scale.colors.map(color => 'rgb(' + color.join(' ') + ')').join(', ') + ')';
    this.find('neuron-scale').replaceChildren(...[scale.min, (scale.min + scale.max) / 2, scale.max]
      .map(value => element('span', '', format(value))));
  }
}
