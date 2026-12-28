import { svgElement } from './svg-element.js';

const duration = 280;

// Animate a copy of the geometry so the model's connection styles stay intact.
export function forwardFlow(connections, edges) {
  if (!edges.length || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const wave = svgElement('g', { 'aria-hidden': 'true', 'pointer-events': 'none',
    fill: 'none', stroke: '#067d9c', 'stroke-width': 4, 'stroke-dasharray': '16 100', 'stroke-linecap': 'round' });
  connections.after(wave);
  const animations = edges.map(({ line, layerIndex }) => {
    const pulse = svgElement(line.localName, { pathLength: 100, opacity: 0 });
    const keys = line.localName === 'path' ? ['d'] : ['x1', 'x2', 'y1', 'y2'];
    for (const key of keys) pulse.setAttribute(key, line.getAttribute(key));
    wave.append(pulse);
    return pulse.animate([
      { opacity: 1, strokeDashoffset: '16' },
      { opacity: 1, strokeDashoffset: '-100' },
    ], { duration, delay: layerIndex * duration }).finished;
  });
  Promise.allSettled(animations).then(() => wave.remove());
  return wave;
}
