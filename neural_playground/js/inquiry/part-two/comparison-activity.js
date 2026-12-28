import { ComparisonPlan, modelSummary } from '../../core/comparison.js';
import { DISTRIBUTIONS } from '../../core/dataset.js';
import { comparisonCourseTransfer } from '../../course/course-transfer.js';
import { accuracyText, classLegend, CoursePlot, formatLoss } from '../../course/course-view.js';
import { downloadText } from '../../ui/download.js';
import { SlicedRunner } from '../../ui/sliced-runner.js';
import { CompactNetworkView } from '../../visualization/compact-network-view.js';
import { drawLearningCurve } from '../../visualization/learning-curve.js';
import { DATA_CHOICES, EPOCH_TARGET, SEEDS, STRUCTURE_EXPERIMENTS, structureComparison } from './scenarios.js';

const LABELS = ['A', 'B'];
const layoutText = widths => '[' + widths.join(', ') + ']';
const formatAccuracy = metric => accuracyText(metric.correct, metric.count) + '（' + metric.correct + ' / ' + metric.count + '件）';

function selector(name, label, values) {
  if (!values) return '';
  return `<label class="inline-field">${label} <select name="${name}">${values.map(([value, description]) =>
    '<option value="' + value + '">' + description + '</option>').join('')}</select></label>`;
}

function extraControl({ name, label, options, min, max }) {
  return options ? selector(name, label, options) :
    `<label class="inline-field">${label} <input type="number" name="${name}" min="${min}" max="${max}" step="any" required></label>`;
}

function comparisonMarkup(config) {
  return `
    <div class="panel structure-settings">
      <div class="inquiry-controls structure-selectors">
        ${selector('dataset', 'データ分布', config.dataset && DATA_CHOICES.map(pattern => [pattern, DISTRIBUTIONS[pattern]]))}
        ${selector('modelA', 'モデルAの構成', config.optionsA?.map(layout => [layout.join(','), layoutText(layout)]))}
        ${selector('modelB', 'モデルBの構成', config.optionsB?.map(layout => [layout.join(','), layoutText(layout)]))}
        ${selector('seed', '両方の初期化シード', config.seeds && SEEDS.map(seed => [seed, seed]))}
        ${(config.controls ?? []).map(extraControl).join('')}
      </div>
      <div class="course-action-row">
        <button type="button" class="button primary" data-structure-toggle>両方の学習を開始</button>
        <button type="button" class="button secondary" data-structure-reset>学習をリセット</button>
        ${config.extend ? `<button type="button" class="button secondary" data-structure-extend hidden>${config.extendBy ?? EPOCH_TARGET}エポック追加する</button>` : ''}
        ${config.alignSeeds ? '<button type="button" class="button secondary" data-structure-align>初期パラメータをAにそろえる</button>' : ''}
        ${(config.examples ?? []).map(({ label }, index) => `<button type="button" class="button secondary" data-structure-example="${index}">${label}</button>`).join('')}
        <span data-structure-conditions></span>
      </div>
      <p data-structure-change class="course-note" role="status" hidden></p>
      <p data-structure-error class="error" role="alert" hidden></p>
      <details class="structure-details"><summary>共通の学習条件</summary>
        <p data-structure-details></p>
        <p>構成が違う場合、同じシードでも初期の重みは異なります。</p>
      </details>
    </div>
    ${config.parameterDifference ? '<p class="structure-difference" data-structure-difference></p>' : ''}
    ${config.showInitial ? `<label class="inline-field structure-model-view">表示するモデル
      <select name="modelView"><option value="current">現在</option><option value="initial">学習前</option></select></label>` : ''}
    <div class="course-pair">
      ${LABELS.map(label => `<article class="panel course-chart structure-card" data-structure-model="${label}">
        <div class="course-card-heading"><h3>モデル${label}${config.fixedReference && label === 'A' ? '（手動設定・固定）' : ''}</h3><p data-structure-layout></p></div>
        <div class="comparison-network course-network"></div>
        <canvas role="img" aria-label="モデル${label}の分類境界と学習データ"></canvas>
        <dl class="structure-metrics">
          <div><dt>エポック</dt><dd data-structure-epoch></dd></div>
          <div><dt>学習データの正解率</dt><dd data-structure-accuracy></dd></div>
          <div><dt>学習データの損失</dt><dd data-structure-loss></dd></div>
        </dl>
      </article>`).join('')}
    </div>
    ${classLegend}
    <figure class="panel course-curve structure-curve">
      <figcaption>学習データの推移</figcaption>
      <div class="course-action-row">
        <label class="inline-field">指標 <select name="metric"><option value="loss">損失</option><option value="accuracy">正解率</option></select></label>
        ${config.fixedReference ? '<span>モデルBの履歴のみ表示します。</span>' : '<span class="structure-key"><i class="line-key"></i>モデルA（実線）</span>'}
        <span class="structure-key structure-key-b"><i class="line-key"></i>モデルB（破線）</span>
      </div>
      <canvas data-structure-curve role="img" aria-label="モデルAとBのエポックごとの学習結果"></canvas>
    </figure>
    ${config.fixedReference ? '' : `<details class="panel course-details"><summary>比較の引き継ぎ・保存</summary>
      <div class="course-action-row">
        <button type="button" class="button secondary" data-structure-transfer>現在のモデルを比較実験で開く</button>
        <button type="button" class="button secondary" data-structure-download>実験をJSONで保存</button>
      </div>
    </details>`}
    ${config.records ? `<details class="panel course-details"><summary>比較結果を記録する</summary>
      <p>現在の条件と学習データの評価をこのタブに記録します。</p>
      ${config.recordObservation ? '<p>「実験メモ」の「観察した結果」に損失の揺れなどを書いておくと、一緒に記録できます。</p>' : ''}
      <button type="button" class="button secondary" data-structure-record>今の結果を記録</button>
      <p data-structure-record-status class="course-note" role="status"></p>
      <ol class="structure-records" data-structure-records></ol>
    </details>` : ''}`;
}

