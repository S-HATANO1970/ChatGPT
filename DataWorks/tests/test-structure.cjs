const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {JSDOM}=require('jsdom');
const read=name=>fs.readFileSync(path.resolve(__dirname,'../dist',name),'utf8');
const encode=s=>new TextEncoder().encode(s).buffer;
require('../dist/data-structure/csv.js');
const defaults=['binary','seven','eight','decimal','empty'].map((name,i)=>({
 name,type:i===0||i===4?'category':'numeric',can_ordinal:i<3
}));
DataWorksCSV.applyDefaults(encode('binary,seven,eight,decimal,empty\n'+
 '0,1,2,3,NA\n'.repeat(20)+'1,7,8,3.5,\n0,NULL,2,1,-'),defaults,22);
assert.deepEqual(defaults.map(v=>v.type),['category','ordinal','numeric','numeric','category']);
assert.deepEqual(defaults.filter(v=>v.autoOrdinal).map(v=>v.name),['seven']);
function calculate(data){
  let result;
  const context=vm.createContext({TextDecoder,self:{postMessage:value=>result=value},
    importScripts:name=>vm.runInContext(read('data-structure/'+name.split('?')[0]),context)});
  vm.runInContext(read('data-structure/worker.js'),context);
  context.self.onmessage({data});
  assert.ok(!result.error,result.error);
  return result;
}
const names=['x','y','群','順位','ID','除外'];
const variables=names.map((name,i)=>({name,type:['numeric','numeric','category','ordinal','numeric','numeric'][i],
 use:i!==5,isIdentifier:i===4,examples:[],missing:0,can_ordinal:true}));
const source=encode(names.join(',')+'\r\n'+Array.from({length:24},(_,i)=>
 [i+1,i===23?'NA':i===22?1:i+1,i<12?'"A,""a"""':'B',i<10||i===12?1:2,i,0].join(',')).join('\r\n'));
const base={source,variables,names,rows:24,transforms:[]};
const diagnosed=calculate({...base,names:['x','y','群'],variables:variables.slice(0,3),rows:4,
 source:encode('x,y,群\nNA,NA,京都府\n1,,京都府\n2,2,京都符\n3,3,')});
assert.equal(diagnosed.vars[0].summary.missing,1);
assert.equal(diagnosed.vars[0].cleaningCount,0);
assert.equal(diagnosed.vars[1].cleaningCount,1);
assert.equal(diagnosed.vars[2].cleaningCount,2);
Object.assign(variables[2],{category_count:2,binary_levels:['A','B']});
variables[3].category_count=2;
const quality=calculate({...base,names:['a','b','c'],rows:6,
 variables:['numeric','category','category'].map((type,i)=>({name:'abc'[i],type,use:true})),
 source:encode('a,b,c\n1,X,NA\n1,X,NA\n1,X,A\n1,X,A\n1,X,B\n80,X,C')}).quality;
assert.equal(quality.complete,4);
assert.equal(quality.missing,2);
assert.equal(quality.duplicates,2);
assert.equal(quality.columns[0].count,1);
assert.equal(quality.columns[0].rows[0][0],6);
assert.equal(quality.columns[1].constant,true);
assert.equal(quality.patterns[0][0],'2');
assert.equal(quality.patterns[0][1],2);
const result=calculate(base);
assert.equal(result.vars.length,4);
assert.equal(result.vars[2].values[0],'A,"a"');
assert.equal(result.pairs.length,6);
assert.equal(result.pairs.filter(p=>p.kind==='ρ').length,2);
const ordinal=calculate({...base,names:['a','b','c'],rows:5,
 variables:['ordinal','ordinal','numeric'].map((type,i)=>({name:'abc'[i],type,use:true})),
 source:encode('a,b,c\n1,4,10\n2,3,30\n2,2,30\n3,1,100\n2,NA,30')});
const rho=ordinal.pairs.find(p=>p.a===0&&p.b===1);
assert.equal(rho.kind,'ρ');
assert.equal(rho.n,4);
assert.ok(Math.abs(rho.value+3/Math.sqrt(10))<1e-12);
assert.ok(ordinal.pairs.some(p=>p.kind==='ρ'&&p.n===5&&Math.abs(p.value-1)<1e-12));
const r=result.pairs.find(p=>p.kind==='r');
assert.equal(r.n,23);
assert.ok(r.value<.9&&r.value>.7);
const simple=calculate({...base,source:encode('x,y,g,h\n1,4,A,1\n2,3,A,1\n3,2,B,1\n4,1,B,2'),
 names:names.slice(0,4),rows:4,variables:variables.slice(0,4)});
