import { DEFAULT_CONDITIONS } from './experiment-state.js';
import { EXPERIMENT_DOMAIN } from './dataset.js';
import { DEFAULT_TRAINING } from './trainer.js';

function conditions(pattern, hiddenLayers, activation, weightSeed, learningRate, inputFeatures) {
  return {
    ...DEFAULT_CONDITIONS,
    dataset: { ...DEFAULT_CONDITIONS.dataset, pattern, domain: EXPERIMENT_DOMAIN },
    model: { ...DEFAULT_CONDITIONS.model, hiddenLayers, activation, weightSeed, inputFeatures },
    training: { ...DEFAULT_TRAINING, learningRate },
  };
}

export const PRESETS = [
  { label: 'A｜直線分離', conditions: conditions('linear', [], 'Tanh', 42, 0.25) },
  { label: 'B｜ラジアンで周期', conditions: conditions('periodic', [], 'Tanh', 42, 0.12, ['sin_x1', 'sin_x2']) },
  { label: 'C｜直線モデルでXOR', conditions: conditions('xor', [], 'Tanh', 42, 0.25) },
  { label: 'D｜縦と横の積でXOR', conditions: conditions('xor', [], 'Tanh', 42, 0.25, ['x1_x2']) },
  { label: 'E｜隠れ層でXOR', conditions: conditions('xor', [6], 'Tanh', 42, 0.25) },
  { label: 'F｜2層で同心円', conditions: conditions('circles', [6, 4], 'Tanh', 42, 0.25) },
];
