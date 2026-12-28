import assert from 'node:assert/strict';
import test from 'node:test';
import { ComparisonExperiment, ComparisonPlan, DEFAULT_COMMON, modelSummary } from '../js/core/comparison.js';
import { comparisonCsv, comparisonHistoryCsv, DEFAULT_DISPLAY, makeScenario, makeSnapshot, readComparisonFile, trialsCsv } from '../js/core/comparison-files.js';
import { COMPARISON_PRESETS } from '../js/core/comparison-presets.js';
import { createExperiment, DEFAULT_CONDITIONS, experimentDocument } from '../js/core/experiment-state.js';
import { evaluateModel } from '../js/core/metrics.js';
import { NeuralNetwork } from '../js/core/neural-network.js';
import { RepeatedExperiment, STAT_METRICS, summarize, trialSummary } from '../js/core/repeated-experiment.js';
import { Trainer } from '../js/core/trainer.js';
import { featureDefinitions } from '../js/core/input-features.js';

test('構成登録は両モデルを初期化し、単独の学習と比較の共通条件・反対側の初期値を保つ', () => {
  const original = new ComparisonExperiment();
  original.models.forEach(slot => slot.trainer.step());
  const source = createExperiment({
    ...DEFAULT_CONDITIONS,
    model: { hiddenLayers: [6, 2, 2], activation: 'ReLU', weightSeed: 91,
      inputFeatures: featureDefinitions.map(feature => feature.id) },
    training: { ...DEFAULT_COMMON.training, learningRate: 0.03, batchSize: 7 },
  });
  const trainer = new Trainer(source);
  trainer.step();
  const before = experimentDocument(source, trainer);
  const next = original.registerConfiguration(0, source);
  const [a, b] = next.models;
  assert.deepEqual(next.common, original.common);
  assert.deepEqual(next.data, original.data);
  assert.equal(a.state.data, b.state.data);
  assert.equal(a.state.weightSeed, original.models[0].state.weightSeed);
  assert.deepEqual(a.overrides, { learningRate: 0.03, batchSize: 7 });
  assert.deepEqual(a.state.network.inputFeatures, source.network.inputFeatures);
  assert.notEqual(a.state.network.inputFeatures, source.network.inputFeatures);
  assert.deepEqual(a.state.network.hiddenLayers, [6, 2, 2]);
  assert.equal(a.state.network.activation, 'ReLU');
  assert.notDeepEqual(a.state.network.getParameters(), source.network.getParameters());
  assert.deepEqual(b.state.network.getParameters(), original.models[1].trainer.initialParameters);
  assert.deepEqual(next.models.map(slot => slot.trainer.updates), [0, 0]);
  a.trainer.step();
  assert.deepEqual(experimentDocument(source, trainer), before);
  const result = next.registerConfiguration(1, original.models[0].state);
  const file = makeSnapshot(result, fileSettings);
  const restored = readComparisonFile(JSON.stringify(file)).comparison;
  assert.deepEqual(restored.models.map(slot => slot.state.network.hiddenLayers), [[6, 2, 2], []]);
  assert.deepEqual(restored.models[0].state.network.inputFeatures, source.network.inputFeatures);
  assert.deepEqual(restored.models.map(slot => slot.trainer.updates), [0, 0]);
});
import { disagreementGrid, sampleFields } from '../js/visualization/fields.js';

function run(experiment, action, target) {
  const plan = new ComparisonPlan(experiment.models.map(({ trainer }) => trainer), action, target);
  while (plan.active) plan.step();
}

function modelsFor(hiddenLayers, activation = 'Tanh') {
  const model = { ...DEFAULT_CONDITIONS.model, hiddenLayers, activation };
  return [{ model }, { model }];
}

const fileSettings = { memo: { title: '比較の試験', observation: '学習を中断した時点' }, display: DEFAULT_DISPLAY, stopEpoch: 60 };

test('パラメータ数は指定の全構成で手計算と一致する', () => {
  for (const [layers, neurons, weights, biases, parameters] of [
    [[], 0, 2, 1, 3], [[1], 1, 3, 2, 5], [[2], 2, 6, 3, 9], [[4], 4, 12, 5, 17],
    [[8], 8, 24, 9, 33], [[2, 2], 4, 10, 5, 15], [[4, 4], 8, 28, 9, 37], [[2, 2, 2, 2], 8, 18, 9, 27],
  ]) {
    const summary = modelSummary(new NeuralNetwork(layers, 'Tanh', 42));
    assert.deepEqual([summary.hiddenNeurons, summary.weights, summary.biases, summary.parameters], [neurons, weights, biases, parameters]);
    assert.equal(summary.layers.length, layers.length + 1);
    assert.equal(summary.layers.at(-1).activation, 'Sigmoid');
  }
});

