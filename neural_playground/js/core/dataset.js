import { createRandom, shuffle, validateSeed } from './random.js';

export const DOMAIN = 1;
export const EXPERIMENT_DOMAIN = 6;
// 正弦の和がゼロに近い点を避け、境界の両側を見分けやすくする。
const PERIODIC_MARGIN = 0.15;

export const DISTRIBUTIONS = Object.freeze({
  linear: '直線分離型',
  periodic: '周期型',
  xor: 'XOR型',
  square: '四角形型',
  circles: '同心円型',
  spiral: 'らせん型',
});
export const DISTRIBUTION_ORDER = Object.freeze(Object.keys(DISTRIBUTIONS));

export function datasetDomain({ pattern, domain }) {
  return domain === undefined ? (pattern === 'periodic' ? EXPERIMENT_DOMAIN : DOMAIN) : domain;
}

export function generateDataset(settings) {
  const { pattern, seed, count, noise, trainRatio, splitSeed = null, spread = 1 } = settings;
  const domain = datasetDomain(settings);
  if (pattern === 'clusters') throw new RangeError('廃止された分布の保存データです。周期型を選んで新しい実験を開始してください。');
  if (![DOMAIN, EXPERIMENT_DOMAIN].includes(domain)) throw new RangeError('座標範囲が不正です。');
  if (typeof pattern !== 'string' || !Object.hasOwn(DISTRIBUTIONS, pattern) || !Number.isInteger(count) ||
      count < 2 || count > 2000 || !Number.isFinite(noise) || noise < 0 ||
      noise > 0.3 || !Number.isFinite(trainRatio) || trainRatio <= 0 || trainRatio > 1) {
    throw new RangeError('データセットの条件が範囲外です。');
  }
  if (!Number.isFinite(spread) || spread <= 0 || spread > 2) {
    throw new RangeError('データの広がりは 0 より大きく 2 以下を指定してください。');
  }
  const random = createRandom(validateSeed(seed));
  const signed = () => 2 * random() - 1;
  const clamp = value => Math.max(-DOMAIN, Math.min(DOMAIN, value));
  const points = Array.from({ length: count }, (_, index) => {
    const label = index % 2;
    let x1, x2;
    switch (pattern) {
      case 'periodic': {
        // 座標にノイズを加えた後で判定。原点反転で正弦の和の符号を変え、クラス数を揃える。
        for (let attempt = 0; attempt < 100; attempt++) {
          x1 = domain * clamp(signed() * spread + noise * signed());
          x2 = domain * clamp(signed() * spread + noise * signed());
          const score = Math.sin(x1) + Math.sin(x2);
          if (Math.abs(score) <= Math.min(PERIODIC_MARGIN, domain * spread * 0.1)) continue;
          if (Number(score > 0) !== label) { x1 = -x1; x2 = -x2; }
          return { x1, x2, label };
        }
        throw new RangeError('周期型の点を生成できません。データの広がりを確認してください。');
      }
      case 'linear': {
        const offset = (0.12 + random() * 0.57) * (label ? 1 : -1);
        const along = signed() * 0.73;
        x1 = 0.8 * offset - 0.6 * along;
        x2 = 0.6 * offset + 0.8 * along;
        break;
      }
      case 'circles': {
        const angle = random() * 2 * Math.PI;
        const radius = label ? 0.68 + random() * 0.16 : 0.12 + random() * 0.25;
        x1 = radius * Math.cos(angle);
        x2 = radius * Math.sin(angle);
        break;
      }
      case 'xor': {
        const sign = random() < 0.5 ? -1 : 1;
        x1 = sign * (0.13 + random() * 0.71);
        x2 = sign * (label ? -1 : 1) * (0.13 + random() * 0.71);
        break;
      }
      case 'square': {
        x1 = signed() * 0.32;
        x2 = signed() * 0.32;
        if (label) {
          const side = (0.56 + random() * 0.33) * (random() < 0.5 ? -1 : 1);
          const along = signed() * 0.89;
          [x1, x2] = random() < 0.5 ? [side, along] : [along, side];
        }
        break;
      }
      case 'spiral': {
        const progress = random();
        const radius = 0.11 + 0.76 * progress;
        const angle = progress * 2.9 * Math.PI + label * Math.PI;
        x1 = radius * Math.cos(angle);
        x2 = radius * Math.sin(angle);
        break;
      }
    }
    return { x1: domain * clamp(x1 * spread + noise * signed()), x2: domain * clamp(x2 * spread + noise * signed()), label };
  });
  shuffle(points, random);
  const trainCount = Math.max(1, Math.floor(count * trainRatio + (splitSeed === null ? 0 : 1e-10)));
  if (splitSeed === null) {
    return { points, train: points.slice(0, trainCount), test: points.slice(trainCount) };
  }
  const splitRandom = createRandom(validateSeed(splitSeed));
  const classes = [[], []];
  for (const point of points) classes[point.label].push(point);
  const keepBoth = trainCount >= 2 && count - trainCount >= 2 && classes.every(group => group.length >= 2);
  const classZeroCount = Math.min(
    classes[0].length - Number(keepBoth),
    trainCount - Number(keepBoth),
    Math.max(Number(keepBoth), trainCount - classes[1].length + Number(keepBoth),
      Math.round(trainCount * classes[0].length / count)),
  );
  const selected = new Set([
    ...shuffle(classes[0], splitRandom).slice(0, classZeroCount),
    ...shuffle(classes[1], splitRandom).slice(0, trainCount - classZeroCount),
  ]);
  return { points, train: points.filter(point => selected.has(point)), test: points.filter(point => !selected.has(point)) };
}
