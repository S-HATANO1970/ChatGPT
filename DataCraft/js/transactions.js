'use strict';
// 編集トランザクション。元の列を保持し、検証した新しい列だけを差し替える。
let baseline=null,editLog=[],lastEdit=null,proposal=null,cell=null,editing=false;
let view={},work={},mapping=new Map(),levelRows=[];
const editVar=()=>data.design.variables[chart];
const ordinalValue=x=>integer(+x)&&String(+x)===String(x)?Number(x):String(x);
const ordered=x=>integer(x)||typeof x==='string'&&x.length>0;
const textValue=x=>x===null?'（欠損）':String(x);
const showValue=x=>x===null?'<span class="na">欠損</span>':esc(finite(x)?fmt(x):x);
function resetFilters(){view={};work={};page=0;editing=false;showOriginal=false}
function editGuard(v){
 const live=design.variables.find(x=>x.id===v.id);
 if(design.size!==data.design.size||!live||live.type!==v.type||live.method!==v.method)
 throw Error('行数・変数型・生成方法に未反映の変更があります。設計を戻すか、データ生成後に編集してください。');
 return live
}
function parseEdit(v,value){
 if(value===null)return null;
 const s=String(value);
 if(!s.length)throw Error('値を入力するか、欠損にする操作を選んでください。');
 if(v.type==='nominal')return s;
 if(v.type==='ordinal')return ordinalValue(s);
 if(v.type==='binary'&&!['0','1'].includes(s))throw Error('二値には 0 または 1 を指定してください。文字列を使う場合は名義尺度に変更してください。');
 if(!numeric(s)||v.type==='integer'&&!integer(+s))throw Error(types[v.type]+'に適合する値を入力してください。');
 return +s
}
// 識別用の編集では水準名と表示順だけを取得し、度数は集計しない。
function editLabels(v,col){
 if(!analyzable(v)){
 if(v.type==='binary')return [0,1];
 const labels=new Set(col.filter(x=>x!==null).map(x=>projection(v,x)));
 if(v.type!=='ordinal')return [...labels];
 return [...new Set([...(v.order||[]).filter(x=>labels.has(x)),...[...labels].sort((a,b)=>a-b)])]
 }
 const a=observed(v,col).levels.map(l=>l.label);
 if(locked(v))return a;
 const defined=categories(v).map(l=>l.label);
 return [...new Set([...(v.order||defined),...a,...defined])]
}
function freezeDefinition(v,order){
 const next={...identity(v),method:'fixed',identifier:!!v.identifier,...(v.identifierOnly?{identifierOnly:true}:{})};
 if(quantitative(v)&&flexBounds(v).some(finite))next.limits=flexBounds(v);
 if(v.type==='ordinal')next.order=order||v.order||v.levels?.map(l=>l.label)||[];
 if(v.type==='continuous'&&(v.displayDigits??v.digits)!=null)next.displayDigits=v.displayDigits??v.digits;
 return next
}
function logEdit(action,name,count){
 editLog=[{action,name,count},...editLog].slice(0,100)
}
function repaintEdit(){
 const top=$('analysis').scrollTop;
 render();results();$('analysis').scrollTop=top
}
function applyColumn(p,freeze){
 applyColumns([{p,freeze}],p.relationshipId?[p.relationshipId]:[])
}
function showAdjustmentResults(links){
 $('showObserved').checked=true;
 const active=activeRelation(),keep=isCat(active)&&links.includes(active.id);
 $('showDesigned').checked=true;
 if(!keep)activeLink=null
}
// 列ごとの検証と新しい定義の作成を先に済ませ、履歴には一回だけ記録する。
function applyColumns(changes,links,generated=null){
 const base=generated||data,liveDesign=generated?.design||design;
 const d={...base.design,variables:base.design.variables.slice()},columns=base.columns.slice();
 const variables=liveDesign.variables.slice(),newFixed=new Map(fixed),ids=new Set();
 if(generated)for(const [j,v] of d.variables.entries())if(locked(v))newFixed.set(v.id,base.columns[j]);
 for(const {p,freeze} of changes){
 const {j,v,before,after,order}=p;
 if(ids.has(v.id)||base.columns[j]!==before||base.design.variables[j]!==v)throw Error('表示が更新されました。変更内容を再確認してください。');
 const live=generated?v:editGuard(v);
 checkValues(v,after,liveDesign.size);
 const method=freeze||locked(v);
 const next=method?freezeDefinition(live,order):{...live};
 if(v.type==='ordinal')next.order=order;
 d.variables[j]=method?freezeDefinition(v,order):{...v,...(v.type==='ordinal'?{order}:{})};
 if(p.groupOrder&&method){next.order=p.groupOrder;d.variables[j].order=p.groupOrder}
 if(method&&p.retainLevels)next.retainLevels=d.variables[j].retainLevels=true;
 columns[j]=after;variables[liveDesign.variables.indexOf(live)]=next;
 if(method)newFixed.set(v.id,after);
 ids.add(v.id)
 }
 if(!ids.size&&!generated)return;
 const updated={...base,design:d,columns,edited:[...new Set([...(base.edited||[]),...ids])]};
 if(links.length)updated.adjustedLinks=[...new Set([...(base.adjustedLinks||[]),...links])];
 record();if(generated){showOriginal=false;resetFilters();page=0;chart=Math.max(0,index)}
 design={...liveDesign,variables};fixed=newFixed;data=updated;
 if(links.length)showAdjustmentResults(links);
 lastEdit=null;
 for(const {p} of changes){
 if(changes.length===1)lastEdit={id:p.v.id,before:p.before,v:p.v};
 logEdit(p.action,p.v.name,p.count)
 }
 repaintEdit()
}
function plan(j,after,action,order){
 const v=data.design.variables[j],before=data.columns[j];
 editGuard(v);checkValues(v,after,data.design.size);
 let count=0;
 for(let i=0;i<before.length;i++)if(before[i]!==after[i])count++;
 if(v.type==='ordinal'){
 const labels=new Set(after.filter(x=>x!==null).map(ordinalValue));
 const prior=analyzable(v)?observed(v,before).levels.map(l=>l.label):editLabels(v,before);
 order=[...new Set([...(order||prior),...labels])].filter(x=>labels.has(x));
 if(!count&&JSON.stringify(order)===JSON.stringify(prior))throw Error('変更箇所がありません。')
 }else if(!count)throw Error('変更箇所がありません。');
 return {v,j,before,after,action,order,count}
}
function saveBase(){
 if(!data)return;
 if(baseline&&!confirm('現在のデータセットを新しい復元ポイントとして保存します。以前の復元ポイントは上書きされます。'))return;
 record();baseline={...data,createdAt:new Date().toISOString()};logEdit('復元ポイントを作成','全列',data.columns.length);results()
}
function baseIndex(v){return baseline?.design.variables.findIndex(x=>x.id===v.id)??-1}

