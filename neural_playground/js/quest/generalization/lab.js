import { topics } from './presets.js';
import { Session } from './session.js';
import { historyView } from './history.js';
import { compareView } from './compare.js';
import { selectionView } from './selection.js';
import { challengeView } from './challenge.js';

export class GeneralizationLab {
  constructor(root) {
    const workspace = root.querySelector('#generalization-workspace');
    workspace.replaceChildren();
    const sessions = new Map();
    const buttons = Object.entries(topics).map(([key, topic]) => {
      const tab = document.createElement('button');
      tab.className = 'button secondary';
      tab.textContent = topic.tab;
      tab.onclick = () => {
        this.leave();
        if (this.active) this.active.root.hidden = true;
        if (!sessions.has(key)) {
          const panel = document.createElement('section');
          panel.className = 'architecture-experiment';
          workspace.append(panel);
          if (key === 'select') sessions.set(key, selectionView(panel));
          else {
            const session = new Session(key,panel);
            const mount = key === 'a' ? historyView : key === 'build' ? challengeView : compareView;
            mount(session);
            sessions.set(key,session);
          }
        }
        buttons.forEach(b => b.setAttribute('aria-pressed',String(b === tab)));
        this.active = sessions.get(key);
        this.active.root.hidden = false;
        this.draw();
      };
      root.querySelector('.architecture-jump').append(tab);
      return tab;
    });
    buttons[0].click();
    let width;
    this.observer = new ResizeObserver(() => {
      if (root.hidden || width === workspace.clientWidth) return;
      width = workspace.clientWidth;
      this.frame = requestAnimationFrame(() => { if (!root.hidden) this.draw(); });
    });
    this.observer.observe(workspace);
    window.addEventListener('pagehide', () => this.leave());
  }
  draw() { this.active.draw(); }
  leave() {
    cancelAnimationFrame(this.frame);
    this.active?.pause(false);
  }
}
