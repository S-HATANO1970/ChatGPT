import { ACTIVATIONS } from '../../core/activations.js';
import { defaultFeatures, resolveInputFeatures } from '../../core/input-features.js';
import { DISTRIBUTIONS } from '../../core/dataset.js';
import { createExperiment, DEFAULT_CONDITIONS } from '../../core/experiment-state.js';
import { MAX_LAYERS, MAX_NEURONS, PARAMETER_LIMIT } from '../../core/neural-network.js';
import { learningRun, learningSettings } from '../learning-run.js';

export function createPresetRun({ state: initial, epochs, animation }, activation) {
  const state = createExperiment({
    dataset: initial.dataSettings,
    model: { hiddenLayers: initial.network.hiddenLayers, activation, inputFeatures: initial.network.inputFeatures },
    parameters: initial.network.getParameters(),
    training: initial.training,
    threshold: initial.threshold,
  }, initial.data);
  return learningRun(state, { epochs, animation });
}

export function buildPresetExperiments(presets) {
  const entries = [];
  const errors = [];
  const ids = new Set();
  for (const preset of presets) {
    const label = preset?.name || preset?.id || '名称未設定';
    try {
      if (typeof preset?.id !== 'string' || !preset.id.trim()) throw new Error('id に識別子を指定してください。');
      if (ids.has(preset.id)) throw new Error('id「' + preset.id + '」が重複しています。');
      ids.add(preset.id);
      const { training, epochs, animation } = learningSettings(preset);
      entries.push({
        preset, state: createPresetExperiment(preset, training), epochs, animation,
      });
    } catch (error) {
      errors.push(label + ' — ' + error.message);
    }
  }
  return { entries, errors };
}

export function createPresetExperiment({ name, dataset, activation, inputFeatures = defaultFeatures, hiddenLayers, outputLayer, description, hints }, training) {
  if (typeof name !== 'string' || !name.trim()) throw new Error('name に表示名を指定してください。');
  if (typeof description !== 'string') throw new Error('description に説明文を指定してください。');
  if (typeof activation !== 'string' || !Object.hasOwn(ACTIVATIONS, activation)) {
    throw new Error('activation に Linear、ReLU、Sigmoid、Tanh のいずれかを指定してください。');
  }
  for (const [key, text] of Object.entries(hints ?? {})) {
    if (!Object.hasOwn(ACTIVATIONS, key) || typeof text !== 'string') {
      throw new Error('hints.' + key + ' には対応する活性化関数の観察文を指定してください。');
    }
  }
  if (typeof dataset?.pattern !== 'string' || !Object.hasOwn(DISTRIBUTIONS, dataset.pattern)) {
    throw new Error('dataset.pattern に対応する分布を指定してください。');
  }
  for (const [key, min, max, integer] of [
    ['count', 2, 2000, true], ['seed', 0, 4294967295, true],
    ['noise', 0, 0.3, false], ['spread', 0, 2, false],
  ]) {
    const value = dataset[key];
    if (key === 'spread' && value === undefined) continue;
    if (!Number.isFinite(value) || value < min || value > max || (integer && !Number.isInteger(value)) ||
        (key === 'spread' && value === 0)) {
      const range = key === 'spread' ? '0 より大きく 2 以下' : min + '〜' + max;
      throw new Error('dataset.' + key + ' には ' + range + ' の' + (integer ? '整数' : '数値') + 'を指定してください。');
    }
  }
  if (!Array.isArray(hiddenLayers) || hiddenLayers.length < 1 || hiddenLayers.length > MAX_LAYERS) {
    throw new Error('hiddenLayers に隠れ層を1〜' + MAX_LAYERS + '層指定してください。');
  }
  if (outputLayer?.activation !== 'Sigmoid') throw new Error('outputLayer.activation は Sigmoid 固定です。');
  const sizes = [];
  let inputCount = resolveInputFeatures(inputFeatures).length;
  const parameters = Array.from(hiddenLayers, (layer, index) => {
    const path = 'hiddenLayers[' + index + '].neurons';
    if (!Array.isArray(layer?.neurons) || layer.neurons.length < 1 || layer.neurons.length > MAX_NEURONS) {
      throw new Error(path + ' にはニューロンを1〜' + MAX_NEURONS + '個指定してください。');
    }
    const neurons = Array.from(layer.neurons, (neuron, position) =>
      validateNeuron(neuron, inputCount, path + '[' + position + ']'));
    inputCount = neurons.length;
    sizes.push(inputCount);
    return neurons;
  });
  parameters.push([validateNeuron(outputLayer, inputCount, 'outputLayer')]);
  const { pattern, count, noise, seed, spread } = dataset;
  return createExperiment({
    dataset: { ...DEFAULT_CONDITIONS.dataset, pattern, count, noise, seed, spread },
    model: { hiddenLayers: sizes, activation, inputFeatures },
    parameters,
    training,
  });
}

function validateNeuron(neuron, inputCount, path) {
  if (!Array.isArray(neuron?.weights) || neuron.weights.length !== inputCount) {
    throw new Error(path + '.weights には前層に対応する重みを' + inputCount + '個指定してください。');
  }
  const valid = value => Number.isFinite(value) && Math.abs(value) <= PARAMETER_LIMIT;
  Array.from(neuron.weights).forEach((weight, index) => {
    if (!valid(weight)) throw new Error(path + '.weights[' + index + '] に ±' + PARAMETER_LIMIT + ' 以内の数値を指定してください。');
  });
  if (!valid(neuron.bias)) throw new Error(path + '.bias に ±' + PARAMETER_LIMIT + ' 以内の数値を指定してください。');
  return { weights: neuron.weights, bias: neuron.bias };
}
