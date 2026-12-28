import { ComparisonExperiment } from '../core/comparison.js';
import { makeScenario, readComparisonFile } from '../core/comparison-files.js';
import { COMPARISON_PRESETS } from '../core/comparison-presets.js';
import { createExperiment, DEFAULT_CONDITIONS } from '../core/experiment-state.js';
import { DEFAULT_TRAINING } from '../core/trainer.js';

const COURSE_DATA = { ...DEFAULT_CONDITIONS.dataset, count: 120, noise: 0.025, trainRatio: 1 };
const WEIGHT_SCALE = 6;

export const LINE_START = Object.freeze({ angle: 90, position: 0.22 });

export function lineModel(pattern) {
  const state = createExperiment({
    dataset: { ...COURSE_DATA, pattern },
    model: { ...DEFAULT_CONDITIONS.model, hiddenLayers: [] },
  });
  setLine(state.network, LINE_START.angle, LINE_START.position);
  return state;
}

export function setLine(network, angle, position) {
  const radians = angle * Math.PI / 180;
  network.setParameters([[{
    weights: [WEIGHT_SCALE * Math.cos(radians), WEIGHT_SCALE * Math.sin(radians)],
    bias: -WEIGHT_SCALE * position,
  }]]);
}

export const DIRECTIONAL_NEURONS = [
  { weights: [1, 0], bias: 0 }, { weights: [-1, 0], bias: 0 },
  { weights: [0, 1], bias: 0 }, { weights: [0, -1], bias: 0 },
];
const EXTRA_NEURON = { weights: [1, 0], bias: -0.8 };

export const WEIGHTED_LINE_START = Object.freeze({ weights: Object.freeze([0.7, 1.6]), bias: -0.4 });
export const DIRECTIONS = Object.freeze(['右', '左', '上', '下']);
export const DIRECTION_LABELS = Object.freeze(DIRECTIONS.map((direction, index) => (index + 1) + ' ' + direction));
export const START_CUTOFF = 0.6;
export const SUM_START = Object.freeze({ activation: 'ReLU', cutoff: START_CUTOFF, weights: Object.freeze([1, 0, 0, 0]) });

export function weightedLineModel() {
  const state = lineModel('linear');
  state.network.setParameters([[WEIGHTED_LINE_START]]);
  return state;
}

const LINEAR_PROFILES = [
  { weights: [1, 0.65, -0.45, 0.18, 0.2], intercept: 0.12 },
  { weights: [0.65, -1.15, 0.38, 0.4, -0.3], intercept: -0.2 },
  { weights: [-1, 0.42, 0.25, -0.78, 0.05], intercept: 0.08 },
];

export const LINEAR_PROFILE_COUNT = LINEAR_PROFILES.length;

function circleNetwork(hidden, activation, weights, bias) {
  return createExperiment({
    dataset: { ...COURSE_DATA, pattern: 'circles' },
    model: { ...DEFAULT_CONDITIONS.model, hiddenLayers: [hidden.length], activation },
    parameters: [hidden, [{ weights, bias }]],
  });
}

export function linearWidthModel(count, profile) {
  const [right, left, up, down] = DIRECTIONAL_NEURONS;
  const hidden = [right, up, left, down, EXTRA_NEURON].slice(0, count);
  const { weights, intercept } = LINEAR_PROFILES[profile];
  const outputWeights = weights.slice(0, count);
  const bias = intercept - hidden.reduce((sum, neuron, index) => sum + neuron.bias * outputWeights[index], 0);
  return circleNetwork(hidden, 'Linear', outputWeights, bias);
}

export function directionalModel(direction, activation) {
  return circleNetwork([DIRECTIONAL_NEURONS[direction]], activation, [1], 0);
}

export function sumModel(activation, extra = false) {
  const hidden = extra ? [...DIRECTIONAL_NEURONS, EXTRA_NEURON] : DIRECTIONAL_NEURONS;
  const weights = extra ? [...SUM_START.weights, -1 / 6] : SUM_START.weights;
  return circleNetwork(hidden, activation, weights, -START_CUTOFF);
}

export function setSumSelection(network, { weights, cutoff }) {
  weights.forEach((weight, index) => network.setParameter(2, 0, index, weight));
  network.setParameter(2, 0, null, -cutoff);
}

export function sumHiddenFields(fields, weights) {
  return fields[0].map((_, index) => fields.reduce((sum, field, neuron) => sum + field[index] * weights[neuron], 0));
}

export const LEARNING_DEMO = Object.freeze({
  conditions: {
    dataset: COURSE_DATA,
    model: { ...DEFAULT_CONDITIONS.model, weightSeed: 4 },
    training: { ...DEFAULT_TRAINING, learningRate: 0.25, speed: 55 },
  },
  epochs: 18,
  weight: { layer: 1, neuron: 0, input: 0 },
});

export function courseComparison(presetIndex, id, title) {
  const preset = COMPARISON_PRESETS[presetIndex];
  const comparison = new ComparisonExperiment(preset.common, preset.models);
  const scenario = makeScenario(comparison, {
    id, title, stopEpoch: preset.epochs, fixed: ['common', 'modelA', 'modelB', 'repeat', 'transfer'],
  });
  return readComparisonFile(JSON.stringify(scenario));
}
