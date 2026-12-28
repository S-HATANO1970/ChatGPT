import { ExperimentController } from './ui/experiment-controller.js';
import { ComparisonController } from './ui/comparison-controller.js?v=05e';
import { experimentDocument, readExperimentDocument, serializeExperiment } from './core/experiment-state.js';
import { readComparisonFile } from './core/comparison-files.js';
import { CourseController } from './course/course-controller.js';
import { THEMES } from './course/themes.js';
import { downloadText } from './ui/download.js';
import { activationGraph } from './quest/activation/figures.js';
import { structureThumbnail } from './quest/presentation.js';
import { mountTrainingWorkspace } from './quest/training-lab.js';
import { InquiryController, inquiryRoute } from './inquiry/controller.js';

const single = new ExperimentController();
const singleRoot = document.getElementById('single-experiment');
const comparisonRoot = document.getElementById('comparison-experiment');
const courseRoot = document.getElementById('quick-course');
const homeRoot = document.getElementById('lab-home');
const questEntry = document.getElementById('quest-entry');
const questFeatures = document.getElementById('quest-features');
const questActivation = document.getElementById('quest-activation');
const questArchitecture = document.getElementById('quest-architecture');
const questOptimization = document.getElementById('quest-optimization');
const questLink = document.getElementById('mode-quest');
const themeNav = document.getElementById('quest-theme-nav');
const themePicker = document.getElementById('quest-theme-picker');
for (const card of questEntry.querySelectorAll('.quest-lab-card')) {
  const number = card.querySelector('.quest-kicker').textContent.split(' — ')[0];
  themePicker.add(new Option(number + '｜' + card.querySelector('h2').textContent, card.hash));
}
themePicker.addEventListener('change', () => { location.hash = themePicker.value; });
const inquiryRoot = document.getElementById('inquiry-course');
const modes = {
  home: homeRoot, course: courseRoot, single: singleRoot, comparison: comparisonRoot, inquiry: inquiryRoot,
  quest: questEntry, features: questFeatures, activation: questActivation, architecture: questArchitecture,
  optimization: questOptimization,
  training: document.getElementById('quest-training'),
  generalization: document.getElementById('quest-generalization'),
};
const questRoutes = new Map([
  ['#neural-quest', 'quest'], ['#neural-quest/features', 'features'],
  ['#neural-quest/activation', 'activation'], ['#neural-quest/architecture', 'architecture'],
  ['#neural-quest/optimization', 'optimization'],
  ['#neural-quest/training', 'training'],
  ['#neural-quest/generalization', 'generalization'],
]);
let featuresLab;
let activationLab;
let architectureLabs;
let optimizationLab;
let optimizationLoad;
let trainingLab;
let generalizationLab;
const undo = document.getElementById('single-transfer-undo');
const comparisonSave = document.getElementById('comparison-save');
let beforeTransfer = null;
let mode;
let pendingTransfer;
const transferDialog = document.getElementById('course-transfer-dialog');
const transferError = document.getElementById('course-transfer-error');
const course = new CourseController(courseRoot, switchMode, openCourseTransfer);
const inquiry = new InquiryController(inquiryRoot, openCourseTransfer);

const comparison = new ComparisonController(comparisonRoot, {
  openSingle: (source, label) => {
    receiveSingle(source, '比較実験のモデル' + label + 'を単独実験に読み込みました。');
  },
});

const registeredSlots = new Set();
document.querySelectorAll('[data-register]').forEach(button => {
  button.addEventListener('click', () => {
    if (single.emptyInputs) return;
    const index = Number(button.dataset.register);
    const message = document.getElementById('register-message');
    try {
      comparison.registerConfiguration(index, single.state);
      const target = '比較実験のモデル' + 'AB'[index];
      message.textContent = registeredSlots.has(index) ? target + 'の構成を更新しました。' :
        '現在の構成を' + target + 'に登録しました。';
      registeredSlots.add(index);
    } catch (error) {
      message.textContent = error.message;
    }
  });
});

