import { ComparisonPlan } from '../../core/comparison.js';
import { Trainer } from '../../core/trainer.js';
import { accuracyText, classLegend, CoursePlot, formatLoss } from '../../course/course-view.js';
import { SlicedRunner } from '../../ui/sliced-runner.js';
import { CompactNetworkView } from '../../visualization/compact-network-view.js';
import { drawLearningCurve } from '../../visualization/learning-curve.js';
import { numberText } from './descent-plot.js';
import { LEARNING_EPOCHS, observationState, representationComparison } from './scenarios.js';

const score = ({ correct, count }) => accuracyText(correct, count) + '（' + correct + ' / ' + count + '件）';
const networkLabel = (layer, count) => layer === count - 1 ? '出力' : '隠れ ' + (layer + 1);
const diagramMarkup = '<div class="comparison-network course-network" data-learning-network></div>';

export function manualReferenceActivity(root, _stage, schedule) {
  const { models } = representationComparison();
  root.innerHTML = `
    <div class="course-pair">
      <article class="panel course-chart">
        <h3>同心円型の分類領域</h3>
        <canvas data-reference-map role="img" aria-label="同心円型の学習データと分類領域"></canvas>
        ${classLegend}
      </article>
      <article class="panel course-controls">
        <label class="inline-field">表示するモデル <select data-reference-choice>
          <option value="0">手動で設定したモデル</option><option value="1">乱数で初期化したモデル</option>
        </select></label>
        ${diagramMarkup}
        <p data-reference-metrics class="structure-difference"></p>
        <details class="structure-details"><summary>重みとバイアス</summary>
          <table class="metrics-table compact"><thead><tr><th scope="col">ニューロン</th>
            <th scope="col">重み</th><th scope="col">バイアス</th></tr></thead><tbody data-reference-parameters></tbody></table>
        </details>
      </article>
    </div>`;
  const find = selector => root.querySelector(selector);
  const select = find('[data-reference-choice]');
  const plot = new CoursePlot(find('[data-reference-map]'));
  const diagram = new CompactNetworkView(find('[data-learning-network]'), '');
  select.addEventListener('change', schedule);
  return {
    reset() { select.value = '0'; schedule(); },
    render() {
      const { state } = models[Number(select.value)];
      diagram.update(state.network.sizes, true);
      const { train } = plot.draw(state, { points: 'train' });
      find('[data-reference-metrics]').textContent = '学習データの正解率 ' + score(train) + ' · 損失 ' + formatLoss(train.loss);
      const parameters = state.network.getParameters();
      find('[data-reference-parameters]').innerHTML = parameters.flatMap((neurons, layer) =>
        neurons.map(({ weights, bias }, index) => '<tr><th scope="row">' + networkLabel(layer, parameters.length) +
          '・' + (index + 1) + '</th><td>' + weights.map(numberText).join(' ／ ') + '</td><td>' + numberText(bias) + '</td></tr>')).join('');
    },
  };
}

export function trackedPlan(trainer, action, target, onUpdate) {
  const plan = new ComparisonPlan([trainer], action, target);
  return {
    get active() { return plan.active; },
    step() {
      if (!plan.active) return;
      const before = trainer.state.network.getParameters();
      plan.step();
      onUpdate({ before, after: trainer.state.network.getParameters() });
    },
  };
}

