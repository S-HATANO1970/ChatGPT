import assert from 'node:assert/strict';
import test from 'node:test';
import { generateDataset } from '../js/core/dataset.js';
import { createExperiment, DEFAULT_CONDITIONS, restoreExperiment, serializeExperiment } from '../js/core/experiment-state.js';
import { binaryCrossEntropy, evaluateModel } from '../js/core/metrics.js';
import { NeuralNetwork, PARAMETER_LIMIT } from '../js/core/neural-network.js';
import { PRESETS } from '../js/core/presets.js';
import { batchGradients, DEFAULT_TRAINING, Trainer, validateTraining } from '../js/core/trainer.js';
import { sampleFields } from '../js/visualization/fields.js';

const POINTS = [{ x1: 0.3, x2: -0.4, label: 1 }, { x1: -0.6, x2: 0.9, label: 0 }];

function meanLoss(network) {
  const outputs = network.createBuffer();
  const logits = network.sizes.slice(1).map(size => new Float64Array(size));
  return POINTS.reduce((total, { x1, x2, label }) => {
    network.forward(x1, x2, outputs, logits);
    return total + binaryCrossEntropy(logits.at(-1)[0], label);
  }, 0) / POINTS.length;
}

function checkGradients(hiddenLayers, activation) {
  const network = new NeuralNetwork(hiddenLayers, activation, 11, 'adaptive');
  const parameters = network.getParameters().map(layer => layer.map(({ weights }, index) => ({
    weights: weights.map(value => value * 0.25), bias: index % 2 === 0 ? 0.7 : -0.7,
  })));
  network.setParameters(parameters);
  const gradients = batchGradients(network, POINTS);
  const epsilon = 1e-5;
  for (const [layer, neurons] of parameters.entries()) {
    for (const [neuron, { weights, bias }] of neurons.entries()) {
      for (const [index, value] of [...weights, bias].entries()) {
        const input = index === weights.length ? null : index;
        const gradient = gradients[layer][neuron];
        network.setParameter(layer + 1, neuron, input, value + epsilon);
        const plus = meanLoss(network);
        network.setParameter(layer + 1, neuron, input, value - epsilon);
        const minus = meanLoss(network);
        network.setParameter(layer + 1, neuron, input, value);
        const numeric = (plus - minus) / (2 * epsilon);
        const actual = input === null ? gradient.bias : gradient.weights[input];
        assert.ok(Math.abs(numeric - actual) < 1e-8, JSON.stringify({ layer, neuron, input, numeric, actual }));
      }
    }
  }
  assert.deepEqual(network.getParameters(), parameters);
}

test('隠れ層なしの全パラメータを中心差分で検証する', () => checkGradients([], 'Linear'));

for (const activation of ['Linear', 'ReLU', 'Tanh', 'Sigmoid']) {
  test(activation + ' の1層と複数層の全パラメータを中心差分で検証する', () => {
    checkGradients([3], activation);
    checkGradients([3, 2, 2], activation);
  });
}

test('極端なlogitでも損失と勾配は有限で、閾値ちょうどはクラス1になる', () => {
  assert.equal(binaryCrossEntropy(1e100, 0), 1e100);
  assert.equal(binaryCrossEntropy(-1e100, 1), 1e100);
  assert.equal(binaryCrossEntropy(1e100, 1), 0);
  assert.equal(binaryCrossEntropy(-1e100, 0), 0);
  const network = new NeuralNetwork([], 'Linear', 0);
  network.setParameters([[{ weights: [0, 0], bias: PARAMETER_LIMIT }]]);
  const gradients = batchGradients(network, POINTS);
  assert.equal(gradients[0][0].bias, 0.5);
  network.setParameter(1, 0, null, 0);
  const metrics = evaluateModel({ network, data: { points: POINTS, train: POINTS, test: [] }, threshold: 0.5 }, true);
  assert.deepEqual(metrics.points.map(point => point.matches), [true, false]);
  assert.equal(metrics.train.loss, Math.log(2));
  assert.deepEqual(metrics.test, { count: 0, correct: 0, loss: null, accuracy: null });
});

