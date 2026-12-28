import { evaluate, restore, testPoints } from './model.js';
import { sampling } from './presets.js';

export class Task {
  constructor(data) {
    this.data = data;
    this.used = new Set([sampling.challengeSeed, sampling.challengeValidationSeed]);
    this.restart();
  }

  restart() {
    this.candidates = [];
    this.serial = 0;
    this.chosen = this.adopted = this.result = null;
  }

  save(model) {
    if (this.adopted || this.candidates.length >= 5 || !model.updates || model.failed) return;
    const sample = structuredClone(model.snapshot());
    sample.name = '試行' + ++this.serial;
    this.candidates.push(sample);
    this.chosen = sample;
  }

  adopt() {
    if (this.adopted || !this.candidates.includes(this.chosen)) return;
    this.adopted = structuredClone(this.chosen);
  }

  finish() {
    if (!this.adopted || this.result) return;
    let seed;
    do {
      seed = crypto.getRandomValues(new Uint32Array(1))[0];
    } while (this.used.has(seed));
    const test = testPoints(this.data,seed);
    this.used.add(seed);
    const network = restore(this.adopted);
    this.result = { ...this.adopted, test: evaluate(network,test), points: test };
  }
}
