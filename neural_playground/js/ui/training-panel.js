import { PRESETS } from '../core/presets.js';
import { drawLearningCurve } from '../visualization/learning-curve.js';
import { downloadText } from './download.js';
import { TrainingRunner } from './training-runner.js';
import { SINGLE_GUIDES } from './experiment-guides.js';

const $ = id => document.getElementById(id);
const METRICS = ['loss', 'accuracy'];

export class TrainingPanel {
  constructor(controller) {
    this.controller = controller;
    this.runner = new TrainingRunner(
      () => controller.trainer,
      () => controller.refreshTraining(),
      message => this.showError(message),
    );
    $('training-toggle').addEventListener('click', () => {
      if (this.runner.mode) this.runner.pause();
      else this.run('continuous');
    });
    $('training-update').addEventListener('click', () => {
      this.showError('');
      this.runner.singleUpdate();
    });
    $('training-epoch').addEventListener('click', () => this.run('epoch'));
    $('training-reset').addEventListener('click', () => {
      this.runner.cancel();
      controller.preview.clear();
      controller.trainer.reset();
      controller.selectModel('current');
      this.showError('');
      controller.refreshTraining();
      controller.announce('学習開始前の状態に戻しました。');
    });
    const speed = $('training-speed');
    speed.addEventListener('input', () => {
      $('training-speed-value').value = speed.value;
    });
    speed.addEventListener('change', () => {
      controller.state.training.speed = speed.valueAsNumber;
    });
    $('training-conditions').addEventListener('submit', event => {
      event.preventDefault();
      try {
        controller.applyTrainingConditions({
          learningRate: $('learning-rate').valueAsNumber,
          batchSize: $('batch-size').valueAsNumber,
          shuffleSeed: $('shuffle-seed').valueAsNumber,
          trainRatio: $('train-ratio').valueAsNumber / 100,
          splitSeed: $('split-seed').value === '' ? null : $('split-seed').valueAsNumber,
          weightSeed: $('weight-seed').valueAsNumber,
        });
      } catch (error) {
        this.showError(error.message);
      }
    });
    $('preset').replaceChildren(...PRESETS.map(({ label }, index) => new Option(label, index)));
    const renderGuide = () => {
      const [title, first, observe] = SINGLE_GUIDES[Number($('preset').value)];
      const heading = document.createElement('strong');
      heading.textContent = title;
      const instructions = document.createElement('p');
      instructions.textContent = first + ' ' + observe;
      $('single-preset-guide').replaceChildren(heading, instructions);
    };
    $('preset').addEventListener('change', renderGuide);
    renderGuide();
    $('preset-apply').addEventListener('click', () => {
      controller.applyPreset(PRESETS[Number($('preset').value)].conditions);
    });
    $('history-download').addEventListener('click', () => {
      const lines = controller.trainer.getHistory().map(({ epoch, updates, train, test }) => [
        epoch, updates, train.loss, test.loss, train.accuracy, test.accuracy,
        train.correct, train.count, test.correct, test.count,
      ].join(','));
      downloadText('classification-history.csv', 'text/csv;charset=utf-8', [
        'epoch,updates,train_loss,test_loss,train_accuracy,test_accuracy,train_correct,train_count,test_correct,test_count',
        ...lines,
      ].join('\r\n'));
    });
  }

  showError(message) {
    $('training-error').textContent = message;
    $('training-error').hidden = !message;
  }

  run(mode) {
    this.showError('');
    this.controller.selectModel('current');
    this.runner.run(mode);
  }

  syncConditions(state) {
    const { training, dataSettings, weightSeed } = state;
    $('training-speed').value = $('training-speed-value').value = training.speed;
    $('learning-rate').value = training.learningRate;
    $('batch-size').value = training.batchSize;
    $('shuffle-seed').value = training.shuffleSeed;
    $('train-ratio').value = Number((dataSettings.trainRatio * 100).toPrecision(15));
    $('split-seed').required = dataSettings.splitSeed !== null;
    $('split-seed').value = dataSettings.splitSeed ?? '';
    $('split-seed').placeholder = '旧形式の分割';
    $('weight-seed').value = weightSeed;
  }

  renderProgress(trainer) {
    const active = Boolean(this.runner.mode);
    $('training-toggle').textContent = active ? '一時停止' : trainer.updates ? '学習再開' : '学習開始';
    $('update-count').value = trainer.updates;
    $('epoch-count').value = trainer.epochs;
    $('training-update').disabled = active || this.controller.emptyInputs;
    $('training-epoch').disabled = active || this.controller.emptyInputs;
  }

  renderEvaluation(trainer, metrics, showInitial) {
    $('evaluation-view').textContent = showInitial ? '学習開始前' : '現在';
    for (const key of ['train', 'test']) {
      const { count, correct, loss, accuracy } = metrics[key];
      $(key + '-loss').textContent = loss === null ? '対象なし' :
        loss >= 1000 || (loss > 0 && loss < 0.001) ? loss.toExponential(3) : loss.toFixed(4);
      $(key + '-accuracy').textContent = accuracy === null ? '対象なし' :
        (accuracy * 100).toFixed(1) + '%（' + correct + ' / ' + count + ' 件）';
    }
    const history = trainer.history;
    this.curves ??= new Map();
    for (const metric of METRICS) {
      const canvas = $(metric + '-curve');
      const width = canvas.clientWidth;
      const previous = this.curves.get(metric);
      if (previous?.history === history && previous.length === history.length && previous.width === width) continue;
      drawLearningCurve(canvas, history, metric);
      this.curves.set(metric, { history, length: history.length, width });
    }
  }
}
