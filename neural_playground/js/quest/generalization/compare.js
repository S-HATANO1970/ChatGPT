import { drawLearningCurve } from '../../visualization/learning-curve.js';
import { sampleFields } from '../../visualization/fields.js';
import { styles } from '../training/presets.js';
import { restore, regions } from './model.js';
import { mapCard, percent, colors } from './visuals.js';

function columns(labels, rows) {
  return '<div class="ge-axis"><span>100%</span><span>50%</span><span>0%</span></div>' +
    rows.map((row,i) => `<div class="ge-column">
      ${['train','validation'].map(key => `<div style="height:${percent(row[key].accuracy)};background:${colors[key]}">
        <span>${percent(row[key].accuracy)}</span></div>`).join('')}
      <b>${labels[i]}</b></div>`).join('');
}

function regionBars(net, validation) {
  return regions(net,validation).map(({accuracy,count},i) =>
    `<div class="ge-region"><span>${i ? '右' : '左'}半分（${count}件）</span>
    <div><i style="width:${percent(accuracy)}"></i></div><strong>${percent(accuracy)}</strong></div>`).join('');
}

export function compareView(session) {
  const { study, find, spec, key } = session;
  const size = key === 'b';
  const coverage = key === 'coverage';
  const { layers, seed, initialization, activation, rate } = study.config;
  const { train, validation } = study.groups[0];
  const labels = spec.choices.slice(0,study.models.length);
  const detail = size ? '訓練' + train.length + '件のうち' + train.filter(p => p.flipped).length + '件のラベルを反転。層幅が違うため初期重みの値も異なります。' :
    coverage ? '各' + train.length + '件。右側の点を左へ折り返して中心からの距離とクラス比を保ちます。' :
    '少ない集合の点はすべて大きな集合にも含まれ、各クラスは半数ずつです。';
  find('.ge-condition').innerHTML = `<strong>円形・共通の検証${validation.length}件 ／ ${size ? '隠れ' + layers.length + '層' : '隠れ層 ' + layers.join(' → ')}・${activation}・学習率 ${rate}</strong>
    <p>${detail} 初期化 ${initialization}（シード ${seed}）${size ? '' : '・同一初期値・ラベル反転なし'}。</p>`;
  find('.ge-content').innerHTML = `<div class="tr-row ge-switch">
    <label>散布図 <select><option value="train">訓練データ</option><option value="validation">検証データ</option></select></label>
    ${size ? '<label><input type="checkbox"> 検証損失が最小の時点で比較（モデル別に検証データで選択）</label>' : ''}
    ${coverage ? '破線内は訓練データが存在しない領域です。背景が濃いほど予測確率は0または1に近づきます。' : ''}</div>
    <div class="tr-models ${coverage ? 'ge-two' : ''}"></div>
    <div class="ge-analysis ${coverage ? 'ge-wide' : ''}">
      ${coverage ? '' : '<section class="panel quest-section ge-focus"><h3>正解率　<span class="ge-train">訓練</span> ／ <span class="ge-validation">検証</span></h3><div class="ge-columns"></div></section>'}
      <section class="panel quest-section tr-chart"><div class="tr-row">
      <label>損失の推移 <select><option value="validation">検証損失</option><option value="train">訓練損失</option></select></label>
      ${labels.map((label,i) => '<b style="color:' + styles[i].stroke + '">' + ['━','┄','┈'][i] + label + '</b>').join('')}</div>
      <canvas aria-label="各モデルの損失比較"></canvas></section>
    </div>`;
  const cards = labels.map((label,i) => {
    const card = mapCard(find('.tr-models'),label,size);
    card.el.style.setProperty('--series',styles[i].stroke);
    return card;
  });
  const points = find('.ge-switch select');
  const best = find('.ge-switch input');
  const metric = find('.tr-chart select');
  for (const control of [points, metric, best]) if (control) control.onchange = () => {
    if (control === best) session.pause(false);
    session.draw();
  };
  session.beforeStart = session.beforeReset = () => { if (best) best.checked = false; };
  session.render = () => {
    const rows = study.models.map((model,i) => {
      const row = best?.checked ? model.best : model.history.at(-1);
      const net = best?.checked ? restore(row) : model.network;
      const card = cards[i];
      const caption = (size ? model.config.layers.join(' → ') + ' ／ パラメータ' + model.parameterCount + '個 ／ ' : '') + row.updates + '回更新';
      card.draw(sampleFields(net,71),model.data[points.value],row,['train','validation'],{
        caption, sizes: net.sizes, mode: !size && !row.updates ? 'data' : coverage ? 'probability' : 'regions', mask: coverage && i === 1,
      });
      if (coverage) card.el.querySelector('.ge-note').innerHTML = '<strong>領域別の検証正解率</strong>' + regionBars(net,validation);
      return row;
    });
    if (!coverage) find('.ge-columns').innerHTML = columns(labels,rows);
    drawLearningCurve(find('.tr-chart canvas'), study.models[0].history, 'loss',
      study.models.map((m,i) => ({...styles[i],key:metric.value,history:m.history})), {horizontal:'updates',height:156});
  };
}
