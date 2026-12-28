import assert from 'node:assert/strict';
import test from 'node:test';
import { createExperiment, DEFAULT_CONDITIONS } from '../js/core/experiment-state.js';
import { featuresById } from '../js/core/input-features.js';
import { DISTRIBUTIONS, EXPERIMENT_DOMAIN, generateDataset } from '../js/core/dataset.js';
import { experimentDocument, readExperimentDocument } from '../js/core/experiment-state.js';
import { Trainer } from '../js/core/trainer.js';
import { sampleFeature, sampleView, WIDE_VIEW } from '../js/visualization/fields.js';

test('all distributions retain the same samples and splits across features and views', () => {
  for (const pattern of Object.keys(DISTRIBUTIONS)) {
    const original = { ...DEFAULT_CONDITIONS.dataset, pattern };
    const dataset = { ...original, domain: EXPERIMENT_DOMAIN };
    const state = createExperiment({ dataset, model: { ...DEFAULT_CONDITIONS.model,
      hiddenLayers: [], inputFeatures: ['sin_x1', 'sin_x2'] } });
    // Periodic labels depend on the final coordinates, unlike the scale-invariant datasets.
    const old = generateDataset(original);
    const scale = pattern === 'periodic' ? 1 : EXPERIMENT_DOMAIN;
    for (const split of ['train', 'test']) {
      assert.deepEqual(state.data[split], old[split].map(({ x1, x2, label }) =>
        ({ x1: x1 * scale, x2: x2 * scale, label })));
    }
    assert.deepEqual(state.data, createExperiment({ ...DEFAULT_CONDITIONS, dataset }).data);
    assert.deepEqual(readExperimentDocument(experimentDocument(state)).data, state.data);
    const samples = sampleView(state.network, false);
    assert.equal(samples.domain, EXPERIMENT_DOMAIN);
    assert.deepEqual(samples.fields[0][0], sampleFeature(featuresById.get('sin_x1'), samples.size, samples.domain));
  }
});

function crossings(values) {
  return values.slice(1).reduce((count, value, i) =>
    count + Number((value >= 0.5) !== (values[i] >= 0.5)), 0);
}

test('wide feature samples preserve each axis and use a separate cache from standard previews', () => {
  const size = 65;
  for (const id of ['x1', 'x2', 'sin_x1', 'sin_x2']) {
    const feature = featuresById.get(id);
    const wide = sampleFeature(feature, size, WIDE_VIEW.domain);
    assert.notEqual(wide, sampleFeature(feature, size));
    for (let i = 0; i < wide.length; i++) {
      const x = WIDE_VIEW.domain * (2 * (i % size) / (size - 1) - 1);
      const y = WIDE_VIEW.domain * (1 - 2 * Math.floor(i / size) / (size - 1));
      assert.equal(wide[i], feature.transform(x, y));
    }
  }
});

test('periodic labels use final coordinates without label noise', () => {
  for (const noise of [0, 0.045, 0.3]) {
    const { points } = generateDataset({ ...DEFAULT_CONDITIONS.dataset, pattern: 'periodic', noise });
    for (const { x1, x2, label } of points) {
      const sum = Math.sin(x1) + Math.sin(x2);
      assert.ok(Math.abs(sum) > 0.15);
      assert.equal(label, Number(sum > 0));
    }
  }
});

test('periodic logistic regression needs both sine features for high accuracy', () => {
  const dataset = { ...DEFAULT_CONDITIONS.dataset, pattern: 'periodic', domain: EXPERIMENT_DOMAIN };
  for (const inputFeatures of [['x1', 'x2'], ['sin_x1'], ['sin_x2'], ['sin_x1', 'sin_x2']]) {
    const sine = inputFeatures.includes('sin_x1') && inputFeatures.includes('sin_x2');
    const state = createExperiment({ dataset, model: { ...DEFAULT_CONDITIONS.model, inputFeatures, hiddenLayers: [] } });
    const trainer = new Trainer(state);
    while (trainer.epochs < 60) trainer.step();
    const { train, test } = trainer.measure();
    if (inputFeatures.length === 1) {
      assert.ok(test.accuracy > 0.6 && test.accuracy < 0.95);
      continue;
    }
    if (sine) assert.ok(train.accuracy >= 0.95 && test.accuracy >= 0.95);
    else assert.ok(train.accuracy < 0.75 && test.accuracy < 0.75);
    if (sine) {
      // Equal contributions on both axes and a small intercept give near-diamond contours.
      const [[{ weights: [a, b], bias }]] = state.network.getParameters();
      assert.ok(a > 0 && b > 0 && Math.abs(a - b) + Math.abs(bias) < 0.15 * Math.min(a, b));
    }
    const { network } = state;
    const before = network.getParameters();
    const { fields, size, domain } = sampleView(network, true, false);
    const values = fields[0][0];
    const mid = (size - 1) / 2;
    assert.ok(domain >= 3 * Math.PI);
    assert.ok(state.data.points.every(({ x1, x2 }) => Math.max(Math.abs(x1), Math.abs(x2)) <= EXPERIMENT_DOMAIN));
    assert.equal(values[0], network.forward(-domain, domain).at(-1)[0]);
    for (const line of [values.slice(mid * size, (mid + 1) * size), values.filter((_, i) => i % size === mid)]) {
      if (sine) assert.ok(crossings(line) >= 6);
      else assert.equal(crossings(line), 1);
    }
    const standard = sampleView(network, false);
    assert.equal(standard.domain, EXPERIMENT_DOMAIN);
    assert.equal(standard.fields.at(-1)[0][0], network.forward(-standard.domain, standard.domain).at(-1)[0]);
    assert.deepEqual(network.getParameters(), before);
  }
});
