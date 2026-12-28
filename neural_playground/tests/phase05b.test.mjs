import assert from 'node:assert/strict';
import test from 'node:test';
import { ComparisonPlan, modelSummary } from '../js/core/comparison.js';
import { readComparisonFile } from '../js/core/comparison-files.js';
import { NeuralNetwork } from '../js/core/neural-network.js';
import { comparisonCourseTransfer } from '../js/course/course-transfer.js';
import { inquiryRoute } from '../js/inquiry/controller.js';
import { STAGES } from '../js/inquiry/view.js';
import {
  EPOCH_TARGET, layeredNetwork, LAYER_START, SEEDS, setLayeredParameters, STRUCTURE_EXPERIMENTS, structureComparison,
} from '../js/inquiry/part-two/scenarios.js';
import { sampleFields } from '../js/visualization/fields.js';

const train = (comparison, epochs = EPOCH_TARGET) => {
  const plan = new ComparisonPlan(comparison.models.map(model => model.trainer), 'target', epochs);
  while (plan.active) plan.step();
  return comparison.models.map(model => model.trainer.measure().train);
};
const preset = (id, seed = SEEDS[0]) => {
  const { pattern, layouts } = STRUCTURE_EXPERIMENTS[id];
  return structureComparison(pattern, layouts, seed);
};
const prediction = ({ network, threshold }, x, y) => Number(network.forward(x, y).at(-1)[0] >= threshold);

test('Part 2 has nine direct stage URLs and its own summary without changing Part 1 routing', () => {
  const partTwo = STAGES.filter(stage => stage.partIndex === 1);
  assert.equal(partTwo.length, 9);
  for (const [index, stage] of partTwo.entries()) {
    assert.equal(stage.themeIndex, Math.floor(index / 3));
    assert.equal(stage.stageIndex, index % 3);
    assert.equal(inquiryRoute('#inquiry/' + stage.route), stage.route);
  }
  assert.equal(inquiryRoute('#inquiry/structure/summary'), 'structure/summary');
  assert.equal(inquiryRoute('#inquiry/summary'), 'summary');
});

test('width comparison changes only the distribution across the two initial presets', () => {
  const straight = preset('simple');
  const rings = preset('rings');
  assert.deepEqual({ ...straight.common, dataset: { ...straight.common.dataset, pattern: 'circles' } }, rings.common);
  assert.deepEqual(straight.models.map(m => m.trainer.initialParameters), rings.models.map(m => m.trainer.initialParameters));
  assert.equal(rings.models[0].state.data, rings.models[1].state.data);
  const [a, b] = rings.models;
  a.trainer.step();
  b.trainer.step();
  assert.deepEqual(a.trainer.order, b.trainer.order);
  assert.deepEqual(train(straight).map(metric => metric.correct), [96, 96]);
  assert.deepEqual(train(rings).map(metric => metric.correct), [73, 96]);
  assert.deepEqual([[0, 0], [-0.82, 0], [0.82, 0], [0, -0.82], [0, 0.82]].map(([x,y]) =>
    prediction(b.state, x, y)), [0, 1, 1, 1, 1]);
});

test('every default training preset yields its measured results and four seeds complete without substitution', () => {
  const results = {
    simple: [96, 96], rings: [73, 96], 'choose-width': [73, 96], depth: [86, 96],
    'depth-limit': [95, 48], 'equal-neurons': [96, 48], 'equal-parameters': [96, 75],
  };
  for (const id of Object.keys(STRUCTURE_EXPERIMENTS)) {
    assert.deepEqual(train(preset(id)).map(metric => metric.correct), results[id]);
    for (const seed of SEEDS.slice(1)) {
      const experiment = preset(id, seed);
      assert.ok(train(experiment).every(metric => metric.count === 96 && Number.isFinite(metric.loss)));
      assert.ok(experiment.models.every(({trainer}) => trainer.epochs === EPOCH_TARGET));
    }
  }
  const alternate = train(preset('depth-limit', 19));
  assert.deepEqual(alternate.map(metric => metric.correct), [95, 96]);
});

test('two real ReLU layers produce the diamond ring and respond to bias, output and cutoff changes', () => {
  const state = layeredNetwork();
  const [inputs, h, q, output] = state.network.forward(-0.5, 0.22);
  assert.deepEqual(Array.from(inputs), [-0.5, 0.22]);
  assert.deepEqual(Array.from(h), [0, 0.5, 0.22, 0]);
  assert.ok(Math.abs(q[0] - 0.42) < 1e-12);
  assert.ok(Math.abs(q[1] - 0.02) < 1e-12);
  assert.ok(output[0] > 0.5);
  for (const [x, y, expected] of [[0, 0, 0], [0.42, 0, 0], [0, 0.62, 1], [-0.33, -0.37, 1], [0.94, 0, 0]]) {
    assert.equal(prediction(state, x, y), expected);
  }
  const before = sampleFields(state.network);
  setLayeredParameters(state, { ...LAYER_START, a: 0.45 });
  const after = sampleFields(state.network);
  assert.deepEqual(after.fields[1], before.fields[1]);
  assert.notDeepEqual(after.fields[2][0], before.fields[2][0]);
  assert.deepEqual(after.fields[2][1], before.fields[2][1]);
  assert.equal(prediction(state, 0, 0.62), 0);
  setLayeredParameters(state, { ...LAYER_START, multiplier: 0 });
  assert.equal(prediction(state, 0.94, 0), 1);
  setLayeredParameters(state, { ...LAYER_START, cutoff: 0.45 });
  assert.equal(prediction(state, 0, 0.7), 0);
});

test('parameter totals match the real weights and biases for displayed layouts', () => {
  const layouts = [[[], 3], [[2], 9], [[4], 17], [[8], 33], [[2, 2], 15], [[4, 4], 37], [[2, 2, 2, 2], 27],
    [[5], 21], [[3, 2], 20], [[2, 2, 2], 21]];
  for (const [widths, count] of layouts) {
    const network = new NeuralNetwork(widths, 'ReLU', SEEDS[0]);
    const summary = modelSummary(network);
    assert.equal(summary.hiddenNeurons, widths.reduce((sum, width) => sum + width, 0));
    assert.equal(summary.parameters, count);
    assert.equal(summary.layers.length, widths.length + 1);
    const actual = network.getParameters().flat();
    assert.equal(summary.weights, actual.reduce((sum, { weights }) => sum + weights.length, 0));
    assert.equal(summary.biases, actual.length);
  }
});

test('changing controlled widths and distributions starts clean, and a comparison transfer preserves an independent run', () => {
  const experiment = preset('equal-parameters');
  train(experiment, 2);
  const { source } = comparisonCourseTransfer(experiment, { stopEpoch: 90, title: '比較', points: 'train' });
  const { comparison, stopEpoch } = readComparisonFile(source);
  assert.equal(stopEpoch, 90);
  assert.deepEqual(comparison.models.map(m => m.trainer.getHistory()), experiment.models.map(m => m.trainer.getHistory()));
  assert.deepEqual(train(comparison, 3), train(experiment, 3));
  train(comparison, 4);
  assert.equal(experiment.models[0].trainer.epochs, 3);
  const next = structureComparison('spiral', [[6], [3]]);
  assert.equal(next.common.dataset.pattern, 'spiral');
  assert.deepEqual(next.models.map(m => m.trainer.epochs), [0, 0]);
  assert.deepEqual(next.models.map(m => m.state.network.hiddenLayers), [[6], [3]]);
});