function mountCard(card, config) {
  const plot = new CoursePlot(card.querySelector('canvas'), 350);
  const diagram = new CompactNetworkView(card.querySelector('.comparison-network'), card.dataset.structureModel);
  const field = name => card.querySelector('[data-structure-' + name + ']');
  const fixed = config.fixedReference && card.dataset.structureModel === 'A';
  return ({ state, trainer }, initial) => {
    const { network } = state;
    const { hiddenNeurons, parameters } = modelSummary(network);
    field('layout').textContent = layoutText(network.hiddenLayers) + ' · ' + network.hiddenLayers.length +
      '層 · 隠れニューロン ' + hiddenNeurons + '個 · パラメータ ' + parameters + '個' +
      (config.showConditions && !fixed ? ' · 学習率 ' + state.training.learningRate + ' · 初期化シード ' + state.weightSeed : '');
    diagram.update(network.sizes, true);
    const { train } = plot.draw(initial ?? state, { revision: initial ? 0 : trainer.updates, points: 'train' });
    field('epoch').textContent = initial ? '0（学習前）' : trainer.epochs;
    field('accuracy').textContent = formatAccuracy(train);
    field('loss').textContent = formatLoss(train.loss);
    return parameters;
  };
}

export function comparisonActivity(root, stage, schedule, openTransfer, records) {
  return comparisonLab(root, stage, schedule, openTransfer, records, STRUCTURE_EXPERIMENTS[stage.id]);
}

