import { sigmoid } from './activations.js';
import { evaluateModel } from './metrics.js';
import { NeuralNetwork } from './neural-network.js';
import { createRandom, shuffle, validateSeed } from './random.js';

export const DEFAULT_TRAINING = Object.freeze({
  learningRate: 0.12, batchSize: 16, speed: 40, shuffleSeed: 2718,
});

export function validateTraining({ learningRate, batchSize, speed, shuffleSeed }) {
  if (!Number.isFinite(learningRate) || learningRate <= 0 || learningRate > 10 ||
      !Number.isInteger(batchSize) || batchSize < 1 || batchSize > 2000 ||
      !Number.isInteger(speed) || speed < 1 || speed > 240) {
    throw new RangeError('学習率は 0 より大きく 10 以下、バッチサイズは 1〜2000、学習速度は 1〜240 を指定してください。');
  }
  return { learningRate, batchSize, speed, shuffleSeed: validateSeed(shuffleSeed) };
}

function* batchForwardFrames(network, points) {
  const output = network.createBuffer();
  const logits = network.sizes.slice(1).map(size => new Float64Array(size));
  for (const { x1, x2, label } of points) {
    network.forward(x1, x2, output, logits);
    yield { label, output, logits };
  }
}

export function batchGradients(network, points) {
  return gradientsFromForward(network, batchForwardFrames(network, points));
}

// Frames and gradients must use the same parameters throughout an update cycle.
export function gradientsFromForward(network, frames) {
  const layers = network.layers;
  const deltas = layers.map(layer => new Float64Array(layer.length));
  const gradients = layers.map(layer => layer.map(({ weights }) => ({ weights: weights.map(() => 0), bias: 0 })));

  let count = 0;
  for (const { label, output, logits } of frames) {
    count++;
    const last = layers.length - 1;
    const logit = logits[last][0];
    // This form preserves small gradients for confidently correct predictions.
    deltas[last][0] = label === 1 ? -sigmoid(-logit) : sigmoid(logit);
    for (let layer = last; layer >= 0; layer--) {
      for (let index = 0; index < layers[layer].length; index++) {
        if (layer < last) {
          let error = 0;
          for (let next = 0; next < layers[layer + 1].length; next++) {
            error += layers[layer + 1][next].weights[index] * deltas[layer + 1][next];
          }
          deltas[layer][index] = error * network.activations[layer].derivative(logits[layer][index]);
        }
        const delta = deltas[layer][index];
        const gradient = gradients[layer][index];
        gradient.bias += delta;
        for (let input = 0; input < gradient.weights.length; input++) {
          gradient.weights[input] += delta * output[layer][input];
        }
      }
    }
  }

  if (!count) throw new Error('学習データがありません。');
  return gradients.map(layer => layer.map(({ weights, bias }) => ({
    weights: weights.map(weight => finiteGradient(weight / count)),
    bias: finiteGradient(bias / count),
  })));
}

function finiteGradient(value) {
  if (!Number.isFinite(value)) throw new Error('勾配が有限値の範囲を超えました。');
  return value;
}

export function applyGradients(network, gradients, learningRate) {
  const next = network.layers.map((layer, index) => layer.map(({ weights, bias }, neuron) => {
    const gradient = gradients[index][neuron];
    return {
      weights: weights.map((weight, input) => weight - learningRate * gradient.weights[input]),
      bias: bias - learningRate * gradient.bias,
    };
  }));
  try {
    network.setParameters(next);
  } catch {
    throw new Error('更新後の重みかバイアスが許容範囲を超えました。学習率や開始値を確認してください。');
  }
}

export class Trainer {
  constructor(state, checkpoint, { recordHistory = true } = {}) {
    this.state = state;
    this.settings = state.training;
    this.recordHistory = recordHistory;
    this.initialParameters = checkpoint?.initialParameters ?? state.network.getParameters();
    this.updates = checkpoint?.updates ?? 0;
    this.epochs = checkpoint?.epochs ?? 0;
    this.history = checkpoint?.history ?? (recordHistory ? [this.measure()] : []);
    this.offset = (this.updates - this.epochs * this.batchesPerEpoch) * this.settings.batchSize;
  }

  get batchesPerEpoch() {
    return Math.ceil(this.state.data.train.length / this.settings.batchSize);
  }

  measure() {
    const { train, test } = evaluateModel(this.state);
    return { epoch: this.epochs, updates: this.updates, train, test };
  }

  initialState() {
    const { network, weightSeed } = this.state;
    const initial = new NeuralNetwork(network.hiddenLayers, network.activation, weightSeed, network.initialization, network.inputFeatures);
    initial.setParameters(this.initialParameters);
    return { ...this.state, network: initial };
  }

  step() {
    const { train } = this.state.data;
    if (!train.length) throw new Error('学習データがありません。');
    const { batchSize, learningRate, shuffleSeed } = this.settings;
    // Each epoch has its own derived seed, so restoring the cursor recreates its order.
    this.order ??= shuffle([...train], createRandom((shuffleSeed + Math.imul(this.epochs, 0x9E3779B9)) >>> 0));
    const end = Math.min(this.offset + batchSize, train.length);
    const { network } = this.state;
    const gradients = batchGradients(network, this.order.slice(this.offset, end));
    applyGradients(network, gradients, learningRate);
    this.updates++;
    this.offset = end;
    if (end === train.length) {
      this.epochs++;
      this.offset = 0;
      this.order = undefined;
      if (this.recordHistory) this.history.push(this.measure());
    }
  }

  reset() {
    this.state.network.setParameters(this.initialParameters);
    this.updates = 0;
    this.epochs = 0;
    this.offset = 0;
    this.order = undefined;
    this.history = this.recordHistory ? [this.measure()] : [];
  }

  getHistory() {
    return this.history.map(({ train, test, ...position }) => ({
      ...position, train: { ...train }, test: { ...test },
    }));
  }
}
