import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTIVATIONS } from '../js/core/activations.js';
import { DISTRIBUTIONS, generateDataset } from '../js/core/dataset.js';
import { createExperiment, DEFAULT_CONDITIONS, restoreExperiment, serializeExperiment } from '../js/core/experiment-state.js';
import { NeuralNetwork, PARAMETER_LIMIT } from '../js/core/neural-network.js';
import { classifyPoints, getScale, sampleFields, traceBoundary } from '../js/visualization/fields.js';

function close(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-12, actual + ' ≠ ' + expected);
}

test('すべての分布をシードで再現できる', () => {
  for (const pattern of Object.keys(DISTRIBUTIONS)) {
    const settings = { ...DEFAULT_CONDITIONS.dataset, pattern, trainRatio: 0.7 };
    const first = generateDataset(settings);
    assert.deepEqual(first, generateDataset(settings));
    assert.notDeepEqual(first, generateDataset({ ...settings, seed: settings.seed + 1 }));
    assert.equal(first.points.length, 200);
    assert.equal(first.train.length, 140);
    assert.equal(first.test.length, 60);
    assert.equal(first.points.filter(point => point.label === 1).length, 100);
    assert.equal(new Set([...first.train, ...first.test]).size, 200);
  }
});

test('初期分布は直線で分離できる', () => {
  for (const { x1, x2, label } of createExperiment().data.points) {
    assert.equal(Number(0.8 * x1 + 0.6 * x2 > 0), label);
  }
});

test('活性化関数と微分が期待値に一致する', () => {
  for (const [name, value, expected, derivative] of [
    ['Linear', -2, -2, 1],
    ['ReLU', -2, 0, 0],
    ['ReLU', 2, 2, 1],
    ['ReLU', 0, 0, 0],
    ['Tanh', Math.log(3) / 2, 0.5, 0.75],
    ['Sigmoid', Math.log(3), 0.75, 0.1875],
  ]) {
    close(ACTIVATIONS[name].apply(value), expected);
    close(ACTIVATIONS[name].derivative(value), derivative);
  }
  assert.equal(ACTIVATIONS.Sigmoid.apply(-1e300), 0);
  assert.equal(ACTIVATIONS.Sigmoid.apply(1e300), 1);
});

test('手計算と同じ順伝播結果を全層から取得できる', () => {
  const network = new NeuralNetwork([2], 'ReLU', 42);
  network.setParameters([
    [{ weights: [2, -1], bias: 0.5 }, { weights: [-1, 1], bias: 0 }],
    [{ weights: [1.5, 4], bias: -1 }],
  ]);
  const buffer = network.createBuffer();
  assert.equal(network.forward(0.75, 0.25, buffer), buffer);
  assert.deepEqual(Array.from(buffer[0]), [0.75, 0.25]);
  assert.deepEqual(Array.from(buffer[1]), [1.75, 0]);
  close(buffer[2][0], 1 / (1 + Math.exp(-1.625)));
});

test('Linearの多層モデルは出力Sigmoidの直前まで一つのアフィン変換にまとめられる', () => {
  const network = new NeuralNetwork([2, 1], 'Linear', 42);
  network.setParameters([
    [{ weights: [2, 1], bias: 3 }, { weights: [-1, 3], bias: -2 }],
    [{ weights: [4, -2], bias: 1 }],
    [{ weights: [-0.5], bias: 7 }],
  ]);
  for (const [x, y] of [[0, 0], [0.3, 0.9], [-1, 1], [1, -1]]) {
    const output = network.forward(x, y).at(-1)[0];
    close(output, 1 / (1 + Math.exp(-(-5 * x + y - 1.5))));
  }
});

