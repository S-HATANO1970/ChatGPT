const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname, '..');

async function isolatedWorker() {
  const runtime = await require('pyodide').loadPyodide();
  const messages = [];
  const context = {
    self:{}, Blob, URL, Uint8Array, TextEncoder, TextDecoder, workerUrl:'http://localhost/worker.js',
    postMessage:m=>messages.push(m), loadPyodide:async()=>runtime,
    fetch:async url=>({
      ok:true,
      text:async()=>fs.readFileSync(path.join(root,url.pathname.slice(1)),'utf8'),
      arrayBuffer:async()=>Uint8Array.from(fs.readFileSync(path.join(root,url.pathname.slice(1)))).buffer
    })
  };
  const source=fs.readFileSync(path.join(root,'worker.js'),'utf8')
    .replaceAll('import.meta.url','workerUrl').replace("await import(CDN + 'pyodide.mjs')",'{loadPyodide:globalThis.loadPyodide}');
  vm.runInNewContext(source+'\nthis.run=execute;',context);
  let id=0;
  async function send(action,payload={}){
    await context.run({id:++id,action,payload});
    const reply=messages.find(m=>m.id===id);
    if(reply.error)throw Error(reply.detail);
    return reply.data;
  }
  await send('init');
  return {runtime,send,context};
}

