import { ComparisonExperiment } from '../../core/comparison.js';
import { createExperiment } from '../../core/experiment-state.js';
import { NeuralNetwork } from '../../core/neural-network.js';
import { EPOCH_TARGET, SEEDS, STRUCTURE_DATA, STRUCTURE_EXPERIMENTS, STRUCTURE_TRAINING } from '../part-two/scenarios.js';
import { RELU_DIAMOND_REFERENCE } from '../scenarios.js';

export const LEARNING_EPOCHS = 70;
export const LEARNING_DATA = { ...STRUCTURE_DATA, noise: 0.025 };
const manual = RELU_DIAMOND_REFERENCE;

export function representationComparison(seed = 42) {
  return new ComparisonExperiment({
    dataset: { ...LEARNING_DATA, pattern: 'circles' }, training: STRUCTURE_TRAINING, threshold: 0.5,
  }, [manual, { model: { ...manual.model, weightSeed: seed } }]);
}

export function rateComparison(pattern, hiddenLayers, rates, seed = 42) {
  const activation = 'ReLU';
  const parameters = new NeuralNetwork(hiddenLayers, activation, seed, 'adaptive').getParameters();
  return new ComparisonExperiment({
    dataset: { ...LEARNING_DATA, pattern }, training: STRUCTURE_TRAINING, threshold: 0.5,
  }, rates.map(learningRate => ({
    model: { hiddenLayers, activation, weightSeed: seed },
    parameters,
    overrides: { learningRate, batchSize: STRUCTURE_TRAINING.batchSize },
  })));
}

export function seedComparison(seeds) {
  const parametersA = new NeuralNetwork([4], 'ReLU', seeds[0], 'adaptive').getParameters();
  return new ComparisonExperiment({
    dataset: { ...LEARNING_DATA, pattern: 'circles' }, training: STRUCTURE_TRAINING, threshold: 0.5,
  }, seeds.map(weightSeed => ({
    model: { hiddenLayers: [4], activation: 'ReLU', weightSeed },
    parameters: weightSeed === seeds[0] ? parametersA : undefined,
  })));
}

const structuralPresets = [STRUCTURE_EXPERIMENTS['equal-neurons'], STRUCTURE_EXPERIMENTS['equal-parameters']];
export function revisitComparison(index, seed, rate) {
  const { pattern, layouts } = structuralPresets[index];
  return new ComparisonExperiment({
    dataset: { ...STRUCTURE_DATA, pattern }, training: { ...STRUCTURE_TRAINING, learningRate: rate }, threshold: 0.5,
  }, layouts.map(hiddenLayers => ({ model: { hiddenLayers, activation: 'ReLU', weightSeed: seed } })));
}

export function observationState() {
  return createExperiment({
    dataset: { ...LEARNING_DATA, pattern: 'linear' }, training: STRUCTURE_TRAINING,
    model: { hiddenLayers: [3], activation: 'ReLU', weightSeed: 19 },
  });
}

const choices = values => values.map(value => [value, value]);
const seeds = (name, label, value) => ({ name, label, value, options: choices(SEEDS) });
const rateInputs = [
  { name: 'rateA', label: 'モデルAの学習率', value: 0.05, min: 0.001, max: 10 },
  { name: 'rateB', label: 'モデルBの学習率', value: 0.5, min: 0.001, max: 10 },
];
const ratesOf = ({ rateA, rateB }) => [Number(rateA), Number(rateB)];

export const LEARNING_EXPERIMENTS = {
  'learn-same': {
    pattern: 'circles', layouts: [[4], [4]], epochs: LEARNING_EPOCHS, fixedReference: true, extend: true,
    extendBy: LEARNING_EPOCHS, showConditions: true,
    controls: [{ name: 'initial', label: 'モデルBの初期値', value: 42, options: [[42, '初期値A'], [19, '初期値B']] }],
    build: (_pattern, { initial }) => representationComparison(Number(initial)),
  },
  'network-rates': {
    pattern: 'xor', layouts: [[4], [4]], epochs: LEARNING_EPOCHS, showConditions: true,
    controls: rateInputs,
    examples: [{ label: '学習率を 0.5 と 8 にする', values: { rateA: 0.5, rateB: 8 } }],
    build: (pattern, values) => rateComparison(pattern, [4], ratesOf(values)),
  },
  'choose-rate': {
    pattern: 'xor', layouts: [[4], [4]], epochs: LEARNING_EPOCHS, showConditions: true, dataset: true, records: true, recordObservation: true,
    controls: [...rateInputs, { name: 'layout', label: '共通の構成', value: '4', options: [['2', '[2]'], ['4', '[4]'], ['3,3', '[3, 3]']] }],
    build: (pattern, values) => rateComparison(pattern, values.layout.split(',').map(Number), ratesOf(values)),
  },
  'different-seeds': {
    pattern: 'circles', layouts: [[4], [4]], epochs: LEARNING_EPOCHS, showConditions: true, showInitial: true,
    extend: true, extendBy: LEARNING_EPOCHS, alignSeeds: true,
    controls: [seeds('seedA', 'モデルAの初期化シード', 42), seeds('seedB', 'モデルBの初期化シード', 19)],
    build: (_pattern, { seedA, seedB }) => seedComparison([Number(seedA), Number(seedB)]),
  },
  'revisit-structure': {
    pattern: 'xor', layouts: [[8], [2, 2, 2, 2]], epochs: EPOCH_TARGET, records: true, showConditions: true,
    controls: [
      { name: 'preset', label: 'Part 2の比較', value: 0, options: [[0, '[8] と [2, 2, 2, 2]'], [1, '[5] と [2, 2, 2]']] },
      seeds('seed', '両方の初期化シード', 42),
      { name: 'commonRate', label: '共通の学習率', value: 0.24, options: choices([0.05, 0.12, 0.24, 0.5, 1]) },
      { name: 'epochs', label: '共通の停止エポック', value: EPOCH_TARGET, options: choices([30, 90, 150]) },
    ],
    exclusiveControls: ['seed', 'commonRate', 'epochs'],
    build: (_pattern, { preset, seed, commonRate }) => revisitComparison(Number(preset), Number(seed), Number(commonRate)),
  },
};
