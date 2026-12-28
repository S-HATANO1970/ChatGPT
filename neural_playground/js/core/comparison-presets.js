import { DEFAULT_COMMON } from './comparison.js';
import { DEFAULT_CONDITIONS } from './experiment-state.js';

function preset(name, note, a, b, options = {}) {
  const { pattern = 'xor', count = 200, noise = 0.045, epochs = 60, seedB = 42, activations = ['Tanh', 'Tanh'] } = options;
  return {
    name, note, epochs,
    common: {
      ...DEFAULT_COMMON, dataset: { ...DEFAULT_COMMON.dataset, pattern, count, noise },
      training: { ...DEFAULT_COMMON.training, learningRate: 0.25 },
    },
    models: [a, b].map((hiddenLayers, index) => ({
      model: { ...DEFAULT_CONDITIONS.model, hiddenLayers, activation: activations[index], weightSeed: index ? seedB : 42 },
    })),
  };
}

export const COMPARISON_PRESETS = [
  preset('A｜直線による分類の限界', '同じXORデータで決定境界を観察します。', [], [6]),
  preset('B｜ニューロン数を増やす', '隠れ層を1層に固定し、1個と6個を比べます。', [1], [6]),
  preset('C｜隠れ層を増やす', '隠れ層の幅を6に固定します。層を重ねると総ニューロン数とパラメータ数も増えます。', [6], [6, 6], { pattern: 'circles' }),
  preset('D｜浅く広いモデルと深く狭いモデル', '隠れ層の総ニューロン数を8にそろえ、配置とパラメータ数の違いを確認します。', [8], [2, 2, 2, 2]),
  preset('E｜活性化関数の意義', '同じ初期パラメータで開始します。Linearの隠れ層を重ねたモデルの決定境界は直線です。', [6, 4], [6, 4], { pattern: 'circles', activations: ['Linear', 'Tanh'] }),
  preset('F｜初期値の違い', '初期化シードだけを変え、学習曲線を比べます。', [3, 3], [3, 3], { seedB: 99 }),
  preset('G｜学習データへの適合と汎化', 'ノイズを含む小標本で、75エポック付近から300エポックまでの学習用とテスト用の損失を比べます。', [2], [8, 8, 8], { count: 45, noise: 0.29, epochs: 300 }),
];