(async()=>{
  const source=await isolatedWorker();
  const csv='x,group,y\n'+Array.from({length:90},(_,i)=>[i,i%2?'a':'b','ABC'[Math.floor(i/30)]].join(',')).join('\n');
  const data=await source.send('load',{filename:'sample.csv',content:new TextEncoder().encode(csv).buffer});
  await source.send('configure',{schema:data.variables.map(({name,type,use})=>({name,type,use}))});
  const values={x:'46.5',group:'a'};
  const files=[];
  for(const model of ['svm','boosting','logistic','forest','tree']){
    const result=await source.send('analyze',{method:'classification',model,target:'y',predictors:['x','group'],degrees:{x:3},n_estimators:10,seed:42,test_fraction:.2});
    const model_id=result.prediction_model.id;
    const expected=await source.send('predict',{model_id,values});
    const file=await source.send('save_model',{model_id});
    const text=await file.text();
    assert.match(text,/^\{\n  "format": "DataWorks"/);
    assert.ok(text.includes('テスト正解率'));
    assert.equal(JSON.parse(text).metadata.model,model);
    files.push({model,expected,content:await file.arrayBuffer()});
  }
  // Simulate the previous writer and the original browser's local key.
  const legacy=source.runtime.runPython("__import__('pickle').dumps(list(web_core._prediction_models.values())[-1],protocol=5)");
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const additionalData=new TextEncoder().encode('DataWorks-1-'+source.runtime.version);
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData},key,legacy.toJs());
  legacy.destroy();
  const oldFile=await new Blob([iv,encrypted]).arrayBuffer();
  source.context.crypto=crypto;
  source.context.testKey=key;
  vm.runInContext('legacyKey=async()=>testKey',source.context);
  const oldModel=await source.send('open_model',{filename:'model.dwmodel',content:oldFile});
  assert.equal(oldModel.legacy,true);
  const encrypt=async model_id=>(await source.send('save_model',{model_id,format:'encrypted'})).arrayBuffer();
  const trainedId=source.runtime.runPython("list(web_core._prediction_models)[-1]");
  const locked=await encrypt(trainedId);
  assert.notDeepEqual(new Uint8Array(locked,0,12),new Uint8Array(await encrypt(trainedId),0,12));
  const reopened=await source.send('open_model',{filename:'model.dwmodel',content:locked});
  assert.equal(reopened.legacy,true);
  assert.equal((await source.send('predict',{model_id:reopened.id,values})).prediction,files.at(-1).expected.prediction);
  const damagedCipher=locked.slice(0);
  new Uint8Array(damagedCipher)[20]^=1;
  await assert.rejects(source.send('open_model',{content:damagedCipher}),/暗号化/);
  const portable=await source.send('open_model',{content:files.at(-1).content});
  const relocked=await source.send('open_model',{content:await encrypt(portable.id)});
  assert.equal((await source.send('predict',{model_id:relocked.id,values})).prediction,files.at(-1).expected.prediction);
  const original=await source.send('open_model',{content:oldFile});
  const migrated=await source.send('save_model',{model_id:original.id,format:'portable'});
  files.push({model:'legacy migration',expected:files.at(-1).expected,content:await migrated.arrayBuffer()});
  const destination=await isolatedWorker();
  await assert.rejects(destination.send('open_model',{filename:'model.dwmodel',content:locked}),/暗号化/);
  await assert.rejects(destination.send('save_model',{model_id:trainedId,format:'encrypted'}),/暗号化/);
  await assert.rejects(destination.send('open_model',{content:oldFile}),/暗号化/);
  for(const {model,expected,content} of files){
    const restored=await destination.send('open_model',{filename:'model.json',content});
    assert.equal(restored.legacy,false);
    assert.ok(restored.training.tables.some(t=>t.title.includes('混同行列')));
    assert.ok(restored.details.some(t=>t.title.includes(model==='svm'?'SVM':model==='logistic'?'重み':'重要度')));
    const actual=await destination.send('predict',{model_id:restored.id,values});
    assert.equal(actual.prediction,expected.prediction);
    actual.probabilities.forEach(({probability},i)=>assert.ok(Math.abs(probability-expected.probabilities[i].probability)<1e-9,model));
    const predictCSV=text=>destination.send('predict_csv',{model_id:restored.id,content:new TextEncoder().encode(text).buffer});
    const batch=await predictCSV('\ufeffID,group,x,予測_y\r\n001,a,46.5,"元,値"\r\n002,b,,欠損\r\n003,c,2,未知\r\n004,b,-10,範囲外\r\n');
    assert.equal(batch.total,4);
    assert.equal(batch.evaluation,null);
    const right=expected.prediction,wrong=right==='A'?'C':'A';
    const scored=await predictCSV('x,y,group\n'+('46.5,'+right+',a\n').repeat(20)+
      '46.5,'+wrong+',a\n46.5,Z,a\n46.5,,a\n,missing,a\n');
    assert.equal(scored.evaluation.count,22);
    assert.equal(scored.evaluation.unknown,1);
    assert.equal(scored.evaluation.correct,20);
    assert.equal(scored.evaluation.metrics['正解率'],20/22);
    assert.ok(Math.abs(scored.evaluation.metrics['F1（macro）']-40/42/3)<1e-10);
    assert.equal(scored.preview[0][3],'正解');
    assert.ok(scored.csv.includes('46.5,'+wrong+',a,'+right+',不正解,'));
    assert.equal(scored.evaluation.matrix.at(-1)[1+'ABC'.indexOf(right)],1);
    const empty=await predictCSV('x,y,group\n46.5,,a\n');
    assert.equal(empty.evaluation.count,0);
    assert.equal(empty.preview[0][2],right);
    assert.equal(batch.failed,2);
    assert.equal(batch.warned,1);
    assert.equal(batch.preview[0][1],expected.prediction);
    expected.probabilities.forEach(({probability},i)=>assert.ok(Math.abs(batch.preview[0][i+2]-probability)<1e-9));
    assert.match(batch.csv,/^ID,group,x,予測_y,予測_y_2,予測確率_A,予測確率_B,予測確率_C,予測メモ\r\n001,a,46.5,"元,値",/);
    assert.match(batch.csv,/002,b,,欠損,,,,,予測不可/);
    assert.match(batch.csv,/004,b,-10,範囲外/);
    await assert.rejects(predictCSV('group\na\n'),/必要な列.*x/);
    await destination.send('close_model');
    console.log(model,'OK');
  }
  const damaged=files[0].content.slice(0,-4);
  await assert.rejects(destination.send('open_model',{content:damaged}),/破損/);
  console.log('Independent workers and damaged-file checks passed');
})().catch(e=>{console.error(e.message);process.exitCode=1});
