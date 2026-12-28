import assert from 'node:assert/strict';
import test from 'node:test';
import { featuresById } from '../js/core/input-features.js';
import { DecisionMap } from '../js/visualization/decision-map.js';
import { featureScale, sampleFeature } from '../js/visualization/fields.js';

test('an unselected feature can be sampled at the same coordinates as the decision map', () => {
  const feature = featuresById.get('x1_x2');
  const values = sampleFeature(feature, 3);
  assert.deepEqual([...values], [-1, 0, 1, -0, 0, 0, 1, -0, -1]);
  assert.strictEqual(sampleFeature(feature, 3), values);
  assert.equal(sampleFeature(feature).length, 97 ** 2);
});

test('switching the map background preserves point positions and restores the decision map', () => {
  const globals = { document: globalThis.document, window: globalThis.window };
  const drawCalls = [];
  const canvas = {
    clientWidth: 400,
    style: {},
    getContext() {
      return new Proxy({}, {
        get(_target, key) {
          return (...args) => {
            if (key === 'createImageData') return { data: new Uint8ClampedArray(args[0] * args[1] * 4) };
            if (key === 'drawImage' || key === 'arc') drawCalls.push([key, ...args]);
          };
        },
      });
    },
  };
  globalThis.document = { createElement: () => ({ ...canvas }) };
  globalThis.window = { devicePixelRatio: 1 };
  try {
    const map = new DecisionMap(canvas);
    map.update({ size: 3, fields: [[Float64Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1])]] }, 0.5, 'regions');
    const points = [{ x1: -0.3, x2: 0.1, label: 0, test: true, matches: false }];
    map.draw(points, true);
    const initial = drawCalls.splice(0);

    const feature = featuresById.get('x1_x2');
    map.setPreview(sampleFeature(feature, 5), 5, featureScale(feature));
    map.redraw();
    const preview = drawCalls.splice(0);
    assert.strictEqual(preview[0][1], map.previewBackground);
    assert.deepEqual(preview.slice(1), initial.slice(1));

    map.setPreview(null);
    map.redraw();
    assert.deepEqual(drawCalls, initial);
  } finally {
    Object.assign(globalThis, globals);
  }
});
