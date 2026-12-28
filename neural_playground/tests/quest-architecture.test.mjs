import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { modelSummary } from '../js/core/comparison.js';
import { readExperimentDocument } from '../js/core/experiment-state.js';
import { singleCourseTransfer } from '../js/course/course-transfer.js';
import { ArchitectureLab } from '../js/quest/architecture/architecture-lab.js';
import { architectureExperiments, createArchitectureRun } from '../js/quest/architecture/experiments.js';
import { architecturePresets, datasetPresets, trainingConfig } from '../js/quest/architecture/presets.js';
import { RoleLab } from '../js/quest/architecture/role-lab.js';
import { createFeatureExperiment } from '../js/quest/architecture/feature-experiment.js';
import { layerRolePreset } from '../js/quest/architecture/feature-preset.js';
import { sampleFields } from '../js/visualization/fields.js';

test('each feature opens its own side while leaving the hidden output fields intact', () => {
  const { state, features, update } = createFeatureExperiment(layerRolePreset);
  const { network } = state;
  const points = [[.8,0],[-.8,0],[0,.8],[0,-.8]];
  const classify = point => Number(network.forward(...point).at(-1)[0] >= state.threshold);
  const initial = sampleFields(network, 17).fields;
  assert.equal(classify([0,0]), 0);
  assert.ok(state.data.points.every(point => classify([point.x1,point.x2]) === point.label));
  points.forEach((point,index) => {
    assert.equal(classify(point),1);
    features[index].enabled = false;
    update();
    assert.equal(classify(point),0);
    assert.deepEqual(sampleFields(network,17).fields[1],initial[1]);
    const disconnected = sampleFields(network,17).fields.at(-1);
    features[index].rotation = 45;
    features[index].position = .30;
    update();
    assert.notDeepEqual(sampleFields(network,17).fields[1][index],initial[1][index]);
    assert.deepEqual(sampleFields(network,17).fields.at(-1),disconnected);
    const restored = readExperimentDocument(singleCourseTransfer(state).source);
    assert.deepEqual(restored.network.getParameters(),network.getParameters());
    Object.assign(features[index],{enabled:true,rotation:0,position:.45});
    update();
  });
});

test('all architecture presets use common initialization rules and produce reproducible XOR results', () => {
  const { settings, dataEntries, shapeEntries, errors } =
    architectureExperiments(datasetPresets, architecturePresets, trainingConfig);
  assert.deepEqual(errors, []);
  const xor = dataEntries.find(entry => entry.preset.id === 'xor');
  const models = shapeEntries.map(({ preset }) => createArchitectureRun(xor, preset, trainingConfig, settings));
  assert.deepEqual(models.map(({ state }) => modelSummary(state.network).parameters), [5, 17, 33, 37, 57, 30]);
  const repeat = createArchitectureRun(xor, shapeEntries[4].preset, trainingConfig, settings);
  assert.deepEqual(models[4].state.network.getParameters(), repeat.state.network.getParameters());
  for (const model of models) {
    assert.equal(model.state.data, xor.data);
    assert.equal(model.state.weightSeed, trainingConfig.weightSeed);
    assert.equal(model.state.network.activation, 'Tanh');
    assert.deepEqual(model.state.training, models[0].state.training);
    assert.equal(model.trainer.epochs, 0);
    while (model.active) model.step();
    assert.equal(model.trainer.epochs, 150);
  }
  assert.deepEqual(models.map(({ trainer }) => {
    const { train, test } = trainer.history.at(-1);
    return train.correct + test.correct;
  }), [121, 159, 159, 159, 160, 120]);
  while (repeat.active) repeat.step();
  assert.deepEqual(repeat.trainer.history, models[4].trainer.history);
  const restored = readExperimentDocument(singleCourseTransfer(repeat.state, repeat.trainer).source);
  assert.equal(restored.checkpoint.epochs, 150);
  assert.deepEqual(restored.network.getParameters(), repeat.state.network.getParameters());
});

test('preset configuration produces contextual errors and accepts edited datasets, structures and controls', () => {
  const config = { ...trainingConfig, training: { ...trainingConfig.training, epochs: 8 } };
  const { settings, dataEntries, shapeEntries, errors } = architectureExperiments(
    [datasetPresets[1], { ...datasetPresets[0], noise: NaN }],
    [{ ...architecturePresets[0], hiddenLayers: [3] }, { ...architecturePresets[1], hiddenLayers: [9] }],
    config,
  );
  assert.deepEqual(dataEntries.map(({ preset }) => preset.id), ['linear']);
  assert.equal(shapeEntries.length, 1);
  assert.match(errors[0], /XOR.*noise/);
  assert.match(errors[1], /基本構成.*hiddenLayers/);
  const run = createArchitectureRun(dataEntries[0], shapeEntries[0].preset, config, settings);
  assert.equal(run.epochs, 8);
  assert.equal(modelSummary(run.state.network).parameters, 13);
});

