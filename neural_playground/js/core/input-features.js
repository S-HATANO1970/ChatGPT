// 描画範囲と変換式をここで定義します。range と多項式の次数 degree は色尺度にだけ使います。
export const featureDefinitions = Object.freeze([
  { id: 'x1', label: 'x₁', description: '横座標', defaultEnabled: true, degree: 1, range: [-1, 1], transform: x => x },
  { id: 'x2', label: 'x₂', description: '縦座標', defaultEnabled: true, degree: 1, range: [-1, 1], transform: (_, y) => y },
  { id: 'x1_squared', label: 'x₁²', description: '横座標の二乗', degree: 2, range: [0, 1], transform: x => x ** 2 },
  { id: 'x2_squared', label: 'x₂²', description: '縦座標の二乗', degree: 2, range: [0, 1], transform: (_, y) => y ** 2 },
  { id: 'x1_x2', label: 'x₁ × x₂', description: '横座標と縦座標の積', degree: 2, range: [-1, 1], transform: (x, y) => x * y },
  { id: 'sin_x1', label: 'sin(x₁)', description: '横座標の正弦（ラジアン）', range: [-1, 1], transform: x => Math.sin(x) },
  { id: 'sin_x2', label: 'sin(x₂)', description: '縦座標の正弦（ラジアン）', range: [-1, 1], transform: (_, y) => Math.sin(y) },
].map(Object.freeze));

export const featuresById = new Map(featureDefinitions.map(feature => [feature.id, feature]));
export const defaultFeatures = Object.freeze(featureDefinitions.filter(feature => feature.defaultEnabled).map(feature => feature.id));

export function resolveInputFeatures(ids) {
  if (!Array.isArray(ids) || !ids.length || new Set(ids).size !== ids.length ||
      Array.from(ids).some(id => !featuresById.has(id))) {
    throw new RangeError('inputFeatures に重複のない有効な特徴量を1個以上指定してください。');
  }
  return ids.map(id => featuresById.get(id));
}
