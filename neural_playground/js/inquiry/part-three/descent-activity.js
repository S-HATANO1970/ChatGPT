import { SlicedRunner } from '../../ui/sliced-runner.js';
import { rangeMarkup, syncRange } from '../design-activity.js';
import { DESCENT_STAGES, descentStep, MAX_DEMO_UPDATES, predictionRows, QUADRATIC } from './descent-model.js';
import { drawDescent, numberText } from './descent-plot.js';

const rates = [0.01, 0.05, 0.15, 0.25];
const label = index => ['A', 'B'][index];
const options = rates.map(rate => '<option>' + rate + '</option>').join('');
const rateControl = (text, index) => `<label class="inline-field">${text} <select data-descent-rate="${index}">${options}</select></label>`;

function markup(config) {
  const { manual, starts, chooseRate, sharedRate, initial } = config;
  const pair = initial.length === 2;
  return `
    <div class="panel inquiry-controls descent-controls">
      ${manual ? rangeMarkup({ label: '重み w', min: -2, max: 6, step: 0.1 }, 0) :
        `${starts ? initial.map((_, index) => rangeMarkup({
          label: '初期の重み' + (pair ? label(index) : ''), min: starts[0], max: starts[1], step: starts[2],
        }, index)).join('') : ''}
        ${chooseRate ? initial.map((_, index) => rateControl('学習率' + label(index), index)).join('') : ''}
        ${sharedRate ? rateControl('共通の学習率', 0) : ''}
        <div class="course-action-row">
          <button type="button" class="button primary" data-descent-once>${pair ? '両方を' : ''}1回更新</button>
          <button type="button" class="button secondary" data-descent-auto>自動更新を開始</button>
          ${!chooseRate && !sharedRate ? '<span>学習率 0.05（固定）</span>' : ''}
        </div>`}
      <p class="error" role="status" data-descent-status hidden></p>
    </div>
    <div class="${pair ? 'course-pair' : 'descent-single'}">
      ${initial.map((_, index) => `<figure class="panel course-chart">
        <figcaption>${pair ? '条件' + label(index) + 'の損失と重み' : '損失と重み'}</figcaption>
        <canvas class="descent-curve" data-descent-graph="${index}" role="img" aria-label="重みと損失。曲線は実験の損失関数です。"></canvas>
        <p data-descent-values="${index}" class="structure-difference"></p>
        <p data-descent-range="${index}" class="error" hidden></p>
        ${manual ? '' : `<p data-descent-step="${index}" class="course-note"></p>
          <details class="descent-history"><summary>更新履歴（直近5回）</summary>
            <ol data-descent-history="${index}"></ol>
          </details>`}
      </figure>`).join('')}
    </div>
    ${manual ? `<div class="panel structure-count-table"><table class="metrics-table">
      <caption>予測値 = 重み × 入力</caption><thead><tr><th scope="col">入力</th><th scope="col">正解</th><th scope="col">現在の予測</th><th scope="col">予測 − 正解</th></tr></thead>
      <tbody data-descent-predictions></tbody></table></div>` : ''}
    <details class="panel course-details"><summary>使っている式と図の見方</summary>
      <p>${config.surface === QUADRATIC ? '平均二乗誤差 L(w) = (14 ÷ 3) × (w − 2)²。勾配 = (28 ÷ 3) × (w − 2)。この数値予測は分類モデルとは別の例です。' :
        '教材用の損失 L(w) = (w² − 1)² ＋ 0.3w ＋ 1。勾配 = 4w(w² − 1) ＋ 0.3。実際のネットワークの損失空間とは異なる例です。'}</p>
      ${manual ? '' : '<p>新しい重み = 現在の重み − 学習率 × 勾配。破線は現在位置での接線、横の線は次の更新方向を示します。薄い点は過去の位置です。</p>'}
    </details>`;
}

