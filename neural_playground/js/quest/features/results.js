import { featuresById } from '../../core/input-features.js';
import { DISTRIBUTION_ORDER } from '../../core/dataset.js';
import { element } from '../presentation.js';
import { latestLab00Results } from './experiment.js';
import { featureComparisonPatterns, lab00Presets } from './presets.js';

const { experiments } = lab00Presets;
const models = { logistic: 'ロジスティック回帰', neural: 'ニューラルネットワーク' };
const labels = { reached: '到達', limit: '未到達', interrupted: '中断' };
const number = new Intl.NumberFormat('ja-JP');
const textOrder = new Intl.Collator('ja-JP', { numeric: true });
const featureNames = record => record.inputFeatures.map(id => featuresById.get(id).label).join('、');
export const accuracy = value => value == null ? '—' : (value * 100).toFixed(1) + '%';
export const loss = value => value == null ? '—' : value.toFixed(4);
export const formatCount = value => value == null ? '—' : number.format(value);

export function hiddenStructure(layers) {
  if (!layers.length) return '0層';
  if (layers.every(width => width === layers[0])) return layers.length + '層 × ' + layers[0];
  return layers.length + '層（' + layers.join(' → ') + '）';
}

function row(values) {
  const tr = element('tr', '');
  tr.append(...values.map((value, index) => {
    const cell = element(index === 0 ? 'th' : 'td', '', value);
    if (index === 0) cell.scope = 'row';
    return cell;
  }));
  return tr;
}

function cells(pattern, kind, record) {
  const prefix = [experiments[pattern].label, models[kind]];
  if (!record) return [...prefix, '未実施', ...Array(9).fill('—')];
  return [...prefix, labels[record.outcome],
    featureNames(record),
    hiddenStructure(record.hiddenLayers) + '（計 ' + record.hiddenNeurons + '個）',
    formatCount(record.parameters), accuracy(record.target), formatCount(record.reachedAt), formatCount(record.updates),
    accuracy(record.train.accuracy), accuracy(record.test.accuracy),
    loss(record.train.loss) + ' / ' + loss(record.test.loss)];
}

function table(columns, rows, label) {
  const region = element('div', 'lab00-table');
  region.tabIndex = 0;
  region.setAttribute('role', 'region');
  region.setAttribute('aria-label', label);
  const table = element('table', '');
  const headings = table.createTHead().insertRow();
  headings.append(...columns.map(label => Object.assign(element('th', '', label), { scope: 'col' })));
  table.createTBody().append(...rows);
  region.append(table);
  return region;
}

const columns = ['分布', 'モデル', '結果', '入力特徴量', '隠れ層', 'パラメータ数', '目標（訓練）',
  '到達までの更新回数', '実行した更新回数', '訓練正解率', 'テスト正解率', '損失（訓練／テスト）'];

const historyColumns = ['試行', ...columns.slice(0, -1), '訓練損失', 'テスト損失'];
const historySortKeys = [
  ({ trial }) => trial,
  ({ record }) => DISTRIBUTION_ORDER.indexOf(record.pattern),
  ({ record }) => models[record.kind],
  ({ record }) => labels[record.outcome],
  ({ record }) => featureNames(record),
  ({ record }) => record.hiddenLayers.length,
  ({ record }) => record.parameters,
  ({ record }) => record.target,
  ({ record }) => record.reachedAt,
  ({ record }) => record.updates,
  ({ record }) => record.train.accuracy,
  ({ record }) => record.test.accuracy,
  ({ record }) => record.train.loss,
  ({ record }) => record.test.loss,
];

export class Lab00History {
  constructor(host, records) {
    this.records = records;
    this.column = 0;
    this.ascending = false;
    this.empty = element('p', '', '実験を完了すると、ここに結果が記録されます。');
    this.region = table(historyColumns, [], '実験記録の全試行');
    this.body = this.region.querySelector('tbody');
    this.headers = Array.from(this.region.querySelectorAll('thead th'), (header, index) => {
      const button = element('button', 'lab00-sort', historyColumns[index]);
      const indicator = element('span', 'lab00-sort-indicator');
      indicator.setAttribute('aria-hidden', 'true');
      button.type = 'button';
      button.append(indicator);
      button.addEventListener('click', () => {
        this.ascending = this.column === index ? !this.ascending : true;
        this.column = index;
        this.refresh();
      });
      header.replaceChildren(button);
      return { header, indicator };
    });
    host.replaceChildren(this.empty, this.region);
  }

