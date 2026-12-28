import { modelSummary } from '../../core/comparison.js';
import { MAX_LAYERS, MAX_NEURONS, NeuralNetwork } from '../../core/neural-network.js';
import { CompactNetworkView } from '../../visualization/compact-network-view.js?v=05b';

const numbers = (min, max) => Array.from({ length: max - min + 1 }, (_, offset) => {
  const value = min + offset;
  return '<option value="' + value + '">' + value + '</option>';
}).join('');

export function parameterActivity(root, _stage, schedule) {
  root.innerHTML = `
    <div class="panel inquiry-controls">
      <label class="inline-field">隠れ層の数 <select data-count-depth>${numbers(0, MAX_LAYERS)}</select></label>
      <div class="course-action-row" data-count-widths></div>
      <label class="inline-field">強調する層 <select data-count-layer></select></label>
    </div>
    <div class="panel structure-layer-diagram">
      <div class="comparison-network" data-count-network></div>
      <p data-count-formula class="structure-difference"></p>
    </div>
    <div class="panel structure-count-table">
      <table class="metrics-table">
        <caption>層ごとの重みとバイアス</caption>
        <thead><tr><th scope="col">層</th><th scope="col">接続元</th><th scope="col">接続先</th>
          <th scope="col">重み</th><th scope="col">バイアス</th><th scope="col">パラメータ</th></tr></thead>
        <tbody data-count-body></tbody>
        <tfoot data-count-totals></tfoot>
      </table>
    </div>
    <p class="structure-difference">隠れニューロンの総数 <output data-count-neurons></output>個</p>
    <details class="panel course-details"><summary>数え方</summary>
      <p>重みは前の層の数 × 選んだ層の数です。バイアスは選んだ層のニューロン数と同じです。入力層に学習対象の重みやバイアスはありません。出力層も含めて合計します。</p>
    </details>`;
  const $ = name => root.querySelector('[data-count-' + name + ']');
  const depth = $('depth');
  const widths = $('widths');
  const selected = $('layer');
  const diagram = new CompactNetworkView($('network'), '');
  let layers;
  let network;
  let summary;

  function renameLayers() {
    const names = layers.map((_, index) => '第' + (index + 1) + '隠れ層');
    return [...names, '出力層'];
  }

  function updateStructure() {
    network = new NeuralNetwork(layers, 'ReLU', 42);
    summary = modelSummary(network);
    schedule();
  }

  function setLayers(next, selection = 1) {
    layers = next;
    depth.value = layers.length;
    widths.innerHTML = layers.map((width, index) => `
      <label class="inline-field">第${index + 1}層の幅 <select data-count-width="${index}">${numbers(1, MAX_NEURONS)}</select></label>`).join('');
    widths.querySelectorAll('select').forEach((input, index) => { input.value = layers[index]; });
    selected.replaceChildren(...renameLayers().map((name, index) => new Option(name, index + 1)));
    selected.value = Math.min(layers.length + 1, selection);
    updateStructure();
  }

  depth.addEventListener('change', () => setLayers(
    Array.from({ length: Number(depth.value) }, (_, index) => layers[index] ?? 2), Number(selected.value)));
  widths.addEventListener('change', ({ target }) => {
    if (!target.matches('[data-count-width]')) return;
    layers[Number(target.dataset.countWidth)] = Number(target.value);
    updateStructure();
  });
  selected.addEventListener('change', schedule);
  const reset = () => setLayers([2]);
  reset();
  return {
    reset,
    render() {
      const selection = Number(selected.value);
      const names = renameLayers();
      diagram.update(network.sizes, true);
      diagram.highlightLayer(selection);
      $('body').innerHTML = summary.layers.map(({ inputs, outputs, weights, biases }, index) =>
        '<tr' + (selection === index + 1 ? ' class="structure-count-active"' : '') + '><th scope="row">' + names[index] +
        '</th><td>' + [inputs, outputs, weights, biases, weights + biases].join('</td><td>') + '</td></tr>').join('');
      $('totals').innerHTML = '<tr><th scope="row" colspan="3">合計</th><td>' +
        [summary.weights, summary.biases, summary.parameters].join('</td><td>') + '</td></tr>';
      $('neurons').value = summary.hiddenNeurons;
      const { inputs, outputs, weights, biases } = summary.layers[selection - 1];
      $('formula').textContent = names[selection - 1] + '　' + inputs + ' × ' + outputs + ' = ' + weights +
        '本の接続（重み） · ' + biases + '個のバイアス';
    },
  };
}
