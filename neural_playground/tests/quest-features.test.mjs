import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultFeatures, featureDefinitions } from '../js/core/input-features.js';
import { createLab00Experiment, latestLab00Results } from '../js/quest/features/experiment.js';
import { featureComparisonPatterns, lab00Presets } from '../js/quest/features/presets.js';
import { SlicedRunner } from '../js/ui/sliced-runner.js';

function complete(run, stepsPerTick = 1) {
  while (run.active) {
    for (let step = 0; step < stepsPerTick && run.active; step++) run.step();
  }
  return run.result();
}

test('LAB 00 runs its tutorial with the same data and split for both models', () => {
  const experiment = createLab00Experiment();
  const trial = (pattern, kind, features = defaultFeatures) => complete(experiment.start(pattern, kind, features));
  assert.equal(trial('linear', 'logistic', ['x1']).outcome, 'limit');
  assert.equal(trial('linear', 'logistic').parameters, 3);
  assert.equal(trial('linear', 'logistic').outcome, 'reached');

  const logisticFeatures = {
    square: ['x1_squared', 'x2_squared'],
    circles: ['x1_squared', 'x2_squared'],
    periodic: ['sin_x1', 'sin_x2'],
    xor: ['x1_x2'],
    spiral: featureDefinitions.map(feature => feature.id),
  };
  for (const pattern of [...featureComparisonPatterns, 'spiral']) {
    const shallow = experiment.start(pattern, 'logistic', logisticFeatures[pattern]);
    const deep = experiment.start(pattern, 'neural', defaultFeatures);
    assert.strictEqual(shallow.state.data, deep.state.data);
    assert.deepEqual(shallow.state.training, deep.state.training);
    assert.equal(shallow.target, deep.target);
    assert.equal(complete(shallow).outcome, pattern === 'spiral' ? 'limit' : 'reached');
    const result = complete(deep);
    assert.equal(result.outcome, 'reached');
    assert.equal(result.parameters, 151);
    assert.equal(result.hiddenNeurons, 24);
  }
});

test('LAB 00 detects the same first evaluated update under different animation batch sizes', async () => {
  const experiment = createLab00Experiment();
  const normal = experiment.start('spiral', 'neural', defaultFeatures);
  const fast = experiment.start('spiral', 'neural', defaultFeatures);
  assert.deepEqual(complete(normal), complete(fast, 47));
  assert.deepEqual(normal.state.network.getParameters(), fast.state.network.getParameters());
  assert.deepEqual(normal.history, fast.history);
  const { target, reachedAt } = fast.result();
  assert.equal(reachedAt % lab00Presets.evaluationInterval, 0);
  assert.ok(fast.history.slice(1, -1).every(sample => sample.train.accuracy < target));

  const scheduled = speed => new Promise((resolve, reject) => {
    const run = experiment.start('linear', 'logistic', defaultFeatures);
    const runner = new SlicedRunner(() => {
      if (!run.active) resolve({ result: run.result(), parameters: run.state.network.getParameters() });
    }, message => reject(new Error(message)));
    runner.start(run, speed.updatesPerSecond, speed.refreshInterval);
  });
  const [normalTiming, fastTiming] = await Promise.all([
    scheduled(lab00Presets.speed.normal), scheduled(lab00Presets.speed.fast),
  ]);
  assert.deepEqual(normalTiming, fastTiming);
});

test('LAB 00 records the cap between evaluation steps and compares the latest completed trial', () => {
  const presets = {
    ...lab00Presets,
    experiments: { ...lab00Presets.experiments, linear: { maxUpdates: 7 } },
  };
  const experiment = createLab00Experiment(presets);
  const run = experiment.start('linear', 'logistic', ['x1']);
  run.step();
  const interruption = run.result();
  assert.equal(interruption.outcome, 'interrupted');
  assert.equal(interruption.updates, 1);
  const limit = complete(run, 50);
  assert.equal(limit.outcome, 'limit');
  assert.equal(limit.reachedAt, null);
  assert.deepEqual(run.history.map(sample => sample.updates), [0, 5, 7]);
  const reached = complete(createLab00Experiment().start('linear', 'logistic', defaultFeatures));
  assert.equal(latestLab00Results([reached, limit, interruption]).get('linear/logistic'), limit);
  assert.equal(reached.train.count, 160);
  assert.equal(reached.test.count, 40);
});
