import assert from 'node:assert/strict';
import test from 'node:test';
import { GuidePlayback, nextObservation, observeScene, projectGuide } from '../js/quest/optimization/guide-playback.js';
import { guideScenes } from '../js/quest/optimization/guide-scenes.js';
import { ClassificationRun } from '../js/quest/optimization/model.js';

function observe(run, index) {
  return observeScene(run, index, () => ({
    stage: run.stage, updates: run.updates, current: run.current, readings: run.inspectParameters(),
  }));
}

test('手動ガイドは6場面で1サイクルを進め、時間が経っても場面と吹き出しを維持する', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const run = new ClassificationRun();
  const guide = new GuidePlayback(() => assert.fail('manual guide auto-advanced'), () => false);
  const regions = ['network', 'prediction-loss', 'network', 'bars', 'bars', 'results'];
  const stages = [0, 1, 2, 2, 3, 3];
  for (let i = 0; i < regions.length; i++) {
    guide.show(observe(run, nextObservation(guide.frame, run.next)));
    const frame = guide.frame;
    assert.equal(frame.index, i);
    assert.equal(frame.scene.focus, regions[i]);
    assert.equal(run.stage, stages[i]);
    assert.equal(run.updates, i < 4 ? 0 : 1);
    assert.ok(frame.scene.note);
    assert.equal(guide.running, false);
    t.mock.timers.tick(10000);
    assert.equal(guide.frame, frame);
  }
  assert.equal(nextObservation(guide.frame, run.next), 0);
  assert.equal(guideScenes[0].effect, 'forward');
  assert.equal(guideScenes[2].effect, 'backward');
});

test('勾配を観察する場面では再計算せず、次の場面で更新を1回だけ確定する', () => {
  const run = new ClassificationRun();
  const [,, backward, gradient, applied, results] = guideScenes.map((_, i) => observe(run, i));
  const id = run.parameters[0].id;
  assert.equal(backward.snapshot.after.current, gradient.snapshot.after.current);
  assert.deepEqual(backward.snapshot.after.readings, gradient.snapshot.after.readings);
  assert.equal(backward.snapshot.after.updates, 0);
  assert.equal(gradient.snapshot.after.updates, 0);
  assert.equal(projectGuide(gradient).barMode, 'gradient');
  assert.equal(projectGuide(applied).barMode, 'change');
  assert.equal(projectGuide(applied).result.updates, 0);
  assert.equal(applied.snapshot.after.readings.get(id).after, run.inspectParameters().get(id).value);
  assert.equal(projectGuide(results).result.current, run.current);
  assert.equal(applied.snapshot.after.updates, 1);
  assert.equal(results.snapshot.after.updates, 1);
  const direct = new ClassificationRun();
  direct.step();
  assert.deepEqual(run.history, direct.history);
});

test('短縮演出は途中から残りの場面を再生し、モード変更時は予約を取り消す', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const run = new ClassificationRun();
  const throughGradient = guideScenes.slice(0, 4).map((_, index) => observe(run, index)).at(-1);
  const start = nextObservation(throughGradient, run.next);
  assert.equal(start, 4);
  const frames = guideScenes.slice(start).map((_, offset) => observe(run, start + offset));
  const played = [];
  const guide = new GuidePlayback(() => played.push(guide.frame.index), () => false);
  guide.play(frames);
  assert.equal(guide.frame.index, 4);
  t.mock.timers.tick(frames[0].scene.duration);
  assert.deepEqual(played, [5]);
  assert.equal(guide.running, false);
  assert.equal(run.updates, 1);
  guide.play(frames);
  guide.setMode('free');
  t.mock.timers.tick(10000);
  assert.deepEqual(played, [5]);
  assert.equal(guide.frame, null);
});

test('更新量を表示した後の「1回更新」は結果確認だけを行い、軽減設定でも更新を重複させない', () => {
  const run = new ClassificationRun();
  const applied = guideScenes.slice(0, 5).map((_, index) => observe(run, index)).at(-1);
  const index = nextObservation(applied, run.next);
  assert.equal(index, 5);
  const guide = new GuidePlayback(() => assert.fail('timer rendered a scene'), () => true);
  guide.play([observe(run, index)]);
  assert.equal(guide.running, false);
  assert.equal(guide.frame.scene.focus, 'results');
  assert.equal(projectGuide(guide.frame).result.updates, 1);
  assert.equal(run.updates, 1);
  assert.equal(nextObservation(null, run.next), 0);
});
