import { ComparisonExperiment, comparisonDocument, modelConditions, modelSummary, readComparison } from './comparison.js';
import { parseExperimentJSON } from './experiment-state.js';

export const MEMO_FIELDS = {
  title: '実験タイトル', purpose: '実験の目的', changed: '変更した条件', fixed: '固定した条件',
  observation: '観察された現象', teaching: '教材化する際の注意点', note: '自由記述メモ',
};

export const DEFAULT_DISPLAY = Object.freeze({
  wide: false, background: 'probability', points: 'all', mistakes: false, network: true, series: Object.freeze([true, true, true, true]),
});
export const FEATURES = ['curves', 'table', 'difference', 'repeat'];
export const ACTIONS = ['train', 'common', 'modelA', 'modelB', 'display', 'repeat', 'transfer'];

function chosenKeys(values, supported) {
  if (!Array.isArray(values) || !values.every(value => supported.includes(value))) {
    throw new Error('シナリオの表示機能または操作項目が不正です。');
  }
  return [...new Set(values)];
}

function readDisplay(display = DEFAULT_DISPLAY) {
  const wide = display?.wide === undefined ? DEFAULT_DISPLAY.wide : display.wide;
  const network = display?.network === undefined ? DEFAULT_DISPLAY.network : display.network;
  if (!['probability', 'regions', 'boundary'].includes(display?.background) ||
      !['all', 'train', 'test', 'none'].includes(display?.points) || typeof display.mistakes !== 'boolean' ||
      typeof wide !== 'boolean' || typeof network !== 'boolean' || !Array.isArray(display.series) || display.series.length !== 4 ||
      !display.series.every(value => typeof value === 'boolean')) {
    throw new Error('比較画面の初期表示条件を確認してください。');
  }
  return { wide, background: display.background, points: display.points, mistakes: display.mistakes, network, series: [...display.series] };
}

function readMemo(memo) {
  return Object.fromEntries(Object.keys(MEMO_FIELDS).map(key => [key, typeof memo?.[key] === 'string' ? memo[key] : '']));
}

function checkEpoch(epoch) {
  if (!Number.isSafeInteger(epoch) || epoch < 1 || epoch > 10000) {
    throw new Error('停止する累積エポック数は 1〜10000 を指定してください。');
  }
  return epoch;
}

function readReport(report) {
  if (report === null || report === undefined) return null;
  const { conditions, rows, status } = report;
  if (!conditions || !Array.isArray(conditions.models) || conditions.models.length !== 2 ||
      !Array.isArray(conditions.seeds) || ![3, 5, 10].includes(conditions.seeds.length) ||
      !conditions.seeds.every(seed => Number.isInteger(seed) && seed >= 0 && seed <= 4294967295) ||
      !Array.isArray(rows) || rows.length > conditions.seeds.length * 2 ||
      !['running', 'cancelled', 'complete'].includes(status) ||
      (status === 'complete' && rows.length !== conditions.seeds.length * 2)) {
    throw new Error('反復実験の保存結果が不正です。');
  }
  checkEpoch(conditions.epochs);
  const experiment = new ComparisonExperiment(conditions.common, conditions.models);
  for (const [index, row] of rows.entries()) {
    if (row?.model !== index % 2 || row.seed !== conditions.seeds[Math.floor(index / 2)] ||
        !Number.isSafeInteger(row.epoch) || row.epoch < 0 || row.epoch > conditions.epochs ||
        !Number.isSafeInteger(row.updates) || row.updates < 0 ||
        !(typeof row.error === 'string' || (row.error === null && row.epoch === conditions.epochs))) {
      throw new Error('反復実験の試行記録が不正です。');
    }
    for (const group of ['train', 'test']) {
      const { loss, accuracy, count, correct } = row[group] ?? {};
      if (count !== experiment.data[group].length || !Number.isSafeInteger(correct) || correct < 0 || correct > count ||
          (count && !(row.error && loss === null && accuracy === null) ?
            (!Number.isFinite(loss) || loss < 0 || accuracy !== correct / count) : (loss !== null || accuracy !== null))) {
        throw new Error('反復実験の評価値が不正です。');
      }
    }
  }
  return { conditions, rows, status: status === 'running' ? 'cancelled' : status };
}

export function makeSnapshot(comparison, { memo, display, stopEpoch, report, policy }) {
  return comparisonDocument(comparison, { memo, display, stopEpoch, report, policy });
}

