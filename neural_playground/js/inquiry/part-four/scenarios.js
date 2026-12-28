import { DOMAIN, generateDataset } from '../../core/dataset.js';
import { createExperiment, DEFAULT_CONDITIONS } from '../../core/experiment-state.js';
import { createRandom, shuffle } from '../../core/random.js';
import { DEFAULT_TRAINING, Trainer } from '../../core/trainer.js';
import { modelSummary } from '../../core/comparison.js';

export const SEEDS = Object.freeze({
  pool: 42, sample: 31415, noise: 618, labels: 1729, evaluation: 8101, test: 9901, weights: 42, shuffle: 2718,
});
export const EVALUATION_COUNT = 500;
export const POOL_COUNT = 300;
export const TIMELINE = [25, 50, 100, 200, 400];
export const CHECKPOINT_INTERVAL = 10;
export const SIZES = [20, 40, 80, 150, 300];
export const NOISE_LEVELS = [0, 0.05, 0.15, 0.25, 0.3];
export const FLIP_LEVELS = [0, 0.05, 0.1, 0.2, 0.3];
const TRAINING = { ...DEFAULT_TRAINING, batchSize: 16, learningRate: 0.25, shuffleSeed: SEEDS.shuffle };
const clamp = value => Math.max(-DOMAIN, Math.min(DOMAIN, value));

function points(pattern, seed, count) {
  return generateDataset({ pattern, seed, count, noise: 0, trainRatio: 1 }).points;
}

export function predictionData(pattern = 'xor', { pool = SEEDS.pool } = {}) {
  const original = points(pattern, pool, POOL_COUNT).map(Object.freeze);
  const signed = createRandom(SEEDS.noise);
  const directions = original.map(() => [2 * signed() - 1, 2 * signed() - 1]);
  return { original, directions, evaluation: independentPoints(SEEDS.evaluation, pattern) };
}

export function independentPoints(seed, pattern = 'xor') {
  return Object.freeze(points(pattern, seed, EVALUATION_COUNT).map(Object.freeze));
}

export function trainingSample(source, { count, noise = 0, flips = 0, seed = SEEDS.sample }) {
  const shuffled = shuffle(source.original.map((_, index) => index), createRandom(seed)).slice(0, count);
  const priorities = shuffle(shuffled.slice(), createRandom(SEEDS.labels));
  const wrong = new Set(priorities.slice(0, Math.round(count * flips)));
  return shuffled.map(index => {
    const original = source.original[index];
    const labelFlipped = wrong.has(index);
    const [dx, dy] = source.directions[index];
    return Object.freeze({
      x1: clamp(original.x1 + noise * dx), x2: clamp(original.x2 + noise * dy),
      label: labelFlipped ? 1 - original.label : original.label, originalLabel: original.label, labelFlipped, sourceIndex: index,
    });
  });
}

export function evaluationData(train, evaluation) {
  return { points: [...train, ...evaluation], train, test: evaluation };
}

export const STANDARD = Object.freeze({ count: 80, hiddenLayers: [8, 8], activation: 'Tanh' });
export const OVERFIT = Object.freeze({ count: 20, noise: 0.25, flips: 0.1, hiddenLayers: [8, 8, 8], activation: 'Tanh' });
export const SMALL = Object.freeze({ ...STANDARD, count: 20 });
const options = values => values.map(value => [value, value]);
const amount = (name, label, value) => ({ name, label, value, options: options(SIZES) });
const rateOptions = values => values.map(value => [value, (value * 100).toFixed(0) + '%']);
const initial = (config, extra = {}) => ({ ...STANDARD, ...config, ...extra });
const quality = [
  { ...initial({ count: 40 }), name: '40件・ラベル誤り0%' },
  { ...initial({ count: 40, flips: 0.2 }), name: '40件・ラベル誤り20%' },
  { ...initial({ count: 300 }), name: '300件・ラベル誤り0%' },
  { ...initial({ count: 300, flips: 0.2 }), name: '300件・ラベル誤り20%' },
];