function switchMode(nextMode, route) {
  if (nextMode === mode) {
    if (mode === 'inquiry' && route) inquiry.enter(route);
    return;
  }
  const hasQuestRoute = questRoutes.has(location.hash);
  const hasInquiryRoute = inquiryRoute(location.hash) !== null;
  if ((hasQuestRoute && !isQuestMode(nextMode)) || (hasInquiryRoute && nextMode !== 'inquiry')) {
    history.pushState({ neuralMode: nextMode }, '', location.pathname + location.search);
  } else if (history.state?.neuralMode && !hasQuestRoute && !hasInquiryRoute) {
    history.replaceState({ neuralMode: nextMode }, '');
  }
  if (mode === 'single') {
    single.networkView.stopForwardFlow();
    single.preview.clear();
    single.trainingPanel.runner.pause();
  }
  if (mode === 'comparison') comparison.pause();
  if (mode === 'course') course.leave();
  if (mode === 'inquiry') inquiry.leave();
  if (mode === 'features') featuresLab?.then(lab => leaveQuestLab(lab), () => {});
  if (mode === 'activation') activationLab?.then(lab => leaveQuestLab(lab), () => {});
  if (mode === 'optimization') optimizationLab?.leave();
  if (mode === 'training') trainingLab?.leave();
  if (mode === 'generalization') generalizationLab?.leave();
  if (mode === 'architecture') architectureLabs?.then(({ role, training }) => {
    role?.preview.clear();
    role?.flow?.remove();
    if (training) leaveQuestLab(training);
  }, () => {});
  mode = nextMode;
  for (const [name, root] of Object.entries(modes)) {
    root.hidden = mode !== name;
    if (name !== 'quest' && name !== 'inquiry') document.getElementById('mode-' + name)?.setAttribute('aria-pressed', mode === name);
  }
  if (isQuestMode(mode)) questLink.setAttribute('aria-current', 'location');
  else questLink.removeAttribute('aria-current');
  themeNav.hidden = !isQuestMode(mode) || mode === 'quest';
  if (!themeNav.hidden) {
    modes[mode].prepend(themeNav);
    themePicker.value = location.hash;
  }
  document.getElementById('json-open').hidden = mode !== 'single';
  comparisonSave.hidden = mode !== 'comparison';
  undo.hidden = mode !== 'single' || !beforeTransfer;
  if (mode === 'comparison') comparison.queueRender();
  if (mode === 'single') single.queueRender();
  scrollTo(0, 0);
  if (mode === 'course') course.enter();
  else if (mode === 'inquiry') inquiry.enter(route);
  else modes[mode].querySelector('h1')?.focus({ preventScroll: true });
  if (mode === 'activation') showActivationLab();
  if (mode === 'features') showFeaturesLab();
  if (mode === 'architecture') showArchitectureLabs();
  if (mode === 'optimization') showOptimizationLab();
  if (mode === 'training') showTrainingLab();
  if (mode === 'generalization') showGeneralization();
}

async function showGeneralization() {
  try {
    const { GeneralizationLab } = await import('./quest/generalization/lab.js');
    if (mode !== 'generalization') return;
    generalizationLab ??= new GeneralizationLab(modes.generalization);
    generalizationLab.draw();
  } catch (error) {
    document.getElementById('generalization-workspace').textContent = '実験を読み込めませんでした。' + error.message;
  }
}

async function showTrainingLab() {
  try {
    const { TrainingLab } = await import('./quest/training/lab.js');
    if (mode !== 'training') return;
    trainingLab ??= new TrainingLab(modes.training);
    trainingLab.draw();
  } catch (error) {
    document.getElementById('training-workspace').textContent = '実験を読み込めませんでした。' + error.message;
  }
}

function isQuestMode(name) {
  return name === 'quest' || name === 'features' || name === 'activation' || name === 'architecture' ||
    name === 'optimization' || name === 'training' || name === 'generalization';
}

async function showOptimizationLab() {
  const status = document.getElementById('optimization-load-status');
  try {
    optimizationLoad ??= import('./quest/optimization/optimization-lab.js')
      .then(({ OptimizationLab }) => new OptimizationLab(questOptimization));
    optimizationLab = await optimizationLoad;
    status.hidden = true;
    if (mode === 'optimization') optimizationLab.draw();
  } catch (error) {
    status.textContent = '実験を読み込めませんでした。' + error.message;
  }
}

function leaveQuestLab(lab) {
  lab.preview.clear();
  lab.pause();
  lab.network.stopForwardFlow();
}

async function showFeaturesLab() {
  const status = document.getElementById('lab00-load-status');
  try {
    featuresLab ??= import('./quest/features/features-lab.js')
      .then(({ FeaturesLab }) => new FeaturesLab(questFeatures));
    const lab = await featuresLab;
    if (mode === 'features') lab.refresh();
    status.hidden = true;
  } catch (error) {
    status.textContent = '実験を読み込めませんでした。プリセットファイルを確認してください。' + error.message;
  }
}

async function showActivationLab() {
  const status = document.getElementById('quest-load-status');
  try {
    activationLab ??= import('./quest/activation/activation-lab.js?v=training')
      .then(({ ActivationLab }) => {
        mountTrainingWorkspace(questActivation, 'quest');
        return new ActivationLab(questActivation, openCourseTransfer);
      });
    const lab = await activationLab;
    lab.draw(true);
    status.hidden = true;
  } catch (error) {
    status.textContent = '実験を読み込めませんでした。プリセットファイルを確認してください。' + error.message;
  }
}

