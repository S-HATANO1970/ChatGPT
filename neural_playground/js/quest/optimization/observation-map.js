import { element, format } from '../presentation.js';
import { DecisionMap, POINT_COLORS } from '../../visualization/decision-map.js';
import { sampleFields } from '../../visualization/fields.js';
import { classification } from './presets.js';

const labels = ['青クラス', '橙クラス'];
export const classLabel = label => labels[label];
export const percent = probability => format(probability * 100) + '%';

export class ObservationMap {
  constructor(canvas, points, onSelect) {
    this.canvas = canvas;
    this.points = points;
    this.onSelect = onSelect;
    this.map = new DecisionMap(canvas, { maxSide: 215 });
    canvas.addEventListener('pointermove', event => this.hover(this.hit(event)));
    canvas.addEventListener('pointerleave', () => this.hover(null));
    canvas.addEventListener('click', event => {
      const index = this.hit(event);
      if (index !== null) this.onSelect(index);
    });
    canvas.addEventListener('keydown', event => this.navigate(event));
  }

  update(network, probabilities) {
    this.map.update(sampleFields(network, 49, false), classification.threshold, 'regions');
    this.predictions = this.points.map((point, index) => ({
      ...point,
      matches: Number(probabilities[index] >= classification.threshold) === point.label,
    }));
  }

  draw(index) {
    this.selected = index;
    this.map.draw(this.predictions.map((point, i) => ({
      ...point, selected: i === this.selected, hovered: i === this.hovered,
    })), true);
  }

  hover(index) {
    if (this.hovered === index) return;
    this.hovered = index;
    this.canvas.classList.toggle('has-point', index !== null);
    this.draw(this.selected);
  }

  reset() {
    this.hovered = null;
    this.canvas.classList.remove('has-point');
  }

  hit(event) {
    if (!this.map.plot) return null;
    const rect = this.canvas.getBoundingClientRect();
    const x = (event.clientX - rect.left) * this.canvas.clientWidth / rect.width;
    const y = (event.clientY - rect.top) * this.canvas.clientHeight / rect.height;
    let closest = null;
    let distance = event.pointerType === 'touch' ? 16 : 10;
    for (const [i, point] of this.points.entries()) {
      const [px, py] = this.map.pointPosition(point);
      const separation = Math.hypot(x - px, y - py);
      if (separation >= distance) continue;
      distance = separation;
      closest = i;
    }
    return closest;
  }

  navigate(event) {
    const bearing = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key];
    if (!bearing || !this.map.plot) return;
    event.preventDefault();
    const [x, y] = this.map.pointPosition(this.points[this.selected]);
    const [dx, dy] = bearing;
    let nearest = Infinity;
    let selected = this.selected;
    this.points.forEach((point, i) => {
      const [px, py] = this.map.pointPosition(point);
      const along = (px - x) * dx + (py - y) * dy;
      if (along <= 0) return;
      const across = (py - y) * dx - (px - x) * dy;
      const distance = Math.hypot(along, 2 * across);
      if (distance >= nearest) return;
      nearest = distance;
      selected = i;
    });
    this.onSelect(selected);
  }
}

export class ProbabilityDisplay {
  constructor(root) {
    this.summary = element('p', 'optimization-c-verdict');
    this.loss = element('p', 'optimization-c-point-loss');
    this.rows = labels.map((label, index) => {
      const row = element('div', 'optimization-c-probability');
      const track = element('span', 'optimization-c-prob-track');
      const fill = element('span', 'optimization-c-prob-fill');
      const value = element('span', 'optimization-c-prob-number');
      fill.style.backgroundColor = POINT_COLORS[index];
      track.append(fill);
      track.setAttribute('aria-hidden', 'true');
      row.append(element('span', '', label), track, value);
      return { row, fill, value };
    });
    root.append(this.summary, ...this.rows.map(row => row.row), this.loss);
  }

  draw(point, probability, loss) {
    const correct = Number(probability >= classification.threshold) === point.label;
    this.summary.textContent = '正解：' + classLabel(point.label) + '　／　' + (correct ? '正しく分類' : '誤分類');
    this.summary.dataset.correct = String(correct);
    this.rows.forEach(({ fill, value }, index) => {
      const portion = index ? probability : 1 - probability;
      fill.style.transform = 'scaleX(' + portion + ')';
      value.textContent = percent(portion);
    });
    this.loss.textContent = 'このデータの損失　' + format(loss);
  }
}