test('the architecture workspace keeps two completed results separate from new selections', () => {
  const stub = () => ({
    clientWidth: 0, children: [], events: new Map(), dataset: {}, classList: { toggle() {} },
    append(...children) { this.children.push(...children); },
    replaceChildren(...children) { this.children = children; },
    addEventListener(name, action) { this.events.set(name, action); },
    setAttribute() {}, set hidden(value) { this.isHidden = value; },
    get hidden() { return this.isHidden; },
    querySelectorAll() { return []; },
    scrollIntoView() {},
    getContext: () => ({
      createImageData: (width, height) => ({ data: new Uint8ClampedArray(width * height * 4) }),
      putImageData() {},
    }),
  });
  const root = () => {
    const nodes = new Map();
    const buttons = ['input', 'hidden', 'output'].map(roleChoice => Object.assign(stub(), { dataset: { roleChoice } }));
    return {
      hidden: true,
      querySelectorAll: () => buttons,
      querySelector(id) {
        if (!nodes.has(id)) nodes.set(id, stub());
        return nodes.get(id);
      },
    };
  };
  const globals = { document: globalThis.document, ResizeObserver: globalThis.ResizeObserver, window: globalThis.window };
  globalThis.window = { addEventListener() {} };
  globalThis.document = { createElement: stub, createElementNS: stub };
  globalThis.ResizeObserver = class { observe() {} };
  const click = node => node.events.get('click')();
  let lab;
  try {
    const role = new RoleLab(root(), () => {});
    const first = role.cards[0], second = role.cards[1];
    assert.ok(role.cards.every(card => card.detail.hidden));
    click(first.button);
    assert.equal(first.detail.hidden, false);
    assert.equal(first.item.children[1], first.detail);
    const position = first.position.label.children[1];
    position.valueAsNumber = .25;
    position.events.get('input')();
    first.checkbox.checked = false;
    first.checkbox.events.get('change')();
    click(second.button);
    assert.equal(first.detail.hidden, true);
    assert.equal(second.detail.hidden, false);
    click(first.button);
    assert.equal(role.experiment.features[0].position, .25);
    click(first.detail.children[2].children.at(-1));
    assert.equal(role.experiment.features[0].position, .45);
    assert.equal(role.experiment.features[0].enabled, false);
    click(role.find('reset'));
    assert.equal(role.experiment.features[0].enabled, true);

    lab = new ArchitectureLab(root(), () => {});
    assert.deepEqual(lab.datasets.map(({ preset }) => preset.id), ['linear', 'xor', 'circle', 'spiral']);
    const linear = lab.datasets.find(({ preset }) => preset.id === 'linear');
    click(lab.shapes[4].card);
    const toggle = lab.find('run-toggle');
    assert.equal(lab.run.trainer.epochs, 0);
    assert.equal(lab.map.showBoundary, false);
    click(toggle);
    click(linear.card);
    assert.equal(lab.dataset.preset.id, 'xor');
    while (lab.run.active) lab.run.step();
    lab.runner.tick();
    assert.equal(lab.current.shape.id, 'depth3');
    click(linear.card);
    assert.equal(lab.run.trainer.epochs, 0);
    assert.equal(lab.current.dataset.id, 'xor');
    click(toggle);
    while (lab.run.active) lab.run.step();
    lab.runner.tick();
    assert.equal(lab.previous.dataset.id, 'xor');
    assert.equal(lab.current.dataset.id, 'linear');
    assert.match(lab.find('comparison-note').textContent, /分布が異なります/);
  } finally {
    lab?.runner.stop(false);
    Object.assign(globalThis, globals);
  }
});

test('LAB 02 has a shared workspace template, separate experiment sections and an entry link', () => {
  const site = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.equal(new Set([...site.matchAll(/\bid="([^"]+)"/g)].map(match => match[1])).size,
    [...site.matchAll(/\bid="([^"]+)"/g)].length);
  assert.match(site, /href="#neural-quest\/architecture"/);
  assert.match(site, /<main id="quest-architecture"[^]*id="role-lab"[^]*id="architecture-lab"/);
  assert.equal([...site.matchAll(/data-training-workspace/g)].length, 2);
  assert.equal([...site.matchAll(/id="quest-training-template"/g)].length, 1);
});
