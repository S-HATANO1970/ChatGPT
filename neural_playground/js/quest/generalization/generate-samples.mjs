// Run with Node after changing the lesson presets. No evaluation scores are serialized.
import { writeFileSync } from 'node:fs';
import { Model } from '../training/run.js';
import { datasets } from './model.js';
import { checkpoints, defaults } from './presets.js';

const { train } = datasets('select')[0];
const model = new Model(defaults, { train, points: train, test: [] }, 'D');
const samples = checkpoints.map(updates => {
  while (model.updates < updates && !model.done) model.step();
  if (model.updates !== updates) throw new Error('Invalid checkpoint');
  return { updates, config: defaults, parameters: model.network.getParameters() };
});
writeFileSync(new URL('./samples.js', import.meta.url),
  '// Generated with generate-samples.mjs\nexport const samples = ' + JSON.stringify(samples,null,2) + ';\n');
