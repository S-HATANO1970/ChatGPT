import { DEFAULT_COMMON, ComparisonExperiment, ComparisonPlan, modelSummary } from '../core/comparison.js';
import {
  comparisonCsv, comparisonHistoryCsv, DEFAULT_DISPLAY, makeScenario, makeSnapshot, readComparisonFile, trialsCsv,
} from '../core/comparison-files.js?v=05e';
import { COMPARISON_PRESETS } from '../core/comparison-presets.js';
import { datasetDomain, EXPERIMENT_DOMAIN, DISTRIBUTIONS } from '../core/dataset.js';
import { distributionPicker } from './icon-picker.js';
import { experimentDocument, parseExperimentJSON } from '../core/experiment-state.js';
import { evaluateModel } from '../core/metrics.js';
import { RepeatedExperiment } from '../core/repeated-experiment.js?v=05e';
import { validateTraining } from '../core/trainer.js';
import { CompactNetworkView } from '../visualization/compact-network-view.js';
import { DecisionMap } from '../visualization/decision-map.js';
import { disagreementGrid, featureIcon, sampleView } from '../visualization/fields.js';
import { drawLearningCurve } from '../visualization/learning-curve.js';
import { comparisonTable, modelMetricsTable, renderTrialResults, tableRow } from './comparison-results.js';
import { mountComparison } from './comparison-view.js?v=6';
import { COMPARISON_GUIDES } from './experiment-guides.js';
import { downloadText } from './download.js';
import { SlicedRunner } from './sliced-runner.js';

const MODEL_NAMES = ['A', 'B'];
const MODEL_COLORS = ['#694cbc', '#b6502c'];
const DISPLAY_CONTROLS = {
  wide: '#cmp-wide', background: '#cmp-background', points: '#cmp-points', mistakes: '#cmp-mistakes', network: '#cmp-network',
};

function showMessage(node, message = '') {
  node.textContent = message;
  node.hidden = !message;
}

function updateFields(form, values) {
  for (const [key, value] of Object.entries(values)) form.elements.namedItem(key).value = value ?? '';
}

function number(form, name) {
  return form.elements.namedItem(name).valueAsNumber;
}

function options(select, entries) {
  select.replaceChildren(...entries.map(([value, label]) => new Option(label, value)));
}

function downloadJSON(name, data) {
  downloadText(name + '.json', 'application/json;charset=utf-8', JSON.stringify(data, null, 2));
}

export class ComparisonController {
  constructor(root, { openSingle }) {
    this.root = root;
    this.openSingle = openSingle;
    this.comparison = new ComparisonExperiment({ ...DEFAULT_COMMON, dataset: { ...DEFAULT_COMMON.dataset, domain: EXPERIMENT_DOMAIN } });
    this.display = structuredClone(DEFAULT_DISPLAY);
    this.memo = {};
    this.stopEpoch = 60;
    mountComparison(root);
    this.cards = [...root.querySelectorAll('[data-model]')].map(node => ({
      node, map: new DecisionMap(node.querySelector('canvas')), form: node.querySelector('form'),
      diagram: new CompactNetworkView(node.querySelector('.comparison-network'), node.dataset.model),
    }));
    this.difference = new DecisionMap(this.$('#cmp-difference-map'));
    this.runner = new SlicedRunner(() => this.queueRender(), error => this.showError('学習を停止しました。' + error));
    this.trialRunner = new SlicedRunner(() => this.renderTrials(), error => {
      this.trial.cancel();
      this.showError('反復実験を停止しました。' + error);
    });
    this.bindControls();
    this.syncControls();
    this.resize = new ResizeObserver(() => {
      const width = root.clientWidth;
      if (this.width !== width) {
        this.width = width;
        this.queueRender();
      }
    });
    this.resize.observe(root);
  }

  $(selector) {
    return this.root.querySelector(selector);
  }

  form(selector) {
    return this.$(selector);
  }

  showError(message = '') {
    showMessage(this.$('#cmp-error'), message);
  }

  status(message = '') {
    showMessage(this.$('#cmp-status'), message);
  }

  allows(action) {
    return !this.policy || this.policy.allowed.includes(action);
  }

  perform(action) {
    try {
      this.showError();
      action();
    } catch (error) {
      this.showError(error.message);
    }
  }

