import { ComparisonExperiment, DEFAULT_COMMON } from '../core/comparison.js';
import { DOMAIN } from '../core/dataset.js';
import { createExperiment, DEFAULT_CONDITIONS } from '../core/experiment-state.js';
import { GRID_SIZE } from '../visualization/fields.js';
import { DIRECTIONAL_NEURONS } from '../course/scenarios.js';

export const DIRECTIONS = ['右', '左', '上', '下'];
export const ACTIVATION_RANGES = { Linear: '全実数', ReLU: '0以上', Tanh: '−1より大きく1未満', Sigmoid: '0より大きく1未満' };
export const INQUIRY_DATA = { ...DEFAULT_CONDITIONS.dataset, pattern: 'circles', count: 100, noise: 0.025 };
const ones = [1, 1, 1, 1];

function configuration(activation, inputs, biases, weights, bias) {
  return {
    model: { ...DEFAULT_CONDITIONS.model, hiddenLayers: [inputs.length], activation },
    parameters: [inputs.map((vector, index) => ({ weights: vector, bias: biases[index] })), [{ weights, bias }]],
  };
}

const directions = DIRECTIONAL_NEURONS.map(neuron => neuron.weights);
const directional = (activation, biases, weights, bias) => configuration(activation, directions, biases, weights, bias);
const rectangle = biases => directional('ReLU', biases, ones, -0.01);
const outside = (value, bias) => Math.max(0, value + bias);
const rectangleMargin = (x, y, biases) =>
  outside(x, biases[0]) + outside(-x, biases[1]) + outside(y, biases[2]) + outside(-y, biases[3]) - 0.01;

const outputBias = (min, max) => ({ label: '出力層のバイアス', layer: 2, neuron: 0, input: null, min, max });

const startBiases = [-0.27, -0.27, -0.27, -0.27];
const startOutputBias = -0.13;
const diagonalInputs = [[1, -1], [-1, 1]];
const tiltedInputs = [...diagonalInputs, ...directions.slice(2)];
export const DESIGN_START = directional('ReLU', startBiases, ones, startOutputBias);
export const RELU_DIAMOND_REFERENCE = directional('ReLU', [0, 0, 0, 0], ones, -0.8);

export const FREE_DESIGNS = [
  {
    label: '縦の帯',
    observe: '右・左への反応を集計すると、縦に移動したときの判定はどうなるでしょうか？',
    example: directional('ReLU', startBiases, [1, 1, 0, 0], startOutputBias),
    target: x => Math.abs(x) - 0.4,
  },
  {
    label: '横の帯',
    observe: '上・下への反応を残して、出力層が使う特徴を選びます。',
    example: directional('ReLU', startBiases, [0, 0, 1, 1], startOutputBias),
    target: (x, y) => Math.abs(y) - 0.4,
  },
  {
    label: '正方形に近い領域',
    observe: '4方向すべての反応を使い、隣り合う2方向の反応が重なる角を観察します。',
    example: DESIGN_START,
    target: (x, y) => outside(Math.abs(x), startBiases[0]) + outside(Math.abs(y), startBiases[2]) + startOutputBias,
  },
  {
    label: '斜め方向の帯',
    observe: '入力の重みでN1・N2の反応を傾けたあと、出力層でN3・N4の重みを0にします。上下の反応を集計から外したときの違いを見ます。',
    example: configuration('ReLU', tiltedInputs, [-0.19, -0.19, startBiases[2], startBiases[3]], [1, 1, 0, 0], startOutputBias),
    target: (x, y) => Math.abs(x - y) - 0.32,
  },
  {
    label: '中心からずれたひし形',
    observe: '反対向きのニューロンのバイアスを片方ずつ動かし、反応が始まる位置と青い領域の中心を比べます。',
    example: directional('ReLU', [-0.25, 0.25, 0.2, -0.2], ones, -0.56),
    target: (x, y) => Math.abs(x - 0.25) + Math.abs(y + 0.2) - 0.56,
  },
  {
    label: '縦に細長い領域', example: rectangle([-0.16, -0.16, -0.7, -0.7]),
    observe: '隠れ層の上下のバイアスを動かしたときと、出力層の上下の重みを変えたときを比べます。反応が始まる位置にも注目します。',
    target: (x, y) => rectangleMargin(x, y, [-0.16, -0.16, -0.7, -0.7]),
  },
  {
    label: '三角形に近い領域',
    observe: '入力の重みで斜めに反応するニューロンを用意し、出力層でどの3つの反応を判定に使うかを考えます。',
    example: configuration('ReLU', [[-1, 0], [0, -1], [1, 1], [0, 1]], [-0.42, -0.42, -0.56, 0], [1, 1, 1, 0], -0.01),
    target: (x, y) => outside(-x, -0.42) + outside(-y, -0.42) + outside(x + y, -0.56) - 0.01,
  },
  { label: '自分で形を決める', observe: '値を1つだけ変え、隠れニューロンの反応と分類境界のどちらが変わったかを比べます。' },
];

export function inquiryExperiment(config) {
  return createExperiment({ ...config, dataset: INQUIRY_DATA, threshold: 0.5 });
}

export function targetField(margin, size = GRID_SIZE) {
  return Float64Array.from({ length: size * size }, (_, index) => {
    const x = DOMAIN * (2 * (index % size) / (size - 1) - 1);
    const y = DOMAIN * (1 - 2 * Math.floor(index / size) / (size - 1));
    return margin(x, y);
  });
}

export function gridAgreement(goal, predictions, threshold = 0.5, goalThreshold = 0) {
  let inside = 0;
  let outside = 0;
  let insideMatches = 0;
  let outsideMatches = 0;
  for (let index = 0; index < goal.length; index++) {
    const inner = goal[index] < goalThreshold;
    const matches = inner === (predictions[index] < threshold);
    if (inner) { inside++; insideMatches += Number(matches); }
    else { outside++; outsideMatches += Number(matches); }
  }
  return { inside, outside, insideMatches, outsideMatches, total: goal.length,
    matches: insideMatches + outsideMatches };
}

export const SIGMOID_EXAMPLE = directional('Sigmoid', [-1.5, -1.5, -1.5, -1.5], ones, -0.765);
export const SIGMOID_CONTROLS = [
  { label: '4方向共通の隠れバイアス', min: -3, max: 0, step: 0.05, sharedBias: true },
  { ...outputBias(-2.2, -0.3), step: 0.005 },
];

export function activationPair(activation) {
  const reference = RELU_DIAMOND_REFERENCE;
  const selected = { ...reference, model: { ...reference.model, activation } };
  return new ComparisonExperiment({ ...DEFAULT_COMMON, dataset: INQUIRY_DATA }, [reference, selected]);
}

export function activationProbe(activation) {
  return inquiryExperiment(configuration(activation, [[1.15, 0.65]], [0.2], [1], 0));
}
