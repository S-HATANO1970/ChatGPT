import { EXPERIMENT_DOMAIN } from '../../core/dataset.js';
import { defaultFeatures } from '../../core/input-features.js';
import { DEFAULT_TRAINING } from '../../core/trainer.js';

// 両課題で選べる分布。先頭は課題を開いたときに選択する分布です。
export const featureComparisonPatterns = ['square', 'circles', 'periodic', 'xor'];

export const lab00Presets = {
  // 同じ分布では、両モデルで点・分割・学習条件を共有します。
  dataset: { domain: EXPERIMENT_DOMAIN, seed: 42, count: 200, noise: 0.025, trainRatio: 0.8, splitSeed: 31415 },
  training: { ...DEFAULT_TRAINING, learningRate: 0.12, batchSize: 16, shuffleSeed: 2718 },
  targetTrainAccuracy: 0.95,
  evaluationInterval: 5,
  // 速度はタイマーと描画間隔だけに適用し、勾配計算には使いません。
  speed: {
    normal: { updatesPerSecond: 40, refreshInterval: 160 },
    fast: { updatesPerSecond: 480, refreshInterval: 220 },
  },
  // 乱数初期化の方式とシード。出力層は共通エンジンの Sigmoid です。
  model: { activation: 'ReLU', initialization: 'adaptive', weightSeed: 42 },
  logistic: { hiddenLayers: [] },
  neural: { hiddenLayers: [6, 6, 6, 6], inputFeatures: defaultFeatures },
  // 分布ごとの上限。必要に応じて dataset、training、targetTrainAccuracy も上書きできます。
  experiments: {
    linear: { maxUpdates: 320, label: '直線', hint: 'x₂の値が違っても、x₁が同じ二点にモデルは同じ予測を返すでしょうか？' },
    periodic: { maxUpdates: 2500, label: '周期型', hint: '横や縦に進むと、点の色はどう繰り返しますか？　似た繰り返し方をする入力カードを探しましょう。' },
    xor: { maxUpdates: 800, label: 'XOR', hint: '象限によって符号が変化する特徴量はないでしょうか？' },
    square: { maxUpdates: 800, label: '四角形', hint: '中心の点では、横と縦それぞれの座標の絶対値はどうなっていますか？' },
    circles: { maxUpdates: 800, label: '円形', hint: '円の中心からの距離と関係する特徴量はないでしょうか？' },
    spiral: { maxUpdates: 5000, label: '螺旋形', hint: '腕に沿って中心から外へ進むとき、座標の符号は何度変わるでしょうか？' },
  },
};
