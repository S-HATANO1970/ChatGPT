import assert from 'node:assert/strict';
import test from 'node:test';
import { ComparisonPlan } from '../js/core/comparison.js';
import { Trainer } from '../js/core/trainer.js';
import { inquiryRoute } from '../js/inquiry/controller.js';
import { STAGES } from '../js/inquiry/view.js';
import { structureComparison, STRUCTURE_EXPERIMENTS } from '../js/inquiry/part-two/scenarios.js';
import { descentStep, predictionRows, QUADRATIC, TWO_VALLEYS } from '../js/inquiry/part-three/descent-model.js';
import { trackedPlan } from '../js/inquiry/part-three/network-activities.js';
import {
  LEARNING_EPOCHS, observationState, rateComparison, representationComparison, revisitComparison, seedComparison,
} from '../js/inquiry/part-three/scenarios.js';

function run(comparison, epochs = LEARNING_EPOCHS, indices = [0, 1]) {
  const plan = new ComparisonPlan(indices.map(index => comparison.models[index].trainer), 'target', epochs);
  while (plan.active) plan.step();
  return comparison.models.map(({ trainer }) => trainer.measure().train);
}
const close = (a, b, tolerance = 1e-9) => assert.ok(Math.abs(a - b) < tolerance, a + ' vs ' + b);

test('Part 3 exposes independent, directly addressable stages and a summary', () => {
  const stages = STAGES.filter(stage => stage.part.id === 'learning');
  assert.equal(stages.length, 11);
  assert.deepEqual(stages.map(({ themeIndex, stageIndex }) => [themeIndex, stageIndex]),
    [[0, 0], [0, 1], [1, 0], [1, 1], [1, 2], [2, 0], [2, 1], [2, 2], [3, 0], [3, 1], [3, 2]]);
  for (const { route } of stages) assert.equal(inquiryRoute('#inquiry/' + route), route);
  assert.equal(inquiryRoute('#inquiry/learning/summary'), 'learning/summary');
  assert.equal(inquiryRoute('#inquiry/structure/summary'), 'structure/summary');
});

test('manual representation is preserved at epoch zero while seeds yield different trained results', () => {
  for (const [seed, expected] of [[42, 86], [19, 96]]) {
    const c = representationComparison(seed);
    const [reference, trainee] = c.models;
    const parameters = reference.state.network.getParameters();
    assert.deepEqual(reference.state.network.sizes, trainee.state.network.sizes);
    assert.equal(reference.state.network.activation, trainee.state.network.activation);
    assert.equal(reference.state.data, trainee.state.data);
    assert.notDeepEqual(parameters, trainee.state.network.getParameters());
    assert.deepEqual(run(c, 70, [1]).map(m => m.correct), [92, expected]);
    assert.equal(reference.trainer.updates, 0);
    assert.equal(reference.trainer.history.length, 1);
    assert.deepEqual(reference.state.network.getParameters(), parameters);
  }
});

test('reported MSE equals the squared residuals and both gradients agree with numerical differences', () => {
  for (const w of [-2, -1, 0, 1, 2, 5.5]) {
    const rows = predictionRows(w);
    assert.deepEqual(rows.map(row => row.expected), [2, 4, 6]);
    close(QUADRATIC.loss(w), rows.reduce((sum, { error }) => sum + error ** 2, 0) / 3);
    for (const surface of [QUADRATIC, TWO_VALLEYS]) {
      const step = 1e-5;
      const derivative = (surface.loss(w + step) - surface.loss(w - step)) / (2 * step);
      close(surface.gradient(w), derivative, 1e-6);
    }
  }
  const result = descentStep(QUADRATIC, -1, 0.05);
  close(result.gradient, -28);
  close(result.delta, 1.4);
  close(result.next, 0.4);
  close(result.loss, 42);
  close(result.nextLoss, 11.9466666667);
  assert.equal(QUADRATIC.loss(2), 0);
});

test('the four one-dimensional rates converge at different speeds or diverge visibly and safely', () => {
  const result = rate => {
    let weight = -1;
    for (let i = 0; i < 6; i++) weight = descentStep(QUADRATIC, weight, rate).next;
    return weight;
  };
  assert.ok(Math.abs(result(0.05) - 2) < Math.abs(result(0.01) - 2));
  assert.ok(result(0.15) < 2);
  assert.ok(descentStep(QUADRATIC, -1, 0.15).next > 2);
  assert.ok(Math.abs(result(0.25) - 2) > 3);
  assert.throws(() => {
    let weight = -1;
    for (let index = 0; index < 60; index++) weight = descentStep(QUADRATIC, weight, 0.25).next;
  }, /停止しました/);
});

