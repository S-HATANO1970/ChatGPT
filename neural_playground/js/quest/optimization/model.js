import { generateDataset } from '../../core/dataset.js';
import { binaryCrossEntropy } from '../../core/metrics.js';
import { NeuralNetwork } from '../../core/neural-network.js';
import { applyGradients, gradientsFromForward } from '../../core/trainer.js';
import { classification, regression, regressionData } from './presets.js';

export const predict = (x, { w, b }) => w * x + b;

export function measureRegression(parameters) {
  let loss = 0;
  let dw = 0;
  let db = 0;
  for (const { x, y } of regressionData) {
    const residual = predict(x, parameters) - y;
    loss += residual ** 2;
    dw += residual * x;
    db += residual;
  }
  const count = regressionData.length;
  return { ...parameters, loss: loss / count, dw: 2 * dw / count, db: 2 * db / count };
}

export class RegressionRun {
  constructor(fitBias) {
    this.fitBias = fitBias;
    this.reset();
  }

  reset() {
    const { w, b } = regression.initial;
    this.place(w, this.fitBias ? b : regression.fixedBias);
  }

  place(w, b) {
    this.history = [measureRegression({ w, b: this.fitBias ? b : regression.fixedBias })];
  }

  get current() { return this.history.at(-1); }
  get updates() { return this.history.length - 1; }

  get converged() {
    const { dw, db } = this.current;
    return Math.hypot(dw, this.fitBias ? db : 0) < regression.gradientTolerance;
  }

  step() {
    if (this.converged) return;
    const { w, b, dw, db } = this.current;
    const rate = regression.learningRate;
    this.history.push(measureRegression({ w: w - rate * dw, b: this.fitBias ? b - rate * db : b }));
  }
}

function forwardFrames(network, points) {
  return points.map(({ x1, x2, label }) => {
    const logits = network.layers.map(layer => new Float64Array(layer.length));
    const output = network.forward(x1, x2, network.createBuffer(), logits);
    return { label, output, logits };
  });
}

function measureFrames(frames) {
  const losses = frames.map(({ logits, label }) => binaryCrossEntropy(logits.at(-1)[0], label));
  const loss = losses.reduce((total, value) => total + value, 0) / losses.length;
  return { losses, loss };
}

export const parameterId = (layer, index, input) => [layer, index, input ?? 'b'].join(':');

export function unitLabel(sizes, layer, index) {
  if (layer === 0) return 'X' + (index + 1);
  if (layer === sizes.length - 1) return sizes[layer] === 1 ? '出力' : '出力' + (index + 1);
  return sizes.length === 3 ? 'H' + (index + 1) : 'H' + layer + '-' + (index + 1);
}

export function parameterCatalog(sizes) {
  const layerName = layer => layer === 0 ? '入力層' : layer === sizes.length - 1 ? '出力層' :
    sizes.length === 3 ? '隠れ層' : '隠れ層' + layer;
  const entries = sizes.slice(1).flatMap((width, offset) => {
    const layer = offset + 1;
    return Array.from({ length: width }, (_, index) => {
      const destination = unitLabel(sizes, layer, index);
      const make = (input, source, group) => ({
        id: parameterId(layer, index, input), layer, index, input, source, destination,
        kind: input === null ? 'bias' : 'weight',
        name: input === null ? destination + ' のバイアス' : source + ' → ' + destination,
        group,
      });
      return {
        weights: Array.from({ length: sizes[layer - 1] }, (_, input) =>
          make(input, unitLabel(sizes, layer - 1, input),
            layerName(layer - 1) + ' → ' + layerName(layer) + 'の重み')),
        bias: make(null, null, layerName(layer) + 'のバイアス'),
      };
    });
  });
  return [...entries.flatMap(entry => entry.weights), ...entries.map(entry => entry.bias)]
    .map((parameter, column) => ({ ...parameter, column }));
}

function readParameter(snapshot, { layer, index, input }) {
  const neuron = snapshot?.[layer - 1][index];
  return input === null ? neuron?.bias : neuron?.weights[input];
}

export class ClassificationRun {
  constructor() {
    const { hiddenLayers, activation, weightSeed, dataset } = classification;
    this.points = generateDataset(dataset).train;
    this.network = new NeuralNetwork(hiddenLayers, activation, weightSeed);
    this.parameters = parameterCatalog(this.network.sizes);
    this.reset();
  }

  reset() {
    this.network.reset(classification.weightSeed);
    this.cycle = null;
    this.completed = null;
    this.stage = -1;
    this.next = 0;
    this.current = this.observeCurrent();
    this.history = [this.historyEntry(0, this.network.getParameters())];
  }

  get updates() { return this.history.length - 1; }
  get loss() { return this.history.at(-1).train.loss; }

  measureCurrent() {
    return this.observeCurrent().loss;
  }

  observeCurrent() {
    const frames = forwardFrames(this.network, this.points);
    return {
      ...measureFrames(frames),
      frames,
      probabilities: frames.map(frame => frame.output.at(-1)[0]),
    };
  }

  historyEntry(updates, snapshot) {
    return {
      updates,
      train: { loss: this.current.loss },
      parameters: Float64Array.from(this.parameters, parameter => readParameter(snapshot, parameter)),
    };
  }

  inspectParameters() {
    const gradients = this.cycle?.gradients ? this.cycle : this.completed;
    const current = this.history.at(-1).parameters;
    return new Map(this.parameters.map(parameter => {
      const gradient = readParameter(gradients?.gradients, parameter);
      const before = readParameter(this.completed?.before, parameter);
      const after = readParameter(this.completed?.after, parameter);
      return [parameter.id, {
        ...parameter,
        value: current[parameter.column],
        gradient,
        before,
        after,
        change: after === undefined ? undefined : after - before,
        planned: this.cycle?.gradients ? -classification.learningRate * gradient : undefined,
      }];
    }));
  }

  advance() {
    switch (this.next) {
      case 0:
        this.cycle = {
          before: this.network.getParameters(),
          frames: forwardFrames(this.network, this.points),
        };
        break;
      case 1:
        Object.assign(this.cycle, measureFrames(this.cycle.frames));
        break;
      case 2:
        this.cycle.gradients = gradientsFromForward(this.network, this.cycle.frames);
        break;
      case 3: {
        applyGradients(this.network, this.cycle.gradients, classification.learningRate);
        this.current = this.observeCurrent();
        const after = this.network.getParameters();
        this.completed = { ...this.cycle, after, afterLoss: this.current.loss };
        this.history.push(this.historyEntry(this.updates + 1, after));
        this.cycle = null;
        break;
      }
    }
    this.stage = this.next;
    this.next = (this.next + 1) % 4;
  }

  step() {
    do {
      this.advance();
    } while (this.next !== 0);
  }
}