  bindControls() {
    const common = this.form('#cmp-common-form');
    this.selectPattern = distributionPicker(this.$('#cmp-dataset'), pattern => {
      this.perform(() => this.changePattern(pattern));
      this.selectPattern(this.comparison.common.dataset.pattern);
    });
    const speed = common.elements.speed;
    speed.addEventListener('input', () => {
      this.$('#cmp-training-speed-value').value = speed.value;
    });
    const presets = this.$('#cmp-preset');
    options(presets, COMPARISON_PRESETS.map(({ name }, index) => [index, name]));
    presets.addEventListener('change', () => this.updatePresetNote());
    this.updatePresetNote();
    common.addEventListener('submit', event => {
      event.preventDefault();
      this.perform(() => this.applyCommon(common));
    });
    for (const [index, { form }] of this.cards.entries()) {
      form.elements.override.addEventListener('change', () => this.syncModelFormVisibility(form));
      form.elements.parameterSource.addEventListener('change', () => this.syncModelFormVisibility(form));
      form.addEventListener('submit', event => {
        event.preventDefault();
        this.perform(() => this.applyModel(index, form));
      });
    }
    const target = this.form('#cmp-target');
    target.elements.target.addEventListener('input', () => {
      if (target.elements.target.validity.valid) this.stopEpoch = number(target, 'target');
    });
    target.addEventListener('submit', event => {
      event.preventDefault();
      this.perform(() => this.startTraining('target', [0, 1], number(target, 'target')));
    });
    const repeat = this.form('#cmp-repeat-form');
    updateFields(repeat, { firstSeed: 42, epochs: 60 });
    repeat.addEventListener('submit', event => {
      event.preventDefault();
      this.perform(() => this.startTrials({
        firstSeed: number(repeat, 'firstSeed'), count: Number(repeat.elements.count.value), epochs: number(repeat, 'epochs'),
      }));
    });
    for (const [field, selector] of Object.entries(DISPLAY_CONTROLS)) {
      const control = this.$(selector);
      control.addEventListener('change', () => {
        this.display[field] = control.type === 'checkbox' ? control.checked : control.value;
        this.queueRender();
      });
    }
    this.$('#cmp-series').addEventListener('change', event => {
      this.display.series[Number(event.target.dataset.series)] = event.target.checked;
      this.queueRender();
    });
    this.$('#cmp-difference').addEventListener('toggle', () => this.queueRender());
    this.$('#cmp-memo').addEventListener('input', ({ target }) => {
      this.memo[target.name] = target.value;
    });
    this.root.addEventListener('click', event => {
      const button = event.target.closest('button[data-action]');
      if (!button) return;
      const index = MODEL_NAMES.indexOf(button.closest('[data-model]')?.dataset.model);
      this.perform(() => this.handleButton(button.dataset.action, index));
    });
  }

