import assert from 'node:assert/strict';
import test from 'node:test';
import { ComparisonPlan } from '../js/core/comparison.js';
import { makeSnapshot, readComparisonFile } from '../js/core/comparison-files.js';
import { RepeatedExperiment } from '../js/core/repeated-experiment.js';
import { inquiryRoute } from '../js/inquiry/controller.js';
import { independentPoints, SEEDS } from '../js/inquiry/part-four/scenarios.js';
import {
  baselineComparison, confoundedComparison, factorComparison, PILOT_SEEDS, RATE_CANDIDATES, tuningComparison,
} from '../js/inquiry/part-five/scenarios.js';
import {
  cumulativeMeans, describe, mergeTrials, pairedDifferences, trialProgress, verificationCsv,
} from '../js/inquiry/part-five/statistics.js';
import { captureResearch, conditionRows, researchMarkdown } from '../js/inquiry/part-five/research.js';
import { STAGES } from '../js/inquiry/view.js';

function finish(comparison, epochs = 60) {
  const plan = new ComparisonPlan(comparison.models.map(model => model.trainer), 'target', epochs);
  while (plan.active) plan.step();
  return comparison.models.map(({ trainer }) => trainer.measure().test);
}
function repeat(comparison, seeds, epochs = 2) {
  const experiment = new RepeatedExperiment(comparison, { epochs, seeds });
  while (experiment.report.status === 'running') experiment.advance();
  return experiment.report;
}

test('Part 5 adds 12 directly addressable stages and the whole-course summary', () => {
  const stages = STAGES.filter(stage => stage.part.id === 'verification');
  assert.equal(stages.length, 12);
  for (const [index, { route, themeIndex, stageIndex }] of stages.entries()) {
    assert.equal(inquiryRoute('#inquiry/' + route), route);
    assert.equal(themeIndex, Math.floor(index / 3));
    assert.equal(stageIndex, index % 3);
  }
  assert.equal(inquiryRoute('#inquiry/verification/summary'), 'verification/summary');
  assert.equal(inquiryRoute('#inquiry/prediction/summary'), 'prediction/summary');
});

test('structure ranking reverses on the verified pair without changing data or learning conditions', () => {
  const first = baselineComparison(1), second = baselineComparison(2);
  assert.deepEqual(first.common, second.common);
  assert.deepEqual(first.data, second.data);
  assert.deepEqual(finish(first).map(row => row.correct), [20, 18]);
  assert.deepEqual(finish(second).map(row => row.correct), [13, 17]);
  assert.deepEqual(finish(baselineComparison(1)), first.models.map(({ trainer }) => trainer.measure().test));
});

test('initialization, training sample, and order can each change alone with common evaluation points', () => {
  for (const factor of ['initial', 'sample', 'order']) {
    const [a, b] = factorComparison(factor).models;
    assert.equal(a.state.data.test, b.state.data.test);
    assert.equal(a.state.data.test.length, 500);
    assert.deepEqual(a.state.network.sizes, b.state.network.sizes);
    assert.equal(a.state.training.learningRate, b.state.training.learningRate);
    assert.equal(a.state.training.shuffleSeed === b.state.training.shuffleSeed, factor !== 'order');
    if (factor === 'initial') assert.notDeepEqual(a.trainer.initialParameters, b.trainer.initialParameters);
    else assert.deepEqual(a.trainer.initialParameters, b.trainer.initialParameters);
    if (factor === 'sample') assert.notDeepEqual(a.state.data.train, b.state.data.train);
    else assert.deepEqual(a.state.data.train, b.state.data.train);
    a.trainer.step(); b.trainer.step();
    assert.equal(a.trainer.updates, 1);
    assert.equal(b.trainer.updates, 1);
    assert.notDeepEqual(a.state.network.getParameters(), b.state.network.getParameters());
  }
});

test('mean, median, population SD, empty, single value and invalid values', () => {
  const summary = describe([90, 70, 80, null, undefined, NaN, Infinity]);
  assert.equal(summary.count, 3);
  assert.equal(summary.mean, 80);
  assert.equal(summary.median, 80);
  assert.equal(summary.min, 70);
  assert.equal(summary.max, 90);
  assert.ok(Math.abs(summary.sd - 8.164965809) < 1e-8);
  assert.deepEqual(describe([]), { count: 0, mean: null, min: null, max: null, sd: null, median: null });
  assert.equal(describe([0.5]).sd, 0);
  assert.equal(describe([3, 3, 3]).sd, 0);
  assert.equal(describe([1, 2]).median, 1.5);
});

test('paired differences, cumulative means, and status counts handle missing and failed partners', () => {
  const row = (model, seed, accuracy, error = null) => ({ model, seed, error, test: { accuracy } });
  const report = { conditions: { seeds: [1, 2, 3, 4] }, rows: [
    row(0, 1, 0.7), row(1, 1, 0.6), row(0, 2, 0.8), row(1, 2, null, '異常'),
    row(0, 3, 0.9), row(1, 3, 0.8),
  ] };
  assert.deepEqual(cumulativeMeans(report.rows, 0, 'test', 'accuracy').map(r => r.test.accuracy), [0.7, 0.75, 0.7999999999999999]);
  assert.deepEqual(pairedDifferences(report).map(r => r.trial), [1, 3]);
  assert.ok(pairedDifferences(report).every(r => Math.abs(r.value - 0.1) < 1e-9));
  assert.deepEqual(trialProgress(report, 1), { planned: 4, completed: 3, valid: 2, failed: 1, pending: 1 });
});

