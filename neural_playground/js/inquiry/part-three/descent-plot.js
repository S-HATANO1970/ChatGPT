const COLORS = ['#235eaa', '#a64525'];
export const numberText = value => Math.abs(value) >= 10000 || (value !== 0 && Math.abs(value) < 0.0001)
  ? value.toExponential(2) : String(Number(value.toFixed(4)));

export function drawDescent(canvas, surface, history, rate, index, tangent) {
  const width = canvas.clientWidth;
  if (width < 100) return;
  const height = 245;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpr, dpr);
  const [min, max] = surface.xRange;
  const left = 45, top = 13, right = width - 17, bottom = height - 42;
  const x = weight => left + (right - left) * (weight - min) / (max - min);
  const y = loss => bottom - (bottom - top) * loss / surface.yMaximum;
  const inside = (weight, loss) => weight >= min && weight <= max && loss >= 0 && loss <= surface.yMaximum;

  ctx.font = '12px sans-serif';
  ctx.fillStyle = '#554e68';
  ctx.strokeStyle = '#e6e0ef';
  ctx.textAlign = 'right';
  for (let index = 0; index <= 4; index++) {
    const loss = surface.yMaximum * index / 4;
    ctx.beginPath(); ctx.moveTo(left, y(loss)); ctx.lineTo(right, y(loss)); ctx.stroke();
    ctx.fillText(numberText(loss), left - 5, y(loss) + 4);
  }
  ctx.textAlign = 'center';
  for (let index = 0; index <= 4; index++) {
    const weight = min + (max - min) * index / 4;
    ctx.fillText(numberText(weight), x(weight), bottom + 15);
  }
  ctx.fillText('重み w', (left + right) / 2, height - 7);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left - 1, top - 1, right - left + 2, bottom - top + 2);
  ctx.clip();
  ctx.strokeStyle = '#695c7c';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  for (let index = 0; index <= 180; index++) {
    const weight = min + (max - min) * index / 180;
    if (index) ctx.lineTo(x(weight), y(surface.loss(weight)));
    else ctx.moveTo(x(weight), y(surface.loss(weight)));
  }
  ctx.stroke();

  const color = COLORS[index];
  const current = history.at(-1);
  const currentLoss = surface.loss(current);
  ctx.lineWidth = 1.3;
  ctx.strokeStyle = color;
  if (tangent && inside(current, currentLoss)) {
    const gradient = surface.gradient(current);
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x(min), y(currentLoss + (min - current) * gradient));
    ctx.lineTo(x(max), y(currentLoss + (max - current) * gradient));
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.fillStyle = color;
  history.forEach((weight, index) => {
    const loss = surface.loss(weight);
    if (!inside(weight, loss)) return;
    ctx.globalAlpha = index === history.length - 1 ? 1 : 0.44;
    ctx.beginPath(); ctx.arc(x(weight), y(loss), index === history.length - 1 ? 5 : 2.5, 0, 2 * Math.PI); ctx.fill();
  });
  ctx.globalAlpha = 1;
  if (tangent && inside(current, currentLoss)) {
    const next = current - rate * surface.gradient(current);
    if (Math.abs(next - current) > 1e-7) {
      const from = x(current), to = x(next), level = y(currentLoss) - 10;
      ctx.beginPath(); ctx.moveTo(from, level); ctx.lineTo(to, level); ctx.stroke();
      if (next >= min && next <= max) {
        const backwards = Math.sign(to - from) * 6;
        ctx.beginPath(); ctx.moveTo(to - backwards, level - 4);
        ctx.lineTo(to, level); ctx.lineTo(to - backwards, level + 4); ctx.stroke();
      }
    }
  }
  ctx.restore();
}
