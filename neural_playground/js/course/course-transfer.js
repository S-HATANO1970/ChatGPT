import { DEFAULT_DISPLAY, makeSnapshot } from '../core/comparison-files.js';
import { experimentDocument } from '../core/experiment-state.js';

export function singleCourseTransfer(state, trainer) {
  return {
    mode: 'single',
    source: structuredClone(experimentDocument(state, trainer)),
    description: trainer
      ? '学習開始前の状態、現在のモデル、学習履歴を引き継ぎます。'
      : '現在の重みとバイアスを開始値にして、新しい実験を開きます。',
  };
}

export function comparisonCourseTransfer(comparison, { stopEpoch, title, points = 'all' }) {
  return {
    mode: 'comparison',
    source: JSON.stringify(makeSnapshot(comparison, {
      memo: { title }, display: { ...DEFAULT_DISPLAY, background: 'regions', points, mistakes: true },
      stopEpoch, report: null, policy: null,
    })),
    description: '共通データ、両モデルの開始時と現在の状態、学習履歴を引き継ぎます。',
  };
}
