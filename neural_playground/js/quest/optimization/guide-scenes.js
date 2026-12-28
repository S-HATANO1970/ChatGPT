export const guideTiming = {
  focus: 250,
  flow: 400,
  flowOffset: 280,
  bar: 470,
  map: 360,
  pulse: 410,
};

export const introduction = {
  focus: 'results',
  anchor: 'map',
  note: '散布図の点を選び、「工程を進める」でそのデータの流れを追いましょう。',
};

export const guideScenes = [
  {
    stage: 0, compute: true, title: '順伝播 — 入力から予測まで', focus: 'network', anchor: 'network',
    note: '入力データが各ニューロンを通じて変換され、最後に予測確率が計算されます。',
    effect: 'forward', duration: 690,
  },
  {
    stage: 1, compute: true, title: '損失計算 — 予測と正解を比較', focus: 'prediction-loss', anchor: 'map',
    note: '予測結果と正解を比較して損失を計算します。実際の学習には訓練データ全体の損失を使用します。',
    related: ['total-loss', 'results'], duration: 350,
  },
  {
    stage: 2, compute: true, title: '誤差逆伝播 — 出力側から勾配を計算', focus: 'network', anchor: 'network',
    note: '出力側から逆方向に計算を進め、それぞれの重みとバイアスに関する損失の勾配を求めます。',
    effect: 'backward', duration: 690,
  },
  {
    stage: 2, compute: false, title: '誤差逆伝播 — 各パラメータの勾配を観察', focus: 'bars', anchor: 'bars',
    note: 'パラメータによって勾配の大きさや符号が異なります。まだ重みやバイアスは変更されていません。',
    effect: 'grow', duration: 490,
  },
  {
    stage: 3, compute: true, title: 'パラメータ更新 — 勾配と反対方向へ', focus: 'bars', anchor: 'bars',
    note: '勾配と反対の方向へ、すべてのパラメータを同時に更新します。',
    related: ['network', 'parameter'], preview: true, effect: 'reverse-bars', duration: 500,
  },
  {
    stage: 3, compute: false, title: '更新結果の確認 — 分類境界と損失', focus: 'results', anchor: 'map',
    note: '更新された重みとバイアスによって、分類結果や損失がどのように変化したかを確認しましょう。',
    related: ['total-loss', 'loss-history'], effect: 'result',
  },
];