test('two valleys lead to distinct verified minima', () => {
  const valleys = [-1.45, 1.45].map(initial => {
    let weight = initial;
    for (let i = 0; i < 60; i++) weight = descentStep(TWO_VALLEYS, weight, 0.05).next;
    close(TWO_VALLEYS.gradient(weight), 0, 1e-8);
    return weight;
  });
  close(valleys[0], -1.035578714);
  close(valleys[1], 0.960149555);
  assert.ok(TWO_VALLEYS.loss(valleys[0]) < TWO_VALLEYS.loss(valleys[1]));
});

test('network observation reports the actual before-and-after update; loss can fall while accuracy is unchanged', () => {
  const trainer = new Trainer(observationState());
  const baseline = trainer.measure().train;
  const parameters = trainer.state.network.getParameters();
  let last;
  const plan = trackedPlan(trainer, 'update', 70, value => { last = value; });
  plan.step();
  assert.equal(plan.active, false);
  assert.deepEqual(last.before, parameters);
  assert.deepEqual(last.after, trainer.state.network.getParameters());
  assert.notDeepEqual(last.after, parameters);
  assert.equal(trainer.measure().train.correct, baseline.correct);
  assert.ok(trainer.measure().train.loss < baseline.loss);
});

test('rate comparison clones initial weights, keeps the same sample order and exhibits unequal or unstable loss', () => {
  const c = rateComparison('xor', [4], [0.05, 0.5]);
  const [a, b] = c.models;
  assert.deepEqual(a.trainer.initialParameters, b.trainer.initialParameters);
  assert.notEqual(a.trainer.initialParameters, b.trainer.initialParameters);
  assert.equal(a.state.data, b.state.data);
  a.trainer.step();
  b.trainer.step();
  assert.deepEqual(a.trainer.order, b.trainer.order);
  const [slow, fast] = run(c);
  assert.equal(slow.correct, fast.correct);
  assert.ok(fast.loss < 0.021 && slow.loss > 0.29);
  const unstable = rateComparison('xor', [4], [0.5, 8]);
  const [, high] = run(unstable);
  assert.equal(high.correct, 48);
  assert.ok(unstable.models[1].trainer.history.slice(1).some((record, index) =>
    record.train.loss > unstable.models[1].trainer.history[index].train.loss + 0.02));
  const restarted = rateComparison('xor', [4], [0.1, 2]);
  assert.deepEqual(restarted.models[0].state.network.getParameters(), a.trainer.initialParameters);
  assert.equal(restarted.models[0].trainer.updates, 0);
});

test('seeds alone change outcomes; copying the A initialization reproduces B exactly', () => {
  const unequal = seedComparison([42, 19]);
  assert.equal(unequal.models[0].state.data, unequal.models[1].state.data);
  assert.deepEqual(unequal.models[0].state.training, unequal.models[1].state.training);
  assert.deepEqual(run(unequal).map(metric => metric.correct), [86, 96]);
  const aligned = seedComparison([42, 42]);
  const [a, b] = aligned.models;
  assert.deepEqual(a.trainer.initialParameters, b.trainer.initialParameters);
  assert.deepEqual(run(aligned)[0], b.trainer.measure().train);
  assert.deepEqual(a.trainer.getHistory(), b.trainer.getHistory());
  assert.deepEqual(a.state.network.getParameters(), b.state.network.getParameters());
});

test('both structure comparisons reproduce the Part 2 presets and can vary one shared condition', () => {
  for (const [index, id] of [[0, 'equal-neurons'], [1, 'equal-parameters']]) {
    const { pattern, layouts } = STRUCTURE_EXPERIMENTS[id];
    const existing = structureComparison(pattern, layouts, 42);
    const revisit = revisitComparison(index, 42, 0.24);
    assert.deepEqual(revisit.common, existing.common);
    assert.deepEqual(revisit.models.map(m => m.trainer.initialParameters), existing.models.map(m => m.trainer.initialParameters));
    assert.deepEqual(run(revisit, 90), run(existing, 90));
    const otherRate = revisitComparison(index, 42, 0.5);
    assert.deepEqual(otherRate.common.dataset, revisit.common.dataset);
    assert.deepEqual(otherRate.models.map(m => m.trainer.initialParameters), revisit.models.map(m => m.trainer.initialParameters));
  }
});
