import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Study, Learner, datasets, restore, evaluate, regions, independent } from '../js/quest/generalization/model.js';
import { challenge, defaults, sampling, checkpoints } from '../js/quest/generalization/presets.js';
import { samples } from '../js/quest/generalization/samples.js';
import { Task } from '../js/quest/generalization/task.js';

function advance(run, count) {
  for (let i=0; i<count; i++) run.step();
}

test('only training labels enter gradient computation', () => {
  const data = datasets('a')[0];
  independent(data.train, data.validation);
  assert.equal(data.train.filter(p => p.flipped).length,6);
  for (const p of [...data.train,...data.validation]) {
    assert.equal(p.label, Number(Math.hypot(p.x1,p.x2) > 0.52) ^ Number(Boolean(p.flipped)));
  }
  const original = structuredClone(data);
  const m = new Learner(defaults,data,'A');
  const other = new Learner(defaults,{ train:data.train,validation:data.validation.map(p => ({...p,label:1-p.label})) },'B');
  advance(m,12);
  advance(other,12);
  assert.deepEqual(m.network.getParameters(),other.network.getParameters());
  assert.notEqual(m.history.at(-1).validation.loss,other.history.at(-1).validation.loss);
  assert.deepEqual(data,original);
});

test('observed minimum survives thinning, rewind is independent and D-1 weights reproduce the training run', () => {
  const run = new Study('a');
  const m = run.models[0];
  const initial = m.snapshot();
  for (const [i,sample] of samples.entries()) {
    advance(run,checkpoints[i]-run.updates);
    assert.equal(sample.updates,run.updates);
    assert.deepEqual(sample.parameters,m.network.getParameters());
    assert.deepEqual(evaluate(restore(sample),m.data.validation),m.history.at(-1).validation);
  }
  const end = m.history.at(-1);
  assert.equal(m.best.validation.loss,Math.min(...m.history.map(x => x.validation.loss)));
  assert.equal(m.best.updates,621);
  assert.ok(end.train.loss < m.best.train.loss && end.validation.loss > m.best.validation.loss);
  const best = m.nearest(621);
  assert.equal(m.nearest(108).updates,110);
  const replay = restore(best);
  assert.deepEqual(evaluate(replay,m.data.train),best.train);
  replay.reset(7);
  assert.deepEqual(m.snapshot().parameters,samples.at(-1).parameters);
  assert.deepEqual(m.nearest(0),initial);
  run.reset();
  assert.deepEqual(run.models[0].snapshot(),initial);
  advance(run,13);
  run.models[0].savePoint();
  assert.equal(run.models[0].nearest(13).updates,13);
});

test('B synchronizes independent networks and isolates failures', () => {
  const run = new Study('b');
  const [a,b,c] = run.models;
  assert.deepEqual(run.models.map(m=>m.network.hiddenLayers),[[2,2],[4,4],[8,8]]);
  assert.equal(a.data.train,c.data.train);
  assert.equal(a.data.validation,b.data.validation);
  advance(run,15);
  assert.deepEqual(run.models.map(m=>m.updates),[15,15,15]);
  b.config.rate = Infinity;
  const before = b.snapshot();
  advance(run,2);
  assert.ok(b.failed);
  assert.deepEqual(b.snapshot(),before);
  assert.deepEqual(run.models.map(m=>m.updates),[17,15,17]);
});

test('C-1 uses balanced nested samples and C-2 preserves classes and radii', () => {
  const amount = new Study('amount');
  const [a,b,c] = amount.models;
  for (const [i,m] of amount.models.entries()) {
    assert.equal(m.data.train.length,sampling.sizes[i]);
    assert.equal(m.data.train.filter(p=>p.label).length,m.data.train.length/2);
    assert.deepEqual(m.data.train,c.data.train.slice(0,m.data.train.length));
    assert.deepEqual(m.initial,a.initial);
    assert.equal(m.data.validation,b.data.validation);
  }
  const [all,left] = new Study('coverage').models;
  assert.equal(all.data.validation,left.data.validation);
  assert.deepEqual(all.initial,left.initial);
  assert.deepEqual(left.data.train,all.data.train.map(p=>({...p,x1:-Math.abs(p.x1)})));
  const groups = regions(left.network,left.data.validation);
  assert.ok(groups.every(g=>g.count>90));
  assert.equal(groups[0].correct+groups[1].correct,left.best.validation.correct);
});

test('D-2 keeps candidates independent, freezes adoption, and uses a fresh holdout per attempt', () => {
  const run = new Study('build',{...challenge,features:['x1_squared','x2_squared'],layers:[]});
  const task = new Task(run.groups[0]);
  task.finish();
  assert.equal(task.result,null);
  advance(run,100);
  task.save(run.models[0]);
  const first = structuredClone(task.chosen);
  assert.equal(first.parameterCount,3);
  assert.equal(first.validation.accuracy,1);
  advance(run,10);
  assert.deepEqual(task.chosen,first);
  run.reset(challenge);
  advance(run,3);
  task.save(run.models[0]);
  assert.equal(task.candidates.length,2);
  task.chosen = task.candidates[0];
  task.adopt();
  assert.equal(task.result,null);
  task.chosen = task.candidates[1];
  task.adopt();
  assert.deepEqual(task.adopted,first);
  task.finish();
  const result = task.result;
  independent(task.data.train,task.data.validation,result.points);
  assert.deepEqual(evaluate(restore(first),result.points),result.test);
  task.finish();
  assert.equal(result,task.result);
  task.restart();
  assert.equal(task.result,null);
  task.save(run.models[0]);
  task.adopt();
  task.finish();
  assert.notDeepEqual(result.points,task.result.points);
});
