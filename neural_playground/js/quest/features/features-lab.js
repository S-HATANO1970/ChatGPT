import { defaultFeatures, featureDefinitions } from '../../core/input-features.js';
import { DISTRIBUTION_ORDER } from '../../core/dataset.js';
import { evaluateModel } from '../../core/metrics.js';
import { modelSummary } from '../../core/comparison.js';
import { SlicedRunner } from '../../ui/sliced-runner.js';
import { DecisionMap } from '../../visualization/decision-map.js';
import { FieldPreview } from '../../visualization/field-preview.js';
import { sampleView } from '../../visualization/fields.js';
import { drawLearningCurve } from '../../visualization/learning-curve.js';
import { NetworkView } from '../../visualization/network-view.js';
import { element } from '../presentation.js';
import { createLab00Experiment } from './experiment.js';
import { featureComparisonPatterns, lab00Presets } from './presets.js';
import { Lab00History, accuracy, formatCount, hiddenStructure, loss, previousLab00Result, renderLab00Comparison } from './results.js';

const tasks = [
  {
    title: '入力1変数ではどこまで分類できるか？', patterns: ['linear'],
    prompt: '入力が x₁ だけで、上下の位置が違う点を区別できるでしょうか？ 学習を続けると境界は斜めになるでしょうか？',
  },
  {
    title: 'x₂ を追加すると何が変わるか？', patterns: ['linear'],
    prompt: 'STEP 1 と同じ点を使います。入力特徴量のカードで x₂ を追加し、接続線と境界の向きがどう変わるか観察しましょう。',
  },
  {
    title: '入力特徴量を工夫して分類しよう', patterns: featureComparisonPatterns,
    prompt: 'まず x₁ と x₂ で試してみましょう。特徴量の出力図を見て、分類に役立ちそうなカードを選び直してください。',
  },
  {
    title: '隠れ層なしで螺旋形を分類できるか？', patterns: ['spiral'],
    prompt: '早回しで学習します。7種類の特徴量から組み合わせを選び、螺旋の二つの腕を分けられるか試しましょう。',
  },
  {
    title: '隠れ層を導入して螺旋形を分類しよう', patterns: ['spiral'],
    prompt: '点と訓練・テストの分割は STEP 4 と同じです。入力を x₁ と x₂ に戻し、隠れニューロンの出力図と決定境界の変化を観察しましょう。',
  },
  {
    title: '周期型・XOR・四角形・円形を二つのモデルで比べよう', patterns: featureComparisonPatterns,
    prompt: 'STEP 3 と同じ点を隠れ層のあるモデルで分類し、記録を比較しましょう。有効な特徴量が分かっているとき、どのモデルを選びますか？',
  },
];

export class FeaturesLab {
  constructor(root) {
    this.root = root;
    this.experiment = createLab00Experiment();
    this.records = [];
    this.history = new Lab00History(this.find('history'), this.records);
    this.apparatus = this.find('apparatus');
    this.summary = this.find('summary');
    this.map = new DecisionMap(this.find('map'), { maxSide: 385 });
    this.preview = new FieldPreview(this.map, this.find('map-title'));
    this.network = new NetworkView(this.find('network'), undefined, {
      toggleFeature: id => this.toggleFeature(id),
    }, this.preview);
    this.runner = new SlicedRunner(() => this.refresh(), message => {
      this.find('error').textContent = message;
      this.find('error').hidden = false;
      this.run.outcome = 'interrupted';
    });

    this.find('start').addEventListener('click', () => this.start());
    this.find('clear-inputs').onclick = () => this.clearInputs();
    this.find('pause').addEventListener('click', () => this.pause());
    this.find('reset').addEventListener('click', () => this.replaceRun(this.pattern, this.run.state.network.inputFeatures));
    this.find('previous').addEventListener('click', () => this.openTask(this.taskIndex - 1));
    this.find('next').addEventListener('click', () => {
      if (this.taskIndex + 1 === tasks.length) this.openSummary();
      else this.openTask(this.taskIndex + 1);
    });
    this.find('back').addEventListener('click', () => this.openTask(this.taskIndex));
    const clear = this.find('clear-dialog');
    this.find('clear').addEventListener('click', () => {
      clear.returnValue = '';
      clear.showModal();
    });
    clear.addEventListener('close', () => {
      if (clear.returnValue !== 'clear') return;
      this.records.length = 0;
      this.renderRecords();
    });
    const resize = new ResizeObserver(() => {
      const width = this.apparatus.clientWidth;
      if (!width || this.width === width) return;
      this.width = width;
      this.layoutDirty = true;
      this.refresh();
    });
    resize.observe(this.apparatus);
    this.openTask(0, false);
  }

