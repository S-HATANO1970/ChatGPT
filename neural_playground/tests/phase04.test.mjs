import assert from 'node:assert/strict';
import test from 'node:test';
import { ComparisonExperiment, ComparisonPlan } from '../js/core/comparison.js';
import { COMPARISON_PRESETS } from '../js/core/comparison-presets.js';
import { createExperiment } from '../js/core/experiment-state.js';
import { evaluateModel } from '../js/core/metrics.js';
import { Trainer } from '../js/core/trainer.js';
import {
  courseComparison, directionalModel, LEARNING_DEMO, LINEAR_PROFILE_COUNT,
  linearWidthModel, lineModel, setLine, setSumSelection, sumHiddenFields, sumModel, WEIGHTED_LINE_START, weightedLineModel,
} from '../js/course/scenarios.js';
import { THEMES } from '../js/course/themes.js';
import { sampleFields, traceBoundary } from '../js/visualization/fields.js';

function finish(trainers, epochs) {
  const plan = new ComparisonPlan(trainers, 'target', epochs);
  while (plan.active) plan.step();
}

test('速習コースは固有のIDを持つ6テーマで、目安の学習時間は計22分', () => {
  assert.equal(THEMES.length, 6);
  assert.equal(new Set(THEMES.map(theme => theme.id)).size, 6);
  assert.equal(THEMES.reduce((sum, theme) => sum + theme.minutes, 0), 22);
  assert.ok(THEMES.every(theme => theme.goal && theme.question && theme.takeaway));
});

test('Theme 01は隠れ層のないモデルで垂直線を操作でき、向き37度・位置0で全件を分類できる', () => {
  const state = lineModel(THEMES[0].pattern);
  assert.deepEqual(state.network.hiddenLayers, []);
  assert.equal(evaluateModel(state).train.correct, 79);
  setLine(state.network, 0, 0.2);
  assert.equal(state.network.forward(0.2, -1).at(-1)[0], 0.5);
  assert.equal(state.network.forward(0.2, 1).at(-1)[0], 0.5);
  assert.ok(state.network.forward(0, 1).at(-1)[0] < 0.5);
  assert.ok(state.network.forward(1, -1).at(-1)[0] > 0.5);
  setLine(state.network, 37, 0);
  assert.equal(evaluateModel(state).train.correct, 120);
});

test('Theme 02は同じ直線操作を使い、青い点がオレンジの三角形の内側にある', () => {
  const state = lineModel(THEMES[1].pattern);
  assert.deepEqual(state.network.getParameters(), lineModel(THEMES[0].pattern).network.getParameters());
  const orange = state.data.points.filter(point => point.label === 1);
  const blue = state.data.points.filter(point => point.label === 0);
  const near = angle => orange.reduce((best, point) => {
    const project = ({ x1, x2 }) => (x1 * Math.cos(angle) + x2 * Math.sin(angle)) / Math.hypot(x1, x2);
    return project(point) > project(best) ? point : best;
  });
  const vertices = [0, 2 * Math.PI / 3, 4 * Math.PI / 3].map(near);
  const cross = (a, b, c) => (b.x1 - a.x1) * (c.x2 - a.x2) - (b.x2 - a.x2) * (c.x1 - a.x1);
  assert.ok(blue.some(point => vertices.every((a, index) => cross(a, vertices[(index + 1) % 3], point) > 0)));
  assert.equal(evaluateModel(state).train.correct, 80);
});

test('03-aの境界は入力の重み付き和が0の位置で、重みとバイアスを独立に変えられる', () => {
  const state = weightedLineModel();
  assert.deepEqual(state.data, lineModel('linear').data);
  assert.deepEqual(state.network.getNeuron(1, 0), WEIGHTED_LINE_START);
  assert.equal(evaluateModel(state).train.correct, 94);
  const { network } = state;
  assert.equal(network.forward(0, 0.25).at(-1)[0], 0.5);
  network.setParameter(1, 0, 0, 1.6);
  assert.equal(network.forward(0.25, 0).at(-1)[0], 0.5);
  network.setParameter(1, 0, null, -0.8);
  assert.equal(network.forward(0.5, 0).at(-1)[0], 0.5);
  network.setParameters([[{ weights: [0, 0], bias: 0 }]]);
  assert.ok(evaluateModel(state, true).points.every(point => point.matches === (point.label === 1)));
  assert.ok(sampleFields(network, 9).fields.at(-1)[0].every(value => value === 0.5));
});

