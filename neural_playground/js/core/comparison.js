import { generateDataset } from './dataset.js';
import { createExperiment, DEFAULT_CONDITIONS, experimentDocument, readExperimentDocument } from './experiment-state.js';
import { evaluateModel } from './metrics.js';
import { DEFAULT_TRAINING, Trainer, validateTraining } from './trainer.js';

export const DEFAULT_COMMON = Object.freeze({
  dataset: Object.freeze({ ...DEFAULT_CONDITIONS.dataset, pattern: 'xor' }),
  threshold: 0.5,
  training: DEFAULT_TRAINING,
});
export const DEFAULT_MODELS = [
  { model: { ...DEFAULT_CONDITIONS.model, hiddenLayers: [] } },
  { model: { ...DEFAULT_CONDITIONS.model, hiddenLayers: [6] } },
];

export function modelSummary(network) {
  const { sizes, hiddenLayers, activation } = network;
  const layers = sizes.slice(1).map((outputs, index) => ({
    inputs: sizes[index], outputs, weights: sizes[index] * outputs, biases: outputs,
    activation: index === hiddenLayers.length ? 'Sigmoid' : activation,
  }));
  const weights = layers.reduce((sum, layer) => sum + layer.weights, 0);
  const biases = layers.reduce((sum, layer) => sum + layer.biases, 0);
  return {
    layers, weights, biases, parameters: weights + biases,
    hiddenNeurons: hiddenLayers.reduce((sum, width) => sum + width, 0),
  };
}

export function modelConditions({ state, overrides }) {
  const { network, weightSeed } = state;
  return {
    model: { hiddenLayers: [...network.hiddenLayers], activation: network.activation, initialization: network.initialization, inputFeatures: [...network.inputFeatures], weightSeed },
    overrides: overrides && { ...overrides },
  };
}

function useSharedData(dataset) {
  const { points, train, test } = generateDataset(dataset);
  points.forEach(Object.freeze);
  return Object.freeze({ points: Object.freeze(points), train: Object.freeze(train), test: Object.freeze(test) });
}

function getOverrides(overrides, training) {
  if (overrides === undefined || overrides === null) return null;
  const { learningRate, batchSize } = validateTraining({
    ...training, learningRate: overrides.learningRate, batchSize: overrides.batchSize,
  });
  return { learningRate, batchSize };
}

function sameRecord(first, second) {
  return Object.keys(first).length === Object.keys(second).length &&
    Object.keys(first).every(key => Object.hasOwn(second, key) && first[key] === second[key]);
}

export class ComparisonExperiment {
  constructor(common = DEFAULT_COMMON, configurations = DEFAULT_MODELS) {
    const { dataset, threshold, training } = common;
    if (!dataset || !training || !Number.isFinite(threshold) || threshold <= 0 || threshold >= 1) {
      throw new Error('比較の共通条件を確認してください。');
    }
    const { pattern, seed, count, noise, trainRatio, splitSeed = null, spread } = dataset;
    this.common = {
      dataset: { pattern, seed, count, noise, trainRatio, splitSeed },
      threshold, training: validateTraining(training),
    };
    if (dataset.domain !== undefined) this.common.dataset.domain = dataset.domain;
    if (spread !== undefined) this.common.dataset.spread = spread;
    this.data = useSharedData(this.common.dataset);
    this.models = configurations.map(configuration => this.createModel(configuration));
  }

  createModel(configuration, dataset = this.data, recordHistory = true) {
    const { model, parameters } = configuration;
    const overrides = getOverrides(configuration.overrides, this.common.training);
    const state = createExperiment({
      ...this.common, model, parameters, training: { ...this.common.training, ...overrides },
    }, dataset);
    return { state, overrides, trainer: new Trainer(state, undefined, { recordHistory }) };
  }

  configure(common) {
    return new ComparisonExperiment(common, this.models.map(model => ({
      ...modelConditions(model), parameters: model.trainer.initialParameters,
    })));
  }

