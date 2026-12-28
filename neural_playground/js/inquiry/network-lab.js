import { singleCourseTransfer } from '../course/course-transfer.js';
import { GRID_SIZE } from '../visualization/fields.js';
import { FREE_DESIGNS, gridAgreement, inquiryExperiment, targetField } from './scenarios.js?v=06-network';
import { mountNetworkBoard, paintClassification } from './network-board.js';
import { NETWORK_MODES, networkLabStart } from './network-model.js';

const modes = {
  observe: [['observe', '']],
  combine: [['combine', '']],
  strip: [['direction', 'A 向きを変える'], ['position', 'B 位置をずらす']],
  diamond: [['influence', 'A 反応の重要度を変える'], ['cutoff', 'B 判定条件を動かす']],
  free: [['free', '']],
};

const stepNumber = index => 'Step ' + String(index + 1).padStart(2, '0');

export function mountNetworkLab(root, stages, schedule, openTransfer, readNotes = () => ({})) {
  const steps = stages.map((stage, index) => ({ ...stage, label: stepNumber(index), modes: modes[stage.id] }));
  root.innerHTML = `
    <nav class="network-steps" aria-label="学習課題">
      ${steps.map(step => `<button class="button secondary" type="button" data-inquiry-route="${step.route}">
        <span>${step.label}</span>${step.title}</button>`).join('')}
    </nav>
    <div class="panel network-lab">
      <header class="network-lesson">
        <h2 tabindex="-1" data-network-heading></h2>
        <section class="network-concept" aria-label="事前説明"><h3>今回確かめること</h3><p data-network-concept></p></section>
        <p data-network-question></p>
        <p data-network-observe></p>
      </header>
      <section class="network-prediction" data-inquiry-section aria-label="実験前の予想">
        <label><strong>実験前の予想</strong><span data-network-predict-prompt></span>
          <textarea rows="2" data-inquiry-note="prediction" aria-label="実験前の予想"></textarea>
        </label>
        <p class="field-note">予想を書いてから実験を始めます。予想はこのタブに保持されます。</p>
        <button type="button" class="button primary" data-network-start disabled>予想を書いて実験を始める</button>
      </section>
      <div class="network-workspace" data-inquiry-section data-network-workspace hidden>
      <div class="network-modes" role="group" aria-label="実験の切り替え" hidden></div>
      <div class="network-actions">
        <p data-network-policy></p>
        <button type="button" class="button secondary" data-network-before-model>変更前を表示</button>
        <button type="button" class="button secondary" data-network-reset>初期設定に戻す</button>
      </div>
      <div data-network-board></div>
      <section class="network-goal" aria-label="自由設計の目標" hidden>
        <label class="inline-field">目標図 <select data-network-goal>
          ${FREE_DESIGNS.map(({ label }, index) => '<option value="' + index + '">' + label + '</option>').join('')}
        </select></label>
        <canvas role="img" aria-label="目標の分類領域。座標範囲は−1～1。右が x1、上が x2"></canvas>
        <p data-network-goal-question></p>
        <p data-network-score></p>
        <button type="button" class="button secondary" data-network-example>比較例を読み込む</button>
        <button type="button" class="button secondary" data-network-transfer>現在のモデルを単独実験へ</button>
      </section>
      <section class="network-reflection" aria-label="実験後の振り返り">
        <h3>実験後の振り返り</h3><p data-network-takeaway></p>
        <label>観察した結果<textarea rows="2" data-inquiry-note="observation"></textarea></label>
        <label>予想と比べて分かったこと<textarea rows="2" data-inquiry-note="reflection"></textarea></label>
      </section>
      </div>
    </div>
    <div class="network-lesson-footer"><button type="button" class="button primary" data-network-next></button></div>`;

  const sessions = new Map();
  const started = new Set();
  const h2 = root.querySelector('[data-network-heading]');
  const modesRoot = root.querySelector('.network-modes');
  const policy = root.querySelector('[data-network-policy]');
  const concept = root.querySelector('[data-network-concept]');
  const predictPrompt = root.querySelector('[data-network-predict-prompt]');
  const prediction = root.querySelector('[data-inquiry-note="prediction"]');
  const startButton = root.querySelector('[data-network-start]');
  const workspace = root.querySelector('[data-network-workspace]');
  const takeaway = root.querySelector('[data-network-takeaway]');
  const beforeButton = root.querySelector('[data-network-before-model]');
  const resetButton = root.querySelector('[data-network-reset]');
  const goal = root.querySelector('.network-goal');
  const goalPicker = goal.querySelector('select');
  const goalCanvas = goal.querySelector('canvas');
  const score = goal.querySelector('[data-network-score]');
  const example = goal.querySelector('[data-network-example]');
  const next = root.querySelector('[data-network-next]');
  const summary = root.parentElement.querySelector('[data-network-summary]');
  let currentStep;
  let mode;
  let neuron = 0;
  let point = [0.6, 0.2];
  let goalValues;
  let comparing = false;
  let redraw = true;

  const session = () => sessions.get(mode);
  const currentGoal = () => FREE_DESIGNS[Number(goalPicker.value)];
  const boardRoot = root.querySelector('[data-network-board]');
  const board = mountNetworkBoard(boardRoot, {
    choosePoint(x1, x2) {
      point = [x1, x2];
      schedule();
    },
    chooseNeuron(index) {
      neuron = index;
      configure();
    },
    changeParameter(input, value) {
      if (comparing || !Number.isFinite(value)) return;
      const { layer, neuron, input: index } = input.dataset;
      session().working.network.setParameter(Number(layer), Number(neuron), index === '' ? null : Number(index), value);
      redraw = true;
      schedule();
    },
  });
  boardRoot.querySelector('.network-output').append(goal);

  function updateGoal() {
    const target = currentGoal();
    goal.querySelector('[data-network-goal-question]').textContent = target.observe;
    goalValues = target.target && targetField(target.target);
    example.hidden = !target.example;
    goalCanvas.hidden = !goalValues;
    score.hidden = !goalValues;
    if (goalValues) paintClassification(goalCanvas, goalValues, GRID_SIZE, 0);
  }

  function configure() {
    policy.textContent = (comparing ? '変更前を表示中。' : '') + NETWORK_MODES[mode];
    beforeButton.hidden = mode === 'observe';
    beforeButton.setAttribute('aria-pressed', String(comparing));
    beforeButton.textContent = comparing ? '操作後のモデルを表示' : '変更前を表示';
    resetButton.hidden = mode === 'observe';
    modesRoot.querySelectorAll('button').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.networkMode === mode));
    });
    const nextMode = currentStep.modes[currentStep.modes.findIndex(([id]) => id === mode) + 1];
    const nextStep = steps[steps.indexOf(currentStep) + 1];
    if (nextMode) next.dataset.networkNextMode = nextMode[0];
    else delete next.dataset.networkNextMode;
    if (!nextMode && nextStep) next.dataset.inquiryRoute = nextStep.route;
    else delete next.dataset.inquiryRoute;
    next.textContent = nextMode ? '次へ · ' + nextMode[1] :
      nextStep ? '次へ · ' + nextStep.title : 'Theme 01 のまとめへ';
    board.configure(mode, neuron, comparing);
    schedule();
  }

  function selectMode(id) {
    mode = id;
    const weights = mode === 'cutoff' ? sessions.get('influence')?.working.network.getNeuron(2, 0).weights : undefined;
    const previous = session()?.start.network.getNeuron(2, 0).weights;
    if (!previous || weights?.some((value, index) => value !== previous[index])) {
      sessions.set(mode, { start: networkLabStart(mode, weights), working: networkLabStart(mode, weights) });
    }
    neuron = 0;
    comparing = false;
    redraw = true;
    configure();
  }

  function selectStep(route, focus = true) {
    const index = steps.findIndex(step => step.route === route ||
      (step.alternateId && route === step.route.slice(0, -step.id.length) + step.alternateId));
    if (index < 0) return;
    if (currentStep === steps[index] && route === currentStep.route) {
      if (focus) h2.focus();
      return;
    }
    currentStep = steps[index];
    root.querySelectorAll('.network-prediction, .network-workspace').forEach(section => {
      section.dataset.inquirySection = currentStep.route;
    });
    h2.textContent = currentStep.label + '　' + currentStep.title;
    concept.textContent = currentStep.concept;
    predictPrompt.textContent = currentStep.predict;
    const notes = readNotes(currentStep.route) ?? {};
    prediction.value = notes.prediction ?? '';
    const hasStarted = started.has(currentStep.route);
    startButton.disabled = !prediction.value.trim();
    startButton.hidden = hasStarted;
    prediction.disabled = hasStarted;
    workspace.hidden = !hasStarted;
    takeaway.textContent = currentStep.takeaway;
    root.querySelectorAll('[data-network-workspace] [data-inquiry-note]').forEach(field => {
      field.value = notes[field.dataset.inquiryNote] ?? '';
    });
    root.querySelector('[data-network-question]').textContent = currentStep.question;
    root.querySelector('[data-network-observe]').textContent = currentStep.observe;
    root.querySelectorAll('.network-steps button').forEach(button => {
      if (button.dataset.inquiryRoute === currentStep.route) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    root.querySelectorAll('[data-inquiry-section]').forEach(note => {
      note.hidden = note.dataset.inquirySection !== currentStep.route;
    });
    modesRoot.hidden = currentStep.modes.length < 2;
    modesRoot.innerHTML = currentStep.modes.map(([id, label]) =>
      `<button type="button" class="button secondary" data-network-mode="${id}">${label}</button>`).join('');
    goal.hidden = currentStep.id !== 'free';
    if (!goal.hidden) updateGoal();
    selectMode(currentStep.modes[route === currentStep.route ? 0 : 1][0]);
    if (focus) h2.focus();
  }

  function reset() {
    session().working = networkLabStart(mode, session().start.network.getNeuron(2, 0).weights);
    comparing = false;
    neuron = 0;
    redraw = true;
    configure();
  }

  modesRoot.addEventListener('click', ({ target }) => {
    const button = target.closest('[data-network-mode]');
    if (button && button.dataset.networkMode !== mode) selectMode(button.dataset.networkMode);
  });
  beforeButton.addEventListener('click', () => {
    comparing = !comparing;
    redraw = true;
    configure();
  });
  resetButton.addEventListener('click', reset);
  prediction.addEventListener('input', () => { startButton.disabled = !prediction.value.trim(); });
  startButton.addEventListener('click', () => {
    if (!prediction.value.trim()) return;
    started.add(currentStep.route);
    startButton.hidden = true;
    prediction.disabled = true;
    workspace.hidden = false;
    schedule();
  });
  goalPicker.addEventListener('change', () => { updateGoal(); reset(); });
  example.addEventListener('click', () => {
    session().working = inquiryExperiment(currentGoal().example);
    comparing = false;
    redraw = true;
    configure();
  });
  goal.querySelector('[data-network-transfer]').addEventListener('click', () =>
    openTransfer({ ...singleCourseTransfer(comparing ? session().start : session().working), parameterGuide: true }));
  next.addEventListener('click', event => {
    if (next.dataset.networkNextMode) {
      event.stopPropagation();
      selectMode(next.dataset.networkNextMode);
      h2.focus();
    } else if (!next.dataset.inquiryRoute) {
      summary.querySelector('h2').focus();
    }
  });
  selectStep(steps[0].route, false);
  return {
    selectStep,
    reset,
    render() {
      const state = comparing ? session().start : session().working;
      const map = board.render(state, point, redraw);
      if (redraw && mode === 'free' && goalValues) {
        const agreement = gridAgreement(goalValues, map, state.threshold);
        score.textContent = '目標図との一致度 ' + (100 * agreement.matches / agreement.total).toFixed(1) + '%';
      }
      redraw = false;
    },
  };
}
