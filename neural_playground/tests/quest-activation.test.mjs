import assert from 'node:assert/strict';
import test from 'node:test';
import { ComparisonExperiment } from '../js/core/comparison.js';
import { readExperimentDocument } from '../js/core/experiment-state.js';
import { evaluateModel } from '../js/core/metrics.js';
import { singleCourseTransfer } from '../js/course/course-transfer.js';
import { ActivationLab } from '../js/quest/activation/activation-lab.js';
import { buildPresetExperiments, createPresetRun } from '../js/quest/activation/experiment.js';
import { presets } from '../js/quest/activation/presets.js';
import { sampleFields } from '../js/visualization/fields.js';

function findPreset(id) {
  return structuredClone(presets.find(preset => preset.id === id));
}

function correct(state) {
  const { train, test } = evaluateModel(state);
  return train.correct + test.correct;
}

test('XOR training changes the maps and separates XOR with ReLU from the same starting weights', () => {
  const { entries, errors } = buildPresetExperiments([findPreset('xor')]);
  assert.deepEqual(errors, []);
  const [entry] = entries;
  const identity = createPresetRun(entry, 'Linear');
  const relu = createPresetRun(entry, 'ReLU');
  const { network, data } = relu.state;
  const parameters = entry.state.network.getParameters();
  assert.deepEqual(network.getParameters(), parameters);
  assert.deepEqual(identity.state.network.getParameters(), parameters);
  assert.equal(identity.state.data, data);
  assert.equal(entry.state.data, data);
  assert.deepEqual(relu.state.training, identity.state.training);
  assert.equal(relu.trainer.updates, 0);
  assert.equal(correct(relu.state), 120);
  const initial = sampleFields(network, 17).fields;
  while (relu.trainer.epochs < 12) relu.step();
  const intermediate = sampleFields(network, 17).fields;
  assert.notDeepEqual(intermediate[1], initial[1]);
  assert.notDeepEqual(intermediate.at(-1), initial.at(-1));
  assert.equal(correct(relu.state), 186);
  while (relu.active) relu.step();
  while (identity.active) identity.step();
  const corners = [[-.5, -.5], [.5, -.5], [-.5, .5], [.5, .5]];
  const predict = model => corners.map(([x1, x2]) => Number(model.forward(x1, x2).at(-1)[0] >= entry.state.threshold));
  assert.deepEqual(predict(network), [0, 1, 1, 0]);
  assert.notDeepEqual(predict(identity.state.network), [0, 1, 1, 0]);
  assert.equal(correct(relu.state), 192);
  assert.equal(correct(identity.state), 103);
  assert.ok(relu.trainer.history.at(-1).train.loss < relu.trainer.history[0].train.loss);
  assert.notDeepEqual(network.getParameters(), parameters);
  assert.deepEqual(entry.state.network.getParameters(), parameters);
  const repeated = createPresetRun(entry, 'ReLU');
  assert.deepEqual(repeated.state.network.getParameters(), parameters);
  while (repeated.active) repeated.step();
  assert.deepEqual(repeated.trainer.history, relu.trainer.history);
  assert.deepEqual(repeated.state.network.getParameters(), network.getParameters());
});

test('each preset is reproducible and transfers with spread and the active network', () => {
  const { entries, errors } = buildPresetExperiments(presets);
  assert.deepEqual(errors, []);
  const repeat = buildPresetExperiments(presets).entries;
  entries.forEach(({ state }, index) => {
    assert.deepEqual(state.data, repeat[index].state.data);
    assert.deepEqual(state.network.getParameters(), repeat[index].state.network.getParameters());
  });

  const square = findPreset('square');
  square.dataset.spread = 0.8;
  square.hiddenLayers.push({ neurons: [{ weights: [1, -1, 1, -1], bias: .2 }] });
  square.outputLayer.weights = [2];
  const [entry] = buildPresetExperiments([square]).entries;
  const { state, trainer } = createPresetRun(entry, 'Tanh');
  trainer.step();
  const { source } = singleCourseTransfer(state, trainer);
  const restored = readExperimentDocument(source);
  assert.deepEqual(restored.data, state.data);
  assert.deepEqual(restored.network.sizes, [2, 4, 1, 1]);
  assert.equal(restored.network.activation, 'Tanh');
  assert.deepEqual(restored.network.getParameters(), state.network.getParameters());
  assert.equal(restored.checkpoint.updates, 1);
  const comparison = new ComparisonExperiment().importSingle(0, source);
  assert.deepEqual(comparison.models[0].state.data, state.data);
});