  registerConfiguration(index, state) {
    const { learningRate, batchSize } = state.training;
    const defaults = this.common.training;
    const overrides = learningRate === defaults.learningRate && batchSize === defaults.batchSize
      ? null : { learningRate, batchSize };
    const { hiddenLayers, inputFeatures, activation } = modelConditions({ state }).model;
    return new ComparisonExperiment(this.common, this.models.map((slot, position) => {
      const conditions = modelConditions(slot);
      if (position !== index) return { ...conditions, parameters: slot.trainer.initialParameters };
      return { model: { ...conditions.model, hiddenLayers, inputFeatures, activation }, overrides };
    }));
  }

  copy(from, to, mode) {
    const source = this.models[from];
    const next = mode === 'current' ? this.readModel(this.modelDocument(source)) : this.createModel({
      ...modelConditions(source), parameters: mode === 'initial' ? source.trainer.initialParameters : undefined,
    });
    this.models[to] = next;
  }

  modelDocument(model) {
    return { overrides: model.overrides, experiment: experimentDocument(model.state, model.trainer) };
  }

  readModel({ overrides, experiment }) {
    const selected = getOverrides(overrides, this.common.training);
    const training = { ...this.common.training, ...selected };
    if (experiment?.version !== 2 || !experiment.dataset || !experiment.training ||
        !sameRecord(this.common.dataset, experiment.dataset) ||
        experiment.threshold !== this.common.threshold || !sameRecord(training, experiment.training)) {
      throw new Error('モデルと共通のデータ・学習条件が一致しません。');
    }
    const state = readExperimentDocument(experiment, this.data);
    return { state, overrides: selected, trainer: new Trainer(state, state.checkpoint) };
  }

  importSingle(index, document) {
    const { dataset, threshold, training } = document;
    const changesShared = threshold !== this.common.threshold ||
      !sameRecord(this.common.dataset, dataset) || training.shuffleSeed !== this.common.training.shuffleSeed;
    const next = changesShared ? this.configure({
      dataset, threshold, training: { ...this.common.training, shuffleSeed: training.shuffleSeed },
    }) : this;
    const defaults = next.common.training;
    const different = training.learningRate !== defaults.learningRate || training.batchSize !== defaults.batchSize;
    next.models[index] = next.readModel({
      overrides: different ? { learningRate: training.learningRate, batchSize: training.batchSize } : null,
      experiment: { ...document, training: { ...training, speed: defaults.speed } },
    });
    return next;
  }
}

export function comparisonDocument(comparison, extras) {
  return {
    kind: 'classification-comparison', version: 1, common: comparison.common,
    models: comparison.models.map(model => comparison.modelDocument(model)),
    results: comparison.models.map(({ state }) => {
      const { train, test } = evaluateModel(state);
      return { train, test };
    }),
    ...extras,
  };
}

export function readComparison(document) {
  if (document?.kind !== 'classification-comparison' || document.version !== 1 || !document.common ||
      !Array.isArray(document.models) || document.models.length !== 2) {
    throw new Error('比較実験のJSON形式を確認してください。');
  }
  const comparison = new ComparisonExperiment(document.common, []);
  comparison.models = document.models.map(model => comparison.readModel(model));
  return comparison;
}

export class ComparisonPlan {
  constructor(trainers, action, target) {
    if (!['update', 'epoch', 'target', 'continuous'].includes(action) ||
        (action === 'target' && (!Number.isSafeInteger(target) || target < 1 || target > 10000))) {
      throw new Error('停止する累積エポック数は 1〜10000 を指定してください。');
    }
    this.entries = trainers.map(trainer => ({
      trainer,
      update: action === 'update' ? trainer.updates + 1 : Infinity,
      epoch: action === 'epoch' ? trainer.epochs + 1 : action === 'target' ? target : Infinity,
    }));
  }

  pending({ trainer, update, epoch }) {
    return trainer.updates < update && trainer.epochs < epoch;
  }

  get active() {
    return this.entries.some(entry => this.pending(entry));
  }

  step() {
    for (const entry of this.entries) {
      if (this.pending(entry)) entry.trainer.step();
    }
  }
}
