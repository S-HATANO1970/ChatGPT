export const layerRolePreset = {
  dataset: { pattern: 'square', count: 200, noise: 0, seed: 42 },
  activation: 'ReLU',
  // 角度は右が0°、上が90°。offset は原点から反応開始線までの符号付き距離。
  // outputWeight は接続を利用する場合の重み。enabled は開始時の接続状態。
  neurons: [
    { name: 'H1', role: '右側の特徴', description: '右側にはみ出した点に反応', angle: 0, offset: .45, outputWeight: 1, enabled: true },
    { name: 'H2', role: '左側の特徴', description: '左側にはみ出した点に反応', angle: 180, offset: .45, outputWeight: 1, enabled: true },
    { name: 'H3', role: '上側の特徴', description: '上側にはみ出した点に反応', angle: 90, offset: .45, outputWeight: 1, enabled: true },
    { name: 'H4', role: '下側の特徴', description: '下側にはみ出した点に反応', angle: -90, offset: .45, outputWeight: 1, enabled: true },
  ],
  // 既存の色・ラベルに合わせ、中心のクラス0の確率を0.5未満にする。
  outputLayer: { bias: -.01, activation: 'Sigmoid' },
  controls: { angleRange: [-90, 90], angleStep: 5, offsetRange: [-.3, .95], offsetStep: .05 },
};
