import { ComparisonPlan } from '../../core/comparison.js';
import { evaluateModel } from '../../core/metrics.js';
import { NeuralNetwork } from '../../core/neural-network.js';
import { Trainer } from '../../core/trainer.js';
import { CHECKPOINT_INTERVAL, evaluationData } from './scenarios.js';

export const MAX_CHECKPOINTS = 41;

export function saveCheckpoint(trainer) {
  const { network, weightSeed } = trainer.state;
  const { epoch, updates, train, test } = trainer.measure();
  return {
    epoch, updates,
    model: { hiddenLayers: [...network.hiddenLayers], activation: network.activation, initialization: network.initialization, weightSeed },
    weights: network.getParameters(),
    train, validation: test,
  };
}

export function restoreCheckpoint(state, snapshot) {
  const { hiddenLayers, activation, weightSeed, initialization } = snapshot.model;
  const network = new NeuralNetwork(hiddenLayers, activation, weightSeed, initialization);
  network.setParameters(snapshot.weights);
  return { ...state, network };
}

export function evaluateFinal(state, snapshot, points) {
  return evaluateModel({ ...restoreCheckpoint(state, snapshot), data: evaluationData([], points) }, true);
}

export function evaluationPlan(runs, basis, target, checkpoints) {
  const trainers = runs.map(run => run.trainer);
  const epochPlan = basis === 'epoch' ? new ComparisonPlan(trainers, 'target', target) : null;
  return {
    get active() { return epochPlan ? epochPlan.active : trainers.some(trainer => trainer.updates < target); },
    step() {
      if (epochPlan) epochPlan.step();
      else trainers.filter(trainer => trainer.updates < target).forEach(trainer => trainer.step());
      if (checkpoints) {
        const [trainer] = trainers;
        const { epochs, offset } = trainer;
        if (offset === 0 && (epochs % CHECKPOINT_INTERVAL === 0 || epochs === target) &&
            checkpoints.at(-1).epoch !== epochs && checkpoints.length < MAX_CHECKPOINTS) {
          checkpoints.push(saveCheckpoint(trainer));
        }
      }
    },
  };
}

export function carryTraining(trainer) {
  return {
    parameters: trainer.state.network.getParameters(),
    checkpoint: {
      initialParameters: structuredClone(trainer.initialParameters), updates: trainer.updates,
      epochs: trainer.epochs, history: trainer.getHistory(),
    },
  };
}

export function restoreTraining(run, carry) {
  run.state.network.setParameters(carry.parameters);
  run.trainer = new Trainer(run.state, structuredClone(carry.checkpoint));
}