test('モデルがデータ、ラベル、分割、ミニバッチ順を共有し、同一条件なら全結果が一致する', () => {
  const comparison = new ComparisonExperiment(DEFAULT_COMMON, modelsFor([4, 2]));
  const [a, b] = comparison.models;
  assert.equal(a.state.data, b.state.data);
  assert.ok(Object.isFrozen(a.state.data.train[0]));
  run(comparison, 'update');
  assert.equal(a.trainer.order.length, b.trainer.order.length);
  assert.ok(a.trainer.order.every((point, index) => point === b.trainer.order[index]));
  run(comparison, 'target', 4);
  assert.equal(a.trainer.updates, 40);
  assert.deepEqual(a.state.network.getParameters(), b.state.network.getParameters());
  assert.deepEqual(a.trainer.getHistory(), b.trainer.getHistory());
  assert.deepEqual(evaluateModel(a.state), evaluateModel(b.state));
  const first = sampleFields(a.state.network, 17);
  const second = sampleFields(b.state.network, 17, false);
  assert.deepEqual(first.fields.at(-1), second.fields.at(-1));
  assert.ok(disagreementGrid(first, second, a.state.threshold).every(value => value === 0));
});

test('分類の不一致格子は両モデルのクラス判定に対応する', () => {
  const comparison = new ComparisonExperiment(DEFAULT_COMMON, modelsFor([]));
  const [a, b] = comparison.models;
  a.state.network.setParameters([[{ weights: [0, 0], bias: -3 }]]);
  b.state.network.setParameters([[{ weights: [0, 0], bias: 3 }]]);
  const grid = disagreementGrid(sampleFields(a.state.network, 5), sampleFields(b.state.network, 5), 0.5);
  assert.ok(grid.every(value => value === 1));
});

test('同期更新・エポック・停止目標は個別操作で生じた差とバッチの違いを保持する', () => {
  const configuration = modelsFor([2]);
  configuration[1].overrides = { learningRate: 0.2, batchSize: 25 };
  const experiment = new ComparisonExperiment(DEFAULT_COMMON, configuration);
  const trainers = experiment.models.map(model => model.trainer);
  const [a, b] = trainers;
  a.step();
  run(experiment, 'update');
  assert.deepEqual(trainers.map(trainer => [trainer.updates, trainer.epochs]), [[2, 0], [1, 0]]);
  run(experiment, 'epoch');
  assert.deepEqual(trainers.map(trainer => [trainer.updates, trainer.epochs]), [[10, 1], [7, 1]]);
  const partial = new ComparisonPlan(trainers, 'continuous');
  partial.step();
  partial.step();
  assert.deepEqual(trainers.map(trainer => trainer.updates), [12, 9]);
  run(experiment, 'target', 3);
  assert.deepEqual(trainers.map(trainer => [trainer.updates, trainer.epochs]), [[30, 3], [21, 3]]);
  run(experiment, 'target', 2);
  assert.deepEqual(trainers.map(trainer => trainer.updates), [30, 21]);
  for (const trainer of [a, b]) trainer.reset();
  assert.deepEqual(trainers.map(trainer => [trainer.updates, trainer.epochs]), [[0, 0], [0, 0]]);
});

test('複製の3方式と手動変更はモデル間で状態を共有しない', () => {
  const configuration = modelsFor([2]);
  const original = new NeuralNetwork([2], 'Tanh', 42, 'adaptive');
  original.setParameter(1, 0, 0, 0.87);
  configuration[0].parameters = original.getParameters();
  const comparison = new ComparisonExperiment(DEFAULT_COMMON, configuration);
  const [a] = comparison.models;
  a.trainer.step();
  comparison.copy(0, 1, 'conditions');
  assert.notDeepEqual(comparison.models[1].trainer.initialParameters, a.trainer.initialParameters);
  comparison.copy(0, 1, 'initial');
  assert.deepEqual(comparison.models[1].state.network.getParameters(), a.trainer.initialParameters);
  assert.equal(comparison.models[1].trainer.updates, 0);
  comparison.copy(0, 1, 'current');
  const [, b] = comparison.models;
  assert.deepEqual(b.trainer.getHistory(), a.trainer.getHistory());
  assert.equal(b.trainer.updates, a.trainer.updates);
  assert.deepEqual(b.state.network.getParameters(), a.state.network.getParameters());
  b.state.network.setParameter(1, 0, 0, -1);
  assert.notDeepEqual(a.state.network.getParameters(), b.state.network.getParameters());
  assert.equal(a.trainer.initialParameters[0][0].weights[0], 0.87);
});

