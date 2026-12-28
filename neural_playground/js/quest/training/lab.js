import { experiments, evaluation } from './presets.js';
import { Comparison, RateRun } from './run.js';
import { regressionView, comparisonView } from './views.js';

class Session {
  constructor(key, root) {
    this.key = key;
    const spec = experiments[key];
    const simple = key === 'regression';
    this.run = simple ? new RateRun(false) : new Comparison(key);
    this.panel = document.createElement('section');
    this.panel.className = 'architecture-experiment';
    this.panel.innerHTML = `<h2>${spec.title}</h2>
      <div class="panel quest-section">
        <div class="tr-conditions"></div>
        <div class="tr-row tr-predict" role="group" aria-label="実験前の予想">
          <strong>予想（任意）</strong> ${spec.question}
        </div>
        <div class="tr-row tr-actions">
          <button class="button primary" data-action="step">1回更新</button>
          ${simple ? '' : '<button class="button secondary" data-action="batch">' + evaluation + '回更新</button>'}
          <button class="button primary" data-action="play">連続実行</button>
          <button class="button secondary" data-action="stop">停止</button>
          <button class="button secondary" data-action="reset">リセット</button>
          <span class="tr-status" role="status"></span>
        </div>
      </div>
      <div class="tr-content"></div>
      <p class="panel quest-section">${spec.hint}</p>`;
    root.append(this.panel);
    this.find = selector => this.panel.querySelector(selector);
    this.buttons = Object.fromEntries([...this.panel.querySelectorAll('[data-action]')].map(b => [b.dataset.action, b]));
    this.predictions = (spec.choices ?? ['モデルA','モデルB','モデルC']).map((choice, i) => {
      const button = document.createElement('button');
      button.className = 'button secondary';
      button.textContent = choice;
      button.onclick = () => {
        this.guess = this.guess === i ? undefined : i;
        this.draw();
      };
      this.find('.tr-predict').append(button);
      return button;
    });
    this.buttons.step.onclick = () => this.advance(1, true);
    if (!simple) this.buttons.batch.onclick = () => this.advance(evaluation);
    this.buttons.play.onclick = () => {
      this.timer = setInterval(() => this.advance(simple ? 1 : 2), simple ? 440 : 85);
      this.advance(1);
    };
    this.buttons.stop.onclick = () => this.pause();
    this.buttons.reset.onclick = () => this.reset();
    this.render = simple ? regressionView(this) : comparisonView(this);
  }

  reset(values) {
    this.pause(false);
    this.run.reset(values);
    this.guess = undefined;
    this.draw();
  }

  advance(count, animate = false) {
    for (let i = 0; i < count && !this.run.done; i++) this.run.step();
    if (this.run.done) this.pause(false);
    this.draw(animate || (this.timer && this.key === 'regression'));
  }

  pause(redraw = true) {
    clearInterval(this.timer);
    this.timer = null;
    this.panel.getAnimations({ subtree: true }).forEach(animation => animation.cancel());
    if (redraw) this.draw();
  }

  draw(animate = false) {
    const playing = Boolean(this.timer);
    const n = this.run.updates ?? Math.max(...this.run.models.map(m => m.updates));
    const { stop, play, step, batch } = this.buttons;
    stop.disabled = !playing;
    play.disabled = step.disabled = playing || this.run.done;
    if (batch) batch.disabled = step.disabled;
    this.predictions.forEach((button, i) => {
      button.disabled = playing || n > 0;
      button.setAttribute('aria-pressed', String(i === this.guess));
    });
    this.find('.tr-status').textContent = this.run.done ? '終了' : playing ? '学習中' : n ? '停止中' : '開始前';
    this.panel.dataset.running = playing;
    this.render(animate);
  }
}

export class TrainingLab {
  constructor(root) {
    const workspace = root.querySelector('#training-workspace');
    workspace.replaceChildren();
    this.sessions = new Map();
    const buttons = Object.entries(experiments).map(([key, spec]) => {
      const button = document.createElement('button');
      button.className = 'button secondary';
      button.textContent = spec.tab;
      button.onclick = () => {
        this.leave();
        if (this.active) this.active.panel.hidden = true;
        if (!this.sessions.has(key)) this.sessions.set(key, new Session(key, workspace));
        this.active = this.sessions.get(key);
        this.active.panel.hidden = false;
        buttons.forEach(b => b.setAttribute('aria-pressed', String(b === button)));
        this.draw();
      };
      root.querySelector('.architecture-jump').append(button);
      return button;
    });
    buttons[0].click();
    let width;
    this.observer = new ResizeObserver(() => {
      if (workspace.clientWidth && width !== workspace.clientWidth) {
        width = workspace.clientWidth;
        this.frame = requestAnimationFrame(() => {
          if (!root.hidden) this.draw();
        });
      }
    });
    this.observer.observe(workspace);
    window.addEventListener('pagehide', () => this.leave());
  }

  draw() { this.active?.draw(); }
  leave() {
    cancelAnimationFrame(this.frame);
    this.active?.pause(false);
  }
}