export function descentActivity(root, stage, schedule) {
  const config = DESCENT_STAGES[stage.id];
  const { surface, initial, manual, sharedRate } = config;
  root.innerHTML = markup(config);
  const find = (field, index) => root.querySelector(index === undefined ? '[data-descent-' + field + ']' : '[data-descent-' + field + '="' + index + '"]');
  const status = find('status');
  const auto = find('auto');
  const once = find('once');
  const sliders = [...root.querySelectorAll('[data-inquiry-slider]')];
  const selectedRates = [...root.querySelectorAll('[data-descent-rate]')];
  let histories, starts, learningRates, problem;
  const runner = new SlicedRunner(schedule, message => { problem = message; });

  function newRun() {
    runner.stop(false);
    histories = starts.map(weight => [weight]);
    problem = '';
    schedule();
  }

  function reset() {
    starts = [...initial];
    learningRates = [...config.rates];
    sliders.forEach((slider, index) => syncRange(slider, starts[index]));
    selectedRates.forEach((control, index) => { control.value = learningRates[index]; });
    newRun();
  }

  const canStep = () => !problem && histories[0].length <= MAX_DEMO_UPDATES;
  function step() {
    const next = histories.map((history, index) => descentStep(surface, history.at(-1), learningRates[index]));
    next.forEach(({ next }, index) => histories[index].push(next));
  }

  sliders.forEach((input, index) => input.addEventListener('input', () => {
    starts[index] = input.valueAsNumber;
    syncRange(input, starts[index]);
    newRun();
  }));
  selectedRates.forEach((input, index) => input.addEventListener('change', () => {
    if (sharedRate) learningRates.fill(Number(input.value));
    else learningRates[index] = Number(input.value);
    newRun();
  }));
  once?.addEventListener('click', () => {
    if (!canStep()) return;
    try { step(); } catch (error) { problem = error.message; }
    schedule();
  });
  auto?.addEventListener('click', () => {
    if (runner.task) runner.stop();
    else if (canStep()) runner.start({ get active() { return canStep(); }, step }, 4);
  });
  reset();

  return {
    reset,
    pause: () => runner.stop(false),
    render() {
      histories.forEach((history, index) => {
        const weight = history.at(-1), loss = surface.loss(weight);
        drawDescent(find('graph', index), surface, history, learningRates[index], index, !manual);
        const outside = weight < surface.xRange[0] || weight > surface.xRange[1] || loss > surface.yMaximum;
        const current = find('values', index);
        current.textContent = '重み ' + numberText(weight) + ' · 損失 ' + numberText(loss) +
          (manual ? '' : ' · 勾配 ' + numberText(surface.gradient(weight)) + ' · ' + (history.length - 1) + '更新');
        find('range', index).hidden = !outside;
        find('range', index).textContent = outside ? '現在の点は共通のグラフ範囲外です。実際の数値は上に表示しています。' : '';
        if (manual) return;
        const previous = history.at(-2);
        const currentStep = find('step', index);
        if (previous !== undefined) {
          const last = descentStep(surface, previous, learningRates[index]);
          currentStep.textContent = numberText(last.weight) + ' − ' + numberText(learningRates[index]) + ' × (' +
            numberText(last.gradient) + ') = ' + numberText(last.next) + '（更新量 ' + numberText(last.delta) +
            '）。損失 ' + numberText(last.loss) + ' → ' + numberText(last.nextLoss) + '。';
        } else currentStep.textContent = '現在の勾配が負なら右、正なら左に進みます。';
        const list = find('history', index);
        list.replaceChildren(...history.slice(-5).map((weight, offset, tail) => {
          const row = document.createElement('li');
          row.textContent = (history.length - tail.length + offset) + '更新 · 重み ' + numberText(weight) + ' · 損失 ' + numberText(surface.loss(weight));
          return row;
        }));
      });
      if (manual) {
        find('predictions').innerHTML = predictionRows(histories[0][0]).map(({ input, expected, predicted, error }) =>
          '<tr><th scope="row">' + input + '</th><td>' + expected + '</td><td>' + numberText(predicted) + '</td><td>' + numberText(error) + '</td></tr>').join('');
        return;
      }
      const message = problem || (canStep() ? '' : MAX_DEMO_UPDATES + '更新で停止しました。');
      status.textContent = message;
      status.hidden = !message;
      once.disabled = Boolean(runner.task) || !canStep();
      auto.disabled = !canStep();
      auto.textContent = runner.task ? '一時停止' : '自動更新を' + (histories[0].length > 1 ? '再開' : '開始');
    },
  };
}
