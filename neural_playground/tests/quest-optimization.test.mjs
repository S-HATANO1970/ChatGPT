import assert from 'node:assert/strict';
import test from 'node:test';
import { batchGradients } from '../js/core/trainer.js';
import { binaryCrossEntropy } from '../js/core/metrics.js';
import { ClassificationRun, measureRegression, parameterCatalog, RegressionRun } from '../js/quest/optimization/model.js';
import { classification, regression, regressionData } from '../js/quest/optimization/presets.js';

const near = (actual, expected, tolerance = 1e-9) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + ' ≈ ' + expected);

test('回帰のMSEは残差の二乗平均で、勾配は中心差分に一致する', () => {
  const w = -0.82;
  const b = 0.71;
  const measured = measureRegression({ w, b });
  const residuals = regressionData.map(({ x, y }) => w * x + b - y);
  near(measured.loss, residuals.reduce((sum, residual) => sum + residual * residual, 0) / residuals.length);
  const h = 1e-5;
  const mse = (w, b) => measureRegression({ w, b }).loss;
  near(measured.dw, (mse(w + h, b) - mse(w - h, b)) / (2 * h));
  near(measured.db, (mse(w, b + h) - mse(w, b - h)) / (2 * h));
});

test('A・Bは異なる開始位置から同じ最小点付近に収束し、手動操作とリセットは履歴を消す', () => {
  for (const fitBias of [false, true]) {
    const run = new RegressionRun(fitBias);
    const initial = run.current;
    const solutions = [];
    for (const [w, b] of [[-2, -2], [2.5, 2], [0, 0]]) {
      run.place(w, b);
      assert.equal(run.updates, 0);
      for (let i = 0; !run.converged && i < 100; i++) {
        const before = run.current;
        run.step();
        near(run.current.w, before.w - regression.learningRate * before.dw);
        near(run.current.b, fitBias ? before.b - regression.learningRate * before.db : regression.fixedBias);
        assert.ok(run.current.loss < before.loss);
      }
      assert.ok(run.converged);
      assert.ok(run.current.loss > 0);
      solutions.push(run.current);
    }
    for (const outcome of solutions) {
      near(outcome.w, solutions[0].w, 0.001);
      near(outcome.b, solutions[0].b, 0.001);
      near(outcome.loss, solutions[0].loss, 1e-6);
    }
    run.reset();
    assert.deepEqual(run.history, [initial]);
  }
});

test('Cは順伝播の結果から全データの勾配を計算し、工程4までパラメータを維持する', () => {
  const run = new ClassificationRun();
  const { network } = run;
  const initial = network.getParameters();
  const initialLoss = run.loss;
  for (let stage = 0; stage < 3; stage++) {
    run.advance();
    assert.equal(run.stage, stage);
    assert.equal(run.updates, 0);
    assert.deepEqual(network.getParameters(), initial);
  }
  assert.equal(run.cycle.frames.length, run.points.length);
  near(run.cycle.loss, initialLoss);
  const gradients = run.cycle.gradients;
  assert.deepEqual(gradients, batchGradients(network, run.points));

  const h = 1e-5;
  for (const [layer, neurons] of initial.entries()) {
    for (const [index, neuron] of neurons.entries()) {
      for (const input of [null, ...neuron.weights.keys()]) {
        const value = input === null ? neuron.bias : neuron.weights[input];
        const gradient = input === null ? gradients[layer][index].bias : gradients[layer][index].weights[input];
        network.setParameter(layer + 1, index, input, value + h);
        const plus = run.measureCurrent();
        network.setParameter(layer + 1, index, input, value - h);
        const minus = run.measureCurrent();
        network.setParameter(layer + 1, index, input, value);
        near(gradient, (plus - minus) / (2 * h), 1e-7);
      }
    }
  }
  run.advance();
  assert.equal(run.updates, 1);
  assert.equal(run.next, 0);
  const { before, after, afterLoss } = run.completed;
  assert.deepEqual(before, initial);
  assert.deepEqual(after, network.getParameters());
  assert.equal(afterLoss, run.loss);
  for (const [layer, neurons] of before.entries()) {
    for (const [index, neuron] of neurons.entries()) {
      near(after[layer][index].bias - neuron.bias, -classification.learningRate * gradients[layer][index].bias);
      neuron.weights.forEach((value, input) =>
        near(after[layer][index].weights[input] - value, -classification.learningRate * gradients[layer][index].weights[input]));
    }
  }
  assert.ok(run.loss < initialLoss);
});

