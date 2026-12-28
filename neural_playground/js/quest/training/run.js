import { generateDataset } from '../../core/dataset.js';
import { NeuralNetwork } from '../../core/neural-network.js';
import { batchGradients, applyGradients } from '../../core/trainer.js';
import { evaluateModel } from '../../core/metrics.js';
import { RegressionRun, measureRegression } from '../optimization/model.js';
import { regression } from '../optimization/presets.js';
import { dataset, target, experiments, limit, evaluation } from './presets.js';

// For quadratic MSE a step of 2 / curvature reflects w across the minimum.
const slope = w => measureRegression({ w, b: regression.fixedBias }).dw;
export const criticalRate = 2 / (slope(1) - slope(0));

export class RateRun extends RegressionRun {
  reset() {
    this.place(experiments.regression.start);
    this.rate ??= criticalRate * experiments.regression.ratios[0];
  }

  get outside() {
    const [min, max] = experiments.regression.weight;
    return this.current.w < min || this.current.w > max;
  }

  get done() { return this.converged || this.outside || this.updates >= 100; }

  step() {
    if (this.done) return;
    const { w, b, dw } = this.current;
    this.history.push(measureRegression({ w: w - this.rate * dw, b }));
  }
}

export function weightRms(gradients) {
  return gradients.map(layer => {
    const weights = layer.flatMap(neuron => neuron.weights);
    return Math.hypot(...weights) / Math.sqrt(weights.length);
  });
}

export class Model {
  constructor(config, data, id) {
    this.id = id;
    this.config = config;
    this.data = data;
    const { depth, width, activation, seed, initialization } = config;
    this.network = new NeuralNetwork(config.layers ?? Array(depth).fill(width), activation, seed, initialization, config.features);
    this.initial = this.network.getParameters();
    this.parameterCount = this.network.sizes.slice(1).reduce((sum, width, i) =>
      sum + width * (this.network.sizes[i] + 1), 0);
    this.history = [];
    this.record();
  }

  get updates() { return this.history.length - 1; }
  get current() { return this.history.at(-1).train; }
  get done() { return this.failed || this.updates >= (this.config.limit ?? limit); }

  record() {
    const { train } = evaluateModel({ network: this.network, data: this.data, threshold: 0.5 });
    if (!Number.isFinite(train.loss)) throw new RangeError('損失が範囲外です');
    const updates = this.history.length;
    this.history.push({ updates, train });
    if (train.accuracy >= target) this.first ??= updates;
  }

  step() {
    if (this.done) return;
    const before = this.network.getParameters();
    try {
      const gradients = batchGradients(this.network, this.data.train);
      const rms = weightRms(gradients);
      if (!rms.every(Number.isFinite)) throw new RangeError('勾配が範囲外です');
      applyGradients(this.network, gradients, this.config.rate);
      this.record();
      this.gradients = gradients;
      this.rms = rms;
    } catch (error) {
      this.network.setParameters(before);
      this.failed = true;
      this.error = error.message;
    }
  }
}

export class SynchronizedRun {
  get done() { return this.models.every(model => model.done); }

  step() {
    for (const model of this.models) model.step();
  }
}

export class Comparison extends SynchronizedRun {
  constructor(key) {
    super();
    this.key = key;
    this.config = { ...experiments[key] };
    this.data = generateDataset(dataset);
    this.trials = [];
    this.trial = 1;
    this.reset();
  }

  reset(values = this.values ?? this.config.values) {
    this.values = [...values];
    this.models = values.map((value, index) =>
      new Model({ ...this.config, [this.key]: value }, this.data, 'ABC'[index]));
  }

  snapshot() {
    return this.models.map(model => {
      const { updates, train } = model.history[evaluation] ?? model.history.at(-1);
      return { trial: this.trial, preset: this.values.every((v,i) => v === this.config.values[i]),
        id: model.id, seed: model.config.seed, updates, ...train,
        first: model.first <= updates ? model.first : undefined };
    });
  }

  newTrial(restore = false) {
    if (this.models.some(m => m.updates)) this.trials.push(...this.snapshot());
    this.trial++;
    const seeds = new Set();
    while (!restore && seeds.size < this.models.length) {
      const seed = crypto.getRandomValues(new Uint32Array(1))[0];
      if (!this.values.includes(seed)) seeds.add(seed);
    }
    this.reset(restore ? this.config.values : [...seeds]);
  }

}
