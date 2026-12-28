import assert from 'node:assert/strict';
import test from 'node:test';
import { ACTIVATIONS } from '../js/core/activations.js';
import { readExperimentDocument } from '../js/core/experiment-state.js';
import { singleCourseTransfer } from '../js/course/course-transfer.js';
import { GRID_SIZE, sampleFields } from '../js/visualization/fields.js';
import { inquiryOverview, inquiryTheme, PAGES, SUMMARY_PARTS } from '../js/inquiry/view.js';
import { inquiryRoute } from '../js/inquiry/controller.js';
import {
  activationPair, activationProbe, DESIGN_START, FREE_DESIGNS, gridAgreement,
  inquiryExperiment, SIGMOID_EXAMPLE, targetField,
} from '../js/inquiry/scenarios.js';
import { networkLabStart, traceInput } from '../js/inquiry/network-model.js';

const outputs = state => sampleFields(state.network, GRID_SIZE, false).fields[0][0];
const predict = (state, x1, x2) => Number(state.network.forward(x1, x2).at(-1)[0] >= state.threshold);

test('Part 1 exposes two theme pages with five network steps and three activation experiments and an inline summary', () => {
  const partOne = PAGES.filter(page => page.partIndex === 0);
  assert.deepEqual(partOne.map(page => page.route), ['representation/design', 'representation/activation']);
  assert.deepEqual(partOne.map(page => page.stages.map(stage => stage.id)),
    [['observe', 'combine', 'strip', 'diamond', 'free'], ['shapes', 'same', 'retune']]);
  const overview = inquiryOverview();
  for (const page of partOne) {
    const markup = inquiryTheme(page);
    assert.equal(inquiryRoute('#inquiry/' + page.route), page.route);
    assert.ok(overview.includes('data-inquiry-route="' + page.route + '"'));
    for (const { route, question, layers } of page.stages) {
      assert.equal(inquiryRoute('#inquiry/' + route), route);
      assert.ok(!overview.includes('data-inquiry-route="' + route + '"'));
      if (layers) {
        assert.ok(markup.includes('data-inquiry-section="' + route + '"'));
        const section = markup.split('data-inquiry-section="' + route + '"')[1].split('data-inquiry-activity')[0];
        assert.ok(section.includes(question));
        assert.ok(section.indexOf(layers.change) > section.indexOf(question));
        assert.ok(section.includes(layers.fixed));
      }
    }
  }
  const networkTheme = inquiryTheme(partOne[0]);
  assert.equal(networkTheme.match(/data-inquiry-activity/g).length, 1);
  assert.ok(networkTheme.includes('data-network-summary'));
  assert.ok(!networkTheme.includes('data-inquiry-section="summary"'));
  assert.equal(inquiryRoute('#inquiry/representation/design/rectangle'), 'representation/design/rectangle');
  assert.match(inquiryTheme(partOne[1]), /data-inquiry-section="representation\/activation\/retune"[\s\S]+data-inquiry-section="summary"/);
  assert.ok(!Object.hasOwn(SUMMARY_PARTS, 'summary'));
  assert.equal(inquiryRoute('#inquiry'), 'overview');
  assert.equal(inquiryRoute('#inquiry/summary'), 'summary');
  assert.equal(inquiryRoute('#inquiry/unavailable'), null);
});

test('the network steps share the model, with only N1 connected at the start of Step 02', () => {
  const baseline = networkLabStart('observe');
  const initial = baseline.network.getParameters();
  for (const mode of ['direction', 'position', 'influence', 'cutoff', 'free']) {
    assert.deepEqual(networkLabStart(mode).network.getParameters(), initial);
  }
  const combined = networkLabStart('combine');
  const [hidden, [output]] = combined.network.getParameters();
  assert.deepEqual(hidden, initial[0]);
  assert.deepEqual(output.weights, [1, 0, 0, 0]);
  assert.equal(output.bias, initial[1][0].bias);
  const before = traceInput(combined, -0.6, 0.2);
  combined.network.setParameter(2, 0, 1, 1);
  const after = traceInput(combined, -0.6, 0.2);
  assert.deepEqual(before.hidden, after.hidden);
  assert.equal(before.label, 0);
  assert.equal(after.label, 1);
});

test('the point trace reports preactivation, ReLU, contributions and the actual final result', () => {
  const model = networkLabStart('observe');
  const trace = traceInput(model, 0.6, 0.2);
  const tidy = values => Array.from(values, value => Number(value.toFixed(2)));
  assert.deepEqual(tidy(trace.preactivations), [0.33, -0.87, -0.07, -0.47]);
  assert.deepEqual(tidy(trace.hidden), [0.33, 0, 0, 0]);
  assert.deepEqual(tidy(trace.contributions), [0.33, 0, 0, 0]);
  assert.equal(Number(trace.weightedSum.toFixed(2)), 0.33);
  assert.equal(Number(trace.logit.toFixed(2)), 0.2);
  assert.equal(trace.probability, model.network.forward(0.6, 0.2).at(-1)[0]);
  assert.equal(trace.label, 1);
  const disconnected = networkLabStart('combine');
  const before = traceInput(disconnected, 0, 0);
  disconnected.network.setParameter(1, 1, null, 0.5);
  const after = traceInput(disconnected, 0, 0);
  assert.notEqual(before.hidden[1], after.hidden[1]);
  assert.equal(before.probability, after.probability);
  assert.equal(before.label, after.label);
});

