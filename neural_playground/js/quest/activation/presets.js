// 分布カードの説明・観察のヒントと、固定する実験条件をここで編集します。
// dataset: pattern はデータの形、count は点の総数、noise は座標のずれの最大幅。
// seed は乱数シード、spread はノイズを加える前の座標に掛ける倍率（1 で等倍）。
// activation は初期表示。Linear はカード上の「活性化なし（Identity）」です。
// hiddenLayers は入力側から並べます。1オブジェクトが1ニューロンです。
// weights は前層の並び順（最初は [x1, x2]）。bias は重み付き和に足す値です。
// outputLayer の weights は最後の隠れ層の並び順。出力の activation は Sigmoid 固定です。
// 重み・バイアスは毎回の学習開始値。training.seed はミニバッチの並べ替え用です。
// animation: intervalMs ごとに描画。epochsPerFrame はその間に進めるエポック数の目安です。
// hints は選択中の活性化関数に対応する観察の問いです。

const linearPreset = {
  id: 'linear',
  name: '直線分離',
  description: '青とオレンジの点が、斜めの直線を挟んで並んでいます。',
  dataset: { pattern: 'linear', count: 160, noise: 0.035, seed: 42, spread: 1 },
  activation: 'Linear',
  training: { epochs: 100, learningRate: 0.06, batchSize: 24, seed: 2718 },
  animation: { epochsPerFrame: 2, intervalMs: 180 },
  hiddenLayers: [
    { neurons: [{ weights: [0.2, 1], bias: 0 }] },
  ],
  outputLayer: { weights: [1], bias: 0.54, activation: 'Sigmoid' },
  hints: {
    Linear: '境界の向きと位置が、点の並びに合わせてどう動くかを追いましょう。',
    ReLU: '隠れニューロンの出力が0になる側を探しましょう。活性化なしで実行したときと境界の形を見比べましょう。',
    Sigmoid: '学習中に境界が現れたら、出力層の重みとバイアスに注目しましょう。',
    Tanh: '隠れニューロンの出力図と分類境界をReLUの場合と見比べましょう。境界はどんな形ですか。',
  },
};

const xorPreset = {
  id: 'xor',
  name: 'XOR',
  description: '斜め向かいの領域が同じクラスです。1本の直線で4つの領域を分けられるでしょうか。',
  dataset: { pattern: 'xor', count: 192, noise: 0.025, seed: 42, spread: 1 },
  activation: 'Linear',
  training: { epochs: 120, learningRate: 0.035, batchSize: 24, seed: 2718 },
  animation: { epochsPerFrame: 2, intervalMs: 180 },
  hiddenLayers: [
    {
      neurons: [
        // 1・2は入力の差に、3・4は入力の和に、互いに逆向きに反応します。
        { weights: [1, -1], bias: -0.16 },
        { weights: [-1, 1], bias: -0.16 },
        { weights: [1, 1], bias: -0.16 },
        { weights: [-1, -1], bias: -0.16 },
      ],
    },
  ],
  outputLayer: { weights: [1.1, 0.9, -1, -1], bias: -0.90, activation: 'Sigmoid' },
  hints: {
    Linear: '分類境界が現れたら、その形に注目しましょう。学習が進んでも誤分類が残るのはどの領域ですか。',
    ReLU: 'オレンジの領域がどこから広がるかを追いましょう。ニューロン1・2が反応する向きも手掛かりです。',
    Sigmoid: 'ReLUの場合と同じ回数だけ学習させ、境界が現れる場所と正解率の推移を見比べましょう。',
    Tanh: 'ニューロン1と2の出力図と境界の変化を見て、ReLUで実行したときと見比べましょう。',
  },
};

const squarePreset = {
  id: 'square',
  name: '四角形',
  description: '中心の四角いまとまりが青、その外側がオレンジです。',
  dataset: { pattern: 'square', count: 160, noise: 0.024, seed: 53, spread: 1 },
  activation: 'ReLU',
  training: { epochs: 150, learningRate: 0.26, batchSize: 24, seed: 2718 },
  animation: { epochsPerFrame: 2, intervalMs: 180 },
  hiddenLayers: [
    {
      neurons: [
        // 右・左・上・下に反応するニューロンです。
        { weights: [1, 0], bias: -0.37 },
        { weights: [-1, 0], bias: -0.37 },
        { weights: [0, 1], bias: -0.37 },
        { weights: [0, -1], bias: -0.37 },
      ],
    },
  ],
  outputLayer: { weights: [1, 1, 1, 1], bias: -0.48, activation: 'Sigmoid' },
  hints: {
    Linear: '中心を囲む境界ができるか考えてから、学習中に現れる境界の形を観察しましょう。',
    ReLU: '中心を囲む境界の辺と角に注目しましょう。上下左右のうち、どのニューロンがその方向に反応していますか。',
    Sigmoid: '学習後の中心付近と四隅の分類を確認し、ReLUの場合と見比べましょう。',
    Tanh: '境界ができたらその角に注目し、ReLUで実行したときの形と見比べましょう。',
  },
};

const circlePreset = {
  id: 'circle',
  name: '円形',
  description: '青い点が中心に、オレンジの点がその外側の輪にあります。',
  dataset: { pattern: 'circles', count: 168, noise: 0.020, seed: 71, spread: 1 },
  activation: 'Tanh',
  training: { epochs: 120, learningRate: 0.025, batchSize: 24, seed: 2718 },
  animation: { epochsPerFrame: 2, intervalMs: 180 },
  hiddenLayers: [
    {
      neurons: [
        // 8方向への反応を足し、中心の周りを囲みます。
        { weights: [2, 0], bias: -1.35 },
        { weights: [1.414, 1.414], bias: -1.35 },
        { weights: [0, 2], bias: -1.35 },
        { weights: [-1.414, 1.414], bias: -1.35 },
        { weights: [-2, 0], bias: -1.35 },
        { weights: [-1.414, -1.414], bias: -1.35 },
        { weights: [0, -2], bias: -1.35 },
        { weights: [1.414, -1.414], bias: -1.35 },
      ],
    },
  ],
  outputLayer: { weights: [1, 1, 1, 1, 1, 1, 1, 1], bias: 0, activation: 'Sigmoid' },
  hints: {
    Linear: '中心とその周りをどこまで分けられるでしょうか。Tanhで学習したときと境界の形を比べましょう。',
    ReLU: '中心付近での各ニューロンの出力と、学習につれて変わる出力層の重みを観察しましょう。',
    Sigmoid: '学習中、中心と外側の輪に背景色の違いが現れるか観察しましょう。',
    Tanh: '中心付近の背景色と、周囲に広がる境界の形がどう変わるかを追いましょう。',
  },
};

// 並び順がカードの表示順です。先頭のプリセットを最初に表示します。
export const presets = [linearPreset, xorPreset, squarePreset, circlePreset];
