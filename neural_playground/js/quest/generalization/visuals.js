import { DecisionMap } from '../../visualization/decision-map.js';
import { sampleFields } from '../../visualization/fields.js';
import { drawLearningCurve } from '../../visualization/learning-curve.js';
import { CompactNetworkView } from '../../visualization/compact-network-view.js';
import { featuresById } from '../../core/input-features.js';

export const percent = n => Number((n * 100).toFixed(2)) + '%';
export const loss = n => n < 0.0001 && n > 0 ? n.toExponential(2) : n.toFixed(4);
export const button = (key, text, primary = false) =>
  '<button type="button" class="button ' + (primary ? 'primary' : 'secondary') + '" data-do="' + key + '">' + text + '</button>';
export const names = { train: '訓練', validation: '検証', test: 'テスト' };
export const colors = { train: '#7046bc', validation: '#087561', test: '#ae3559' };
export const options = values => values.map(value => '<option>' + value + '</option>').join('');
export function describe({config, parameterCount, updates}) {
  return [config.features.map(id => featuresById.get(id).label).join('・'),
    config.layers.length ? '隠れ層 ' + config.layers.join(' → ') + '（' + config.activation + '）' : '隠れ層なし',
    'パラメータ ' + parameterCount + '個', '学習率 ' + config.rate, updates + '回更新'].join(' ／ ');
}
export function metrics(row, roles) {
  return roles.map(key => `<div class="ge-score"><strong style="color:${colors[key]}">${names[key]}</strong>
    <span>損失 <b>${loss(row[key].loss)}</b></span><span>正解率 <b>${percent(row[key].accuracy)}</b></span></div>`).join('');
}
export function mapCard(parent, title, structure = false) {
  const el = document.createElement('section');
  el.className = 'panel tr-card';
  el.innerHTML = `<h3>${title}</h3><div class="ge-caption"></div>
    <div class="quest-structure-thumbnail" hidden></div>
    <canvas aria-label="${title}の散布図"></canvas><div class="ge-scores"></div><div class="ge-note"></div>`;
  parent.append(el);
  const map = new DecisionMap(el.querySelector('canvas'), {maxSide: 252});
  const compact = new CompactNetworkView(el.querySelector('.quest-structure-thumbnail'), title);
  return {
    el,
    draw(fields, points, row, roles, { mask = false, mode = 'regions', caption = '', sizes } = {}) {
      el.querySelector('.ge-caption').textContent = caption;
      if (structure) compact.update(sizes, true);
      el.querySelector('.ge-scores').innerHTML = metrics(row, roles);
      map.update(fields, 0.5, mode);
      map.draw(points, false);
      if (!map.plot || !mask) return;
      const { offset, top, side } = map.plot;
      const ctx = map.canvas.getContext('2d');
      ctx.save();
      ctx.fillStyle = '#694cbc12';
      ctx.fillRect(offset + side/2, top, side/2, side);
      ctx.setLineDash([5,4]);
      ctx.strokeStyle = '#5e417e';
      ctx.strokeRect(offset + side/2, top, side/2, side);
      ctx.restore();
    },
  };
}

export function pairView(parent) {
  parent.innerHTML = '<div class="tr-models ge-two"></div>';
  const cards = ['train','validation'].map(key => mapCard(parent.firstElementChild, names[key] + 'データ'));
  return (network, data, row, noise = false) => {
    const fields = sampleFields(network, 95);
    for (const [i,key] of ['train','validation'].entries()) {
      const points = noise && i === 0 ? data.train.map(p => ({ ...p, selected: p.flipped })) : data[key];
      cards[i].el.style.setProperty('--series', colors[key]);
      cards[i].draw(fields, points, row, [key], { caption: points.length + '件' });
    }
  };
}

export function curve(canvas, history, cursor) {
  const series = ['train','validation'].map(key => ({
    key, stroke: colors[key], dash: key === 'train' ? [] : [6,3], history,
  }));
  return drawLearningCurve(canvas, history, 'loss', series, { horizontal: 'updates', cursor, height: 156 });
}
export const legend = '<strong class="ge-train">━ 訓練損失</strong> <strong class="ge-validation">┄ 検証損失</strong>';
