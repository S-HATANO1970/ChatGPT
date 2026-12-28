import { classification } from '../optimization/presets.js';

export const dataset = { ...classification.dataset };
export const target = 0.95;
export const evaluation = 100;
export const limit = 2000;
export const rates = [0.02, 0.1, 0.25, 0.75, 1, 2, 4, 6, 8, 10];
export const styles = [
  { stroke: '#7046bc', dash: [] },
  { stroke: '#087561', dash: [7, 3] },
  { stroke: '#ae3559', dash: [2, 3] },
];
const common = { activation: 'ReLU', initialization: 'legacy', width: 4, depth: 1, rate: 0.75, seed: 5 };
export const experiments = {
  regression: {
    tab: 'A-1　回帰と学習率', title: '学習率は大きいほどよいのか？',
    question: 'どの学習率で最も早く最小点に近づけるだろう？',
    choices: ['小さい', '適切', '飛び越えて収束', '振動する', '大きすぎる'],
    ratios: [0.02, 0.4, 0.85, 1, 1.08], start: 0,
    weight: [-0.5, 2.5], marks: [-0.5, 0, 0.5, 1, 1.5, 2, 2.5],
    hint: '小さすぎると進みが遅く、大きすぎると最小点を飛び越えて離れることがあります。ニューラルネットワークでも確かめよう。',
  },
  rate: {
    ...common, tab: 'A-2　学習率の比較', title: '学習率は大きいほどよいのか？　ニューラルネットワークで比較',
    values: [0.02, 0.75, 8],
    question: 'どのモデルが最初に目標正解率に届くだろう？',
    hint: '目標に届いた後も曲線を追おう。学習率を大きくすると、速さと安定性はどう変わるだろう？',
  },
  seed: {
    ...common, tab: 'B　初期値の比較', title: '初期値が違うだけで結果は変わるのか？',
    values: [5, 6, 2],
    question: '同じ構造と学習率で十分に学習すると？',
    choices: ['ほぼ同じ結果', '速さは違っても最後は同程度', '結果が異なることもある'],
    hint: '初期の境界と学習後の境界を比べよう。今回の回数で進みが遅くても、今後も学習できないとは限りません。初期値を変えて何度か確かめよう。',
  },
  depth: {
    ...common, tab: 'C　深さと勾配', title: 'ネットワークを深くすれば学習しやすくなるのか？',
    width: 6, values: [2, 4, 6], activation: 'Sigmoid', activations: ['Sigmoid', 'Tanh', 'ReLU'],
    question: '同じ更新回数で、どのモデルの損失が最も小さくなるだろう？',
    hint: '損失が高いまま入力側の勾配が小さい場合と、損失が十分に下がった後を比べよう。深さとともにパラメータ数も変わるため、同じ更新回数でも計算量は異なります。',
  },
};
