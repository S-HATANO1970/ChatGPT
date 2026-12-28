import { identifyNeuron } from '../../visualization/network-view.js';
import { element, format } from '../presentation.js';
import { direction, find, number, renderRows, RunControls, signed } from './controls.js';
import { GuidePlayback, nextObservation, observeScene, projectGuide } from './guide-playback.js';
import { guideScenes, guideTiming, introduction } from './guide-scenes.js';
import { GuideSpotlight } from './guide-spotlight.js';
import { ClassificationRun, parameterId } from './model.js';
import { classLabel, ObservationMap, percent, ProbabilityDisplay } from './observation-map.js';
import { ParameterBars, renderHistories, renderParameterChange } from './parameter-views.js';
import { classification, classificationHints, stages } from './presets.js';
import { StageNetwork } from './stage-network.js';

const initialSelection = { layer: 1, index: 0, input: null };
const byStage = ['順伝播で各ニューロンの出力を表示中', '正解と予測の比較を表示中',
  '全データの勾配を表示中', '確定した更新量を表示中'];

export class ClassificationExperiment {
  constructor(root) {
    this.root = root;
    this.find = name => find(root, name);
    this.run = new ClassificationRun();
    this.container = this.find('network');
    this.canvas = this.find('map');
    this.motionPreference = matchMedia('(prefers-reduced-motion: reduce)');
    this.guide = new GuidePlayback(() => this.draw(), () => this.motionPreference.matches);
    this.spotlight = new GuideSpotlight(root);
    this.effects = [];
    this.guideModes = [...root.querySelectorAll('[data-guide-mode]')];
    this.guideModes.forEach(button => button.addEventListener('click', () => this.changeGuideMode(button.dataset.guideMode)));
    this.motionPreference.addEventListener('change', () => {
      if (!this.motionPreference.matches) return;
      this.cancelEffects();
      this.finishGuide();
    });
    this.network = new StageNetwork(this.container, this.find('network-legend'),
      (...args) => this.select(...args), id => this.highlight(id));
    this.map = new ObservationMap(this.canvas, this.run.points, index => this.selectPoint(index));
    this.probability = new ProbabilityDisplay(this.find('probabilities'));
    this.bars = new ParameterBars(this.find('bars'), this.find('bar-context'), root.querySelectorAll('[data-opt-mode]'),
      this.run.parameters, {
        select: (...args) => this.select(...args),
        hover: id => this.highlight(id),
        setMode: mode => {
          this.finishGuide(false);
          this.manualMode = mode;
          this.draw();
        },
      });
    this.find('parameter-count').textContent = this.run.parameters.length;
    this.find('conditions').textContent = this.run.network.sizes.join(' → ') + ' ユニット ／ 隠れ層 ' +
      classification.activation + ' ／ 出力層 Sigmoid ／ XOR型・全' + this.run.points.length +
      '件で更新 ／ 学習率 ' + format(classification.learningRate);

    this.stageItems = stages.map(([title, description]) => {
      const item = element('li', '');
      item.append(element('strong', '', title), element('span', '', description));
      return item;
    });
    this.find('stages').append(...this.stageItems);
    this.controls = new RunControls(this.find('actions'), classification.interval, {
      step: manual => this.learn(manual ? 'single' : 'continuous'),
      render: () => this.draw(),
      busy: () => this.guide.running,
      canStop: () => Boolean(this.guide.frame),
      onStop: () => this.clearGuide(),
    });
    this.controls.reset = () => {
      this.controls.cancel();
      this.controls.paused = false;
      this.run.reset();
      this.resetObservation();
      this.draw();
    };
    this.advance = this.find('advance');
    this.advance.addEventListener('click', () => {
      if (this.controls.running || this.guide.running) return;
      this.learn('stage');
      this.draw();
    });
    this.find('details').addEventListener('toggle', () => {
      if (this.find('details').open && this.presentation) this.renderDetail(this.presentation.stage);
    });
    this.resetObservation();
    const observer = new ResizeObserver(() => {
      if (this.container.clientWidth && this.layoutWidth !== this.container.clientWidth) this.draw();
    });
    observer.observe(this.container);
  }

  resetObservation() {
    this.selection = initialSelection;
    this.probe = 0;
    this.manualMode = null;
    this.hovered = null;
    this.clearGuide();
    this.introducing = true;
    this.map.reset();
    this.find('details').open = false;
  }

  get selectedId() {
    const { layer, index, input } = this.selection;
    return parameterId(layer, index, input);
  }

  select(layer, index, input) {
    this.finishGuide(false);
    this.selection = { layer, index, input };
    this.draw();
  }

  selectPoint(index) {
    if (index === this.probe) return;
    this.finishGuide(false);
    this.cancelEffects();
    this.probe = index;
    this.draw();
  }

  capture() {
    const { stage, current, network, cycle, completed, updates, next } = this.run;
    return { stage, current, parameters: cycle?.before ?? completed?.after ?? network.getParameters(),
      cycle, completed, updates, next, readings: this.run.inspectParameters() };
  }

