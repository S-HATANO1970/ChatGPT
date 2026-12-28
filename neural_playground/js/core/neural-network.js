import { defaultFeatures, resolveInputFeatures } from './input-features.js';
import { ACTIVATIONS } from './activations.js';
import { createRandom, validateSeed } from './random.js';

export const MAX_LAYERS = 6;
export const MAX_NEURONS = 8;
export const PARAMETER_LIMIT = 1e6;

function validateParameter(value) {
  if (!Number.isFinite(value) || Math.abs(value) > PARAMETER_LIMIT) {
    throw new RangeError('重みとバイアスは −1000000〜1000000 の有限な数値を指定してください。');
  }
  return value;
}

export class NeuralNetwork {
  constructor(hiddenLayers, activation, seed, initialization = 'legacy', inputFeatures = defaultFeatures) {
    if (!Array.isArray(hiddenLayers) || hiddenLayers.length > MAX_LAYERS ||
        !Array.from(hiddenLayers).every(size => Number.isInteger(size) && size >= 1 && size <= MAX_NEURONS) ||
        typeof activation !== 'string' || !Object.hasOwn(ACTIVATIONS, activation) ||
        !['legacy', 'adaptive'].includes(initialization)) {
      throw new RangeError('ネットワークの構成が範囲外です。');
    }
    this.hiddenLayers = Object.freeze([...hiddenLayers]);
    this.features = Object.freeze(resolveInputFeatures(inputFeatures));
    this.inputFeatures = Object.freeze([...inputFeatures]);
    this.sizes = Object.freeze([this.features.length, ...hiddenLayers, 1]);
    this.setHiddenActivation(activation);
    this.initialization = initialization;
    this.reset(seed);
  }

  setHiddenActivation(activation) {
    if (typeof activation !== 'string' || !Object.hasOwn(ACTIVATIONS, activation)) {
      throw new RangeError('未対応の活性化関数です。');
    }
    this.activation = activation;
    this.activations = [...this.hiddenLayers.map(() => ACTIVATIONS[activation]), ACTIVATIONS.Sigmoid];
  }

  reset(seed) {
    const random = createRandom(validateSeed(seed));
    this.layers = this.sizes.slice(1).map((width, index) => {
      const inputs = this.sizes[index];
      const useHe = this.initialization === 'adaptive' && this.activation === 'ReLU' &&
        index < this.hiddenLayers.length;
      const limit = Math.sqrt(6 / (useHe ? inputs : inputs + width));
      return Array.from({ length: width }, () => ({
        weights: Array.from({ length: inputs }, () => Number(((random() * 2 - 1) * limit).toFixed(6))),
        bias: this.initialization === 'legacy' ? Number(((random() * 2 - 1) * 0.2).toFixed(6)) : 0,
      }));
    });
  }

  getParameters() {
    return this.layers.map(layer =>
      layer.map(({ weights, bias }) => ({ weights: [...weights], bias })));
  }

  setParameters(parameters) {
    if (!Array.isArray(parameters) || parameters.length !== this.layers.length) {
      throw new RangeError('パラメータの層数が構成と一致しません。');
    }
    const validated = this.layers.map((layer, index) => {
      const incoming = parameters[index];
      if (!Array.isArray(incoming) || incoming.length !== layer.length) {
        throw new RangeError('パラメータのニューロン数が構成と一致しません。');
      }
      return layer.map(({ weights }, neuron) => {
        const incomingNeuron = incoming[neuron];
        if (!Array.isArray(incomingNeuron?.weights) || incomingNeuron.weights.length !== weights.length) {
          throw new RangeError('重みの個数が構成と一致しません。');
        }
        return {
          weights: Array.from(incomingNeuron.weights, validateParameter),
          bias: validateParameter(incomingNeuron.bias),
        };
      });
    });
    this.layers = validated;
  }

  getNeuron(layer, neuron) {
    const parameter = this.layers[layer - 1][neuron];
    return { weights: [...parameter.weights], bias: parameter.bias };
  }

  setParameter(layer, neuron, input, value) {
    const parameter = this.layers[layer - 1]?.[neuron];
    if (!parameter || (input !== null && (!Number.isInteger(input) || input < 0 || input >= parameter.weights.length))) {
      throw new RangeError('存在しないパラメータです。');
    }
    if (input === null) parameter.bias = validateParameter(value);
    else parameter.weights[input] = validateParameter(value);
  }

  createBuffer() {
    return this.sizes.map(size => new Float64Array(size));
  }

  forward(x1, x2, buffer = this.createBuffer(), preactivations) {
    for (let index = 0; index < this.features.length; index++) {
      buffer[0][index] = this.features[index].transform(x1, x2);
    }
    for (let layer = 0; layer < this.layers.length; layer++) {
      const previous = buffer[layer];
      const current = buffer[layer + 1];
      const neurons = this.layers[layer];
      const activate = this.activations[layer].apply;
      for (let index = 0; index < neurons.length; index++) {
        const { weights, bias } = neurons[index];
        let sum = bias;
        for (let input = 0; input < weights.length; input++) sum += previous[input] * weights[input];
        if (preactivations) preactivations[layer][index] = sum;
        current[index] = activate(sum);
      }
    }
    return buffer;
  }
}
