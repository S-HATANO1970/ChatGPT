import { ComparisonPlan, modelSummary } from '../core/comparison.js';
import { createExperiment } from '../core/experiment-state.js';
import { Trainer } from '../core/trainer.js';
import { SlicedRunner } from '../ui/sliced-runner.js';
import { CompactNetworkView } from '../visualization/compact-network-view.js';
import { drawLearningCurve } from '../visualization/learning-curve.js';
import { accuracyText, classLegend, CoursePlot, formatLoss } from './course-view.js';
import { courseComparison, LEARNING_DEMO } from './scenarios.js';
import { comparisonCourseTransfer, singleCourseTransfer } from './course-transfer.js';

function makeRunner(root, schedule) {
  return new SlicedRunner(schedule, message => {
    const status = root.querySelector('[data-learning-status]');
    status.hidden = false;
    status.textContent = '学習を停止しました。' + message;
  });
}

function bindTraining(button, trainers, epochs, runner, speed) {
  button.addEventListener('click', () => {
    if (runner.task) runner.stop();
    else if (trainers.some(trainer => trainer.epochs < epochs)) {
      runner.start(new ComparisonPlan(trainers, 'target', epochs), speed);
    }
  });
}

function showTrainingButton(button, trainers, epochs, runner, plural = false) {
  const complete = trainers.every(trainer => trainer.epochs >= epochs);
  button.disabled = complete;
  const qualifier = plural ? '両方の' : '';
  button.textContent = complete ? '学習完了' : runner.task ? '一時停止' :
    trainers.some(trainer => trainer.updates > 0) ? qualifier + '学習を再開' : qualifier + '学習を開始';
}

export function trainingActivity(root, _theme, schedule) {
  const { conditions, epochs, weight } = LEARNING_DEMO;
  const state = createExperiment(conditions);
  const trainer = new Trainer(state);
  const initial = trainer.initialState();
  root.innerHTML = `
    <div class="course-side-by-side">
      <div class="panel course-chart">
        <canvas data-training-map role="img" aria-label="学習前または現在の分類境界とデータ"></canvas>
        ${classLegend}
      </div>
      <div class="panel course-controls">
        <div class="course-action-row">
          <button type="button" class="button primary" data-training-toggle>学習を開始</button>
          <label class="inline-field">分類図<select data-training-view>
            <option value="current">現在</option><option value="initial">学習前</option>
          </select></label>
        </div>
        <p class="course-note"><output data-training-epochs>0</output> / ${epochs} エポック · 1エポックは学習データを一巡することです。</p>
        <div class="comparison-network course-network" data-training-network></div>
        <table class="metrics-table compact course-progress-table">
          <thead><tr><th scope="col">見るもの</th><th scope="col">学習前</th><th scope="col">現在</th></tr></thead>
          <tbody><tr><th scope="row">正解率</th><td data-initial-accuracy></td><td data-live-accuracy></td></tr>
          <tr><th scope="row">損失</th><td data-initial-loss></td><td data-live-loss></td></tr>
          <tr><th scope="row">重みの例</th><td data-initial-weight></td><td data-live-weight></td></tr></tbody>
        </table>
        <p class="course-note">損失は、モデルの予測が正解とどの程度食い違うかを表す数です。学習では小さくなる方向へ重みやバイアスを調整します。</p>
        <p class="course-note">重みの例は、横の入力から中央の最初のニューロンへつながる線の値です。</p>
        <p data-learning-status class="error" role="status" hidden></p>
      </div>
    </div>
    <figure class="panel course-curve"><figcaption>学習データの損失の推移</figcaption>
      <canvas data-training-curve role="img" aria-label="エポックごとの学習データの損失"></canvas>
    </figure>`;
  const $ = selector => root.querySelector(selector);
  const plot = new CoursePlot($('[data-training-map]'));
  const graph = $('[data-training-curve]');
  const diagram = new CompactNetworkView($('[data-training-network]'), '');
  const button = $('[data-training-toggle]');
  const selection = $('[data-training-view]');
  const runner = makeRunner(root, schedule);
  bindTraining(button, [trainer], epochs, runner, conditions.training.speed);
  selection.addEventListener('change', schedule);
  const initialMetrics = trainer.history[0].train;
  $('[data-initial-accuracy]').textContent = accuracyText(initialMetrics.correct, initialMetrics.count);
  $('[data-initial-loss]').textContent = formatLoss(initialMetrics.loss);
  const exampleWeight = network => network.getNeuron(weight.layer, weight.neuron).weights[weight.input].toFixed(3);
  $('[data-initial-weight]').textContent = exampleWeight(initial.network);
  let graphKey;
  return {
    handoff: () => singleCourseTransfer(state, trainer),
    render() {
      const before = selection.value === 'initial';
      const drawn = plot.draw(before ? initial : state, { revision: before ? 0 : trainer.updates, points: 'train' });
      const { train } = before ? trainer.measure() : drawn;
      diagram.update(state.network.sizes, true);
      $('[data-training-epochs]').value = trainer.epochs;
      $('[data-live-accuracy]').textContent = accuracyText(train.correct, train.count);
      $('[data-live-loss]').textContent = formatLoss(train.loss);
      $('[data-live-weight]').textContent = exampleWeight(state.network);
      showTrainingButton(button, [trainer], epochs, runner);
      const key = trainer.history.length + ':' + graph.clientWidth;
      if (graphKey !== key) {
        graphKey = key;
        drawLearningCurve(graph, trainer.history, 'loss', [
          { key: 'train', history: trainer.history, stroke: '#235eaa', dash: [] },
        ]);
      }
    },
    dispose: () => runner.stop(false),
  };
}