test('editing preset parameters affects predictions and invalid settings identify the field', () => {
  const xor = findPreset('xor');
  const changed = findPreset('xor');
  changed.id = 'changed';
  changed.outputLayer.bias = 100;
  const invalid = findPreset('xor');
  invalid.id = 'invalid';
  invalid.name = '不正なXOR';
  invalid.hiddenLayers[0].neurons[0].weights = [1];
  const { entries, errors } = buildPresetExperiments([changed, xor, invalid, xor]);
  assert.deepEqual(entries.map(({ preset }) => preset.id), ['changed', 'xor']);
  assert.equal(correct(entries[0].state), 96);
  assert.equal(correct(entries[1].state), 96);
  assert.match(errors[0], /不正なXOR.*hiddenLayers\[0\]\.neurons\[0\]\.weights/);
  assert.match(errors[1], /XOR.*id.*重複/);

  const badSettings = [
    [{ activation: 'Relu' }, /activation/],
    [{ dataset: { ...xor.dataset, noise: NaN } }, /dataset.noise/],
    [{ outputLayer: { ...xor.outputLayer, weights: [1] } }, /outputLayer.weights/],
    [{ outputLayer: { ...xor.outputLayer, bias: Infinity } }, /outputLayer.bias/],
    [{ training: { ...xor.training, batchSize: 0 } }, /training.batchSize/],
    [{ animation: { ...xor.animation, intervalMs: 1 } }, /animation.intervalMs/],
  ];
  for (const [change, field] of badSettings) {
    assert.match(buildPresetExperiments([{ ...xor, ...change }]).errors[0], field);
  }
});

test('LAB cards set up an idle experiment and controls pause, resume, finish, restart and reset it', () => {
  const stubElement = () => ({
    textContent: '', children: [], attributes: new Map(), events: new Map(),
    append(...children) { this.children.push(...children); },
    setAttribute(name, value) { this.attributes.set(name, value); },
    addEventListener(name, callback) { this.events.set(name, callback); },
    scrollIntoView() {},
    getContext: () => ({
      createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      putImageData() {},
    }),
  });
  const controls = new Map();
  const root = {
    hidden: true,
    querySelector(id) {
      if (!controls.has(id)) controls.set(id, stubElement());
      return controls.get(id);
    },
  };
  const globals = { document: globalThis.document, ResizeObserver: globalThis.ResizeObserver };
  globalThis.document = { createElement: stubElement, createElementNS: stubElement };
  globalThis.ResizeObserver = class { observe() {} };
  let lab;
  try {
    lab = new ActivationLab(root, () => {});
    const click = element => element.events.get('click')();
    const toggle = lab.find('run-toggle');
    const reset = lab.find('run-reset');
    const xor = lab.datasetCards[1].card;
    const relu = lab.activationCards[1].card;
    click(xor);
    click(relu);
    assert.equal(lab.run.trainer.updates, 0);
    assert.equal(lab.runner.task, null);
    assert.equal(lab.find('score').textContent, '—');
    assert.equal(lab.map.showBoundary, false);
    click(toggle);
    assert.equal(lab.status, 'running');
    assert.equal(relu.disabled, true);
    assert.equal(lab.map.showBoundary, true);
    click(lab.activationCards[0].card);
    assert.equal(lab.key, 'ReLU');
    lab.run.step();
    click(toggle);
    assert.equal(lab.status, 'paused');
    assert.equal(lab.runner.task, null);
    assert.equal(lab.run.trainer.updates, 1);
    assert.equal(relu.disabled, false);
    click(toggle);
    assert.equal(lab.run.trainer.updates, 1);
    // Finish the remaining batches synchronously so the test does not depend on wall-clock time.
    while (lab.run.active) lab.run.step();
    lab.runner.tick();
    assert.equal(lab.status, 'complete');
    assert.match(lab.find('score').textContent, /192 \/ 192/);
    click(toggle);
    assert.equal(lab.status, 'running');
    assert.equal(lab.run.trainer.updates, 0);
    lab.pause();
    click(lab.activationCards[0].card);
    assert.equal(lab.status, 'ready');
    assert.equal(lab.run.trainer.updates, 0);
    assert.deepEqual(lab.run.state.network.getParameters(), lab.entry.state.network.getParameters());
    click(toggle);
    lab.run.step();
    click(reset);
    assert.equal(lab.status, 'ready');
    assert.equal(lab.run.trainer.updates, 0);
  } finally {
    lab?.runner.stop(false);
    Object.assign(globalThis, globals);
  }
});

test('preset animation settings set the requested pace independently of learning settings', () => {
  const preset = findPreset('xor');
  preset.training = { epochs: 25, learningRate: .05, batchSize: 32, seed: 6 };
  preset.animation = { epochsPerFrame: 2, intervalMs: 250 };
  const [entry] = buildPresetExperiments([preset]).entries;
  const run = createPresetRun(entry, 'ReLU');
  assert.equal(run.epochs, 25);
  assert.equal(run.intervalMs, 250);
  assert.equal(run.updatesPerSecond, run.trainer.batchesPerEpoch * 8);
  assert.equal(run.state.training.shuffleSeed, 6);
  assert.equal(run.state.training.learningRate, .05);
});
