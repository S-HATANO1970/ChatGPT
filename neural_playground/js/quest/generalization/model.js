import { generateDataset } from '../../core/dataset.js';
import { NeuralNetwork } from '../../core/neural-network.js';
import { evaluateModel } from '../../core/metrics.js';
import { Model, SynchronizedRun } from '../training/run.js';
import { defaults, sampling as s, widths } from './presets.js';

function points(count, seed) {
  return generateDataset({ pattern: s.pattern, noise: s.noise, count, seed, trainRatio: 1 }).train;
}

export function independent(...groups) {
  const seen = new Set();
  for (const group of groups) for (const { x1, x2 } of group) {
    const key = x1 + ',' + x2;
    if (seen.has(key)) throw new Error('データ点が重複しています。生成条件を確認してください。');
    seen.add(key);
  }
}

export function datasets(key) {
  const task = key === 'build';
  const validation = points(s.validationCount, task ? s.challengeValidationSeed : s.validationSeed);
  const noisy = ['a','b','select'].includes(key);
  let groups;
  if (key === 'amount') {
    const pool = points(Math.max(...s.sizes), s.trainSeed);
    const classes = [0,1].map(label => pool.filter(p => p.label === label));
    const balanced = classes[0].flatMap((p,i) => [p, classes[1][i]]);
    groups = s.sizes.map(n => balanced.slice(0,n));
  } else if (key === 'coverage') {
    const all = points(s.coverageCount, s.trainSeed);
    // Reflection preserves both the radius and the original class.
    groups = [all, all.map(p => ({ ...p, x1: -Math.abs(p.x1) }))];
  } else {
    const train = task ? points(s.challengeCount, s.challengeSeed) : points(s.trainCount, s.trainSeed);
    // The generator shuffles before returning points. Only the supplied labels reach training.
    if (noisy) train.slice(0, Math.round(train.length * s.flipRatio)).forEach(p => {
      p.label = 1 - p.label;
      p.flipped = true;
    });
    groups = key === 'b' ? widths.map(() => train) : [train];
  }
  return groups.map(train => {
    independent(train, validation);
    return { train, validation };
  });
}

export function evaluate(network, group) {
  const { train } = evaluateModel({ network, threshold: 0.5, data: { points: group, test: [] } });
  if (!Number.isFinite(train.loss)) throw new RangeError('評価値が範囲外です');
  return train;
}

export function restore({ config, parameters }) {
  const net = new NeuralNetwork(config.layers, config.activation, config.seed, config.initialization, config.features);
  net.setParameters(parameters);
  return net;
}

export class Learner extends Model {
  record() {
    const updates = this.history.length;
    const train = evaluate(this.network, this.data.train);
    const validation = evaluate(this.network, this.data.validation);
    const row = { updates, train, validation };
    this.history.push(row);
    if (updates === 0) this.saved = new Map();
    if (updates % this.config.interval === 0) this.savePoint();
    if (!this.best || validation.loss < this.best.validation.loss) {
      this.best = this.saved.get(updates) ?? this.snapshot();
    }
  }

  snapshot() {
    return { ...this.history.at(-1), config: structuredClone(this.config),
      parameterCount: this.parameterCount, parameters: this.network.getParameters() };
  }

  savePoint() {
    if (!this.saved.has(this.updates)) this.saved.set(this.updates, this.snapshot());
  }

  nearest(index) {
    return [...this.saved.values(), this.best].reduce((a,b) =>
      Math.abs(a.updates - index) <= Math.abs(b.updates - index) ? a : b);
  }
}

export class Study extends SynchronizedRun {
  constructor(key, config = defaults) {
    super();
    this.key = key;
    this.groups = datasets(key);
    this.reset(config);
  }

  reset(config = this.config) {
    this.config = structuredClone(config);
    this.models = this.groups.map((data,i) => {
      const layers = this.key === 'b' ? config.layers.map(() => widths[i]) : config.layers;
      return new Learner({ ...config, layers }, data, 'ABC'[i]);
    });
  }

  get updates() { return Math.max(...this.models.map(m => m.updates)); }
}

export function regions(network, validation) {
  return [true,false].map(left => evaluate(network, validation.filter(p => (p.x1 < 0) === left)));
}

export function testPoints(data, seed) {
  const test = points(s.testCount, seed);
  independent(data.train, data.validation, test);
  return test;
}
