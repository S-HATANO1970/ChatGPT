import { modelSummary } from '../core/comparison.js';
import { datasetDomain, EXPERIMENT_DOMAIN, generateDataset } from '../core/dataset.js';
import { activationPicker, distributionPicker } from './icon-picker.js';
import { createExperiment, DEFAULT_CONDITIONS, restoreExperiment, serializeExperiment } from '../core/experiment-state.js';
import { evaluateModel } from '../core/metrics.js';
import { MAX_LAYERS, MAX_NEURONS, NeuralNetwork, PARAMETER_LIMIT } from '../core/neural-network.js';
import { validateSeed } from '../core/random.js';
import { Trainer, validateTraining } from '../core/trainer.js';
import { DecisionMap } from '../visualization/decision-map.js';
import { FieldPreview } from '../visualization/field-preview.js';
import { getScale, paintField, sampleView } from '../visualization/fields.js';
import { identifyNeuron, NetworkView } from '../visualization/network-view.js';
import { downloadText } from './download.js';
import { TrainingPanel } from './training-panel.js';

const $ = id => document.getElementById(id);
const SETTINGS = ['dataset', 'seed', 'regenerate', 'activation', 'layers', 'reset'];
const OPTIONS = [...SETTINGS, 'parameters', 'json', 'mapMode', 'mistakes', 'training', 'pointFilter', 'compare', 'threshold'];
const PANELS = ['network', 'detail', 'result', 'evaluation'];
const DATA_FIELDS = [['dataset-count', 'count'], ['dataset-noise', 'noise'], ['seed', 'seed']];

function status(element, message = '') {
  element.textContent = message;
  element.hidden = message === '';
}

function scaleNumber(value) {
  if (value !== 0 && (Math.abs(value) >= 1e4 || Math.abs(value) < 0.001)) return value.toExponential(2);
  return String(Number(value.toPrecision(3)));
}

export class ExperimentController {
  constructor({
    conditions = DEFAULT_CONDITIONS,
    controls = OPTIONS,
    panels = PANELS,
  } = {}) {
    this.state = createExperiment({ ...conditions, dataset: { ...conditions.dataset, domain: EXPERIMENT_DOMAIN } });
    this.parameterBaseline = this.state.network.getParameters();
    this.controls = new Set(controls);
    this.initializationPending = false;
    this.layoutDirty = true;
    this.mapMode = 'probability';
    this.modelView = 'current';
    this.selection = this.defaultSelection();
    this.decisionMap = new DecisionMap($('decision-map'));
    this.preview = new FieldPreview(this.decisionMap, $('result-heading'));
    this.networkView = new NetworkView($('network'), (layer, index) => this.selectNeuron(layer, index), {
      keepEmptyFrames: true,
      toggleFeature: id => this.toggleFeature(id),
      layerControls: (index, size) => this.stepControls('隠れ層 ' + (index + 1) + ' のニューロン数', size + '個', size > 1, size < MAX_NEURONS, delta => {
        const layers = [...this.state.network.hiddenLayers];
        layers[index] += delta;
        this.setArchitecture(layers);
      }),
    }, this.preview);
    this.chart = $('decision-map');
    this.selectPattern = distributionPicker($('dataset'), pattern => this.setDataset({ pattern }));
    for (const name of PANELS) $(name + '-panel').hidden = !panels.includes(name);
    $('network-panel').parentElement.hidden = !panels.includes('network') && !panels.includes('detail');
    for (const [name, element] of [
      ['dataset', $('dataset')],
      ['seed', $('seed').closest('label')],
      ['regenerate', $('regenerate')],
      ['activation', $('activation')],
      ['layers', $('structure-controls')],
      ['reset', $('reset')],
      ['parameters', $('parameters').parentElement],
      ['json', $('json-open')],
      ['mapMode', $('map-controls')],
      ['mapMode', $('show-boundary').closest('label')],
      ['mapMode', $('wide-view').closest('label')],
      ['mistakes', $('mistakes').closest('label')],
      ['training', $('training-panel')],
      ['pointFilter', $('point-filter').closest('label')],
      ['compare', $('model-view-label')],
      ['threshold', $('single-threshold').closest('label')],
    ]) {
      if (!this.controls.has(name)) element.hidden = true;
    }
    $('data-controls').hidden = !['dataset', 'seed', 'regenerate'].some(name => this.controls.has(name));
    $('clear-inputs').hidden = !this.controls.has('layers');
    $('clear-inputs').onclick = () => this.clearInputs();
    $('settings-heading').closest('section').hidden = !SETTINGS.some(name => this.controls.has(name));
    $('map-controls').parentElement.hidden = !this.controls.has('mapMode') && !this.controls.has('mistakes');
    this.bindControls();
    this.trainingPanel = new TrainingPanel(this);
    this.trainingPanel.syncConditions(this.state);
    this.trainer = new Trainer(this.state);
    this.syncSettings();
    this.renderDetailControls();

    const network = $('network');
    let previousNetworkWidth = -1;
    let previousChartWidth = -1;
    let previousCurveWidth = -1;
    this.resize = new ResizeObserver(() => {
      const networkWidth = network.clientWidth;
      const chartWidth = this.chart.clientWidth;
      const curveWidth = $('loss-curve').clientWidth;
      if (networkWidth !== previousNetworkWidth) {
        previousNetworkWidth = networkWidth;
        this.layoutDirty = true;
        this.queueRender();
      }
      if (chartWidth !== previousChartWidth) {
        previousChartWidth = chartWidth;
        this.queueRender();
      }
      if (curveWidth !== previousCurveWidth) {
        previousCurveWidth = curveWidth;
        this.queueRender();
      }
    });
    this.resize.observe(network);
    this.resize.observe(this.chart);
    this.resize.observe($('loss-curve'));
    this.queueRender();
  }