  learn(operation) {
    if (this.guide.running) return;
    const index = nextObservation(this.guide.frame, this.run.next);
    this.clearGuide();
    this.manualMode = null;
    if (operation === 'continuous' || this.guide.mode === 'free') {
      if (operation === 'stage') this.run.advance();
      else this.run.step();
      return;
    }
    const observe = sceneIndex => observeScene(this.run, sceneIndex, () => this.capture());
    if (operation === 'stage') {
      this.guide.show(observe(index));
      return;
    }
    this.guide.play(Array.from({ length: guideScenes.length - index }, (_, offset) => observe(index + offset)));
  }

  changeGuideMode(mode) {
    if (this.guide.mode === mode) return;
    this.clearGuide();
    this.guide.setMode(mode);
    this.introducing = this.run.stage === -1;
    this.draw();
  }

  finishGuide(redraw = true) {
    if (!this.guide.running) return;
    this.guide.settle();
    this.playedFrame = this.guide.frame;
    this.cancelEffects();
    if (redraw) this.draw();
  }

  clearGuide() {
    this.guide.clear();
    this.introducing = false;
    this.playedFrame = null;
    this.cancelEffects();
  }

  cancelEffects() {
    this.network.clearAnimation();
    this.effects.forEach(animation => animation.cancel());
    this.effects = [];
  }

  highlight(hovered) {
    this.hovered = hovered;
    this.network.highlight(this.selection, this.hovered);
    this.bars.highlight(this.selectedId, this.hovered);
  }

  draw() {
    const width = this.container.clientWidth;
    if (!width) return;
    const { run } = this;
    const { network } = run;
    const frame = this.guide.frame;
    const display = projectGuide(frame, frame?.snapshot?.after ?? this.capture());
    this.presentation = display;
    const { stage, next, updates } = display.stage;
    const result = display.result;
    const scene = frame?.scene ?? (this.guide.mode === 'guided' && this.introducing ? introduction : null);
    const newScene = frame !== this.playedFrame;
    if (newScene) this.cancelEffects();
    this.playedFrame = frame;
    const effect = newScene && !this.motionPreference.matches ? scene?.effect : null;
    const relayout = width !== this.layoutWidth;
    const mapChanged = this.mapState !== result.current;
    this.root.dataset.stage = stage;
    this.root.dataset.guideMode = this.guide.mode;
    this.guideModes.forEach(button =>
      button.setAttribute('aria-pressed', String(button.dataset.guideMode === this.guide.mode)));
    if (relayout) {
      this.layoutWidth = width;
      this.network.layout(network);
    }
    if (mapChanged) {
      if (effect === 'result' && this.mapState && !relayout) this.fadePreviousMap();
      this.mapState = result.current;
      this.map.update(network, result.current.probabilities);
    }
    if (mapChanged || relayout || this.drawnProbe !== this.probe) {
      this.map.draw(this.probe);
      this.drawnProbe = this.probe;
    }

    this.stageItems.forEach((item, index) => {
      if (index === stage) item.setAttribute('aria-current', 'step');
      else item.removeAttribute('aria-current');
    });
    const running = this.controls.running;
    this.advance.disabled = running || this.guide.running;
    this.controls.update();
    this.find('loss').textContent = format(result.current.loss);
    this.find('loss-label').textContent = result.updates !== updates ? '全体損失（更新前）' : '訓練データ全体の損失';
    this.find('updates').textContent = updates;
    this.find('next').textContent = running ? '連続実行中：完了した更新を表示' : frame ?
      scene.title + '　' + (frame.index + 1) + ' / ' + guideScenes.length :
      (byStage[stage] ? byStage[stage] + ' ／ ' : '') + '次の工程　' + stages[next][0];
    this.find('hint').textContent = running ? classificationHints.running :
      classificationHints.stages[stage] ?? classificationHints.ready;

    const parameter = display.stage.readings.get(this.selectedId);
    const point = run.points[this.probe];
    const probability = result.current.probabilities[this.probe];
    const loss = result.current.losses[this.probe];
    this.probability.draw(point, probability, loss);
    this.canvas.setAttribute('aria-label', '観察データを選ぶ散布図。選択中 X1 ' +
      format(point.x1) + '、X2 ' + format(point.x2) + '、' + classLabel(point.label));
    this.find('loss-link').hidden = stage !== 1;
    if (stage === 1) {
      this.find('loss-link-content').textContent = '橙の予測 ' + percent(probability) +
        ' ／ 正解 ' + classLabel(point.label) + ' → 損失 ' + format(display.stage.cycle.losses[this.probe]);
    }
    const aggregate = this.find('comparison-loss');
    aggregate.setAttribute('aria-hidden', String(scene?.focus !== 'prediction-loss'));
    aggregate.textContent = scene?.focus === 'prediction-loss' ?
      '訓練データ全体の損失　' + format(result.current.loss) : '';
    this.find('map-source').textContent = result.updates !== updates ? '分類結果と個別損失：更新 ' + result.updates : '';
    this.network.draw(network, display.stage.readings, stage,
      display.stage.cycle?.frames[this.probe] ?? display.stage.current.frames[this.probe]);
    this.bars.draw(display.stage.readings, display.stage, this.manualMode ?? display.barMode);
    this.highlight(this.hovered);
    renderParameterChange(this.find, parameter, updates);
    const lossChanged = this.lossHistoryState !== result.current;
    if (lossChanged || relayout || this.parameterHistoryState !== display.stage.current ||
        this.historySelection !== this.selectedId) {
      const through = view => view.updates === run.updates ? run.history : run.history.slice(0, view.updates + 1);
      renderHistories(this.find, through(display.stage), parameter, lossChanged || relayout ? through(result) : null);
      this.lossHistoryState = result.current;
      this.parameterHistoryState = display.stage.current;
      this.historySelection = this.selectedId;
    }
    if (this.find('details').open) this.renderDetail(display.stage);
    this.spotlight.paint(scene, this.guide.running ? '' : scene?.note);
    if (effect) this.animate(effect, display.stage.readings);
  }