async function showArchitectureLabs() {
  const status = document.getElementById('architecture-load-status');
  architectureLabs ??= Promise.allSettled([
    import('./quest/architecture/role-lab.js').then(({ RoleLab }) => {
      const lab = new RoleLab(document.getElementById('role-lab'), openCourseTransfer);
      document.getElementById('role-apparatus').hidden = false;
      return lab;
    }),
    import('./quest/architecture/architecture-lab.js').then(({ ArchitectureLab }) => {
      const root = document.getElementById('architecture-lab');
      mountTrainingWorkspace(root, 'architecture');
      return new ArchitectureLab(root, openCourseTransfer);
    }),
  ]).then(([role, training]) => {
    if (role.status === 'rejected') {
      const error = document.getElementById('role-error');
      error.textContent = '実験Aを読み込めませんでした。' + role.reason.message;
      error.hidden = false;
    }
    if (training.status === 'rejected') {
      const errors = document.getElementById('architecture-errors');
      const item = document.createElement('li');
      item.textContent = '実験Bを読み込めませんでした。' + training.reason.message;
      errors.append(item);
      errors.hidden = false;
    }
    return { role: role.value, training: training.value };
  });
  const labs = await architectureLabs;
  status.hidden = true;
  if (mode !== 'architecture') return;
  labs.role?.draw(true);
  labs.training?.draw(true);
}

function receiveSingle(source, message) {
  const state = readExperimentDocument(source);
  beforeTransfer = structuredClone(experimentDocument(single.state, single.trainer));
  single.loadState(state);
  showSingleStatus(message);
  switchMode('single');
}

function showSingleStatus(message) {
  const status = document.getElementById('single-transfer-status');
  status.textContent = message;
  status.hidden = !message;
}

function openCourseTransfer(payload) {
  pendingTransfer = payload;
  document.getElementById('course-transfer-title').textContent =
    (payload.mode === 'single' ? '単独実験' : '比較実験') + 'へ引き継ぐ';
  document.getElementById('course-transfer-description').textContent = payload.description;
  transferError.hidden = true;
  transferDialog.showModal();
}

for (const name of Object.keys(modes)) {
  if (name !== 'quest' && name !== 'inquiry') document.getElementById('mode-' + name)?.addEventListener('click', () => switchMode(name));
}
document.querySelectorAll('[data-lab-entry]').forEach(button => {
  button.addEventListener('click', () => switchMode(button.dataset.labEntry));
});
document.querySelector('.brand').addEventListener('click', event => {
  if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  switchMode('home');
});
document.getElementById('home-course-duration').textContent =
  '約' + THEMES.reduce((total, theme) => total + theme.minutes, 0) + '分';
document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.guideOpen) {
    const guide = document.getElementById(button.dataset.guideOpen);
    guide.open = true;
    const summary = guide.querySelector('summary');
    summary.focus();
    summary.scrollIntoView({ block: 'center' });
  }
  if (button.hasAttribute('data-glossary')) document.getElementById('experiment-glossary').showModal();
});
transferDialog.addEventListener('close', () => {
  if (!transferDialog.open) pendingTransfer = null;
});
document.getElementById('course-transfer-save').addEventListener('click', () => {
  if (!pendingTransfer) return;
  const isSingle = pendingTransfer.mode === 'single';
  downloadText(isSingle ? 'classification-single-before-transfer.json' : 'classification-comparison-before-transfer.json',
    'application/json;charset=utf-8', isSingle ? serializeExperiment(single.state, single.trainer) : comparison.snapshot());
});
document.getElementById('course-transfer-confirm').addEventListener('click', () => {
  if (!pendingTransfer) return;
  const { mode: target, source, description, origin = '速習コース' } = pendingTransfer;
  const message = origin + 'から読み込みました。' + description;
  try {
    if (target === 'single') receiveSingle(source, message);
    else {
      comparison.loadFile(readComparisonFile(source));
      comparison.status(message);
      switchMode('comparison');
    }
    transferDialog.close();
    modes[target].querySelector('h1')?.focus({ preventScroll: true });
  } catch (error) {
    transferError.textContent = error.message;
    transferError.hidden = false;
  }
});
comparisonSave.addEventListener('click', () => comparisonRoot.querySelector('[data-action="files"]').click());
undo.addEventListener('click', () => {
  single.loadState(readExperimentDocument(beforeTransfer));
  beforeTransfer = null;
  undo.hidden = true;
  showSingleStatus('引き継ぎ前の単独実験に戻りました。');
});

function routeFromHash() {
  const route = inquiryRoute(location.hash);
  if (route) switchMode('inquiry', route);
  else switchMode(questRoutes.get(location.hash) ?? history.state?.neuralMode ?? 'home');
}

document.getElementById('quest-entry-figure').prepend(activationGraph(['ReLU', 'Sigmoid']));
document.getElementById('features-entry-figure').prepend(structureThumbnail([]));
document.getElementById('architecture-entry-figure').append(structureThumbnail([4, 1, 4], 1));
document.getElementById('optimization-entry-figure').prepend(structureThumbnail([4]));
document.getElementById('training-entry-figure').prepend(structureThumbnail([4, 4]));
document.getElementById('generalization-entry-figure').prepend(structureThumbnail([2, 6, 2]));
questArchitecture.querySelectorAll('[data-architecture-jump]').forEach(button => {
  button.addEventListener('click', () => {
    const heading = document.getElementById(button.dataset.architectureJump);
    heading.focus({ preventScroll: true });
    heading.scrollIntoView();
  });
});
window.addEventListener('hashchange', routeFromHash);
routeFromHash();
