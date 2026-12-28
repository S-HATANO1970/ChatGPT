import { DOMAIN, EXPERIMENT_DOMAIN } from '../core/dataset.js';
import { evaluateModel } from '../core/metrics.js';

export const GRID_SIZE = 97;
export const STANDARD_VIEW = Object.freeze({ domain: EXPERIMENT_DOMAIN, size: 193 });
export const WIDE_VIEW = Object.freeze({ domain: 10, size: 193 });

export function sampleView(network, wide, includeNeurons = true, dataDomain = STANDARD_VIEW.domain) {
  const view = wide ? WIDE_VIEW : STANDARD_VIEW;
  const samples = sampleFields(network, view.size, includeNeurons, wide ? view.domain : dataDomain);
  samples.dataDomain = dataDomain;
  return samples;
}

export const PROBABILITY_COLORS = [[174, 204, 242], [249, 250, 252], [248, 193, 153]];
const HIDDEN_COLORS = [[175, 204, 233], [248, 250, 251], [49, 153, 137]];
const NONNEGATIVE_COLORS = [[248, 250, 251], [145, 205, 195], [49, 153, 137]];
const featureFields = new WeakMap();

export function sampleFeature(feature, size = GRID_SIZE, domain = DOMAIN) {
  if (!featureFields.has(feature)) featureFields.set(feature, new Map());
  const samples = featureFields.get(feature);
  const key = size + ':' + domain;
  if (!samples.has(key)) {
    samples.set(key, Float64Array.from({ length: size * size }, (_, index) =>
      feature.transform(domain * (2 * (index % size) / (size - 1) - 1),
        domain * (1 - 2 * Math.floor(index / size) / (size - 1)))));
  }
  return samples.get(key);
}

export function sampleFields(network, size = GRID_SIZE, includeNeurons = true, domain = DOMAIN) {
  const firstLayer = includeNeurons ? 0 : network.sizes.length - 1;
  const fields = network.sizes.slice(firstLayer).map(width =>
    Array.from({ length: width }, () => new Float64Array(size * size)));
  const buffer = network.createBuffer();
  let maximum = 1;
  for (let row = 0; row < size; row++) {
    const x2 = domain * (1 - 2 * row / (size - 1));
    for (let column = 0; column < size; column++) {
      const x1 = domain * (2 * column / (size - 1) - 1);
      network.forward(x1, x2, buffer);
      const index = row * size + column;
      for (let layer = 0; layer < fields.length; layer++) {
        for (let neuron = 0; neuron < fields[layer].length; neuron++) {
          const value = buffer[layer + firstLayer][neuron];
          fields[layer][neuron][index] = value;
          if (layer > 0 && layer < fields.length - 1) maximum = Math.max(maximum, Math.abs(value));
        }
      }
    }
  }
  return { fields, size, maximum, domain };
}

export function disagreementGrid(first, second, threshold) {
  const a = first.fields.at(-1)[0];
  const b = second.fields.at(-1)[0];
  return a.map((value, index) => Number((value >= threshold) !== (b[index] >= threshold)));
}

export function featureScale(feature, domain = DOMAIN) {
  const factor = domain ** (feature.degree ?? 0);
  const [min, max] = feature.range.map(value => value * factor);
  return { min, max, colors: min >= 0 ? NONNEGATIVE_COLORS : HIDDEN_COLORS };
}

export function getScale(network, layer, maximum, index = 0, domain) {
  if (layer === 0 && network.features) return featureScale(network.features[index], domain);
  if (layer === network.sizes.length - 1) return { min: 0, max: 1, colors: PROBABILITY_COLORS };
  if (layer === 0 || network.activation === 'Tanh') return { min: -1, max: 1, colors: HIDDEN_COLORS };
  if (network.activation === 'Sigmoid') return { min: 0, max: 1, colors: NONNEGATIVE_COLORS };
  if (network.activation === 'ReLU') return { min: 0, max: maximum, colors: NONNEGATIVE_COLORS };
  return signedFieldScale(maximum);
}

export function signedFieldScale(maximum) {
  return { min: -maximum, max: maximum, colors: HIDDEN_COLORS };
}

export function featureIcon(feature) {
  const canvas = document.createElement('canvas');
  const size = 65;
  const { domain } = STANDARD_VIEW;
  paintField(canvas, sampleFeature(feature, size, domain), size, featureScale(feature, domain));
  return canvas;
}

export function paintField(canvas, values, size, scale, { stride = 1, threshold } = {}) {
  const width = Math.floor((size - 1) / stride) + 1;
  canvas.width = width;
  canvas.height = width;
  const context = canvas.getContext('2d');
  const pixels = context.createImageData(width, width);
  const { min, max, colors } = scale;
  for (let row = 0; row < width; row++) {
    for (let column = 0; column < width; column++) {
      const value = values[(row * size + column) * stride];
      const ratio = threshold === undefined
        ? Math.max(0, Math.min(1, (value - min) / (max - min)))
        : Number(value >= threshold);
      const band = ratio < 0.5 ? 0 : 1;
      const portion = 2 * ratio - band;
      const start = colors[band];
      const end = colors[band + 1];
      const index = (row * width + column) * 4;
      for (let channel = 0; channel < 3; channel++) {
        pixels.data[index + channel] = start[channel] + (end[channel] - start[channel]) * portion;
      }
      pixels.data[index + 3] = 255;
    }
  }
  context.putImageData(pixels, 0, 0);
}

export function classifyPoints(state) {
  const { points, train, test } = evaluateModel(state, true);
  return { points, correct: train.correct + test.correct };
}

// Trace threshold crossings through each grid cell, resolving saddle cells at their center.
export function traceBoundary(context, values, size, threshold, left, top, side) {
  const step = side / (size - 1);
  const corners = [[0, 0], [1, 0], [1, 1], [0, 1]];
  for (let row = 0; row < size - 1; row++) {
    for (let column = 0; column < size - 1; column++) {
      const index = row * size + column;
      const valuesAtCorners = [values[index], values[index + 1], values[index + size + 1], values[index + size]];
      const low = Math.min(...valuesAtCorners);
      const high = Math.max(...valuesAtCorners);
      if (low >= threshold || high < threshold) continue;

      const crossings = [];
      for (let corner = 0; corner < 4; corner++) {
        const next = (corner + 1) % 4;
        const a = valuesAtCorners[corner];
        const b = valuesAtCorners[next];
        if ((a >= threshold) === (b >= threshold)) continue;
        const offset = (threshold - a) / (b - a);
        const [ax, ay] = corners[corner];
        const [bx, by] = corners[next];
        crossings.push([
          left + (column + ax + (bx - ax) * offset) * step,
          top + (row + ay + (by - ay) * offset) * step,
        ]);
      }
      if (crossings.length === 2) {
        context.moveTo(...crossings[0]);
        context.lineTo(...crossings[1]);
      } else if (crossings.length === 4) {
        const center = valuesAtCorners.reduce((sum, value) => sum + value, 0) / 4;
        const offset = (center >= threshold) === (valuesAtCorners[0] >= threshold) ? 0 : 1;
        context.moveTo(...crossings[offset]);
        context.lineTo(...crossings[offset + 1]);
        context.moveTo(...crossings[(offset + 2) % 4]);
        context.lineTo(...crossings[(offset + 3) % 4]);
      }
    }
  }
}
