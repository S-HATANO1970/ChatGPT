import { CompactNetworkView } from '../visualization/compact-network-view.js';
import { activationActivity, linearWidthActivity, sumActivity, weightedLineActivity } from './neuron-stages.js';
import { accuracyText, classLegend, CoursePlot } from './course-view.js';
import { bindSumControls, conversionOptions, markSummedNeurons } from './neuron-visuals.js';
import { singleCourseTransfer } from './course-transfer.js';
import { DIRECTION_LABELS, LINE_START, lineModel, setLine, setSumSelection, START_CUTOFF, sumModel } from './scenarios.js';

export function lineActivity(root, theme, schedule) {
  const state = lineModel(theme.pattern);
  root.innerHTML = `
    <div class="course-side-by-side">
      <div class="panel course-chart">
        <canvas role="img" aria-label="青とオレンジの散布図、直線による分類領域、誤分類の点"></canvas>
        ${classLegend}
      </div>
      <div class="panel course-controls">
        <h3>直線を動かす</h3>
        <label class="course-slider">向き <output data-angle-for>90°</output>
          <input data-angle type="range" min="-180" max="180" step="1" value="${LINE_START.angle}">
        </label>
        <label class="course-slider">位置 <output data-position-for>0.22</output>
          <input data-position type="range" min="-1.4" max="1.4" step="0.01" value="${LINE_START.position}">
        </label>
        <dl class="course-metrics">
          <div><dt>正解率</dt><dd data-line-accuracy></dd></div>
          <div><dt>正しく分類</dt><dd data-line-correct></dd></div>
          <div><dt>誤分類</dt><dd data-line-wrong></dd></div>
        </dl>
        <p class="course-note">横の値（x1）と縦の値（x2）は、点の位置を表す入力です。</p>
      </div>
    </div>`;
  const plot = new CoursePlot(root.querySelector('canvas'));
  const angle = root.querySelector('[data-angle]');
  const position = root.querySelector('[data-position]');
  let revision = 0;
  const change = () => {
    setLine(state.network, angle.valueAsNumber, position.valueAsNumber);
    revision++;
    schedule();
  };
  angle.addEventListener('input', change);
  position.addEventListener('input', change);
  return {
    handoff: () => singleCourseTransfer(state),
    render() {
      const { train } = plot.draw(state, { revision });
      root.querySelector('[data-line-accuracy]').textContent = accuracyText(train.correct, train.count);
      root.querySelector('[data-line-correct]').textContent = train.correct + ' / ' + train.count + ' 件';
      root.querySelector('[data-line-wrong]').textContent = (train.count - train.correct) + ' 件';
      root.querySelector('[data-angle-for]').value = angle.value + '°';
      root.querySelector('[data-position-for]').value = position.valueAsNumber.toFixed(2);
    },
  };
}

