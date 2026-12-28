import { lessonMarkup, overviewMarkup, summaryMarkup } from './course-view.js';
import { lineActivity, neuronActivity } from './manual-activities.js';
import { THEMES } from './themes.js';
import { depthActivity, evaluationActivity, trainingActivity } from './training-activities.js';

const ACTIVITIES = {
  line: lineActivity, neurons: neuronActivity, training: trainingActivity,
  depth: depthActivity, evaluation: evaluationActivity,
};

export class CourseController {
  constructor(root, switchMode, openTransfer) {
    this.root = root;
    this.switchMode = switchMode;
    this.openTransfer = openTransfer;
    this.route = 'overview';
    root.addEventListener('click', event => this.handleClick(event));
    root.addEventListener('change', ({ target }) => {
      if (target.matches('[data-course-picker]')) this.open(Number(target.value));
    });
    this.resize = new ResizeObserver(() => {
      if (this.width === root.clientWidth) return;
      this.width = root.clientWidth;
      this.scheduleRender();
    });
    this.resize.observe(root);
  }

  enter() {
    if (!this.root.firstElementChild) this.open(this.route);
    else {
      this.root.querySelector('h1')?.focus({ preventScroll: true });
      this.scheduleRender();
    }
  }

  leave() {
    cancelAnimationFrame(this.frame);
    this.frame = null;
    this.activity?.dispose?.();
  }

  open(route, { reset = false } = {}) {
    this.leave();
    this.activity = null;
    this.route = route;
    if (route === 'overview') this.root.innerHTML = overviewMarkup();
    else if (route === 'summary') this.root.innerHTML = summaryMarkup();
    else {
      const theme = THEMES[route];
      this.root.innerHTML = lessonMarkup(theme, route);
      this.activity = ACTIVITIES[theme.kind](
        this.root.querySelector('[data-course-activity]'), theme, () => this.scheduleRender(),
        () => { this.root.querySelector('[data-after-evaluation]').hidden = false; },
      );
    }
    this.scheduleRender();
    (this.root.querySelector(reset ? '[data-course-reset]' : 'h1'))?.focus({ preventScroll: true });
    if (!reset) scrollTo(0, 0);
  }

  scheduleRender() {
    if (this.root.hidden || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      if (this.root.hidden || !this.activity) return;
      this.activity.render();
      const button = this.root.querySelector('[data-course-transfer]');
      if (button) button.hidden = !this.activity.handoff || this.activity.canTransfer === false;
    });
  }

  handleClick(event) {
    const button = event.target.closest('button');
    if (!button || !this.root.contains(button)) return;
    if (button.hasAttribute('data-course-reset')) this.open(this.route, { reset: true });
    if (button.dataset.courseTheme !== undefined) this.open(Number(button.dataset.courseTheme));
    if (button.dataset.courseRoute) this.open(button.dataset.courseRoute);
    if (button.dataset.courseMode) this.switchMode(button.dataset.courseMode);
    if (button.hasAttribute('data-course-transfer')) {
      const transfer = this.activity?.handoff?.();
      if (transfer) this.openTransfer(transfer);
    }
    if (button.dataset.courseChoice !== undefined) this.answer(Number(button.dataset.courseChoice));
  }

  answer(index) {
    const { quiz } = THEMES[this.route];
    const feedback = this.root.querySelector('[data-course-feedback]');
    for (const option of this.root.querySelectorAll('[data-course-choice]')) {
      option.setAttribute('aria-pressed', Number(option.dataset.courseChoice) === index);
    }
    feedback.textContent = (index === quiz.answer ? 'そのとおりです。' : '観察した結果を振り返ってみましょう。') + quiz.feedback;
    feedback.hidden = false;
  }
}
