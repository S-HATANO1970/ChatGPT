import { DOMAIN } from '../core/dataset.js';
import { paintField, PROBABILITY_COLORS, traceBoundary } from './fields.js';

export const POINT_COLORS = ['#235eaa', '#be5425'];

export class DecisionMap {
  constructor(canvas, { maxSide = 470 } = {}) {
    this.canvas = canvas;
    this.domain = DOMAIN;
    this.background = document.createElement('canvas');
    this.maxSide = maxSide;
  }

  update(fields, threshold, mode) {
    const { size, domain = DOMAIN } = fields;
    this.domain = domain;
    this.dataDomain = fields.dataDomain ?? 1;
    this.values = fields.fields.at(-1)[0];
    this.size = size;
    this.threshold = threshold;
    this.showBoundary = mode !== 'data';
    this.showBackground = mode !== 'boundary' && mode !== 'data';
    this.smoothBackground = mode === 'probability';
    if (this.showBackground) {
      paintField(this.background, this.values, size, { min: 0, max: 1, colors: PROBABILITY_COLORS }, {
        threshold: mode === 'regions' ? threshold : undefined,
      });
    }
  }

  updateDisagreement(values, size, domain = DOMAIN) {
    this.domain = domain;
    this.values = values;
    this.size = size;
    this.showBoundary = false;
    this.showBackground = true;
    this.smoothBackground = false;
    paintField(this.background, values, size, {
      min: 0, max: 1, colors: [[245, 244, 248], [211, 225, 222], [91, 173, 157]],
    });
  }

  setPreview(values, size, scale) {
    if (!values) {
      this.preview = null;
      return;
    }
    if (this.preview?.values === values && this.preview.scale.min === scale.min &&
        this.preview.scale.max === scale.max && this.preview.scale.colors === scale.colors) return;
    this.previewBackground ??= document.createElement('canvas');
    paintField(this.previewBackground, values, size, scale);
    this.preview = { values, size, scale };
  }

  redraw() {
    if (this.lastDraw) this.draw(...this.lastDraw);
  }

  pointPosition({ x1, x2 }) {
    const { offset, top, side } = this.plot;
    return [offset + ((x1 / this.domain + 1) / 2) * side, top + ((1 - x2 / this.domain) / 2) * side];
  }

  draw(points, highlightMistakes, probe) {
    this.lastDraw = [points, highlightMistakes, probe];
    const canvas = this.canvas;
    const width = canvas.clientWidth;
    if (width < 72 || !this.values) return;
    const left = 44;
    const top = 12;
    const side = Math.min(width - left - 12, this.maxSide);
    const offset = left + Math.max(0, (width - left - 12 - side) / 2);
    const height = top + side + 39;
    this.plot = { offset, top, side };
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * pixelRatio);
    canvas.height = Math.round(height * pixelRatio);
    canvas.style.height = height + 'px';
    const context = canvas.getContext('2d');
    context.scale(pixelRatio, pixelRatio);

    context.save();
    context.beginPath();
    context.rect(offset, top, side, side);
    context.clip();
    // Center the first and last raster samples on the corresponding grid coordinates.
    const interval = side / ((this.preview?.size ?? this.size) - 1);
    context.imageSmoothingEnabled = Boolean(this.preview) || this.smoothBackground;
    if (this.preview || this.showBackground) {
      context.drawImage(this.preview ? this.previewBackground : this.background,
        offset - interval / 2, top - interval / 2, side + interval, side + interval);
    }
    context.strokeStyle = '#57486928';
    context.lineWidth = 1;
    context.beginPath();
    for (const fraction of [0.25, 0.5, 0.75]) {
      const gridOffset = fraction * side;
      context.moveTo(offset + gridOffset, top);
      context.lineTo(offset + gridOffset, top + side);
      context.moveTo(offset, top + gridOffset);
      context.lineTo(offset + side, top + gridOffset);
    }
    context.stroke();

    if (this.showBoundary && !this.preview) {
      context.beginPath();
      traceBoundary(context, this.values, this.size, this.threshold, offset, top, side);
      context.strokeStyle = '#ffffff';
      context.lineWidth = 3;
      context.stroke();
      context.strokeStyle = '#594b6c';
      context.lineWidth = 1.25;
      context.stroke();
    }
    const pointScale = Math.max(0.45, Math.sqrt(this.dataDomain / this.domain));
    for (const point of points) {
      const [x, y] = this.pointPosition(point);
      const color = POINT_COLORS[point.label];
      const emphasized = highlightMistakes && !point.matches;
      context.beginPath();
      context.arc(x, y, (point.test ? 3.7 : 3.25) * pointScale, 0, 2 * Math.PI);
      context.fillStyle = point.test ? '#fff' : color;
      context.strokeStyle = point.test ? color : '#fff';
      context.lineWidth = (point.test ? 1.45 : 0.8) * pointScale;
      context.fill();
      context.stroke();
      if (point.marked) {
        context.strokeStyle = '#352a43';
        context.lineWidth = 1.3;
        context.strokeRect(x - 5, y - 5, 10, 10);
      }
      if (emphasized) {
        context.beginPath();
        context.arc(x, y, 5.6 * pointScale, 0, 2 * Math.PI);
        context.strokeStyle = '#352a43';
        context.lineWidth = 1.5;
        context.stroke();
      }
    }
    // Draw interactive rings above nearby data and mistake markers.
    for (const point of points) {
      if (!point.selected && !point.hovered) continue;
      const [x, y] = this.pointPosition(point);
      context.beginPath();
      context.arc(x, y, point.selected ? 8.7 : 7.1, 0, 2 * Math.PI);
      context.strokeStyle = '#fff';
      context.lineWidth = 3.5;
      context.stroke();
      context.strokeStyle = '#3b2457';
      context.lineWidth = point.selected ? 2 : 1;
      context.stroke();
    }
    if (probe) {
      const [x, y] = this.pointPosition({ x1: probe[0], x2: probe[1] });
      context.strokeStyle = '#fff';
      context.lineWidth = 4;
      context.strokeRect(x - 6, y - 6, 12, 12);
      context.strokeStyle = '#352a43';
      context.lineWidth = 2;
      context.strokeRect(x - 6, y - 6, 12, 12);
    }
    context.restore();

    context.strokeStyle = '#a79db6';
    context.lineWidth = 1;
    context.strokeRect(offset, top, side, side);
    context.fillStyle = '#625c75';
    context.font = '11px "Segoe UI", sans-serif';
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    for (let index = 0; index <= 4; index++) {
      const label = String((index - 2) * this.domain / 2).replace('-', '−');
      context.fillText(label, offset + index * side / 4, top + side + 12);
      context.textAlign = 'right';
      context.fillText(label, offset - 6, top + (4 - index) * side / 4);
      context.textAlign = 'center';
    }
    context.font = 'bold 12px "Segoe UI", sans-serif';
    context.fillText('x1', offset + side / 2, height - 9);
    context.save();
    context.translate(offset - 34, top + side / 2);
    context.rotate(-Math.PI / 2);
    context.fillText('x2', 0, 0);
    context.restore();
  }
}