test('03-bの全12設定は点を共通にし、境界が存在してlogitがアフィン変換になる', () => {
  for (const count of [1, 2, 3, 5]) {
    const outcomes = new Set();
    for (let profile = 0; profile < LINEAR_PROFILE_COUNT; profile++) {
      const state = linearWidthModel(count, profile);
      const { network } = state;
      const buffer = network.createBuffer();
      const logits = [new Float64Array(count), new Float64Array(1)];
      const read = (x, y) => {
        network.forward(x, y, buffer, logits);
        return logits.at(-1)[0];
      };
      const center = read(0, 0);
      const first = read(1, 0) - center;
      const second = read(0, 1) - center;
      assert.ok(Math.abs(center) < Math.abs(first) + Math.abs(second));
      assert.ok(Math.abs(read(-0.8, 0.6) - (first * -0.8 + second * 0.6 + center)) < 1e-12);
      assert.deepEqual(network.hiddenLayers, [count]);
      assert.deepEqual(state.data, lineModel('circles').data);
      outcomes.add(evaluateModel(state).train.correct);
    }
    assert.ok(outcomes.size > 1);
  }
});

test('03-cは4方向の出力を同じ格子と重みで比較でき、0と正負を正しく変換する', () => {
  for (const [direction, [x, y]] of [[1, 0], [-1, 0], [0, 1], [0, -1]].entries()) {
    const { network: linear } = directionalModel(direction, 'Linear');
    const { network: relu } = directionalModel(direction, 'ReLU');
    assert.deepEqual(linear.getParameters(), relu.getParameters());
    assert.deepEqual([linear.forward(x, y)[1][0], relu.forward(x, y)[1][0]], [1, 1]);
    assert.deepEqual([linear.forward(-x, -y)[1][0], relu.forward(-x, -y)[1][0]], [-1, 0]);
    assert.equal(linear.forward(0, 0)[1][0], 0);
    assert.equal(relu.forward(0, 0)[1][0], 0);
    const before = sampleFields(linear, 9).fields[1][0];
    const after = sampleFields(relu, 9).fields[1][0];
    assert.ok(before.every((value, index) => after[index] === Math.max(0, value)));
  }
});

test('03-dの合計格子は全有効パターンでSigmoid直前の計算と一致する', () => {
  const size = 9;
  for (const activation of ['Linear', 'ReLU']) {
    const { network } = sumModel(activation);
    const samples = sampleFields(network, size);
    const buffer = network.createBuffer();
    const logits = [new Float64Array(4), new Float64Array(1)];
    network.setParameter(2, 0, null, 0);
    for (let mask = 0; mask < 16; mask++) {
      const weights = Array.from({ length: 4 }, (_, index) => (mask >> index) & 1);
      weights.forEach((weight, index) => network.setParameter(2, 0, index, weight));
      const sums = sumHiddenFields(samples.fields[1], weights);
      for (const [index, actual] of sums.entries()) {
        const x = 2 * (index % size) / (size - 1) - 1;
        const y = 1 - 2 * Math.floor(index / size) / (size - 1);
        network.forward(x, y, buffer, logits);
        assert.equal(actual, logits.at(-1)[0]);
        if (mask === 0 || (mask === 15 && activation === 'Linear')) assert.equal(actual, 0);
        if (mask === 15 && activation === 'ReLU') assert.equal(actual, Math.abs(x) + Math.abs(y));
      }
    }
  }
});

test('03-dで描画に使う分類境界は基準値を変えてもReLUのひし形に沿う', () => {
  const state = sumModel('ReLU');
  const { network } = state;
  for (let index = 0; index < 4; index++) network.setParameter(2, 0, index, 1);
  for (const cutoff of [0.5, 0.6, 0.9]) {
    network.setParameter(2, 0, null, -cutoff);
    const grid = sampleFields(network, 97, false);
    const points = [];
    const collect = (column, row) => points.push([column - 1, 1 - row]);
    traceBoundary({ moveTo: collect, lineTo: collect }, grid.fields[0][0], grid.size, state.threshold, 0, 0, 2);
    assert.ok(points.length > 0);
    assert.ok(points.every(([x, y]) => Math.abs(Math.abs(x) + Math.abs(y) - cutoff) < 0.001));
    assert.ok(network.forward(0.25, 0.25).at(-1)[0] <= 0.5);
  }
  network.setParameter(2, 0, null, -0.6);
  assert.equal(evaluateModel(state).train.correct, 120);
});