function columnRestore(v,inDesign=false){
 const csv=source(v),hasPoint=baseIndex(v)>=0;
 if(!csv&&!hasPoint)return '';
 const j=inDesign?data?.design.variables.findIndex(x=>x.id===v.id):chart;
 const csvAction=inDesign?"setMethods([selected()],'fixed',true)":"restoreColumn(true)";
 const pointOK=hasPoint&&baseline.design.size===design.size&&j>=0;
 return '<div class="columnRestore" role="group" aria-label="この変数の値を復元"><strong>この変数の値を復元</strong>'+
 (csv?'<button onclick="'+csvAction+'" '+(csv.length!==design.size?'disabled':'')+'>CSV読み込み時の値に戻す</button>':'')+
 (hasPoint?'<button onclick="restoreColumn(false,'+j+')" '+(pointOK?'':'disabled')+'>復元ポイントの値に戻す</button>':'')+
 (csv&&csv.length!==design.size?'<small>CSV読み込み時の値に戻すには '+csv.length+' 行が必要です。</small>':'')+
 (hasPoint&&!pointOK?'<small>復元ポイントと同じ行数（'+baseline.design.size+' 行）の現在のデータが必要です。</small>':'')+'</div>'
}
function restoreColumn(fromCSV,j=chart){
 attempt(()=>{
 const v=data.design.variables[j],live=editGuard(v),i=baseIndex(v);
 if(fromCSV){
 if(!source(v)||source(v).length!==design.size)throw Error('CSV読み込み時の行数と一致しません。');
 setMethods([live],'fixed',true);results();return
 }
 if(i<0||baseline.design.size!==design.size)throw Error('変数IDまたは行数が復元ポイントと一致しません。');
 if(!confirm('選択中の変数『'+live.name+'』を復元ポイント作成時の状態に戻します。他の変数は変更されません。\n値と型を復元し、変数名と生成方法は維持します。'))return;
 const b=baseline.design.variables[i],col=baseline.columns[i],def={...b,name:live.name,identifier:live.identifier},next=locked(live)?freezeDefinition(def):locked(b)?independent(def,col):structuredClone(def);
 checkValues(next,col,design.size);
 if(!confirmLinks(design.variables.map(x=>x===live?next:x)))return;
 record();design.variables[design.variables.indexOf(live)]=next;if(locked(next))fixed.set(v.id,col);syncColumnDefinition(next,col);
 relationships=keepLinksFor(design.variables);lastEdit=null;logEdit('復元ポイントの値に戻す',v.name,col.length);work={};repaintEdit()
 })
}
function restoreBase(){
 if(!baseline)return;
 const b=baseline.design,removed=design.variables.filter(v=>baseIndex(v)<0).map(v=>v.name);
 const live=new Map(design.variables.map(v=>[v.id,v]));
 const added=b.variables.filter(v=>!live.has(v.id)).map(v=>v.name);
 const toFix=b.variables.filter(v=>locked(v)&&live.has(v.id)&&!locked(live.get(v.id))).map(v=>live.get(v.id).name);
 const message=['データセット全体を復元ポイント作成時の状態に戻します。',
  b.size+' 行・'+b.variables.length+' 変数の値、型、列順とデータセット設定、生成方法を復元します。'];
 if(removed.length)message.push('削除する変数：'+removed.join('、'));
 if(added.length)message.push('追加する変数：'+added.join('、'));
 if(toFix.length)message.push('独立生成から固定に変更する変数：'+toFix.join('、'));
 if(!confirm(message.join('\n'))||!confirmLinks(b.variables))return;
 record();design=structuredClone(b);
 fixed=new Map(design.variables.flatMap((v,i)=>locked(v)?[[v.id,baseline.columns[i]]]:[]));
 data={design:structuredClone(design),columns:baseline.columns};positions=new Map([...positions].filter(([id])=>b.variables.some(v=>v.id===id)));
 relationships=keepLinksFor(design.variables);activeLink=null;gridMissing();chart=index=0;lastEdit=null;resetFilters();logEdit('全データを復元','全列',b.variables.length);repaintEdit()
}
function pointStatus(){
 if(!baseline)return '<small>復元ポイント未作成</small>';
 const date=typeof baseline.createdAt==='string'?new Date(baseline.createdAt):null;
 const pad=n=>String(n).padStart(2,'0');
 const when=date&&finite(date.getTime())?date.getFullYear()+'/'+pad(date.getMonth()+1)+'/'+pad(date.getDate())+' '+pad(date.getHours())+':'+pad(date.getMinutes())+' 作成':'作成日時不明';
 return '<span class="pointStatus">復元ポイント：'+when+'（'+baseline.design.size+'行・'+baseline.design.variables.length+'変数）</span>'
}
// 過去のプロジェクトに保存済みの操作名は表示時に読み替える。
const oldActions=new Map([['基準を保存','復元ポイントを作成'],['基準に全体復元','全データを復元'],['基準に復元','復元ポイントの値に戻す'],['CSV元データに復元','CSV読み込み時の値に戻す']]);
const actionTitle=l=>oldActions.get(l.action)??l.action;
function editTools(){
 const processed=editLog.some(l=>actionTitle(l)!=='復元ポイントを作成');
 return '<div class="editTools">'+
 '<div class="toolGroup" role="group" aria-label="操作履歴"><div class="row"><strong>操作履歴</strong>'+(processed?'<span class="pill warn">加工履歴あり・教材データ</span>':'')+'</div>'+
 '<div class="row"><button onclick="travel(false)" title="取り消す (Ctrl+Z)" '+(!past.length?'disabled':'')+'>↶ 取り消す</button><button onclick="travel(true)" title="やり直す (Ctrl+Y)" '+(!future.length?'disabled':'')+'>↷ やり直す</button>'+
 '<button onclick="historyDialog()">編集履歴（'+editLog.length+'）</button></div></div>'+
 '<div class="toolGroup datasetRestore" role="group" aria-label="データセット全体の保存・復元"><div class="row"><strong>データセット全体の保存・復元</strong>'+pointStatus()+'</div>'+
 '<div class="row"><button class="soft" title="現在のデータセットを後から復元できるように保存します。次回も使うにはプロジェクトを保存してください。" onclick="saveBase()" '+(!data?'disabled':'')+'>復元ポイントを作成</button>'+
 '<button onclick="restoreBase()" '+(!baseline?'disabled':'')+'>全データを復元</button></div></div></div>'
}






