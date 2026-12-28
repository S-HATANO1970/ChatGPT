import { pairActivity, shapesActivity } from './activation-activity.js?v=06-layers';
import { mountNetworkLab } from './network-lab.js?v=06-network';
import { comparisonActivity, comparisonLab } from './part-two/comparison-activity.js?v=05c';
import { layerActivity } from './part-two/layer-activity.js';
import { parameterActivity } from './part-two/parameter-activity.js';
import { descentActivity } from './part-three/descent-activity.js';
import { manualReferenceActivity, observeNetworkActivity } from './part-three/network-activities.js';
import { LEARNING_EXPERIMENTS } from './part-three/scenarios.js';
import { predictionActivity } from './part-four/prediction-activity.js';
import { inquiryOverview, inquiryStage, inquirySummary, inquiryTheme, PAGES, SUMMARY_PARTS } from './view.js?v=06-network';

const MOUNTS = {
  shapes: shapesActivity, same: pairActivity, retune: pairActivity,
  'structure-comparison': comparisonActivity, 'layer-composition': layerActivity, 'parameter-count': parameterActivity,
  'manual-reference': manualReferenceActivity, 'observe-network': observeNetworkActivity, descent: descentActivity,
  'learning-comparison': (root, stage, schedule, transfer, records, readNotes) =>
    comparisonLab(root, stage, schedule, transfer, records, LEARNING_EXPERIMENTS[stage.id], readNotes),
  prediction: predictionActivity,
};
const HASH_PREFIX = '#inquiry';
const THEME_SECTIONS = new Map(PAGES.flatMap(page => {
  if (!page.stages) return [];
  const sections = page.stages.flatMap(stage => stage.alternateId ?
    [[stage.route, page], [page.route + '/' + stage.alternateId, page]] : [[stage.route, page]]);
  if (page.themeIndex === page.part.themes.length - 1) sections.push(['summary', page]);
  return sections;
}));

export function inquiryRoute(hash) {
  if (hash === HASH_PREFIX) return 'overview';
  const route = hash.slice(HASH_PREFIX.length + 1);
  return hash.startsWith(HASH_PREFIX + '/') &&
    (Object.hasOwn(SUMMARY_PARTS, route) || THEME_SECTIONS.has(route) || PAGES.some(page => page.route === route)) ? route : null;
}

const sectionRoute = element => element.closest('[data-inquiry-section]')?.dataset.inquirySection;

export class InquiryController {
  constructor(root, openTransfer) {
    this.root = root;
    this.openTransfer = openTransfer;
    this.route = 'overview';
    this.notes = new Map();
    this.records = new Map();
    this.activitySessions = new Map();
    root.addEventListener('click', ({ target }) => {
      const button = target.closest('button');
      if (!button) return;
      if (button.dataset.inquiryRoute) this.open(button.dataset.inquiryRoute);
      if (button.hasAttribute('data-inquiry-reset')) this.activity.reset(sectionRoute(button));
    });
    root.addEventListener('change', ({ target }) => {
      if (target.matches('[data-inquiry-picker]')) this.open(target.value);
    });
    root.addEventListener('input', ({ target }) => {
      if (!target.dataset.inquiryNote) return;
      const route = sectionRoute(target) ?? this.route;
      const entry = this.notes.get(route) ?? {};
      entry[target.dataset.inquiryNote] = target.value;
      this.notes.set(route, entry);
    });
    this.resize = new ResizeObserver(([entry]) => {
      const width = entry.contentRect.width;
      if (width === this.width) return;
      this.width = width;
      this.schedule();
    });
  }

  enter(route = this.section ?? this.route) {
    this.resize.observe(this.root);
    if (!this.root.firstElementChild || route !== (this.section ?? this.route)) this.open(route);
    else {
      this.syncHash();
      this.focusHeading();
      this.schedule();
    }
  }

  leave() {
    this.resize.disconnect();
    this.activity?.pause?.();
    cancelAnimationFrame(this.frame);
    this.frame = null;
  }

  focusHeading() {
    this.root.querySelector('h1')?.focus({ preventScroll: true });
  }

  syncHash() {
    const route = this.section ?? this.route;
    const next = route === 'overview' ? HASH_PREFIX : HASH_PREFIX + '/' + route;
    if (location.hash !== next) history.replaceState(null, '', next);
  }

  open(route) {
    const themeSection = THEME_SECTIONS.get(route);
    const page = themeSection ?? PAGES.find(item => item.route === route);
    const summary = Object.hasOwn(SUMMARY_PARTS, route) && SUMMARY_PARTS[route];
    this.section = themeSection ? route : null;
    if (themeSection && page.route === this.route) {
      this.syncHash();
      this.focusSection(route);
      this.schedule();
      return;
    }
    this.route = page?.route ?? (summary ? route : 'overview');
    this.activity?.pause?.();
    const carry = this.activity?.handoffTo?.(route);
    cancelAnimationFrame(this.frame);
    this.frame = null;
    this.activity = null;
    this.root.innerHTML = page?.stages ? inquiryTheme(page)
      : page ? inquiryStage(page) : summary ? inquirySummary(summary) : inquiryOverview();
    if (page?.stages) {
      this.activity = this.mountTheme(page);
    } else if (page) {
      if (!this.records.has(route)) this.records.set(route, []);
      if (!this.activitySessions.has(route)) this.activitySessions.set(route, {});
      this.activity = MOUNTS[page.kind](this.root.querySelector('[data-inquiry-activity]'), page,
        () => this.schedule(), this.openTransfer, this.records.get(route), () => this.notes.get(route),
        this.activitySessions.get(route), carry);
    }
    this.root.querySelectorAll('[data-inquiry-note]').forEach(field => {
      const saved = this.notes.get(sectionRoute(field) ?? this.route);
      field.value = saved?.[field.dataset.inquiryNote] ?? '';
    });
    this.syncHash();
    if (themeSection) {
      this.activity.render();
      this.focusSection(route);
    } else {
      this.focusHeading();
      scrollTo(0, 0);
    }
    this.schedule();
  }

  focusSection(route) {
    if (this.activity?.selectStep) {
      this.activity.selectStep(route);
      return;
    }
    const heading = this.root.querySelector(`[data-inquiry-section="${route}"] h2`);
    heading.focus({ preventScroll: true });
    heading.scrollIntoView();
  }

  mountTheme(page) {
    if (page.theme.networkLab) {
      return mountNetworkLab(this.root.querySelector('[data-inquiry-activity]'), page.stages,
        () => this.schedule(), this.openTransfer, route => this.notes.get(route));
    }
    const dirty = new Set();
    const activities = new Map(page.stages.map(stage => {
      const section = this.root.querySelector(`[data-inquiry-section="${stage.route}"]`);
      const activity = MOUNTS[stage.kind](section.querySelector('[data-inquiry-activity]'), stage, () => {
        dirty.add(stage.route);
        this.schedule();
      }, this.openTransfer);
      return [stage.route, activity];
    }));
    let width;
    return {
      reset: route => activities.get(route).reset(),
      render: () => {
        if (width !== this.root.clientWidth) {
          width = this.root.clientWidth;
          activities.forEach((_, route) => dirty.add(route));
        }
        dirty.forEach(route => activities.get(route).render());
        dirty.clear();
      },
    };
  }

  schedule() {
    if (!this.activity || this.root.hidden || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = null;
      if (!this.root.hidden) this.activity.render();
    });
  }
}
