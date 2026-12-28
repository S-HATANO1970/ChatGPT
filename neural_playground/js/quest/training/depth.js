import { CompactNetworkView } from '../../visualization/compact-network-view.js';
import { svgElement } from '../../visualization/svg-element.js';

// Keep the turnaround simultaneous across all three depths.
const passTime = 1050;
const turnPause = 150;

function playFlow(diagram, legend) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const edges = diagram.querySelector('.compact-network-edges');
  const layers = Number(edges.lastElementChild.dataset.incomingLayer);
  const duration = passTime / layers;
  const wave = svgElement('g', { class: 'optimization-c-motion', 'aria-hidden': 'true' });
  for (const direction of ['forward', 'back']) {
    const forward = direction === 'forward';
    const start = forward ? 0 : passTime + turnPause;
    const label = legend.querySelector('.tr-' + direction);
    const highlight = { backgroundColor: getComputedStyle(label).color, color: 'white' };
    label.animate([highlight, highlight], { delay: start, duration: passTime });
    for (const line of edges.children) {
      const layer = Number(line.dataset.incomingLayer);
      const pulse = line.cloneNode();
      pulse.setAttribute('pathLength', '100');
      pulse.setAttribute('class', 'optimization-c-flow-' + direction);
      pulse.style.animationDuration = duration + 'ms';
      pulse.style.animationDelay = start + (forward ? layer - 1 : layers - layer) * duration + 'ms';
      wave.append(pulse);
    }
  }
  edges.after(wave);
  Promise.allSettled(wave.getAnimations({ subtree: true }).map(a => a.finished)).then(() => wave.remove());
}

function gradientRow(name, value) {
  const magnitude = value == null ? '—' : value === 0 ? '0' : value.toExponential(2);
  const width = value ? Math.min(100, Math.max(0, (Math.log10(value) + 10) * 10)) : 0;
  return `<div class="tr-layer"><span>${name}</span><div><i style="width:${width}%"></i></div><span>${magnitude}</span></div>`;
}

export function depthView(session, cards) {
  const { find, run } = session;
  find('.tr-conditions').insertAdjacentHTML('beforeend', `<div class="tr-row">
    <label>全モデルの活性化関数 <select>${run.config.activations.map(a => '<option>' + a + '</option>').join('')}</select></label>
    切り替えると各構造の同じ初期値から再開します。</div>
    <details><summary>各層の勾配の読み方</summary>
    <p>直近の更新に使った、各層に入る重みの勾配の大きさです。全訓練データの平均損失から計算し、バイアスを除いた二乗平均平方根（RMS）でまとめています。</p>
    <p>棒は共通の対数目盛で、1区画ごとに10倍です。1e−6 は 0.000001 を表します。範囲外の値は右の数値で確認できます。0は勾配なし、— は更新前です。光は順伝播と誤差逆伝播の方向を示します。速度や明るさは勾配の大きさを表しません。</p>
    <p>初期化は全モデル共通（${run.config.initialization}、シード ${run.config.seed}）。100回と1,000回で、入力側の勾配と損失を比べてみよう。</p></details>`);
  const select = find('.tr-conditions select');
  select.value = run.config.activation;
  select.onchange = () => {
    run.config.activation = select.value;
    session.reset();
  };
  const views = cards.map(({ card }, i) => {
    const diagram = document.createElement('div');
    diagram.className = 'quest-structure-thumbnail';
    card.querySelector('.tr-setting').after(diagram);
    diagram.insertAdjacentHTML('afterend', `<div class="tr-flow-key">
      <span class="tr-forward">順伝播 →</span><span class="tr-back">← 誤差逆伝播</span></div>`);
    const model = run.models[i];
    new CompactNetworkView(diagram, model.id).update(model.network.sizes, true);
    card.insertAdjacentHTML('beforeend', `<div class="tr-gradient">
      <strong>重みの勾配 ／ RMS</strong>
      <div class="tr-layer"><span>対数</span><div class="tr-scale"><span>10⁻¹⁰</span><span>10⁻⁵</span><span>1</span></div></div>
      <div class="tr-bars"></div></div>`);
    return { diagram, legend: card.querySelector('.tr-flow-key'), bars: card.querySelector('.tr-bars') };
  });
  return animate => {
    run.models.forEach((model, i) => {
      const { diagram, legend, bars } = views[i];
      if (bars.previous === model.current) return;
      diagram.querySelector('.optimization-c-motion')?.remove();
      legend.getAnimations({ subtree: true }).forEach(a => a.cancel());
      if (animate && !model.failed) playFlow(diagram, legend);
      bars.previous = model.current;
      bars.innerHTML = model.network.layers.map((_, j) =>
        gradientRow(j === model.config.depth ? '出力' : '隠れ' + (j + 1), model.rms?.[j])).join('');
    });
  };
}