test('append and cancellation retain completed partner results and restart from independent weights', () => {
  const c = baselineComparison();
  const unfinished = new RepeatedExperiment(c, { seeds: [1, 2, 3], epochs: 2 });
  while (!unfinished.report.rows.length) unfinished.advance();
  unfinished.cancel();
  const { report } = unfinished;
  assert.equal(report.status, 'cancelled');
  assert.equal(report.rows.length, 1);
  const first = structuredClone(report.rows[0]);
  const resumed = new RepeatedExperiment(c, { seeds: [1, 2, 3], epochs: 2, completed: report.rows });
  while (resumed.report.status === 'running') resumed.advance();
  assert.equal(resumed.report.rows.length, 5);
  assert.deepEqual(resumed.report.rows.slice(0, 1).map(({ seed, model }) => [seed, model]), [[1, 1]]);
  mergeTrials(report, resumed.report.rows);
  report.conditions.seeds.push(4, 5);
  mergeTrials(report, repeat(c, [4, 5]).rows);
  assert.deepEqual(report.rows, repeat(c, [1, 2, 3, 4, 5]).rows);
  assert.deepEqual(report.rows[0], first);
  assert.ok(c.models.every(model => model.trainer.updates === 0));
  const maximum = repeat(c, Array.from({ length: 20 }, (_, i) => i + 1), 1);
  assert.equal(maximum.rows.length, 40);
  assert.throws(() => new RepeatedExperiment(c, { seeds: [1, 1], epochs: 1 }));
});

test('technical failures are kept as rows, survive the existing format, and leave low finite scores valid', () => {
  const c = baselineComparison();
  const original = c.createModel.bind(c);
  c.createModel = (config, ...args) => {
    if (config.model.weightSeed === 2) throw new Error('数値計算に失敗');
    return original(config, ...args);
  };
  const report = repeat(c, [1, 2, 3], 1);
  assert.equal(report.rows.length, 6);
  assert.deepEqual(report.rows.filter(row => row.error).map(row => [row.seed, row.test.accuracy]), [[2, null], [2, null]]);
  assert.deepEqual(trialProgress(report, 0), { planned: 3, completed: 3, valid: 2, failed: 1, pending: 0 });
  const saved = makeSnapshot(c, { stopEpoch: 1, report });
  assert.deepEqual(readComparisonFile(JSON.stringify(saved)).report.rows, report.rows);
});

test('confounded factors can be aligned; pilot tuning uses validation separate from final test', () => {
  const before = confoundedComparison(), after = confoundedComparison(['rate', 'count', 'epochs', 'activation']);
  assert.notEqual(before.comparison.models[0].state.data.train.length, before.comparison.models[1].state.data.train.length);
  const [a, b] = after.comparison.models;
  assert.deepEqual(a.state.data.train, b.state.data.train);
  assert.equal(a.state.data.test, b.state.data.test);
  assert.equal(a.state.training.learningRate, b.state.training.learningRate);
  assert.equal(a.state.network.activation, b.state.network.activation);
  assert.deepEqual(after.epochs, [45, 45]);
  assert.notDeepEqual(a.state.network.sizes, b.state.network.sizes);
  const testPoints = independentPoints(SEEDS.test + 1000);
  const final = tuningComparison([0.12, 0.36], testPoints);
  for (const rate of RATE_CANDIDATES) {
    const pilot = tuningComparison([rate, rate]);
    assert.deepEqual(pilot.data.train, final.data.train);
    assert.notDeepEqual(pilot.data.test, testPoints);
    assert.equal(final.models[0].state.data.test, final.models[1].state.data.test);
    assert.deepEqual(repeat(pilot, PILOT_SEEDS).conditions.seeds, PILOT_SEEDS);
  }
});

test('research exports retain experiment identity, planned rows and entered text only', () => {
  const comparison = baselineComparison();
  const report = repeat(comparison, [1, 2, 3]);
  report.rows.pop();
  report.status = 'cancelled';
  const payload = JSON.stringify(makeSnapshot(comparison, { report, stopEpoch: 60 }));
  const run = captureResearch(payload, '研究実験 1');
  const md = researchMarkdown({ fields: { question: '同じ構造か？', interpretation: '今回のデータでの結果' } }, run);
  assert.match(md, /同じ構造か？/);
  assert.match(md, /今回のデータでの結果/);
  assert.match(md, /## 反復実験/);
  assert.doesNotMatch(md, /### 限界/);
  assert.ok(conditionRows(run).some(row => row[0] === 'パラメータ数' && row[1] === 21));
  const lines = verificationCsv(run.report, run.id).split('\r\n');
  assert.equal(lines.length, 7);
  assert.match(lines.at(-1), /,unfinished,/);
  assert.match(lines[1], /^研究実験 1,1,A,/);
  assert.match(lines[2], /^研究実験 1,1,B,/);
});
