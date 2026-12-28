import { learningRun, learningSettings } from '../learning-run.js';
import { createExperiment } from '../../core/experiment-state.js';
import { generateDataset, DISTRIBUTIONS } from '../../core/dataset.js';
import { ACTIVATIONS } from '../../core/activations.js';
import { MAX_LAYERS, MAX_NEURONS } from '../../core/neural-network.js';
import { validateSeed } from '../../core/random.js';

function collectPresets(presets, section, create, errors) {
  const ids = new Set();
  return presets.flatMap(preset => {
    try {
      if (typeof preset?.id !== 'string' || !preset.id.trim()) throw new Error('id に識別子を指定してください。');
      if (ids.has(preset.id)) throw new Error('id「' + preset.id + '」が重複しています。');
      if (typeof preset.name !== 'string' || !preset.name.trim()) throw new Error('name に表示名を指定してください。');
      const result = create(preset);
      ids.add(preset.id);
      return [{ preset, ...result }];
    } catch (error) {
      errors.push(section + '「' + (preset?.name ?? preset?.id ?? '名称未設定') + '」 ' + error.message);
      return [];
    }
  });
}

export function architectureExperiments(datasets, shapes, config) {
  const errors = [];
  const settings = learningSettings(config);
  if (!Object.hasOwn(ACTIVATIONS, config.activation)) throw new Error('trainingConfig.activation に対応する関数を指定してください。');
  if (config.outputActivation !== 'Sigmoid') throw new Error('trainingConfig.outputActivation は Sigmoid 固定です。');
  if (!['adaptive', 'legacy'].includes(config.initialization)) throw new Error('trainingConfig.initialization は adaptive または legacy を指定してください。');
  try { validateSeed(config.weightSeed); } catch (error) { throw new Error('trainingConfig.weightSeed ' + error.message); }
  const { count, trainRatio, splitSeed } = config.data ?? {};
  if (!Number.isInteger(count) || count < 2 || count > 2000) throw new Error('trainingConfig.data.count に2〜2000の整数を指定してください。');
  if (!Number.isFinite(trainRatio) || trainRatio <= 0 || trainRatio > 1) {
    throw new Error('trainingConfig.data.trainRatio に0より大きく1以下の数値を指定してください。');
  }
  try { validateSeed(splitSeed); } catch (error) { throw new Error('trainingConfig.data.splitSeed ' + error.message); }
  const dataEntries = collectPresets(datasets, '分布', ({ pattern, seed, noise, spread }) => {
    if (typeof pattern !== 'string' || !Object.hasOwn(DISTRIBUTIONS, pattern)) throw new Error('pattern に対応する分布を指定してください。');
    try { validateSeed(seed); } catch (error) { throw new Error('seed ' + error.message); }
    if (!Number.isFinite(noise) || noise < 0 || noise > 0.3) throw new Error('noise に0〜0.3の数値を指定してください。');
    if (spread !== undefined && (!Number.isFinite(spread) || spread <= 0 || spread > 2)) {
      throw new Error('spread に0より大きく2以下の数値を指定してください。');
    }
    const dataset = { ...config.data, pattern, seed, noise, spread };
    return { dataset, data: generateDataset(dataset) };
  }, errors);
  const shapeEntries = collectPresets(shapes, '構造', ({ hiddenLayers, highlightHiddenLayer }) => {
    if (!Array.isArray(hiddenLayers) || hiddenLayers.length < 1 || hiddenLayers.length > MAX_LAYERS ||
        !Array.from(hiddenLayers).every(size => Number.isInteger(size) && size >= 1 && size <= MAX_NEURONS)) {
      throw new Error('hiddenLayers に1〜' + MAX_LAYERS + '層、各層1〜' + MAX_NEURONS + '個を指定してください。');
    }
    if (highlightHiddenLayer !== undefined && (!Number.isInteger(highlightHiddenLayer) ||
        highlightHiddenLayer < 0 || highlightHiddenLayer >= hiddenLayers.length)) {
      throw new Error('highlightHiddenLayer は強調する隠れ層の番号（0始まり）を指定してください。');
    }
    return {};
  }, errors);
  return { settings, dataEntries, shapeEntries, errors };
}

export function createArchitectureRun({ dataset, data }, { hiddenLayers }, config, settings) {
  const { activation, weightSeed, initialization } = config;
  const state = createExperiment({
    dataset, model: { hiddenLayers, activation, weightSeed, initialization }, training: settings.training,
  }, data);
  return learningRun(state, settings);
}