  find(name) { return this.root.querySelector('#lab00-' + name); }
  get kind() { return this.taskIndex >= 4 ? 'neural' : 'logistic'; }
  get fast() { return this.taskIndex >= 3; }

  openTask(index, focus = true) {
    this.summary.hidden = true;
    this.apparatus.hidden = false;
    this.find('workspace').append(this.find('history-panel'));
    if (index !== this.taskIndex) {
      const task = tasks[index];
      this.taskIndex = index;
      this.find('section').textContent = this.kind === 'neural'
        ? '実験B　隠れ層を導入すると何が変わるか？' : '実験A　隠れ層なしでどこまで分類できるか？';
      this.find('title').textContent = task.title;
      this.find('prompt').textContent = task.prompt;
      this.find('step').textContent = 'STEP ' + (index + 1) + ' / ' + tasks.length;
      this.find('previous').disabled = index === 0;
      this.find('next').textContent = index + 1 === tasks.length ? 'まとめへ' : '次の課題へ';
      const displayedPatterns = DISTRIBUTION_ORDER.filter(pattern => task.patterns.includes(pattern));
      this.find('datasets').replaceChildren(...displayedPatterns.map(pattern => {
        const button = element('button', 'button secondary', lab00Presets.experiments[pattern].label);
        button.type = 'button';
        button.dataset.pattern = pattern;
        button.addEventListener('click', () => {
          if (this.pattern !== pattern) this.replaceRun(pattern);
        });
        return button;
      }));
      this.replaceRun(task.patterns[0]);
    } else {
      this.layoutDirty = true;
      this.refresh();
    }
    if (focus) this.find('title').focus();
  }

  openSummary() {
    this.pause();
    this.preview.clear();
    this.summary.hidden = false;
    this.apparatus.hidden = true;
    this.find('summary-history').append(this.find('history-panel'));
    this.renderRecords();
    this.find('summary-title').focus();
  }

  replaceRun(pattern, features = this.kind === 'neural' ? lab00Presets.neural.inputFeatures :
    this.taskIndex < 2 ? ['x1'] : defaultFeatures) {
    this.preview.clear();
    this.runner.stop(false);
    if (this.run?.trainer.updates && !this.saved) this.records.push(this.run.result());
    this.run = this.experiment.start(pattern, this.kind, features);
    this.emptyInputs = false;
    this.saved = false;
    this.pattern = pattern;
    this.layoutDirty = true;
    this.find('error').hidden = true;
    this.find('hint').open = false;
    this.find('hint').hidden = this.kind === 'neural';
    this.find('hint-text').textContent = lab00Presets.experiments[pattern].hint;
    this.renderRecords();
    this.refresh();
  }

  clearInputs() {
    if (this.runner.task) return;
    this.preview.clear();
    this.emptyInputs = true;
    this.layoutDirty = true;
    this.refresh();
  }

  toggleFeature(id) {
    const current = this.emptyInputs ? [] : this.run.state.network.inputFeatures;
    const selected = featureDefinitions.map(feature => feature.id)
      .filter(feature => feature === id ? !current.includes(feature) : current.includes(feature));
    if (selected.length) this.replaceRun(this.pattern, selected);
    else this.clearInputs();
  }

  start() {
    if (this.emptyInputs) return;
    const { updatesPerSecond, refreshInterval } = lab00Presets.speed[this.fast ? 'fast' : 'normal'];
    this.runner.start(this.run, updatesPerSecond, refreshInterval);
  }

  pause() { this.runner.stop(); }

  renderRecords() {
    this.find('clear').disabled = !this.records.length;
    const previous = this.find('previous-result');
    previous.hidden = this.kind !== 'neural';
    if (!previous.hidden) previous.textContent = previousLab00Result(this.pattern, this.records);
    this.history.refresh();
    if (!this.summary.hidden) renderLab00Comparison(this.find('comparison'), this.find('charts'), this.records);
  }