test('分割シードは標本点を変えず、両方の分割にクラス別の割合を保つ', () => {
  const settings = DEFAULT_CONDITIONS.dataset;
  const first = generateDataset(settings);
  const second = generateDataset({ ...settings, splitSeed: settings.splitSeed + 1 });
  assert.deepEqual(first.points, second.points);
  assert.notDeepEqual(first.train, second.train);
  assert.deepEqual(generateDataset(settings), first);
  assert.deepEqual(first.train.reduce((counts, point) => (++counts[point.label], counts), [0, 0]), [80, 80]);
  assert.deepEqual(first.test.reduce((counts, point) => (++counts[point.label], counts), [0, 0]), [20, 20]);
  assert.equal(new Set([...first.train, ...first.test]).size, first.points.length);
  for (const count of [2, 3, 9, 11]) {
    const tiny = generateDataset({ ...settings, count, trainRatio: 0.5 });
    assert.equal(tiny.train.length, Math.floor(count / 2));
    if (count >= 4) assert.equal(new Set(tiny.train.map(point => point.label)).size, 2);
  }
});

test('学習データと初期モデルが同じなら、テストデータだけの変更は更新を変えない', () => {
  const a = createExperiment();
  const b = createExperiment();
  const newTest = b.data.test.map(point => ({ ...point, label: 1 - point.label }));
  b.data = { points: [...b.data.train, ...newTest], train: b.data.train, test: newTest };
  const first = new Trainer(a);
  const second = new Trainer(b);
  for (let index = 0; index < 30; index++) {
    first.step();
    second.step();
  }
  assert.deepEqual(a.network.getParameters(), b.network.getParameters());
  assert.equal(first.history.at(-1).train.loss, second.history.at(-1).train.loss);
  assert.notEqual(first.history.at(-1).test.loss, second.history.at(-1).test.loss);
});

test('6つのプリセットの学習を実行し、XORの直線モデルの限界も確かめる', () => {
  assert.deepEqual(PRESETS[1].conditions.model.inputFeatures, ['sin_x1', 'sin_x2']);
  assert.deepEqual(PRESETS[3].conditions.model.inputFeatures, ['x1_x2']);
  const results = PRESETS.map(({ conditions }) => {
    const trainer = new Trainer(createExperiment(conditions));
    while (trainer.epochs < 60) trainer.step();
    assert.equal(trainer.updates, 600);
    assert.equal(trainer.getHistory().length, 61);
    return trainer.history.at(-1);
  });
  for (const index of [0, 1, 3, 4, 5]) {
    assert.ok(results[index].train.accuracy >= 0.95);
    assert.ok(results[index].test.accuracy >= 0.95);
    assert.ok(results[index].train.loss < 0.15);
  }
  assert.ok(results[2].train.accuracy < 0.7);
  assert.ok(results[2].test.accuracy < 0.7);
  const xor = createExperiment(PRESETS[2].conditions).data;
  for (const index of [3, 4]) assert.deepEqual(createExperiment(PRESETS[index].conditions).data, xor);
});