test('単独との引き継ぎが途中の学習位置を保ち、データ変更時だけ他モデルを初期化する', () => {
  const comparison = new ComparisonExperiment();
  run(comparison, 'target', 2);
  const same = comparison.modelDocument(comparison.models[0]).experiment;
  assert.equal(comparison.importSingle(0, same), comparison);
  assert.equal(comparison.models[1].trainer.updates, 20);

  const single = createExperiment();
  const trainer = new Trainer(single);
  for (let index = 0; index < 14; index++) trainer.step();
  const next = comparison.importSingle(0, experimentDocument(single, trainer));
  assert.notEqual(next, comparison);
  assert.equal(next.common.dataset.pattern, 'linear');
  assert.equal(next.models[0].state.data, next.models[1].state.data);
  assert.equal(next.models[1].trainer.updates, 0);
  assert.equal(next.models[0].trainer.offset, trainer.offset);
  next.models[0].trainer.step();
  trainer.step();
  assert.deepEqual(next.models[0].state.network.getParameters(), single.network.getParameters());
});

test('比較JSONから条件・評価・分類格子・メモと各モデルの続きが再現できる', () => {
  const comparison = new ComparisonExperiment();
  run(comparison, 'target', 3);
  comparison.models[1].trainer.step();
  const report = new RepeatedExperiment(comparison, { count: 3, firstSeed: 19, epochs: 1 });
  while (report.report.status === 'running') report.advance();
  const snapshot = makeSnapshot(comparison, { ...fileSettings, report: report.report });
  const decoded = readComparisonFile(JSON.stringify(snapshot));
  assert.equal(decoded.memo.title, '比較の試験');
  assert.equal(decoded.memo.observation, '学習を中断した時点');
  assert.deepEqual(decoded.report, report.report);
  for (const [index, model] of decoded.comparison.models.entries()) {
    const original = comparison.models[index];
    assert.deepEqual(model.state.network.getParameters(), original.state.network.getParameters());
    assert.deepEqual(model.trainer.history, original.trainer.history);
    assert.deepEqual(evaluateModel(model.state), evaluateModel(original.state));
    assert.deepEqual(sampleFields(model.state.network, 9), sampleFields(original.state.network, 9));
  }
  run(comparison, 'target', 6);
  run(decoded.comparison, 'target', 6);
  assert.deepEqual(decoded.comparison.models.map(({ state }) => state.network.getParameters()),
    comparison.models.map(({ state }) => state.network.getParameters()));

  const invalid = structuredClone(snapshot);
  invalid.models[0].experiment.dataset.seed++;
  assert.throws(() => readComparisonFile(JSON.stringify(invalid)), /共通/);
});

test('学習シナリオは初期値、表示、停止条件と操作制限を取得・読み込みできる', () => {
  const comparison = new ComparisonExperiment();
  run(comparison, 'target', 5);
  const scenario = makeScenario(comparison, { id: 'xor-1', title: 'XORの観察',
    display: { ...DEFAULT_DISPLAY, points: 'test' }, stopEpoch: 5, fixed: ['common', 'modelB'] });
  const loaded = readComparisonFile(JSON.stringify(scenario));
  assert.equal(scenario.id, 'xor-1');
  assert.equal(scenario.mode, 'comparison');
  assert.equal(loaded.memo.title, 'XORの観察');
  assert.equal(loaded.display.points, 'test');
  assert.equal(loaded.policy.stopEpoch, 5);
  assert.ok(!loaded.policy.allowed.includes('common') && !loaded.policy.allowed.includes('modelB'));
  for (const [index, model] of loaded.comparison.models.entries()) {
    assert.equal(model.trainer.updates, 0);
    assert.deepEqual(model.state.network.getParameters(), comparison.models[index].trainer.initialParameters);
  }
});

test('簡略構造図の表示設定を保存・復元し、従来のJSONでは表示する', () => {
  const comparison = new ComparisonExperiment();
  const display = { ...DEFAULT_DISPLAY, network: false };
  const snapshot = makeSnapshot(comparison, { ...fileSettings, display });
  const scenario = makeScenario(comparison, { id: 'xor-1', title: '', display, stopEpoch: 5 });
  for (const document of [snapshot, scenario]) {
    assert.equal(readComparisonFile(JSON.stringify(document)).display.network, false);
    const { network, ...oldDisplay } = document.display;
    assert.equal(readComparisonFile(JSON.stringify({ ...document, display: oldDisplay })).display.network, true);
  }
});

