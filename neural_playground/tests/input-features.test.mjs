import test from 'node:test';
import assert from 'node:assert/strict';
import { featureDefinitions } from '../js/core/input-features.js';
import { createExperiment, DEFAULT_CONDITIONS, experimentDocument, readExperimentDocument } from '../js/core/experiment-state.js';
import { batchGradients, Trainer } from '../js/core/trainer.js';
import { evaluateModel } from '../js/core/metrics.js';
import { sampleFields } from '../js/visualization/fields.js';
import { modelSummary } from '../js/core/comparison.js';

const ids = featureDefinitions.map(feature => feature.id);
function stateFor(inputFeatures, hiddenLayers, pattern = 'xor', activation = 'Tanh') {
  return createExperiment({
    dataset: { ...DEFAULT_CONDITIONS.dataset, pattern, noise: .015 },
    model: { inputFeatures, hiddenLayers, activation },
    training: { learningRate: .3, batchSize: 16, shuffleSeed: 2718, speed: 40 },
  });
}
const flat = layers => layers.flatMap(layer => layer.flatMap(({weights, bias}) => [...weights,bias]));
for (const [count, layers] of [[1,[]],[2,[]],[7,[]],[1,[4]],[3,[4,2]],[7,[4,4,4]]]) {
  test('feature input ' + count + ', hidden ' + JSON.stringify(layers), () => {
    const features = count === 1 ? ['x1_x2'] : ids.slice(0,count);
    const state = stateFor(features,layers);
    const network = state.network;
    const batch = state.data.train.slice(0,5);
    const subset = { ...state, data: { points: batch, train: batch, test: [] } };
    const gradient = batchGradients(network,batch);
    assert.equal(modelSummary(network).parameters, flat(gradient).length);
    assert.deepEqual(Array.from(network.forward(.35,-.72)[0]),
      features.map(id => featureDefinitions.find(feature => feature.id === id).transform(.35,-.72)));
    const epsilon=1e-5;
    network.getParameters().forEach((layer,l)=>layer.forEach(({weights,bias},n)=>{
      [...weights,bias].forEach((value,i)=>{
        const input=i===weights.length?null:i;
        network.setParameter(l+1,n,input,value+epsilon); const plus=evaluateModel(subset).train.loss;
        network.setParameter(l+1,n,input,value-epsilon); const minus=evaluateModel(subset).train.loss;
        network.setParameter(l+1,n,input,value);
        assert.ok(Math.abs((plus-minus)/(2*epsilon)-(input===null?gradient[l][n].bias:gradient[l][n].weights[input])) < 1e-8);
      });
    }));
    const trainer=new Trainer(state);
    const initial=network.getParameters();
    while(trainer.epochs<2) trainer.step();
    assert.notDeepEqual(network.getParameters(),initial);
    const restored=readExperimentDocument(experimentDocument(state,trainer));
    assert.deepEqual(restored.network.inputFeatures,features);
    assert.deepEqual(restored.network.getParameters(),network.getParameters());
    assert.deepEqual(new Trainer(restored, restored.checkpoint).initialState().network.getParameters(),initial);
    const fields=sampleFields(network,9).fields;
    assert.deepEqual(fields.map(layer=>layer.map(values=>values[8])),network.forward(1,1).map(layer=>Array.from(layer)));
  });
}

test('old documents default to x1 and x2, invalid or repeated IDs fail',()=>{
  const state=stateFor(['x1','x2'],[2]);
  const snapshot=experimentDocument(state);
  delete snapshot.model.inputFeatures;
  const restored=readExperimentDocument(snapshot);
  assert.deepEqual(restored.network.inputFeatures,['x1','x2']);
  assert.deepEqual(restored.network.getParameters(),state.network.getParameters());
  for(const invalid of [[],['x1','x1'],['unknown'],null]) assert.throws(()=>stateFor(invalid,[]), /inputFeatures/);
});

test('educational examples distinguish features and activation constraints',()=>{
  const scenarios=[
    ['linear',['x1','x2'],[],'Tanh',true],
    ['xor',['x1','x2'],[],'Tanh',false],
    ['xor',['x1_x2'],[],'Tanh',true],
    ['circles',['x1','x2'],[],'Tanh',false],
    ['circles',['x1_squared','x2_squared'],[],'Tanh',true],
    ['xor',['x1','x2'],[4,4],'Linear',false],
    ['xor',['x1','x2'],[4,4],'Tanh',true],
  ];
  for(const [pattern,features,layers,activation,success] of scenarios){
    const state=stateFor(features,layers,pattern,activation);
    const trainer=new Trainer(state);
    while(trainer.epochs<220)trainer.step();
    const {train,test}=evaluateModel(state);
    const correct=train.correct+test.correct;
    console.log(pattern,features.join('+'),JSON.stringify(layers),activation,correct+'/200');
    assert.ok(success ? correct>=195 : correct<180);
  }
});