test('隠れ層0層で、手動変更が予測・正解率・分類境界に反映される', () => {
  const state = createExperiment({ ...DEFAULT_CONDITIONS, model: { hiddenLayers: [], activation: 'Tanh' } });
  const { network } = state;
  network.setParameters([[{ weights: [0.8, 0.6], bias: 0 }]]);
  assert.equal(network.forward(0, 0).at(-1)[0], 0.5);
  assert.equal(classifyPoints(state).correct, 200);
  const { fields, size } = sampleFields(network, 5);
  const crossings = [];
  const context = { moveTo: (...point) => crossings.push(point), lineTo: (...point) => crossings.push(point) };
  traceBoundary(context, fields.at(-1)[0], size, 0.5, 0, 0, 4);
  assert.ok(crossings.length > 0);
  assert.ok(crossings.some(([x, y]) => x === 2 && y === 2));
  network.setParameter(1, 0, null, 2);
  assert.equal(classifyPoints(state).correct, 100);
  const changed = sampleFields(network, 5);
  assert.ok(changed.fields.at(-1)[0].every(value => value > 0.5));
  crossings.length = 0;
  traceBoundary(context, changed.fields.at(-1)[0], size, 0.5, 0, 0, 4);
  assert.equal(crossings.length, 0);
});

test('各ニューロンの格子値は座標ごとの順伝播結果と一致する', () => {
  for (const hiddenLayers of [[], [1], [4, 2], [8, 8, 8, 8, 8, 8]]) {
    const network = new NeuralNetwork(hiddenLayers, 'ReLU', 11);
    const { fields, maximum } = sampleFields(network, 5);
    const expected = network.forward(0.5, 1);
    assert.deepEqual(fields.map(layer => layer.length), [2, ...hiddenLayers, 1]);
    fields.forEach((layer, layerIndex) => layer.forEach((values, neuron) => {
      assert.equal(values[3], expected[layerIndex][neuron]);
      const scale = getScale(network, layerIndex, maximum);
      assert.ok(values.every(value => value >= scale.min && value <= scale.max));
    }));
  }
});

test('JSON復元後も構成、データ、順伝播、正解率を再現できる', () => {
  const state = createExperiment({
    ...DEFAULT_CONDITIONS,
    dataset: { ...DEFAULT_CONDITIONS.dataset, pattern: 'xor', trainRatio: 0.6 },
    model: { hiddenLayers: [3, 2], activation: 'ReLU' },
    threshold: 0.65,
  });
  state.network.setParameter(1, 1, 0, -2.4);
  state.network.setParameter(3, 0, null, 0.37);
  const snapshot = serializeExperiment(state);
  const restored = restoreExperiment(snapshot);
  assert.equal(serializeExperiment(restored), snapshot);
  assert.deepEqual(restored.data, state.data);
  assert.deepEqual(sampleFields(restored.network, 5), sampleFields(state.network, 5));
  assert.deepEqual(classifyPoints(restored), classifyPoints(state));
  state.network.reset(state.weightSeed);
  assert.deepEqual(state.network.getParameters(),
    new NeuralNetwork([3, 2], 'ReLU', state.weightSeed, state.network.initialization).getParameters());
});

test('不正値を拒否し、許容範囲の最大構成でも順伝播は有限値になる', () => {
  const network = new NeuralNetwork([8, 8, 8, 8, 8, 8], 'Linear', 10);
  const valid = network.getParameters();
  const invalid = network.getParameters();
  invalid.at(-1)[0].bias = Infinity;
  assert.throws(() => network.setParameters(invalid), RangeError);
  assert.throws(() => network.setParameter(1, 0, 2, 1), RangeError);
  assert.throws(() => network.setParameter(1, 0, null, PARAMETER_LIMIT + 1), RangeError);
  assert.throws(() => network.setParameter(1, 0, null, NaN), RangeError);
  assert.deepEqual(network.getParameters(), valid);
  assert.throws(() => new NeuralNetwork([0], 'Tanh', 42), RangeError);
  assert.throws(() => new NeuralNetwork([9], 'Tanh', 42), RangeError);
  assert.throws(() => new NeuralNetwork(Array(7).fill(1), 'Tanh', 42), RangeError);
  assert.throws(() => restoreExperiment('{"version":1,"parameters":[]}'));
  assert.throws(() => restoreExperiment('bad json'));
  network.setParameters(valid.map(layer => layer.map(({ weights }) => ({
    weights: weights.fill(PARAMETER_LIMIT),
    bias: PARAMETER_LIMIT,
  }))));
  assert.ok(network.forward(1, 1).every(layer => layer.every(Number.isFinite)));
});
