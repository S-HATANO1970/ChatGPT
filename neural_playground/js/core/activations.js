export function sigmoid(value) {
  const exponential = Math.exp(-Math.abs(value));
  return value >= 0 ? 1 / (1 + exponential) : exponential / (1 + exponential);
}

export const ACTIVATIONS = Object.freeze({
  Linear: Object.freeze({ apply: value => value, derivative: () => 1 }),
  ReLU: Object.freeze({ apply: value => Math.max(0, value), derivative: value => value > 0 ? 1 : 0 }),
  Tanh: Object.freeze({ apply: Math.tanh, derivative: value => 1 - Math.tanh(value) ** 2 }),
  Sigmoid: Object.freeze({
    apply: sigmoid,
    derivative(value) {
      const output = sigmoid(value);
      return output * (1 - output);
    },
  }),
});
