import { evaluateModel } from '../../core/metrics.js';
import { CoursePlot, accuracyText, formatLoss, classLegend } from '../../course/course-view.js?v=05d';
import { CompactNetworkView } from '../../visualization/compact-network-view.js';
import { drawLearningCurve } from '../../visualization/learning-curve.js?v=05d';
import { evaluationData, processedCount } from './scenarios.js';

export const accuracy = result => accuracyText(result.correct, result.count) + '（' + result.correct + ' / ' + result.count + '件）';
const seriesColors = ['#235eaa', '#aa4b26'];

function infoRow(name, key) {
  return '<tr data-predict-metric="' + key + '"><th scope="row">' + name + '</th><td></td><td></td></tr>';
}

export function predictionMarkup(config) {
  const paired = config.models.length === 2;
  const heldOut = config.checkpoints ? '検証データ' : '評価用データ';
  return `
    <div class="panel structure-settings">
      <div class="inquiry-controls structure-selectors">
        ${(config.controls ?? []).map(({ name, label, options }) => `<label class="inline-field">${label}
          <select data-predict-condition="${name}">${options.map(([value, text]) => '<option value="' + value + '">' + text + '</option>').join('')}</select>
        </label>`).join('')}
      </div>
      <div class="course-action-row">
        <button type="button" class="button primary" data-predict-run>学習を開始</button>
        ${config.timeline ? '<button type="button" class="button secondary" data-predict-more hidden>追加学習</button>' : ''}
        <span data-predict-progress></span>
      </div>
      <p class="course-note" data-predict-notice role="status" hidden></p>
      <p class="error" data-predict-error role="alert" hidden></p>
      ${config.checkpoints ? `<ul class="predict-roles">
        <li><strong>学習</strong> 重みを更新する</li><li><strong>検証</strong> 終了時点を選ぶ</li><li><strong>テスト</strong> 選択後に評価する</li>
      </ul>` : ''}
      ${config.fitOnly ? '' : `<p class="course-note">座標範囲は −1～1。評価用の点は学習用の点と独立に生成し、モデル間で共有します。</p>`}
      <details class="structure-details"><summary>共通の実験条件</summary><p data-predict-common></p></details>
    </div>
    ${config.checkpoints ? `<section class="panel structure-settings" data-predict-select-stop hidden>
      <h3>検証データを見て終了時点を選ぶ</h3>
      <div class="course-action-row">
        <label class="inline-field">選ぶ時点 <select data-predict-epoch-choice></select></label>
        <label class="inline-field">図で見る時点 <select data-predict-review>
          <option value="selected">選んだ時点</option><option value="initial">学習初期（0）</option><option value="last">最終エポック</option>
        </select></label>
        <button type="button" class="button secondary" data-predict-best>保存時点の検証損失が最小の候補を選ぶ</button>
        <button type="button" class="button primary" data-predict-test>選択を確定して最終テストを評価</button>
      </div>
      <p class="course-note">確定すると、このテストデータについての選択は固定されます。</p>
    </section>` : ''}
    <div class="course-action-row predict-display">
      ${config.fitOnly ? '' : `<label class="inline-field">表示するデータ <select data-predict-points>
        <option value="train">学習用</option><option value="test">${heldOut}</option><option value="all">両方</option>
      </select></label>${config.checkpoints ? '' : '<label><input type="checkbox" data-predict-initial>学習前の分類図を見る</label>'}`}
      ${config.labels ? `<label class="inline-field">学習点の表示ラベル <select data-predict-labels>
        <option value="given">学習に与えたラベル</option><option value="original">元のラベル</option>
      </select></label><label><input type="checkbox" data-predict-mark checked>反転した点を四角で囲む</label>` : ''}
    </div>
    <div class="${paired ? 'course-pair' : 'predict-single'}">${config.models.map((_, index) => `
      <article class="panel course-chart" data-predict-model="${index}">
        <h3>${paired ? 'モデル' + ['A', 'B'][index] : '分類領域と評価'}</h3>
        <p class="course-note" data-predict-shape></p>
        <div class="comparison-network course-network"></div>
        <canvas role="img" aria-label="${paired ? 'モデル' + ['A', 'B'][index] + 'の' : ''}分類領域とデータ点"></canvas>
        <p class="structure-difference" data-predict-clock></p>
        <table class="metrics-table compact"><thead><tr><th scope="col">評価対象</th><th scope="col">正解率・件数</th><th scope="col">損失</th></tr></thead>
          <tbody>${infoRow(config.labels ? '与えられた学習ラベル' : '学習データ', 'train')}
          ${config.labels ? infoRow('元の学習ラベル', 'original') : ''}
          ${config.fitOnly ? '' : infoRow(heldOut, 'test')}</tbody>
        </table>
      </article>`).join('')}</div>
    ${classLegend}
    <p class="course-note">学習用は塗りつぶし${config.fitOnly ? '。' : '、' + heldOut + 'は輪郭のみ。'}</p>
    ${config.carry ? '' : `<figure class="panel course-curve">
      <figcaption>学習曲線</figcaption>
      <div class="course-action-row"><label class="inline-field">指標 <select data-predict-curve-metric>
        <option value="loss">損失</option><option value="accuracy">正解率</option></select></label>
      ${paired ? '<span>モデルA（青）／モデルB（橙）</span>' : ''}
      <span>学習データ（実線）${config.fitOnly ? '' : '／' + heldOut + '（破線）'}</span></div>
      <canvas data-predict-curve role="img" aria-label="学習の進行に伴う学習データと独立データの指標"></canvas>
    </figure>`}
    ${config.checkpoints ? `<section class="panel structure-settings predict-final" data-predict-final hidden aria-live="polite"></section>` : ''}
    ${config.matrix || config.records ? `<details class="panel course-details" ${config.matrix ? 'open' : ''}>
      <summary>比較の記録</summary>
      <div class="course-action-row">
        <button type="button" class="button secondary" data-predict-record>この結果を記録</button>
        <button type="button" class="button secondary" data-predict-export disabled>記録をJSONで保存</button>
        <span data-predict-record-status role="status"></span>
      </div>
      <div class="structure-count-table"><table class="metrics-table compact">
        <thead><tr><th scope="col">条件・構成</th><th scope="col">学習の進行</th><th scope="col">学習 正解率／損失</th><th scope="col">評価 正解率／損失</th></tr></thead>
        <tbody data-predict-records></tbody>
      </table></div>
    </details>` : ''}`;
}

