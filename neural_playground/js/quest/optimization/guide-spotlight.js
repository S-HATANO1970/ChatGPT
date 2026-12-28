import { guideTiming } from './guide-scenes.js';

export class GuideSpotlight {
  constructor(root) {
    this.root = root;
    this.active = null;
    this.jump = root.querySelector('[data-guide-jump]');
    this.jump.addEventListener('click', () => {
      this.root.querySelector('[data-guide-framed]')?.scrollIntoView({ block: 'nearest' });
    });
    this.notes = Array.from(root.querySelectorAll('[data-guide-note]'), host => {
      const bubble = document.createElement('p');
      bubble.hidden = true;
      bubble.setAttribute('role', 'status');
      host.append(bubble);
      return { host, bubble };
    });
    for (const [name, duration] of Object.entries(guideTiming)) {
      root.style.setProperty('--guide-' + name + '-time', duration + 'ms');
    }
  }

  paint(scene, narration = scene?.note) {
    if (!scene && this.active === false) return;
    this.active = Boolean(scene);
    this.root.toggleAttribute('data-guide-active', this.active);
    this.jump.disabled = !scene;
    if (scene) this.root.dataset.guideFocus = scene.focus;
    else delete this.root.dataset.guideFocus;
    for (const node of this.root.querySelectorAll('[data-guide-region]')) {
      node.toggleAttribute('data-guide-framed', node.dataset.guideRegion === scene?.focus);
    }
    for (const node of this.root.querySelectorAll('[data-guide-content]')) {
      if (!scene) {
        delete node.dataset.guideTone;
        continue;
      }
      const targets = node.dataset.guideContent.split(' ');
      node.dataset.guideTone = targets.includes(scene.focus) ? 'focus' :
        scene.related?.some(target => targets.includes(target)) ? 'related' : 'background';
    }
    for (const { host, bubble } of this.notes) {
      const text = scene?.anchor === host.dataset.guideNote ? narration ?? '' : '';
      if (bubble.textContent !== text) bubble.textContent = text;
      bubble.hidden = !text;
    }
  }
}
