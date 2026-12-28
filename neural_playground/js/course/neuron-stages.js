import { CompactNetworkView } from '../visualization/compact-network-view.js';
import { sampleFields } from '../visualization/fields.js';
import { accuracyText, classLegend, CoursePlot } from './course-view.js';
import { activationGraph, bindSumControls, conversionOptions, markSummedNeurons, paintValues, updateActivationGraph, valueLegend } from './neuron-visuals.js';
import {
  DIRECTIONS, DIRECTION_LABELS, directionalModel, LINEAR_PROFILE_COUNT, linearWidthModel, START_CUTOFF, setSumSelection, sumHiddenFields, sumModel,
  WEIGHTED_LINE_START, weightedLineModel,
} from './scenarios.js';

function selectFrom(root) {
  return selector => root.querySelector(selector);
}

function showAccuracy(node, { correct, count }) {
  node.value = accuracyText(correct, count) + '（' + correct + ' / ' + count + ' 件）';
}

function signed(value, suffix = '') {
  return (value < 0 ? ' − ' : ' ＋ ') + Math.abs(value).toFixed(1) + suffix;
}

const weightDiagram = `
  <svg class="neuron-weight-diagram" viewBox="0 0 330 100" role="img">
    <path d="M37 27L286 50 M37 76L286 50"/>
    <circle cx="37" cy="27" r="5"/><circle cx="37" cy="76" r="5"/><circle cx="286" cy="50" r="6" class="weight-output-node"/>
    <text x="23" y="30" text-anchor="end">x1</text><text x="23" y="79" text-anchor="end">x2</text>
    <text x="144" y="26" text-anchor="middle" data-weight-edge="0"></text>
    <text x="144" y="81" text-anchor="middle" data-weight-edge="1"></text>
    <text x="286" y="32" text-anchor="middle">出力</text>
    <text x="286" y="74" text-anchor="middle" data-weight-edge="2"></text>
  </svg>`;

export function weightedLineActivity(root, schedule) {
  const state = weightedLineModel();
  const { weights: [first, second], bias } = WEIGHTED_LINE_START;
  root.innerHTML = `
    <div class="course-side-by-side">
      <figure class="panel course-chart"><figcaption><strong>分類結果</strong><output data-weight-accuracy></output></figcaption>
        <canvas role="img" aria-label="重みとバイアスで決まる分類境界と散布図"></canvas>${classLegend}</figure>
      <div class="panel course-controls">
        ${weightDiagram}
        <output class="neuron-formula" data-weight-formula></output>
        <p class="course-note">zは重み付きの合計です。zが0になる位置が分類境界です。</p>
        ${[['x1の重み', first], ['x2の重み', second], ['バイアス（最後に足す数）', bias]].map(([label, value], index) =>
          `<label class="course-slider">${label}<output data-weight-value="${index}"></output>
            <input type="range" data-weight-slider="${index}" min="-3" max="3" step="0.1" value="${value}"></label>`).join('')}
        <p class="course-note">片方の重み、次にバイアスだけを動かすと、直線はどう変わりますか？ そのあと正解率を高めてみましょう。</p>
        <p class="course-note" data-flat-line hidden>両方の重みが0なので、すべての位置で同じクラスを予測します。</p>
      </div>
    </div>`;
  const $ = selectFrom(root);
  const plot = new CoursePlot($('canvas'));
  const sliders = [...root.querySelectorAll('[data-weight-slider]')];
  let revision = 0;
  const update = () => {
    const [first, second, bias] = sliders.map(slider => slider.valueAsNumber);
    state.network.setParameters([[{ weights: [first, second], bias }]]);
    revision++;
    schedule();
  };
  sliders.forEach(slider => slider.addEventListener('input', update));
  return {
    render() {
      const { weights: [first, second], bias } = state.network.getNeuron(1, 0);
      $('[data-weight-formula]').value = 'z = ' + first.toFixed(1) + ' × x1' + signed(second, ' × x2') + signed(bias);
      const labels = ['重み ' + first.toFixed(1), '重み ' + second.toFixed(1), 'b = ' + bias.toFixed(1)];
      for (const [index, value] of [first, second, bias].entries()) {
        $('[data-weight-value="' + index + '"]').value = value.toFixed(1);
        $('[data-weight-edge="' + index + '"]').textContent = labels[index];
      }
      $('svg').setAttribute('aria-label', '入力2個、出力1個。x1の' + labels[0] + '、x2の' + labels[1] + '、バイアス' + bias + '。');
      $('[data-flat-line]').hidden = first !== 0 || second !== 0;
      showAccuracy($('[data-weight-accuracy]'), plot.draw(state, { revision }).train);
    },
  };
}