test('03-eで5個目を加えたときは最初の4個と基準値を保ち、出力に5個目の寄与だけが加わる', () => {
  const four = sumModel('ReLU');
  const five = sumModel('ReLU', true);
  const linear = sumModel('Linear', true);
  for (const state of [four, five, linear]) setSumSelection(state.network, { weights: [1, 1, 0, 1], cutoff: 0.9 });
  assert.deepEqual(five.network.getParameters(), linear.network.getParameters());
  const [hidden, [output]] = five.network.getParameters();
  assert.deepEqual(hidden.slice(0, 4), four.network.getParameters()[0]);
  assert.deepEqual(output.weights.slice(0, 4), four.network.getParameters()[1][0].weights);
  assert.equal(output.bias, four.network.getParameters()[1][0].bias);
  assert.equal(four.network.forward(0.5, 0).at(-1)[0], five.network.forward(0.5, 0).at(-1)[0]);
  assert.ok(four.network.forward(0.95, 0).at(-1)[0] > five.network.forward(0.95, 0).at(-1)[0]);
});

test('03-dと03-eの4個の分類は変換・組み合わせ・基準値を変えても一致する', () => {
  for (const activation of ['Linear', 'ReLU']) {
    const states = [sumModel(activation), sumModel(activation)];
    for (const [weights, cutoff] of [[[1, 1, 1, 1], 0.6], [[0, 0, 0, 0], 0], [[1, 0, 1, 0], 0.73]]) {
      for (const state of states) setSumSelection(state.network, { weights, cutoff });
      assert.deepEqual(sampleFields(states[0].network, 97, false), sampleFields(states[1].network, 97, false));
      assert.deepEqual(evaluateModel(states[0], true).points, evaluateModel(states[1], true).points);
    }
  }
});

test('Theme 04は18エポックで停止し、構成を固定したまま損失と例示した重みが下がる', () => {
  const { conditions, epochs, weight } = LEARNING_DEMO;
  const state = createExperiment(conditions);
  const trainer = new Trainer(state);
  const initial = trainer.history[0];
  const previous = state.network.getNeuron(weight.layer, weight.neuron).weights[weight.input];
  finish([trainer], epochs);
  const current = trainer.history.at(-1);
  assert.deepEqual(state.network.hiddenLayers, [2]);
  assert.equal(initial.train.correct, 33);
  assert.equal(current.train.correct, 120);
  assert.ok(current.train.loss < 0.06);
  assert.ok(Math.abs(previous) > Math.abs(state.network.getNeuron(weight.layer, weight.neuron).weights[weight.input]));
  assert.notDeepEqual(state.network.getParameters(), trainer.initialParameters);
  trainer.reset();
  assert.deepEqual(evaluateModel(state).train, initial.train);
});

test('Theme 05は実際に比較シナリオを読み込み、同じニューロン数の配置と複数初期値を検証する', () => {
  const theme = THEMES[4];
  const course = courseComparison(theme.preset, theme.id, theme.title);
  const models = course.comparison.models;
  assert.deepEqual(models.map(model => model.state.network.hiddenLayers), [[8], [2, 2, 2, 2]]);
  assert.equal(models[0].state.data, models[1].state.data);
  finish(models.map(model => model.trainer), course.stopEpoch);
  assert.deepEqual(models.map(({ trainer }) => trainer.history.at(-1).test.correct), [37, 37]);

  const preset = COMPARISON_PRESETS[theme.preset];
  for (const [weightSeed, expected] of [[7, [40, 30]], [99, [40, 29]]]) {
    const comparison = new ComparisonExperiment(preset.common,
      preset.models.map(({ model }) => ({ model: { ...model, weightSeed } })));
    finish(comparison.models.map(model => model.trainer), course.stopEpoch);
    assert.deepEqual(comparison.models.map(({ trainer }) => trainer.history.at(-1).test.correct), expected);
  }
});

test('Theme 06はテストデータを取り分け、後半の損失と正解率の違いを再現する', () => {
  const theme = THEMES[5];
  const { comparison, stopEpoch } = courseComparison(theme.preset, theme.id, theme.title);
  const { train, test: heldOut } = comparison.data;
  assert.equal(train.length, 36);
  assert.equal(heldOut.length, 9);
  assert.ok(heldOut.every(point => !train.includes(point)));
  const [small, large] = comparison.models.map(model => model.trainer);
  finish([small, large], stopEpoch);
  const a = small.history.at(-1);
  const b = large.history.at(-1);
  assert.deepEqual([a.train.correct, a.test.correct, b.train.correct, b.test.correct], [23, 4, 36, 6]);
  assert.ok(b.train.loss < large.history[75].train.loss);
  assert.ok(b.test.loss > large.history[75].test.loss);
  assert.ok(b.test.accuracy < large.history[75].test.accuracy);
});
