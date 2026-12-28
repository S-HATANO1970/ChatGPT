'use strict';
// CSV読み込み時の列・現在列・固定列は不変の配列を共有し、変更時には列ごと差し替える。
let original=null,fixed=new Map(),showOriginal=false;
const locked=v=>v.method==='fixed';
const analyzable=v=>!!v&&!v.identifier;
// 表示用に対象を絞ってもデータ列の添字は変更しない。
function analysisColumns(d){
 return d.variables.flatMap((v,i)=>analyzable(v)?[{v,i}]:[])
}
const noAnalysisColumns='<p class="pad">分析対象の変数がありません。識別用の列は統計分析から除外しています。</p>';
const source=v=>original?.columns[original.ids.indexOf(v.sourceId)];
const current=v=>data?.columns[data.design.variables.findIndex(x=>x.id===v.id)];
// 原文のプレビュー・復元とは別に、分析では取込時の欠損指定と現在の尺度を使う。
function comparisonSource(v){
 const raw=source(v);
 if(!raw)return;
 const missing=original.missingRows?.[original.ids.indexOf(v.sourceId)];
 const col=missing?.length?raw.slice():raw;
 if(missing)for(const j of missing)col[j]=null;
 // 旧プロジェクトでは欠損指定が残っていない。数値として扱えない原文は比較から除く。
 if(quantitative(v)||v.type==='binary')return col.map(x=>acceptsValue(v.type,x)?x:null);
 return col
}
const projection=(v,x)=>x===null?null:v.type==='nominal'?String(x):v.type==='ordinal'?ordinalValue(x):Number(x);
function precision(x){
 const [s,e]=String(x).trim().toLowerCase().split('e');return Math.max(0,(s.split('.')[1]?.length||0)-Number(e||0))
}
const observedCache=new WeakMap();
function observed(v,col){
 const previous=observedCache.get(col);
 if(previous?.type===v.type&&previous.order===v.order&&previous.levels===v.levels)return previous.result;
 const result=measure(v,col);
 observedCache.set(col,{type:v.type,order:v.order,levels:v.levels,result});
 return result
}
function measure(v,col){
 if(quantitative(v)){
 const s=stats(v,col);let digits=0;
 for(const x of col)if(x!==null)digits=Math.max(digits,precision(x));
 return {...s,digits}
 }
 const counts=new Map();let n=0;
 for(const x of col)if(x!==null){const label=projection(v,x);counts.set(label,(counts.get(label)||0)+1);n++}
 let labels=v.type==='binary'?[0,1]:[...counts.keys()];
 if(v.type==='ordinal'){
 const order=v.order||v.levels?.map(l=>l.label)||[],seen=new Set(order);
 labels=[...order.filter(x=>counts.has(x)),...labels.filter(x=>!seen.has(x)).sort((a,b)=>a-b)]
 }
 return {n,missing:col.length-n,levels:labels.map(label=>{
 const count=counts.get(label)||0;return {label,count,ratio:n?count/n:null}
 })}
}
function identity(v){return {id:v.id,name:v.name,type:v.type,origin:v.origin,...(v.sourceId?{sourceId:v.sourceId}:{})}}
function independent(v,col=fixed.get(v.id)){
 const next=variable(v.name,v.type,identity(v));
 if(!col)return next;
 const s=observed(v,col);next.missing=s.missing;
 if(!s.n)return next;
 if(quantitative(v)){
 Object.assign(next,{mean:s.mean??null,sd:s.min===s.max?0:s.sd,min:s.min??null,max:s.max??null});
 if(s.min===s.max)next.mean=s.min;
 next.observedBounds={min:next.min,max:next.max};
 if(v.limits){next.min=v.limits[0];next.max=v.limits[1];delete next.observedBounds}
 if(v.type==='continuous')next.digits=Math.min(12,s.digits)
 }else if(v.type==='binary')next.probability=s.n?100*s.levels[1].count/s.n:null;
 
 else if(s.levels.length)next.levels=s.levels.map(l=>({label:l.label,weight:l.count}));
 else next.levels.forEach(l=>l.weight=0);
 return next
}
function syncColumnDefinition(v,col){
 const i=data?.design.variables.findIndex(x=>x.id===v.id)??-1;
 if(i<0||data.design.size!==col.length)return;
 const d={...data.design,variables:data.design.variables.slice()},columns=data.columns.slice();
 // 他の列に未反映の変更があるときは、そちらのスナップショットを維持する。
 const oldName=d.variables[i].name;
 d.variables[i]=structuredClone(v);
 if(!named(v.name)||d.variables.some((x,j)=>j!==i&&x.name===v.name)||d.includeId&&v.name==='ID')d.variables[i].name=oldName;
 columns[i]=col;data={...data,design:d,columns}
}
function setMethods(list,method,restore=false){
 attempt(()=>{
 if(!list.length)throw Error('対象の変数を選択してください。');
 const freezing=method==='fixed';
 const edits=list.filter(v=>restore||v.method!==method).map(v=>{
 if(!freezing){
 if(v.identifier)throw Error(v.name+' は識別用です。先に識別用の指定を解除してください。');
 return [v,independent(v)]
 }
 const col=restore?source(v):current(v);
 if(!col||col.length!==design.size)throw Error(v.name+' は未生成、または行数が一致しません。');
 const type=restore?original.types[original.ids.indexOf(v.sourceId)]:v.type;
 const next={...identity(v),type,method:'fixed',identifier:!!v.identifier};
 if(quantitative(v)&&flexBounds(v).some(finite))next.limits=flexBounds(v);
 const previous=data?.design.variables.find(x=>x.id===v.id);
 if(!restore&&previous?.type==='continuous'&&!locked(previous))next.displayDigits=previous.digits;
 if(!restore&&type==='ordinal')next.order=v.order||v.levels.map(l=>l.label);
 checkValues(next,col,design.size);return [v,restore&&!locked(v)?independent(next,col):next,col]
 });
 if(!edits.length)return;
 if(restore&&!confirmLinks(design.variables.map(x=>edits.find(([old])=>old===x)?.[1]??x)))return;
 if(restore&&!confirm('選択中の変数『'+edits[0][0].name+'』をCSV読み込み時の値と型に戻します。生成方法と他の変数は変更されません。'))return;
 if(freezing&&!restore&&stale()&&!confirm('設計変更が未反映です。最後に読み込み・生成した '+design.size+' 行の現在値を固定しますか？'))return;
 record();
 for(const [old,next,col] of edits){
 if(restore){logEdit('CSV読み込み時の値に戻す',old.name,col.length);lastEdit=null}
 design.variables[design.variables.indexOf(old)]=next;
 if(col&&locked(next))fixed.set(next.id,col);else fixed.delete(next.id);
 if(col||current(old))syncColumnDefinition(next,col||current(old))
 }
 relationships=keepLinksFor(design.variables);render();
 if(!freezing){
 const invalid=edits.filter(([,v])=>{try{validate({...blank(),includeId:false,size:design.size,variables:[v]});return false}catch{return true}});
 if(invalid.length)error(invalid.map(([,v])=>v.name).join('、')+' は観測値だけでは生成できません。標準偏差・上下限・確率・水準を修正してください。')
 }
 })
}
// 型の変更は定義だけを差し替える。値配列は現在列・固定列・履歴で共有する。
function changeVariableType(v,type){
 if(type===v.type)return;
 attempt(()=>{
 const col=current(v)??fixed.get(v.id);
 const base={...identity(v),type};
 if(col)checkValues(base,col,col.length);
 let next;
 if(locked(v)){
 next={...v,type};
 delete next.order;delete next.retainLevels;
 if(type!=='continuous')delete next.displayDigits;
 if(!quantitative(next))delete next.limits
 }else if(col){
 next=independent(base,col);
 // 未反映の他列の設定とは独立して、今回作った生成条件を検証する。
 validate({...blank(),includeId:false,size:col.length,variables:[next]})
 }else next=variable(v.name,type,{...base,missing:v.missing});
 const vars=design.variables.map(x=>x===v?next:x);
 if(!confirmLinks(vars))return;
 record();
 design.variables=vars;relationships=keepLinksFor(vars);
 if(col)syncColumnDefinition(next,col);
 if(lastEdit?.id===v.id)lastEdit=null;
 networkCache=null;resetFilters();render();
 if(workspace.hidden)results()
 });
 editor()
}
let rankFocus=0;
function rankLevel(i,step){
 const v=selected(),col=fixed.get(v.id),order=editLabels(v,col);
 record();[order[i],order[i+step]]=[order[i+step],order[i]];v.order=order;syncColumnDefinition(v,col);rankFocus=i+step;render();rankFocus=0
}