export function observeNetworkActivity(root, _stage, schedule) {
  const state = observationState();
  const trainer = new Trainer(state);
  const initial = trainer.initialState();
  const options = state.network.getParameters().flatMap((neurons, layer, layers) =>
    neurons.flatMap(({ weights }, neuron) => [...weights, null].map((_, index) => {
      const source = index === weights.length ? 'バイアス' : layer === 0 ? 'x' + (index + 1) + 'の重み' : '隠れ' + (index + 1) + 'からの重み';
      return '<option value="' + [layer, neuron, index].join(',') + '">' +
        networkLabel(layer, layers.length) + '・' + (neuron + 1) + 'の' + source + '</option>';
    }))).join('');
  root.innerHTML = `
    <div class="panel structure-settings">
      <div class="course-action-row">
        <button type="button" class="button primary" data-observe-update>1回更新</button>
        <button type="button" class="button secondary" data-observe-epoch>1エポック学習</button>
        <button type="button" class="button secondary" data-observe-auto>連続学習を開始</button>
        <output data-observe-progress></output>
      </div>
      <p class="error" role="alert" data-observe-error hidden></p>
    </div>
    <div class="course-pair">
      <article class="panel course-chart">
        <label class="inline-field">分類図 <select data-observe-view><option value="current">現在</option><option value="initial">学習前</option></select></label>
        <canvas data-observe-map role="img" aria-label="学習結果と直線分離型の学習データ"></canvas>
        ${classLegend}
      </article>
      <article class="panel course-controls">
        ${diagramMarkup}
        <table class="metrics-table compact"><thead><tr><th scope="col">学習データ</th><th scope="col">学習前</th><th scope="col">現在</th></tr></thead>
          <tbody><tr><th scope="row">正解率</th><td data-observe-initial-accuracy></td><td data-observe-accuracy></td></tr>
          <tr><th scope="row">損失</th><td data-observe-initial-loss></td><td data-observe-loss></td></tr></tbody></table>
        <label class="inline-field">注目するパラメータ <select data-observe-parameter>${options}</select></label>
        <p class="structure-difference" data-observe-values></p>
        <p class="course-note">変化量は、直前の1ミニバッチ更新の前後の差です。</p>
      </article>
    </div>
    <figure class="panel course-curve">
      <figcaption>学習データの損失（エポック終了時）</figcaption>
      <canvas data-observe-curve role="img" aria-label="エポックごとの損失の推移"></canvas>
    </figure>`;
  const field = name => root.querySelector('[data-observe-' + name + ']');
  const map = new CoursePlot(field('map'), 350);
  const diagram = new CompactNetworkView(root.querySelector('[data-learning-network]'), '');
  const graph = field('curve');
  const error = field('error');
  const { train: baseline } = trainer.measure();
  field('initial-accuracy').textContent = score(baseline);
  field('initial-loss').textContent = formatLoss(baseline.loss);
  const runner = new SlicedRunner(schedule, message => {
    error.textContent = '学習を停止しました。' + message;
    error.hidden = false;
  });
  let last;
  let graphKey;
  let currentMetric = baseline;
  let measuredAt = 0;
  const start = action => {
    error.hidden = true;
    const plan = trackedPlan(trainer, action, LEARNING_EPOCHS, update => { last = update; });
    runner.start(plan, action === 'target' ? 160 : 0);
  };
  field('update').addEventListener('click', () => start('update'));
  field('epoch').addEventListener('click', () => start('epoch'));
  field('auto').addEventListener('click', () => { if (runner.task) runner.stop(); else start('target'); });
  field('view').addEventListener('change', schedule);
  field('parameter').addEventListener('change', schedule);

  return {
    reset() {
      runner.stop(false);
      trainer.reset();
      last = undefined;
      graphKey = undefined;
      measuredAt = 0;
      currentMetric = baseline;
      field('view').value = 'current';
      field('parameter').selectedIndex = 0;
      error.hidden = true;
      schedule();
    },
    pause: () => runner.stop(false),
    render() {
      diagram.update(state.network.sizes, true);
      const showInitial = field('view').value === 'initial';
      const { train } = map.draw(showInitial ? initial : state, { revision: showInitial ? 0 : trainer.updates, points: 'train' });
      if (measuredAt !== trainer.updates) {
        currentMetric = showInitial ? trainer.measure().train : train;
        measuredAt = trainer.updates;
      }
      field('accuracy').textContent = score(currentMetric);
      field('loss').textContent = formatLoss(currentMetric.loss);
      const [layer, neuron, index] = field('parameter').value.split(',').map(Number);
      const get = value => value.weights[index] ?? value.bias;
      const current = get(last ? last.after[layer][neuron] : state.network.getNeuron(layer + 1, neuron));
      const before = last && get(last.before[layer][neuron]);
      field('values').textContent = last ? '直前 ' + numberText(before) + ' → 現在 ' + numberText(current) +
        '（変化量 ' + numberText(current - before) + '）' : '現在 ' + numberText(current) + '（更新前）';
      field('progress').textContent = trainer.updates + '更新 · ' + trainer.epochs + ' / ' + LEARNING_EPOCHS + 'エポック';
      const complete = trainer.epochs >= LEARNING_EPOCHS;
      field('update').disabled = field('epoch').disabled = Boolean(runner.task) || complete;
      field('auto').disabled = complete;
      field('auto').textContent = runner.task ? '一時停止' : complete ? '学習完了' : trainer.updates ? '連続学習を再開' : '連続学習を開始';
      const key = trainer.history.length + ':' + graph.clientWidth;
      if (key !== graphKey) {
        graphKey = key;
        drawLearningCurve(graph, trainer.history, 'loss', [{ history: trainer.history, key: 'train', stroke: '#235eaa', dash: [] }]);
      }
    },
  };
}