function combinationActivity(root, schedule, shared) {
  const straight = lineModel('circles');
  const base = { Linear: sumModel('Linear'), ReLU: sumModel('ReLU') };
  const expanded = { Linear: sumModel('Linear', true), ReLU: sumModel('ReLU', true) };
  root.innerHTML = `
    <div class="course-action-row">
      <label class="inline-field">モデルBの値の渡し方<select data-combine>${conversionOptions('ReLU')}</select></label>
      <button type="button" class="button secondary" data-combine-extra>5個目を追加</button>
    </div>
    <div class="course-action-row" role="group" aria-label="モデルBで足し合わせるニューロン">
      ${DIRECTION_LABELS.map(label => `<label class="check"><input type="checkbox" data-combine-unit> ${label}</label>`).join('')}
    </div>
    <label class="course-slider course-combine-cutoff">基準値 <output data-combine-cutoff-value></output>
      <input data-combine-cutoff type="range" min="0" max="2" step="0.01" value="${START_CUTOFF}"></label>
    <div class="course-pair">
      <figure class="panel course-chart"><figcaption><strong>モデルA · 直線で分ける</strong><output data-combine-accuracy></output></figcaption>
        <div class="comparison-network course-network" data-combine-net></div>
        <canvas role="img" aria-label="モデルAの分類領域"></canvas></figure>
      <figure class="panel course-chart"><figcaption><strong>モデルB · 選んだ出力を組み合わせる</strong><output data-combine-accuracy></output></figcaption>
        <div class="comparison-network course-network" data-combine-net></div>
        <canvas role="img" aria-label="モデルBの分類領域"></canvas></figure>
    </div>
    ${classLegend}
    <p class="course-note" data-combine-bridge></p>`;
  const plots = [...root.querySelectorAll('canvas')].map(canvas => new CoursePlot(canvas, 310));
  const [diagramA, diagramB] = root.querySelectorAll('[data-combine-net]');
  new CompactNetworkView(diagramA, 'A').update(straight.network.sizes, true);
  const diagram = new CompactNetworkView(diagramB, 'B', { firstHiddenLabels: [...DIRECTION_LABELS, '5 調整'] });
  const values = root.querySelectorAll('[data-combine-accuracy]');
  const mode = root.querySelector('[data-combine]');
  const cutoff = root.querySelector('[data-combine-cutoff]');
  const units = [...root.querySelectorAll('[data-combine-unit]')];
  const bridge = root.querySelector('[data-combine-bridge]');
  const extraButton = root.querySelector('[data-combine-extra]');
  const sync = bindSumControls({ mode, cutoff, units }, shared, schedule);
  let extra = false;
  extraButton.addEventListener('click', () => {
    extra = !extra;
    schedule();
  });
  const currentModel = selection => {
    const model = (extra ? expanded : base)[selection.activation];
    setSumSelection(model.network, selection);
    return model;
  };
  return {
    handoff: () => singleCourseTransfer(currentModel(sync())),
    render() {
      const selection = sync();
      const combined = currentModel(selection);
      diagram.update(combined.network.sizes, true);
      markSummedNeurons(diagramB, selection.weights);
      extraButton.textContent = extra ? '5個目を外す' : '5個目を追加';
      root.querySelector('[data-combine-cutoff-value]').value = selection.cutoff.toFixed(2);
      bridge.textContent = extra ?
        '5個目の出力を加えています。「5個目を外す」で、03-dと同じ4個の構成に戻ります。' :
        'ニューロン1〜4の選択、変換、基準値は03-dと共通です。白丸は合計に使っていないニューロンです。';
      const states = [straight, combined];
      for (const [index, state] of states.entries()) {
        const { train } = plots[index].draw(state, { revision: index === 1 ? selection : 0 });
        values[index].value = accuracyText(train.correct, train.count) + '（' + train.correct + ' / ' + train.count + ' 件）';
      }
    },
  };
}


const STEPS = [
  {
    title: '重みで境界を動かす',
    activity: weightedLineActivity,
    question: '直線を作っている計算を変えると、境界はどう動きますか？',
    takeaway: '2つの重みの比が線の向きを決めます。バイアスだけを変えると線が平行に移動します。この計算で、Theme 01の直線を作れます。',
    next: '同じ種類のニューロンを増やせば、同心円の点も分けられるでしょうか？',
  },
  {
    title: 'ニューロンを増やす',
    activity: linearWidthActivity,
    question: '計算結果をそのまま渡すニューロンを増やすと、同心円を分けられますか？',
    takeaway: '重み付きの合計をもう一度重み付きで足しても、元の入力の重み付きの合計で表せます。境界ができても形は直線です。',
    next: '途中で負の値を0にすると、出力はどう変わるでしょうか？',
  },
  {
    title: '出力を変換する',
    activity: activationActivity,
    question: '途中で負の値を0にすると、入力と出力の関係はどう変わりますか？',
    takeaway: 'Linearは y = x、ReLUは y = MAX(x, 0) です。xは変換前の値、yは変換後の値です。ReLUのグラフは0で折れ曲がります。',
    next: '違う方向で値が大きくなる4つの出力を、次に足し合わせます。',
  },
  {
    title: '出力を組み合わせる',
    activity: sumActivity,
    question: '方向の違う出力を足すと、中心を囲む形を作れますか？',
    takeaway: '4個のReLUの出力を足すと、中心付近の値は小さく、離れると大きくなります。同じ値を結ぶとひし形になります。この組み合わせをLinearにすると出力が打ち消し合います。',
    next: '今の選択で作った分類図を、次のモデルBと見比べましょう。',
  },
  {
    title: '複雑な境界で分類する',
    activity: combinationActivity,
    question: '値の渡し方だけを変えると、分類境界と正解率はどう変わりますか？',
    takeaway: 'この実験では、設定した重み・バイアスとReLUを組み合わせることで、中心を囲む境界を作れました。',
  },
];

