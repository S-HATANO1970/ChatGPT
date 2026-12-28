'use strict';
// 画面状態
let design=blank(),data=null,index=-1,page=0,tab=0,chart=0;
const selected=()=>design.variables[index];
function stale(d=design){
 return data&&(!Object.is(d.seed,data.design.seed)||JSON.stringify(d,(_,x)=>Number.isNaN(x)?'invalid-number':x)!==JSON.stringify(data.design))
}
function error(msg){$('error').textContent=msg;if(msg)$('error').scrollIntoView({block:'nearest'})}
function attempt(fn){error('');try{fn()}catch(e){error(e.message)}}
function replaceDesign(d,session={}){
 if((design.variables.length||data||design.name!=='Untitled'||design.size!==300||!design.includeId)&&!confirm('現在の設計、データ、操作履歴を置き換えますか？'))return;
 const {layout,relationships:links=[],globalOptions:opts={},...definition}=d;globalOptions=opts;
 savedTargets.clear();stopWire();observedSelection=networkCache=null;netPairs=[];relationships=links;activeLink=null;analysisPair=[];
 $('result').replaceChildren();$('batchItems').replaceChildren();
 design=definition;original=session.original??null;fixed=session.fixed??new Map();data=session.current??null;
 baseline=session.baseline??null;editLog=session.editLog??[];lastEdit=null;resetFilters();
 const ui=session.ui,validIndex=(n,max)=>integer(n)&&n>=0&&n<max?n:0;
 index=!d.variables.length||ui?.index===-1?-1:validIndex(ui?.index,d.variables.length);
 tab=validIndex(ui?.tab,7);chart=validIndex(ui?.chart,data?.columns.length||0);
 showOriginal=!!(original&&ui?.showOriginal);page=validIndex(ui?.page,Math.ceil((showOriginal?original.size:data?.design.size||0)/50));
 past.length=future.length=0;editTarget=null;mode(false);restoreLayout(layout);render();
 if(ui?.analysis){mode(true);chart=validIndex(ui.chart,data?.columns.length||0);results()}
 if(design.variables.some(v=>locked(v)&&!fixed.has(v.id)))error('設計のみのため固定値がありません。プロジェクトを読み込むか、独立生成に変更してください。');
 return true
}
function generateFromDesign(){
 if(relationships.length)openWhole(false,null,false,false,false,original&&data?design.size:null);
 else run(false)
}
function run(fresh){
 attempt(()=>{
 const d=structuredClone(design);
 if(fresh){do{d.seed=seed()}while(d.seed===design.seed||d.seed===data?.design.seed)}
 if(data?.edited?.some(id=>d.variables.some(v=>v.id===id&&!locked(v)))&&!confirm('独立生成のまま編集した値は生成によって置き換わります。続けますか？'))return;
 for(const v of d.variables)if(!locked(v))delete v.order;
 const generated=generate(d);
 record();showOriginal=false;
 resetFilters();lastEdit=null;data=generated;design=d;page=0;chart=Math.max(0,index);render();mode(true)
 })
}
function unique(base){let name=base,i=2;while(design.variables.some(v=>v.name===name))name=base+'_'+i++;return name}
// 行の抽出・補間では列の値を再生成しない。名前と自動IDの変更はそのまま反映できる。
function resizeDifferences(){
 const previous=data.design,rows=[],indices=new Set();
 const labels={seed:'乱数シード',type:'変数の型',method:'生成方法',missing:'欠損値数',distribution:'分布',mean:'平均値',sd:'標準偏差',min:'下限値',max:'上限値',digits:'小数桁数',probability:'出現確率（%）',levels:'水準',label:'水準名',weight:'重み',order:'水準の順序',identifier:'識別用',origin:'作成元',sourceId:'原本の列',limits:'範囲',observedBounds:'観測範囲',retainLevels:'水準の維持',identifierOnly:'識別専用'};
 function display(key,x){
 if(x==null)return '未指定';
 if(typeof x==='boolean')return x?'あり':'なし';
 const names={type:types,distribution:distributions,method:{fixed:'固定',independent:'独立生成'}}[key];
 return names?.[x]??(x===''?'（空欄）':String(x))
 }
 function compare(name,a,b,i,path='',skip=[]){
 for(const key of new Set([...Object.keys(a),...Object.keys(b)])){
 if(skip.includes(key)||Object.is(a[key],b[key]))continue;
 const x=a[key],y=b[key],title=path+(Array.isArray(a)||Array.isArray(b)?(+key+1)+'番目':labels[key]??key);
 if((x&&typeof x==='object')||(y&&typeof y==='object')){
 compare(name,x??{},y??{},i,title+'・');continue
 }
 rows.push([name,title,display(key,x),display(key,y)]);
 if(i>=0)indices.add(i)
 }
 }
 compare('全体',previous,design,-1,'',['name','size','includeId','variables']);
 const old=new Map(previous.variables.map((v,i)=>[v.id,{v,i}]));
 const common=design.variables.filter(v=>old.has(v.id));
 const ids=new Set(common.map(v=>v.id));
 const prior=previous.variables.filter(v=>ids.has(v.id));
 let k=0;
 design.variables.forEach((v,i)=>{
 const item=old.get(v.id),name=v.name||'変数 '+(i+1);
 if(!item){rows.push([name,'変数の追加','なし',types[v.type]]);indices.add(i);return}
 if(prior[k++].id!==v.id){rows.push([name,'列の順序',String(item.i+1),String(i+1)]);indices.add(i)}
 compare(name,item.v,v,i,'',['name'])
 });
 for(const v of previous.variables)if(!ids.has(v.id))rows.push([v.name,'変数の削除',types[v.type],'なし']);
 return {rows,indices}
}
function showResizeDifferences(){
 const {rows,indices}=resizeDifferences();
 $('resizePending').hidden=!rows.length;
 $('resizeDiff').innerHTML=rows.length?table(['変数','変更項目','現在のデータの設定','編集中の設定'],rows):'';
 $('resizeVariable').replaceChildren(...Array.from(indices,i=>new Option(design.variables[i].name||'変数 '+(i+1),i)));
 $('resizeVariable').hidden=$('resizeInspect').hidden=!indices.size
}
function inspectResizeVariable(){
 $('resizeDialog').close();mode(false);choose(+$('resizeVariable').value,true)
}
function generateBeforeResize(){
 const size=$('resizeSize').value,method=$('resizeMethod').value,previous=data;
 $('resizeDialog').close();run(false);
 if(data===previous)return;
 openResize();$('resizeSize').value=size;$('resizeMethod').value=method;updateResizeMethod()
}
function openResize(){
 if(!data){error('先にCSVを読み込むか、データを生成してください。');return}
 const dialog=$('resizeDialog');
 if(!dialog.open)dialog.showModal();
 try{
 const size=data.design.size;
 $('resizeCurrent').textContent=size.toLocaleString()+' 行';
 $('resizeSize').value=integer(design.size)&&design.size>0?design.size:size;
 const relationOption=$('resizeMethod').querySelector('[value="relation"]');
 if(relationOption)relationOption.hidden=!relationships.length;
 $('resizeMethod').value=relationships.length?'relation':'duplicate';
 showResizeDifferences();updateResizeMethod();
 $('resizeError').textContent='';
 $('resizeSize').select()
 }catch(err){$('resizeError').textContent=err.message}
}
function resizeRows(before,after,seedValue){
 const copies=Math.floor(after/before),extra=after%before;
 const rows=new Uint32Array(after);
 if(extra){
 const random=randomSource(seedValue),pool=Uint32Array.from({length:before},(_,i)=>i);
 // 端数分だけ非復元抽出し、元の行順に戻す。
 for(let i=0;i<extra;i++){
 const j=i+Math.floor(random()*(before-i));
 rows[copies*before+i]=pool[j];pool[j]=pool[i]
 }
 rows.subarray(copies*before).sort()
 }
 for(let i=0;i<copies*before;i++)rows[i]=i%before;
 return rows
}
function updateResizeMethod(){
 const canGrow=$('resizeSize').valueAsNumber>data.design.size;
 const synthetic=$('resizeMethod').querySelector('[value="synthetic"]');
 if(synthetic)synthetic.disabled=!canGrow;
 if(!canGrow&&$('resizeMethod').value==='synthetic')$('resizeMethod').value='duplicate';
 $('resizeMethod').disabled=!$('resizeSize').validity.valid;
 updateResizeAction()
}
function updateResizeAction(){
 const relation=$('resizeMethod').value==='relation',submit=$('resizeSubmit')||$('resizeDialog').querySelector('button[type="submit"]');
 if(submit)submit.textContent=relation?'指定した関係で候補を生成':'行数を変更';
 const pending=!$('resizePending').hidden;
 submit.disabled=pending&&!relation;
 $('resizeGenerate').hidden=!!relationships.length||$('generate').disabled||design.size!==data.design.size;
 if(pending)$('resizeGuide').textContent=relation?'編集中の設定で候補を生成します。適用前に結果を確認できます。':
 '行の複製・抽出と補間には現在のデータを使います。'+(relationships.length?'変更を反映するには「指定した関係から再生成」を選んでください。':
 $('resizeGenerate').hidden?('データ生成の前に設定を確認してください。'+$('generate').title):
 '下の「現在の行数でデータ生成」で独立生成の列を作り直すと、続けて行数を変更できます。固定列の値は維持されます。');
 if($('resizeMethodHelp'))$('resizeMethodHelp').hidden=!relation
}
function resizeSample(size,method='duplicate'){
 const before=data.design.size;
 const changes=resizeDifferences().rows;
 if(changes.length)throw Error('未反映の設定があります。'+changes[0].join(' ・ '));
 if(!integer(size)||size<1)throw Error('サンプルサイズは正の整数にしてください。');
 if(size*Math.max(1,design.variables.length)>10000000)throw Error('ブラウザのメモリ保護のため、変更後は1,000万セル以内にしてください。');
 if(size===before&&size===design.size)return;
 const synthetic=method==='synthetic'&&size>before;
 const rows=resizeRows(before,size,design.seed);
 const columns=data.columns.map(col=>Array.from(rows,i=>col[i]));
 const changed=synthetic?synthesizeRows(data,columns,rows.subarray(before)):new Set();
 if(synthetic&&!changed.size)throw Error('補間できる数値の組み合わせがありません。行の複製を選ぶか、追加する行数を増やしてください。');
 const d={...design,size,variables:design.variables.map((v,j)=>{
 if(locked(v))return v;
 let missing=0;
 for(const x of columns[j])if(x===null)missing++;
 return {...v,missing}
 })};
 const links=relationships.map(r=>{
 if(!isCat(r)||r.mode!=='table')return r;
 const total=catSum(r.cells.flat()),count=Math.round(total/before*size);
 return {...r,cells:total&&count?scaleGoal(r.cells,count):r.cells.map(row=>row.map(()=>0))}
 });
 validate(d);validateLinks(d,links);
 const newFixed=new Map(fixed);
 d.variables.forEach((v,j)=>{if(locked(v))newFixed.set(v.id,columns[j])});
 record();
 design=d;fixed=newFixed;relationships=links;
 const edited=[...new Set([...(data.edited||[]),...d.variables.filter(v=>!locked(v)&&changed.has(v.id)).map(v=>v.id)])];
 data={...data,design:structuredClone(d),columns,edited};
 resetFilters();lastEdit=null;
 logEdit(synthetic?'補間でサンプルサイズを拡張':'サンプルサイズ変更',before+' → '+size+' 行',Math.abs(size-before));
 render();if(workspace.hidden)results()
}
function submitResize(event){
 event.preventDefault();
 try{
 const size=$('resizeSize').valueAsNumber,method=$('resizeMethod').value;
 if(method==='relation'&&relationships.length){
 const w=makeWhole(true,false,size);
 showWhole(w);$('resizeDialog').close();
 if(!$('wholeStart').disabled)startWhole();
 return
 }
 resizeSample(size,method);
 $('resizeDialog').close()
 }catch(err){$('resizeError').textContent=err.message}
}