export function comparisonLab(root, stage, schedule, openTransfer, records, config, readNotes) {
  root.innerHTML = comparisonMarkup(config);
  const field = name => root.querySelector('[data-structure-' + name + ']');
  const choice = name => root.querySelector('[name="' + name + '"]');
  const displays = [...root.querySelectorAll('[data-structure-model]')].map(card => mountCard(card, config));
  const error = field('error');
  const notice = field('change');
  const toggle = field('toggle');
  const curve = field('curve');
  const extend = field('extend');
  const runner = new SlicedRunner(schedule, message => {
    error.textContent = '学習を停止しました。' + message;
    error.hidden = false;
  });
  let comparison;
  let initialModels;
  let target;
  let curveKey;
  let extended;
  const extraControls = config.controls ?? [];
  const trainers = () => comparison.models.slice(config.fixedReference ? 1 : 0).map(model => model.trainer);

  function setup(reset = false) {
    runner.stop(false);
    if (reset) {
      for (const [name, value] of [['dataset', config.pattern], ['seed', SEEDS[0]], ...LABELS.map((label, index) =>
        ['model' + label, config.layouts[index].join(',')]), ...extraControls.map(({ name, value }) => [name, value])]) {
        if (choice(name)) choice(name).value = value;
      }
      choice('metric').value = 'loss';
    }
    if (choice('modelView')) choice('modelView').value = 'current';
    const pattern = choice('dataset')?.value ?? config.pattern;
    const layouts = LABELS.map((label, index) => choice('model' + label)?.value.split(',').map(Number) ?? config.layouts[index]);
    const extra = Object.fromEntries(extraControls.map(({ name }) => [name, choice(name).value]));
    for (const { name } of extraControls) choice(name).dataset.applied = extra[name];
    comparison = config.build ? config.build(pattern, extra) : structureComparison(pattern, layouts, Number(choice('seed')?.value ?? SEEDS[0]));
    initialModels = config.showInitial && comparison.models.map(({ trainer }) => trainer.initialState());
    target = Number(extra.epochs ?? config.epochs ?? EPOCH_TARGET);
    extended = false;
    curveKey = undefined;
    error.hidden = true;
    notice.hidden = reset;
    notice.textContent = '条件を変更したため、両モデルを初期状態に戻しました。';
    const { dataset, training, threshold } = comparison.common;
    const { train, test } = comparison.data;
    field('details').textContent = '学習率 ' + comparison.models.map(({ state }, index) => LABELS[index] + ' ' + state.training.learningRate).join(' ／ ') +
      ' · バッチサイズ ' + training.batchSize +
      ' · 分類しきい値 ' + threshold + ' · 学習 ' + train.length + '件、テスト ' + test.length +
      '件 · ノイズ ' + dataset.noise + ' · データシード ' + dataset.seed + ' · 分割シード ' + dataset.splitSeed +
      ' · 共通シャッフルシード ' + training.shuffleSeed + ' · 初期化シード ' +
      comparison.models.map(({ state }, index) => LABELS[index] + ' ' + state.weightSeed).join(' ／ ');
    schedule();
  }

  function start() {
    error.hidden = true;
    notice.hidden = true;
    if (choice('modelView')) choice('modelView').value = 'current';
    runner.start(new ComparisonPlan(trainers(), 'target', target), comparison.common.training.speed);
  }

  for (const name of ['dataset', 'seed', 'modelA', 'modelB']) choice(name)?.addEventListener('change', () => setup());
  for (const { name } of extraControls) {
    const input = choice(name);
    input.addEventListener('change', () => {
      if (!input.checkValidity()) {
        input.value = input.dataset.applied;
        error.textContent = '入力できる学習率は ' + input.min + '〜' + input.max + ' です。直前の設定を保持しました。';
        error.hidden = false;
        return;
      }
      if (config.exclusiveControls && (name === 'preset' || config.exclusiveControls.includes(name))) {
        extraControls.filter(control => control.name !== name && config.exclusiveControls.includes(control.name))
          .forEach(control => { choice(control.name).value = control.value; });
      }
      setup();
    });
  }
  choice('metric').addEventListener('change', schedule);
  choice('modelView')?.addEventListener('change', schedule);
  toggle.addEventListener('click', () => { if (runner.task) runner.stop(); else start(); });
  field('reset').addEventListener('click', () => {
    setup();
    notice.textContent = '同じ条件で、両モデルを学習前の状態に戻しました。';
  });
  extend?.addEventListener('click', () => { extended = true; target += config.extendBy ?? EPOCH_TARGET; start(); });
  field('align')?.addEventListener('click', () => {
    choice('seedB').value = choice('seedA').value;
    setup();
    notice.textContent = 'モデルAの初期パラメータをBに複製し、両方を学習前に戻しました。';
  });
  root.querySelectorAll('[data-structure-example]').forEach(button => button.addEventListener('click', () => {
    const { values } = config.examples[Number(button.dataset.structureExample)];
    for (const [name, value] of Object.entries(values)) choice(name).value = value;
    setup();
  }));

  const transfer = () => comparisonCourseTransfer(comparison, { stopEpoch: target, title: stage.title, points: 'train' });
  field('transfer')?.addEventListener('click', () => openTransfer(transfer()));
  field('download')?.addEventListener('click', () => downloadText('inquiry-' + stage.id + '.json', 'application/json', transfer().source));
  const recordList = field('records');

  function showRecords() {
    recordList.replaceChildren(...records.map(record => {
      const item = document.createElement('li');
      const heading = document.createElement('strong');
      heading.textContent = record.title + ' · ' + record.conditions;
      item.append(heading);
      for (const text of record.models) {
        const row = document.createElement('p');
        row.textContent = text;
        item.append(row);
      }
      if (record.observation) {
        const row = document.createElement('p');
        row.textContent = '観察した結果　' + record.observation;
        item.append(row);
      }
      return item;
    }));
  }

  if (recordList) {
    showRecords();
    field('record').addEventListener('click', () => {
      const { dataset, training } = comparison.common;
      records.push({
        title: stage.title,
        observation: config.recordObservation ? readNotes()?.observation?.trim() : undefined,
        conditions: DISTRIBUTIONS[dataset.pattern] + '（' + dataset.count + '件） · ReLU · 学習率 ' + training.learningRate +
          ' · バッチ ' + training.batchSize + ' · データ/分割/シャッフル ' + dataset.seed + '/' + dataset.splitSeed + '/' + training.shuffleSeed,
        models: comparison.models.map(({ state, trainer }, index) => {
          const { train } = trainer.measure();
          return 'モデル' + LABELS[index] + ' ' + layoutText(state.network.hiddenLayers) + ' · ' +
            modelSummary(state.network).parameters + 'パラメータ · 初期化シード ' + state.weightSeed + ' · 学習率 ' + state.training.learningRate + ' · ' +
            trainer.epochs + 'エポック（' + trainer.updates + '更新） · 正解率 ' + formatAccuracy(train) +
            ' · 損失 ' + formatLoss(train.loss);
        }),
      });
      showRecords();
      field('record-status').textContent = records.length + '件の比較を記録しました。';
    });
  }

  setup(true);
  return {
    reset: () => setup(true),
    pause: () => runner.stop(false),
    render() {
      const showInitial = choice('modelView')?.value === 'initial';
      const counts = comparison.models.map((model, index) => displays[index](model, showInitial ? initialModels[index] : undefined));
      const difference = field('difference');
      if (difference) difference.textContent = 'パラメータ数の差（B − A） ' + (counts[1] - counts[0]) + '個';
      const complete = trainers().every(trainer => trainer.epochs >= target);
      const started = trainers().some(trainer => trainer.updates > 0);
      toggle.disabled = complete;
      const subject = config.fixedReference ? 'モデルBの' : '両方の';
      toggle.textContent = runner.task ? '一時停止' : complete ? '学習完了' : subject + (started ? '学習を再開' : '学習を開始');
      if (extend) extend.hidden = !complete || extended;
      const { dataset } = comparison.common;
      field('conditions').textContent = DISTRIBUTIONS[dataset.pattern] + ' ' + dataset.count + '件 · ReLU · ' + target + 'エポックで停止';
      const metric = choice('metric').value;
      const histories = comparison.models.map(({ trainer }) => trainer.history);
      const key = [metric, curve.clientWidth, ...histories.map(history => history.length)].join(':');
      if (key !== curveKey) {
        curveKey = key;
        const series = [
          { key: 'train', history: histories[0], stroke: '#235eaa', dash: [] },
          { key: 'train', history: histories[1], stroke: '#aa4b26', dash: [5, 3] },
        ];
        drawLearningCurve(curve, histories[1], metric, config.fixedReference ? series.slice(1) : series);
      }
    },
  };
}
