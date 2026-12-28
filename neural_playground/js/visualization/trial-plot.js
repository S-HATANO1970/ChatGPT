const SVG = 'http://www.w3.org/2000/svg';
export const MODEL_COLORS = ['#694cbc', '#b6502c'];

function element(tag, attributes, label) {
  const item = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attributes)) item.setAttribute(key, value);
  if (label !== undefined) item.textContent = label;
  return item;
}

export function drawTrialPlot(container, rows, metric, { group = 'test', mean = [], stack = false, groupLabel = 'テスト' } = {}) {
  const values = rows.filter(row => !row.error && Number.isFinite(row[group][metric]));
  if (!values.length) {
    container.textContent = '表示できる試行がありません。';
    return;
  }
  const max = metric === 'loss' ? Math.max(0.01, ...values.map(row => row[group].loss)) : 1;
  const mapX = value => 35 + value / max * 368;
  const bins = new Map();
  let layers = 0;
  const positions = values.map(row => {
    const key = row.model + ':' + Math.round(mapX(row[group][metric]) / 8);
    const level = bins.get(key) ?? 0;
    bins.set(key, level + 1);
    layers = Math.max(layers, level);
    return level;
  });
  const lane = stack ? Math.max(34, 18 + layers * 9) : 34;
  const height = 76 + lane * 2 - 34;
  const plotBottom = height - 30;
  const svg = element('svg', { viewBox: '0 0 420 ' + height, role: 'img',
    'aria-label': '各モデルの' + groupLabel + (metric === 'loss' ? '損失' : '正解率') + 'のドットプロット' });
  const mapY = model => 26 + (lane - 34) / 2 + model * lane;
  for (const [index, letter] of [...'AB'].entries()) {
    const y = mapY(index);
    svg.append(element('text', { x: 12, y: y + 4, class: 'plot-text' }, letter));
    svg.append(element('line', { x1: mapX(0), x2: mapX(max), y1: y, y2: y, class: 'plot-grid' }));
    if (Number.isFinite(mean[index])) svg.append(element('line', {
      x1: mapX(mean[index]), x2: mapX(mean[index]), y1: y - lane / 2 + 4, y2: y + lane / 2 - 4,
      stroke: MODEL_COLORS[index], 'stroke-width': 2, 'stroke-dasharray': '4 2',
    }));
  }
  for (const fraction of [0, 0.25, 0.5, 0.75, 1]) {
    const value = fraction * max;
    const x = mapX(value);
    const text = metric === 'accuracy' ? value * 100 + '%' : Number(value.toPrecision(2));
    svg.append(element('line', { x1: x, x2: x, y1: 10, y2: plotBottom, class: 'plot-grid' }));
    svg.append(element('text', { x, y: height - 13, 'text-anchor': 'middle', class: 'plot-text' }, text));
  }
  const ranks = [0, 0];
  for (const [index, row] of values.entries()) {
    const value = row[group][metric];
    const x = mapX(value);
    const level = positions[index];
    const y = mapY(row.model) + (stack ? Math.ceil(level / 2) * (level % 2 ? -9 : 9) : (ranks[row.model]++ % 5 - 2) * 3);
    const dot = element('circle', { cx: x, cy: y, r: 4.2, fill: MODEL_COLORS[row.model], stroke: 'white' });
    dot.append(element('title', {}, 'モデル' + 'AB'[row.model] + '｜シード ' + row.seed + '｜' +
      (metric === 'accuracy' ? (100 * value).toFixed(1) + '%' : value.toPrecision(5))));
    svg.append(dot);
  }
  container.replaceChildren(svg);
}
