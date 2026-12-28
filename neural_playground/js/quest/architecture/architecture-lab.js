import { modelSummary } from '../../core/comparison.js';
import { DISTRIBUTION_ORDER } from '../../core/dataset.js';
import { DecisionMap } from '../../visualization/decision-map.js';
import { datasetThumbnail } from '../activation/figures.js';
import { element, format, makeCard, structureThumbnail } from '../presentation.js';
import { TrainingLab } from '../training-lab.js';
import { architectureExperiments, createArchitectureRun } from './experiments.js';
import { architecturePresets, comparisonGuides, datasetPresets, trainingConfig } from './presets.js';

export class ArchitectureLab extends TrainingLab {
  constructor(root, openTransfer) {
    super(root, openTransfer, 'architecture');
    const { settings, dataEntries, shapeEntries, errors } =
      architectureExperiments(datasetPresets, architecturePresets, trainingConfig);
    this.settings = settings;
    if (!dataEntries.length || !shapeEntries.length) errors.push('実験には有効な分布と構造を1件ずつ指定してください。');
    const errorList = this.find('errors');
    errorList.append(...errors.map(message => element('li', '', message)));
    errorList.hidden = !errors.length;
    const available = dataEntries.length > 0 && shapeEntries.length > 0;
    this.find('apparatus').hidden = !available;
    this.find('transfer').hidden = !available;
    if (!available) return;

    const displayedData = [...dataEntries].sort((a, b) =>
      DISTRIBUTION_ORDER.indexOf(a.preset.pattern) - DISTRIBUTION_ORDER.indexOf(b.preset.pattern));
    this.datasets = this.makeOptions(displayedData, 'datasets', entry => datasetThumbnail(entry.data.points));
    this.shapes = this.makeOptions(shapeEntries, 'shapes', ({ preset }) =>
      structureThumbnail(preset.hiddenLayers, preset.highlightHiddenLayer),
    ({ preset }) => '[' + preset.hiddenLayers.join(', ') + ']　' + preset.description);
    const shapesById = new Map(shapeEntries.map(({ preset }) => [preset.id, preset.hiddenLayers]));
    for (const guide of comparisonGuides) {
      const shapes = guide.shapes.map(id => shapesById.get(id)).filter(Boolean);
      if (shapes.length < 2) continue;
      const row = element('div', '');
      row.append(element('dt', '', guide.title), element('dd', '',
        shapes.map(shape => '[' + shape.join(', ') + ']').join('・') + '。' + guide.description));
      this.find('guide').append(row);
    }
    this.choiceCards = [...this.datasets, ...this.shapes].map(({ card }) => card);
    this.dataset = this.datasets.find(({ preset }) => preset === dataEntries[0].preset);
    this.shape = this.shapes[0];
    const { activation, training } = trainingConfig;
    this.find('fixed').textContent = '共通条件　隠れ層 ' + activation + ' ／ 出力層 Sigmoid ／ ' +
      training.epochs + ' エポック ／ 学習率 ' + training.learningRate + ' ／ バッチサイズ ' + training.batchSize;
    this.resultMaps = ['previous', 'current'].map(key => new DecisionMap(this.find(key + '-map'), { maxSide: 290 }));
    this.prepare();
    this.observe();
    const comparisonObserver = new ResizeObserver(() => this.drawComparisons());
    comparisonObserver.observe(this.find('comparison'));
  }

  makeOptions(entries, key, graphic, description) {
    const items = entries.map(entry => {
      const card = makeCard(entry.preset.name, graphic(entry), description?.(entry));
      const option = { ...entry, card };
      const field = key === 'datasets' ? 'dataset' : 'shape';
      card.addEventListener('click', () => {
        if (this.status === 'running' || this[field] === option) return;
        this[field] = option;
        this.prepare();
      });
      return option;
    });
    this.find(key).append(...items.map(({ card }) => card));
    return items;
  }

  prepare() {
    const run = createArchitectureRun(this.dataset, this.shape.preset, trainingConfig, this.settings);
    this.selection = { layer: 1, index: 0 };
    this.layoutWidth = null;
    this.probe = run.state.data.points[0];
    for (const card of this.choiceCards) card.setAttribute('aria-pressed', card === this.dataset.card || card === this.shape.card);
    const { hiddenNeurons, parameters } = modelSummary(run.state.network);
    const layers = this.shape.preset.hiddenLayers;
    this.find('summary').textContent = '隠れ層 ' + layers.length + '層 ／ 隠れニューロン ' + hiddenNeurons +
      '個 ／ 学習パラメータ ' + parameters + '個';
    this.find('hint').textContent = this.dataset.preset.description;
    this.find('prediction').textContent = this.dataset.preset.description;
    this.find('conditions-note').hidden = !this.current;
    super.prepare(run);
  }

  onComplete() {
    const { state, trainer } = this.run;
    const { train, test } = trainer.history.at(-1);
    this.previous = this.current;
    this.current = {
      dataset: this.dataset.preset,
      shape: this.shape.preset,
      parameters: modelSummary(state.network).parameters,
      accuracy: (train.correct + test.correct) / state.data.points.length,
      loss: train.loss, epochs: trainer.epochs,
      fields: { size: this.samples.size, fields: [this.samples.fields.at(-1)] }, threshold: state.threshold,
      points: state.data.points,
    };
    this.find('conditions-note').hidden = true;
    this.find('comparison').hidden = false;
    this.find('previous').hidden = !this.previous;
    this.find('comparison-note').textContent = !this.previous
      ? '別の構造で学習を完了すると、二つの結果が並びます。'
      : this.previous.dataset.id === this.current.dataset.id
        ? '同じ分布・データで実行した二つの結果です。'
        : '前回と今回ではデータ分布が異なります。構造の差を見るときは、同じ分布で実行しましょう。';
    [this.previous, this.current].forEach((result, index) => {
      if (!result) return;
      const key = ['previous', 'current'][index];
      this.find(key + '-title').textContent = result.dataset.name + ' ／ ' + result.shape.name +
        ' [' + result.shape.hiddenLayers.join(', ') + ']';
      this.find(key + '-stats').textContent = result.parameters + ' パラメータ ／ ' + result.epochs + ' エポック ／ 損失 ' +
        format(result.loss) + ' ／ 全データの正解率 ' + format(result.accuracy * 100) + '%';
      this.resultMaps[index].update(result.fields, result.threshold, 'regions');
    });
    this.drawComparisons();
  }

  drawComparisons() {
    if (this.root.hidden || !this.current) return;
    if (this.previous) this.resultMaps[0].draw(this.previous.points, false);
    this.resultMaps[1].draw(this.current.points, false);
  }

  draw(force = false) {
    super.draw(force);
    if (force) this.drawComparisons();
  }
}