function pairCards(enabled) {
  return `<div class="course-pair">${['A', 'B'].map(label => `
    <article class="panel course-chart" data-course-model="${label}">
      <div class="course-card-heading"><h3>モデル${label}</h3><p data-course-model-description></p></div>
      ${enabled ? '<div class="comparison-network course-network"></div>' : ''}
      <canvas role="img" aria-label="モデル${label}の分類境界とデータ"></canvas>
      <div class="course-card-result" data-course-model-metric></div>
    </article>`).join('')}</div>`;
}

function pairPlots(root) {
  const cards = [...root.querySelectorAll('[data-course-model]')];
  return cards.map(card => ({
    plot: new CoursePlot(card.querySelector('canvas'), 310),
    description: card.querySelector('[data-course-model-description]'),
    metric: card.querySelector('[data-course-model-metric]'),
    diagram: card.querySelector('.course-network') &&
      new CompactNetworkView(card.querySelector('.course-network'), card.dataset.courseModel),
  }));
}

export function depthActivity(root, theme, schedule) {
  const { comparison, stopEpoch } = courseComparison(theme.preset, theme.id, theme.title);
  const { models } = comparison;
  const trainers = models.map(model => model.trainer);
  root.innerHTML = `
    <div class="course-action-row">
      <button type="button" class="button primary" data-depth-toggle>両方の学習を開始</button>
      <span><output data-depth-epoch>0</output> / ${stopEpoch} エポック</span>
    </div>
    <p class="course-note">両モデルに同じ順序で学習データを入力します。表示する正解率は、散布図の全データに対する割合です。</p>
    <p data-learning-status class="error" role="status" hidden></p>
    ${pairCards(true)}
    ${classLegend}`;
  const plots = pairPlots(root);
  const button = root.querySelector('[data-depth-toggle]');
  const runner = makeRunner(root, schedule);
  bindTraining(button, trainers, stopEpoch, runner, 200);
  for (const [index, { state }] of models.entries()) {
    const { network } = state;
    const summary = modelSummary(network);
    const layers = network.hiddenLayers;
    const layout = layers.length === 1 ? '1層に' + layers[0] + '個' :
      layers.length + '層に' + layers.join('・') + '個';
    plots[index].description.textContent = layout + ' · 計' + summary.hiddenNeurons +
      '個 · 重みとバイアス ' + summary.parameters + '個';
  }
  return {
    handoff: () => comparisonCourseTransfer(comparison, { stopEpoch, title: theme.title }),
    render() {
      for (const [index, { state, trainer }] of models.entries()) {
        const { plot, diagram, metric } = plots[index];
        diagram.update(state.network.sizes, true);
        const { train, test } = plot.draw(state, { revision: trainer.updates });
        const correct = train.correct + test.correct;
        const count = train.count + test.count;
        metric.textContent = '全データの正解率 ' + accuracyText(correct, count) + '（' + correct + ' / ' + count + ' 件）';
      }
      root.querySelector('[data-depth-epoch]').value = Math.min(...trainers.map(trainer => trainer.epochs));
      showTrainingButton(button, trainers, stopEpoch, runner, true);
    },
    dispose: () => runner.stop(false),
  };
}