  defaultSelection() {
    return { layer: 1, index: 0 };
  }

  bindControls() {
    const dataForm = $('data-controls');
    for (const eventName of ['input', 'change']) {
      dataForm.addEventListener(eventName, () => this.updateSettingsHighlight());
    }
    dataForm.addEventListener('submit', event => {
      event.preventDefault();
      this.setDataset(Object.fromEntries(DATA_FIELDS.map(([id, key]) => [key, $(id).valueAsNumber])));
    });
    $('seed').addEventListener('change', () => {
      if (!this.controls.has('regenerate')) this.setDataset({ seed: $('seed').valueAsNumber });
    });
    this.selectActivation = activationPicker($('activation'), activation => {
      const { network, weightSeed } = this.state;
      if (activation === network.activation) return;
      const replacement = new NeuralNetwork(network.hiddenLayers, activation, weightSeed, network.initialization, network.inputFeatures);
      replacement.setParameters(network.getParameters());
      this.state.network = replacement;
      this.renderDetailControls();
      this.beginExperiment();
      this.updateSettingsHighlight(true);
      this.announce('活性化関数を変更しました。');
    });
    $('reset').addEventListener('click', () => {
      this.state.network.reset(this.state.weightSeed);
      this.parameterBaseline = this.state.network.getParameters();
      this.renderDetailControls();
      this.beginExperiment();
      this.updateSettingsHighlight(false);
      this.announce('パラメータを初期化しました。');
    });
    for (const mode of ['probability', 'regions']) {
      $(mode).addEventListener('click', () => {
        this.mapMode = mode;
        $('probability').setAttribute('aria-pressed', mode === 'probability');
        $('regions').setAttribute('aria-pressed', mode === 'regions');
        $('probability-legend').hidden = mode !== 'probability';
        $('region-legend').hidden = mode !== 'regions';
        this.mapDirty = true;
        this.queueRender();
      });
    }
    $('show-boundary').addEventListener('change', () => {
      this.mapDirty = true;
      this.queueRender();
    });
    $('wide-view').addEventListener('change', () => {
      this.samples = this.before = null;
      this.mapDirty = true;
      this.queueRender();
    });
    $('mistakes').addEventListener('change', () => {
      this.queueRender();
    });
    $('point-filter').addEventListener('change', () => this.queueRender());
    $('model-view').addEventListener('change', () => this.selectModel($('model-view').value));
    const threshold = $('single-threshold');
    threshold.addEventListener('input', () => threshold.setCustomValidity(''));
    threshold.addEventListener('change', () => {
      const value = threshold.valueAsNumber;
      if (!(value > 0 && value < 1)) {
        threshold.setCustomValidity('分類しきい値は0より大きく、1より小さい値を指定してください。');
        threshold.reportValidity();
        return;
      }
      if (value === this.state.threshold) return;
      this.state.threshold = value;
      this.beginExperiment();
      this.announce('分類しきい値を適用し、学習回数と履歴を初期化しました。');
    });

    const dialog = $('json-dialog');
    $('json-open').addEventListener('click', () => {
      this.trainingPanel.runner.pause();
      $('json-text').value = this.emptyInputs ? '' : serializeExperiment(this.state, this.trainer);
      $('json-download').disabled = Boolean(this.emptyInputs);
      status($('json-error'));
      dialog.showModal();
    });
    $('json-close').addEventListener('click', () => dialog.close());
    $('json-download').addEventListener('click', () => {
      downloadText('classification-experiment.json', 'application/json', serializeExperiment(this.state, this.trainer));
    });
    $('json-restore').addEventListener('click', () => {
      let restored;
      try {
        restored = restoreExperiment($('json-text').value);
      } catch (error) {
        status($('json-error'), error.message);
        return;
      }
      this.loadState(restored);
      dialog.close();
      this.announce('実験条件を復元しました。');
    });
  }