  handleButton(action, index) {
    const both = [0, 1];
    switch (action) {
      case 'toggle':
        if (this.runner.task) this.runner.stop();
        else this.startTraining('continuous', both);
        break;
      case 'update':
      case 'epoch':
        this.startTraining(action, both);
        break;
      case 'reset':
        this.resetModels(both);
        break;
      case 'local-toggle':
        this.toggleIndividual(index);
        break;
      case 'local-update':
      case 'local-epoch':
        this.startTraining(action.slice(6), [index]);
        break;
      case 'local-reset':
        this.resetModels([index]);
        break;
      case 'copy-ab':
      case 'copy-ba': {
        const from = action === 'copy-ab' ? 0 : 1;
        const to = 1 - from;
        if (!this.allows('transfer') || !this.allows('model' + MODEL_NAMES[to])) break;
        this.remember();
        this.comparison.copy(from, to, this.$('#cmp-copy-mode').value);
        this.conditionsChanged('モデル' + MODEL_NAMES[from] + 'をモデル' + MODEL_NAMES[to] + 'に複製しました。');
        break;
      }
      case 'swap':
        if (!this.allows('transfer') || !this.allows('modelA') || !this.allows('modelB')) break;
        this.remember();
        this.comparison.models.reverse();
        this.conditionsChanged('モデルAとBを入れ替えました。');
        break;
      case 'to-single':
        if (this.allows('transfer')) {
          const { state, trainer } = this.comparison.models[index];
          this.openSingle(experimentDocument(state, trainer), MODEL_NAMES[index]);
        }
        break;
      case 'undo':
        if (!this.undo) break;
        this.loadFile(readComparisonFile(this.undo), false);
        this.undo = null;
        this.renderButtons();
        this.status('直前の条件変更を取り消しました。');
        break;
      case 'preset': {
        if (!this.allows('common') || !this.allows('modelA') || !this.allows('modelB')) break;
        const preset = COMPARISON_PRESETS[Number(this.$('#cmp-preset').value)];
        this.replaceConditions(new ComparisonExperiment({ ...preset.common, dataset: { ...preset.common.dataset, domain: EXPERIMENT_DOMAIN } }, preset.models), preset.name + 'を読み込みました。', preset.epochs);
        break;
      }
      case 'copy-parameters': {
        const { form } = this.cards[index];
        form.elements.parameterSource.value = 'json';
        form.elements.parameters.value = JSON.stringify(this.comparison.models[index].trainer.initialParameters, null, 2);
        this.syncModelFormVisibility(form);
        break;
      }
      case 'files':
        this.runner.stop();
        this.$('#cmp-json').value = this.snapshot();
        showMessage(this.$('#cmp-file-error'));
        this.$('#cmp-files').showModal();
        break;
      case 'close-files':
        this.$('#cmp-files').close();
        break;
      case 'restore':
        try {
          this.loadFile(readComparisonFile(this.$('#cmp-json').value));
          this.$('#cmp-files').close();
        } catch (error) {
          showMessage(this.$('#cmp-file-error'), error.message);
        }
        break;
      case 'download':
        downloadText(this.filename('比較実験') + '.json', 'application/json;charset=utf-8', this.snapshot());
        break;
      case 'scenario':
        downloadJSON(this.filename('学習シナリオ'), makeScenario(this.comparison, {
          id: this.$('#cmp-scenario-id').value, title: this.memo.title ?? '', display: this.display, stopEpoch: this.stopEpoch,
          fixed: this.$('#cmp-lock').checked ? ['common', 'modelA', 'modelB', 'repeat', 'transfer'] : [],
        }));
        break;
      case 'results-csv':
      case 'history-csv':
        if (this.runner.task) {
          this.runner.stop();
          this.status('学習を一時停止し、この時点の結果を書き出しました。');
        }
        if (action === 'results-csv') this.exportCsv('比較結果', comparisonCsv(this.comparison));
        else this.exportCsv('学習履歴', comparisonHistoryCsv(this.comparison));
        break;
      case 'repeat-csv':
        if (this.report) {
          this.renderTrials();
          this.exportCsv('反復実験', trialsCsv(this.report));
        }
        break;
      case 'repeat-stop':
        this.stopTrials();
        break;
    }
  }

