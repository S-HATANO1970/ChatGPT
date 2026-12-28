import { DESIGN_START, inquiryExperiment } from './scenarios.js?v=06-network';

export const NETWORK_MODES = {
  observe: '観察用の共通モデル。すべてのパラメータを固定しています。',
  combine: '隠れ層と出力層のバイアスは固定。初期状態ではN1の出力だけを使います。',
  direction: '選んだ隠れニューロンへの入力の重みだけを変更。バイアスと出力層は共通設定です。',
  position: '入力の重みは共通設定。選んだ隠れニューロンのバイアスだけを変更します。',
  influence: '隠れ層と出力層のバイアスは共通設定。選んだ出力層の重みだけを変更します。',
  cutoff: '隠れ層は共通設定。実験Aの出力層の重みを固定し、バイアスだけを変更します。',
  free: '隠れ層と出力層を調整できます。目標図を切り替えると共通設定に戻ります。',
};

export function networkLabStart(mode, outputWeights) {
  const state = inquiryExperiment(DESIGN_START);
  if (mode === 'combine') {
    for (const index of [1, 2, 3]) state.network.setParameter(2, 0, index, 0);
  } else if (mode === 'cutoff' && outputWeights) {
    outputWeights.forEach((value, index) => state.network.setParameter(2, 0, index, value));
  }
  return state;
}

export function traceInput(state, x1, x2) {
  const { network, threshold } = state;
  const preactivations = [new Float64Array(4), new Float64Array(1)];
  const [, hidden, [probability]] = network.forward(x1, x2, network.createBuffer(), preactivations);
  const [hiddenParameters, [output]] = network.getParameters();
  const contributions = hidden.map((value, index) => value * output.weights[index]);
  return {
    hidden, hiddenParameters, preactivations: preactivations[0], output, contributions,
    weightedSum: contributions.reduce((sum, value) => sum + value, 0),
    logit: preactivations[1][0], probability, label: Number(probability >= threshold),
  };
}