export function predictionCard(card) {
  const get = name => card.querySelector('[data-predict-' + name + ']');
  const plot = new CoursePlot(card.querySelector('canvas'), 350);
  const diagram = new CompactNetworkView(card.querySelector('.comparison-network'), '');
  let previousState, previousRevision, original;
  return (run, { state = run.state, revision = run.trainer.updates, snapshot, points, originalLabels, marks, showOriginal }) => {
    const { trainer, options, summary } = run;
    diagram.update(state.network.sizes, true);
    get('shape').textContent = '[' + options.hiddenLayers.join(', ') + '] · ' + summary.parameters + 'パラメータ · ' +
      options.count + '件 · 入力ばらつき ' + (options.noise ?? 0) + ' · ラベル誤り ' + ((options.flips ?? 0) * 100).toFixed(0) + '%';
    const draw = plot.draw(state, {
      points, revision, distinguishTest: true,
      decorate: originalLabels || marks ? point => {
        if (point.test || !point.labelFlipped) return point;
        return originalLabels ? { ...point, label: point.originalLabel, matches: !point.matches, marked: marks } :
          { ...point, marked: marks };
      } : undefined,
    });
    get('clock').textContent = (snapshot ? snapshot.epoch : trainer.epochs) + 'エポック · ' +
      (snapshot ? snapshot.updates : trainer.updates) + '更新 · 延べ ' +
      (snapshot ? snapshot.epoch * options.count : processedCount(trainer)) + '件';
    if (showOriginal && (state !== previousState || revision !== previousRevision)) {
      const clean = state.data.train.map(point => ({ ...point, label: point.originalLabel }));
      original = evaluateModel({ ...state, data: evaluationData(clean, []) }).train;
    }
    previousState = state;
    previousRevision = revision;
    for (const [key, metrics] of [['train', draw.train], ['test', draw.test], ['original', original]]) {
      const row = get('metric="' + key + '"');
      if (!row || !metrics) continue;
      const [correct, loss] = row.querySelectorAll('td');
      correct.textContent = accuracy(metrics);
      loss.textContent = formatLoss(metrics.loss);
    }
  };
}

export function predictionCurve(canvas, runs, metric, fitOnly, basis) {
  const series = runs.flatMap(({ trainer }, index) => {
    const last = trainer.history.at(-1);
    const history = basis === 'updates' && last.updates !== trainer.updates ?
      [...trainer.history, trainer.measure()] : trainer.history;
    const stroke = runs.length === 1 ? seriesColors[0] : seriesColors[index];
    const train = { key: 'train', history, stroke, dash: [] };
    return fitOnly ? [train] : [train, { key: 'test', history, stroke: runs.length === 1 ? seriesColors[1] : stroke, dash: [5, 4] }];
  });
  drawLearningCurve(canvas, series[0].history, metric, series, { horizontal: basis });
}
