// 実験B。count と学習用割合は共通。分布ごとに形、乱数シード、座標のノイズを指定します。
export const datasetPresets = [
  { id: 'xor', name: 'XOR', pattern: 'xor', seed: 42, noise: 0.025, description: 'まず隠れ層1層の [1] と [4] を試し、斜め向かいを分けられるか予想しましょう。' },
  { id: 'linear', name: '直線分離', pattern: 'linear', seed: 42, noise: 0.025, description: '最小構成でどこまで分けられるか予想しましょう。' },
  { id: 'circle', name: '円形', pattern: 'circles', seed: 42, noise: 0.025, description: '中心を囲む境界ができるか、[1] と [4] で比べましょう。' },
  { id: 'spiral', name: '渦巻き', pattern: 'spiral', seed: 42, noise: 0.025, description: '複雑な分布です。深くすれば学習が進むか、境界と損失の両方で比べましょう。' },
];

// 並び順がカード順。highlightHiddenLayer は強調する隠れ層の番号（0始まり、任意）。
export const architecturePresets = [
  { id: 'minimal', name: '最小構成', hiddenLayers: [1], description: '1個の特徴でどこまで分類できる？' },
  { id: 'basic', name: '基本構成', hiddenLayers: [4], description: '幅・深さを比べるときの基準。' },
  { id: 'wide', name: '幅を広げる', hiddenLayers: [8], description: '1層で特徴を多く作る。' },
  { id: 'depth2', name: '2層構成', hiddenLayers: [4, 4], description: '作った特徴をもう一度変換する。' },
  { id: 'depth3', name: '3層構成', hiddenLayers: [4, 4, 4], description: '幅を揃えたまま変換を重ねる。' },
  { id: 'bottleneck', name: 'ボトルネック', hiddenLayers: [4, 1, 4], highlightHiddenLayer: 1, description: '中間層から次の層へ1つの値を渡す。' },
];

// 比較ガイドは構造のidを参照します。層構成の数値は上の定義から表示します。
export const comparisonGuides = [
  { title: '幅を比較', shapes: ['minimal', 'basic', 'wide'], description: '同じ層の特徴の数に注目しましょう。' },
  { title: '深さを比較', shapes: ['basic', 'depth2', 'depth3'], description: '特徴の変換を重ねると何が変わるでしょうか。' },
  { title: 'ボトルネックを比較', shapes: ['depth3', 'bottleneck'], description: '中間層から後続に渡す特徴を見比べましょう。' },
];

// 両構成でデータ分割・シャッフル・初期化方式を揃えます。
// 構造が違う場合、同じシードから生成される初期重みも異なります。
export const trainingConfig = {
  data: { count: 160, trainRatio: 0.8, splitSeed: 31415 },
  activation: 'Tanh',
  outputActivation: 'Sigmoid',
  initialization: 'adaptive',
  weightSeed: 42,
  training: { epochs: 150, learningRate: 0.30, batchSize: 16, seed: 2718 },
  animation: { epochsPerFrame: 3, intervalMs: 190 },
};
