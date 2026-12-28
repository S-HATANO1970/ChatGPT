import { paintField, traceBoundary } from '../../visualization/fields.js';
import { svgElement as svg } from '../../visualization/svg-element.js';
import { format } from '../presentation.js';
import { measureRegression, predict } from './model.js';
import { regression, regressionData } from './presets.js';

const bounds = { left: 56, top: 16, width: 384, height: 190 };
const { left, top, width, height } = bounds;
const bottom = top + height;
const right = left + width;
const size = 65;
const lossColors = [[224, 247, 238], [207, 189, 231], [123, 93, 175]];
const mix = (a, b, fraction) => a + (b - a) * fraction;
const ticks = (range, divisions) =>
  Array.from({ length: divisions + 1 }, (_, index) => mix(...range, index / divisions));

const line = (x1, y1, x2, y2, className, attrs = {}) =>
  svg('line', { x1, y1, x2, y2, class: className, ...attrs });
const circle = (cx, cy, r, className) => svg('circle', { cx, cy, r, class: className });
const path = (points, className) =>
  svg('path', { d: points.map(([x, y], index) => (index ? 'L' : 'M') + x + ',' + y).join(' '), class: className });

function chart(key, label, xRange, yRange, xLabel, yLabel, xTicks = ticks(xRange, 4), yTicks = ticks(yRange, 4)) {
  const root = svg('svg', { viewBox: '0 0 460 244', role: 'img', 'aria-label': label, class: 'optimization-chart' });
  const defs = svg('defs', {});
  const clip = svg('clipPath', { id: key + '-clip' });
  clip.append(svg('rect', { x: left, y: top, width, height }));
  const marker = svg('marker', { id: key + '-arrow', viewBox: '0 0 10 10', refX: 8, refY: 5,
    markerWidth: 8, markerHeight: 8, markerUnits: 'userSpaceOnUse', orient: 'auto' });
  marker.append(svg('path', { d: 'M 0 0 L 10 5 L 0 10 Z', class: 'optimization-arrowhead' }));
  defs.append(clip, marker);
  const grid = svg('g', {});
  const background = svg('g', { 'clip-path': 'url(#' + key + '-clip)' });
  const plot = svg('g', { 'clip-path': 'url(#' + key + '-clip)' });
  root.append(defs, background, grid, plot);
  const x = value => left + width * (value - xRange[0]) / (xRange[1] - xRange[0]);
  const y = value => bottom - height * (value - yRange[0]) / (yRange[1] - yRange[0]);
  for (const value of xTicks) {
    grid.append(line(x(value), top, x(value), bottom, 'optimization-gridline'),
      svg('text', { x: x(value), y: bottom + 15, 'text-anchor': 'middle' }, format(value)));
  }
  for (const value of yTicks) {
    grid.append(line(left, y(value), right, y(value), 'optimization-gridline'),
      svg('text', { x: left - 8, y: y(value) + 4, 'text-anchor': 'end' }, format(value)));
  }
  grid.append(svg('rect', { x: left, y: top, width, height, class: 'optimization-axis' }),
    svg('text', { x: (left + right) / 2, y: 239, 'text-anchor': 'middle' }, xLabel),
    svg('text', { transform: 'translate(15 ' + (top + height / 2) + ') rotate(-90)', 'text-anchor': 'middle' }, yLabel));
  return { root, plot, background, x, y, arrow: { 'marker-end': 'url(#' + key + '-arrow)' } };
}

export function regressionChart(key) {
  const { root, plot, x, y } = chart(key, '実測値と現在の回帰直線、各点の残差', [-2, 2], [-8, 8], '入力 x', '実測値・予測値');
  const values = [-2, 2];
  return {
    root,
    draw(state) {
      plot.replaceChildren(...regressionData.map(point =>
        line(x(point.x), y(point.y), x(point.x), y(predict(point.x, state)), 'optimization-residual')),
      path(values.map(value => [x(value), y(predict(value, state))]), 'optimization-fit'),
      ...regressionData.map(point => {
        const prediction = predict(point.x, state);
        const group = svg('g', {});
        group.append(svg('title', {}, 'x ' + format(point.x) + ' ／ 実測 ' + format(point.y) +
          ' ／ 予測 ' + format(prediction) + ' ／ 残差（実測 − 予測） ' + format(point.y - prediction)),
        circle(x(point.x), y(prediction), 3, 'optimization-prediction'),
        circle(x(point.x), y(point.y), 4.4, 'optimization-data'));
        return group;
      }));
    },
  };
}

