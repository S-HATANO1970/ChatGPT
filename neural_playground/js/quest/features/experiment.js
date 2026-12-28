import { DEFAULT_CONDITIONS, createExperiment } from '../../core/experiment-state.js';
import { generateDataset } from '../../core/dataset.js';
import { modelSummary } from '../../core/comparison.js';
import { Trainer } from '../../core/trainer.js';
import { lab00Presets } from './presets.js';

export function createLab00Experiment(presets = lab00Presets) {
  const datasets = new Map();
  return {
    start(pattern, kind, inputFeatures) {
      const experiment = presets.experiments[pattern];
      const dataset = { ...presets.dataset, ...experiment.dataset, pattern };
      if (!datasets.has(pattern)) datasets.set(pattern, generateDataset(dataset));
      const state = createExperiment({
        dataset,
        threshold: DEFAULT_CONDITIONS.threshold,
        model: { ...presets.model, ...presets[kind], inputFeatures },
        training: { ...presets.training, ...experiment.training },
      }, datasets.get(pattern));
      return new Lab00Run(state, pattern, kind, {
        maxUpdates: experiment.maxUpdates,
        target: experiment.targetTrainAccuracy ?? presets.targetTrainAccuracy,
        interval: presets.evaluationInterval,
      });
    },
  };
}

class Lab00Run {
  constructor(state, pattern, kind, { maxUpdates, target, interval }) {
    if (!Number.isSafeInteger(maxUpdates) || maxUpdates < 1 ||
        !Number.isSafeInteger(interval) || interval < 1 ||
        !Number.isFinite(target) || target <= 0 || target > 1) {
      throw new RangeError('目標正解率、評価間隔、更新回数の上限を確認してください。');
    }
    this.trainer = new Trainer(state, undefined, { recordHistory: false });
    this.state = state;
    this.pattern = pattern;
    this.kind = kind;
    this.maxUpdates = maxUpdates;
    this.target = target;
    this.interval = interval;
    this.history = [this.trainer.measure()];
    this.outcome = null;
  }

  get active() { return this.outcome === null; }

  step() {
    if (!this.active) return;
    this.trainer.step();
    const { updates } = this.trainer;
    if (updates % this.interval !== 0 && updates < this.maxUpdates) return;
    const sample = this.trainer.measure();
    this.history.push(sample);
    if (sample.train.accuracy >= this.target) this.outcome = 'reached';
    else if (updates === this.maxUpdates) this.outcome = 'limit';
  }

  result() {
    const { network } = this.state;
    const { updates, train, test } = this.history.at(-1).updates === this.trainer.updates
      ? this.history.at(-1) : this.trainer.measure();
    return {
      pattern: this.pattern, kind: this.kind, outcome: this.outcome ?? 'interrupted',
      inputFeatures: [...network.inputFeatures], hiddenLayers: [...network.hiddenLayers],
      ...modelSummary(network), target: this.target, updates,
      reachedAt: this.outcome === 'reached' ? updates : null,
      train, test,
    };
  }
}

// 比較には最新の完了試行を使用し、中断は履歴から確認できます。
export function latestLab00Results(records) {
  const results = new Map();
  for (const record of records) {
    if (record.outcome !== 'interrupted') results.set(record.pattern + '/' + record.kind, record);
  }
  return results;
}