  filename(type) {
    const title = this.memo.title?.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 72);
    return title ? title + '-' + type : 'Neural Playground-' + type;
  }

  exportCsv(type, contents) {
    downloadText(this.filename(type) + '.csv', 'text/csv;charset=utf-8', '\uFEFF' + contents);
  }

  snapshot() {
    return JSON.stringify(makeSnapshot(this.comparison, {
      memo: this.memo, display: this.display, stopEpoch: this.stopEpoch, report: this.report ?? null, policy: this.policy ?? null,
    }), null, 2);
  }

  remember() {
    this.undo = this.snapshot();
  }

  loadFile(data, remember = true) {
    if (remember) this.remember();
    this.runner.stop(false);
    this.stopTrials();
    Object.assign(this, data);
    this.conditionsChanged('比較実験を読み込みました。');
    this.renderTrials();
  }

  registerConfiguration(index, state) {
    if (!this.allows('transfer') || !this.allows('model' + MODEL_NAMES[index])) {
      throw new Error('比較実験の条件が固定されているため登録できません。');
    }
    const next = this.comparison.registerConfiguration(index, state);
    this.replaceConditions(next, 'モデル' + MODEL_NAMES[index] + 'の構成を登録し、両モデルを未学習の状態に戻しました。');
    this.trial = null;
    this.report = null;
    this.showError();
    this.renderTrials();
  }

  updatePresetNote() {
    const index = Number(this.$('#cmp-preset').value);
    const preset = COMPARISON_PRESETS[index];
    this.$('#cmp-preset-note').textContent = preset.note + '　観察の目安 ' + preset.epochs + ' エポック。';
    this.$('#cmp-preset-guide').textContent = COMPARISON_GUIDES[index];
  }

  changePattern(pattern) {
    if (!this.allows('common')) return;
    const { common } = this.comparison;
    const { spread, ...dataset } = common.dataset;
    const next = this.comparison.configure({ ...common, dataset: { ...dataset, pattern } });
    this.remember();
    this.comparison = next;
    this.conditionsChanged('データ分布を変更し、両モデルを学習開始前に戻しました。', { preserveDrafts: true });
  }

  applyCommon(form) {
    if (!this.allows('common')) return;
    const before = this.comparison.common;
    const dataset = { ...before.dataset };
    for (const key of ['seed', 'count', 'noise']) dataset[key] = number(form, key);
    dataset.trainRatio = number(form, 'trainRatio') / 100;
    dataset.splitSeed = form.elements.splitSeed.value ? number(form, 'splitSeed') : null;
    const training = validateTraining(Object.fromEntries(
      ['learningRate', 'batchSize', 'shuffleSeed', 'speed'].map(key => [key, number(form, key)]),
    ));
    const threshold = number(form, 'threshold');
    const same = Object.keys(dataset).every(key => before.dataset[key] === dataset[key]) &&
      ['learningRate', 'batchSize', 'shuffleSeed'].every(key => before.training[key] === training[key]) &&
      before.threshold === threshold;
    if (same) {
      if (before.training.speed !== training.speed) {
        this.runner.stop(false);
        before.training.speed = training.speed;
        for (const model of this.comparison.models) model.state.training.speed = training.speed;
        this.status('学習速度を変更しました。');
        this.queueRender();
      }
      return;
    }
    const next = this.comparison.configure({ dataset, training, threshold });
    this.replaceConditions(next, '共通条件を適用しました。両モデルの学習履歴を初期化しました。');
  }

  applyModel(index, form) {
    if (!this.allows('model' + MODEL_NAMES[index])) return;
    const { state, trainer } = this.comparison.models[index];
    const { hiddenLayers, activation, inputFeatures } = state.network;
    const weightSeed = number(form, 'weightSeed');
    const initialization = form.elements.initialization.value;
    const overrides = form.elements.override.checked ?
      { learningRate: number(form, 'learningRate'), batchSize: number(form, 'batchSize') } : null;
    const sameInitialization = state.weightSeed === weightSeed && state.network.initialization === initialization;
    const source = form.elements.parameterSource.value;
    const parameters = source === 'json' ? parseExperimentJSON(form.elements.parameters.value) :
      source === 'keep' && sameInitialization ? trainer.initialParameters : undefined;
    if (source === 'json' && !Array.isArray(parameters)) throw new Error('パラメータのJSON配列を入力してください。');
    const model = this.comparison.createModel({ model: { hiddenLayers, inputFeatures, weightSeed, initialization, activation }, overrides, parameters });
    this.remember();
    this.comparison.models[index] = model;
    this.conditionsChanged('モデル' + MODEL_NAMES[index] + 'の条件を適用しました。');
  }

  replaceConditions(comparison, message, epoch = this.stopEpoch) {
    this.remember();
    this.comparison = comparison;
    this.stopEpoch = epoch;
    this.conditionsChanged(message);
  }

  conditionsChanged(message, { preserveDrafts = false } = {}) {
    this.runner.stop(false);
    this.stopTrials();
    if (!preserveDrafts) this.syncControls();
    this.status(message);
    this.queueRender();
  }

  syncModelFormVisibility(form) {
    const overridden = form.elements.override.checked;
    form.elements.learningRate.disabled = !overridden;
    form.elements.batchSize.disabled = !overridden;
    form.querySelector('.parameter-json').hidden = form.elements.parameterSource.value !== 'json';
  }

  syncControls() {
    const { dataset, training, threshold } = this.comparison.common;
    const form = this.form('#cmp-common-form');
    form.elements.splitSeed.required = dataset.splitSeed !== null;
    form.elements.splitSeed.placeholder = '旧形式の分割';
    const { domain, spread, pattern, ...editableDataset } = dataset;
    this.selectPattern(pattern);
    updateFields(form, { ...editableDataset, ...training, trainRatio: Number((dataset.trainRatio * 100).toPrecision(15)), threshold });
    this.$('#cmp-training-speed-value').value = form.elements.speed.value;
    for (const [index, card] of this.cards.entries()) {
      const { state, overrides } = this.comparison.models[index];
      const { network, weightSeed } = state;
      const { learningRate, batchSize } = state.training;
      updateFields(card.form, {
        learningRate, batchSize,
        weightSeed, initialization: network.initialization, parameterSource: 'keep', parameters: '',
      });
      card.form.elements.override.checked = Boolean(overrides);
      this.syncModelFormVisibility(card.form);
    }
    updateFields(this.form('#cmp-target'), { target: this.stopEpoch });
    this.form('#cmp-target').elements.target.readOnly = this.policy?.stopEpoch !== undefined;
    for (const [field, selector] of Object.entries(DISPLAY_CONTROLS)) {
      const control = this.$(selector);
      if (control.type === 'checkbox') control.checked = this.display[field];
      else control.value = this.display[field];
      control.disabled = !this.allows('display');
    }
    for (const control of this.root.querySelectorAll('[data-series]')) {
      control.checked = this.display.series[Number(control.dataset.series)];
      control.disabled = !this.allows('display');
    }
    for (const node of this.root.querySelectorAll('[data-feature]')) {
      node.hidden = Boolean(this.policy && !this.policy.features.includes(node.dataset.feature));
    }
    for (const node of this.root.querySelectorAll('[data-permission]')) {
      node.disabled = !this.allows(node.dataset.permission);
    }
    for (const node of this.root.querySelectorAll('[data-transfer], #cmp-transfer')) node.hidden = !this.allows('transfer');
    this.$('[data-action="preset"]').disabled = !this.allows('common') || !this.allows('modelA') || !this.allows('modelB');
    this.$('#cmp-scenario-label').hidden = !this.policy;
    for (const input of this.$('#cmp-memo').querySelectorAll('[name]')) input.value = this.memo[input.name] ?? '';
    this.renderButtons();
  }

  startTraining(action, indices, target) {
    if (!this.allows('train') || this.trialRunner.task) return;
    const goal = this.policy?.stopEpoch;
    const trainers = indices.map(index => this.comparison.models[index].trainer)
      .filter(trainer => goal === undefined || trainer.epochs < goal);
    if (goal !== undefined && action === 'continuous') {
      action = 'target';
      target = goal;
    }
    const plan = new ComparisonPlan(trainers, action, target);
    if (!plan.active) {
      this.status('指定エポック数に達しています。');
      return;
    }
    this.status();
    this.runner.start(plan, action === 'continuous' || (this.policy && action === 'target') ? this.comparison.common.training.speed : 0);
  }

  toggleIndividual(index) {
    if (!this.allows('train') || this.trialRunner.task) return;
    const trainer = this.comparison.models[index].trainer;
    const plan = this.runner.task;
    if (!plan) {
      this.startTraining('continuous', [index]);
      return;
    }
    const entry = plan.entries.find(item => item.trainer === trainer);
    if (entry && plan.pending(entry)) {
      plan.entries = plan.entries.filter(item => item !== entry);
      if (!plan.active) this.runner.stop();
      else this.queueRender();
    } else if (this.runner.interval && this.policy?.stopEpoch === undefined) {
      plan.entries.push({ trainer, update: Infinity, epoch: Infinity });
      this.queueRender();
    }
  }

  resetModels(indices) {
    if (!this.allows('train') || this.trialRunner.task) return;
    const trainers = indices.map(index => this.comparison.models[index].trainer);
    const plan = this.runner.task;
    if (plan) {
      plan.entries = plan.entries.filter(entry => !trainers.includes(entry.trainer));
      if (!plan.active) this.runner.stop(false);
    }
    for (const trainer of trainers) trainer.reset();
    this.status('対象モデルを学習開始前の状態に戻しました。');
    this.queueRender();
  }

  startTrials(conditions) {
    if (!this.allows('repeat') || this.trialRunner.task) return;
    const trial = new RepeatedExperiment(this.comparison, conditions);
    this.runner.stop();
    this.trial = trial;
    this.report = trial.report;
    this.trialRunner.start({
      get active() { return trial.report.status === 'running'; },
      step: () => trial.advance(),
    });
    this.renderButtons();
  }

  stopTrials() {
    if (!this.trialRunner.task) return;
    this.trial?.cancel();
    this.trialRunner.stop();
    this.renderButtons();
  }

  renderTrials() {
    const key = this.report;
    const position = key ? key.status + ':' + key.rows.length : '';
    if (this.lastReport !== key || this.lastTrialPosition !== position) {
      renderTrialResults(this.root, key);
      this.lastReport = key;
      this.lastTrialPosition = position;
    }
    this.renderButtons();
  }

  pause() {
    this.runner.stop(false);
    this.stopTrials();
    this.cards.forEach(card => card.diagram.stopForwardFlow());
  }

  queueRender() {
    if (this.frame || this.root.hidden) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      if (!this.root.hidden) this.render();
    });
  }

  renderButtons() {
    const plan = this.runner.task;
    const trialsActive = this.report?.status === 'running';
    const trainingDisabled = !this.allows('train') || trialsActive;
    const control = action => this.$('[data-action="' + action + '"]');
    const updates = this.comparison.models.map(model => model.trainer.updates);
    control('toggle').textContent = plan ? '学習を一時停止' : updates.some(Boolean) ? '両方の学習再開' : '両方の学習開始';
    control('toggle').disabled = trainingDisabled;
    for (const action of ['update', 'epoch', 'reset']) control(action).disabled = trainingDisabled || (Boolean(plan) && action !== 'reset');
    this.$('#cmp-target button').disabled = trainingDisabled || Boolean(plan);
    control('undo').disabled = !this.undo;
    control('repeat-stop').disabled = !trialsActive;
    control('repeat-csv').disabled = !this.report?.rows.length;
    this.$('#cmp-repeat-form button[type="submit"]').disabled = trialsActive || !this.allows('repeat');
    for (const [index, card] of this.cards.entries()) {
      const trainer = this.comparison.models[index].trainer;
      const isRunning = Boolean(plan?.entries.some(entry => entry.trainer === trainer && plan.pending(entry)));
      for (const button of card.node.querySelectorAll('[data-action^="local-"]')) {
        const toggle = button.dataset.action === 'local-toggle';
        button.disabled = trainingDisabled || (Boolean(plan) && (toggle ?
          !isRunning && (!this.runner.interval || this.policy?.stopEpoch !== undefined) :
          button.dataset.action !== 'local-reset'));
        if (toggle) button.textContent = isRunning ? '個別に一時停止' : trainer.updates ? '個別に学習再開' : '個別に学習';
      }
    }
  }

  render() {
    const { common, models } = this.comparison;
    this.renderButtons();
    const { dataset, training } = common;
    const { train, test } = this.comparison.data;
    this.$('#cmp-common-summary').textContent = DISTRIBUTIONS[dataset.pattern] + ' · ' + dataset.count + ' 件（学習 ' +
      train.length + ' ／ テスト ' + test.length + '） · ノイズ ' + dataset.noise + ' · 共通学習率 ' +
      training.learningRate + ' · 共通バッチ ' + training.batchSize + ' · しきい値 ' + common.threshold;
    const differentUpdates = models[0].trainer.updates !== models[1].trainer.updates;
    const differentEpochs = models[0].trainer.epochs !== models[1].trainer.epochs;
    this.$('#cmp-sync').textContent = differentEpochs || differentUpdates ?
      '進み方に差があります（A − B）　更新 ' + (models[0].trainer.updates - models[1].trainer.updates) +
      ' 回、エポック ' + (models[0].trainer.epochs - models[1].trainer.epochs) + '。' :
      '更新回数とエポック数がそろっています。比較の基準はエポック数です。';
    this.$('#cmp-map-key').textContent = {
      probability: '背景の予測確率　青 0 → 白 0.5 → 橙 1',
      regions: '青・橙の背景は各クラスの予測領域',
      boundary: '線は分類しきい値の境界',
    }[this.display.background];
    this.$('#cmp-mistake-key').hidden = !this.display.mistakes || this.display.points === 'none';
    const metrics = models.map((model, index) => this.renderModel(model, this.cards[index]));
    const difference = this.$('#cmp-difference');
    if (difference.open && !difference.hidden) {
      const first = this.cards[0].samples;
      const values = disagreementGrid(first, this.cards[1].samples, common.threshold);
      this.difference.updateDisagreement(values, first.size, first.domain);
      this.difference.draw([], false);
    }
    const table = this.$('#cmp-table');
    if (!table.closest('[data-feature]').hidden) comparisonTable(table, models, metrics);
    this.renderCurves(models);
  }

  renderModel({ state, trainer, overrides }, card) {
    const { network, threshold } = state;
    const wasHidden = card.diagram.container.hidden;
    card.diagram.update(network.sizes, this.display.network);
    const changed = card.state !== state || card.updates !== trainer.updates;
    if (!this.display.network || card.state !== state) card.diagram.stopForwardFlow();
    if (this.display.network && (changed || wasHidden)) card.diagram.playForwardFlow();
    if (card.state !== state) {
      const summary = modelSummary(network);
      card.node.querySelector('[data-features]').replaceChildren(...network.features.map(feature => {
        const item = document.createElement('span');
        item.title = feature.label + '（' + feature.description + '）';
        const icon = featureIcon(feature);
        icon.setAttribute('aria-hidden', 'true');
        item.append(icon, feature.label);
        return item;
      }));
      const layers = network.hiddenLayers;
      const description = layers.length
        ? '隠れ層 ' + layers.length + '層（' + layers.join(' → ') + '） · ' + network.activation
        : '隠れ層なし';
      card.node.querySelector('[data-model-description]').textContent = description + ' · ' + summary.parameters + ' パラメータ';
      card.node.querySelector('[data-training-summary]').textContent = '学習率 ' + state.training.learningRate +
        ' · バッチサイズ ' + state.training.batchSize + (overrides ? '（個別設定）' : '（共通設定）');
      card.node.querySelector('[data-layer-table]').replaceChildren(...summary.layers.map((layer, index) => tableRow([
        index === network.hiddenLayers.length ? '出力層' : '隠れ層 ' + (index + 1),
        layer.inputs, layer.outputs, layer.weights, layer.biases, layer.activation,
      ])));
    }
    const rangeChanged = card.wide !== this.display.wide;
    if (changed || rangeChanged) {
      card.samples = sampleView(network, this.display.wide, false, datasetDomain(state.dataSettings));
      card.wide = this.display.wide;
    }
    if (changed) {
      card.metrics = evaluateModel(state, true);
      card.state = state;
      card.updates = trainer.updates;
      modelMetricsTable(card.node.querySelector('[data-metrics]'), card.metrics);
    }
    if (changed || rangeChanged || card.background !== this.display.background) {
      card.map.update(card.samples, threshold, this.display.background);
      card.background = this.display.background;
    }
    card.node.querySelector('[data-progress]').textContent = trainer.updates + ' 更新 · ' + trainer.epochs + ' エポック';
    const filter = this.display.points;
    const points = filter === 'all' ? card.metrics.points : filter === 'none' ? [] :
      card.metrics.points.filter(point => point.test === (filter === 'test'));
    card.map.draw(points, this.display.mistakes);
    return card.metrics;
  }

  renderCurves(models) {
    const loss = this.$('#cmp-loss');
    const accuracy = this.$('#cmp-accuracy');
    if (loss.closest('[data-feature]').hidden) return;
    const histories = models.map(model => model.trainer.history);
    const key = this.display.series.join() + ':' + loss.clientWidth + ':' + histories.map(history => history.length).join();
    if (this.curveKey === key && this.curveHistory?.every((history, index) => history === histories[index])) return;
    this.curveKey = key;
    this.curveHistory = histories;
    const series = histories.flatMap((history, model) => ['train', 'test'].map((key, split) => ({
      history, key, stroke: MODEL_COLORS[model], dash: split ? [5, 3] : [],
    }))).filter((_, index) => this.display.series[index]);
    const longest = histories.reduce((first, second) => first.length >= second.length ? first : second);
    drawLearningCurve(loss, longest, 'loss', series);
    drawLearningCurve(accuracy, longest, 'accuracy', series);
  }
}
