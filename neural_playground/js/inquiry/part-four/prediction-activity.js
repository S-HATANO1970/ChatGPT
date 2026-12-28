import { SlicedRunner } from '../../ui/sliced-runner.js';
import { downloadText } from '../../ui/download.js';
import { formatLoss } from '../../course/course-view.js';
import { carryTraining, evaluateFinal, evaluationPlan, restoreCheckpoint, restoreTraining, saveCheckpoint } from './checkpoints.js';
import { accuracy, predictionCard, predictionCurve, predictionMarkup } from './prediction-view.js';
import { independentPoints, modelOptions, OVERFIT, PREDICTION_EXPERIMENTS, predictionData, predictionRun, processedCount, SEEDS, TIMELINE } from './scenarios.js';

export const UNKNOWN_ROUTE = 'prediction/evaluation/unknown';
const UPDATE_TARGET = 110;
const PRESET_VALUES = {
  default: { count: OVERFIT.count, flips: OVERFIT.flips, width: 8 },
  more: { count: 300, flips: OVERFIT.flips, width: 8 },
  clean: { count: OVERFIT.count, flips: 0, width: 8 },
  narrow: { count: OVERFIT.count, flips: OVERFIT.flips, width: 4 },
};

export function predictionActivity(root, stage, schedule, _transfer, records, _readNotes, session, carry) {
  const config = PREDICTION_EXPERIMENTS[stage.id];
  const source = session.source ??= predictionData();
  root.innerHTML = predictionMarkup(config);
  const field = name => root.querySelector('[data-predict-' + name + ']');
  const control = name => field('condition="' + name + '"');
  const displays = [...root.querySelectorAll('[data-predict-model]')].map(predictionCard);
  const notice = field('notice');
  const error = field('error');
  const graph = field('curve');
  const runButton = field('run');
  const moreButton = field('more');
  const modelFromFit = carry ?? session.carry;
  const replay = config.carry && !modelFromFit;
  const runner = new SlicedRunner(schedule, message => {
    error.textContent = '学習を停止しました。' + message;
    error.hidden = false;
  });
  const recordTable = field('records');
  const selector = field('epoch-choice');
  const review = field('review');
  const finalPanel = field('final');
  let runs, initialRuns, checkpoints, target, basis, graphKey, reviewed, locked;
  let sampleSeed, finalResult;
  const viewFields = ['points', 'initial', 'labels', 'mark', 'curve-metric', 'review'];

  function setup(reset = false, initialCarry) {
    runner.stop(false);
    if (reset) {
      for (const { name, value } of config.controls ?? []) control(name).value = value;
      if (field('points')) field('points').value = config.carry ? 'test' : 'train';
      if (field('curve-metric')) field('curve-metric').value = 'loss';
      if (field('labels')) { field('labels').value = 'given'; field('mark').checked = true; }
    }
    if (field('initial')) field('initial').checked = false;
    const settings = Object.fromEntries((config.controls ?? []).map(({ name }) => [name, control(name).value]));
    sampleSeed = Number(settings.sample ?? SEEDS.sample);
    runs = modelOptions(stage.id, settings).map(options => predictionRun(source, options, { sampleSeed }));
    if (initialCarry) restoreTraining(runs[0], initialCarry);
    initialRuns = field('initial') && runs.map(({ trainer }) => trainer.initialState());
    basis = settings.budget ?? 'epoch';
    target = basis === 'update' ? UPDATE_TARGET : Number(settings.epochs ?? config.epochs);
    checkpoints = config.checkpoints ? [saveCheckpoint(runs[0].trainer)] : undefined;
    graphKey = undefined;
    reviewed = undefined;
    locked = false;
    finalResult = undefined;
    if (selector) {
      selector.replaceChildren();
      review.value = 'last';
      selector.disabled = false;
      field('test').disabled = false;
      field('best').disabled = false;
      finalPanel.hidden = true;
      finalPanel.replaceChildren();
    }
    notice.hidden = reset;
    notice.textContent = '条件を変更し、開始時のパラメータに戻しました。';
    error.hidden = true;
    const { training, weightSeed, threshold } = runs[0].state;
    field('common').textContent = 'XOR · Tanh · 学習率 ' + training.learningRate + ' · バッチ ' + training.batchSize +
      ' · しきい値 ' + threshold + ' · 初期化 ' + weightSeed + ' · 元データ ' + SEEDS.pool + ' · 抽出 ' + sampleSeed +
      ' · 座標のずれ ' + SEEDS.noise + ' · ラベル反転 ' + SEEDS.labels + ' · 提示順 ' + training.shuffleSeed +
      (config.fitOnly ? '' : ' · 独立データ 500件（シード ' + SEEDS.evaluation + '）');
    schedule();
  }

  function start(speed = 360) {
    error.hidden = true;
    notice.hidden = true;
    runner.start(evaluationPlan(runs, basis, target, checkpoints), speed);
  }

  for (const { name } of config.controls ?? []) control(name).addEventListener('change', () => {
    if (name === 'preset') {
      for (const [key, value] of Object.entries({ noise: OVERFIT.noise, layers: 3, epochs: 100, ...PRESET_VALUES[control('preset').value] })) {
        control(key).value = value;
      }
    }
    setup();
  });
  for (const name of ['points', 'initial', 'labels', 'mark', 'curve-metric', 'review']) field(name)?.addEventListener('change', schedule);
  function previewSelected() {
    review.value = 'selected';
    field('test').disabled = locked || selector.value === '';
    schedule();
  }
  selector?.addEventListener('change', previewSelected);

  runButton?.addEventListener('click', () => { if (runner.task) runner.stop(); else start(); });
  moreButton?.addEventListener('click', () => {
    target = TIMELINE.find(epoch => epoch > target);
    start();
  });

  const lowest = () => checkpoints.reduce((best, point) => point.validation.loss < best.validation.loss ? point : best);
  field('best')?.addEventListener('click', () => {
    selector.value = lowest().epoch;
    previewSelected();
  });
  field('test')?.addEventListener('click', () => {
    if (locked || selector.value === '') return;
    const chosen = checkpoints.find(snapshot => snapshot.epoch === Number(selector.value));
    if (!chosen) return;
    locked = true;
    selector.disabled = true;
    field('test').disabled = true;
    field('best').disabled = true;
    review.value = 'selected';
    const seed = session.nextTestSeed ?? SEEDS.test;
    session.nextTestSeed = seed + 1;
    const test = independentPoints(seed);
    finalResult = { chosen, seed, result: evaluateFinal(runs[0].state, chosen, test).test };
    showFinal();
    schedule();
  });

  function showFinal() {
    const { chosen, seed, result } = finalResult;
    finalPanel.innerHTML = `<h3>最終テスト · 選んだ時点 ${chosen.epoch}エポック</h3>
      <p>学習損失 ${formatLoss(chosen.train.loss)} ／ 検証損失 ${formatLoss(chosen.validation.loss)} ／ テスト損失 ${formatLoss(result.loss)}</p>
      <p>テスト正解率 ${accuracy(result)}（独立生成シード ${seed}）</p>
      <p class="course-note">このテストで評価する時点は確定しました。再実験では新しい独立テストを使用します。</p>`;
    finalPanel.hidden = false;
  }

  function showRecords() {
    if (!recordTable) return;
    recordTable.replaceChildren(...records.map(record => {
      const tr = document.createElement('tr');
      const { options, parameters, train, test, epoch, updates, processed } = record;
      const values = [
        '[' + options.hiddenLayers.join(', ') + '] · ' + parameters + 'パラメータ · ' +
          options.count + '件 · ばらつき ' + (options.noise ?? 0) + ' · 反転 ' + ((options.flips ?? 0) * 100).toFixed(0) + '%',
        epoch + 'エポック／' + updates + '更新／延べ' + processed + '件',
        accuracy(train) + ' ／ ' + formatLoss(train.loss),
        accuracy(test) + ' ／ ' + formatLoss(test.loss),
      ];
      values.forEach(value => {
        const td = document.createElement('td');
        td.textContent = value; tr.append(td);
      });
      return tr;
    }));
    field('export').disabled = !records.length;
  }

  field('record')?.addEventListener('click', () => {
    for (const { state, trainer, options, summary } of runs) {
      const measured = trainer.measure();
      const record = { ...measured, options: structuredClone(options), parameters: summary.parameters,
        processed: processedCount(trainer), settings: { ...state.training, basis, target, sampleSeed, threshold: state.threshold,
          seeds: { ...SEEDS, weights: state.weightSeed, sample: sampleSeed } },
      };
      const match = config.matrix ? records.findIndex(item => item.options.count === options.count &&
        item.options.hiddenLayers.join(',') === options.hiddenLayers.join(',') && (item.options.flips ?? 0) === (options.flips ?? 0)) : -1;
      if (match < 0) records.push(record);
      else records[match] = record;
    }
    showRecords();
    field('record-status').textContent = records.length + '条件の記録があります。';
  });
  field('export')?.addEventListener('click', () =>
    downloadText('Neural Playground-Part4-' + stage.id + '.json', 'application/json',
      JSON.stringify({ kind: 'prediction-lesson-results', version: 1, stage: stage.id, records }, null, 2)));

  setup(true, modelFromFit);
  if (session.saved && !carry) {
    const { settings, views } = session.saved;
    for (const [name, value] of Object.entries(settings)) control(name).value = value;
    setup();
    ({ runs, initialRuns, checkpoints, target, locked, finalResult } = session.saved);
    for (const [name, value] of Object.entries(views)) {
      const input = field(name);
      if (input.type === 'checkbox') input.checked = value;
      else input.value = value;
    }
    if (selector) {
      selector.disabled = locked;
      field('best').disabled = locked;
      if (finalResult) showFinal();
    }
    notice.hidden = true;
  }
  session.carry = modelFromFit;
  showRecords();
  if (replay && !session.saved) start(0);
  return {
    reset() {
      setup(true, modelFromFit);
      session.saved = undefined;
      if (replay) start(0);
    },
    pause() {
      runner.stop(false);
      session.saved = {
        runs, initialRuns, checkpoints, target, locked, finalResult, selectedEpoch: selector?.value,
        settings: Object.fromEntries((config.controls ?? []).map(({ name }) => [name, control(name).value])),
        views: Object.fromEntries(viewFields.filter(name => field(name)).map(name => {
          const input = field(name);
          return [name, input.type === 'checkbox' ? input.checked : input.value];
        })),
      };
    },
    handoffTo(route) {
      return stage.id === 'fit' && route === UNKNOWN_ROUTE && runs[0].trainer.updates > 0 ?
        carryTraining(runs[0].trainer) : undefined;
    },
    render() {
      const done = runs.every(({ trainer }) => basis === 'epoch' ? trainer.epochs >= target : trainer.updates >= target);
      const next = config.timeline && TIMELINE.find(epoch => epoch > target);
      field('progress').textContent = config.carry ?
        (runner.task ? '既定の学習結果を準備しています。' : (modelFromFit ? '前のStageから引き継いだモデル' :
          done ? '既定条件で再現したモデル' : '既定の学習結果の準備を一時停止中')) :
        target + (basis === 'update' ? '更新' : 'エポック') + 'で停止';
      if (runButton) {
        runButton.hidden = config.carry && (done || Boolean(modelFromFit));
        runButton.disabled = done;
        runButton.textContent = done ? '学習完了' : runner.task ? '一時停止' :
          runs.some(run => run.trainer.updates) ? '学習を再開' : '学習を開始';
      }
      if (moreButton) {
        moreButton.hidden = !done || !next;
        if (next) moreButton.textContent = next + 'エポックまで追加学習';
      }
      if (selector) {
        field('select-stop').hidden = !done;
        if (done && !selector.options.length) {
          selector.replaceChildren(new Option('時点を選ぶ', ''), ...checkpoints.map(({ epoch, validation }) =>
            new Option(epoch + 'エポック · 検証損失 ' + formatLoss(validation.loss), epoch)));
          selector.value = session.saved?.checkpoints === checkpoints ? session.saved.selectedEpoch : '';
        }
        field('test').disabled = locked || selector.value === '';
      }
      const pointView = field('points')?.value ?? 'train';
      for (const [index, run] of runs.entries()) {
        let state, snapshot;
        if (selector && done && review.value !== 'last') {
          snapshot = review.value === 'initial' ? checkpoints[0] : checkpoints.find(point => selector.value === String(point.epoch));
          if (snapshot) {
            if (reviewed?.snapshot !== snapshot) reviewed = { snapshot, state: restoreCheckpoint(run.state, snapshot) };
            state = reviewed.state;
          }
        }
        if (!state && field('initial')?.checked) {
          state = initialRuns[index]; snapshot = { epoch: 0, updates: 0 };
        }
        displays[index](run, { state, snapshot, revision: snapshot?.updates ?? run.trainer.updates,
          points: pointView, originalLabels: field('labels')?.value === 'original',
          marks: field('mark')?.checked, showOriginal: config.labels });
      }
      if (graph) {
        const metric = field('curve-metric').value;
        const key = [metric, graph.clientWidth, ...runs.map(run => run.trainer.updates)].join(':');
        if (key !== graphKey) {
          graphKey = key;
          predictionCurve(graph, runs, metric, config.fitOnly, basis === 'update' ? 'updates' : 'epoch');
        }
      }
    },
  };
}
