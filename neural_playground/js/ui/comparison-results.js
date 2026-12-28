import { modelSummary } from '../core/comparison.js';
import { STAT_METRICS, trialSummary } from '../core/repeated-experiment.js';
import { drawTrialPlot } from '../visualization/trial-plot.js';

export function formatLoss(value) {
  if (value === null) return '対象なし';
  return value >= 1000 || (value > 0 && value < 0.001) ? value.toExponential(3) : value.toFixed(4);
}

export function formatAccuracy(value) {
  return value === null ? '対象なし' : (value * 100).toFixed(1) + '%';
}

function accuracyWithCount(group) {
  return group.accuracy === null ? '対象なし' : formatAccuracy(group.accuracy) + '（' + group.correct + ' / ' + group.count + ' 件）';
}

export function tableRow(values, { header = true, different = false } = {}) {
  const row = document.createElement('tr');
  if (different) row.className = 'different';
  for (const [index, value] of values.entries()) {
    const cell = document.createElement(header && index === 0 ? 'th' : 'td');
    if (cell.tagName === 'TH') cell.scope = 'row';
    cell.textContent = value;
    row.append(cell);
  }
  return row;
}

export function modelMetricsTable(table, metrics) {
  table.replaceChildren(...['train', 'test'].map(key => tableRow([
    key === 'train' ? '学習用' : 'テスト用', formatLoss(metrics[key].loss), accuracyWithCount(metrics[key]),
  ])));
}

const STRUCTURE_ROWS = [
  ['入力特徴量', ({ state }) => state.network.features.map(feature => feature.label).join('、')],
  ['隠れ層の構成', ({ state }) => state.network.hiddenLayers.join(' → ') || '隠れ層なし'],
  ['隠れ層数', ({ state }) => state.network.hiddenLayers.length],
  ['隠れ層の総ニューロン数', (_, summary) => summary.hiddenNeurons],
  ['重みの総数', (_, summary) => summary.weights],
  ['バイアスの総数', (_, summary) => summary.biases],
  ['学習可能なパラメータ数', (_, summary) => summary.parameters],
  ['隠れ層の活性化関数', ({ state }) => state.network.hiddenLayers.length ? state.network.activation : '隠れ層なし'],
  ['重み初期化シード', ({ state }) => state.weightSeed],
  ['重み初期化方式', ({ state }) => state.network.initialization === 'legacy' ? 'Phase 01' : '活性化関数に応じて初期化'],
  ['学習率', ({ state, overrides }) => state.training.learningRate + (overrides ? '（個別）' : '（共通）')],
  ['バッチサイズ', ({ state, overrides }) => state.training.batchSize + (overrides ? '（個別）' : '（共通）')],
  ['更新回数', ({ trainer }) => trainer.updates],
  ['エポック数', ({ trainer }) => trainer.epochs],
];

export function comparisonTable(table, models, metrics) {
  const summaries = models.map(model => modelSummary(model.state.network));
  const conditions = STRUCTURE_ROWS.map(([label, value]) => {
    const values = models.map((model, index) => value(model, summaries[index]));
    return tableRow([label, ...values], { different: values[0] !== values[1] });
  });
  const baselineSame = JSON.stringify(models[0].trainer.initialParameters) === JSON.stringify(models[1].trainer.initialParameters);
  const baseline = baselineSame ? 'A・Bで一致' : 'A・Bで異なる';
  conditions.push(tableRow(['初期パラメータ', baseline, baseline], { different: !baselineSame }));
  const results = STAT_METRICS.map(({ group, field, label }) =>
    tableRow([label, ...metrics.map(result => field === 'loss' ? formatLoss(result[group].loss) : accuracyWithCount(result[group]))]));
  table.replaceChildren(...conditions, ...results);
}

export function renderTrialResults(root, report) {
  const select = selector => root.querySelector(selector);
  select('#cmp-trials-result').hidden = !report?.rows.length;
  const progress = select('#cmp-repeat-progress');
  if (!report) {
    progress.textContent = '';
    return;
  }
  const { rows, conditions, status } = report;
  const errors = rows.filter(row => row.error).length;
  const statusLabel = { running: '実行中', complete: '完了', cancelled: '中止' }[status];
  progress.textContent = statusLabel + ' · ' + rows.length + ' / ' + conditions.seeds.length * 2 +
    ' 試行 · 数値異常 ' + errors + ' 件（データ ' + conditions.common.dataset.count +
    ' 件、各試行 ' + conditions.epochs + ' エポック）';
  if (!rows.length) return;
  drawTrialPlot(select('#cmp-trials-loss'), rows, 'loss');
  drawTrialPlot(select('#cmp-trials-accuracy'), rows, 'accuracy');
  select('#cmp-trial-summary').replaceChildren(...[0, 1].flatMap(model => STAT_METRICS.map(metric => {
    const { count, mean, min, max, sd } = trialSummary(rows, model, metric);
    const format = metric.field === 'loss' ? formatLoss : formatAccuracy;
    return tableRow(['AB'[model], metric.label, format(mean), format(min), format(max), format(sd), count]);
  })));
  select('#cmp-trial-rows').replaceChildren(...rows.map(row => tableRow([
    'AB'[row.model], row.seed, row.epoch, formatLoss(row.train.loss), formatLoss(row.test.loss),
    formatAccuracy(row.train.accuracy), formatAccuracy(row.test.accuracy), row.error ?? '完了',
  ])));
}