test('a bias shifts its own edge and vertical output weighting contracts the classification vertically', () => {
  const shifted = inquiryExperiment(DESIGN_START);
  shifted.network.setParameter(1, 0, null, -0.55);
  assert.equal(predict(shifted, 0.46, 0), 0);
  assert.equal(predict(shifted, -0.46, 0), 1);

  const weighted = inquiryExperiment(DESIGN_START);
  assert.equal(predict(weighted, 0, 0.37), 0);
  weighted.network.setParameter(2, 0, 2, 2);
  weighted.network.setParameter(2, 0, 3, 2);
  assert.equal(predict(weighted, 0, 0.37), 1);
  assert.equal(predict(weighted, 0.37, 0), 0);
});

test('all optional free designs are realizable and transfer independently into a standard experiment', () => {
  for (const task of FREE_DESIGNS) {
    if (!task.example) continue;
    const lesson = inquiryExperiment(task.example);
    assert.deepEqual(lesson.network.hiddenLayers, DESIGN_START.model.hiddenLayers);
    const copied = readExperimentDocument(singleCourseTransfer(lesson).source);
    assert.deepEqual(copied.data, lesson.data);
    assert.deepEqual(outputs(copied), outputs(lesson));
    assert.equal(gridAgreement(targetField(task.target), outputs(copied)).matches, 9409);
    copied.network.setParameter(2, 0, null, 15);
    assert.notDeepEqual(copied.network.getParameters(), lesson.network.getParameters());
  }
});

test('a diagonal band combines tilted hidden responses and removes the vertical responses from the sum', () => {
  const task = FREE_DESIGNS.find(candidate => candidate.label === '斜め方向の帯');
  const state = inquiryExperiment(DESIGN_START);
  const before = state.network.getParameters();
  assert.equal(predict(state, 0.6, 0.6), 1);
  assert.equal(predict(state, 0.6, -0.6), 1);
  task.example.parameters[0].slice(0, 2).forEach(({ weights }, neuron) => weights.forEach((value, input) => {
    state.network.setParameter(1, neuron, input, value);
  }));
  const after = state.network.getParameters();
  assert.deepEqual(after[1], before[1]);
  assert.deepEqual(after[0].map(neuron => neuron.bias), before[0].map(neuron => neuron.bias));
  assert.equal(predict(state, 0.6, 0.6), 1);
  state.network.setParameter(2, 0, 2, 0);
  state.network.setParameter(2, 0, 3, 0);
  assert.equal(predict(state, 0.6, 0.6), 0);
  assert.equal(predict(state, 0.6, -0.6), 1);
  state.network.setParameter(1, 0, null, -0.19);
  state.network.setParameter(1, 1, null, -0.19);
  assert.equal(gridAgreement(targetField(task.target), outputs(state)).matches, 9409);
});

test('activation probe heatmap values come from forward propagation at the same coordinates', () => {
  const expected = { Linear: 0, ReLU: 0, Tanh: 0, Sigmoid: 0.5 };
  for (const [name, activation] of Object.entries(ACTIVATIONS)) {
    assert.equal(activation.apply(0), expected[name]);
    const { fields } = sampleFields(activationProbe(name).network);
    assert.equal(fields[1][0][48 * GRID_SIZE + 48], activation.apply(0.2));
    assert.ok(Math.abs(fields[1][0][GRID_SIZE - 1] - activation.apply(2)) < 1e-14);
    assert.ok(Math.abs(fields[1][0].at(-GRID_SIZE) - activation.apply(-1.6)) < 1e-14);
  }
});

test('comparison changes only the hidden activation, and retuning Sigmoid creates a close boundary', () => {
  const counts = { Linear: 2965, ReLU: 9409, Tanh: 2965, Sigmoid: 6444 };
  for (const [name, count] of Object.entries(counts)) {
    const { models } = activationPair(name);
    const [a, b] = models.map(model => model.state);
    assert.equal(a.data, b.data);
    assert.deepEqual(a.network.getParameters(), b.network.getParameters());
    assert.equal(gridAgreement(outputs(a), outputs(b), 0.5, 0.5).matches, count);
  }
  const { models: [{ state: a }, { state: b }] } = activationPair('Sigmoid');
  b.network.setParameters(SIGMOID_EXAMPLE.parameters);
  const tuned = gridAgreement(outputs(a), outputs(b), 0.5, 0.5);
  assert.equal(tuned.matches, 8905);
  assert.ok(tuned.insideMatches / tuned.inside > 0.87);
  assert.ok(tuned.outsideMatches / tuned.outside > 0.97);
  assert.equal(predict(b, 0, 0), 0);
  assert.equal(predict(b, 0.85, 0.85), 1);
});
