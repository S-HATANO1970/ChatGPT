import { TrainingLab } from '../training-lab.js';
import { element, makeCard } from '../presentation.js';
import { buildPresetExperiments, createPresetRun } from './experiment.js';
import { activationGraph, activationOptions, datasetThumbnail } from './figures.js';
import { presets } from './presets.js';

export class ActivationLab extends TrainingLab {
  constructor(root, openTransfer) {
    super(root, openTransfer, 'quest');
    const { entries, errors } = buildPresetExperiments(presets);
    const errorList = this.find('errors');
    errorList.hidden = errors.length === 0 && entries.length > 0;
    if (!entries.length) errors.push('表示できる実験プリセットがありません。');
    errorList.append(...errors.map(message => element('li', '', message)));
    this.find('apparatus').hidden = entries.length === 0;
    this.find('transfer').hidden = entries.length === 0;
    if (!entries.length) return;

    this.datasetCards = entries.map(entry => {
      const { preset, state } = entry;
      const card = makeCard(preset.name, datasetThumbnail(state.data.points));
      const option = { ...entry, card };
      card.addEventListener('click', () => this.selectPreset(option));
      return option;
    });
    this.find('datasets').append(...this.datasetCards.map(({ card }) => card));
    this.activationCards = activationOptions.map(([key, name, description]) => {
      const card = makeCard(name, activationGraph([key]), description);
      card.addEventListener('click', () => this.selectActivation(key));
      return { key, card };
    });
    this.find('activations').append(...this.activationCards.map(({ card }) => card));

    this.choiceCards = [...this.datasetCards, ...this.activationCards].map(({ card }) => card);
    this.selectPreset(this.datasetCards[0]);
    this.observe();
  }

  selectPreset(entry) {
    if (this.status === 'running' || entry === this.entry) return;
    this.entry = entry;
    const { preset, state } = entry;
    this.selection = { layer: 1, index: 0 };
    // 各分布の右下に近い実データを、数値を追う共通の観察点にします。
    const pointDistance = ({ x1, x2 }) => (x1 - 0.6) ** 2 + (x2 + 0.45) ** 2;
    this.probe = state.data.points.reduce((nearest, point) =>
      pointDistance(point) < pointDistance(nearest) ? point : nearest);
    for (const { card } of this.datasetCards) card.setAttribute('aria-pressed', card === entry.card);
    this.find('description').textContent = preset.description;
    this.layoutWidth = null;
    this.prepare(preset.activation);
  }

  selectActivation(key) {
    if (this.status !== 'running' && key !== this.key) this.prepare(key);
  }

  prepare(key = this.key) {
    this.key = key;
    for (const { key: name, card } of this.activationCards) card.setAttribute('aria-pressed', name === key);
    this.find('hint').textContent = this.entry.preset.hints?.[key] ??
      '境界の形と損失の推移を、別の活性化関数で学習した場合と見比べましょう。';
    super.prepare(createPresetRun(this.entry, key));
  }

}
