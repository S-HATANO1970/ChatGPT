import { element, format } from '../presentation.js';

export const find = (root, name) => root.querySelector('[data-opt="' + name + '"]');
export const number = value => value === undefined ? '—' : format(value);
export const signed = value => value > 0 ? '+' + format(value) : format(value);
export const direction = (gradient, tolerance = 0) =>
  Math.abs(gradient) <= tolerance ? '• ほぼ停止' : gradient < 0 ? '↑ 増やす' : '↓ 減らす';
export const formula = '更新後の値 = 現在の値 − 学習率 × 勾配';

export function renderRows(target, rows, rowClass = '') {
  target.replaceChildren(...rows.map(([label, value]) => {
    const row = element('div', rowClass);
    row.append(element('dt', '', label), element('dd', '', value));
    return row;
  }));
}

export class RunControls {
  constructor(host, interval, { step, render, converged = () => false, busy = () => false, canStop = () => false, onStop }) {
    this.step = step;
    this.render = render;
    this.converged = converged;
    this.busy = busy;
    this.canStop = canStop;
    this.onStop = onStop;
    this.interval = interval;
    this.timer = null;
    this.buttons = new Map();
    for (const [label, action, primary] of [
      ['1回更新', () => { this.step(true); this.render(); }],
      ['連続実行', () => this.start(), true],
      ['停止', () => this.stop()],
      ['リセット', () => this.reset()],
    ]) {
      const button = element('button', 'button ' + (primary ? 'primary' : 'secondary'), label);
      button.type = 'button';
      button.addEventListener('click', action);
      this.buttons.set(label, button);
      host.append(button);
    }
    this.status = element('span', 'tag optimization-status', '操作できます');
    this.status.setAttribute('role', 'status');
    host.append(this.status);
  }

  get running() { return this.timer !== null; }

  update() {
    const done = this.converged();
    const busy = this.busy();
    this.buttons.get('停止').disabled = !this.running && !busy && !this.canStop();
    this.buttons.get('1回更新').disabled = this.running || busy || done;
    this.buttons.get('連続実行').disabled = this.running || busy || done;
    const status = done ? 'ほぼ停止（勾配が小さい）' :
      this.running ? '連続実行中' : busy ? 'ガイド再生中' : this.paused ? '停止中' : '操作できます';
    if (this.status.textContent !== status) this.status.textContent = status;
  }

  start() {
    if (this.running || this.busy() || this.converged()) return;
    this.paused = false;
    this.timer = setInterval(() => this.tick(), this.interval);
    this.tick();
  }

  tick() {
    this.step(false);
    if (this.converged()) this.cancel();
    this.render();
  }

  cancel() {
    if (this.running) {
      clearInterval(this.timer);
      this.timer = null;
      this.paused = true;
    }
  }

  stop() {
    this.cancel();
    this.onStop?.();
    this.render();
  }
}


