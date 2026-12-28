import { test } from 'node:test';
import assert from 'node:assert/strict';
import { batchGradients } from '../js/core/trainer.js';
import { ClassificationRun } from '../js/quest/optimization/model.js';
import { Comparison, RateRun, criticalRate } from '../js/quest/training/run.js';
import { experiments, target, evaluation } from '../js/quest/training/presets.js';

function advance(run, count) {
  for (let i = 0; i < count; i++) run.step();
}

test('LAB 04 regression uses the measured curvature for convergence, oscillation and escape', () => {
  const [small, fast, crossing, periodic, divergent] = experiments.regression.ratios.map(ratio => {
    const run = new RateRun(false);
    run.rate = ratio * criticalRate;
    advance(run, 100);
    assert.ok(run.history.every(p => p.b === 0.4));
    return run;
  });
  assert.ok(fast.converged && fast.updates < small.updates);
  assert.ok(crossing.converged && crossing.history[1].dw > 0);
  assert.ok(Math.abs(periodic.current.w - periodic.history[0].w) < 1e-10);
  assert.ok(divergent.outside && divergent.current.loss > divergent.history[0].loss);
});

test('rate models start equal, update independently and match LAB 03', () => {
  const run = new Comparison('rate');
  const [a,b,c] = run.models;
  assert.deepEqual(a.initial, b.initial);
  assert.deepEqual(b.initial, c.initial);
  assert.notEqual(a.network.layers[0][0].weights, b.network.layers[0][0].weights);
  assert.deepEqual(a.data.train, new ClassificationRun().points);
  advance(run, evaluation);
  for (const m of run.models) {
    assert.equal(m.updates, evaluation);
    assert.equal(m.first, m.history.find(h => h.train.accuracy >= target)?.updates);
  }
  assert.ok(Math.abs(b.current.loss - 0.15153725849044744) < 1e-12);
  assert.ok(a.current.loss > b.current.loss);
  assert.ok(c.history.some(({train},i) => i && train.loss > c.history[i-1].train.loss + 0.001));
  run.reset([0.75,0.75,0.75]);
  advance(run, evaluation);
  for (const m of run.models) assert.deepEqual(m.history, b.history);
});

test('an invalid update freezes only the affected model at its last valid sample', () => {
  const run = new Comparison('rate');
  run.models[1].config.rate = Infinity;
  advance(run, 3);
  const bad = run.models[1];
  assert.equal(bad.failed, true);
  assert.deepEqual(bad.network.getParameters(), bad.initial);
  assert.deepEqual(run.models.map(m => m.updates), [3,0,3]);
});

test('seed trials freeze results at the evaluation point and separate partial runs', () => {
  const run = new Comparison('seed');
  const points = structuredClone(run.data.train);
  advance(run, evaluation);
  const expected = run.snapshot();
  assert.equal(new Set(expected.map(m => m.accuracy)).size, 3);
  advance(run, 9);
  run.newTrial();
  assert.deepEqual(run.trials, expected);
  assert.deepEqual(run.data.train, points);
  assert.equal(new Set(run.values).size, 3);
  advance(run, 2);
  const partial = run.snapshot();
  run.reset();
  advance(run, 2);
  assert.deepEqual(run.snapshot(), partial);
  run.newTrial(true);
  assert.deepEqual(run.trials.slice(3), partial);
  assert.equal(partial[0].updates, 2);
  assert.equal(partial[0].preset, false);
  assert.deepEqual(run.values, experiments.seed.values);
});

test('depth comparison uses incoming weight RMS before applying each update', () => {
  const run = new Comparison('depth');
  const expected = run.models.map(m => batchGradients(m.network,m.data.train).map(layer => {
    const values = layer.flatMap(row => row.weights);
    return Math.sqrt(values.reduce((sum,x) => sum + x*x, 0) / values.length);
  }));
  run.step();
  assert.deepEqual(run.models.map(m => m.parameterCount), [67,151,235]);
  run.models.forEach((m,i) => {
    assert.equal(m.rms.length, run.values[i]+1);
    m.rms.forEach((value,j) => assert.ok(Math.abs(value - expected[i][j]) < 1e-14));
  });
  assert.ok(run.models[2].rms[0] < run.models[0].rms[0] / 100);
  const initial = run.models.map(m => m.initial);
  run.config.activation = 'ReLU';
  run.reset();
  assert.deepEqual(run.models.map(m => m.initial), initial);
});