test('異なる速度でも同じ更新結果になり、手動パラメータにリセットして同じ順序で再開できる', () => {
  const a = createExperiment({ ...DEFAULT_CONDITIONS, training: { ...DEFAULT_TRAINING, batchSize: 31, speed: 10 } });
  const b = createExperiment({ ...DEFAULT_CONDITIONS, training: { ...a.training, speed: 240 } });
  for (const state of [a, b]) state.network.setParameter(1, 0, 0, -0.42);
  const trainer = new Trainer(a);
  const other = new Trainer(b);
  for (let index = 0; index < 17; index++) {
    trainer.step();
    sampleFields(b.network, 5);
    other.step();
  }
  const expected = a.network.getParameters();
  assert.deepEqual(b.network.getParameters(), expected);
  assert.deepEqual(trainer.getHistory(), other.getHistory());
  assert.equal(trainer.epochs, 2);
  assert.equal(trainer.offset, 155);
  trainer.reset();
  assert.deepEqual(a.network.getParameters(), trainer.initialParameters);
  assert.equal(trainer.updates, 0);
  assert.equal(trainer.epochs, 0);
  assert.equal(trainer.offset, 0);
  assert.equal(trainer.history.length, 1);
  for (let index = 0; index < 17; index++) trainer.step();
  assert.deepEqual(a.network.getParameters(), expected);
});

test('途中のJSONから同じ格子・評価値・学習順序を復元する', () => {
  const state = createExperiment(PRESETS[5].conditions);
  const original = new Trainer(state);
  for (let index = 0; index < 27; index++) original.step();
  const snapshot = serializeExperiment(state, original);
  const restored = restoreExperiment(snapshot);
  const resumed = new Trainer(restored, restored.checkpoint);
  assert.equal(serializeExperiment(restored, resumed), snapshot);
  assert.deepEqual(sampleFields(state.network, 9), sampleFields(restored.network, 9));
  assert.deepEqual(evaluateModel(state), evaluateModel(restored));
  for (let index = 0; index < 33; index++) {
    original.step();
    resumed.step();
  }
  assert.equal(serializeExperiment(restored, resumed), serializeExperiment(state, original));
  const broken = JSON.parse(snapshot);
  broken.checkpoint.history[1].test.loss = -1;
  assert.throws(() => restoreExperiment(JSON.stringify(broken)), /履歴/);
});

test('Phase 01のJSONは当時の点、分割、パラメータ、初期化を保持する', () => {
  const { splitSeed, ...dataset } = DEFAULT_CONDITIONS.dataset;
  const model = { hiddenLayers: [2], activation: 'Tanh' };
  const network = new NeuralNetwork(model.hiddenLayers, model.activation, dataset.seed);
  const parameters = network.getParameters();
  const restored = restoreExperiment(JSON.stringify({ version: 1, dataset, model, parameters, threshold: 0.5 }));
  assert.equal(restored.network.initialization, 'legacy');
  assert.deepEqual(restored.network.getParameters(), parameters);
  assert.deepEqual(restored.data, generateDataset(dataset));
  restored.network.setParameter(1, 0, null, 1);
  restored.network.reset(restored.weightSeed);
  assert.deepEqual(restored.network.getParameters(), parameters);
  assert.deepEqual(restoreExperiment(serializeExperiment(restored)).data, restored.data);
});

test('発散した更新はまとめて拒否され、学習位置や直前のモデルを維持する', () => {
  const state = createExperiment({
    ...DEFAULT_CONDITIONS, model: { hiddenLayers: [2], activation: 'Linear' },
    training: { ...DEFAULT_TRAINING, learningRate: 10, batchSize: 160 },
  });
  state.network.setParameters([
    [{ weights: [0, 0], bias: PARAMETER_LIMIT }, { weights: [0, 0], bias: PARAMETER_LIMIT }],
    [{ weights: [-PARAMETER_LIMIT, -PARAMETER_LIMIT], bias: 0 }],
  ]);
  const trainer = new Trainer(state);
  const before = state.network.getParameters();
  assert.throws(() => trainer.step(), /許容範囲/);
  assert.deepEqual(state.network.getParameters(), before);
  assert.equal(trainer.updates, 0);
  assert.equal(trainer.offset, 0);
  assert.equal(trainer.history.length, 1);
  assert.throws(() => batchGradients(state.network, []), /学習データ/);
  assert.throws(() => validateTraining({ ...DEFAULT_TRAINING, learningRate: Infinity }), RangeError);
});