  announce(message) {
    $('announcement').textContent = message;
  }

  updateSettingsHighlight(pending = this.initializationPending) {
    this.initializationPending = pending;
    const editedData = this.controls.has('regenerate') && DATA_FIELDS.some(([id, key]) => {
      const input = $(id);
      return input.validity.valid && input.valueAsNumber !== this.state.dataSettings[key];
    });
    $('regenerate').classList.toggle('settings-next-action', editedData);
    $('reset').classList.toggle('settings-next-action', !editedData && pending && this.controls.has('reset'));
  }

  loadState(state) {
    this.setEmptyInputs(false);
    this.state = state;
    const { network, weightSeed } = state;
    this.parameterBaseline = new NeuralNetwork(network.hiddenLayers, network.activation, weightSeed,
      network.initialization, network.inputFeatures).getParameters();
    this.selection = this.defaultSelection();
    this.layoutDirty = true;
    this.syncSettings();
    this.trainingPanel.syncConditions(state);
    this.renderDetailControls();
    this.beginExperiment(state.checkpoint);
    this.updateSettingsHighlight(false);
  }

  applyPreset(conditions) {
    this.loadState(createExperiment(conditions));
    this.announce('実験プリセットを読み込みました。');
  }

  applyTrainingConditions({ trainRatio, splitSeed, weightSeed, ...values }) {
    const { dataSettings, training } = this.state;
    const nextTraining = validateTraining({ ...values, speed: training.speed });
    const nextWeightSeed = validateSeed(weightSeed);
    const sameSplit = dataSettings.trainRatio === trainRatio && dataSettings.splitSeed === splitSeed;
    const sameTraining = ['learningRate', 'batchSize', 'shuffleSeed'].every(key => training[key] === nextTraining[key]);
    if (sameSplit && sameTraining && this.state.weightSeed === nextWeightSeed) {
      this.trainingPanel.showError('');
      return;
    }
    const nextDataSettings = { ...dataSettings, trainRatio, splitSeed };
    const data = sameSplit ? this.state.data : generateDataset(nextDataSettings);
    Object.assign(this.state, { dataSettings: nextDataSettings, data, training: nextTraining, weightSeed: nextWeightSeed });
    this.beginExperiment();
    this.updateSettingsHighlight(true);
    this.announce('学習条件を適用し、学習回数と履歴を初期化しました。');
  }

  beginExperiment(checkpoint) {
    this.preview.clear();
    this.trainingPanel.runner.cancel();
    this.trainer = new Trainer(this.state, checkpoint);
    this.trainingPanel.syncConditions(this.state);
    this.before = null;
    this.trainingPanel.showError('');
    this.selectModel('current');
    this.refreshTraining();
  }

  selectModel(view) {
    this.modelView = view;
    $('model-view').value = view;
    this.mapDirty = true;
    this.queueRender();
  }

