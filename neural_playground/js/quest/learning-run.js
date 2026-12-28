import { DEFAULT_TRAINING, Trainer } from '../core/trainer.js';

export function learningSettings(config) {
  const { epochs, learningRate, batchSize, seed } = config.training ?? {};
  const { epochsPerFrame, intervalMs } = config.animation ?? {};
  for (const [path, value, min, max, integer] of [
    ['training.epochs', epochs, 1, 10000, true],
    ['training.learningRate', learningRate, 0, 10, false],
    ['training.batchSize', batchSize, 1, 2000, true],
    ['training.seed', seed, 0, 4294967295, true],
    ['animation.epochsPerFrame', epochsPerFrame, 1, 10000, true],
    ['animation.intervalMs', intervalMs, 16, 5000, true],
  ]) {
    if (!Number.isFinite(value) || value < min || value > max || (integer ? !Number.isInteger(value) : value === min)) {
      const range = integer ? min + '〜' + max : min + ' より大きく ' + max + ' 以下';
      throw new Error(path + ' には ' + range + ' の' + (integer ? '整数' : '数値') + 'を指定してください。');
    }
  }
  const training = { ...DEFAULT_TRAINING, learningRate, batchSize, shuffleSeed: seed };
  return { training, epochs, animation: { epochsPerFrame, intervalMs } };
}

export function learningRun(state, { epochs, animation }) {
  const trainer = new Trainer(state);
  return {
    state,
    trainer,
    epochs,
    intervalMs: animation.intervalMs,
    updatesPerSecond: 1000 * animation.epochsPerFrame * trainer.batchesPerEpoch / animation.intervalMs,
    get active() { return trainer.epochs < epochs; },
    step() { trainer.step(); },
  };
}
