export class TrainingRunner {
  constructor(getTrainer, onRefresh, onError) {
    this.getTrainer = getTrainer;
    this.onRefresh = onRefresh;
    this.onError = onError;
  }

  run(mode) {
    this.cancel();
    const trainer = this.getTrainer();
    this.mode = mode;
    this.endEpoch = trainer.epochs + 1;
    this.nextUpdate = this.lastRefresh = performance.now();
    this.onRefresh();
    this.schedule(0);
  }

  cancel() {
    clearTimeout(this.timer);
    this.mode = null;
  }

  pause() {
    this.cancel();
    this.onRefresh();
  }

  singleUpdate() {
    this.cancel();
    try {
      this.getTrainer().step();
      this.onRefresh();
    } catch (error) {
      this.onError(error.message);
      this.onRefresh();
    }
  }

  schedule(delay) {
    this.timer = setTimeout(() => this.tick(), delay);
  }

  tick() {
    const trainer = this.getTrainer();
    const interval = 1000 / trainer.settings.speed;
    const start = performance.now();
    this.nextUpdate = Math.max(this.nextUpdate, start - 40);
    try {
      while (performance.now() - start < 8) {
        if (this.mode === 'epoch' ? trainer.epochs >= this.endEpoch : performance.now() < this.nextUpdate) break;
        trainer.step();
        this.nextUpdate += interval;
      }
    } catch (error) {
      this.cancel();
      this.onError(error.message);
      this.onRefresh();
      return;
    }

    if (this.mode === 'epoch' && trainer.epochs >= this.endEpoch) {
      this.pause();
      return;
    }
    const now = performance.now();
    if (now - this.lastRefresh >= 160) {
      this.lastRefresh = now;
      this.onRefresh();
    }
    this.schedule(this.mode === 'epoch' ? 0 : Math.max(4, this.nextUpdate - performance.now()));
  }
}