  refresh() {
    const { run } = this;
    const { state, outcome, trainer, target, maxUpdates, interval } = run;
    const running = Boolean(this.runner.task);
    if (outcome && !this.saved) {
      this.records.push(run.result());
      this.saved = true;
      this.renderRecords();
    }
    if (this.root.hidden || this.apparatus.hidden) return;

    const { network, threshold } = state;
    const { parameters, hiddenNeurons } = modelSummary(network);
    const status = this.emptyInputs ? '入力を選択してください' : outcome === 'reached' ? '学習完了（目標に到達）' :
      outcome === 'limit' ? '更新回数の上限に到達（目標未到達）' :
      outcome === 'interrupted' ? '学習を中断しました' :
      this.fast ? (running ? '≫ 早回し中' : '≫ 早回しモード') :
      running ? '学習中' : trainer.updates ? '一時停止中' : '通常モード';
    if (this.find('status').textContent !== status) this.find('status').textContent = status;
    this.find('status').classList.toggle('lab00-fast', this.fast && !outcome);
    this.find('speed-note').hidden = !this.fast;
    this.find('clear-inputs').hidden = this.kind === 'neural';
    this.find('clear-inputs').disabled = running || this.emptyInputs;
    this.find('start').disabled = this.emptyInputs || running || Boolean(outcome);
    this.find('start').textContent = trainer.updates && !outcome ? '学習を再開' : '実験開始';
    this.find('pause').disabled = !running;
    this.find('reset').disabled = !trainer.updates && !running && !outcome;
    const buttons = [...this.find('datasets').children];
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.pattern === this.pattern));
      button.disabled = running || buttons.length === 1;
    }
    this.find('progress').max = maxUpdates;
    this.find('progress').value = trainer.updates;
    this.find('goal').textContent = '目標訓練正解率 ' + accuracy(target) + ' ／ 更新回数の上限 ' + formatCount(maxUpdates) +
      '回。ミニバッチごとにパラメータを1回更新します。' + interval + '回の更新ごとと上限到達時に目標への到達を判定します。';
    this.find('updates').textContent = formatCount(trainer.updates);

    const { train, test, points } = evaluateModel(state, true);
    this.find('train-accuracy').textContent = accuracy(train.accuracy);
    this.find('test-accuracy').textContent = accuracy(test.accuracy);
    this.find('train-loss').textContent = loss(train.loss);
    this.find('test-loss').textContent = loss(test.loss);
    const hasHidden = network.hiddenLayers.length > 0;
    this.find('structure').textContent = network.sizes.join(' → ') + ' ／ 隠れ層 ' +
      hiddenStructure(network.hiddenLayers) + (hasHidden ? '（計 ' + hiddenNeurons + ' 個、ReLU）' : '') +
      ' ／ 出力 Sigmoid ／ 学習パラメータ ' + parameters + ' 個';
    this.find('formula').hidden = this.taskIndex > 1;
    const terms = network.features.map((feature,i) => (i ? 'w₂' : 'w₁') + feature.label).join(' + ');
    this.find('formula').textContent = '二値ロジスティック回帰　p = σ(' + terms + ' + b)';
    if (this.layoutDirty) {
      this.network.structure.offeredFeatures = featureDefinitions.slice(0, this.taskIndex === 0 ? 1 :
        this.taskIndex === 1 ? 2 : featureDefinitions.length);
      this.network.layout(network, !hasHidden, this.emptyInputs);
      this.layoutDirty = false;
    }
    this.network.setStructureLocked(running);
    this.find('curve').closest('figure').hidden = this.emptyInputs;
    if (this.emptyInputs) {
      this.find('structure').textContent = '入力 0個 ／ 入力特徴量を選んでください。';
      this.find('formula').hidden = true;
      this.find('progress').value = 0;
      this.find('start').textContent = '実験開始';
      this.find('reset').disabled = true;
      for (const id of ['updates','train-accuracy','test-accuracy','train-loss','test-loss']) this.find(id).textContent = '—';
      this.find('boundary').hidden = this.find('mistakes').hidden = true;
      this.map.update(sampleView(network, false, true, run.state.dataSettings.domain), threshold, 'data');
      this.map.draw(points, false);
      return;
    }
    const fields = sampleView(network, false, true, run.state.dataSettings.domain);
    this.find('boundary').hidden = !trainer.updates;
    this.find('mistakes').hidden = !trainer.updates;
    this.network.update(network, fields);
    this.network.playForwardFlow();
    this.map.update(fields, threshold, trainer.updates ? 'probability' : 'data');
    this.preview.update(network, fields);
    this.map.draw(points, trainer.updates > 0);
    const trace = run.history.at(-1).updates === trainer.updates ? run.history :
      [...run.history, { updates: trainer.updates, train, test }];
    drawLearningCurve(this.find('curve'), trace, 'loss', undefined, { horizontal: 'updates' });
  }
}
