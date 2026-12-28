// Exercise the real worker's request/cleanup code against an actual Pyodide.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.join(__dirname,'..','dist');

module.exports=async function testWorker(){
  const runtime=await require('pyodide').loadPyodide();
  const messages=[];
  let fontFetches=0;
  let omitOlsSource=true;
  const context={loadPyodideForTest:async()=>runtime,self:{},URL,Uint8Array,workerUrl:'http://localhost:8000/worker.js?v=test',postMessage:m=>messages.push(m),fetch:async url=>{
    if(url.pathname.startsWith('/python/')){
      assert.equal(url.searchParams.get('v'),'test');
      if(omitOlsSource&&url.pathname==='/python/stats_program/statistics/ols_analyzer.py')return {ok:false,status:404};
      return {ok:true,text:async()=>fs.readFileSync(path.join(root,url.pathname.slice(1)),'utf8')};
    }
    assert.match(String(url),/\/assets\/fonts\/NotoSansJP-Regular.otf$/);
    fontFetches++;
    const bytes=fs.readFileSync(path.join(root,'assets','fonts','NotoSansJP-Regular.otf'));
    return {ok:true,arrayBuffer:async()=>bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)};
  }};
  // Substitute only the browser URL and CDN loader. Keep the real source loading and initialization.
  const source=fs.readFileSync(path.join(root,'worker.js'),'utf8').replaceAll('import.meta.url','workerUrl')
    .replace("await import(CDN + 'pyodide.mjs')",'{loadPyodide:loadPyodideForTest}');
  vm.runInNewContext(source+'\nthis.testExecute=execute;this.testDrain=()=>queue;',context);
  let nextId=0;
  async function send(action,payload){
    const id=++nextId;
    await context.testExecute({id,action,payload});
    const replies=messages.filter(m=>m.id===id);
    assert.equal(replies.length,1,`${action} must send exactly one terminal response`);
    for(const name of ['_csv_bytes','_csv_name','_request_action','_request_payload','_package_check']){
      assert.equal(runtime.globals.has(name),false,`temporary variable leaked: ${name}`);
    }
    return replies[0];
  }
  const incomplete=await send('init',{});
  assert.match(incomplete.error,/Pythonソースの取得に失敗しました：python\/stats_program\/statistics\/ols_analyzer\.py \(HTTP 404\)/);
  omitOlsSource=false;
  const initialized=await send('init',{});
  assert.equal(initialized.data.limits.max_results,3);
  const content=new TextEncoder().encode('id,x\r\n001,1\r\n002,NA\r\n003,4\r\n').buffer;
  const projectData=await send('load',{filename:'調査.csv',content});
  const profileRequest={dataset_id:projectData.data.dataset_id};
  const profiles=await send('target_profiles',profileRequest);
  assert.ok(profiles.data,profiles.detail);
  const numeric=profiles.data[1];
  assert.equal(numeric.n,2);
  assert.equal(numeric.missing,1);
  assert.equal(numeric.rmse,1.5);
  assert.equal(numeric.mae,1.5);
  assert.equal(numeric.bins.join(','),'1,0,0,1');
  const transformed=await send('transform',{name:'x',method:'ln'});
  const variables=transformed.data.variables.map(({name,type,use,isIdentifier})=>({name,type,use,isIdentifier}));
  Object.assign(variables[0],{type:'category',use:false,isIdentifier:true});
  variables[1].type='ordinal';
  for(const confirmed of [false,true]){
    if(confirmed)assert.ok((await send('configure',{schema:variables})).data);
    if(confirmed){
      const summaries=(await send('target_profiles',profileRequest)).data;
      assert.equal(summaries[0].levels[0][0],'001');
      assert.equal(JSON.stringify(summaries[1].levels),'[[1,1],[4,1]]');
      assert.equal(summaries[2].n,2);
    }
    const metadata={variables,confirmed,labels:{x_ln:'対数'},transforms:[{name:'x',method:'ln',target:'x_ln'}]};
    const packed=await send('save_project',{content,metadata});
    assert.ok(packed.data,packed.detail);
    const restored=await send('open_project',{content:packed.data});
    assert.ok(restored.data,restored.detail);
    assert.deepEqual(new Uint8Array(restored.data.source),new Uint8Array(content));
    assert.equal(restored.data.metadata.labels.x_ln,'対数');
    assert.equal(restored.data.metadata.confirmed,confirmed);
    assert.equal(restored.data.transforms[0].values[1],null);
    assert.equal(restored.data.data.preview[1][2],null);
    assert.equal(restored.data.data.preview[2][2],Math.log(4));
    if(confirmed)assert.equal(restored.data.data.variables[1].type,'ordinal');
    await send('close_dataset',{dataset_id:restored.data.data.dataset_id});
    const mismatch=await send('save_project',{content:new TextEncoder().encode('other,x\n1,1\n2,NA\n3,4\n').buffer,metadata});
    assert.match((await send('open_project',{content:mismatch.data})).error,/変数設定/);
    assert.equal((await send('summary',{})).data.dataset_id,projectData.data.dataset_id);
  }
  assert.match((await send('open_project',{content})).error,/DataWorks/);
  await send('close_dataset',{dataset_id:projectData.data.dataset_id});
  const edgeCSV='blank,fixed,rare,amount\n'+Array.from({length:10},(_,i)=>
    ['NA',3,i===9?'B':'A',i===9?100:i].join(',')).join('\n');
  const edgeData=await send('load',{filename:'edge.csv',content:new TextEncoder().encode(edgeCSV).buffer});
  const edgeId=edgeData.data.dataset_id;
  assert.ok((await send('target_profiles',profileRequest)).error);
  const edge=(await send('target_profiles',{dataset_id:edgeId})).data;
  assert.equal(edge[0].n,0);
  assert.equal(edge[1].bins.join(','),'10');
  assert.equal(edge[1].rmse,0);
  assert.equal(edge[2].levels[1][1],1);
  assert.equal(edge[3].outliers,1);
  assert.equal(edge[3].whiskers.join(','),'0,8');
  assert.ok((await send('configure',{schema:edgeData.data.variables.map(({name,type})=>({
    name,type,use:true,isIdentifier:false
  }))})).data);
  const pairs=await send('feature_profiles',{dataset_id:edgeId,target:'amount'});
  assert.ok(pairs.data,pairs.detail);
  assert.equal(pairs.data.blank.excluded.length,10);
  assert.equal(pairs.data.fixed.common,10);
  assert.equal(pairs.data.fixed.agreement,.1);
  assert.ok(!Object.hasOwn(pairs.data,'amount'));
  await send('close_dataset',{dataset_id:edgeId});
  // Run ordinal logit first so other methods cannot preload statsmodels.
  const ordinalCSV='rating,stage,z,group\n'+Array.from({length:150},(_,i)=>
    [1+(i*7+Math.floor(i/11))%5,1+i%3,10+Math.sin(i),i%2?'A':'B'].join(',')).join('\n');
  const ordinalData=await send('load',{filename:'ordered.csv',content:new TextEncoder().encode(ordinalCSV).buffer});
  const ordSchema=ordinalData.data.variables.map(({name,type,use},i)=>({name,type:i<2?'ordinal':type,use}));
  const ordConfig=await send('configure',{schema:ordSchema});
  assert.equal(ordConfig.error,undefined,ordConfig.detail);
  const sem=await send('analyze',{method:'sem',predictors:['rating','stage','z'],
    assignments:['','',''],paths:[['rating','stage','~',''],['stage','z','~','']]});
  assert.equal(sem.error,undefined,sem.detail);
  assert.equal(sem.data.tables[0].rows[0][0],'DWLS');
  assert.equal(sem.data.tables.find(t=>t.title==='順序尺度の閾値').rows.length,6);
  assert.ok(sem.data.graphs[0].png);
  const ordered=await send('analyze',{method:'ordinal_logit',target:'rating',predictors:['stage','z','group'],ordinal_modes:{stage:'cumulative'}});
  assert.equal(ordered.error,undefined,ordered.detail);
  assert.deepEqual(Array.from(ordered.data.ordinal_levels.stage),[1,2,3]);
  const prob=await send('predict',{model_id:ordered.data.prediction_model.id,values:{stage:'2',z:'10',group:'A'}});
  assert.equal(prob.error,undefined,prob.detail);
  assert.equal(prob.data.probabilities.length,5);
  assert.ok(Math.abs(prob.data.probabilities.reduce((sum,p)=>sum+p.probability,0)-1)<1e-10);
  const requestedPackages=[];
  const loadPackages=runtime.loadPackage.bind(runtime);
  runtime.loadPackage=(packages,...args)=>{requestedPackages.push(...packages);return loadPackages(packages,...args);};
  const ca=await send('analyze',{method:'ca',target:'rating',predictors:['stage']});
  assert.equal(ca.error,undefined,ca.detail);
  assert.equal(ca.data.tables[1].title,'行カテゴリ｜stage');
  assert.equal(ca.data.tables[2].title,'列カテゴリ｜rating');
  const contingency=await send('analyze',{method:'contingency',target:'rating',predictors:['stage'],
    models:['independence','linear_by_linear','rc1','saturated'],residual_adjustment:'holm'});
  runtime.loadPackage=loadPackages;
  assert.ok(requestedPackages.includes('statsmodels'));
  assert.equal(contingency.error,undefined,contingency.detail);
  assert.equal(contingency.data.tables[0].rows.length,4);
  assert.ok(contingency.data.graphs.some(g=>g.title.includes('Axis 1 scores')));
  assert.ok(contingency.data.tables.some(t=>t.title.includes('Holm')));
  const layers=await send('analyze',{method:'contingency',target:'rating',predictors:['stage','group'],
    models:['[AC][BC]','[AB][AC][BC]','[ABC]']});
  assert.equal(layers.error,undefined,layers.detail);
  assert.equal(layers.data.tables.find(t=>t.title==='観測度数').columns.length,7);
  const exportedLayer=await send('export',{table_id:layers.data.tables.find(t=>t.title==='観測度数').id});
  assert.match(exportedLayer.data.csv,/^group,stage,/);
  assert.ok(contingency.data.tables[0].highlight_cells.some(row=>row.includes(true)));
  const detailed=await send('analyze',{method:'contingency',target:'rating',predictors:['stage'],
    models:['linear_by_linear'],score_mode:'custom',row_scores:'1,2,4',column_scores:'1,3,4,7,10',graph_model:'linear_by_linear'});
  assert.equal(detailed.error,undefined,detailed.detail);
  assert.equal(detailed.data.graphs.length,7);
  assert.ok(detailed.data.graphs.some(g=>g.title.includes('Mosaic')));
  const ordML=await send('analyze',{method:'classification',target:'rating',predictors:['stage','z','group'],model:'tree',ml_modes:{stage:'rank'}});
  assert.equal(ordML.error,undefined,ordML.detail);
  assert.equal(ordML.data.graphs.length,2);
  const newML=await send('predict',{model_id:ordML.data.prediction_model.id,values:{stage:'3',z:'10',group:'A'}});
  assert.equal(newML.error,undefined,newML.detail);
  assert.equal(newML.data.probabilities.length,5);
  const cv=await send('analyze',{method:'classification',target:'rating',predictors:['stage','z','group'],
    model:'tree',ml_modes:{stage:'rank'},evaluation:'repeated',folds:5,repeats:10,seed:42});
  assert.equal(cv.error,undefined,cv.detail);
  assert.equal(cv.data.cv_count,50);
  assert.equal(cv.data.graphs.length,5);
  assert.equal(cv.data.tables[1].rows.length,50);
  const refitted=await send('predict',{model_id:cv.data.prediction_model.id,values:{stage:'3',z:'10',group:'A'}});
  assert.equal(refitted.error,undefined,refitted.detail);
  assert.equal(refitted.data.probabilities.length,5);
  const reliability=await send('analyze',{method:'reliability',predictors:['stage','rating'],matrix_method:'polychoric',agreement:true});
  assert.equal(reliability.error,undefined,reliability.detail);
  assert.equal(reliability.data.tables.at(-1).title,'評価者間一致度');
  const mixed=await send('analyze',{method:'cluster',predictors:['stage','z','group'],clusters:3,cluster_method:'hierarchical'});
  assert.equal(mixed.error,undefined,mixed.detail);
  assert.equal(mixed.data.graphs.length,2);
  assert.ok(Math.abs(newML.data.probabilities.reduce((sum,p)=>sum+p.probability,0)-1)<1e-10);
  const bytes=new TextEncoder().encode('x,y,group\n1,3,A\n2,5,B\n3,7,A\n4,9,B\n').buffer;
  const loaded=await send('load',{filename:'worker-test.csv',content:bytes});
  assert.equal(loaded.error,undefined);
  assert.equal(loaded.data.rows,4);
  const schema=loaded.data.variables.map(({name,type,use})=>({name,type,use}));
  const configured=await send('configure',{schema});
  assert.equal(configured.error,undefined);
  assert.deepEqual(Array.from(configured.data.variables[2].binary_levels),['A','B']);
  const logit=await send('analyze',{method:'binary_logit',target:'group',predictors:['x'],event:'B'});
  assert.equal(logit.error,undefined,logit.detail);
  assert.equal(logit.data.graphs.length,4);
  const analyzed=await send('analyze',{method:'descriptive',target:'x',predictors:[],bins:5});
  assert.equal(analyzed.error,undefined);
  assert.equal(analyzed.data.n,4);
  assert.equal('csv' in analyzed.data.tables[0],false);
  const exported=await send('export',{table_id:analyzed.data.tables[0].id});
  assert.match(exported.data.csv,/N,4/);
  const unknownExport=await send('export',{table_id:'missing'});
  assert.match(unknownExport.error,/保存期間/);
  const badSchema=schema.map(v=>({...v,type:'numeric'}));
  const badType=await send('configure',{schema:badSchema});
  assert.match(badType.error,/数値に変換できません/);
  assert.doesNotMatch(badType.error,/_csv_bytes|_request_action/);
  const badCsv=await send('load',{filename:'bad.csv',content:new TextEncoder().encode('x,x\n1,2\n').buffer});
  assert.match(badCsv.error,/変数名が重複/);
  const badAnalysis=await send('analyze',{method:'invalid'});
  assert.match(badAnalysis.error,/分析方法が正しくありません/);
  const badPrediction=await send('predict',{model_id:'missing',values:{}});
  assert.match(badPrediction.error,/予測モデルは利用できません/);
  assert.equal((await send('summary',{})).data.rows,4);
  const first=++nextId,second=++nextId;
  context.self.onmessage({data:{id:first,action:'configure',payload:{schema:badSchema}}});
  context.self.onmessage({data:{id:second,action:'summary',payload:{}}});
  await context.testDrain();
  assert.equal(messages.filter(m=>m.id===first).length,1);
  assert.match(messages.find(m=>m.id===first).error,/数値に変換/);
  assert.equal(messages.filter(m=>m.id===second).length,1);
  assert.equal(messages.find(m=>m.id===second).data.rows,4);
  const ols=await send('analyze',{method:'ols',target:'y',predictors:['x']});
  assert.equal(ols.error,undefined,ols.detail);
  assert.deepEqual(Array.from(ols.data.graphs, graph=>graph.title),['Regression line','Correlation','Residuals','Standardized coefficients']);
  const prediction=await send('predict',{model_id:ols.data.prediction_model.id,values:{x:2.5}});
  assert.equal(prediction.error,undefined,prediction.detail);
  assert.ok(Math.abs(prediction.data.prediction-6)<1e-10);
  const regression=await send('analyze',{method:'regression',target:'y',predictors:['x'],test_fraction:.5});
  assert.equal(regression.error,undefined,regression.detail);
  const mlPrediction=await send('predict',{model_id:regression.data.prediction_model.id,values:{x:2.5}});
  assert.equal(mlPrediction.error,undefined,mlPrediction.detail);
  assert.ok(Math.abs(mlPrediction.data.prediction-6)<1e-10);
  const classification=await send('analyze',{method:'classification',target:'group',predictors:['x'],test_fraction:.5});
  assert.equal(classification.error,undefined,classification.detail);
  const classified=await send('predict',{model_id:classification.data.prediction_model.id,values:{x:2.5}});
  assert.equal(classified.error,undefined,classified.detail);
  assert.deepEqual(Array.from(classified.data.probabilities,item=>item.class),['A','B']);
  assert.ok(Math.abs(classified.data.probabilities.reduce((sum,item)=>sum+item.probability,0)-1)<1e-10);
  const clustered=await send('analyze',{method:'cluster',predictors:['x','group'],clusters:2,seed:42});
  assert.equal(clustered.error,undefined,clustered.detail);
  assert.equal(clustered.data.silhouette.sample_size,4);
  assert.equal(clustered.data.tables.find(table=>table.title==='クラスタ割当データ').row_count,4);
  assert.ok(clustered.data.graphs.some(graph=>graph.title==='K-means clusters (PCA)'));
  for(const test of ['t_test','brunner_munzel','mann_whitney']){
    const grouped=await send('analyze',{method:'group',target:'x',predictors:['group'],group_test:test});
    assert.equal(grouped.error,undefined,grouped.detail);
    assert.equal(grouped.data.tables[0].row_count,2);
  }
  const paired=await send('analyze',{method:'paired',target:'x',predictors:['y'],difference_decimals:2});
  assert.equal(paired.error,undefined,paired.detail);
  assert.equal(paired.data.tables[1].title,'Wilcoxon符号付順位検定');
  const pca=await send('analyze',{method:'pca',predictors:['x','y']});
  assert.equal(pca.error,undefined,pca.detail);
  assert.equal(pca.data.tables.find(table=>table.title==='主成分得点').row_count,4);
  const factorRows=Array.from({length:48},(_,i)=>{
    const x=Math.sin(i*.2);
    return [x,.8*x+.3*Math.cos(i*1.3),.9*x+.4*Math.sin(i*.9),['A','B','C'][i%3]].join(',');
  });
  const factorCsv=new TextEncoder().encode(['x,y,z,group',...factorRows].join('\n')).buffer;
  const factorLoaded=await send('load',{filename:'factor.csv',content:factorCsv});
  assert.equal(factorLoaded.error,undefined,factorLoaded.detail);
  const boosted=await send('analyze',{method:'classification',model:'boosting',target:'group',
    predictors:['x','y'],n_estimators:10,learning_rate:.2});
  assert.equal(boosted.error,undefined,boosted.detail);
  assert.equal(boosted.data.prediction_model.model,'boosting');
  assert.ok(boosted.data.tables.some(table=>table.title==='変数重要度'));
  const boostedPrediction=await send('predict',{model_id:boosted.data.prediction_model.id,values:{x:0,y:0}});
  assert.equal(boostedPrediction.error,undefined,boostedPrediction.detail);
  assert.deepEqual(Array.from(boostedPrediction.data.probabilities,item=>item.class),['A','B','C']);
  assert.ok(Math.abs(boostedPrediction.data.probabilities.reduce((sum,item)=>sum+item.probability,0)-1)<1e-10);
  const efa=await send('analyze',{method:'efa',predictors:['x','y','z'],factor_mode:'manual',factors:1});
  assert.equal(efa.error,undefined,efa.detail);
  assert.equal(efa.data.tables.find(table=>table.title==='平行分析').row_count,3);
  assert.ok(efa.data.graphs.some(graph=>graph.title==='スクリープロット・平行分析'));
  const correlation=await send('analyze',{method:'correlation',predictors:['x','y'],controls:['z'],correlation_type:'spearman'});
  assert.equal(correlation.error,undefined,correlation.detail);
  assert.ok(correlation.data.tables.some(table=>table.title==='偏相関係数行列'));
  const kruskal=await send('analyze',{method:'group',target:'x',predictors:['group'],group_test:'kruskal'});
  assert.equal(kruskal.error,undefined,kruskal.detail);
  assert.equal(kruskal.data.tables.find(table=>table.title.startsWith('Dunnの多重比較')).row_count,3);
  const cells=[[31,12,7,4],[10,26,13,8],[6,9,24,12],[4,8,11,30]];
  const rcCSV='row,col\n'+cells.flatMap((row,i)=>row.flatMap((n,j)=>Array(n).fill('r'+i+',c'+j))).join('\n');
  const rcData=await send('load',{filename:'rc.csv',content:new TextEncoder().encode(rcCSV).buffer});
  assert.equal(rcData.error,undefined,rcData.detail);
  const rcFit=await send('analyze',{method:'contingency',target:'col',predictors:['row'],models:['rc1','rc2'],graph_model:'rc2'});
  assert.equal(rcFit.error,undefined,rcFit.detail);
  assert.ok(rcFit.data.graphs.some(g=>g.title==='rc2 - Category map'));
  const limited={method:'contingency',target:'col',predictors:['row'],graph_model:'rc2',rc_max_iter:1,rc_starts:2};
  const partial=await send('analyze',{...limited,models:['rc2','independence','saturated']});
  assert.equal(partial.error,undefined,partial.detail);
  assert.equal(partial.data.tables[0].rows[0][1],'未収束');
  assert.equal(partial.data.tables[0].rows[0][2],null);
  assert.equal(partial.data.tables[0].rows[1][1],'成功');
  assert.ok(partial.data.tables.some(t=>t.title==='分割表の診断'));
  assert.ok(partial.data.graphs.some(g=>g.title.includes('independence')));
  assert.ok(!partial.data.graphs.some(g=>g.title.includes('rc2')));
  const none=await send('analyze',{...limited,models:['rc2']});
  assert.equal(none.error,undefined,none.detail);
  assert.equal(none.data.graphs.length,0);
  assert.match(none.data.tables[0].warning_after,/全モデルが未収束/);
  const statusRows=none.data.tables.find(t=>t.title.includes('推定状況')).rows;
  assert.equal(statusRows.find(row=>row[0]==='採用解の反復回数')[1],null);
  assert.equal(none.data.tables.find(t=>t.title.includes('初期値ごと')).rows.length,2);
  assert.equal(fontFetches,1,'the font must be loaded once per worker, not per analysis');
  const splitCSV='grade,x\n'+Array.from({length:21},(_,i)=>
    [i===20?3:i%2+1,i===8?'NA':i].join(',')).join('\n');
  const splitData=await send('load',{filename:'split.csv',content:new TextEncoder().encode(splitCSV).buffer});
  await send('configure',{schema:splitData.data.variables.map(({name})=>({
    name,type:name==='grade'?'ordinal':'numeric',use:true,isIdentifier:false
  }))});
  const cfg={dataset_id:splitData.data.dataset_id,method:'classification',model:'tree',
    target:'grade',predictors:['x'],holdout_split:'plain',seed:42,test_fraction:.2};
  const preview=await send('split_preview',cfg);
  assert.ok(preview.data,preview.detail);
  assert.match(preview.data.warnings.join(''),/テストデータにない段階：3/);
  const membership=Array.from(preview.data.membership[0]);
  assert.equal(membership[8],-1);
  assert.deepEqual(membership.flatMap((m,i)=>m===1?[i]:[]),[0,1,16,18]);
  const evaluated=await send('analyze',cfg);
  assert.ok(evaluated.data,evaluated.detail);
  assert.match(evaluated.data.warnings.join(''),/テストデータにない段階：3/);
  const predictionRows=evaluated.data.tables.find(t=>t.title==='テストデータの予測結果');
  assert.deepEqual(Array.from(predictionRows.rows,r=>r[0]),[2,3,18,20]);
  for(const name of ['split_preview','analyze'])
    assert.match((await send(name,{...cfg,seed:0})).error,/学習データには全段階/);
  const splitCV={...cfg,method:'regression',model:'linear',evaluation:'repeated',folds:4,repeats:2};
  await runtime.runPythonAsync(`
from sklearn.pipeline import Pipeline
from unittest.mock import patch
_original_fit, _original_predict = Pipeline.fit, Pipeline.predict
_trained, _evaluated = [], []
def _record_fit(self,X,*args,**kwargs):
    if hasattr(X,'index'): _trained.append(list(X.index))
    return _original_fit(self,X,*args,**kwargs)
def _record_predict(self,X,*args,**kwargs):
    if hasattr(X,'index'): _evaluated.append(list(X.index))
    return _original_predict(self,X,*args,**kwargs)
_fit_patch = patch.object(Pipeline,'fit',_record_fit)
_predict_patch = patch.object(Pipeline,'predict',_record_predict)
_fit_patch.start()
_predict_patch.start()
None`);
  const planned=await send('split_preview',splitCV);
  assert.ok(planned.data,planned.detail);
  assert.equal(runtime.runPython('len(_trained)'),0);
  assert.equal(planned.data.parts.length,8);
  assert.notDeepEqual(planned.data.membership[0],planned.data.membership[1]);
  for(const p of planned.data.parts){
    const m=planned.data.membership[p.repeat-1];
    const values=Array.from(planned.data.values);
    const train=values.filter((_,i)=>m[i]>0&&m[i]!==p.fold);
    const valid=values.filter((_,i)=>m[i]===p.fold);
    assert.equal(train.length,15);
    assert.equal(valid.length,5);
    assert.equal(p.mean,train.reduce((a,b)=>a+b)/train.length);
    assert.ok(Math.abs(p.rmse-Math.sqrt(valid.reduce((s,v)=>s+(v-p.mean)**2,0)/5))<1e-10);
  }
  const refit=await send('analyze',splitCV);
  assert.ok(refit.data,refit.detail);
  assert.equal(refit.data.cv_count,8);
  const [trained,validated]=JSON.parse(runtime.runPython(`
_fit_patch.stop()
_predict_patch.stop()
__import__('json').dumps([_trained,_evaluated],default=int)`));
  assert.equal(trained.length,9);
  assert.equal(validated.length,8);
  planned.data.parts.forEach((part,i)=>{
    const ids=Array.from(planned.data.membership[part.repeat-1]);
    assert.deepEqual(trained[i],ids.flatMap((f,j)=>f>0&&f!==part.fold?[j]:[]));
    assert.deepEqual(validated[i],ids.flatMap((f,j)=>f===part.fold?[j]:[]));
  });
  assert.deepEqual(trained.at(-1),Array.from(planned.data.membership[0]).flatMap((f,j)=>f>0?[j]:[]));
  console.log('Worker integration OK: source loading, predictions, clustering, PCA, EFA, correlation, rank tests, cleanup and queue');
};

if(require.main===module)module.exports().catch(error=>{console.error(error);process.exitCode=1;});
