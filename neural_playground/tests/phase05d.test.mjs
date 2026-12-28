import assert from 'node:assert/strict';
import test from 'node:test';
import { evaluateModel } from '../js/core/metrics.js';
import { inquiryRoute } from '../js/inquiry/controller.js';
import { STAGES } from '../js/inquiry/view.js';
import {
  carryTraining, evaluateFinal, evaluationPlan, MAX_CHECKPOINTS, restoreCheckpoint, restoreTraining, saveCheckpoint,
} from '../js/inquiry/part-four/checkpoints.js';
import {
  EVALUATION_COUNT, evaluationData, independentPoints, modelOptions, OVERFIT, PREDICTION_EXPERIMENTS, processedCount,
  predictionData, predictionRun, SEEDS, STANDARD, trainingSample,
} from '../js/inquiry/part-four/scenarios.js';

function advance(runs, axis, amount, snapshots) {
  const plan = evaluationPlan(runs, axis, amount, snapshots);
  while (plan.active) plan.step();
}
const results = run => run.trainer.measure();

test('Part 4 adds eleven addressable stages and preserves previous summaries', () => {
  const entries = STAGES.filter(stage => stage.part.id === 'prediction');
  assert.equal(entries.length, 11);
  assert.deepEqual(entries.map(e => e.themeIndex), [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3]);
  for (const { route } of entries) assert.equal(inquiryRoute('#inquiry/' + route), route);
  assert.equal(inquiryRoute('#inquiry/prediction/summary'), 'prediction/summary');
  assert.equal(inquiryRoute('#inquiry/learning/summary'), 'learning/summary');
});

test('a smaller sample is a deterministic subset; shared evaluation points are independent and unchanged', () => {
  const data = predictionData();
  const small = predictionRun(data, { ...STANDARD, count: 20 });
  const large = predictionRun(data, { ...STANDARD, count: 300 });
  assert.deepEqual(small.state.data.train, large.state.data.train.slice(0, 20));
  assert.equal(small.state.data.test, large.state.data.test);
  assert.equal(small.state.data.test, data.evaluation);
  assert.equal(small.state.data.test.length, EVALUATION_COUNT);
  assert.ok(!data.evaluation.some(point => data.original.some(training => training.x1 === point.x1 && training.x2 === point.x2)));
  assert.deepEqual(predictionData().evaluation, data.evaluation);
  assert.deepEqual(predictionData('xor', { pool: 43 }).evaluation, data.evaluation);
  assert.deepEqual(small.trainer.initialParameters, large.trainer.initialParameters);
  assert.notEqual(small.state.network.layers, large.state.network.layers);
  assert.notDeepEqual(trainingSample(data, { count: 20, seed: 27183 }), small.state.data.train);
});

test('measurement preserves matched labels and direction; label corruption preserves coordinates and nested flips', () => {
  const source = predictionData();
  const clean = trainingSample(source, { count: 80 });
  const noisy = trainingSample(source, { count: 80, noise: 0.3 });
  const moderate = trainingSample(source, { count: 80, noise: 0.15 });
  const flipped = trainingSample(source, { count: 80, flips: 0.2 });
  const fewer = trainingSample(source, { count: 80, flips: 0.05 });
  assert.equal(flipped.filter(point => point.labelFlipped).length, 16);
  assert.equal(fewer.filter(point => point.labelFlipped).length, 4);
  clean.forEach((point, index) => {
    const a = noisy[index], b = moderate[index], c = flipped[index];
    assert.equal(a.sourceIndex, point.sourceIndex);
    assert.equal(a.label, point.label);
    assert.equal(Math.sign(a.x1 - point.x1), Math.sign(b.x1 - point.x1));
    assert.ok(Math.abs(b.x1 - point.x1) <= Math.abs(a.x1 - point.x1) + 1e-15);
    assert.equal(c.x1, point.x1);
    assert.equal(c.x2, point.x2);
    assert.equal(c.originalLabel, point.label);
    assert.equal(c.label, c.labelFlipped ? 1 - point.label : point.label);
    if (fewer[index].labelFlipped) assert.ok(c.labelFlipped);
  });
});

test('updates use given training labels and never depend on the validation or final points', () => {
  const source = predictionData();
  const config = { ...STANDARD, flips: 0.2 };
  const a = predictionRun(source, config);
  const b = predictionRun({ ...source, evaluation: independentPoints(SEEDS.test) }, config);
  const clean = predictionRun(source, STANDARD);
  advance([a, b, clean], 'update', 4);
  assert.deepEqual(a.state.network.getParameters(), b.state.network.getParameters());
  assert.notDeepEqual(a.state.network.getParameters(), clean.state.network.getParameters());
  assert.equal(a.state.data.train[0].originalLabel, clean.state.data.train[0].label);
  assert.equal(results(a).test.count, EVALUATION_COUNT);
  assert.deepEqual(a.state.data.train.filter(p => p.labelFlipped).map(p => p.label), b.state.data.train.filter(p => p.labelFlipped).map(p => p.label));
});