test('反復試行は同じシード一覧と分割を使い、元のモデルを更新しない', () => {
  const comparison = new ComparisonExperiment(DEFAULT_COMMON, modelsFor([4]));
  run(comparison, 'epoch');
  const repeat = new RepeatedExperiment(comparison, { count: 3, firstSeed: 123, epochs: 3 });
  while (repeat.report.status === 'running') {
    repeat.advance();
    if (repeat.current) assert.equal(repeat.current.state.data, comparison.data);
  }
  const { rows } = repeat.report;
  assert.deepEqual(rows.map(({ seed }) => seed), [123, 123, 124, 124, 125, 125]);
  for (let index = 0; index < rows.length; index += 2) {
    assert.deepEqual(rows[index].train, rows[index + 1].train);
    assert.deepEqual(rows[index].test, rows[index + 1].test);
    assert.equal(rows[index].epoch, 3);
  }
  assert.notEqual(rows[0].test.loss, rows[2].test.loss);
  assert.equal(comparison.models[0].trainer.epochs, 1);
  const stats = summarize([1, 2, 3]);
  assert.deepEqual(stats, { count: 3, mean: 2, min: 1, max: 3, sd: Math.sqrt(2 / 3) });
  assert.match(trialsCsv(repeat.report), /A,123,3,30,/);
});

test('反復試行の中止は完了済み行を保持し、異常終了を要約数から除外する', () => {
  const comparison = new ComparisonExperiment({
    ...DEFAULT_COMMON, training: { ...DEFAULT_COMMON.training, learningRate: 10, batchSize: 1 },
  }, [modelsFor([8, 8, 8, 8, 8, 8], 'Linear')[0], modelsFor([])[0]]);
  const repeat = new RepeatedExperiment(comparison, { count: 3, firstSeed: 42, epochs: 2 });
  while (repeat.report.rows.length < 2) repeat.advance();
  repeat.cancel();
  repeat.advance();
  const { rows } = repeat.report;
  assert.equal(repeat.report.status, 'cancelled');
  assert.equal(rows.length, 2);
  assert.match(rows[0].error, /許容範囲/);
  assert.equal(rows[1].error, null);
  assert.equal(trialSummary(rows, 0, STAT_METRICS[0]).count, 0);
  assert.equal(trialSummary(rows, 1, STAT_METRICS[0]).count, 1);
});

test('比較結果と履歴のCSVには実測値と列名があり、履歴の長さを補完しない', () => {
  const comparison = new ComparisonExperiment();
  run(comparison, 'epoch');
  const [a, b] = comparison.models;
  b.trainer.step();
  const results = comparisonCsv(comparison).split('\r\n');
  assert.match(results[0], /model,pattern,.*parameters.*train_loss,test_loss/);
  assert.ok(results[1].includes(String(evaluateModel(a.state).train.loss)));
  const lines = comparisonHistoryCsv(comparison).split('\r\n');
  assert.equal(lines.length, 5);
  assert.match(lines.at(-1), /^B,1,10,/);
});

test('プリセットA〜Gを目標エポックまで実際に学習させる', () => {
  for (const [index, preset] of COMPARISON_PRESETS.entries()) {
    const comparison = new ComparisonExperiment(preset.common, preset.models);
    const [a, b] = comparison.models;
    if (index === 4) assert.deepEqual(a.trainer.initialParameters, b.trainer.initialParameters);
    run(comparison, 'target', preset.epochs);
    const first = a.trainer.history.at(-1);
    const second = b.trainer.history.at(-1);
    assert.equal(first.epoch, second.epoch);
    assert.ok(Number.isFinite(first.test.loss) && Number.isFinite(second.test.loss));
    if ([0, 1, 4].includes(index)) assert.ok(second.test.accuracy - first.test.accuracy > 0.25);
    if (index === 2) assert.notEqual(first.test.loss, second.test.loss);
    if (index === 3) assert.equal(first.test.accuracy, second.test.accuracy);
    if (index === 5) assert.notEqual(first.test.accuracy, second.test.accuracy);
    if (index === 6) {
      const earlier = b.trainer.history[75];
      assert.ok(second.train.loss < earlier.train.loss && second.test.loss > earlier.test.loss);
      assert.ok(second.test.accuracy < earlier.test.accuracy);
    }
  }
});
