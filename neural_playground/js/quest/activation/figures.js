import { ACTIVATIONS } from '../../core/activations.js';
import { DOMAIN } from '../../core/dataset.js';
import { POINT_COLORS } from '../../visualization/decision-map.js';
import { svgElement as svg } from '../../visualization/svg-element.js';

export const activationOptions = [
  ['Linear', '活性化なし（Identity）', '入力をそのまま出力する'],
  ['ReLU', 'ReLU', '負の値を0にし、正の値はそのまま出力する'],
  ['Sigmoid', 'Sigmoid', '入力を0〜1の範囲に滑らかに変換する'],
  ['Tanh', 'Tanh', '入力を−1〜1の範囲に滑らかに変換する'],
];

const SCALE = 3;
const ORIGIN = [80, 39];
const UNIT = [19, 10];
const graphColors = ['#6143ad', '#127e70'];

export function activationGraph(keys) {
  const graph = svg('svg', { viewBox: '0 0 160 82', class: 'quest-function-graph', 'aria-hidden': 'true' });
  const [x, y] = ORIGIN;
  graph.append(
    svg('path', { d: 'M19 39H143M80 72V5', class: 'quest-graph-axis' }),
    svg('text', { x: 147, y: 43 }, 'z'),
    svg('text', { x: 86, y: 12 }, 'f(z)'),
    svg('text', { x: 70, y: 51 }, '0'),
    svg('text', { x: 12, y: 52 }, '−3'),
    svg('text', { x: 133, y: 52 }, '3'),
    svg('circle', { cx: x, cy: y, r: 1.5, fill: '#706784' }),
  );
  keys.forEach((key, index) => {
    const apply = ACTIVATIONS[key].apply;
    const pairs = Array.from({ length: 101 }, (_, step) => {
      const value = SCALE * (step / 50 - 1);
      return (x + UNIT[0] * value).toFixed(2) + ',' + (y - UNIT[1] * apply(value)).toFixed(2);
    });
    graph.append(svg('polyline', { points: pairs.join(' '), fill: 'none', stroke: graphColors[index], 'stroke-width': 2.2 }));
  });
  return graph;
}

export function datasetThumbnail(points) {
  const chart = svg('svg', { viewBox: '0 0 92 92', class: 'quest-scatter', 'aria-hidden': 'true' });
  chart.append(svg('rect', { x: 4, y: 4, width: 84, height: 84, rx: 4, class: 'quest-scatter-frame' }));
  chart.append(svg('path', { d: 'M4 46H88M46 4V88', class: 'quest-graph-axis' }));
  for (const { x1, x2, label } of points) {
    chart.append(svg('circle', {
      cx: 46 + 40 * x1 / DOMAIN, cy: 46 - 40 * x2 / DOMAIN,
      r: 1.9, fill: POINT_COLORS[label], opacity: 0.84,
    }));
  }
  return chart;
}
