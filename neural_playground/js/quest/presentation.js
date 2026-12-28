import { DOMAIN } from '../core/dataset.js';
import { getScale, signedFieldScale } from '../visualization/fields.js';
import { CompactNetworkView } from '../visualization/compact-network-view.js';

const number = new Intl.NumberFormat('ja-JP', { maximumSignificantDigits: 4 });
export const format = value => number.format(Object.is(value, -0) ? 0 : value);
export const element = (tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text ?? '' });

export function makeCard(name, graphic, description) {
  const button = element('button', 'quest-choice');
  button.type = 'button';
  button.setAttribute('aria-pressed', 'false');
  const check = element('span', 'quest-choice-mark', '✓');
  check.setAttribute('aria-hidden', 'true');
  button.append(element('strong', 'quest-choice-name', name), graphic, check);
  if (description) button.append(element('span', 'quest-choice-text', description));
  return button;
}

export function structureThumbnail(hiddenLayers, highlightHiddenLayer) {
  const box = element('span', 'quest-structure-thumbnail');
  box.setAttribute('aria-hidden', 'true');
  const preview = new CompactNetworkView(box, '');
  preview.update([2, ...hiddenLayers, 1], true);
  if (highlightHiddenLayer !== undefined) preview.highlightLayer(highlightHiddenLayer + 1);
  return box;
}

// 共通色尺度を作るため、各層の出力絶対値の上限を重みから見積もります。
export function fieldScales(network) {
  let bounds = [DOMAIN, DOMAIN];
  const hidden = network.getParameters().slice(0, -1).map(layer => {
    bounds = layer.map(({ weights, bias }) => Math.max(1, Math.abs(bias) +
      weights.reduce((total, weight, index) => total + Math.abs(weight) * bounds[index], 0)));
    return signedFieldScale(Math.max(...bounds));
  });
  return [getScale(network, 0, 1), ...hidden, getScale(network, network.sizes.length - 1, 1)];
}
