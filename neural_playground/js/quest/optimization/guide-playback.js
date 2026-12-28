import { guideScenes } from './guide-scenes.js';

export function nextObservation(frame, nextStage) {
  if (frame) return (frame.index + 1) % guideScenes.length;
  return guideScenes.findIndex(scene => scene.compute && scene.stage === nextStage);
}

export function observeScene(run, index, capture) {
  const scene = guideScenes[index];
  const before = capture();
  if (scene.compute) run.advance();
  return { index, scene, snapshot: { before, after: scene.compute ? capture() : before } };
}

export function projectGuide(frame, live) {
  const { before, after } = frame?.snapshot ?? { before: live, after: live };
  return {
    stage: after,
    result: frame?.scene.preview ? before : after,
    barMode: after.stage === 2 ? 'gradient' : 'change',
  };
}

export class GuidePlayback {
  constructor(render, reducedMotion) {
    this.render = render;
    this.reducedMotion = reducedMotion;
    this.mode = 'guided';
    this.clear();
  }

  setMode(mode) {
    this.mode = mode;
    this.clear();
  }

  show(frame) {
    this.clear();
    this.frame = frame;
  }

  play(frames) {
    this.clear();
    if (this.mode !== 'guided' || !frames.length) return;
    if (this.reducedMotion()) {
      this.frame = frames.at(-1);
      return;
    }
    this.frames = [...frames];
    this.advance();
  }

  advance() {
    this.frame = this.frames.shift();
    if (!this.frames.length) {
      this.frames = null;
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = null;
      this.advance();
      this.render();
    }, this.frame.scene.duration);
  }

  get running() { return this.frames !== null; }

  clear() {
    clearTimeout(this.timer);
    this.timer = null;
    this.frames = null;
    this.frame = null;
  }

  settle() {
    this.show(this.frames?.at(-1) ?? this.frame);
  }
}
