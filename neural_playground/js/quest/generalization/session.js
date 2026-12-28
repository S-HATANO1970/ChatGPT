import { Study } from './model.js';
import { defaults, topics, challenge } from './presets.js';
import { button } from './visuals.js';

export class Session {
  constructor(key, root) {
    this.key = key;
    this.spec = topics[key];
    this.root = root;
    this.study = new Study(key, key === 'build' ? challenge : defaults);
    this.find = selector => root.querySelector(selector);
    this.action = id => this.find('[data-do="' + id + '"]');
    root.innerHTML = `<h2>${this.spec.title}</h2>
      <section class="panel quest-section ge-settings">
        <div class="ge-condition"></div>
        <div class="tr-row tr-predict"></div>
        <div class="tr-row tr-actions">
          ${button('step','1回更新',true)}${button('batch','100回更新')}${button('play','連続実行',true)}
          ${button('fast','高速実行')}${button('stop','停止')}${button('reset','リセット')}
          <strong class="ge-live"></strong>
        </div>
      </section><div class="ge-content"></div><p class="panel quest-section ge-hint">${this.spec.hint}</p>`;
    const predict = this.find('.tr-predict');
    if (this.spec.question) {
      predict.innerHTML = '<strong>予想（任意）</strong>' + this.spec.question +
        this.spec.choices.map((text,i) => button('guess' + i,text)).join('');
      predict.onclick = e => {
        if (!e.target.matches('button')) return;
        const wasSelected = e.target.getAttribute('aria-pressed') === 'true';
        predict.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed',String(!wasSelected && b === e.target)));
      };
    } else predict.hidden = true;
    this.action('step').onclick = () => this.start(1);
    this.action('batch').onclick = () => this.start(100);
    this.action('play').onclick = () => this.start(Infinity);
    this.action('fast').onclick = () => this.start(Infinity,true);
    this.action('stop').onclick = () => this.pause();
    this.action('reset').onclick = () => this.reset();
  }

  start(count, fast = false) {
    if (this.locked || this.emptyInputs || this.running || this.study.done) return;
    this.beforeStart?.();
    this.running = true;
    let lastDraw = -Infinity;
    const tick = () => {
      const end = performance.now() + (fast || count !== Infinity ? 22 : 12);
      let steps = 0;
      do {
        this.study.step();
        count--;
        steps++;
      } while (count && !this.study.done && (fast || count !== Infinity || steps < 5) && performance.now() < end);
      if (!count || this.study.done) return this.pause();
      if (performance.now() - lastDraw >= (fast ? 150 : 55)) {
        this.draw();
        lastDraw = performance.now();
      }
      this.timer = setTimeout(tick, fast || count !== Infinity ? 0 : 52);
    };
    tick();
  }

  pause(redraw = true) {
    clearTimeout(this.timer);
    this.running = false;
    this.study.models.forEach(m => m.savePoint());
    if (redraw) this.draw();
  }

  reset(config) {
    if (this.locked) return;
    this.pause(false);
    this.study.reset(config);
    this.beforeReset?.();
    this.find('.tr-predict').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed','false'));
    this.draw();
  }

  draw() {
    const { updates, config, models, done } = this.study;
    for (const id of ['step','batch','play','fast']) this.action(id).disabled = this.emptyInputs || this.running || done || this.locked;
    this.action('stop').disabled = !this.running;
    this.action('reset').disabled = this.emptyInputs || this.locked;
    this.find('.tr-predict').querySelectorAll('button').forEach(b => b.disabled = updates > 0);
    const failed = models.filter(m => m.failed).map(m => m.id + ' は数値不安定のため' + m.updates + '回で停止');
    this.find('.ge-live').textContent = this.emptyInputs ? '入力特徴量を選んでください。' :
      '最新 ' + updates + ' / ' + config.limit + '回　' + failed.join('　');
    this.root.classList.toggle('ge-paused', !this.running && updates > 0);
    this.render();
  }
}
