import { ACTIVATIONS } from '../core/activations.js';
import { paintValues, valueLegend } from '../course/neuron-visuals.js';
import { sampleFields } from '../visualization/fields.js';
import { CompactNetworkView } from '../visualization/compact-network-view.js?v=06-layers';
import { rangeMarkup, syncRange } from './design-activity.js?v=06-layers';
import { mountPlots } from './plots.js?v=06-layers';
import { activationPair, activationProbe, ACTIVATION_RANGES, SIGMOID_CONTROLS, SIGMOID_EXAMPLE } from './scenarios.js';

const names = Object.keys(ACTIVATIONS);
const x = value => 132 + value * 24;
const y = value => 83 - value * 15;
const coordinates = Array.from({ length: 161 }, (_, index) => -4 + index / 20);

function graphMarkup(name) {
  const { apply } = ACTIVATIONS[name];
  return `<svg viewBox="0 0 248 183" class="neuron-activation-graph" role="img" aria-label="${name}の入出力">
    <text x="36" y="13">出力</text>
    <rect x="${x(-4)}" y="${y(4)}" width="192" height="120" class="graph-area"/>
    <path d="M${x(-4)} ${y(0)}H${x(4)} M${x(0)} ${y(4)}V${y(-4)}" class="graph-axis"/>
    <path d="${coordinates.map((value, index) => (index ? 'L' : 'M') + x(value) + ' ' + y(apply(value))).join(' ')}" class="graph-curve"/>
    <circle data-inquiry-marker r="4.5" class="graph-marker"/>
    ${[-4, -2, 0, 2, 4].map(value => `
      <text x="${x(value)}" y="159" text-anchor="middle">${value}</text>
      <text x="29" y="${y(value) + 3}" text-anchor="end">${value}</text>`).join('')}
    <text x="228" y="177" text-anchor="end">重み付き加算の結果</text>
  </svg>`;
}

export function shapesActivity(root, stage, schedule) {
  root.innerHTML = `
    <div class="inquiry-layer-workspace">
      <figure class="inquiry-network">
        <figcaption>反応を観察する層</figcaption>
        <div class="comparison-network" data-inquiry-network></div>
      </figure>
      <div class="panel inquiry-controls">
        <fieldset class="inquiry-parameter-group" data-inquiry-layer="1">
          <legend>隠れ層に渡す値</legend>
          ${rangeMarkup({ label: '活性化関数に入る値', min: -4, max: 4, step: 0.05 }, 0)}
        </fieldset>
      </div>
    </div>
    <div class="inquiry-activation-grid">${names.map(name => `
      <article class="panel inquiry-activation">
        <h3>${name}</h3>
        ${graphMarkup(name)}
        <p>現在の出力 <output data-inquiry-probe></output></p>
        <p class="course-note">出力範囲 ${ACTIVATION_RANGES[name]}</p>
        <figure><figcaption>同じ2入力での出力</figcaption>
          <canvas role="img" aria-label="${name}ニューロンの出力。上はx2正、右はx1正。"></canvas>
        </figure>
      </article>`).join('')}</div>
    <div class="inquiry-scale">${valueLegend(2)}</div>
    <p class="course-note">ヒートマップは重み付き加算 1.15 × x1 ＋ 0.65 × x2 ＋ 0.20 を共通に使用します。右はx1の正方向、上はx2の正方向です。</p>
    <details class="panel course-details"><summary>入力0で確かめる</summary>
      <p>グラフを同じ入力にそろえ、4種類の数値を比べられます。</p>
      <button class="button secondary" type="button" data-inquiry-probe-zero>入力を0にする</button>
    </details>`;
  const input = root.querySelector('input');
  const cards = [...root.querySelectorAll('.inquiry-activation')];
  const structure = new CompactNetworkView(root.querySelector('[data-inquiry-network]'), '', { firstHiddenName: '隠れ層' });
  structure.update(activationProbe('ReLU').network.sizes, true);
  structure.highlightLayer(1);
  let painted = false;

  function setInput(value) { syncRange(input, value); schedule(); }
  input.addEventListener('input', () => setInput(input.valueAsNumber));
  root.querySelector('[data-inquiry-probe-zero]').addEventListener('click', () => setInput(0));
  setInput(-1.5);
  return {
    reset: () => setInput(-1.5),
    render() {
      const value = input.valueAsNumber;
      cards.forEach((card, index) => {
        const name = names[index];
        const output = ACTIVATIONS[name].apply(value);
        const diagram = card.querySelector('svg');
        const marker = diagram.querySelector('[data-inquiry-marker]');
        marker.setAttribute('cx', x(value));
        marker.setAttribute('cy', y(output));
        diagram.setAttribute('aria-label', name + '。入力 ' + value + '、出力 ' + output.toFixed(3));
        card.querySelector('[data-inquiry-probe]').value = output.toFixed(3);
        if (!painted) {
          const { fields, size } = sampleFields(activationProbe(name).network);
          paintValues(card.querySelector('canvas'), fields[1][0], size, 2, 2);
        }
      });
      painted = true;
    },
  };
}