export function lossChart(fitBias, place, { key = fitBias ? 'optimization-contour' : 'optimization-loss',
  weight = regression.weight, marks = [-2, -1, 0, 1, 2, 2.5] } = {}) {
  const lossAt = w => measureRegression({ w, b: regression.fixedBias }).loss;
  const lossMax = Math.ceil(Math.max(...weight.map(lossAt)) / 4) * 4;
  const { root, plot, background, x, y, arrow } = chart(key,
    fitBias ? '重みとバイアスに対する損失の等高線図' : '重みに対する損失、接線と更新経路',
    weight, fitBias ? regression.bias : [0, lossMax], '重み w', fitBias ? 'バイアス b' : '損失（MSE）', marks);
  const point = state => [x(state.w), y(fitBias ? state.b : state.loss)];
  const sampleCurve = (from, to, divisions) =>
    ticks([from, to], divisions).map(w => [x(w), y(lossAt(w))]);
  let legend;
  if (fitBias) {
    legend = addContours(background, x, y);
    bindPointer(root, place);
  } else {
    background.append(path(sampleCurve(...weight, 100), 'optimization-fit'));
  }
  return {
    root, legend,
    draw(run, animate) {
      const { current, history } = run;
      const [cx, cy] = point(current);
      const before = history.at(-2);
      const children = [];
      let motion;
      if (before) {
        const route = fitBias ? history.map(point) :
          history.slice(1).flatMap((state, index) => sampleCurve(history[index].w, state.w, 8));
        children.push(path(route, 'optimization-trail'),
          ...history.slice(0, -1).map((state, index) => {
            const dot = circle(...point(state), state === before ? 5 : 3, 'optimization-past');
            dot.append(svg('title', {}, '更新 ' + index + ' ／ w ' + format(state.w) +
              ' ／ b ' + format(state.b) + ' ／ MSE ' + format(state.loss)));
            return dot;
          }));
        if (animate) {
          const travel = fitBias ? [point(before), point(current)] : sampleCurve(before.w, current.w, 10);
          const bead = circle(0, 0, 4, 'optimization-motion');
          motion = svg('animateMotion', { path: path(travel, '').getAttribute('d'), dur: '0.28s', begin: 'indefinite' });
          bead.append(motion);
          children.push(bead);
        }
      }
      if (!fitBias) {
        const tangent = w => current.loss + current.dw * (w - current.w);
        const tangentEnds = [current.w - 0.55, current.w + 0.55];
        children.push(path(tangentEnds.map(w => [x(w), y(tangent(w))]), 'optimization-tangent'));
      }
      if (!run.converged) {
        const dx = x(current.w - current.dw) - cx;
        const dy = fitBias ? y(current.b - current.db) - cy : 0;
        const scale = 42 / Math.hypot(dx, dy);
        children.push(line(cx, cy, cx + dx * scale, cy + dy * scale, 'optimization-direction', arrow));
      }
      children.push(circle(cx, cy, 5.6, 'optimization-current'));
      plot.replaceChildren(...children);
      motion?.beginElement();
    },
  };
}

function addContours(background, x, y) {
  const columns = ticks(regression.weight, size - 1);
  const rows = ticks(regression.bias, size - 1).reverse();
  const values = rows.flatMap(b => columns.map(w => measureRegression({ w, b }).loss));
  const max = Math.max(...values);
  const levels = [0.25, 0.75, 1.5, 3, 5, 8, 12, 16].filter(level => level < max);
  const canvas = document.createElement('canvas');
  paintField(canvas, values, size, { min: 0, max, colors: lossColors });
  background.append(svg('image', { href: canvas.toDataURL(), x: left - width / (2 * (size - 1)),
    y: top - height / (2 * (size - 1)), width: width * size / (size - 1),
    height: height * size / (size - 1), preserveAspectRatio: 'none' }));
  for (const level of levels) {
    const commands = [];
    const trace = (command, u, v) => commands.push(command + x(mix(...regression.weight, u)) + ',' +
      y(mix(regression.bias[1], regression.bias[0], v)));
    traceBoundary({ moveTo: (u, v) => trace('M', u, v), lineTo: (u, v) => trace('L', u, v) },
      values, size, level, 0, 0, 1);
    background.append(svg('path', { d: commands.join(' '), class: 'optimization-contour' }));
  }
  return { max, colors: lossColors.map(color => 'rgb(' + color.join(' ') + ')') };
}

function bindPointer(root, place) {
  const target = svg('rect', { x: left, y: top, width, height, class: 'optimization-contour-target' });
  root.insertBefore(target, root.lastElementChild);
  root.classList.add('optimization-contour-input');
  root.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    const point = position(event);
    if (!point || point.x < left || point.x > right || point.y < top || point.y > bottom) return;
    root.setPointerCapture(event.pointerId);
    update(point);
  });
  root.addEventListener('pointermove', event => {
    if (root.hasPointerCapture(event.pointerId)) update(position(event));
  });

  function position(event) {
    const inverse = root.getScreenCTM()?.inverse();
    return inverse ? new DOMPoint(event.clientX, event.clientY).matrixTransform(inverse) : null;
  }

  function update(point) {
    if (!point) return;
    const unit = fraction => Math.min(1, Math.max(0, fraction));
    place(mix(...regression.weight, unit((point.x - left) / width)),
      mix(...regression.bias, unit((bottom - point.y) / height)));
  }
}
