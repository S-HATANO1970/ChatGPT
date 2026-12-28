import { createExperiment, DEFAULT_CONDITIONS } from '../../core/experiment-state.js';

export function featureParameters(angle, offset) {
  const radians = angle * Math.PI / 180;
  return { weights: [Math.cos(radians), Math.sin(radians)].map(value => Math.abs(value) < 1e-14 ? 0 : value), bias: -offset };
}

export function createFeatureExperiment(preset) {
  const { neurons, dataset, activation, outputLayer } = preset;
  const conditions = {
    dataset: { ...DEFAULT_CONDITIONS.dataset, ...dataset },
    model: { hiddenLayers: [neurons.length], activation },
  };
  if (activation !== 'ReLU' || outputLayer.activation !== 'Sigmoid') throw new Error('この実験は隠れ層にReLU、出力層にSigmoidを使用します。');
  const state = createExperiment(conditions);
  const features = neurons.map(neuron => ({ ...neuron, rotation: 0, position: neuron.offset }));
  function update() {
    state.network.setParameters([
      features.map(feature => featureParameters(feature.angle + feature.rotation, feature.position)),
      [{ weights: features.map(feature => feature.enabled ? feature.outputWeight : 0), bias: outputLayer.bias }],
    ]);
  }
  update();
  return { state, features, update };
}
