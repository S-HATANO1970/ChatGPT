import { restore } from './model.js';
import { button, curve, legend, pairView } from './visuals.js';

export function historyView(session) {
  const { study, find, action } = session;
  const { layers, rate, activation, interval } = study.config;
  const flips = study.groups[0].train.filter(p => p.flipped).length;
  find('.ge-condition').innerHTML = `<div class="tr-row"><strong>円形 ／ 隠れ層 ${layers.join(' → ')}・${activation}・学習率 ${rate}</strong>
    <label><input type="checkbox"> ラベルノイズを表示（${flips}点）</label></div>
    <p>両図の境界は同じモデルです。訓練点だけラベルを一部反転し、検証では本来の規則への適合を測ります。実際には検証にもノイズが入ることがあります。</p>`;
  find('.ge-content').innerHTML = `<div class="ge-pair"></div><section class="panel quest-section tr-chart ge-focus">
    <div class="tr-row"><h3>損失の推移</h3>${legend}<strong class="ge-position"></strong></div>
    <canvas aria-label="損失の推移。クリックで観察時点を選択"></canvas>
    <input type="range" min="0" step="1" aria-label="学習履歴">
    <div class="tr-row">${button('initial','学習開始時')}${button('best','検証損失最小時')}${button('last','学習終了時')}
    <span>グラフでも選択できます。再開は最新の状態から。</span></div>
    <p>毎回評価し、${interval}回ごと・検証損失の最小時・停止時を保存します。紫の線は最も近い保存時点です。</p>
    </section>`;
  const renderPair = pairView(find('.ge-pair'));
  const noise = find('input[type=checkbox]');
  const slider = find('input[type=range]');
  const canvas = find('.tr-chart canvas');
  const model = () => study.models[0];
  let observed, plot;
  function seek(index) {
    session.pause(false);
    observed = model().nearest(index);
    session.draw();
  }
  action('initial').onclick = () => seek(0);
  action('best').onclick = () => seek(model().best.updates);
  action('last').onclick = () => seek(study.updates);
  slider.oninput = () => seek(slider.valueAsNumber);
  slider.onkeydown = e => {
    if (!['ArrowLeft','ArrowRight','ArrowDown','ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    session.pause(false);
    const forward = e.key === 'ArrowRight' || e.key === 'ArrowUp';
    const at = slider.valueAsNumber;
    const saved = [...model().saved.keys(),model().best.updates];
    seek(forward ? Math.min(study.updates,...saved.filter(n => n > at)) :
      Math.max(0,...saved.filter(n => n < at)));
  };
  canvas.onclick = e => seek(plot.positionAt(e.offsetX));
  noise.onchange = () => session.draw();
  session.beforeStart = session.beforeReset = () => { observed = null; };
  session.render = () => {
    const m = model();
    const row = observed ?? m.history.at(-1);
    renderPair(observed ? restore(row) : m.network, m.data, row, noise.checked);
    plot = curve(canvas,m.history,row.updates);
    slider.max = m.updates;
    slider.value = row.updates;
    find('.ge-position').textContent = '観察 ' + row.updates + '回 ／ 最新 ' + m.updates + '回';
    find('.ge-hint').textContent = session.running ? '訓練損失と検証損失は同じように減っているだろうか？' : session.spec.hint;
  };
}
