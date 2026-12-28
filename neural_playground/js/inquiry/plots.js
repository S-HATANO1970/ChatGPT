import { CompactNetworkView } from '../visualization/compact-network-view.js?v=06-layers';
import { DecisionMap } from '../visualization/decision-map.js';
import { sampleFields } from '../visualization/fields.js';
import { markSummedNeurons, paintValues, valueLegend } from '../course/neuron-visuals.js';
import { DIRECTIONS, gridAgreement, targetField } from './scenarios.js';

const figure = (label, side) => `
  <figure class="panel inquiry-figure" data-inquiry-figure="${side}">
    <figcaption>${label}</figcaption>
    <canvas data-inquiry-map role="img" aria-label="${label}。横軸x1、縦軸x2、座標範囲は−1から1。"></canvas>
  </figure>`;

function agreementText(matches, total) {
  return total ? (100 * matches / total).toFixed(1) + '%（' + matches + ' / ' + total + '点）' : '対象なし';
}

export function mountPlots(activity, { pair = false, labels = DIRECTIONS, showPoints = false, layer = 1, showFeatures = false } = {}) {
  const root = activity.querySelector('[data-inquiry-plots]');
  const diagrams = activity.querySelector('[data-inquiry-networks]');
  diagrams.innerHTML = (pair ? ['モデルA（参照）', 'モデルB（操作）'] : ['現在のモデル']).map(label => `
    <figure class="inquiry-network">
      <figcaption>${label}</figcaption>
      <div class="comparison-network" data-inquiry-network></div>
    </figure>`).join('');
  const title = pair ? 'モデルA（ReLU）' : '目標図（比較用）';
  const scale = pair ? 1 : 1.5;
  root.innerHTML = `
    <div class="inquiry-figures">
      ${figure(title, 'goal')}
      ${figure(pair ? 'モデルB' : '現在のモデル', 'current')}
    </div>
    <div class="course-legend">
      <span><i class="dot-key class-zero"></i>青の領域（クラス0）</span>
      <span><i class="dot-key class-one"></i>オレンジの領域（クラス1）</span>
      <span><i class="line-key boundary"></i>分類境界</span>
      ${showPoints ? '<span>点は両モデル共通の同心円データ</span>' : ''}
    </div>
    <p class="inquiry-agreement" data-inquiry-score></p>
    <details class="panel course-details"${showFeatures ? ' open' : ''}>
      <summary>隠れニューロンの出力ヒートマップ</summary>
      <div data-inquiry-hidden></div>
      <div class="inquiry-scale">${valueLegend(scale)}</div>
      <p>色はニューロンの出力値です。各図は −${scale}～${scale} の共通スケールで、右はx1の正方向、上はx2の正方向です。</p>
    </details>`;
  const goal = root.querySelector('[data-inquiry-figure="goal"]');
  const current = root.querySelector('[data-inquiry-figure="current"]');
  const score = root.querySelector('[data-inquiry-score]');
  const hidden = root.querySelector('[data-inquiry-hidden]');
  const maps = [goal, current].map(card => new DecisionMap(card.querySelector('canvas'), { maxSide: 340 }));
  const networks = [...diagrams.querySelectorAll('[data-inquiry-network]')];
  const structures = networks.map((network, index) => new CompactNetworkView(network, pair ? ['A', 'B'][index] : '',
    { firstHiddenLabels: labels, firstHiddenName: '隠れ層' }));
  const currentStructure = structures.at(-1);
  const currentDiagram = networks.at(-1);
  let previous;
  let samples;
  let hiddenRevision;
  let heatmaps = [];
  const details = hidden?.parentElement;

  function highlightControl({ target }) {
    const group = target.closest('[data-inquiry-layer]');
    if (group) {
      layer = Number(group.dataset.inquiryLayer);
      currentStructure.highlightLayer(layer);
    }
  }
  for (const event of ['focusin', 'input', 'change']) activity.addEventListener(event, highlightControl);

  function update(state, reference, margin, revision, weights) {
    if (state === previous?.state && reference === previous.reference && margin === previous.margin && revision === previous.revision) return;
    const [first, second] = maps;
    const field = sampleFields(state.network);
    const referenceField = reference && (reference === previous?.reference ? samples.reference : sampleFields(reference.network));
    samples = { field, reference: referenceField };
    previous = { state, reference, margin, revision };
    const target = referenceField?.fields.at(-1)[0] ?? (margin && targetField(margin, field.size));
    const output = field.fields.at(-1)[0];
    const goalThreshold = reference?.threshold ?? 0;
    goal.hidden = !target;
    score.hidden = !target;
    if (target) {
      first.update({ fields: [[target]], size: field.size }, goalThreshold, 'regions');
      const match = gridAgreement(target, output, state.threshold, goalThreshold);
      score.textContent = '目標領域との一致度 ' + agreementText(match.matches, match.total) +
        ' ／ 目標の青 ' + agreementText(match.insideMatches, match.inside) +
        ' ／ 目標のオレンジ ' + agreementText(match.outsideMatches, match.outside);
    }
    if (reference) structures[0].update(reference.network.sizes, true);
    currentStructure.update(state.network.sizes, true);
    currentStructure.highlightLayer(layer);
    if (weights) markSummedNeurons(currentDiagram, weights);
    if (pair) current.querySelector('figcaption').textContent = 'モデルB（' + state.network.activation + '）';
    second.update(field, state.threshold, 'regions');
  }

  function drawHeatmaps() {
    if (!details?.open || !root.clientWidth || !samples || samples === hiddenRevision) return;
    hiddenRevision = samples;
    const groups = pair ? [samples.reference, samples.field] : [samples.field];
    const count = groups[0].fields[1].length;
    if (heatmaps.length !== count * groups.length) {
      hidden.innerHTML = groups.map((_, index) => `
        ${pair ? '<h3>モデル' + (index ? 'B' : 'A') + '</h3>' : ''}
        <div class="inquiry-heatmaps">${labels.slice(0, count).map(label =>
          '<figure><figcaption>' + label + '</figcaption><canvas role="img" aria-label="' + label +
          'の出力。上はx2正、右はx1正。"></canvas></figure>').join('')}</div>`).join('');
      heatmaps = [...hidden.querySelectorAll('canvas')];
    }
    groups.forEach((group, index) => group.fields[1].forEach((field, neuron) =>
      paintValues(heatmaps[index * count + neuron], field, group.size, scale, 2)));
  }
  details?.addEventListener('toggle', drawHeatmaps);

  return {
    draw(state, { reference, margin, revision = 0, weights } = {}) {
      update(state, reference, margin, revision, weights);
      const points = showPoints ? state.data.points : [];
      if (!goal.hidden) maps[0].draw(points);
      maps[1].draw(points);
      drawHeatmaps();
    },
  };
}
