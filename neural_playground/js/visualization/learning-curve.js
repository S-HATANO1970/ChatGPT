const SERIES = [
  { key: 'train', stroke: '#694cbc', dash: [] },
  { key: 'test', stroke: '#ac5227', dash: [5, 3] },
];

function conciseNumber(value) {
  const magnitude = Math.abs(value);
  return magnitude >= 1000 || (magnitude > 0 && magnitude < 0.01) ? value.toExponential(1) : String(Number(value.toFixed(2)));
}

// Keep the actual minimum and maximum sample in each horizontal pixel column.
function visibleSamples(history, value, columns) {
  if (history.length <= columns * 2) return history;
  const selected = [history[0]];
  const last = history.length - 1;
  for (let column = 0; column < columns; column++) {
    const start = Math.max(1, Math.floor(column * last / columns));
    const end = Math.floor((column + 1) * last / columns);
    let low = start;
    let high = start;
    for (let index = start + 1; index < end; index++) {
      const current = value(history[index]);
      if (current < value(history[low])) low = index;
      if (current > value(history[high])) high = index;
    }
    selected.push(history[Math.min(low, high)]);
    if (low !== high) selected.push(history[Math.max(low, high)]);
  }
  selected.push(history[last]);
  return selected;
}

export function drawLearningCurve(canvas, history, metric, comparisonSeries,
  { horizontal = 'epoch', horizontalLabel, height = 180, value, cursor } = {}) {
  const width = canvas.clientWidth;
  if (width < 100) return;
  const ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const context = canvas.getContext('2d');
  context.scale(ratio, ratio);
  const left = 47;
  const top = 13;
  const plotWidth = width - left - 16;
  const plotHeight = height - top - 39;
  const series = comparisonSeries ?? SERIES.map(entry => ({ ...entry, history }));
  const xMax = Math.max(1, history.at(-1)[horizontal], ...series.map(entry => entry.history.at(-1)[horizontal]));
  let yMin = 0;
  let yMax = 1;
  if (value) {
    yMin = Infinity;
    yMax = -Infinity;
    for (const sample of history) {
      const number = value(sample);
      yMin = Math.min(yMin, number);
      yMax = Math.max(yMax, number);
    }
    const padding = (yMax - yMin || Math.max(Math.abs(yMax), 0.1)) * 0.1;
    yMin -= padding;
    yMax += padding;
  } else if (metric === 'loss') {
    yMax = 0.01;
    for (const entry of series) {
      for (const sample of entry.history) yMax = Math.max(yMax, sample[entry.key].loss ?? 0);
    }
  }
  const mapX = epoch => left + plotWidth * epoch / xMax;
  const mapY = value => top + plotHeight * (yMax - value) / (yMax - yMin);

  context.font = '11px "Segoe UI", sans-serif';
  context.fillStyle = '#625c75';
  context.strokeStyle = '#e5e2ed';
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (let tick = 0; tick <= 4; tick++) {
    const value = yMin + (yMax - yMin) * tick / 4;
    const y = mapY(value);
    context.beginPath();
    context.moveTo(left, y);
    context.lineTo(left + plotWidth, y);
    context.stroke();
    context.fillText(metric === 'accuracy' ? (value * 100) + '%' : conciseNumber(value), left - 6, y);
  }
  const tickCount = Math.min(4, xMax);
  context.textAlign = 'center';
  for (let tick = 0; tick <= tickCount; tick++) {
    const epoch = Math.floor(tick * xMax / tickCount);
    context.fillText(epoch, mapX(epoch), top + plotHeight + 11);
  }
  context.fillText(horizontalLabel ?? (horizontal === 'updates' ? '更新回数' : 'エポック数'), left + plotWidth / 2, height - 6);
  let latestPoint;
  for (const { key, stroke, dash, history: records } of series) {
    const read = value ?? (sample => sample[key][metric]);
    if (read(records[0]) === null) continue;
    const samples = visibleSamples(records, read, Math.floor(plotWidth));
    context.beginPath();
    context.setLineDash(dash);
    context.strokeStyle = stroke;
    context.fillStyle = stroke;
    context.lineWidth = 2;
    for (const [index, sample] of samples.entries()) {
      const x = mapX(sample[horizontal]);
      const y = mapY(read(sample));
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.stroke();
    const last = samples.at(-1);
    latestPoint = { x: mapX(last[horizontal]), y: mapY(read(last)) };
    context.beginPath();
    context.arc(latestPoint.x, latestPoint.y, 2.6, 0, 2 * Math.PI);
    context.fill();
  }
  if (cursor !== undefined) {
    context.setLineDash([]);
    context.strokeStyle = '#694cbc';
    context.lineWidth = 1.6;
    context.beginPath();
    context.moveTo(mapX(cursor), top);
    context.lineTo(mapX(cursor), top + plotHeight);
    context.stroke();
    return { ...latestPoint, positionAt: x => Math.max(0, Math.min(xMax, (x - left) * xMax / plotWidth)) };
  }
  return latestPoint;
}