  refreshTraining() {
    this.invalidateModel();
    this.trainingPanel.renderProgress(this.trainer);
    const locked = Boolean(this.trainingPanel.runner.mode);
    $('clear-inputs').disabled = locked || this.emptyInputs;
    this.networkView.setStructureLocked(locked);
    $('layer-count').querySelectorAll('button').forEach(button => { button.disabled = locked || button.dataset.limit === 'true'; });
    const { layer, index } = this.selection;
    if (layer === 0) return;
    const { weights, bias } = this.state.network.getNeuron(layer, index);
    const values = [...weights, bias];
    const active = Boolean(this.trainingPanel.runner.mode);
    $('parameters').querySelectorAll('input').forEach((control, input) => {
      const wasActive = control.readOnly;
      control.readOnly = active;
      if (active || wasActive || control !== document.activeElement) {
        control.value = values[input];
        control.removeAttribute('aria-invalid');
      }
    });
    if (!$('parameters').querySelector('[aria-invalid="true"]')) status($('parameter-error'));
  }

  hasParameterChanges() {
    // 学習履歴は分布変更や手動編集でもリセットされるため、初期化時の値と比較する。
    return this.trainer.updates > 0 || this.parameterBaseline.some((layer, i) =>
      layer.some(({ weights, bias }, j) => {
        const current = this.state.network.getNeuron(i + 1, j);
        return bias !== current.bias || weights.some((weight, k) => weight !== current.weights[k]);
      }));
  }

  setDataset(changes) {
    const changed = Object.entries(changes).some(([key, value]) => value !== this.state.dataSettings[key]);
    const highlightReset = changes.pattern !== undefined && changed
      ? this.hasParameterChanges()
      : this.initializationPending || changed;
    const dataSettings = { ...this.state.dataSettings, ...changes };
    try {
      const data = generateDataset(dataSettings);
      Object.assign(this.state, { dataSettings, data });
      status($('settings-error'));
      this.beginExperiment();
      this.updateSettingsHighlight(highlightReset);
      this.announce('データを再生成しました。');
    } catch (error) {
      this.selectPattern(this.state.dataSettings.pattern);
      status($('settings-error'), error.message);
    }
  }

  setArchitecture(hiddenLayers, inputFeatures) {
    if (this.trainingPanel.runner.mode || !this.controls.has('layers')) return;
    if (inputFeatures) this.setEmptyInputs(false);
    inputFeatures ??= this.state.network.inputFeatures;
    const wasOutput = this.selection.layer === this.state.network.sizes.length - 1;
    const { network, weightSeed } = this.state;
    this.state.network = new NeuralNetwork(hiddenLayers, network.activation, weightSeed, network.initialization, inputFeatures);
    this.parameterBaseline = this.state.network.getParameters();
    const { sizes } = this.state.network;
    const layer = wasOutput ? sizes.length - 1 : Math.min(this.selection.layer, sizes.length - 1);
    this.selection = { layer, index: Math.min(this.selection.index, sizes[layer] - 1) };
    this.layoutDirty = true;
    this.renderLayerControls();
    this.renderDetailControls();
    this.beginExperiment();
    this.updateSettingsHighlight(false);
    this.announce('構成を変更し、パラメータを初期化しました。');
  }

  syncSettings() {
    this.selectPattern(this.state.dataSettings.pattern);
    for (const [id, key] of DATA_FIELDS) $(id).value = this.state.dataSettings[key];
    this.selectActivation(this.state.network.activation);
    $('single-threshold').setCustomValidity('');
    $('single-threshold').value = this.state.threshold;
    status($('settings-error'));
    this.renderLayerControls();
  }

  setEmptyInputs(empty) {
    this.emptyInputs = empty;
    document.querySelectorAll('[data-register]').forEach(button => { button.disabled = empty; });
    $('register-message').textContent = '';
    $('single-experiment').classList.toggle('empty-inputs', empty);
    $('clear-inputs').disabled = empty;
    $('training-toggle').disabled = empty;
    $('training-reset').disabled = empty;
  }

  clearInputs() {
    if (this.trainingPanel.runner.mode || !this.controls.has('layers')) return;
    this.setEmptyInputs(true);
    this.layoutDirty = true;
    this.renderLayerControls();
    this.beginExperiment();
    this.announce('入力を全解除しました。入力特徴量を選んでください。');
  }