export const PREDICTION_EXPERIMENTS = {
  fit: { models: [OVERFIT], epochs: 200, timeline: true, fitOnly: true },
  unknown: { models: [OVERFIT], epochs: 400, carry: true },
  few: {
    models: [SMALL], epochs: 70, controls: [{ name: 'sample', label: '抽出シード', value: SEEDS.sample, options: options([SEEDS.sample, 27183, 14142]) }],
  },
  more: {
    models: [SMALL, initial({ count: 300 })], epochs: 55, counts: true, budgets: true,
    controls: [amount('countA', 'モデルAの学習件数', 20), amount('countB', 'モデルBの学習件数', 300),
      { name: 'budget', label: '比較の基準', value: 'epoch', options: [['epoch', '同じ55エポック'], ['update', '同じ110更新']] }],
  },
  complexity: {
    models: [initial({ count: 20, hiddenLayers: [2] }), initial({ count: 20, hiddenLayers: [8, 8, 8] })], epochs: 55, matrix: true,
    controls: [{ name: 'count', label: '共通の学習件数', value: 20, options: options([20, 300]) }],
  },
  measurement: {
    models: [initial({ noise: 0.05 }), initial({ noise: 0.3 })], epochs: 70,
    controls: [{ name: 'noise', label: 'モデルBのばらつき（最大幅）', value: 0.3, options: options(NOISE_LEVELS) }],
  },
  labels: {
    models: [STANDARD, initial({ flips: 0.2 })], epochs: 70, labels: true,
    controls: [{ name: 'flips', label: 'モデルBのラベル誤り率', value: 0.2, options: rateOptions(FLIP_LEVELS) }],
  },
  'quantity-quality': {
    models: [quality[0], quality[1]], epochs: 55, labels: true, matrix: true,
    controls: ['A', 'B'].map((label, index) => ({
      name: 'condition' + label, label: 'モデル' + label + 'の条件', value: index,
      options: quality.map((condition, index) => [index, condition.name]),
    })),
  },
  continue: { models: [OVERFIT], epochs: 25, timeline: true },
  search: {
    models: [{ ...OVERFIT, hiddenLayers: [2] }, OVERFIT], epochs: 100, records: true,
    controls: [
      { name: 'preset', label: '出発点', value: 'default', options: [['default', '既定条件'], ['more', '学習件数300'], ['clean', 'ラベル誤り0%'], ['narrow', 'モデルBを幅4にする']] },
      { name: 'count', label: '共通の学習件数', value: OVERFIT.count, options: options(SIZES) },
      { name: 'noise', label: '共通の入力ばらつき', value: OVERFIT.noise, options: options(NOISE_LEVELS) },
      { name: 'flips', label: '共通のラベル誤り率', value: OVERFIT.flips, options: rateOptions(FLIP_LEVELS) },
      { name: 'layers', label: 'モデルBの隠れ層数', value: 3, options: options([1, 2, 3, 4]) },
      { name: 'width', label: 'モデルBの各層の幅', value: 8, options: options([2, 4, 6, 8]) },
      { name: 'epochs', label: '停止エポック', value: 100, options: options(TIMELINE) },
    ],
  },
  'choose-stop': { models: [OVERFIT], epochs: 400, checkpoints: true },
};

export function modelOptions(id, inputs) {
  const configs = PREDICTION_EXPERIMENTS[id].models;
  return configs.map((config, index) => {
    const label = index ? 'B' : 'A';
    if (id === 'quantity-quality') return quality[Number(inputs['condition' + label])];
    if (id === 'search') return {
      ...config, count: Number(inputs.count), noise: Number(inputs.noise), flips: Number(inputs.flips),
      hiddenLayers: index ? Array(Number(inputs.layers)).fill(Number(inputs.width)) : config.hiddenLayers,
    };
    return { ...config,
      count: Number(inputs['count' + label] ?? inputs.count ?? config.count),
      noise: index && inputs.noise !== undefined ? Number(inputs.noise) : config.noise,
      flips: index && inputs.flips !== undefined ? Number(inputs.flips) : config.flips,
    };
  });
}

export function predictionRun(source, options, { sampleSeed = SEEDS.sample, weightSeed = SEEDS.weights } = {}) {
  const data = evaluationData(trainingSample(source, { ...options, seed: sampleSeed }), source.evaluation);
  const conditions = {
    dataset: { ...DEFAULT_CONDITIONS.dataset, pattern: 'xor', count: options.count, seed: SEEDS.pool, noise: options.noise ?? 0, trainRatio: 1 },
    model: { hiddenLayers: options.hiddenLayers, activation: options.activation, weightSeed },
    training: TRAINING,
  };
  const state = createExperiment(conditions, data);
  const trainer = new Trainer(state);
  return { state, trainer, options, sampleSeed, summary: modelSummary(state.network) };
}

export function processedCount(trainer) {
  return trainer.epochs * trainer.state.data.train.length + trainer.offset;
}
