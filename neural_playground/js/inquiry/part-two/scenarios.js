import { ComparisonExperiment } from '../../core/comparison.js';
import { createExperiment, DEFAULT_CONDITIONS } from '../../core/experiment-state.js';
import { DEFAULT_TRAINING } from '../../core/trainer.js';
import { DIRECTIONAL_NEURONS } from '../../course/scenarios.js';

export const STRUCTURE_TRAINING = { ...DEFAULT_TRAINING, learningRate: 0.24, batchSize: 20, speed: 220 };
export const STRUCTURE_DATA = { ...DEFAULT_CONDITIONS.dataset, count: 120 };
export const EPOCH_TARGET = 90;
export const SEEDS = [42, 7, 19, 99];
export const DATA_CHOICES = ['linear', 'circles', 'xor', 'spiral'];

const widths = [1, 2, 3, 4, 6, 8].map(width => [width]);
const eightNeurons = [[8], [4, 4], [2, 2, 2, 2]];

export const STRUCTURE_EXPERIMENTS = {
  simple: { pattern: 'linear', layouts: [[1], [8]], optionsB: [[2], [4], [8]] },
  rings: { pattern: 'circles', layouts: [[1], [8]], seeds: true },
  'choose-width': { pattern: 'xor', layouts: [[1], [4]], optionsA: widths, optionsB: widths, dataset: true, records: true },
  depth: { pattern: 'circles', layouts: [[3], [3, 3]], optionsB: [[3, 3], [3, 3, 3], [3, 3, 3, 3]] },
  'depth-limit': { pattern: 'circles', layouts: [[4], [4, 4, 4, 4]], seeds: true, extend: true },
  'equal-neurons': { pattern: 'xor', layouts: [[8], [2, 2, 2, 2]], optionsA: eightNeurons, optionsB: eightNeurons, dataset: true, records: true },
  'equal-parameters': {
    pattern: 'xor', layouts: [[5], [2, 2, 2]], dataset: true, parameterDifference: true, records: true,
    optionsA: [[4], [5], [6], [8], [2, 2]], optionsB: [[2, 2, 2], [3, 2], [3, 1], [2, 2, 2, 2], [4, 4]],
  },
};

export function structureComparison(pattern, layouts, seed = SEEDS[0]) {
  return new ComparisonExperiment({
    dataset: { ...STRUCTURE_DATA, pattern }, threshold: 0.5, training: STRUCTURE_TRAINING,
  }, layouts.map(hiddenLayers => ({ model: { hiddenLayers, weightSeed: seed, activation: 'ReLU' } })));
}

export const LAYER_START = { a: 0.3, b: 0.7, cutoff: 0.2, multiplier: -2 };

const OUTPUT_SCALE = 8;

export function setLayeredParameters({ network }, { a, b, cutoff, multiplier }) {
  network.setParameter(2, 0, null, -a);
  network.setParameter(2, 1, null, -b);
  network.setParameter(3, 0, 1, OUTPUT_SCALE * multiplier);
  network.setParameter(3, 0, null, -OUTPUT_SCALE * cutoff);
}

export function layeredNetwork(settings = LAYER_START) {
  const connections = [1, 1, 1, 1];
  const state = createExperiment({
    dataset: { ...STRUCTURE_DATA, pattern: 'circles' },
    model: { hiddenLayers: [4, 2], activation: 'ReLU' },
    parameters: [
      DIRECTIONAL_NEURONS,
      [{ weights: connections, bias: 0 }, { weights: connections, bias: 0 }],
      [{ weights: [OUTPUT_SCALE, 0], bias: 0 }],
    ],
  });
  setLayeredParameters(state, settings);
  return state;
}