assert.equal(simple.pairs.find(p=>p.kind==='r').value,-1);
assert.equal(simple.pairs.find(p=>p.a===2&&p.b===0).value,.8);
assert.ok(Math.abs(simple.pairs.find(p=>p.kind==='V').value-Math.sqrt(1/3))<1e-12);
const transforms=['ln','z','log10'].map(method=>({name:'x',target:'x_'+method,method}));
const t=calculate({...base,variables:[...variables,...transforms.map(({target})=>({...variables[0],name:target}))],transforms});
assert.equal(t.vars[4].values[1],Math.log(2));
assert.ok(Math.abs(t.vars[5].values[0]+11.5/Math.sqrt(50))<1e-12);
assert.equal(t.vars[6].values[9],1);
async function run(syncOnly=false){
 const dom=new JSDOM(read('index.html'),{url:'http://localhost/',runScripts:'outside-only'});
 const w=dom.window,d=w.document;
 w.structuredClone=structuredClone;
 w.TextDecoder=TextDecoder;
 const actions=[];
 const analyses=[];
 let jobs=0;
 w.Worker=class{
   constructor(url){this.url=url;}
   postMessage(message,transfer){
     if(this.url.includes('data-structure')){
       jobs++;
       const data=calculate(message);
       // Exercise both display orders for numeric and ordinal pairs.
       const second=data.pairs.filter(p=>p.kind==='ρ')[1];
       if(second)[second.a,second.b]=[second.b,second.a];
       this.onmessage({data});
       return;
     }
     const {action,id,payload}=structuredClone(message,{transfer});
     actions.push(action);
     if(action==='feature_profiles'){
       this.onmessage({data:{id,data:{x:{excluded:[1],common:23,agreement:1},
         y:{excluded:[1,2],common:22,agreement:0}}}});
       return;
     }
     if(action==='target_profiles'){
       const numeric={...result.vars[0].summary,bins:[12,12],edges:[1,12.5,24],
         whiskers:[1,24],skew:0,outliers:0,rmse:6.922,mae:6};
       this.onmessage({data:{id,data:[numeric,{...numeric,n:23,missing:1},
         result.vars[2].summary,result.vars[3].summary,numeric,{...numeric,min:0,max:0}]}});
       return;
     }
     if(action==='analyze')analyses.push(payload);
     if(action==='analyze'&&payload.method==='ca'){
       const tables=['軸','行','列'].map((title,i)=>({title,columns:['番号','名称','質量','寄与率','座標','寄与','cos²'],
         rows:i?[[1,title,1,1,1,1,1]]:[[1,1,1,100]]}));
       this.onmessage({data:{id,data:{row_count:24,n:24,excluded:0,warnings:[],preprocessing:[],tables,graphs:[]}}});
       return;
     }
     const data={dataset_id:'1',filename:'sample.csv',rows:24,columns:6,variables:variables.map((v,i)=>i===3?{...v,type:'numeric'}:v),preview:[[1,1,'A',1,1,0]]};
     if(action==='configure')data.variables=payload.schema.map((v,i)=>({...variables[i],...v}));
     this.onmessage({data:{id,data:action==='analyze'?{row_count:24,n:24,excluded:0,warnings:[],preprocessing:[],tables:[{title:'保持確認',columns:['値'],rows:[[42]]}],graphs:[]}:data}});
   }
   terminate(){}
 };
 w.HTMLCanvasElement.prototype.getContext=()=>new Proxy({},{get:(_,key)=>key==='measureText'?s=>({width:String(s).length*10}):()=>{}});
 w.HTMLCanvasElement.prototype.toDataURL=()=>'data:image/png;base64,';
 for(const script of d.querySelectorAll('script[src]'))w.eval(read(script.getAttribute('src').split('?')[0]));
 const q=s=>{const el=d.querySelector(s);assert.ok(el,s);return el;};
 const click=s=>q(s).click(),settle=()=>new Promise(r=>setImmediate(r));
 assert.equal(d.body.dataset.page,'setup');
 const arrow=(s,key)=>q(s).dispatchEvent(new w.KeyboardEvent('keydown',{key,bubbles:true}));
 click('[data-action=init]');await settle();
 assert.equal(d.body.dataset.page,'csv');
 arrow('#divider','ArrowRight');
 assert.equal(q('#divider').getAttribute('aria-valuenow'),'336');
 Object.defineProperty(q('#csv-file'),'files',{value:[{name:'sample.csv',size:source.byteLength,arrayBuffer:async()=>source.slice(0)}]});
 q('#csv-file').dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
 assert.equal(q('[data-type="3"]').value,'ordinal');
 assert.equal(q('#divider').getAttribute('aria-valuenow'),'350');
 arrow('#divider','ArrowRight');
 assert.equal(q('#divider').getAttribute('aria-valuenow'),'366');
 const search=q('#var-search');
 search.value='順位';search.dispatchEvent(new w.Event('input'));
 assert.equal(d.querySelectorAll('.var-row:not([hidden])').length,1);
 click('[data-column="3"]');
 assert.equal(q('#var-title').textContent,'順位');
 assert.match(q('#var-summary').textContent,/45.8%/);
 assert.equal(q('#output th.var-active').textContent,'順位');
 assert.equal(q('[data-editor="3"]').hidden,false);
 assert.equal(q('[data-editor="0"]').hidden,true);
 search.value='';search.dispatchEvent(new w.Event('input'));
 assert.equal(q('[data-type="0"]').value,'numeric');
 const summary=()=>Array.from(d.querySelectorAll('#output tr')).find(row=>row.cells[0].textContent==='順位');
 assert.equal(summary().cells[1].textContent,'順序尺度');
 for(const type of ['numeric','ordinal']){
   const select=q('[data-type="3"]');
   select.value=type;
   select.dispatchEvent(new w.Event('change',{bubbles:true}));
   assert.equal(summary().cells[1].textContent,type==='numeric'?'量的変数':'順序尺度');
 }
 for(const [key,label] of [['use','除外'],['identifier','識別用']]){
   click('[data-'+key+'="3"]');
   assert.equal(summary().cells[2].textContent,label);
   click('[data-'+key+'="3"]');
   assert.equal(summary().cells[2].textContent,'使用');
 }
 click('#variable-form .primary');await settle();
 assert.equal(q('#steps [aria-current]').textContent,'4 データの観察');
 assert.equal(q('[data-viewpoint=dashboard]').getAttribute('aria-pressed'),'true');
 assert.equal(d.querySelectorAll('.db-summary article').length,4);
 assert.equal(d.querySelectorAll('.db-list article').length,4);
 assert.match(q('.db-summary').textContent,/1.0%/);
 q('.db-pair .groupPlot');
 click('.db-rank[data-compare="1"]');
 await settle();q('#db-structurePlot');
 click('.db-list [data-focus="2"]');
 click('.db-rank[data-compare="3"]');
 q('#db-catHeat');
 click('.db-check');
 assert.match(q('#dashboard-panel').textContent,/欠損の組み合わせ/);
 click('[data-viewpoint=dashboard]');
 assert.equal(q('.db-focus').value,'2');
 click('[data-viewpoint=relations]');
 if(syncOnly==='dashboard'){
   click('[data-viewpoint=dashboard]');
   const tool=op=>click('[data-do="'+op+'"]');
   const setChoice=(selector,value)=>{
     const el=q(selector);el.value=value;el.dispatchEvent(new w.Event('change',{bubbles:true}));
   };
   tool('new');
   assert.equal(q('.dl-board').options.length,2);
   setChoice('[data-name]','売上集計');
   tool('add');
   setChoice('[data-key=column]','x');
   setChoice('[data-key=metric]','mean');
   assert.equal(q('.dl-content strong').textContent,'12.5');
   setChoice('[data-key=width]','4');
   assert.equal(q('.dl-slot').style.getPropertyValue('--cols'),'4');
   tool('duplicate');
   assert.equal(d.querySelectorAll('.dl-slot').length,2);
   setChoice('[data-key=kind]','bar');
   setChoice('[data-key=other]','群');
   setChoice('[data-key=metric]','mean');
   assert.equal(d.querySelectorAll('.dl-bar').length,2);
   tool('down');
   assert.equal(q('.dl-slot').dataset.kind,'number');
   tool('remove');
   assert.equal(q('.dl-slot').dataset.kind,'bar');
   for(const k of ['line','table','box','text']){
     setChoice('[data-key=kind]',k);
     assert.ok(q('.dl-content').firstChild);
   }
   const memo=q('[data-key=text]');
   memo.value='<test>';memo.dispatchEvent(new w.Event('input',{bubbles:true}));
   assert.equal(q('.dl-text').textContent,'<test>');
   tool('copy');
   assert.equal(q('.dl-board').options.length,3);
   w.confirm=()=>true;
   tool('reset');assert.equal(d.querySelectorAll('.dl-slot').length,6);
   tool('delete');assert.equal(q('.dl-text').textContent,'<test>');
   tool('edit');setChoice('.dl-board','0');
   assert.equal(q('.db-focus').value,'2');
   const clean=w.DashboardLayout.restore({active:9,boards:[{name:'test',cards:[{kind:'bad'},{kind:'number',width:-10,column:'x',metric:'mean'}]}]});
   assert.equal(clean.active,0);assert.equal(clean.boards[0].cards.length,1);
   assert.equal(clean.boards[0].cards[0].width,6);
   const bar='.db-feature g[data-bin="0"]';
   q(bar).dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
   assert.match(q('.df-actions').textContent,/12 \/ 24/);
   assert.match(q('.db-feature').textContent,/全体（灰）/);
   const saveGroup=name=>{
     q('.dg-panel').open=true;
     q('.dg-save input').value=name;
     click('.dg-save button');
   };
   const skewed=calculate({...base,names:['x','group'],rows:10,
     variables:[{name:'x',type:'numeric',use:true},{name:'group',type:'category',use:true}],
     source:encode('x,group\n1,A\n1,A\n1,A\n1,A\n2,A\n2,A\n3,A\n9,A\n10,A\n90,B')});
   const notes=w.DashboardInsights.collect(skewed,0);
   assert.ok(notes.some(n=>n.tag==='偏り'));
   assert.ok(notes.some(n=>String(n.text).includes('四分位歪度')));
   assert.ok(notes.some(n=>String(n.text).includes('外れ値候補')));
   saveGroup('前半 <A>');
   assert.match(q('.dg-saved').textContent,/前半 <A>/);
   assert.equal(q('.dg-saved').querySelector('a'),null);
   assert.match(q('.dg-results').textContent,/12 件/);
   const field=q('.df-editor select');
   field.value='0';field.dispatchEvent(new w.Event('change'));
   q('.df-editor input').value='6';
   click('.df-editor [type=submit]');
   assert.match(q('.df-actions').textContent,/7 \/ 24/);
   saveGroup('後半');
   const measure=d.querySelectorAll('.dg-select select')[2];
   measure.value='0';
   measure.dispatchEvent(new w.Event('change',{bubbles:true}));
   assert.match(q('.dg-results').textContent,/7 件/);
   assert.match(q('.dg-results tbody').textContent,/平均値6.59-2.5/);
   assert.equal(w.DashboardGroups.restore([{name:'a',rules:[{name:'x',type:'numeric',min:6,max:null}]}]).length,1);
   assert.equal(w.DashboardGroups.restore([{name:'bad',rules:[{}]}]).length,0);
   click('.df-undo');
   assert.match(q('.df-actions').textContent,/12 \/ 24/);
   click('.df-clear');
   click('.dg-saved [data-use="0"]');
   assert.match(q('.df-actions').textContent,/12 \/ 24/);
   click('.df-graph');
   assert.match(q('.ds-card').textContent,/有効 12 件/);
   click('.df-actions [data-step="3"]');
   assert.match(q('.df-notice').textContent,/12 \/ 24/);
   click('#analysis-form [type=submit]');await settle();
   assert.deepEqual(analyses.at(-1).dashboard_rows.indices,Array.from({length:12},(_,i)=>i));
   click('[data-clear-scope]');
   assert.equal(d.querySelector('#analysis-conditions .df-notice'),null);
   click('#steps [data-step="4"]');
   assert.match(q('.ds-card').textContent,/有効 24 件/);
   click('[data-viewpoint=dashboard]');
   const tags=q('.di-head select');
   tags.value='群間差';tags.dispatchEvent(new w.Event('change'));
   assert.match(q('.di-list').textContent,/最高/);
   click('.di-list [data-jump]');
   q('.db-pair .groupPlot');
   const related=q('.di-head select');
   related.value='関連';related.dispatchEvent(new w.Event('change'));
   click('.di-list [data-analyze]');
   q('#analysis-conditions');
   dom.window.close();console.log('Dashboard filters, saved comparisons, insights and analysis handoff OK');return;
 }
 const relations='[data-viewpoint=relations]',prediction='[data-viewpoint=prediction]';
 assert.equal(q(relations).getAttribute('aria-pressed'),'true');
 assert.equal(q('#prediction-panel').hidden,true);
 arrow('[data-pane=left]','ArrowRight');
 arrow('[data-pane=right]','ArrowRight');
 assert.equal(q('.ds-grid').style.getPropertyValue('--ds-left'),'266px');
 assert.equal(q('.ds-grid').style.getPropertyValue('--ds-right'),'344px');
 q('[data-pane=left]').dispatchEvent(new w.Event('dblclick'));
 assert.equal(q('.ds-grid').style.getPropertyValue('--ds-left'),'250px');
 assert.equal(d.querySelectorAll('.ds-card').length,4);
 assert.match(q('.ds-card').textContent,/平均値12.5標準偏差7.07107範囲1 ～ 24/);
 assert.match(q('.ds-detail').textContent,/基本統計量.*分散50/s);
 click('.ds-card:nth-of-type(2)');
 assert.match(q('.ds-detail').textContent,/有効 23 件.*欠損 1 件/);
 click('.ds-card[data-kind=binary]');
 assert.match(q('.ds-detail tbody').textContent,/A,"a"1250%/);
 click('.ds-card[data-kind=ordinal]');
 assert.equal(q('.ds-detail tbody td').textContent,'1');
 assert.equal(q('.ds-card[data-kind=ordinal]').querySelectorAll('em').length,2);
 click('[data-filter="ρ"]');
 assert.doesNotMatch(q('.ds-list').textContent,/ρ/);
 const board=q('.ds-board');
 q('.ds-scroll').scrollLeft=85;
 click(prediction);
 assert.equal(q('#relation-panel').hidden,true);
 assert.equal(q('#prediction-panel').hidden,false);
 assert.equal(q(prediction).getAttribute('aria-pressed'),'true');
 assert.equal(d.body.dataset.mode,'ml');
 assert.equal(d.querySelectorAll('#prediction-panel aside, #prediction-panel .ds-center').length,3);
 await settle();
 const targetCard=i=>'#prediction-panel [data-column-index="'+i+'"]';
 const confirmTarget='#prediction-details .target-decision button';
 if(syncOnly){
   const set=(selector,value)=>{
     const el=q(selector);
     el.value=value;
     assert.equal(el.value,String(value),selector);
     el.dispatchEvent(new w.Event('change',{bubbles:true}));
   };
   const analysis=name=>'#analysis-form [name="'+name+'"]';
   const observe=name=>'.split-fields [name="'+name+'"]';
   click(targetCard(0));click(confirmTarget);await settle();
   set(observe('seed'),17);set(observe('test_fraction'),35);
   click('[data-select=none]');click('.feature-card input');
   click('#structure [data-step="3"]');
   assert.equal(q('[data-method][aria-pressed=true]').dataset.method,'regression');
   assert.equal(q(analysis('target')).value,'x');
   assert.equal(q(analysis('seed')).value,'17');
   assert.equal(q(analysis('test_percent')).value,'35');
   assert.deepEqual(Array.from(d.querySelectorAll('#analysis-form [name=predictor]:checked'),el=>el.value),['y']);
   set(analysis('model'),'tree');
   click('[data-method=classification]');
   set(analysis('target'),'群');
   set(analysis('model'),'forest');
   click('#analysis-form [name=predictor][value=x]');
   set(analysis('holdout_split'),'plain');
   set(analysis('evaluation'),'repeated');
   set(analysis('folds'),3);set(analysis('repeats'),4);
   set(analysis('seed'),99);set(analysis('cv_split'),'plain');
   click('#steps [data-step="4"]');await settle();
   assert.equal(q('.target-summary .ds-top b').textContent,'群');
   assert.equal(q('#prediction-task').value,'binary');
   assert.equal(q(observe('evaluation')).value,'repeated');
   assert.equal(q(observe('folds')).value,'3');
   assert.equal(q(observe('repeats')).value,'4');
   assert.equal(q(observe('seed')).value,'99');
   assert.equal(q(observe('stratified')).checked,false);
   assert.equal(d.querySelectorAll('.feature-card input:checked').length,1);
   set(observe('seed'),100);click(observe('stratified'));
   click('[data-select=none]');
   click('#steps [data-step="3"]');
   assert.equal(q(analysis('model')).value,'forest');
   assert.equal(q(analysis('seed')).value,'100');
   assert.equal(q(analysis('cv_split')).value,'stratified');
   assert.equal(d.querySelectorAll('#analysis-form [name=predictor]:checked').length,0);
   click('[data-method=regression]');
   assert.equal(q(analysis('model')).value,'tree');
   assert.equal(q(analysis('seed')).value,'17');
   assert.equal(q(analysis('test_percent')).value,'35');
   click('[data-method=cluster]');
   click('#steps [data-step="4"]');await settle();
   assert.equal(q('.target-summary .ds-top b').textContent,'x');
   assert.equal(q(observe('seed')).value,'17');
   click('.release-target');
   assert.equal(q(targetCard(0)).getAttribute('aria-pressed'),'true');
   click('#steps [data-step="3"]');
   assert.equal(q(analysis('target')).value,'');
   assert.equal(analyses.length,0);
   dom.window.close();
   console.log('Observation / analysis sync, separate method settings and release OK');
   return;
 }
 assert.equal(d.querySelectorAll('.target-card').length,4);
 assert.match(q('.target-tools').textContent,/何を予測したいですか/);
 assert.equal(d.querySelectorAll('.target-list h4').length,3);
 assert.match(q('#prediction-guide').textContent,/Binary Classification/);
 assert.equal(q('.target-list button').dataset.columnIndex,'0');
 assert.equal(d.querySelector('.target-decision'),null);
 click(targetCard(0));
 assert.match(q('#prediction-details').textContent,/箱ひげ図.*RMSE 6.922.*MAE 6/s);
 assert.ok(q('[data-task=regression]').classList.contains('recommended'));
 assert.equal(d.querySelector('.target-card.confirmed'),null);
 const initialCard=q(targetCard(0));
 click(confirmTarget);
 assert.equal(q('.target-slot .target-card'),initialCard);
 assert.ok(q('.target-slot .target-mini'));
 assert.equal(q('.feature-head .split-fields').closest('.target-settings')!==null,true);
 assert.equal(q('.split-area').previousElementSibling,q('.feature-head'));
 click('.release-target');
 assert.equal(q('.target-list button'),initialCard);
 assert.equal(d.querySelector('.target-slot'),null);
 assert.equal(d.querySelector(targetCard(4)),null);
 assert.equal(d.querySelector(targetCard(5)),null);
 q(targetCard(1)).dispatchEvent(new w.MouseEvent('dblclick',{bubbles:true}));
 assert.equal(q('.target-slot .target-card').dataset.columnIndex,'1');
 click('.release-target');
 click(targetCard(2));
 assert.match(q('#prediction-details').textContent,/最少クラス 12 件.*正解率 50%/s);
 assert.equal(q(targetCard(0)).getAttribute('aria-pressed'),'false');
 click('[data-arrange=order]');
 assert.deepEqual(Array.from(d.querySelectorAll('.target-card'),b=>b.dataset.columnIndex),['0','1','2','3']);
 assert.equal(q(targetCard(2)).getAttribute('aria-pressed'),'true');
 click(targetCard(3));
 assert.match(q('#prediction-details').textContent,/推奨　順序分類/);
 click(confirmTarget);
 await settle();
 assert.equal(q('#prediction-task').value,'ordinal');
 assert.equal(d.querySelectorAll('.feature-card').length,3);
 assert.equal(d.querySelectorAll('.feature-card input:checked').length,3);
 assert.match(q('.feature-total').textContent,/22 件/);
 assert.match(q('#prediction-guide').textContent,/データリーク/);
 assert.match(q('.target-summary').textContent,/順序尺度・2段階/);
 assert.ok(q('.target-slot .ds-prob'));
 assert.equal(d.querySelectorAll('[data-column-index="3"]').length,1);
 assert.equal(q('[data-arrange=order]').getAttribute('aria-pressed'),'true');
 click('[data-arrange=type]');
 assert.match(q('#prediction-details').textContent,/目的変数.*順序分類/s);
 click('.feature-warning:not([hidden])');
 assert.match(q('.feature-notes').textContent,/データリーク/);
 click('.toggle-feature');
 assert.equal(q('.feature-card input').checked,false);
 assert.equal(q('.group-selection input').indeterminate,true);
 click('.group-selection input');
 assert.equal(q('.feature-card input').checked,true);
 click('.group-selection input');
 assert.equal(d.querySelectorAll('.feature-card input:checked').length,1);
 click('[data-arrange=order]');
 assert.equal(d.querySelector('.group-selection'),null);
 assert.equal(d.querySelectorAll('.feature-card input:checked').length,1);
 click('[data-select=all]');
 click('[data-arrange=type]');
 click('.target-summary');
 assert.match(q('#prediction-details').textContent,/目的変数.*順序分類/s);
 click('.feature-body');
 assert.equal(d.querySelectorAll('.feature-card input:checked').length,3);
 click('.feature-card input');
 assert.equal(d.querySelectorAll('.feature-card input:checked').length,2);
 click('[data-select=none]');
 assert.equal(d.querySelectorAll('.feature-card input:checked').length,0);
 assert.match(q('.feature-total').textContent,/24 件/);
 click('[data-select=all]');
 click('.feature-card input');
 const task=q('#prediction-task');
 task.value='regression';task.dispatchEvent(new w.Event('change'));
 assert.match(q('.target-selection').textContent,/数値の差/);
 click('.release-target');
 assert.equal(q(targetCard(3)).getAttribute('aria-pressed'),'true');
 click(confirmTarget);
 assert.equal(q('#prediction-task').value,'regression');
 assert.equal(d.querySelectorAll('.feature-card input:checked').length,2);
 arrow('#prediction-panel [data-pane=left]','ArrowRight');
 click(relations);
 assert.equal(d.body.dataset.mode,'stats');
 assert.equal(q('.ds-board'),board);
 assert.equal(q('.ds-scroll').scrollLeft,85);
 assert.equal(q('.ds-grid').style.getPropertyValue('--ds-left'),'250px');
 assert.equal(q('[data-filter="ρ"]').checked,false);
 assert.equal(q('.ds-detail tbody td').textContent,'1');
 click('[data-filter="ρ"]');
 const sign=q('[data-filter=sign]');
 sign.value='neg';sign.dispatchEvent(new w.Event('change'));
 assert.doesNotMatch(q('.ds-list').textContent,/ρ/);
 sign.value='all';sign.dispatchEvent(new w.Event('change'));
 for(const k of ['r','ρ','η²','V']){
   const i=result.pairs.findIndex(p=>p.kind===k);
   click('.ds-list [data-pair="'+i+'"]');
   q({r:'#structurePlot','ρ':'#structurePlot','η²':'.groupPlot',V:'#catHeat'}[k]);await settle();
   if(k==='ρ'){
     assert.match(q('.ds-detail').textContent,/Spearmanの順位相関係数.*順位の散布図/);
     assert.doesNotMatch(q('.ds-detail').textContent,/決定係数|回帰直線/);
   }
 }
 q('#catDisplay').value='resid';
 q('#catDisplay').dispatchEvent(new w.Event('change',{bubbles:true}));
 assert.doesNotMatch(q('#catHeat').textContent,/NaN/);
 click('.ds-card');
 assert.match(q('.ds-detail').textContent,/基本統計量/);
 assert.equal(d.querySelector('#catHeat'),null);
 click('[data-filter=focus]');
 assert.equal(d.querySelectorAll('.ds-list button').length,3);
 const cardCount=()=>d.querySelectorAll('.ds-card:not([hidden])').length;
 click('.ds-hide');
 assert.equal(cardCount(),3);
 assert.equal(d.querySelectorAll('.ds-board g').length,2);
 assert.equal(d.querySelectorAll('.ds-list button').length,2);
 assert.equal(q('[data-filter=center]').value,'1');
 click('[data-filter=showAll]');
 assert.equal(cardCount(),4);
 click('[data-filter=showAll]');
 assert.equal(cardCount(),3);
 for(let i=0;i<3;i++)click('.ds-hide');
 assert.equal(cardCount(),0);
 assert.equal(q('.ds-hide').disabled,true);
 click('[data-filter=showAll]');
 assert.equal(cardCount(),4);
 click('[data-filter=showAll]');
 q('.ds-restore').value='0';
 q('.ds-restore').dispatchEvent(new w.Event('change',{bubbles:true}));
 assert.equal(cardCount(),1);
 assert.match(q('.ds-detail').textContent,/基本統計量/);
 assert.deepEqual(actions,['init','load','configure','target_profiles','feature_profiles','feature_profiles','feature_profiles','feature_profiles']);
 click('#structure [data-step="3"]');
 assert.equal(d.body.dataset.page,'analysis');
 assert.equal(q('#divider').getAttribute('aria-valuenow'),'360');
 arrow('#divider','ArrowRight');
 assert.equal(q('#layout').style.getPropertyValue('--conditions-width'),'376px');
 assert.equal(q('#layout').style.getPropertyValue('--var-width'),'366px');
 q('#divider').dispatchEvent(new w.Event('dblclick'));
 assert.equal(q('#divider').getAttribute('aria-valuenow'),'360');
 q('#analysis-methods [data-method="descriptive"]');
 q('#analysis-conditions #analysis-form');
 q('#analysis-conditions #result-code');
 assert.equal(d.querySelectorAll('#analysis-form').length,1);
 click('#analysis-form [type=submit]');await settle();
 assert.match(q('#output').textContent,/保持確認/);
 const before=q('#output').textContent;
 click('#steps [data-step="4"]');
 assert.equal(cardCount(),1);
 click(prediction);await settle();
 assert.equal(q('#prediction-task').value,'regression');
 assert.equal(d.querySelectorAll('.feature-card input:checked').length,2);
 click('.release-target');
 assert.equal(q(targetCard(3)).getAttribute('aria-pressed'),'true');
 assert.equal(q('[data-arrange=order]').getAttribute('aria-pressed'),'true');
 assert.equal(actions.filter(a=>a==='target_profiles').length,1);
 click(relations);
 click('.ds-clear');
 assert.equal(cardCount(),4);
 assert.equal(d.querySelectorAll('.ds-list button').length,3);
 click('#steps [data-step="3"]');
 assert.equal(q('#output').textContent,before);
 click('#steps [data-step="2"]');click('#direct-analysis');await settle();
 assert.equal(q('#steps [aria-current]').textContent,'5 分析');
 assert.equal(jobs,1);
 click('#steps [data-step="2"]');
 click('[data-column="0"]');q('#label-value').value='横軸';click('#label-set');
 click('#steps [data-step="4"]');
 assert.match(q('.ds-card').textContent,/x：横軸/);
 click(prediction);await settle();
 assert.equal(q(targetCard(0)+' .ds-top b').textContent,'x：横軸');
 click(relations);
 q('#label-mode').value='label';q('#label-mode').dispatchEvent(new w.Event('change'));
 assert.equal(q('.ds-card .ds-top b').textContent,'横軸');
 assert.equal(q('.ds-card').title,'x：横軸');
 for(const [selector,target] of [['.ds-card','x'],['.ds-card[data-kind=ordinal]','順位'],['.ds-card[data-kind=binary]','群']]){
   click(selector);
   const chart=q('.ds-detail .ds-distribution');
   assert.equal(chart.getAttribute('width'),'100%');
   const counts=Array.from(chart.querySelectorAll('title'),el=>Number(el.textContent.match(/(\d+) 件$/)[1]));
   assert.deepEqual(counts,target==='x'?[4,4,4,4,4,4]:target==='順位'?[11,13]:[12,12]);
   assert.ok(q('.ds-detail table'));
   const count=analyses.length;
   assert.equal(q('.ds-detail .ds-analyze').textContent,'記述統計を実行');
   click('.ds-detail .ds-analyze');await settle();
   assert.equal(analyses.length,count+1);
   const c=analyses.at(-1);
   assert.equal(c.method,'descriptive');
   assert.equal(c.target,target);
   assert.deepEqual(c.predictors,[]);
   assert.equal(c.ordinal,target==='順位');
   assert.equal(c.categorical,target==='群');
   click('#steps [data-step="4"]');
 }
 click('[data-filter=focus]');
 for(const [selector,target,method] of [['.ds-card','x','ols'],['.ds-card[data-kind=binary]','群','binary_logit']]){
   click(selector);
   const expected=Array.from(d.querySelectorAll('.ds-list [data-pair]'),el=>{
     const {a,b}=result.pairs[el.dataset.pair];
     return names[a]===target?names[b]:names[b]===target?names[a]:null;
   }).filter(Boolean);
   const count=analyses.length;
   click('.ds-regression button');
   if(method==='ols'){
     click('[name=center_numeric]');
     click('#analysis-conditions [data-step="4"]');
     click(selector);
     click('.ds-regression button');
     assert.equal(q('[name=center_numeric]').checked,false);
     assert.match(q('#analysis-conditions').textContent,/量的変数.*説明変数.*信頼区間.*因果/);
   }
   assert.equal(analyses.length,count);
   click('#analysis-form button[type=submit]');await settle();
   assert.equal(analyses.at(-1).method,method);
   assert.equal(analyses.at(-1).target,target);
   assert.deepEqual(analyses.at(-1).predictors.sort(),expected.sort());
   click('#steps [data-step="4"]');
 }
 click('.ds-card[data-kind=ordinal]');
 click('.ds-regression button');
 assert.match(q('#message').textContent,/2段階.*質的変数/);
 assert.equal(q('#steps [aria-current]').dataset.step,'4');
 async function submitPreset(selector){
   const before=analyses.length;
   click(selector);await settle();
   assert.equal(analyses.length,before);
   click('#analysis-form [type=submit]');await settle();
   assert.equal(analyses.length,before+1);
 }
 const handoff=detail=>q('#structure').dispatchEvent(new w.CustomEvent('analyze-selection',{detail}));
 handoff({kind:'V',a:'x',b:'群'});
 assert.equal(q('#steps [aria-current]').dataset.step,'4');
 assert.match(q('#message').textContent,/分析条件に合いません/);
 for(let attempt=0;attempt<2;attempt++){
   handoff({kind:'r',a:'順位',b:'x'});
   assert.equal(q('[name=correlation_type]').value,'pearson');
   click('[data-pair-choice="1"]');
   assert.equal(q('[name=correlation_type]').value,'spearman');
   click('[data-pair-choice="2"]');
   assert.equal(q('[name=group]').value,'順位');
   assert.equal(q('[name=target]').value,'x');
   assert.equal(q('[name=group_test]').value,'t_test');
   click('#steps [data-step="4"]');
 }
 for(const kind of ['r','ρ','η²','V']){
   const i=result.pairs.findIndex(p=>p.kind===kind);
   const {a,b}=result.pairs[i],count=analyses.length;
   click('.ds-list [data-pair="'+i+'"]');
   assert.deepEqual(Array.from(d.querySelectorAll('.ds-detail .ds-analyze'),el=>el.textContent).slice(1),
     kind==='r'?['Spearman順位相関の設定へ']:['V','ρ'].includes(kind)?['群別分析の設定へ']:[]);
   await submitPreset('.ds-detail .ds-analyze');
   assert.equal(analyses.length,count+1);
   const c=analyses.at(-1);
   assert.equal(c.method,({r:'correlation','ρ':'correlation','η²':'group',V:'cross'})[kind]);
   if(c.method==='correlation'){
     assert.deepEqual(c.predictors,[names[a],names[b]]);
     assert.equal(c.correlation_type,kind==='ρ'?'spearman':'pearson');
     assert.deepEqual(c.controls,[]);
   }else{
     assert.equal(c.target,names[b]);
     assert.deepEqual(c.predictors,[names[a]]);
   }
   click('#steps [data-step="4"]');
 }
 click('.ds-list [data-pair="'+result.pairs.indexOf(r)+'"]');
 assert.equal(q('.ds-detail .ds-analyze').textContent,'Pearson相関の設定へ');
 await submitPreset('.ds-detail .ds-analyze + .ds-analyze');
 const spearman=analyses.at(-1);
 assert.equal(spearman.method,'correlation');
 assert.equal(spearman.correlation_type,'spearman');
 assert.deepEqual(spearman.predictors,['x','y']);
 assert.deepEqual(spearman.controls,[]);
 click('#steps [data-step="4"]');
 for(const [i,p] of result.pairs.entries()){
   if(p.kind!=='ρ')continue;
   click('.ds-list [data-pair="'+i+'"]');
   assert.deepEqual(Array.from(d.querySelectorAll('.ds-detail .ds-analyze'),el=>el.textContent),
     ['Spearman順位相関の設定へ','群別分析の設定へ']);
   const count=analyses.length;
   await submitPreset('.ds-detail .ds-analyze + .ds-analyze');
   assert.equal(analyses.length,count+1);
   assert.equal(analyses.at(-1).method,'group');
   assert.deepEqual(analyses.at(-1).predictors,['順位']);
   assert.equal(analyses.at(-1).target,names[p.a===3?p.b:p.a]);
   click('#steps [data-step="4"]');
 }
 const mixed=result.pairs.findIndex(p=>p.kind==='V');
 click('.ds-list [data-pair="'+mixed+'"]');
 assert.equal(q('.ds-detail .ds-analyze').textContent,'クロス集計の設定へ');
 await submitPreset('.ds-detail .ds-analyze + .ds-analyze');
 assert.equal(analyses.at(-1).method,'group');
 assert.deepEqual(analyses.at(-1).predictors,['群']);
 assert.equal(analyses.at(-1).target,'順位');
 click('#steps [data-step="4"]');
 assert.equal(jobs,1);
 click('#steps [data-step="2"]');click('#label-delete');
 click('[data-use="1"]');
 const xType=q('[data-type="0"]');
 xType.value='ordinal';
 xType.dispatchEvent(new w.Event('change',{bubbles:true}));
 const PreviousWorker=w.Worker;
 w.Worker=class extends PreviousWorker{
   constructor(url){super(url);if(url.includes('data-structure'))throw Error('Worker unavailable');}
 };
 click('#variable-form .primary');await settle();
 assert.match(q('#structure').textContent,/Worker unavailable/);
 click(prediction);
 click('#structure [data-step="3"]');
 assert.equal(q('#steps [aria-current]').textContent,'5 分析');
 w.Worker=PreviousWorker;
 click('#steps [data-step="4"]');
 assert.equal(q(prediction).getAttribute('aria-pressed'),'true');
 assert.equal(jobs,1);
 let delayed;
 w.Worker=class extends PreviousWorker{
   postMessage(){delayed=this;}
   terminate(){this.stopped=true;}
 };
 click(relations);
 click(prediction);
 assert.equal(delayed.stopped,true);
 delayed.onmessage({data:{error:'stale'}});
 assert.doesNotMatch(q('#structure').textContent,/stale/);
 w.Worker=PreviousWorker;
 click(relations);
 assert.equal(d.querySelectorAll('.ds-card').length,3);
 assert.equal(jobs,2);
 const ordinalPair=q('.ds-list [data-pair][title*="順位"][title*="x"]');
 ordinalPair.click();
 assert.deepEqual(Array.from(d.querySelectorAll('.ds-detail .ds-analyze'),el=>el.textContent),
   ['Spearman順位相関の設定へ','クロス集計の設定へ']);
 await submitPreset('.ds-detail .ds-analyze + .ds-analyze');
 assert.equal(analyses.at(-1).method,'cross');
 assert.deepEqual(analyses.at(-1).predictors,['x']);
 assert.equal(analyses.at(-1).target,'順位');
 click('#steps [data-step="4"]');
 click('#steps [data-step="2"]');
 variables[3].category_count=21;
 const rankType=q('[data-type="3"]');
 rankType.value='category';
 rankType.dispatchEvent(new w.Event('change',{bubbles:true}));
 click('#variable-form .primary');await settle();
 click('.ds-card[title="順位"]');
 click('.ds-regression button');
 assert.match(q('#message').textContent,/2〜20カテゴリ/);
 assert.equal(q('#steps [aria-current]').dataset.step,'4');
 click('.ds-list [data-pair][title="群 × 順位"]');
 assert.deepEqual(Array.from(d.querySelectorAll('.ds-detail .ds-analyze'),el=>el.textContent),
   ['クロス集計の設定へ','コレスポンデンス分析の設定へ']);
 await submitPreset('.ds-detail .ds-ca');
 assert.equal(analyses.at(-1).method,'ca');
 assert.deepEqual(analyses.at(-1).predictors,['群']);
 assert.equal(analyses.at(-1).target,'順位');
 click('#steps [data-step="4"]');
 // The strongest pair starts on opposite corners in CSV order.
 const layout={revision:1,vars:result.vars,pairs:[
   {a:0,b:3,kind:'r',value:-.95,n:24},
   {a:0,b:2,kind:'η²',value:.4,n:24},
   {a:0,b:1,kind:'V',value:.31,n:24}
 ]};
 w.DataStructure.show(q('#structure'),{structure:layout},{filename:'layout.csv',rows:24},1);
 const distance=i=>Math.hypot(layout.points[0].x-layout.points[i].x,layout.points[0].y-layout.points[i].y);
 assert.ok(distance(3)<distance(2)&&distance(2)<distance(1));
 const cardOrder=()=>Array.from(layout.points,({x,y},i)=>({x,y,i})).sort((a,b)=>a.y-b.y||a.x-b.x).map(p=>p.i);
 click('.ds-order');
 assert.deepEqual(cardOrder(),[0,1,2,3]);
 const endpoints=()=>d.querySelectorAll('.ds-board g[data-pair="2"] circle');
 assert.equal(endpoints().length,2);
 assert.ok(Math.abs(+endpoints()[0].getAttribute('cx')-259)<.01);
 assert.ok(Math.abs(+endpoints()[1].getAttribute('cx')-341)<.01);
 assert.ok(+endpoints()[0].getAttribute('cy')>130);
 const hoverPath=q('.ds-board g path');
 click('.ds-list [data-pair="2"]');
 hoverPath.dispatchEvent(new w.MouseEvent('pointermove',{bubbles:true,clientX:100,clientY:100}));
 assert.equal(d.querySelectorAll('.ds-endpoint').length,2);
 assert.match(q('.ds-edge-tip').textContent,/r = -0.9500/);
 assert.equal(q('.ds-list .ds-linked').dataset.pair,'0');
 q('.ds-board g[data-pair="1"] path').dispatchEvent(new w.MouseEvent('pointermove',{bubbles:true}));
 assert.equal(d.querySelectorAll('.ds-list .ds-linked').length,1);
 assert.equal(q('.ds-list .ds-linked').dataset.pair,'1');
 q('.ds-board svg').dispatchEvent(new w.Event('pointerleave'));
 assert.equal(q('.ds-linked').dataset.pair,'2');
 q('.ds-board svg').dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 assert.equal(q('.ds-list .chosen').dataset.pair,'2');
 assert.equal(d.querySelectorAll('.ds-endpoint').length,0);
 assert.ok(q('.ds-edge-tip').hidden);
 const beforeHover=layout.selected;
 for(const id of [2,0]){
   q(`.ds-list [data-pair="${id}"] b`).dispatchEvent(new w.MouseEvent('pointerover',{bubbles:true}));
   assert.equal(d.querySelectorAll('.ds-board g.ds-active').length,1);
   assert.equal(q('.ds-board g.ds-active').dataset.pair,String(id));
   assert.equal(d.querySelectorAll('.ds-endpoint').length,2);
   assert.ok(q('.ds-board svg').classList.contains('ds-hover'));
   assert.ok(q('.ds-edge-tip').hidden);
   assert.equal(layout.selected,beforeHover);
 }
 q('.ds-list').dispatchEvent(new w.Event('pointerleave'));
 assert.equal(d.querySelectorAll('.ds-active,.ds-endpoint,.ds-hover').length,0);
 const nodes=d.querySelectorAll('.ds-board .ds-card');
 for(const [id,expected] of [[0,['0','1','2']],[1,['2']]]){
   nodes[id].dispatchEvent(new w.Event('pointerenter'));
   for(const selector of ['.ds-board g.ds-active','.ds-list .ds-linked']){
     assert.deepEqual(Array.from(d.querySelectorAll(selector),el=>el.dataset.pair).sort(),expected);
   }
   assert.equal(layout.selected,beforeHover);
   assert.ok(q('.ds-edge-tip').hidden);
   nodes[id].dispatchEvent(new w.Event('pointerleave'));
   assert.equal(d.querySelectorAll('.ds-active,.ds-endpoint,.ds-hover,.ds-linked').length,0);
 }
 const boardSvg=q('.ds-board svg');
 for(const [source,blank] of [
   ['.ds-board .ds-card',boardSvg],
   ['.ds-board g[data-pair="0"] path',q('.ds-scroll')],
   ['.ds-list button[data-pair="2"] b',q('.ds-size')]
 ]){
   q(source).dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
   const selected=layout.selected;
   assert.ok(q('.ds-board .ds-active'));
   blank.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
   assert.equal(d.querySelectorAll('.ds-active,.ds-linked,.ds-endpoint,.ds-hover').length,0);
   assert.equal(layout.selected,selected);
 }
 for(const source of ['.ds-list button','.ds-board g']){
   const target=q(source+'[data-pair="0"]');
   target.dispatchEvent(new w.MouseEvent('pointerover',{bubbles:true}));
   target.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
   q('.ds-board g[data-pair="0"] path').dispatchEvent(new w.MouseEvent('pointermove',{bubbles:true}));
   boardSvg.dispatchEvent(new w.MouseEvent('pointermove'));
   q('.ds-list').dispatchEvent(new w.Event('pointerleave'));
   assert.ok(q('.ds-edge-tip').hidden);
   assert.equal(q('.ds-active').dataset.pair,'0');
   assert.equal(q('.ds-linked').dataset.pair,'0');
   assert.equal(d.querySelectorAll('.ds-endpoint').length,2);
   if(source.startsWith('.ds-list')){
     nodes[1].dispatchEvent(new w.Event('pointerenter'));
     nodes[1].dispatchEvent(new w.Event('pointerleave'));
   }else{
     q('.ds-board g[data-pair="1"] path').dispatchEvent(new w.MouseEvent('pointermove',{bubbles:true}));
     boardSvg.dispatchEvent(new w.Event('pointerleave'));
   }
   assert.equal(q('.ds-active').dataset.pair,'0');
   assert.equal(q('.ds-linked').dataset.pair,'0');
   assert.equal(d.querySelectorAll('.ds-endpoint').length,2);
   assert.equal(layout.selected,0);
 }
 for(const next of ['card','edge','list']){
   nodes[0].click();
   nodes[0].dispatchEvent(new w.Event('pointerleave'));
   boardSvg.dispatchEvent(new w.MouseEvent('pointermove'));
   boardSvg.dispatchEvent(new w.Event('pointerleave'));
   assert.equal(d.querySelectorAll('.ds-board .ds-active').length,3);
   assert.equal(d.querySelectorAll('.ds-list .ds-linked').length,3);
   if(next==='card')nodes[1].dispatchEvent(new w.Event('pointerenter'));
   if(next==='edge')q('.ds-board g[data-pair="2"] path').dispatchEvent(new w.MouseEvent('pointermove',{bubbles:true}));
   if(next==='list')q('.ds-list [data-pair="2"]').dispatchEvent(new w.Event('pointerover',{bubbles:true}));
   assert.equal(d.querySelectorAll('.ds-board .ds-active').length,1);
   assert.equal(q('.ds-board .ds-active').dataset.pair,'2');
   ({card:nodes[1],edge:boardSvg,list:q('.ds-list')})[next].dispatchEvent(new w.Event('pointerleave'));
   assert.equal(d.querySelectorAll('.ds-board .ds-active').length,3);
   assert.equal(d.querySelectorAll('.ds-list .ds-linked').length,3);
 }
 boardSvg.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 nodes[1].dispatchEvent(new w.Event('pointerenter'));
 nodes[1].dispatchEvent(new w.Event('pointerleave'));
 assert.equal(d.querySelectorAll('.ds-active,.ds-linked,.ds-endpoint').length,0);
 const doubleClickCard=i=>{
   for(const [type,detail] of [['click',1],['click',2],['dblclick',2]])
     nodes[i].dispatchEvent(new w.MouseEvent(type,{bubbles:true,detail}));
 };
 const focusOnly=q('[data-filter=focus]');
 doubleClickCard(1);
 assert.ok(focusOnly.checked);
 assert.equal(d.querySelectorAll('.ds-board g').length,1);
 assert.equal(q('.ds-list button').dataset.pair,'2');
 doubleClickCard(2);
 assert.ok(focusOnly.checked);
 assert.equal(q('.ds-list button').dataset.pair,'1');
 doubleClickCard(2);
 assert.ok(!focusOnly.checked);
 assert.equal(d.querySelectorAll('.ds-board g').length,3);
 doubleClickCard(1);
 boardSvg.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 assert.ok(!focusOnly.checked);
 assert.equal(d.querySelectorAll('.ds-list button').length,3);
 assert.equal(d.querySelectorAll('.ds-active,.ds-linked,.ds-endpoint').length,0);
 assert.equal(q('[data-filter=center]').value,'1');
 nodes[0].click();
 boardSvg.dispatchEvent(new w.MouseEvent('click',{bubbles:true}));
 // Only a narrow gap remains between the two endpoints.
 layout.points[3]={x:390,y:130};
 click('[data-filter=labels]');
 assert.equal(endpoints().length,2);
 click('[data-filter=labels]');
 const leader=q('.ds-board g[data-pair="0"] line');
 assert.equal(leader.style.display,'');
 assert.ok(leader.hasAttribute('y2'));
 assert.ok(Math.abs(+leader.getAttribute('y2')-130)>=107 || +leader.getAttribute('x2')>=540);
 assert.equal(q('.ds-board g[data-pair="0"] text').style.display,'');
 // A third card covers the midpoint but leaves room along the diagonal.
 layout.points[0]={x:110,y:104};
 layout.points[3]={x:490,y:416};
 layout.points[1]={x:230,y:145};
 layout.points[2]={x:115,y:390};
 click('[data-filter=labels]');click('[data-filter=labels]');
 const moved=q('.ds-board g[data-pair="0"] text');
 assert.equal(d.querySelectorAll('.ds-board g[data-pair="0"] circle').length,2);
 assert.ok(moved.getAttribute('transform'));
 assert.equal(q('.ds-board g[data-pair="0"] line').style.display,'none');
 assert.ok(parseFloat(moved.getAttribute('transform').split(' ')[1])>252);
 click('.ds-order');
 click('.ds-hide');click('.ds-order');
 assert.equal(cardCount(),3);
 assert.deepEqual(cardOrder(),[1,2,3,0]);
 click('.ds-clear');click('.ds-reset');
 assert.ok(distance(3)<distance(2)&&distance(2)<distance(1));
 click('[data-filter=r]');
 click('.ds-reset');
 assert.ok(distance(2)<distance(1)&&distance(1)<distance(3));
 click('.ds-hide');click('.ds-reset');click('.ds-clear');
 assert.equal(new Set(layout.points.map(p=>p.x+','+p.y)).size,4);
 const bubble=d.createElement('div');
 w.StructureDetails(bubble,{name:'横',type:'ordinal',values:[1,1,1,1,2,3,null,1]},
   {name:'縦',type:'ordinal',values:[2,2,2,2,1,3,1,null]},String);
 const circles=Array.from(bubble.querySelectorAll('circle'));
 assert.equal(circles.length,3);
 assert.equal(+circles[0].getAttribute('r'),2*circles[1].getAttribute('r'));
 assert.match(bubble.textContent,/有効ペア数 6/);
 assert.match(bubble.querySelector('title').textContent,/横 = 1、縦 = 2：4件/);
 click('[data-filter=connected]');
 assert.equal(cardCount(),3);
 const level=q('[data-filter=level]');
 const slider=q('.ds-level');
 const slide=value=>{slider.value=value;slider.dispatchEvent(new w.Event('input'));};
 assert.equal(slider.value,'10');
 slide(1);
 assert.equal(level.value,'');
 assert.equal(q('.ds-limits').textContent,'|r|・|ρ| ≥ 0.12　η² ≥ 0.037　V ≥ 0.12');
 slide(0);
 assert.equal(level.value,'0');
 slide(15);
 assert.equal(q('.ds-limits').textContent,'|r|・|ρ| ≥ 0.40　η² ≥ 0.15　V ≥ 0.40');
 slide(20);
 assert.equal(level.value,'2');
 assert.equal(cardCount(),2);
 slide(10);
 assert.equal(level.value,'1');
 assert.equal(cardCount(),3);
 level.value='2';level.dispatchEvent(new w.Event('change'));
 assert.equal(slider.value,'20');
 assert.equal(cardCount(),2);
 click('[data-filter="η²"]');
 assert.equal(cardCount(),0);
 click('[data-filter=showAll]');
 assert.equal(cardCount(),4);
 click('[data-filter=showAll]');
 assert.equal(cardCount(),0);
 click('[data-filter=connected]');
 assert.equal(cardCount(),4);
 await settle();
 const fixture={viewpoint:'prediction'};
 const columns=['blank','fixed','rare'].map(name=>({name,type:'category',use:true}));
 const profiles=[{n:0,missing:10,levels:[]},{n:10,missing:0,levels:[['A',10]]},
   {n:10,missing:0,levels:[['A',8],['B',1],['C',1]]}];
 w.Observation.close();
 w.Observation.show(q('#structure'),fixture,{variables:columns,filename:'test',rows:10},1,
   {name:n=>n},null,async action=>action==='target_profiles'?profiles:{});
 await settle();
 for(const i of [0,1]){
   click(targetCard(i));
   assert.ok(q(confirmTarget).disabled);
 }
 click(targetCard(2));
 assert.match(q('#prediction-details').textContent,/多クラス分類.*80%.*最少クラス 1 件/s);
 assert.equal(q(confirmTarget).disabled,false);
 click(confirmTarget);
 assert.equal(fixture.prediction.target,'rare');
 assert.equal(d.querySelectorAll('.feature-card input:disabled').length,2);
 assert.equal(fixture.prediction.predictors.length,0);
 w.Observation.close();
 const configs={classification:{target:'rare',predictors:['fixed']},regression:{target:'x',predictors:['fixed']}};
 w.PredictionSettings.fromAnalysis(fixture,'classification',configs.classification,columns);
 w.Observation.show(q('#structure'),fixture,{variables:columns,filename:'test',rows:10},1,
   {name:n=>n},null,async action=>action==='target_profiles'?profiles:{});
 await settle();
 assert.equal(fixture.prediction.predictors.join(','),'fixed');
 assert.match(q('#prediction-guide').textContent,/全件同一値/);
 q('.feature-card input:checked').click();
 assert.equal(d.querySelectorAll('.feature-card input:disabled').length,2);
 assert.equal(fixture.prediction.predictors.length,0);
 w.Observation.close();
 const changed=[{name:'rare',type:'numeric'},{name:'x',type:'numeric'}];
 w.PredictionSettings.revalidate(fixture,configs,changed,{regression:changed,classification:[]});
 assert.equal(fixture.prediction.target,null);
 assert.ok(w.PredictionSettings.isCleared(configs.classification));
 assert.equal(configs.regression.target,'x');
 const ordinalFixture={viewpoint:'prediction'};
 const labeled={name:n=>n,descriptive:{ordinal:true,target:'rating',value_labels:'低い,普通,高い'}};
 w.Observation.show(q('#structure'),ordinalFixture,{variables:[
   {name:'rating',type:'ordinal',use:true},{name:'many',type:'category',use:true},{name:'two',type:'category',use:true}
 ],filename:'labels',rows:10},1,labeled,null,async action=>action==='target_profiles'?[
   {n:10,missing:0,levels:[[1,3],[2,5],[3,2]]},profiles[2],{n:10,missing:0,levels:[['X',5],['Y',5]]}]:{});
 await settle();
 assert.deepEqual(Array.from(d.querySelectorAll('.target-card'),b=>b.dataset.columnIndex),['1','2','0']);
 click(targetCard(0));
 assert.match(q('#prediction-details tbody').textContent,/1 低い.*2 普通.*3 高い/s);
 click(confirmTarget);
 click('[data-select=none]');
 click('.release-target');
 assert.equal(ordinalFixture.prediction.target,null);
 assert.equal(ordinalFixture.prediction.predictors,null);
 click(confirmTarget);
 assert.equal(ordinalFixture.prediction.predictors.length,0);
 w.Observation.close();
 dom.window.close();
 console.log('Structure metrics, CSV, worker, filters, details, navigation and history OK');
}
run('dashboard').then(()=>run(true)).then(()=>run()).catch(e=>{console.error(e);process.exitCode=1;});
