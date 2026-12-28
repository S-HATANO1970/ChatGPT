export const sampling = {
  pattern: 'circles', noise: 0.05, trainSeed: 51, validationSeed: 62, validationCount: 200,
  trainCount: 40, flipRatio: 0.15, sizes: [20, 80, 200], coverageCount: 80,
  challengeSeed: 902, challengeValidationSeed: 903, challengeCount: 80, testCount: 300,
};
export const defaults = {
  layers: [8, 8], activation: 'Tanh', seed: 5, initialization: 'legacy',
  features: ['x1','x2'], rate: 0.25, limit: 2000, interval: 10,
};
export const widths = [2, 4, 8];
export const checkpoints = [40, 621, 2000];
export const challenge = { ...defaults, layers: [4], rate: 0.5 };
export const rates = [0.01, 0.05, 0.1, 0.25, 0.5, 0.75, 1];
export const topics = {
  a: {
    tab: 'A　学習回数', title: '学習すればするほど優秀になるのか？',
    question: '学習を続けると検証損失はどうなる？', choices: ['下がり続ける','途中から上がる','ほぼ変わらない'],
    hint: '検証損失が最小のときと最後の境界を見比べよう。多項式回帰で曲線を一つひとつの点に合わせすぎたときと、どこが似ているだろう？',
  },
  b: {
    tab: 'B　モデル規模', title: '複雑なモデルほど優秀なのか？',
    question: '最後の検証正解率が一番高いのは？', choices: ['小規模','中規模','大規模'],
    hint: '訓練と検証で順位は変わった？　同じ回数でも学習速度は違います。検証損失が最小だった時点でも比較しよう。',
  },
  amount: {
    tab: 'C-1　データ量', title: 'どのようなデータで学習すればよいのか？　量を変える',
    question: '検証正解率が最も高くなるのは？', choices: sampling.sizes.map(n => n + '件'),
    hint: '少数の点を完全に分類できても、未知の点はどうだろう？　データを増やすと1回の更新に使う件数も計算量も増えます。',
  },
  coverage: {
    tab: 'C-2　データ分布', title: 'データ数が同じなら性能も同じなのか？',
    question: '右半分での検証正解率が高いのは？', choices: ['全体に分布','左半分のみ','同程度'],
    hint: '訓練点がない場所にも予測は出ます。その予測は信頼できる？　写真の撮影角度や照明が偏っている場合にも置き換えて考えよう。',
  },
  select: {
    tab: 'D-1　モデル選択', title: '本当に優秀なモデルを選べるか？',
    hint: '何を根拠に選んだだろう？　検証データで選んだモデルの最終評価には、さらに別のテストデータが必要です。',
  },
  build: {
    tab: 'D-2　総合課題', title: '自分で構築したモデルを未知のデータで評価しよう',
    hint: 'LAB 00 を思い出そう。円の中心からの距離を表すには、どの特徴量を組み合わせるとよいだろう？　隠れ層なしでも試してみよう。',
  },
};