export function linearWidthActivity(root, schedule) {
  root.innerHTML = `
    <div class="course-side-by-side">
      <figure class="panel course-chart"><figcaption><strong>同心円型データ</strong><output data-width-accuracy></output></figcaption>
        <canvas role="img" aria-label="計算結果をそのまま渡すモデルの分類領域"></canvas>${classLegend}</figure>
      <div class="panel course-controls">
        <div class="course-action-row">
          <label class="inline-field">隠れ層のニューロン数<select data-hidden-width>
            ${[1, 2, 3, 5].map(count => '<option value="' + count + '">' + count + '個</option>').join('')}
          </select></label>
          <button type="button" class="button secondary" data-linear-other>重みを変えてみる</button>
        </div>
        <div class="comparison-network course-network" data-width-net></div>
        <p class="course-note">途中のニューロンは計算結果をそのまま次へ渡します。数や重みを変えて、境界の形を見てください。</p>
        <p class="course-note" data-profile></p>
      </div>
    </div>`;
  const $ = selectFrom(root);
  const width = $('[data-hidden-width]');
  const diagram = new CompactNetworkView($('[data-width-net]'), '');
  const plot = new CoursePlot($('canvas'));
  let profile = 0;
  let state = linearWidthModel(Number(width.value), profile);
  function update() {
    state = linearWidthModel(Number(width.value), profile);
    schedule();
  }
  width.addEventListener('change', update);
  $('[data-linear-other]').addEventListener('click', () => {
    profile = (profile + 1) % LINEAR_PROFILE_COUNT;
    update();
  });
  return {
    render() {
      diagram.update(state.network.sizes, true);
      $('[data-profile]').textContent = '重みの組み合わせ ' + (profile + 1) + ' / ' + LINEAR_PROFILE_COUNT;
      showAccuracy($('[data-width-accuracy]'), plot.draw(state).train);
    },
  };
}

export function activationActivity(root, schedule) {
  root.innerHTML = `
    <div class="neuron-transform-grid">
      <div class="panel course-controls">
        <h3>数を入れて比べる</h3>
        <label class="inline-field">変換<select data-activation-mode>${conversionOptions()}</select></label>
        ${activationGraph}
        <label class="course-slider">変換前の入力 <output data-activation-input></output>
          <input data-activation-sample type="range" min="-1.5" max="1.5" value="-0.7" step="0.1"></label>
        <output class="neuron-formula" data-activation-output></output>
        <p class="course-note">入力を負から正へ動かすと、0の前後で何が変わりますか？</p>
      </div>
      <div class="panel course-controls">
        <h3>点の位置ごとに比べる</h3>
        <label class="inline-field">値が大きくなる方向<select data-direction>
          ${DIRECTIONS.map((label, index) => '<option value="' + index + '">' + label + '方向</option>').join('')}
        </select></label>
        <p class="course-note" data-direction-weights></p>
        <div class="neuron-map-pair">
          <figure data-transform-map="Linear"><figcaption>そのまま渡す（Linear）</figcaption><canvas role="img" aria-label="Linearの出力値"></canvas></figure>
          <figure data-transform-map="ReLU"><figcaption>負を0にする（ReLU）</figcaption><canvas role="img" aria-label="ReLUの出力値"></canvas></figure>
        </div>
        ${valueLegend(1)}
        <p class="course-note">横はx1、縦はx2です。色は各位置でのニューロンの出力値を示します。</p>
      </div>
    </div>`;
  const $ = selectFrom(root);
  const transform = $('[data-activation-mode]');
  const input = $('[data-activation-sample]');
  const direction = $('[data-direction]');
  const graphs = [...root.querySelectorAll('[data-transform-map]')];
  let lastDirection;
  for (const control of [transform, direction]) control.addEventListener('change', schedule);
  input.addEventListener('input', schedule);
  return {
    render() {
      const mode = transform.value;
      const value = input.valueAsNumber;
      const output = updateActivationGraph($('svg'), mode, value);
      $('[data-activation-input]').value = value.toFixed(1);
      $('[data-activation-output]').value = mode === 'Linear' ?
        '出力 = 入力 = ' + output.toFixed(1) : '出力 = MAX(' + value.toFixed(1) + ', 0) = ' + output.toFixed(1);
      const selected = Number(direction.value);
      for (const figure of graphs) {
        figure.classList.toggle('is-selected', figure.dataset.transformMap === mode);
        if (lastDirection !== selected) {
          const { network } = directionalModel(selected, figure.dataset.transformMap);
          const { fields, size } = sampleFields(network);
          paintValues(figure.querySelector('canvas'), fields[1][0], size, 1);
          const [x1, x2] = network.getNeuron(1, 0).weights;
          $('[data-direction-weights]').textContent = 'x1の重み ' + x1 + '、x2の重み ' + x2 + '、バイアス 0';
        }
      }
      lastDirection = selected;
    },
  };
}

const SUM_TERMS = ['x1', '−x1', 'x2', '−x2'];
const ADD_HINTS = [
  'まず右へ行くほど値が大きくなることを見て、次に2（左）を足してください。',
  '3（上）を足して、上へ離れたときの値を比べてください。',
  '4（下）を足して、中心を囲む形が現れるか見てください。',
  '分類境界を表示し、基準値を動かしましょう。次に、4個を使ったままLinearに切り替えてみてください。',
];