export function makeScenario(comparison, { id, title, display, stopEpoch, fixed = [] }) {
  const fixedItems = chosenKeys(fixed, ACTIONS);
  return {
    kind: 'classification-scenario', version: 1,
    id: id.trim() || 'comparison-experiment', title: title.trim() || '比較実験',
    mode: 'comparison',
    common: comparison.common,
    models: comparison.models.map(model => ({ ...modelConditions(model), parameters: model.trainer.initialParameters })),
    display: readDisplay(display), features: [...FEATURES],
    allowed: ACTIONS.filter(action => !fixedItems.includes(action)), fixed: fixedItems,
    stopEpoch: checkEpoch(stopEpoch),
    lesson: { objectives: [], before: '', instructions: '', observe: '', after: '', explanation: '' },
  };
}

function readPolicy(policy) {
  if (!policy) return null;
  const features = chosenKeys(policy.features, FEATURES);
  const fixed = chosenKeys(policy.fixed, ACTIONS);
  const allowed = chosenKeys(policy.allowed, ACTIONS).filter(action => !fixed.includes(action));
  const stopEpoch = policy.stopEpoch === undefined ? undefined : checkEpoch(policy.stopEpoch);
  return { features, fixed, allowed, stopEpoch };
}

export function readComparisonFile(source) {
  const document = parseExperimentJSON(source);
  if (document?.kind === 'classification-scenario') {
    if (document.version !== 1 || document.mode !== 'comparison' ||
        typeof document.id !== 'string' || typeof document.title !== 'string' || !document.common ||
        !Array.isArray(document.models) || document.models.length !== 2 ||
        !document.models.every(model => Array.isArray(model?.parameters))) {
      throw new Error('比較シナリオのJSON形式を確認してください。');
    }
    return {
      comparison: new ComparisonExperiment(document.common, document.models),
      display: readDisplay(document.display), stopEpoch: checkEpoch(document.stopEpoch),
      memo: readMemo({ title: document.title }), report: null, policy: readPolicy(document),
    };
  }
  const policy = readPolicy(document.policy);
  return {
    comparison: readComparison(document), display: readDisplay(document.display), memo: readMemo(document.memo),
    stopEpoch: policy?.stopEpoch ?? checkEpoch(document.stopEpoch ?? 60), report: readReport(document.report), policy,
  };
}

export function csv(rows) {
  return rows.map(row => row.map(value => {
    let text = String(value ?? '');
    if (typeof value === 'string' && /^[=+\-@\r\n\t]/.test(text)) text = "'" + text;
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }).join(',')).join('\r\n');
}

export function comparisonCsv(comparison) {
  const document = comparisonDocument(comparison);
  const { pattern, count, noise, seed, splitSeed, trainRatio } = document.common.dataset;
  return csv([
    ['model', 'pattern', 'data_count', 'noise', 'data_seed', 'split_seed', 'train_ratio', 'threshold',
      'hidden_layers', 'hidden_layer_count', 'hidden_neurons', 'weights', 'biases', 'parameters', 'activation',
      'initialization', 'weight_seed', 'learning_rate', 'batch_size', 'overrides', 'shuffle_seed', 'updates', 'epochs',
      'train_loss', 'test_loss', 'train_accuracy', 'test_accuracy', 'train_correct', 'train_count', 'test_correct', 'test_count'],
    ...document.models.map(({ experiment, overrides }, index) => {
      const { model, training, checkpoint } = experiment;
      const { train, test } = document.results[index];
      const summary = modelSummary(comparison.models[index].state.network);
      return [
        'AB'[index], pattern, count, noise, seed, splitSeed, trainRatio, document.common.threshold,
        JSON.stringify(model.hiddenLayers), model.hiddenLayers.length, summary.hiddenNeurons,
        summary.weights, summary.biases, summary.parameters, model.activation, model.initialization, model.weightSeed,
        training.learningRate, training.batchSize, Boolean(overrides), training.shuffleSeed, checkpoint.updates, checkpoint.epochs,
        train.loss, test.loss, train.accuracy, test.accuracy, train.correct, train.count, test.correct, test.count,
      ];
    }),
  ]);
}

export function comparisonHistoryCsv(comparison) {
  return csv([
    ['model', 'epoch', 'updates', 'train_loss', 'test_loss', 'train_accuracy', 'test_accuracy'],
    ...comparison.models.flatMap(({ trainer }, index) => trainer.history.map(({ epoch, updates, train, test }) =>
      ['AB'[index], epoch, updates, train.loss, test.loss, train.accuracy, test.accuracy])),
  ]);
}

export function trialsCsv({ rows }) {
  return csv([
    ['model', 'seed', 'epochs', 'updates', 'train_loss', 'test_loss', 'train_accuracy', 'test_accuracy', 'error'],
    ...rows.map(({ model, seed, epoch, updates, train, test, error }) =>
      ['AB'[model], seed, epoch, updates, train.loss, test.loss, train.accuracy, test.accuracy, error]),
  ]);
}