  toggleFeature(id) {
    const { hiddenLayers } = this.state.network;
    const inputFeatures = this.emptyInputs ? [] : this.state.network.inputFeatures;
    if (inputFeatures.includes(id)) {
      if (inputFeatures.length === 1) return this.clearInputs();
      return this.setArchitecture(hiddenLayers, inputFeatures.filter(feature => feature !== id));
    }
    this.setArchitecture(hiddenLayers, [...inputFeatures, id]);
  }

  stepControls(label, value, decrease, increase, action) {
    const group = document.createElement('div');
    group.className = 'structure-step';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', label);
    const button = (delta, allowed) => {
      const control = document.createElement('button');
      control.type = 'button';
      control.textContent = delta < 0 ? '−' : '＋';
      control.setAttribute('aria-label', label + (delta < 0 ? 'を減らす' : 'を増やす'));
      control.dataset.limit = String(!allowed);
      control.disabled = !allowed;
      control.addEventListener('click', () => action(delta));
      return control;
    };
    group.append(button(-1, decrease), value, button(1, increase));
    return group;
  }

  renderLayerControls() {
    const { network } = this.state;
    const { hiddenLayers, sizes } = network;
    const { hiddenNeurons, parameters } = modelSummary(network);
    $('layer-count').replaceChildren(this.stepControls('隠れ層数', hiddenLayers.length + '層',
      hiddenLayers.length > 0, hiddenLayers.length < MAX_LAYERS,
      delta => this.setArchitecture(delta > 0 ? [...hiddenLayers, 2] : hiddenLayers.slice(0, -1))));
    $('structure-summary').textContent = this.emptyInputs ? '入力 0個 ／ 学習するには入力特徴量を選んでください。' :
      sizes.join(' → ') + ' ／ 入力 ' + sizes[0] + '個 ／ 隠れニューロン ' +
      hiddenNeurons + '個 ／ 学習パラメータ ' + parameters + '個' +
      (hiddenLayers.length ? '' : ' ／ 選んだ特徴量でロジスティック回帰');
    $('activation').disabled = hiddenLayers.length === 0;
  }

  selectNeuron(layer, index) {
    this.selection = { layer, index };
    this.networkView.playForwardFlow();
    this.renderDetailControls();
    this.queueRender();
  }

  renderDetailControls() {
    const { network } = this.state;
    const { layer, index } = this.selection;
    const details = identifyNeuron(network, layer, index);
    $('neuron-name').textContent = details.name;
    $('neuron-activation').textContent = details.activation;
    status($('parameter-error'));
    const panel = $('parameters');
    if (layer === 0) {
      panel.textContent = '入力値をそのまま次の層に渡します。';
      return;
    }
    const { weights, bias } = network.getNeuron(layer, index);
    const controls = [...weights, bias].map((value, input) => {
      const isBias = input === weights.length;
      const label = document.createElement('label');
      label.className = 'parameter-row';
      const source = layer === 1 ? network.features[input]?.label : '前の層の ' + (input + 1);
      label.append(isBias ? 'バイアス' : source + ' の重み');
      const control = document.createElement('input');
      control.type = 'number';
      control.step = 'any';
      control.min = -PARAMETER_LIMIT;
      control.max = PARAMETER_LIMIT;
      control.required = true;
      control.value = value;
      control.readOnly = Boolean(this.trainingPanel.runner.mode);
      control.addEventListener('input', () => {
        const valid = control.validity.valid && Number.isFinite(control.valueAsNumber);
        control.setAttribute('aria-invalid', !valid);
        if (valid && !control.readOnly) {
          network.setParameter(layer, index, isBias ? null : input, control.valueAsNumber);
          this.beginExperiment();
        }
        const invalid = panel.querySelector('[aria-invalid="true"]');
        status($('parameter-error'), invalid ? '−1000000〜1000000 の数値を入力してください。' : '');
      });
      label.append(control);
      return label;
    });
    panel.replaceChildren(...controls);
  }

  invalidateModel() {
    this.samples = null;
    this.results = null;
    this.queueRender();
  }

