export const QUADRATIC = {
  loss: weight => 14 / 3 * (weight - 2) ** 2,
  gradient: weight => 28 / 3 * (weight - 2),
  xRange: [-2, 6], yMaximum: 80,
};

export const TWO_VALLEYS = {
  loss: weight => (weight ** 2 - 1) ** 2 + 0.3 * weight + 1,
  gradient: weight => 4 * weight * (weight ** 2 - 1) + 0.3,
  xRange: [-1.75, 1.75], yMaximum: 6,
};

export const MAX_DEMO_UPDATES = 60;

export function predictionRows(weight) {
  return [1, 2, 3].map(input => ({
    input, expected: input * 2, predicted: input * weight, error: input * weight - input * 2,
  }));
}

export function descentStep(surface, weight, rate) {
  const gradient = surface.gradient(weight);
  const delta = -rate * gradient;
  const next = weight + delta;
  const nextLoss = surface.loss(next);
  if (!Number.isFinite(nextLoss) || Math.abs(next) > 1e6 || nextLoss > 1e12) {
    throw new RangeError('数値が安全に表示できる範囲を超えるため、直前の結果を残して停止しました。');
  }
  return { weight, loss: surface.loss(weight), gradient, delta, next, nextLoss };
}

export const DESCENT_STAGES = {
  'loss-weight': { surface: QUADRATIC, initial: [-1], rates: [0.05], manual: true },
  'gradient-step': { surface: QUADRATIC, initial: [-1], rates: [0.05], starts: [-2, 6, 0.1] },
  'step-size': { surface: QUADRATIC, initial: [-1, -1], rates: [0.01, 0.05], chooseRate: true },
  'two-valleys': { surface: TWO_VALLEYS, initial: [-1.45, 1.45], rates: [0.05, 0.05], sharedRate: true, starts: [-1.5, 1.5, 0.05] },
};