export function pairActivity(root, stage, schedule) {
  const retune = stage.kind === 'retune';
  root.innerHTML = `
    <div class="inquiry-layer-workspace">
      <div data-inquiry-networks></div>
      <div class="panel inquiry-controls inquiry-design-controls">
        <fieldset class="inquiry-parameter-group" data-inquiry-layer="1">
          <legend>隠れ層で場所ごとの反応を作る</legend>
          ${retune ? rangeMarkup(SIGMOID_CONTROLS[0], 0) : `
            <label class="inline-field">モデルBの活性化関数 <select data-inquiry-activation>
              ${names.map(name => '<option>' + name + '</option>').join('')}
            </select></label>`}
        </fieldset>
        ${retune ? `<fieldset class="inquiry-parameter-group" data-inquiry-layer="2">
          <legend>出力層で分類の切り替え位置を決める</legend>
          ${rangeMarkup(SIGMOID_CONTROLS[1], 1)}
        </fieldset>` : ''}
      </div>
    </div>
    <div data-inquiry-plots></div>
    <details class="panel course-details"><summary>${retune ? '解答例' : '比較例'}</summary>
      <p>${retune ? 'ひし形と角付近の違いを比べましょう。' : '両モデルをReLUにそろえると、同じパラメータで同じ分類領域になります。'}</p>
      <button class="button secondary" type="button" data-inquiry-example>${retune ? '解答例を読み込む' : 'モデルBをReLUにそろえる'}</button>
    </details>`;
  const plots = mountPlots(root, { pair: true, showPoints: true });
  const inputs = [...root.querySelectorAll('[data-inquiry-slider]')];
  const select = root.querySelector('select');
  // Both network states use the same read-only points and the same decision threshold.
  const comparison = activationPair('Sigmoid');
  const [reference, candidate] = comparison.models;
  const base = reference.state.network.getParameters();
  let current = candidate.state;
  let revision = 0;

  function setActivation(value) {
    select.value = value;
    current = comparison.createModel({
      model: { hiddenLayers: [4], activation: value },
      parameters: base,
    }).state;
    schedule();
  }
  function setParameters(parameters) {
    current.network.setParameters(parameters);
    syncRange(inputs[0], parameters[0][0].bias);
    syncRange(inputs[1], parameters[1][0].bias);
    revision++;
    schedule();
  }
  function reset() {
    if (retune) setParameters(base);
    else setActivation('Linear');
  }
  inputs.forEach((input, index) => input.addEventListener('input', () => {
    const params = current.network.getParameters();
    const value = input.valueAsNumber;
    if (SIGMOID_CONTROLS[index].sharedBias) params[0].forEach(neuron => { neuron.bias = value; });
    else params[1][0].bias = value;
    setParameters(params);
  }));
  select?.addEventListener('change', () => setActivation(select.value));
  root.querySelector('[data-inquiry-example]').addEventListener('click', () => {
    if (retune) setParameters(SIGMOID_EXAMPLE.parameters);
    else setActivation('ReLU');
  });
  reset();
  return {
    reset,
    render: () => plots.draw(current, { reference: reference.state, revision }),
  };
}
