export class SlicedRunner {
  constructor(refresh, onError) {
    this.refresh = refresh;
    this.onError = onError;
  }

  start(task, updatesPerSecond = 0, refreshInterval = 180) {
    this.stop(false);
    this.task = task;
    this.interval = updatesPerSecond ? 1000 / updatesPerSecond : 0;
    this.refreshInterval = refreshInterval;
    this.next = this.lastRefresh = performance.now();
    this.refresh();
    this.schedule(0);
  }

  schedule(delay) {
    this.timer = setTimeout(() => this.tick(), delay);
  }

  stop(refresh = true) {
    clearTimeout(this.timer);
    this.task = null;
    if (refresh) this.refresh();
  }

  tick() {
    const task = this.task;
    if (!task) return;
    const start = performance.now();
    this.next = Math.max(this.next, start - 40);
    try {
      while (task.active && performance.now() - start < 8 &&
             (!this.interval || performance.now() >= this.next)) {
        task.step();
        this.next += this.interval;
      }
    } catch (error) {
      this.onError(error.message);
      this.stop();
      return;
    }
    if (!task.active) {
      this.stop();
      return;
    }
    const now = performance.now();
    if (now - this.lastRefresh >= this.refreshInterval) {
      this.lastRefresh = now;
      this.refresh();
    }
    this.schedule(this.interval ? Math.max(4, this.next - now) : 0);
  }
}