  fadePreviousMap() {
    const previous = document.createElement('canvas');
    previous.className = 'optimization-guide-map-before';
    previous.setAttribute('aria-hidden', 'true');
    previous.width = this.canvas.width;
    previous.height = this.canvas.height;
    previous.style.height = this.canvas.clientHeight + 'px';
    previous.getContext('2d').drawImage(this.canvas, 0, 0);
    this.canvas.after(previous);
    const animation = previous.animate([{ opacity: 1 }, { opacity: 0 }], guideTiming.map);
    this.effects.push(animation);
    animation.finished.then(() => previous.remove(), () => previous.remove());
  }

  animate(effect, readings) {
    if (effect === 'forward' || effect === 'backward') {
      this.network.animate(effect);
    } else if (effect === 'grow') {
      this.effects.push(...this.bars.grow(guideTiming.bar));
    } else if (effect === 'reverse-bars') {
      this.effects.push(...this.bars.grow(guideTiming.bar, readings));
    } else if (effect === 'result') {
      this.effects.push(this.find('latest-loss').animate([
        { opacity: 0.85, transform: 'translate(-50%, -50%) scale(0.65)' },
        { opacity: 0, transform: 'translate(-50%, -50%) scale(1.5)' },
      ], guideTiming.pulse));
    }
  }

  renderDetail(view) {
    const { layer, index, input } = this.selection;
    const { stage, cycle, current, completed, parameters, updates } = view;
    const { network } = this.run;
    const parameter = view.readings.get(this.selectedId);
    const frame = cycle?.frames[this.probe] ?? current.frames[this.probe];
    const { name, activation } = identifyNeuron(network, layer, index);
    const label = input === null ? name : parameter.name + ' の重み';
    this.find('selection').textContent = label + ' ／ 更新 ' + updates + ' 時点の観察データ';
    const rows = [];
    if (layer === 0) {
      rows.push(['入力値', format(frame.output[0][index])]);
    } else {
      const { bias, weights } = parameters[layer - 1][index];
      if (input === null) {
        const logit = frame.logits[layer - 1][index];
        rows.push(['前の層から来る値', Array.from(frame.output[layer - 1], format).join(' ／ ')],
          ['個別の重み（入力順）', weights.map(format).join(' ／ ')],
          ['重み付き和', format(logit - bias)], ['現在のバイアス', format(bias)],
          ['活性化前（和 ＋ バイアス）', format(logit)],
          ['活性化後（' + activation + '）', format(frame.output[layer][index])]);
      } else {
        rows.push(['結合に入った値', format(frame.output[layer - 1][input])], ['現在の重み', format(parameter.value)]);
      }
      if (parameter.gradient !== undefined) {
        rows.push([stage === 2 ? '次の更新の勾配（全データ）' : '更新 ' + updates + ' に使った勾配（全データ）',
          signed(parameter.gradient)]);
      }
      if (parameter.planned !== undefined) rows.push(['次の更新方向', direction(parameter.gradient)],
        ['予定の更新量', signed(parameter.planned)]);
      if (completed) rows.push(['直前の更新前', number(parameter.before)], ['適用された更新量', signed(parameter.change)],
        ['直前の更新後', number(parameter.after)]);
    }
    rows.push(['正解クラス', classLabel(frame.label)],
      ['橙クラスの予測確率', percent(current.probabilities[this.probe])],
      ['このデータの損失', format(current.losses[this.probe])]);
    if (completed) rows.push(['直前の更新前の全体損失', format(completed.loss)]);
    renderRows(this.find('detail'), rows, 'quest-calc-row');
  }

  leave() {
    this.controls.stop();
  }
}