export function evaluationActivity(root, theme, schedule, revealTakeaway) {
  const { comparison, stopEpoch } = courseComparison(theme.preset, theme.id, theme.title);
  const { models } = comparison;
  const trainers = models.map(model => model.trainer);
  root.innerHTML = `
    <p class="panel course-loading" data-learning-status role="status">固定した条件でモデルA・Bを学習しています。</p>
    <button type="button" class="button secondary" data-evaluation-resume hidden>学習を再開して結果を見る</button>
    <div data-evaluation-results hidden>
      <div class="course-action-row">
        <label class="inline-field">図に表示する点<select data-evaluation-points>
          <option value="train">学習データ（塗りつぶし）</option>
          <option value="test">テストデータ（輪郭のみ）</option>
          <option value="all">両方</option>
        </select></label>
        <span>${stopEpoch}エポック終了時</span>
      </div>
      ${pairCards(false)}
      ${classLegend}
      <div class="course-legend"><span>学習用の点は塗りつぶし</span><span>テスト用の点は輪郭のみ</span></div>
      <figure class="panel course-curve">
        <figcaption>モデルBの損失の推移</figcaption>
        <div class="course-legend"><span><i class="line-key course-series-train"></i>学習データ</span>
          <span><i class="line-key course-series-test"></i>テストデータ</span></div>
        <canvas role="img" data-evaluation-curve aria-label="モデルBの学習データとテストデータの損失"></canvas>
        <p class="course-note" data-evaluation-loss></p>
      </figure>
    </div>`;
  const button = root.querySelector('[data-evaluation-points]');
  const result = root.querySelector('[data-evaluation-results]');
  const status = root.querySelector('[data-learning-status]');
  const graph = root.querySelector('[data-evaluation-curve]');
  const resume = root.querySelector('[data-evaluation-resume]');
  const plots = pairPlots(root);
  plots[0].description.textContent = '小さい構成 · 隠れ層のニューロン2個';
  plots[1].description.textContent = '大きい構成 · 隠れ層のニューロン24個';
  for (const plot of plots) {
    plot.metric.innerHTML = '<span data-train-result></span><span data-test-result></span>';
  }
  const runner = makeRunner(root, schedule);
  button.addEventListener('change', schedule);
  const start = () => {
    status.textContent = '固定した条件でモデルA・Bを学習しています。';
    runner.start(new ComparisonPlan(trainers, 'target', stopEpoch));
  };
  start();
  resume.addEventListener('click', start);
  const complete = () => trainers.every(trainer => trainer.epochs === stopEpoch);
  let graphWidth;
  return {
    get canTransfer() { return complete(); },
    handoff: () => comparisonCourseTransfer(comparison, { stopEpoch, title: theme.title, points: button.value }),
    render() {
      const loaded = complete();
      resume.hidden = loaded || Boolean(runner.task);
      if (!loaded) {
        if (resume.hidden === false && !status.textContent.startsWith('学習を停止しました。')) {
          status.textContent = '学習を一時停止しました。';
        }
        return;
      }
      status.hidden = true;
      result.hidden = false;
      revealTakeaway();
      for (const [index, { state, trainer }] of models.entries()) {
        const { plot, metric } = plots[index];
        const { train, test } = plot.draw(state, { revision: trainer.updates, points: button.value, distinguishTest: true });
        metric.querySelector('[data-train-result]').textContent = '学習データ ' +
          accuracyText(train.correct, train.count) + '（' + train.correct + ' / ' + train.count + ' 件）';
        metric.querySelector('[data-test-result]').textContent = 'テストデータ ' +
          accuracyText(test.correct, test.count) + '（' + test.correct + ' / ' + test.count + ' 件）';
      }
      if (graphWidth !== graph.clientWidth) {
        graphWidth = graph.clientWidth;
        const history = trainers[1].history;
        drawLearningCurve(graph, history, 'loss', [
          { key: 'train', history, stroke: '#235eaa', dash: [] },
          { key: 'test', history, stroke: '#be5425', dash: [5, 3] },
        ]);
        const before = history[75];
        const end = history.at(-1);
        root.querySelector('[data-evaluation-loss]').textContent =
          '75 → ' + end.epoch + 'エポックで、学習損失 ' + formatLoss(before.train.loss) + ' → ' + formatLoss(end.train.loss) +
          '、テスト損失 ' + formatLoss(before.test.loss) + ' → ' + formatLoss(end.test.loss) + '。';
      }
    },
    dispose: () => runner.stop(false),
  };
}
