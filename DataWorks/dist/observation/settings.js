'use strict';

// 設定はデータセット内の手法ごとに保持する。モデル固有の値はコピーしない。
window.PredictionSettings=(()=>{
  const defaults={evaluation:'holdout',test_fraction:.2,folds:5,repeats:10,seed:42,
    holdout_split:'stratified',cv_split:'stratified'};
  const supervised=method=>method==='classification'||method==='regression';
  const methodFor=p=>p.task==='regression'?'regression':'classification';
  const cleared=new WeakSet();

  function evaluation(c){
    return Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,c[k]==null||c[k]===''?v:c[k]]));
  }
  function fromObservation(item,ensureConfig){
    const p=item?.prediction;
    if(!p?.target||!p.task)return;
    const method=methodFor(p),c=ensureConfig(method);
    item.lastSupervised=method;
    cleared.delete(c);
    if(c.target!==p.target)delete c.ordinal_evaluation;
    Object.assign(c,evaluation(p.evaluationSettings||{}),{
      splitOverrideReason:p.evaluationSettings?.splitOverrideReason||'',
      target:p.target,predictors:Array.isArray(p.predictors)?[...p.predictors]:[]
    });
  }
  function release(item,configs){
    const p=item?.prediction;
    if(!p?.target)return;
    const c=configs[methodFor(p)];
    if(c?.target!==p.target)return;
    c.target='';
    c.predictors=[];
    cleared.add(c);
  }
  function revalidate(item,configs,variables,targets){
    for(const [method,eligible] of Object.entries(targets)){
      const c=configs[method];
      if(c?.target&&!eligible.some(v=>v.name===c.target)){
        c.target='';
        c.predictors=[];
        cleared.add(c);
      }
    }
    const p=item?.prediction;
    if(!p?.target)return;
    const v=variables.find(v=>v.name===p.target);
    if(!v||v.type!==p.type||!targets[methodFor(p)].includes(v)){
      release(item,configs);
      Object.assign(p,{target:null,type:null,task:null,predictors:null,previous:null,detail:null,featureCache:null});
    }else if(p.predictors){
      const names=new Set(variables.map(v=>v.name));
      p.predictors=p.predictors.filter(n=>names.has(n));
    }
  }
  function fromAnalysis(item,method,c,variables){
    if(!item||!supervised(method))return;
    const v=variables.find(v=>v.name===c.target);
    if(!v)return;
    cleared.delete(c);
    const p=item.prediction??={layout:'type'};
    const task=method==='regression'?'regression':v.type==='ordinal'?'ordinal':v.category_count===2?'binary':'multi';
    if(p.target!==v.name||p.type!==v.type){
      p.detail=null;
      p.featureCache=null;
      p.featureScroll=0;
    }
    Object.assign(p,{target:v.name,candidate:v.name,type:v.type,task,predictors:[...c.predictors],
      previous:null,evaluationSettings:evaluation(c)});
    item.lastSupervised=method;
    item.viewpoint='prediction';
  }
  return {supervised,fromObservation,fromAnalysis,release,revalidate,defaults,
    isCleared:c=>!c.target&&cleared.has(c)};
})();
