import { generateDataset } from './dataset.js';
import { NeuralNetwork } from './neural-network.js';
import { validateSeed } from './random.js';
import { DEFAULT_TRAINING, Trainer, validateTraining } from './trainer.js';

export const DEFAULT_CONDITIONS = Object.freeze({
  dataset: Object.freeze({ pattern: 'linear', seed: 42, count: 200, noise: 0.045, trainRatio: 0.8, splitSeed: 31415 }),
  model: Object.freeze({ hiddenLayers: Object.freeze([2]), activation: 'Tanh', weightSeed: 42, initialization: 'adaptive' }),
  threshold: 0.5,
});

export function createExperiment(conditions = DEFAULT_CONDITIONS, sharedData) {
  const { dataset, model, threshold = 0.5, parameters, training = DEFAULT_TRAINING } = conditions;
  if (!dataset || !model || !Number.isFinite(threshold) || threshold <= 0 || threshold >= 1) {
    throw new RangeError('実験条件または分類のしきい値が範囲外です。');
  }
  const { pattern, seed, count, noise, trainRatio, splitSeed = DEFAULT_CONDITIONS.dataset.splitSeed, spread } = dataset;
  const { weightSeed = DEFAULT_CONDITIONS.model.weightSeed, initialization = 'adaptive' } = model;
  const dataSettings = { pattern, seed, count, noise, trainRatio, splitSeed };
  if (dataset.domain !== undefined) dataSettings.domain = dataset.domain;
  if (spread !== undefined) dataSettings.spread = spread;
  const data = sharedData ?? generateDataset(dataSettings);
  const network = new NeuralNetwork(model.hiddenLayers, model.activation, weightSeed, initialization, model.inputFeatures);
  if (parameters !== undefined) network.setParameters(parameters);
  return { dataSettings, data, network, threshold, weightSeed, training: validateTraining(training) };
}

export function experimentDocument(state, trainer = new Trainer(state, state.checkpoint)) {
  const { dataSettings, network, threshold, weightSeed, training } = state;
  return {
    version: 2,
    dataset: dataSettings,
    model: { hiddenLayers: network.hiddenLayers, activation: network.activation, weightSeed, initialization: network.initialization, inputFeatures: network.inputFeatures },
    threshold,
    parameters: network.getParameters(),
    training,
    checkpoint: {
      initialParameters: trainer.initialParameters,
      updates: trainer.updates,
      epochs: trainer.epochs,
      history: trainer.history,
    },
  };
}

export function serializeExperiment(state, trainer) {
  return JSON.stringify(experimentDocument(state, trainer), null, 2);
}

export function parseExperimentJSON(source) {
  try {
    return JSON.parse(source);
  } catch {
    throw new Error('JSONの書式を確認してください。');
  }
}

export function restoreExperiment(source) {
  return readExperimentDocument(parseExperimentJSON(source));
}

export function readExperimentDocument(document, sharedData) {
  if (![1, 2].includes(document?.version) || !Array.isArray(document.parameters) || !document.dataset || !document.model) {
    throw new Error('この形式の実験条件は読み込めません。');
  }
  if (document.version === 1) {
    return createExperiment({
      ...document,
      dataset: { ...document.dataset, splitSeed: null },
      model: { ...document.model, weightSeed: document.dataset.seed, initialization: 'legacy' },
    }, sharedData);
  }
  if (!document.training || !Object.hasOwn(document.dataset, 'splitSeed') ||
      !Object.hasOwn(document.model, 'weightSeed') || !Object.hasOwn(document.model, 'initialization')) {
    throw new Error('保存された学習条件が不足しています。');
  }
  const state = createExperiment(document, sharedData);
  const snapshot = document.checkpoint;
  const batches = Math.ceil(state.data.train.length / state.training.batchSize);
  if (!snapshot || !Array.isArray(snapshot.initialParameters) ||
      !Number.isSafeInteger(snapshot.updates) || snapshot.updates < 0 ||
      !Number.isSafeInteger(snapshot.epochs) || snapshot.epochs !== Math.floor(snapshot.updates / batches) ||
      !Array.isArray(snapshot.history) || snapshot.history.length !== snapshot.epochs + 1) {
    throw new Error('保存された学習位置または履歴が不正です。');
  }
  const initial = new NeuralNetwork(state.network.hiddenLayers, state.network.activation, state.weightSeed, state.network.initialization, state.network.inputFeatures);
  initial.setParameters(snapshot.initialParameters);
  const history = snapshot.history.map((entry, epoch) => {
    if (entry?.epoch !== epoch || entry.updates !== epoch * batches) throw new Error('学習履歴の記録位置が不正です。');
    const record = { epoch, updates: entry.updates };
    for (const key of ['train', 'test']) {
      const { count, correct, loss, accuracy } = entry[key] ?? {};
      if (count !== state.data[key].length || !Number.isInteger(correct) || correct < 0 || correct > count ||
          (count ? (!Number.isFinite(loss) || loss < 0 || accuracy !== correct / count) : (loss !== null || accuracy !== null))) {
        throw new Error('学習履歴の評価値が不正です。');
      }
      record[key] = { count, correct, loss, accuracy };
    }
    return record;
  });
  state.checkpoint = {
    initialParameters: initial.getParameters(), updates: snapshot.updates, epochs: snapshot.epochs, history,
  };
  return state;
}
