'use strict';
// 関係の定義は生成設計と別管理。達成状態は現在の列から導出する。
let relationships=[],activeLink=null,wire=null,analysisPair=[],corJob=null,corCandidate=null;
const variableById=id=>design.variables.find(v=>v.id===id);
const activeRelation=()=>relationships.find(r=>r.id===activeLink);
const canPair=v=>analyzable(v)&&quantitative(v);
const touches=(r,id)=>r.variableIds.includes(id);
const linkFor=(a,b)=>relationships.find(r=>touches(r,a)&&touches(r,b));
const linkTitle=r=>r.variableIds.map(id=>variableById(id)?.name||'未入力').join(' ― ');
const endpoints=r=>[r.variableIds.find(id=>id!==r.adjustVariableId),r.adjustVariableId].map(variableById);
const impacted=r=>relationships.filter(other=>other.id!==r.id&&touches(other,r.adjustVariableId));
// 目標は入力時から relationships に反映される。一時保存の印はこの設計を開いている間だけ保持。
const savedTargets=new Map();
function targetSignature(r){
 const {id,adjustVariableId,method,...target}=r;
 return JSON.stringify(target)
}
function targetSaved(r){
 return savedTargets.has(r.id)&&savedTargets.get(r.id)===targetSignature(r)
}
function adjustmentAction(button,box,r,problem,extra){
 button.onclick=openJoint;
 button.disabled=!!problem;
 if(!$('saveTarget'))button.insertAdjacentHTML('beforebegin','<button type="button" class="soft" id="saveTarget">関係を一時保存</button><small id="saveTargetStatus" role="status"></small>');
 const save=$('saveTarget'),status=$('saveTargetStatus');
 save.disabled=!!problem;
 status.textContent=!problem&&targetSaved(r)?'目標を一時保存済みです。':'';
 save.onclick=()=>attempt(()=>{
 if(!prepareTarget())return;
 validateLinks(design,[r]);
 savedTargets.set(r.id,targetSignature(r));
 linkList();
 status.textContent='目標を一時保存しました。データは変更していません。'
 });
 if(problem){const note=document.createElement('p');note.className='warn';note.textContent=problem;box.append(note)}
 extra.insertAdjacentHTML('beforeend','<p>同時調整では、変数ごとの変更許可を使います。全体調整の設定画面で対象と優先度を確認できます。</p>')
}
function prepareTarget(){
 const pending=$('editor').querySelector('#cAllocate[data-pending]');
 if(pending){
 if(pending.disabled)return false;
 pending.click()
 }
 return !$('saveTarget')?.disabled
}
function newLink(a,b,target=.7){
 return {id:crypto.randomUUID(),type:'pearson_correlation',variableIds:[a,b],adjustVariableId:b,target,tolerance:.1,method:'permutation'}
}
function correlationSample(){
 const d=blank();d.name='相関調整の練習';
 d.variables=[['身長',165,7],['体重',58,10],['睡眠時間',7,1],['運動時間',30,15],['健康スコア',50,10]].map(([name,mean,sd])=>variable(name,'continuous',{mean,sd}));
 const ids=d.variables.map(v=>v.id);
 d.relationships=[newLink(ids[0],ids[1]),newLink(ids[3],ids[4],.5),newLink(ids[2],ids[4],.3)];
 d.layout={nodes:Object.fromEntries(ids.map((id,i)=>[id,{x:[10,330,10,10,330][i],y:[10,10,230,450,340][i]}]))};
 return d
}
function linkError(a,b){
 if(!a||!b)return '接続先の変数がありません。';
 if(a===b)return '同じ変数には接続できません。';
 if(a.identifier||b.identifier)return '識別用変数には接続できません。';
 return ''
}
function validateLinks(d,links){
 if(!Array.isArray(links))throw Error('関係一覧が不正です。');
 const ids=new Set(),pairs=new Set(),vars=new Map(d.variables.map(v=>[v.id,v]));
 for(const r of links){
 if(!r||!named(r.id)||ids.has(r.id)||(!isCat(r)&&!isGroup(r)&&r.type!=='pearson_correlation')||r.method!=='permutation'||!Array.isArray(r.variableIds)||r.variableIds.length!==2||!touches(r,r.adjustVariableId))throw Error('関係のID・種類・接続設定が不正です。');
 const [a,b]=r.variableIds.map(id=>vars.get(id)),msg=linkError(a,b);
 if(isCat(r)?!groupVar(a)||!groupVar(b)||!validCat(r)||!trendCompatible(r,a,b):isGroup(r)?!groupVar(a)||!canPair(b)||!validGroup(r)||isRank(r)&&a.type!=='ordinal':!canPair(a)||!canPair(b))throw Error('関係の種類・変数型・目標設定を確認してください。');
 if(msg)throw Error(msg);
 if(!finite(r.target)||Math.abs(r.target)>1||!finite(r.tolerance)||r.tolerance<0||r.tolerance>2)throw Error('目標相関係数は −1～1、許容誤差は 0～2 で指定してください。');
 const key=JSON.stringify([...r.variableIds].sort());
 if(pairs.has(key))throw Error('同一ペアの関係が重複しています。');
 pairs.add(key);ids.add(r.id)
 }
}
function trendCompatible(r,a,b){
 if(isRank(r))return ordinalPair(a,b);
 if(!r.trend)return true;
 const {axis,items}=r.trend;
 return [a,b][axis].type==='ordinal'&&([b,a][axis].type==='ordinal')===(items[0].label===null)
}
function keepLinksFor(vars){
 const allowed=new Map(vars.map(v=>[v.id,v]));
 return relationships.filter(r=>{const [a,b]=r.variableIds.map(id=>allowed.get(id));return isCat(r)?groupVar(a)&&groupVar(b)&&trendCompatible(r,a,b):canPair(b)&&(isGroup(r)?groupVar(a)&&(!isRank(r)||a.type==='ordinal'):canPair(a))})
}
function confirmLinks(vars){
 const lost=relationships.length-keepLinksFor(vars).length;
 return !lost||confirm('変更すると対象外になる関係を '+lost+' 件削除します。変更を続けますか？')
}