  queueRender() {
    const root = $('single-experiment');
    if (this.frame || root.hidden) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      if (!root.hidden) this.render();
    });
  }

  render() {
    const { network, threshold } = this.state;
    const updateFields = !this.samples;
    const wide = $('wide-view').checked;
    const domain = datasetDomain(this.state.dataSettings);
    const networkVisible = !$('network-panel').hidden;
    const detailVisible = !$('detail-panel').hidden;
    const resultVisible = !$('result-panel').hidden;
    if (!this.samples && (networkVisible || detailVisible || resultVisible)) this.samples = sampleView(network, wide, true, domain);

    if (networkVisible) {
      if (this.layoutDirty) {
        this.networkView.layout(network, this.controls.has('layers'), this.emptyInputs);
        this.networkView.setStructureLocked(Boolean(this.trainingPanel.runner.mode));
      }
      if (updateFields || this.layoutDirty) {
        this.networkView.update(network, this.samples);
        this.networkView.playForwardFlow();
      }
      this.networkView.markSelection(this.selection);
    }
    this.layoutDirty = false;
    if (detailVisible && !this.emptyInputs) this.renderNeuronMap();
    if (!resultVisible && $('evaluation-panel').hidden) return;

    const showInitial = this.modelView === 'initial';
    if (showInitial && !this.before) {
      const initial = this.trainer.initialState();
      this.before = {
        results: evaluateModel(initial, true),
        samples: resultVisible ? sampleView(initial.network, wide, false, domain) : null,
      };
    }
    this.results ??= evaluateModel(this.state, true);
    const metrics = showInitial ? this.before.results : this.results;
    if (!this.emptyInputs && !$('evaluation-panel').hidden) this.trainingPanel.renderEvaluation(this.trainer, metrics, showInitial);
    if (resultVisible) {
      if (this.mapDirty || (updateFields && !showInitial)) {
        this.decisionMap.update(showInitial ? this.before.samples : this.samples, threshold, this.emptyInputs ? 'data' : this.mapMode);
        this.decisionMap.showBoundary = !this.emptyInputs && $('show-boundary').checked;
        $('boundary-label').parentElement.hidden = !$('show-boundary').checked;
      }
      const { points, train, test } = metrics;
      const correct = train.correct + test.correct;
      $('accuracy').value = (100 * correct / points.length).toFixed(1) + '%';
      $('accuracy-count').textContent = correct + ' / ' + points.length + ' 件が正解';
      const filter = $('point-filter').value;
      const plotted = filter === 'all' ? points : filter === 'none' ? [] :
        points.filter(point => point.test === (filter === 'test'));
      $('train-key').hidden = !train.count || filter === 'test' || filter === 'none';
      $('split-key').hidden = !test.count || filter === 'train' || filter === 'none';
      $('mistake-key').hidden = !$('mistakes').checked || filter === 'none';
      $('boundary-label').textContent = '分類境界（しきい値 ' + threshold + '）';
      if (!this.preview.active) {
        this.chart.setAttribute('aria-label', this.emptyInputs ? '入力未選択。データ点の散布図。' :
          '入力 x1 と x2 の散布図と分類境界。しきい値 ' + threshold + '。');
      }
      $('region-legend').textContent = '青はクラス 0、橙はクラス 1 の予測領域です。分類のしきい値は ' + threshold + ' です。';
      this.preview.update(network, this.samples);
      this.decisionMap.draw(plotted, !this.emptyInputs && $('mistakes').checked);
    }
    this.mapDirty = false;
  }

  renderNeuronMap() {
    const { network } = this.state;
    const { layer, index } = this.selection;
    const { size, fields, maximum } = this.samples;
    const scale = getScale(network, layer, maximum, index, this.samples.domain);
    paintField($('neuron-map'), fields[layer][index], size, scale);
    const { min, max, colors } = scale;
    $('neuron-gradient').style.background = 'linear-gradient(90deg, ' +
      colors.map(color => 'rgb(' + color.join(', ') + ')').join(', ') + ')';
    $('neuron-scale-labels').replaceChildren(...[min, (min + max) / 2, max].map(value => {
      const label = document.createElement('span');
      label.textContent = scaleNumber(value);
      return label;
    }));
    $('neuron-note').textContent = layer === 0 ? '入力 ' + network.features[index].label + ' の値' : layer === network.sizes.length - 1
      ? 'クラス 1 の予測確率' : '活性化関数を通した出力値';
    $('neuron-map').setAttribute('aria-label', identifyNeuron(network, layer, index).name +
      ' の出力。下から上に x2、左から右に x1 が増加します。色の範囲 ' +
      scaleNumber(min) + ' から ' + scaleNumber(max) + '。');
  }
}