export function sumActivity(root, schedule, shared) {
  root.innerHTML = `
    <div class="course-side-by-side neuron-sum-layout">
      <div class="panel course-controls">
        <h3>足し合わせるニューロン</h3>
        <div class="neuron-tile-grid">
          ${DIRECTION_LABELS.map((label, index) => `<label class="neuron-tile">
            <span><input type="checkbox" data-sum-unit ${index === 0 ? 'checked' : ''}> ${label}</span>
            <canvas role="img" aria-label="ニューロン${index + 1}の出力値"></canvas>
          </label>`).join('')}
        </div>
        ${valueLegend(1)}
        <p class="course-note">横はx1、縦はx2。個々の地図の色の範囲は −1〜1 です。</p>
        <label class="inline-field">全ニューロンの変換<select data-sum-mode>${conversionOptions('ReLU')}</select></label>
        <p class="course-note" data-sum-hint></p>
      </div>
      <div class="panel course-controls neuron-sum-result">
        <div data-sum-output-view>
          <h3>出力を足した値</h3>
          <figure class="neuron-sum-figure"><canvas data-raw-sum role="img" aria-label="選んだニューロンの出力を足した値"></canvas>
            ${valueLegend(2)}</figure>
          <p class="course-note">色は出力の合計を示します。横はx1、縦はx2です。</p>
        </div>
        <div data-sum-class-view hidden>
          <h3>合計を基準値で分けた分類</h3>
          <div class="comparison-network course-network" data-sum-net></div>
          <canvas data-sum-map role="img" aria-label="合計値と基準値から求めた分類境界と同心円型のデータ"></canvas>
          ${classLegend}
          <p class="course-note">基準値未満は青、基準値以上はオレンジと予測します。</p>
        </div>
        <output class="neuron-formula" data-sum-formula></output>
        <label class="check"><input type="checkbox" data-sum-classification> 分類境界を表示する</label>
        <label class="course-slider" data-cutoff-control hidden>基準値 <output data-sum-cutoff-value></output>
          <input data-sum-cutoff type="range" min="0" max="2" step="0.01" value="${START_CUTOFF}"></label>
      </div>
    </div>`;
  const $ = selectFrom(root);
  const mode = $('[data-sum-mode]');
  const cutoff = $('[data-sum-cutoff]');
  const classification = $('[data-sum-classification]');
  const units = [...root.querySelectorAll('[data-sum-unit]')];
  const plots = [...root.querySelectorAll('.neuron-tile canvas')];
  const states = { ReLU: sumModel('ReLU'), Linear: sumModel('Linear') };
  const plot = new CoursePlot($('[data-sum-map]'), 310);
  const diagram = new CompactNetworkView($('[data-sum-net]'), '', { firstHiddenLabels: DIRECTION_LABELS });
  const fieldsByMode = new Map();
  let lastMode;
  let lastSum;
  const sync = bindSumControls({ mode, cutoff, units }, shared, schedule);
  classification.addEventListener('change', schedule);
  return {
    render() {
      const selection = sync();
      const { activation, cutoff: cutoffValue, weights } = selection;
      const state = states[activation];
      units.forEach(unit => unit.closest('label').classList.toggle('is-selected', unit.checked));
      setSumSelection(state.network, selection);
      if (!fieldsByMode.has(activation)) fieldsByMode.set(activation, sampleFields(state.network));
      const { fields, size } = fieldsByMode.get(activation);
      if (lastMode !== activation) {
        plots.forEach((canvas, index) => paintValues(canvas, fields[1][index], size, 1, 3));
      }
      lastMode = activation;
      const sumText = SUM_TERMS.filter((_, index) => weights[index]).map(term => activation === 'ReLU' ?
        'MAX(' + term + ', 0)' : term.startsWith('−') ? '（' + term + '）' : term).join(' ＋ ') || '0';
      const all = weights.every(Boolean);
      const zero = all && activation === 'Linear';
      const next = weights.indexOf(0);
      $('[data-sum-formula]').value = '合計 = ' + sumText + (zero ? ' = 0' : '');
      $('[data-sum-hint]').textContent = zero ?
        'この組み合わせでは、x1と−x1、x2と−x2がそれぞれ打ち消し合い、合計は全域で0です。' :
        weights[0] ? ADD_HINTS[all ? ADD_HINTS.length - 1 : next - 1] :
        '1（右）を選び、そこから他の方向を一つずつ足してみましょう。';

      const showClasses = classification.checked;
      $('[data-sum-output-view]').hidden = showClasses;
      $('[data-sum-class-view]').hidden = !showClasses;
      $('[data-cutoff-control]').hidden = !showClasses;
      $('[data-sum-cutoff-value]').value = cutoffValue.toFixed(2);
      if (showClasses) {
        diagram.update(state.network.sizes, true);
        markSummedNeurons($('[data-sum-net]'), weights);
        plot.draw(state, { revision: selection });
      }
      else {
        const combination = activation + weights.join('');
        if (combination !== lastSum) {
          lastSum = combination;
          paintValues($('[data-raw-sum]'), sumHiddenFields(fields[1], weights), size, 2);
        }
      }
    },
  };
}
