import { featureScale, getScale, sampleFeature } from './fields.js';

const number = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 4 });

export class FieldPreview {
  constructor(map, heading) {
    this.map = map;
    this.heading = heading;
  }

  get active() { return Boolean(this.target); }

  bind(trigger, target, highlight = trigger, focus = trigger) {
    trigger.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch') this.show(target, highlight, 'pointer');
    });
    trigger.addEventListener('pointerleave', () => {
      if (this.target === target && this.source === 'pointer') this.clear();
    });
    focus.addEventListener('focus', () => {
      if (focus.matches(':focus-visible')) this.show(target, highlight, 'focus');
    });
    focus.addEventListener('blur', () => {
      if (this.target === target && this.source === 'focus') this.clear();
    });
  }

  update(network, samples, scales) {
    this.frame = { network, samples, scales };
    if (this.active) this.renderField();
  }

  show(target, highlight, source) {
    if (!this.frame || this.target === target && this.source === source) return;
    if (!this.active) {
      this.normalHeading = this.heading.textContent;
      this.normalLabel = this.map.canvas.getAttribute('aria-label');
    }
    this.highlight?.classList.remove('field-preview-target');
    this.target = target;
    this.source = source;
    this.highlight = highlight;
    highlight.classList.add('field-preview-target');
    const { network } = this.frame;
    const { feature, layer, index } = target;
    const output = layer === network.sizes.length - 1;
    const input = feature ?? (layer === 0 ? network.features[index] : null);
    const title = input ? '入力特徴量 ' + input.label + ' の出力' : output ? '出力ニューロンの出力' :
      '第' + layer + '隠れ層 H' + (index + 1) + ' の出力';
    this.createLegend();
    this.legend.hidden = false;
    this.panel.classList.add('field-preview-active');
    this.heading.replaceChildren(title + ' ', this.badge);
    this.map.canvas.setAttribute('aria-label', title + 'とデータ点。座標軸は x₁、x₂。');
    this.legendLabel.textContent = output ? 'クラス 1 の予測確率' : 'ユニットの出力値';
    this.renderField();
    this.map.redraw();
  }

  renderField() {
    const { network, samples, scales } = this.frame;
    const { feature, layer, index } = this.target;
    const values = feature ? sampleFeature(feature, samples.size, samples.domain) : samples.fields[layer]?.[index];
    if (!values) {
      this.clear();
      return;
    }
    const scale = feature ? featureScale(feature, samples.domain) : scales?.[layer] ?? getScale(network, layer, samples.maximum, index, samples.domain);
    this.map.setPreview(values, samples.size, scale);
    const { min, max, colors } = scale;
    if (this.legendScale?.min === min && this.legendScale.max === max && this.legendScale.colors === colors) return;
    this.legendScale = scale;
    this.gradient.style.background = 'linear-gradient(90deg, ' + colors.map(color => 'rgb(' + color.join(', ') + ')').join(', ') + ')';
    [min, (min + max) / 2, max].forEach((value, i) => { this.ticks[i].textContent = number.format(value); });
  }

  createLegend() {
    if (this.legend) return;
    this.panel = this.map.canvas.closest('.panel');
    this.badge = document.createElement('span');
    this.badge.className = 'tag field-preview-badge';
    this.badge.textContent = 'プレビュー中';
    this.legend = document.createElement('div');
    this.legend.className = 'field-preview-legend probability-legend';
    this.legendLabel = document.createElement('span');
    const scale = document.createElement('div');
    scale.className = 'scale';
    this.gradient = document.createElement('div');
    this.gradient.className = 'scale-gradient';
    const ticks = document.createElement('div');
    ticks.className = 'scale-labels';
    this.ticks = Array.from({ length: 3 }, () => document.createElement('span'));
    ticks.append(...this.ticks);
    scale.append(this.gradient, ticks);
    this.legend.append(this.legendLabel, scale);
    this.map.canvas.after(this.legend);
  }

  clear() {
    if (!this.active) return;
    this.highlight.classList.remove('field-preview-target');
    this.target = this.highlight = this.source = null;
    this.heading.textContent = this.normalHeading;
    this.legend.hidden = true;
    this.panel.classList.remove('field-preview-active');
    this.map.canvas.setAttribute('aria-label', this.normalLabel);
    this.map.setPreview(null);
    this.map.redraw();
  }
}
