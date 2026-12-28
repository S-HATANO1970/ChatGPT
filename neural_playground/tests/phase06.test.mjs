import assert from 'node:assert/strict';
import test from 'node:test';
import { readComparisonFile } from '../js/core/comparison-files.js';
import { createExperiment, readExperimentDocument } from '../js/core/experiment-state.js';
import { evaluateModel } from '../js/core/metrics.js';
import { Trainer } from '../js/core/trainer.js';
import { comparisonCourseTransfer, singleCourseTransfer } from '../js/course/course-transfer.js';
import { courseComparison, LEARNING_DEMO, lineModel, setLine, setSumSelection, sumModel } from '../js/course/scenarios.js';
import { sampleFields } from '../js/visualization/fields.js';

function sameResult(source, target) {
  assert.deepEqual(source.data, target.data);
  assert.deepEqual(source.network.hiddenLayers, target.network.hiddenLayers);
  assert.equal(source.network.activation, target.network.activation);
  assert.deepEqual(source.network.getParameters(), target.network.getParameters());
  assert.equal(source.threshold, target.threshold);
  assert.deepEqual(sampleFields(source.network, 9), sampleFields(target.network, 9));
  assert.deepEqual(evaluateModel(source), evaluateModel(target));
}

test('手で動かした直線とTheme 03のモデルは、現在の重みを開始値とする単独実験になる', () => {
  const straight = lineModel('circles');
  setLine(straight.network, 31, -0.26);
  const combined = sumModel('ReLU', true);
  setSumSelection(combined.network, { weights: [1, 1, 1, 0], cutoff: 0.83 });
  for (const source of [straight, combined]) {
    const { mode, description, source: snapshot } = singleCourseTransfer(source);
    assert.equal(mode, 'single');
    assert.match(description, /新しい実験/);
    const copy = readExperimentDocument(snapshot);
    sameResult(source, copy);
    const trainer = new Trainer(copy, copy.checkpoint);
    assert.equal(trainer.updates, 0);
    assert.deepEqual(trainer.initialParameters, source.network.getParameters());
    const output = copy.network.sizes.length - 1;
    copy.network.setParameter(output, 0, null, -42);
    assert.notEqual(copy.network.getNeuron(output, 0).bias, source.network.getNeuron(output, 0).bias);
  }
});

test('Theme 04を学習途中で引き継いでも、開始時・現在・履歴・次のミニバッチを再現する', () => {
  const state = createExperiment(LEARNING_DEMO.conditions);
  const original = new Trainer(state);
  for (let step = 0; step < 13; step++) original.step();
  const payload = singleCourseTransfer(state, original);
  const stateAtTransfer = structuredClone(state.network.getParameters());
  original.step();

  const received = readExperimentDocument(payload.source);
  const trainer = new Trainer(received, received.checkpoint);
  assert.deepEqual(received.network.getParameters(), stateAtTransfer);
  assert.deepEqual(trainer.initialParameters, original.initialParameters);
  assert.equal(trainer.updates, 13);
  assert.deepEqual(trainer.history, original.history);
  trainer.step();
  sameResult(state, received);
  trainer.reset();
  assert.deepEqual(received.network.getParameters(), original.initialParameters);
  assert.notDeepEqual(state.network.getParameters(), original.initialParameters);
});

test('Theme 05・06は二つのモデルと学習履歴を持つ自由な比較実験に変換される', () => {
  for (const [preset, points] of [[3, 'all'], [6, 'test']]) {
    const { comparison, stopEpoch } = courseComparison(preset, 'course', '試験');
    comparison.models.forEach(({ trainer }) => {
      for (let step = 0; step < 13; step++) trainer.step();
    });
    const payload = comparisonCourseTransfer(comparison, { stopEpoch, title: '試験', points });
    assert.equal(payload.mode, 'comparison');
    const restored = readComparisonFile(payload.source);
    assert.equal(restored.policy, null);
    assert.equal(restored.stopEpoch, stopEpoch);
    assert.equal(restored.display.points, points);
    assert.equal(restored.comparison.models[0].state.data, restored.comparison.models[1].state.data);
    restored.comparison.models.forEach(({ state, trainer }, index) => {
      const original = comparison.models[index];
      sameResult(original.state, state);
      assert.deepEqual(trainer.history, original.trainer.history);
      original.trainer.step();
      trainer.step();
      sameResult(original.state, state);
      trainer.reset();
      assert.notEqual(original.trainer.updates, trainer.updates);
    });
  }
});
