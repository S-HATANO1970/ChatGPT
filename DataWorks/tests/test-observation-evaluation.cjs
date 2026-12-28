const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');

async function test(){
  const w=new JSDOM('<aside><div class="split-check"></div></aside><main><div class="feature-head"><div class="target-settings"></div></div></main>',
    {runScripts:'outside-only'}).window;
  const d=w.document,q=s=>d.querySelector(s);
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const fills=[];
  const ctx={fillRect(...args){fills.push([this.fillStyle,...args]);}};
  w.HTMLCanvasElement.prototype.getContext=()=>ctx;
  for(const file of ['data-structure/view.js','observation/settings.js','observation/tiles.js','observation/evaluation.js']){
    w.eval(fs.readFileSync(path.join(__dirname,'../dist',file),'utf8'));
  }
  const state={target:'grade',task:'ordinal',predictors:['x']};
  const requests=[];
  let late;
  const holdout={values:[1,2,3,2,null],membership:[[0,1,0,0,-1]],n:4,
    warnings:['テストデータにない段階：1、3'],parts:[{repeat:1,fold:1,train:3,valid:1,mode:1,accuracy:0}]};
  const cv={...holdout,membership:[[1,2,2,1,-1]],warnings:[],parts:[1,2].map(fold=>({
    repeat:1,fold,train:2,valid:2,mode:2,accuracy:.5}))};
  const evaluation=w.ObservationEvaluation.mount(q('main'),q('aside'),state,{dataset_id:1},(action,payload)=>{
    assert.equal(action,'split_preview');
    requests.push(payload);
    if(payload.seed===10)return new Promise(resolve=>{late=resolve;});
    return payload.evaluation==='holdout'?holdout:cv;
  });
  function enter(name,value){
    const el=q('[name="'+name+'"]');
    if(el.type==='checkbox')el.checked=value;else el.value=value;
    el.dispatchEvent(new w.Event('input',{bubbles:true}));
  }
  evaluation.refresh();
  await wait(250);
  assert.equal(requests[0].seed,42);
  assert.match(q('aside').textContent,/テストデータにない段階/);
  assert.deepEqual(fills.map(f=>f[0]),['#2474c4','#e88220','#2474c4','#2474c4','#a8b1bf']);
  q('canvas').dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight'}));
  assert.match(q('.tile-info').textContent,/事例 2.*CSV 3.*テスト/);
  enter('stratified',false);
  enter('seed',10);
  await wait(250);
  assert.equal(requests[1].holdout_split,'plain');
  enter('seed',11);enter('seed',12);enter('evaluation','kfold');enter('folds',2);
  await wait(250);
  assert.equal(requests.length,2);
  late(holdout);await wait(10);
  assert.equal(requests[2].seed,12);
  assert.equal(requests[2].cv_split,'stratified');
  assert.match(q('.plan-legend').textContent,/累積検証割当 2\/4/);
  assert.match(q('aside').textContent,/正解率 50%/);
  q('[data-nav=next]').click();
  assert.match(q('.plan-legend').textContent,/累積検証割当 4\/4/);
  q('[data-nav=prev]').click();
  q('[data-nav=play]').click();
  assert.equal(q('[data-nav=play]').textContent,'停止');
  evaluation.stop();
  q('[data-nav=expand]').click();
  assert.ok(q('.plan-expanded'));
  q('.plan-nav select').value='class';q('.plan-nav select').dispatchEvent(new w.Event('change'));
  assert.match(q('.plan-legend').textContent,/クラスごと/);
  q('[data-nav=reset]').click();
  assert.equal(requests.length,3);
  enter('folds',1);
  assert.match(q('.plan-output').textContent,/指定範囲/);
  evaluation.close();
  const n=10000;
  const large={...holdout,values:Array(n).fill(1),n,membership:[Array.from({length:n},(_,i)=>i%5===0?1:0)],
    parts:[{train:8000,valid:2000,fold:1,repeat:1}]};
  const tiles=w.ObservationTiles.mount(q('.plan-output'),large,{label:'テスト',showPart(){}});
  assert.match(q('.plan-legend').textContent,/集約表示/);
  fills.length=0;
  q('[data-nav=expand]').click();
  assert.equal(fills.length,n);
  tiles.close();w.close();
  console.log('Observation controls, stale requests, CV, playback and 10,000 tiles OK');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