test('Cの工程操作・一括・途中からの一括は一致し、リセットで同じXOR学習を再現する', () => {
  const staged = new ClassificationRun();
  const batched = new ClassificationRun();
  const initial = batched.network.getParameters();
  const initialHistory = [...batched.history];
  for (let update = 0; update < 100; update++) {
    for (let stage = 0; stage < 4; stage++) staged.advance();
    if (update % 3 === 0) {
      batched.advance();
      batched.advance();
    }
    batched.step();
  }
  assert.deepEqual(staged.network.getParameters(), batched.network.getParameters());
  assert.deepEqual(staged.history, batched.history);
  assert.ok(batched.history.every(({ train }, index) => index === 0 || train.loss < batched.history[index - 1].train.loss));
  assert.ok(batched.loss < 0.16);
  assert.ok(batched.points.every(({ x1, x2, label }) =>
    Number(batched.network.forward(x1, x2).at(-1)[0] >= classification.threshold) === label));

  batched.advance();
  batched.reset();
  assert.deepEqual(batched.network.getParameters(), initial);
  assert.deepEqual(batched.history, initialHistory);
  assert.equal(batched.cycle, null);
  assert.equal(batched.completed, null);
  assert.equal(batched.next, 0);
  assert.equal(batched.stage, -1);
  for (let update = 0; update < 100; update++) batched.step();
  assert.deepEqual(staged.history, batched.history);
});

test('Cの観察情報は全パラメータの現在値・予定量・実適用量を別々に保持する', () => {
  const catalog = parameterCatalog([3, 3, 2, 1]);
  assert.equal(catalog.filter(parameter => parameter.kind === 'weight').length, 17);
  assert.equal(catalog.filter(parameter => parameter.kind === 'bias').length, 6);
  assert.equal(new Set(catalog.map(parameter => parameter.id)).size, catalog.length);

  const run = new ClassificationRun();
  const initial = run.inspectParameters();
  assert.equal(initial.size, 17);
  assert.equal(run.history.length, 1);
  assert.ok([...initial.values()].every(reading => reading.gradient === undefined && reading.change === undefined));
  run.advance();
  run.advance();
  run.advance();
  assert.equal(run.history.length, 1);
  const pending = run.inspectParameters();
  for (const [id, parameter] of pending) {
    assert.equal(parameter.value, initial.get(id).value);
    assert.equal(parameter.change, undefined);
    near(parameter.planned, -classification.learningRate * parameter.gradient);
  }
  run.advance();
  for (const [id, parameter] of run.inspectParameters()) {
    assert.equal(parameter.before, initial.get(id).value);
    assert.equal(parameter.value, parameter.after);
    assert.equal(parameter.change, parameter.after - parameter.before);
    near(parameter.change, pending.get(id).planned);
    assert.equal(parameter.planned, undefined);
    assert.equal(run.history[0].parameters[parameter.column], parameter.before);
    assert.equal(run.history[1].parameters[parameter.column], parameter.after);
  }
  const first = run.inspectParameters();
  run.advance();
  run.advance();
  run.advance();
  for (const [id, parameter] of run.inspectParameters()) {
    assert.equal(parameter.change, first.get(id).change);
    near(parameter.planned, -classification.learningRate * parameter.gradient);
  }
  assert.equal(run.history.length, 2);
  run.reset();
  assert.deepEqual(run.inspectParameters(), initial);
  assert.equal(run.history.length, 1);
});

test('Cの分類図と個別損失は現在のモデルに対応し、改修前と同じ損失の推移を再現する', () => {
  const run = new ClassificationRun();
  const original = new Map([[0, 0.77026857499201], [1, 0.7521268687997881],
    [10, 0.654797690732096], [100, 0.15153725849044744]]);
  for (let i = 0; i <= 100; i++) {
    if (original.has(i)) {
      const { frames, losses, probabilities } = run.current;
      run.points.forEach(({ x1, x2, label }, index) => {
        const output = run.network.forward(x1, x2).at(-1)[0];
        assert.equal(probabilities[index], output);
        assert.equal(losses[index], binaryCrossEntropy(frames[index].logits.at(-1)[0], label));
      });
      near(run.loss, original.get(i), 1e-13);
    }
    if (i < 100) run.step();
  }
});