  refresh() {
    this.empty.hidden = this.records.length > 0;
    this.region.hidden = this.records.length === 0;
    for (const [index, { header, indicator }] of this.headers.entries()) {
      if (index === this.column) {
        header.setAttribute('aria-sort', this.ascending ? 'ascending' : 'descending');
        indicator.textContent = this.ascending ? '▲' : '▼';
      } else {
        header.removeAttribute('aria-sort');
        indicator.textContent = '↕';
      }
    }
    const key = historySortKeys[this.column];
    const direction = this.ascending ? 1 : -1;
    const trials = this.records.map((record, index) => ({ record, trial: index + 1 })).reverse();
    trials.sort((first, second) => {
      const a = key(first);
      const b = key(second);
      if (a == null) return b == null ? 0 : 1;
      if (b == null) return -1;
      return direction * (typeof a === 'number' ? a - b : textOrder.compare(a, b));
    });
    this.body.replaceChildren(...trials.map(({ record, trial }) => row([
      String(trial), ...cells(record.pattern, record.kind, record).slice(0, -1),
      loss(record.train.loss), loss(record.test.loss),
    ])));
  }
}

function comparisonBars(pattern, pair) {
  const card = element('section', 'lab00-bars');
  card.append(element('h3', '', experiments[pattern].label));
  const target = pair.find(Boolean)?.target ?? experiments[pattern].targetTrainAccuracy ?? lab00Presets.targetTrainAccuracy;
  card.append(element('p', '', '目標訓練正解率 ' + accuracy(target)));
  const reached = pair.filter(result => result?.outcome === 'reached');
  const max = Math.max(1, ...reached.map(result => result.reachedAt));
  for (const [index, [kind, name]] of Object.entries(models).entries()) {
    const result = pair[index];
    const group = element('div', 'lab00-bar-row');
    group.append(element('span', '', name));
    if (result?.outcome === 'reached') {
      const track = element('span', 'lab00-bar-track');
      track.setAttribute('aria-hidden', 'true');
      const bar = element('span', 'lab00-bar ' + kind);
      bar.style.width = 100 * result.reachedAt / max + '%';
      track.append(bar);
      group.append(track, element('strong', '', formatCount(result.reachedAt) + '回'));
    } else {
      group.append(element('strong', '', result ? '未到達（' + formatCount(result.updates) + '回更新）' : '未実施'));
    }
    card.append(group);
  }
  return card;
}

export function previousLab00Result(pattern, records) {
  const result = latestLab00Results(records).get(pattern + '/logistic');
  if (!result) return '実験Aの' + experiments[pattern].label + 'は未実施です。';
  const count = formatCount(result.updates) + '回';
  const outcome = result.outcome === 'reached' ? count + 'の更新で到達' : '未到達（' + count + '更新）';
  return '実験Aの' + experiments[pattern].label + '　' + outcome + ' ／ パラメータ ' +
    result.parameters + ' 個 ／ 訓練 ' + accuracy(result.train.accuracy) +
    ' ／ テスト ' + accuracy(result.test.accuracy);
}

export function renderLab00Comparison(tableHost, chartHost, records) {
  const latest = latestLab00Results(records);
  const rows = [];
  const charts = [];
  const patterns = DISTRIBUTION_ORDER.filter(pattern => pattern === 'spiral' || featureComparisonPatterns.includes(pattern));
  for (const pattern of patterns) {
    const pair = Object.keys(models).map(kind => {
      const result = latest.get(pattern + '/' + kind);
      rows.push(row(cells(pattern, kind, result)));
      return result;
    });
    charts.push(comparisonBars(pattern, pair));
  }
  tableHost.replaceChildren(table(columns, rows, '分布別のモデル比較'));
  chartHost.replaceChildren(...charts);
}
