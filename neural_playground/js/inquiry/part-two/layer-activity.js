import { CompactNetworkView } from '../../visualization/compact-network-view.js?v=05b';
import { DecisionMap } from '../../visualization/decision-map.js';
import { sampleFields } from '../../visualization/fields.js';
import { paintValues, valueLegend } from '../../course/neuron-visuals.js';
import { rangeMarkup, syncRange } from '../design-activity.js';
import { layeredNetwork, LAYER_START, setLayeredParameters } from './scenarios.js';

const FIELDS = [
  ['右', 1, 0], ['左', 1, 1], ['上', 1, 2], ['下', 1, 3], ['q1', 2, 0], ['q2', 2, 1], ['組み合わせた値 g'],
];
const RANGES = [
  { label: '基準 a（q1のバイアスは −a）', min: 0.05, max: 0.95, step: 0.05 },
  { label: '基準 b（q2のバイアスは −b）', min: 0.1, max: 1.4, step: 0.05 },
  { label: '分類の基準値', min: 0.05, max: 0.8, step: 0.05 },
];

export function layerActivity(root, _stage, schedule) {
  root.innerHTML = `
    <div class="panel inquiry-controls">
      <div class="inquiry-sliders">${RANGES.map(rangeMarkup).join('')}</div>
      <label class="inline-field">出力での組み合わせ
        <select data-layer-multiplier><option value="-2">q1 − 2 × q2</option><option value="0">q1のみ</option><option value="1">q1 ＋ q2</option></select>
      </label>
    </div>
    <div class="panel structure-layer-diagram">
      <div class="comparison-network" data-layer-network></div>
      <p class="course-note">第1隠れ層（右・左・上・下） → 第2隠れ層（q1・q2） → 出力</p>
    </div>
    <div class="course-pair">
      <figure class="panel course-chart structure-field">
        <figcaption>ニューロンの出力</figcaption>
        <label class="inline-field">拡大表示 <select data-layer-field>
          <optgroup label="第1隠れ層">${FIELDS.slice(0, 4).map(([label], i) => '<option value="' + i + '">' + label + '</option>').join('')}</optgroup>
          <optgroup label="第2隠れ層"><option value="4">q1</option><option value="5">q2</option></optgroup>
          <option value="6">組み合わせた値 g</option>
        </select></label>
        <canvas data-layer-values role="img" aria-label="選択中のニューロンの出力。上はx2正、右はx1正。"></canvas>
        <div class="inquiry-scale">${valueLegend(4)}</div>
        <p class="course-note">右はx1の正方向、上はx2の正方向。色は −4～4 の共通尺度です。</p>
      </figure>
      <figure class="panel course-chart structure-field">
        <figcaption>現在の分類領域</figcaption>
        <canvas data-layer-map role="img" aria-label="2層のReLUモデルの分類領域。横軸x1、縦軸x2。"></canvas>
        <p data-layer-classification class="course-note"></p>
      </figure>
    </div>
    <details class="panel course-details"><summary>ひし形の輪ができるときの計算</summary>
      <p>s は第1隠れ層の4つの出力の和です。q1 = MAX(s − a, 0)、q2 = MAX(s − b, 0) です。</p>
      <p>q1 − 2 × q2 は、s が a 以下なら0、aからbまでは s − a、それより外側では 2b − a − s です。</p>
      <p>初期条件では、理論上 |x1| ＋ |x2| が0.5から0.9の範囲の点をオレンジに分類します。</p>
    </details>`;
  const find = selector => root.querySelector(selector);
  const inputs = [...root.querySelectorAll('[data-inquiry-slider]')];
  const multiplier = find('[data-layer-multiplier]');
  const view = find('[data-layer-field]');
  const output = find('[data-layer-values]');
  const diagram = new CompactNetworkView(find('[data-layer-network]'), '', { firstHiddenLabels: ['右', '左', '上', '下'] });
  const plot = new DecisionMap(find('[data-layer-map]'), { maxSide: 340 });
  let settings;
  const state = layeredNetwork();
  let samples;
  let displayed;

  function load(next) {
    settings = next;
    setLayeredParameters(state, settings);
    // Keep a < b, and expose the actual permitted range on the two sliders.
    inputs[0].max = Math.min(RANGES[0].max, Number((settings.b - 0.05).toFixed(2)));
    inputs[1].min = Number((settings.a + 0.05).toFixed(2));
    [settings.a, settings.b, settings.cutoff].forEach((value, index) => syncRange(inputs[index], value));
    multiplier.value = settings.multiplier;
    samples = undefined;
    schedule();
  }

  function reset() { view.value = '0'; load({ ...LAYER_START }); }
  inputs.forEach((input, index) => input.addEventListener('input', () =>
    load({ ...settings, [['a', 'b', 'cutoff'][index]]: input.valueAsNumber })));
  multiplier.addEventListener('change', () => load({ ...settings, multiplier: Number(multiplier.value) }));
  view.addEventListener('change', schedule);
  reset();
  return {
    reset,
    render() {
      if (!samples) {
        samples = sampleFields(state.network);
        plot.update(samples, state.threshold, 'regions');
        displayed = undefined;
      }
      const [label, layer, neuron] = FIELDS[Number(view.value)];
      if (displayed !== label) {
        displayed = label;
        const selection = layer ? samples.fields[layer][neuron] :
          samples.fields[2][0].map((value, index) => value + settings.multiplier * samples.fields[2][1][index]);
        paintValues(output, selection, samples.size, 4);
        output.setAttribute('aria-label', label + 'の出力。上はx2正、右はx1正。');
        diagram.update(state.network.sizes, true);
        diagram.highlightLayer(layer ?? 3);
      }
      plot.draw([]);
      find('[data-layer-classification]').textContent =
        '組み合わせた値 g が ' + settings.cutoff.toFixed(2) + ' 以上はオレンジ、未満は青。';
    },
  };
}
