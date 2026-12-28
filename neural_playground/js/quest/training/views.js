import { regressionChart, lossChart } from '../optimization/regression-plots.js';
import { regressionData } from '../optimization/presets.js';
import { DecisionMap } from '../../visualization/decision-map.js';
import { sampleFields } from '../../visualization/fields.js';
import { drawLearningCurve } from '../../visualization/learning-curve.js';
import { criticalRate } from './run.js';
import { depthView } from './depth.js';
import { experiments, styles, rates, target, limit, dataset, evaluation } from './presets.js';

const label = n => n.toFixed(4);
const percent = n => Number((n * 100).toFixed(2)) + '%';
const first = model => model.first == null ? '未到達' : model.first + '回';
const cells = values => values.map(value => '<td>' + value + '</td>').join('');
const options = values => values.map(v => '<option>' + v + '</option>').join('');

export function regressionView(session) {
  const { run, find } = session;
  const spec = experiments.regression;
  const fit = regressionChart('training-fit');
  const curve = lossChart(false, null, { key: 'training-loss', weight: spec.weight, marks: spec.marks });
  find('.tr-conditions').innerHTML = `<strong>更新量 ＝ −学習率 × 勾配</strong>　LAB 03 と同じ${regressionData.length}点・バイアス ${run.current.b} 固定
    <div class="tr-row"><label>学習率 <output></output>
    <input type="range" min="1" max="125" aria-label="学習率"></label>
    ${spec.choices.map((v,i) => '<button class="button secondary" data-rate="' + spec.ratios[i] + '">' + v + '</button>').join('')}</div>
    <p>学習率を変えると重みを ${spec.start} に戻します。連続実行は最大100回です。</p>`;
  const slider = find('input');
  const change = ratio => {
    run.rate = ratio * criticalRate;
    session.reset();
  };
  slider.oninput = () => change(slider.valueAsNumber / 100);
  const presets = [...find('.tr-conditions').querySelectorAll('button')];
  presets.forEach(b => { b.onclick = () => change(Number(b.dataset.rate)); });
  find('.tr-content').innerHTML = `<div class="optimization-grid">
    <section class="panel quest-section tr-fit"><h3>回帰直線と残差</h3><p></p></section>
    <section class="panel quest-section tr-loss"><h3>損失と更新経路</h3><p></p></section>
    </div><p class="tr-message" role="status"></p>`;
  find('.tr-fit').append(fit.root);
  find('.tr-loss').append(curve.root);
  return animate => {
    const { w, dw, loss } = run.current;
    slider.value = Math.round(run.rate / criticalRate * 100);
    find('output').textContent = run.rate.toFixed(6);
    presets.forEach(b => b.setAttribute('aria-pressed', String(Number(b.dataset.rate) * criticalRate === run.rate)));
    find('.tr-fit p').textContent = '予測値 ＝ ' + label(w) + ' x + ' + run.current.b + '　MSE ' + label(loss);
    find('.tr-loss p').textContent = '更新 ' + run.updates + '回　勾配 ' + label(dw) + '　' +
      (run.done ? '停止' : '次の更新量 ' + label(-run.rate * dw));
    find('.tr-message').textContent = run.outside ? '重みが表示範囲外に出たため停止しました。発散する経路を確認し、学習率を下げてみよう。' :
      run.converged ? '勾配がほぼ0になったため停止しました。' : run.done ? '100回に到達しました。' : '';
    fit.draw(run.current);
    curve.draw(run, animate && !matchMedia('(prefers-reduced-motion: reduce)').matches);
  };
}

function results(models, conditions) {
  const rows = [
    ['実験条件', conditions],
    ['更新回数', models.map(m => m.updates)],
    ['損失', models.map(m => label(m.current.loss))],
    ['訓練正解率', models.map(m => percent(m.current.accuracy))],
    ['目標への初回到達', models.map(first)],
  ];
  return '<table><thead><tr><th>比較項目</th>' + models.map(m => '<th>モデル' + m.id + '</th>').join('') +
    '</tr></thead><tbody>' + rows.map(([name, values]) => '<tr><th>' + name + '</th>' + cells(values) + '</tr>').join('') + '</tbody></table>';
}