function historyDialog(){
 $('historyBody').innerHTML=editLog.length?table(['操作（新しい順）','変数','変更・処理件数'],editLog.map(l=>[actionTitle(l),l.name,l.count])):'編集履歴はありません。';
 $('historyDialog').showModal()
}
function validateSnapshot(c){
 if(!c?.design||!Array.isArray(c.columns)||!c.columns.length)throw Error('データが不正です。');
 validate(c.design);
 if(c.adjustedLinks!==undefined&&(!Array.isArray(c.adjustedLinks)||!c.adjustedLinks.every(named)))throw Error('相関調整の履歴が不正です。');
 if(c.columns.length!==c.design.variables.length||c.edited!==undefined&&(!Array.isArray(c.edited)||!c.edited.every(named)))throw Error('列数または編集情報が不正です。');
 c.design.variables.forEach((v,i)=>{
 const col=c.columns[i];checkValues(v,col,c.design.size);
 if(!locked(v)){
 if(quantitative(v)&&col.some(x=>x!==null&&!finite(projection(v,x))))throw Error(v.name+' の数値が不正です。');
 if(c.edited?.includes(v.id))return;
 const labels=quantitative(v)?null:new Set(categories(v).map(l=>l.label));
 if(col.filter(x=>x===null).length!==v.missing||labels&&col.some(x=>x!==null&&!labels.has(projection(v,x))))throw Error(v.name+' の現在値が生成時の定義に一致しません。')
 }
 })
}