export function neuronActivity(root, theme, schedule) {
  root.innerHTML = `
    <div class="segmented course-steps" role="group" aria-label="Theme 03のステージ">
      ${STEPS.map(({ title }, index) => `<button type="button" data-step="${index}" aria-pressed="false">03-${'abcde'[index]}　${title}</button>`).join('')}
    </div>
    <div class="neuron-stage-actions">
      <button type="button" class="button secondary" data-stage-reset>このステージをリセット</button>
    </div>
    <div data-step-view></div>`;
  const container = root.querySelector('[data-step-view]');
  const buttons = [...root.querySelectorAll('[data-step]')];
  const navigation = root.closest('main').querySelector('.course-navigation');
  const back = navigation.querySelector('[data-stage-back]');
  const next = navigation.querySelector('[data-stage-next]');
  const previousTheme = navigation.querySelector('[data-course-back]');
  const nextTheme = navigation.querySelector('[data-course-next]');
  const reset = root.querySelector('[data-stage-reset]');
  const note = navigation.querySelector('[data-course-next-note]');
  const activities = [];
  const sharedSelection = {};
  let current;

  function open(index, restart = false) {
    const previous = activities[current];
    if (previous) previous.panel.hidden = true;
    const step = STEPS[index];
    if (!activities[index] || restart) {
      const panel = document.createElement('section');
      panel.className = 'neuron-stage';
      panel.innerHTML = `<h3 class="neuron-stage-heading" tabindex="-1">${step.question}</h3>
        <div data-stage-experiment></div>
        <details class="panel course-details"><summary>このステージのまとめ</summary><p>${step.takeaway}</p></details>`;
      if (restart && (step.activity === sumActivity || step.activity === combinationActivity)) {
        delete sharedSelection.selection;
      }
      const activity = step.activity(panel.querySelector('[data-stage-experiment]'), schedule, sharedSelection);
      if (restart) activities[index].panel.replaceWith(panel);
      else container.append(panel);
      activities[index] = { panel, activity };
    }
    current = index;
    const { panel } = activities[current];
    panel.hidden = false;
    buttons.forEach((button, number) => button.setAttribute('aria-pressed', number === current));
    back.hidden = current === 0;
    previousTheme.hidden = current !== 0;
    const lastStage = current === STEPS.length - 1;
    next.hidden = lastStage;
    nextTheme.hidden = !lastStage;
    const lead = lastStage ? theme.next : step.next;
    note.textContent = lead ?? '';
    note.hidden = !lead;
    schedule();
    return panel;
  }

  buttons.forEach((button, index) => button.addEventListener('click', () => open(index)));
  for (const [button, difference] of [[back, -1], [next, 1]]) {
    button.addEventListener('click', () => open(current + difference).querySelector('h3').focus());
  }
  reset.addEventListener('click', () => open(current, true));
  open(0);
  return {
    render: () => activities[current].activity.render(),
    get canTransfer() { return Boolean(activities[current].activity.handoff); },
    handoff: () => activities[current].activity.handoff?.(),
  };
}