test('equal epochs and equal updates report different amounts of work', () => {
  const source = predictionData();
  const make = () => [20, 300].map(count => predictionRun(source, { ...STANDARD, count }));
  const epochs = make();
  advance(epochs, 'epoch', 55);
  assert.deepEqual(epochs.map(run => [run.trainer.updates, processedCount(run.trainer)]), [[110, 1100], [1045, 16500]]);
  assert.deepEqual(epochs.map(run => results(run).test.correct), [353, 500]);
  const updates = make();
  advance(updates, 'update', 110);
  assert.deepEqual(updates.map(run => [run.trainer.epochs, run.trainer.updates, processedCount(run.trainer)]),
    [[55, 110, 1100], [5, 110, 1740]]);
});

test('training moves into Stage 02 with the same weights, evaluation, and position, even inside an epoch', () => {
  const data = predictionData();
  const original = predictionRun(data, OVERFIT);
  advance([original], 'update', 117);
  const document = carryTraining(original.trainer);
  const restored = predictionRun(data, OVERFIT);
  restoreTraining(restored, document);
  assert.deepEqual(results(restored), results(original));
  assert.deepEqual(restored.state.network.getParameters(), original.state.network.getParameters());
  assert.equal(restored.trainer.offset, original.trainer.offset);
  advance([restored], 'update', 118);
  assert.equal(original.trainer.updates, 117);
  advance([original], 'update', 118);
  assert.deepEqual(restored.state.network.getParameters(), original.state.network.getParameters());
});

test('late overfitting is measured on independent points rather than inferred from a single gap', () => {
  const base = predictionRun(predictionData(), OVERFIT);
  advance([base], 'epoch', 400);
  const [earlier, late] = [200, 400].map(epoch => base.trainer.history[epoch]);
  assert.ok(earlier.train.loss > 0.07 && late.train.loss < 0.004);
  assert.ok(earlier.test.loss < 0.31 && late.test.loss > 0.54);
  assert.deepEqual([earlier.test.correct, late.test.correct], [444, 425]);
  const alternate = predictionRun(predictionData('xor', { pool: 43 }), OVERFIT, { weightSeed: 19 });
  advance([alternate], 'epoch', 400);
  assert.ok(alternate.trainer.history[400].test.loss < alternate.trainer.history[200].test.loss);
});

test('validation checkpoints restore exact metrics and final evaluation leaves selection history intact', () => {
  const source = predictionData();
  const run = predictionRun(source, OVERFIT);
  const snapshots = [saveCheckpoint(run.trainer)];
  advance([run], 'epoch', 400, snapshots);
  assert.equal(snapshots.length, MAX_CHECKPOINTS);
  assert.deepEqual(snapshots.map(s => s.epoch), Array.from({ length: MAX_CHECKPOINTS }, (_, i) => i * 10));
  const chosen = snapshots.reduce((a, b) => b.validation.loss < a.validation.loss ? b : a);
  assert.equal(chosen.epoch, 180);
  assert.deepEqual(evaluateModel(restoreCheckpoint(run.state, chosen)).test, chosen.validation);
  const last = run.state.network.getParameters();
  const history = run.trainer.getHistory();
  const points = independentPoints(SEEDS.test);
  assert.notDeepEqual(points, source.evaluation);
  assert.notDeepEqual(points, independentPoints(SEEDS.test + 1));
  const { test: final } = evaluateFinal(run.state, chosen, points);
  assert.equal(final.correct, 453);
  assert.equal(final.count, EVALUATION_COUNT);
  assert.deepEqual(run.state.network.getParameters(), last);
  assert.deepEqual(run.trainer.getHistory(), history);
});

test('every initial teaching condition produces usable real evaluation with shared held-out points', () => {
  for (const [pool, weightSeed] of [[SEEDS.pool, SEEDS.weights], [43, 19]]) {
    const source = predictionData('xor', { pool });
    for (const [id, settings] of Object.entries(PREDICTION_EXPERIMENTS)) {
      const controls = Object.fromEntries((settings.controls ?? []).map(control => [control.name, control.value]));
      const runs = modelOptions(id, controls).map(options => predictionRun(source, options, { weightSeed }));
      advance(runs, 'epoch', settings.epochs);
      for (const run of runs) {
        const { train, test } = results(run);
        assert.equal(train.count, run.options.count);
        assert.equal(run.state.data.test, source.evaluation);
        assert.equal(test.count, EVALUATION_COUNT);
        assert.ok(Number.isFinite(train.loss) && Number.isFinite(test.loss));
        assert.deepEqual(evaluationData(run.state.data.train, source.evaluation), run.state.data);
      }
    }
  }
});
