import { DOMAIN } from '../core/dataset.js';
import { getScale, paintField, PROBABILITY_COLORS, sampleFields, traceBoundary } from '../visualization/fields.js';
import { traceInput } from './network-model.js';

const neurons = ['N1', 'N2', 'N3', 'N4'];
const inputs = ['x1', 'x2'];
const featureMaximum = 2;
const number = (value, digits = 2) => String(Number(value.toFixed(digits)));
const signed = value => value < 0 ? ' − ' + number(-value) : ' ＋ ' + number(value);
const clamp = value => Math.round(Math.min(DOMAIN, Math.max(-DOMAIN, value)) * 100) / 100;

function plane(label) {
  return `<div class="network-plane">
    <canvas tabindex="0" aria-label="${label}。クリック、ドラッグ、または矢印キーで入力点を選択"></canvas>
    <span class="network-marker" aria-hidden="true"></span>
  </div>`;
}

export function paintClassification(canvas, values, size, threshold) {
  paintField(canvas, values, size, { min: 0, max: 1, colors: PROBABILITY_COLORS }, { threshold });
  const context = canvas.getContext('2d');
  context.beginPath();
  traceBoundary(context, values, size, threshold, 0.5, 0.5, size - 1);
  context.strokeStyle = '#514765';
  context.lineWidth = 0.9;
  context.stroke();
}

function slider({ layer, neuron, input, label, min, max, step }) {
  const focus = input === null ? (layer === 1 ? 'node-' + neuron : 'output') :
    layer === 1 ? 'input-' + input + '-' + neuron : 'output-' + input;
  return `<label class="network-slider">${label} <output aria-hidden="true"></output>
    <input type="range" min="${min}" max="${max}" step="${step}"
      data-network-parameter data-layer="${layer}" data-neuron="${neuron}" data-input="${input ?? ''}"
      data-network-focus="${focus}" aria-label="${label}">
  </label>`;
}

const inputSlider = (neuron, axis) => slider({ layer: 1, neuron, input: axis,
  label: neurons[neuron] + 'への ' + inputs[axis] + ' の重み', min: -2, max: 2, step: 0.01 });
const hiddenBias = neuron => slider({ layer: 1, neuron, input: null,
  label: neurons[neuron] + 'のバイアス', min: -2, max: 2, step: 0.01 });
const outputWeight = index => slider({ layer: 2, neuron: 0, input: index,
  label: neurons[index] + 'からの重み', min: -10, max: 10, step: 0.01 });
const outputBias = slider({ layer: 2, neuron: 0, input: null,
  label: '出力層のバイアス', min: -10, max: 10, step: 0.01 });

const wires = [
  ...inputs.flatMap((_, axis) => neurons.map((_, index) => ({ key: 'input-' + axis + '-' + index, axis, index }))),
  ...neurons.map((_, index) => ({ key: 'output-' + index, index })),
];

