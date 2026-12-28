import { modelConditions } from './comparison.js';
import { validateSeed } from './random.js';

export const STAT_METRICS = [
  { key: 'train.loss', group: 'train', field: 'loss', label: '学習損失' },
  { key: 'test.loss', group: 'test', field: 'loss', label: 'テスト損失' },
  { key: 'train.accuracy', group: 'train', field: 'accuracy', label: '学習正解率' },
  { key: 'test.accuracy', group: 'test', field: 'accuracy', label: 'テスト正解率' },
];

export function summarize(values) {
  const count = values.length;
  if (!count) return { count, mean: null, min: null, max: null, sd: null };
  const mean = values.reduce((sum, value) => sum + value, 0) / count;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / count;
  return { count, mean, min: Math.min(...values), max: Math.max(...values), sd: Math.sqrt(variance) };
}

export function trialSummary(rows, model, { group, field }) {
  return summarize(rows.filter(row => row.model === model && !row.error)
    .map(row => row[group][field]).filter(Number.isFinite));
}

export class RepeatedExperiment {
  constructor(comparison, { count, firstSeed, epochs, seeds, completed = [] }) {
    if ((seeds !== undefined ? !Array.isArray(seeds) || seeds.length < 1 || seeds.length > 20 || new Set(seeds).size !== seeds.length :
      ![3, 5, 10].includes(count)) || !Number.isSafeInteger(epochs) || epochs < 1 || epochs > 10000) {
      throw new Error('試行回数、初期化シード、学習エポック数を確認してください。');
    }
    const trialSeeds = seeds ? seeds.map(validateSeed) :
      Array.from({ length: count }, (_, index) => (validateSeed(firstSeed) + index) >>> 0);
    const finished = new Set(completed.map(row => row.seed + ':' + row.model));
    this.jobs = trialSeeds.flatMap(seed => comparison.models.flatMap((_, slot) =>
      finished.has(seed + ':' + slot) ? [] : [{ seed, slot }]));
    this.comparison = comparison;
    this.report = {
      conditions: {
        common: structuredClone(comparison.common),
        models: comparison.models.map(modelConditions),
        seeds: trialSeeds,
        epochs,
      },
      rows: [], status: this.jobs.length ? 'running' : 'complete',
    };
  }

  advance() {
    if (this.report.status !== 'running') return;
    const { rows, conditions } = this.report;
    const { seed, slot } = this.jobs[rows.length];
    const { model, overrides } = conditions.models[slot];
    let reason = null;
    try {
      this.current ??= this.comparison.createModel({ model: { ...model, weightSeed: seed }, overrides }, this.comparison.data, false).trainer;
      this.current.step();
    } catch (error) {
      reason = (error instanceof Error ? error.message : String(error)) || '数値計算に失敗しました。';
    }
    const trainer = this.current;
    if (reason || trainer.epochs >= conditions.epochs) {
      let metrics;
      try {
        metrics = trainer?.measure();
      } catch (error) {
        reason ??= (error instanceof Error ? error.message : String(error)) || '評価値を計算できませんでした。';
      }
      const missing = group => ({ count: this.comparison.data[group].length, correct: 0, accuracy: null, loss: null });
      metrics ??= { epoch: trainer?.epochs ?? 0, updates: trainer?.updates ?? 0, train: missing('train'), test: missing('test') };
      rows.push({ model: slot, seed, ...metrics, error: reason });
      this.current = null;
      if (rows.length === this.jobs.length) this.report.status = 'complete';
    }
  }

  cancel() {
    if (this.report.status !== 'running') return;
    this.current = null;
    this.report.status = 'cancelled';
  }
}