function trialView(session) {
  const { find, run } = session;
  find('.tr-conditions').insertAdjacentHTML('beforeend', `<div class="tr-row">
    <strong class="tr-trial"></strong><button class="button secondary tr-new">初期値を変えて再実験</button>
    <button class="button secondary tr-original">初期設定に戻す</button></div>
    <p>リセットは今の初期値でやり直します。初期設定の3組は違いを観察するために選んだ例です。</p>`);
  find('.tr-content').insertAdjacentHTML('beforeend', `<section class="panel quest-section">
    <h3>初期値ごとの訓練正解率 ／ ${evaluation}回更新時</h3>
    <p>1点が1モデル。初期値を切り替えると記録が残ります。途中の試行は詳細表だけに載せます。</p>
    <div class="tr-dots"></div><details><summary>試行ごとの記録</summary><div class="tr-records"></div></details>
    </section>`);
  for (const [selector, restore] of [['.tr-new', false], ['.tr-original', true]]) {
    find(selector).onclick = () => {
      session.pause(false);
      run.newTrial(restore);
      session.guess = undefined;
      session.draw();
    };
  }
  let last;
  return () => {
    const current = run.snapshot();
    const source = row => row.preset ? '教材' : 'ランダム';
    find('.tr-trial').textContent = '試行 ' + run.trial + ' ／ ' + source(current[0]);
    const stamp = run.trial + '-' + current.map(m => m.updates).join('-');
    if (stamp === last) return;
    last = stamp;
    const rows = [...run.trials, ...current.filter(m => m.updates)];
    const dots = rows.filter(m => m.updates === evaluation);
    find('.tr-dots').innerHTML = dots.length ? '<div class="tr-axis"><span>0%</span><span>50%</span><span>100%</span></div>' +
      dots.map(m => '<div class="tr-dot"><span>' + m.trial + m.id + ' ' + source(m) +
        '</span><i title="' + percent(m.accuracy) + '" style="left:' + percent(m.accuracy) + ';background:' +
        styles['ABC'.indexOf(m.id)].stroke + '"></i></div>').join('') : '<p>評価時点まで学習すると点が現れます。</p>';
    find('.tr-records').innerHTML = '<table><tr><th>試行</th><th>初期値</th><th>シード</th><th>更新</th><th>損失</th><th>正解率</th><th>初回到達</th></tr>' +
      rows.map(m => '<tr>' + cells([m.trial + m.id, source(m), m.seed, m.updates + '回', label(m.loss), percent(m.accuracy), first(m)]) + '</tr>').join('') + '</table>';
  };
}

export function comparisonView(session) {
  const { find, run, key } = session;
  const config = run.config;
  const rate = key === 'rate';
  find('.tr-conditions').innerHTML = `<strong>${dataset.pattern.toUpperCase()}・訓練 ${run.data.train.length}点 ／ 目標正解率 ${percent(target)}</strong>
   　隠れ層 ${config.width}個${key === 'depth' ? '／層' : ' × ' + config.depth + '層・' + config.activation} ／ ${rate ? '初期値共通' : '学習率 ' + config.rate}
    <p>出力 Sigmoid・二値交差エントロピー ／ 全訓練データで一斉更新（最大${limit}回）${rate ? '。学習率を変えると全モデルが初期状態に戻ります。' : ''}</p>`;
  find('.tr-content').innerHTML = `<div class="tr-models"></div>
    <section class="panel quest-section tr-chart">
      <div class="tr-row"><h3>損失の比較</h3><div class="tr-row tr-legend"></div></div>
      <canvas aria-label="更新回数ごとの訓練損失"></canvas>
      <div class="tr-results"></div>
    </section>`;
  const cards = run.models.map(({ id }, i) => {
    const card = document.createElement('section');
    card.className = 'panel tr-card';
    card.style.setProperty('--series', styles[i].stroke);
    card.innerHTML = `<h3>モデル${id} <small></small></h3>
      <div class="tr-setting">${rate ? '<label>学習率 <select aria-label="モデル' + id + 'の学習率">' + options([...new Set([...rates,...config.values])].sort((a,b) => a-b)) + '</select></label>' : '<strong></strong>'}</div>
      <canvas aria-label="モデル${id}の分類境界"></canvas>
      <div class="tr-stats"></div><div class="tr-progress"></div>`;
    find('.tr-models').append(card);
    const select = card.querySelector('select');
    if (select) select.onchange = () => {
      const values = [...run.values];
      values[i] = Number(select.value);
      session.reset(values);
    };
    return { card, select, map: new DecisionMap(card.querySelector('canvas'), { maxSide: 242 }) };
  });
  const trials = key === 'seed' && trialView(session);
  const depth = key === 'depth' && depthView(session, cards);
  return animate => {
    if (trials) trials();
    if (depth) depth(animate);
    const conditions = run.models.map(m => rate ? '学習率 ' + m.config.rate :
      depth ? '隠れ' + m.config.depth + '層 ／ パラメータ ' + m.parameterCount + '個' : 'シード ' + m.config.seed);
    run.models.forEach((model, i) => {
      const { card, select, map } = cards[i];
      if (select) select.value = model.config.rate;
      else card.querySelector('strong').textContent = conditions[i];
      card.querySelector('small').textContent = !config.choices && session.guess === i ? '★ 予想' : '';
      if (map.lastSample !== model.current) {
        map.update(sampleFields(model.network, 55), 0.5, 'regions');
        map.lastSample = model.current;
      }
      map.draw(model.data.train, false);
      card.querySelector('.tr-stats').innerHTML = `<span>損失<b>${label(model.current.loss)}</b></span>
        <span>訓練正解率<b>${percent(model.current.accuracy)}</b></span><span>更新回数<b>${model.updates}</b></span>`;
      card.querySelector('.tr-progress').textContent = model.failed ? '数値計算が不安定になったため停止' :
        '目標 ' + percent(target) + ' ／ 初回 ' + first(model);
    });
    find('.tr-legend').innerHTML = run.models.map((m,i) =>
      '<b style="color:' + styles[i].stroke + '">' + ['━','┄','┈'][i] + ' モデル' + m.id + '　' + label(m.current.loss) + '</b>').join('');
    drawLearningCurve(find('.tr-chart canvas'), run.models[0].history, 'loss',
      run.models.map((m,i) => ({ ...styles[i], key: 'train', history: m.history })), { horizontal: 'updates' });
    const summary = find('.tr-results');
    summary.hidden = Boolean(session.timer) || !run.models.some(m => m.updates || m.failed);
    if (!summary.hidden) summary.innerHTML = results(run.models, conditions);
  };
}