export function mountNetworkBoard(root, { choosePoint, chooseNeuron, changeParameter }) {
  root.innerHTML = `
    <div class="network-point-controls">
      <span>入力点</span>
      ${inputs.map((label, axis) => `<label>${label} <input type="number" data-axis="${axis}"
        min="${-DOMAIN}" max="${DOMAIN}" step="0.01"></label>`).join('')}
      <span>図をクリックして選択。右が x1、上が x2 の正方向（−1～1）。</span>
    </div>
    <div class="network-graph">
      <svg class="network-wires" aria-hidden="true">${wires.map(({ key }) =>
        '<path data-wire="' + key + '"><title></title></path>').join('')}</svg>
      <div class="network-inputs">
        <h3>入力層</h3>
        ${inputs.map(label => `<div class="network-input"><strong>${label}</strong><output></output></div>`).join('')}
      </div>
      <div class="network-hidden">
        <h3>隠れ層 <span>ReLU</span></h3>
        ${neurons.map((label, index) => `<article class="network-neuron" data-network-node="node-${index}">
          <h4><span>${label}</span><button type="button" data-network-neuron="${index}" hidden>${label}を操作</button>
            <small data-network-direction></small></h4>
          <div class="network-neuron-body">
            ${plane(label + 'の出力')}
            <div class="network-values">
              <p data-network-formula></p>
              <p>活性化前 <output data-network-before></output> → 出力 <output data-network-after></output></p>
              <div data-network-hidden-control></div>
              <p>出力層への寄与 <output data-network-contribution></output></p>
              <div data-network-weight-control></div>
            </div>
          </div>
        </article>`).join('')}
      </div>
      <figure class="network-output" data-network-node="output">
        <h3>出力層 <span>Sigmoid</span></h3>
        ${plane('最終的な分類結果')}
        <figcaption>最終的な分類結果</figcaption>
        <p>最終出力 <output data-network-probability></output><br>選択点の分類 <output data-network-class></output></p>
        <div data-network-output-control></div>
        <p data-network-threshold></p>
        <details class="course-details">
          <summary>出力層の計算</summary>
          <p data-network-output-formula></p>
          <p>加重和 <output data-network-sum></output><br>バイアス <output data-network-bias></output><br>
            加重和＋バイアス <output data-network-logit></output></p>
        </details>
      </figure>
    </div>
    <div class="network-legends">
      <span>隠れニューロンの出力 <i class="network-scale"></i> 0～${featureMaximum}（${featureMaximum}以上は同じ色）</span>
      <span>最終分類 <i class="dot-key class-zero"></i> 青（0） <i class="dot-key class-one"></i> オレンジ（1）</span>
      <span><i class="network-muted-wire"></i> 重み0の接続</span>
    </div>`;

  const graph = root.querySelector('.network-graph');
  const inputNodes = [...root.querySelectorAll('.network-input')];
  const hiddenNodes = [...root.querySelectorAll('.network-neuron')];
  const outputNode = root.querySelector('.network-output');
  const canvases = [...root.querySelectorAll('canvas')];
  const pointFields = [...root.querySelectorAll('[data-axis]')];
  const markers = [...root.querySelectorAll('.network-marker')];
  const edges = wires.map(wire => ({ ...wire, path: root.querySelector(`[data-wire="${wire.key}"]`) }));
  let activePoint;
  let emphasized;
  let layoutFrame;
  let finalMap;

  function setText(node, selector, value) {
    node.querySelector(selector).textContent = value;
  }

  function placeWires() {
    const box = graph.getBoundingClientRect();
    const inRects = inputNodes.map(node => node.getBoundingClientRect());
    const hiddenRects = hiddenNodes.map(node => node.getBoundingClientRect());
    const outRect = outputNode.getBoundingClientRect();
    const planeRects = canvases.map(canvas => canvas.getBoundingClientRect());
    const center = rect => rect.top + rect.height / 2 - box.top;
    const twoColumns = hiddenRects[0].left !== hiddenRects[1].left;
    for (const { path, axis, index } of edges) {
      const from = axis === undefined ? hiddenRects[index] : inRects[axis];
      const to = axis === undefined ? outRect : hiddenRects[index];
      const x1 = from.right - box.left;
      const x2 = to.left - box.left;
      const y1 = center(axis === undefined ? planeRects[index] : from);
      const y2 = center(axis === undefined ? planeRects.at(-1) : planeRects[index]);
      const mid = (x1 + x2) / 2;
      const direct = `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
      // Route connections around cards in the other column to keep the heatmaps clear.
      if (twoColumns && (axis === undefined ? index % 2 === 0 : index % 2 === 1)) {
        const left = hiddenRects[index - index % 2];
        const right = hiddenRects[index - index % 2 + 1];
        const lane = (index < 2 ? Math.min(left.top, right.top) - 8 : Math.max(left.bottom, right.bottom) + 8) - box.top;
        const entry = axis === undefined ? x1 + 12 : left.left - box.left - 12;
        const exit = axis === undefined ? right.right - box.left + 12 : x2 - 12;
        path.setAttribute('d', `M ${x1} ${y1} C ${entry} ${y1}, ${entry} ${lane}, ${entry} ${lane}
          H ${exit} C ${exit} ${lane}, ${exit} ${y2}, ${x2} ${y2}`);
      } else path.setAttribute('d', direct);
    }
  }

  function queueLayout() {
    if (layoutFrame) return;
    layoutFrame = requestAnimationFrame(() => {
      layoutFrame = null;
      if (root.isConnected) placeWires();
    });
  }

  function highlight(key) {
    emphasized?.classList.remove('is-network-active');
    emphasized = key && root.querySelector(`[data-wire="${key}"], [data-network-node="${key}"]`);
    emphasized?.classList.add('is-network-active');
  }

  function setFromPointer(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    choosePoint(clamp(DOMAIN * (2 * (event.clientX - rect.left) / rect.width - 1)),
      clamp(DOMAIN * (1 - 2 * (event.clientY - rect.top) / rect.height)));
  }

  for (const canvas of canvases) {
    canvas.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      canvas.setPointerCapture(event.pointerId);
      setFromPointer(event);
    });
    canvas.addEventListener('pointermove', event => {
      if (canvas.hasPointerCapture(event.pointerId)) setFromPointer(event);
    });
    canvas.addEventListener('keydown', event => {
      const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowDown: [0, -1], ArrowUp: [0, 1] }[event.key];
      if (!direction) return;
      event.preventDefault();
      const step = event.shiftKey ? 0.2 : 0.05;
      choosePoint(...activePoint.map((value, axis) => clamp(value + direction[axis] * step)));
    });
  }

  root.addEventListener('input', ({ target }) => {
    if (target.matches('[data-axis]') && Number.isFinite(target.valueAsNumber)) {
      const point = [...activePoint];
      point[Number(target.dataset.axis)] = clamp(target.valueAsNumber);
      choosePoint(...point);
    } else if (target.matches('[data-network-parameter]:not([type=checkbox])')) {
      highlight(target.dataset.networkFocus);
      changeParameter(target, target.valueAsNumber);
    }
  });
  root.addEventListener('change', ({ target }) => {
    if (target.matches('[data-network-parameter][type=checkbox]')) {
      highlight(target.dataset.networkFocus);
      changeParameter(target, Number(target.checked));
    } else if (target.matches('[data-axis]')) {
      target.value = activePoint[Number(target.dataset.axis)];
    }
  });
  root.addEventListener('focusin', ({ target }) => {
    if (target.dataset.networkFocus) highlight(target.dataset.networkFocus);
  });
  root.addEventListener('click', ({ target }) => {
    const button = target.closest('[data-network-neuron]');
    if (button) chooseNeuron(Number(button.dataset.networkNeuron));
  });

  return {
    configure(mode, neuron, comparing) {
      const choices = ['direction', 'position', 'influence', 'free'].includes(mode);
      hiddenNodes.forEach((node, index) => {
        const button = node.querySelector('[data-network-neuron]');
        button.hidden = !choices;
        button.disabled = comparing;
        button.setAttribute('aria-pressed', String(index === neuron));
        node.querySelector('h4 > span').hidden = choices;
        const active = index === neuron;
        node.querySelector('[data-network-hidden-control]').innerHTML = active ?
          (['direction', 'free'].includes(mode) ? inputSlider(index, 0) + inputSlider(index, 1) : '') +
          (['position', 'free'].includes(mode) ? hiddenBias(index) : '') : '';
        node.querySelector('[data-network-weight-control]').innerHTML = mode === 'combine' ?
          `<label><input type="checkbox" data-network-parameter data-layer="2" data-neuron="0"
          data-input="${index}" data-network-focus="output-${index}"> ${neurons[index]}を使う</label>` :
          (active && ['influence', 'free'].includes(mode) ? outputWeight(index) : '');
      });
      outputNode.querySelector('[data-network-output-control]').innerHTML = ['cutoff', 'free'].includes(mode) ? outputBias : '';
      root.querySelectorAll('[data-network-parameter]').forEach(input => { input.disabled = comparing; });
      highlight();
      queueLayout();
    },
    render(state, point, redraw) {
      if (redraw) {
        const { fields, size } = sampleFields(state.network);
        const scale = getScale(state.network, 1, featureMaximum);
        fields[1].forEach((values, index) => paintField(canvases[index], values, size, scale));
        paintClassification(canvases.at(-1), fields[2][0], size, state.threshold);
        finalMap = fields[2][0];
      }
      activePoint = point;
      pointFields.forEach((field, index) => {
        if (field !== document.activeElement) field.value = point[index];
        setText(inputNodes[index], 'output', number(point[index]));
      });
      for (const marker of markers) {
        marker.style.left = 50 + 50 * point[0] / DOMAIN + '%';
        marker.style.top = 50 - 50 * point[1] / DOMAIN + '%';
      }
      const trace = traceInput(state, ...point);
      const { hiddenParameters, output } = trace;
      hiddenNodes.forEach((node, index) => {
        const { weights, bias } = hiddenParameters[index];
        const horizontal = weights[0] > 0 ? '右' : weights[0] < 0 ? '左' : '';
        const vertical = weights[1] > 0 ? '上' : weights[1] < 0 ? '下' : '';
        setText(node, '[data-network-direction]', horizontal + vertical || '入力に依存しない');
        const formula = 'ReLU(' + number(weights[0]) + '×x1' +
          (weights[1] < 0 ? ' − ' : ' ＋ ') + number(Math.abs(weights[1])) + '×x2' + signed(bias) + ')';
        setText(node, '[data-network-formula]', formula);
        setText(node, '[data-network-before]', number(trace.preactivations[index], 3));
        setText(node, '[data-network-after]', number(trace.hidden[index], 3));
        setText(node, '[data-network-contribution]', number(output.weights[index]) + ' × ' +
          number(trace.hidden[index], 3) + ' = ' + number(trace.contributions[index], 3));
      });
      setText(outputNode, '[data-network-probability]', number(trace.probability, 6));
      setText(outputNode, '[data-network-class]', trace.label ? 'オレンジ（1）' : '青（0）');
      setText(outputNode, '[data-network-threshold]', 'Sigmoid(z) ≥ ' + state.threshold + ' でオレンジ（1）');
      setText(outputNode, '[data-network-output-formula]', 'z = ' + output.weights.map((weight, index) =>
        '(' + number(weight) + ')×' + neurons[index]).join(' ＋ ') + signed(output.bias));
      setText(outputNode, '[data-network-sum]', number(trace.weightedSum, 3));
      setText(outputNode, '[data-network-bias]', number(output.bias));
      setText(outputNode, '[data-network-logit]', number(trace.logit, 3));

      for (const { path, axis, index } of edges) {
        const value = axis === undefined ? output.weights[index] : hiddenParameters[index].weights[axis];
        path.classList.toggle('is-zero', value === 0);
        path.style.setProperty('--network-wire-width', 1 + Math.min(3, Math.abs(value)) * 0.5);
        const from = axis === undefined ? neurons[index] : inputs[axis];
        const to = axis === undefined ? '出力層' : neurons[index];
        path.querySelector('title').textContent = from + ' → ' + to + '（重み ' + number(value) + '）';
      }
      root.querySelectorAll('[data-network-parameter]').forEach(input => {
        const { layer, neuron, input: index } = input.dataset;
        const parameter = layer === '1' ? hiddenParameters[Number(neuron)] : output;
        const value = index === '' ? parameter.bias : parameter.weights[Number(index)];
        if (input.type === 'checkbox') input.checked = value !== 0;
        else {
          input.value = value;
          input.previousElementSibling.textContent = number(value);
          input.setAttribute('aria-valuetext', number(value));
        }
      });
      queueLayout();
      return finalMap;
    },
  };
}
