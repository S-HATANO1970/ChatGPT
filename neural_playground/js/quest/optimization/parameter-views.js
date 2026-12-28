import { drawLearningCurve } from '../../visualization/learning-curve.js';
import { element, format } from '../presentation.js';
import { renderRows, signed } from './controls.js';

export const scales = {
  value: { max: 6, plus: '正の値', minus: '負の値' },
  gradient: { max: 0.2, plus: '正の勾配', minus: '負の勾配' },
  change: { max: 0.15, plus: '増加', minus: '減少' },
};

export const magnitude = (value, mode) => Math.min(1, Math.abs(value) / scales[mode].max);
export const sign = value => value > 0 ? 'positive' : value < 0 ? 'negative' : 'zero';

export class ParameterBars {
  constructor(root, context, buttons, parameters, { select, hover, setMode }) {
    this.context = context;
    this.buttons = [...buttons];
    const axis = element('div', 'optimization-c-bar-axis');
    const markers = element('span', '');
    markers.append(...['', '0', ''].map(text => element('span', '', text)));
    this.axis = markers;
    this.axisLabel = element('span', '', '値');
    axis.append(element('span', '', 'パラメータ'), markers, this.axisLabel);
    axis.setAttribute('aria-hidden', 'true');
    root.append(axis);

    this.rows = new Map();
    const groups = new Map();
    for (const parameter of parameters) {
      const { id, name, group } = parameter;
      if (!groups.has(group)) {
        const list = element('div', 'optimization-c-bar-group');
        list.append(element('h4', '', group));
        root.append(list);
        groups.set(group, list);
      }
      const button = element('button', 'optimization-c-bar-row');
      button.type = 'button';
      button.dataset.parameter = id;
      const rail = element('span', 'optimization-c-bar-rail');
      rail.setAttribute('aria-hidden', 'true');
      const minus = element('span', 'optimization-c-bar-fill negative');
      const plus = element('span', 'optimization-c-bar-fill positive');
      const zero = element('span', 'optimization-c-zero');
      const value = element('span', 'optimization-c-bar-value');
      rail.append(minus, plus, zero);
      button.append(element('span', 'optimization-c-bar-name', name), rail, value);
      button.addEventListener('click', () => select(parameter.layer, parameter.index, parameter.input));
      button.addEventListener('pointerenter', () => hover(id));
      button.addEventListener('pointerleave', () => hover(null));
      groups.get(group).append(button);
      this.rows.set(id, { button, minus, plus, zero, value, parameter });
    }
    this.buttons.forEach(button => button.addEventListener('click', () => setMode(button.dataset.optMode)));
  }

  draw(readings, run, mode) {
    this.buttons.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.optMode === mode)));
    const max = scales[mode].max;
    const extent = format(max);
    this.axis.firstElementChild.textContent = '−' + extent;
    this.axis.lastElementChild.textContent = '+' + extent;
    this.axisLabel.textContent = { value: '現在値', gradient: '勾配', change: '更新量' }[mode];
    const context = mode === 'value' ? '更新 ' + run.updates + ' 時点の値' :
      mode === 'gradient' ? run.cycle?.gradients ? '次の更新に使う勾配（訓練データ全体）' :
        run.completed ? '更新 ' + run.updates + ' に使った勾配（訓練データ全体）' : 'まだ勾配を計算していません' :
      run.completed ? '更新 ' + run.updates + ' で適用された増減' : 'まだ更新されていません';
    const clipped = [...readings.values()].some(reading => Math.abs(reading[mode]) > max);
    this.context.textContent = context + ' ／ 固定 ±' + extent + (clipped ? ' ／ 範囲外の棒は端に ›' : '');

    for (const [id, row] of this.rows) {
      const value = readings.get(id)[mode];
      const length = magnitude(value ?? 0, mode);
      row.minus.style.transform = 'scaleX(' + (value < 0 ? length : 0) + ')';
      row.plus.style.transform = 'scaleX(' + (value > 0 ? length : 0) + ')';
      row.zero.hidden = value !== 0;
      row.value.textContent = value === undefined ? '—' : signed(value);
      row.value.dataset.sign = sign(value);
      row.button.dataset.overflow = value < -max ? 'left' : value > max ? 'right' : '';
      row.button.title = row.parameter.name + '　' +
        (value === undefined ? context : signed(value));
    }
  }

  highlight(selected, hovered) {
    for (const [id, { button }] of this.rows) {
      button.setAttribute('aria-pressed', String(selected === id));
      button.classList.toggle('is-hovered', id === hovered);
    }
  }

  grow(duration, fromGradients) {
    return [...this.rows].flatMap(([id, { minus, plus }]) => {
      const gradient = fromGradients?.get(id).gradient ?? 0;
      const length = magnitude(gradient, 'gradient');
      return [minus, plus].map((bar, index) => {
        const start = (index ? gradient > 0 : gradient < 0) ? length : 0;
        return bar.animate([{ transform: 'scaleX(' + start + ')' }, { transform: bar.style.transform }], duration);
      });
    });
  }
}

export function renderParameterChange(find, parameter, updates) {
  const title = find('parameter-name');
  const label = find('update-context');
  const change = find('parameter-change');
  if (!parameter) {
    title.textContent = '重みかバイアスを選ぼう';
    label.textContent = '';
    change.replaceChildren();
    return;
  }
  title.textContent = parameter.name + (parameter.kind === 'weight' ? ' の重み' : '');
  const pending = parameter.planned !== undefined;
  const completed = parameter.after !== undefined;
  let rows;
  if (pending) {
    label.textContent = '更新 ' + (updates + 1) + ' の予定';
    rows = [['現在値', format(parameter.value)], ['勾配', signed(parameter.gradient)],
      ['予定の更新量', signed(parameter.planned)]];
  } else if (completed) {
    label.textContent = '更新 ' + updates + ' の結果';
    rows = [['更新前', format(parameter.before)], ['更新量', signed(parameter.change)], ['更新後', format(parameter.after)]];
  } else {
    label.textContent = '更新前';
    rows = [['現在値', format(parameter.value)], ['更新量', '—'], ['更新後', '—']];
  }
  renderRows(change, rows);
  const delta = pending ? parameter.planned : parameter.change;
  const deltaIndex = pending ? 2 : 1;
  change.children[deltaIndex].dataset.sign = sign(delta);
}

export function renderHistories(find, history, parameter, lossHistory) {
  const parameterCanvas = find('parameter-history');
  const lossCanvas = find('history');
  parameterCanvas.hidden = !parameter;
  if (parameter) {
    parameterCanvas.setAttribute('aria-label', parameter.name + ' の値。更新0から更新' + history.at(-1).updates + 'まで');
    drawLearningCurve(parameterCanvas, history, 'value',
      [{ stroke: '#137567', dash: [], history }],
      { horizontal: 'updates', height: 140, value: sample => sample.parameters[parameter.column] });
  }
  if (lossHistory) {
    const point = drawLearningCurve(lossCanvas, lossHistory, 'loss',
      [{ key: 'train', stroke: '#694cbc', dash: [], history: lossHistory }], { horizontal: 'updates', height: 140 });
    if (point) {
      find('latest-loss').style.left = point.x + 'px';
      find('latest-loss').style.top = point.y + 'px';
    }
  }
}
