'use strict';
const pairCache=new WeakMap();
// 観測結果は表示専用。列配列の差し替えで既存の WeakMap キャッシュが失効する。
let netPairs=[],observedSelection=null,networkCache=null;
// 水準だけの切り替えでは直前の観測結果を再利用し、一覧と破線に同じ netPairs を渡す。
let networkSources=null;
const networkLevels={
 weak:{label:'弱い関連も表示',correlation:.10,eta:.03,v:.10},
 standard:{label:'標準',correlation:.30,eta:.10,v:.30},
 strong:{label:'強い関連のみ',correlation:.50,eta:.20,v:.50}
};
function levelLimits(level){
 return '|r|・|ρ| ≥ '+fmt(level.correlation)+'　η² ≥ '+fmt(level.eta)+'　V ≥ '+fmt(level.v)
}
$('netLevels').innerHTML=Object.entries(networkLevels).map(([key,level])=>
 '<label title="'+levelLimits(level)+'"><input type="radio" name="netLevel" value="'+key+'"'+(key==='standard'?' checked':'')+'><span>'+level.label+'</span></label>'
).join('');
function meetsNetworkLevel(p,level){
 if(isRank(p))return Math.abs(p.r)+1e-14>=level.correlation;
 const min=isCat(p)?level.v:isGroup(p)&&!isRank(p)?level.eta:level.correlation;
 return (isCat(p)||isGroup(p)&&!isRank(p)?p.r:Math.abs(p.r))+1e-14>=min
}
function diagramLevel(){
 return networkLevels[$('netLevels').querySelector(':checked').value]
}
function networkPairs(){
 const vars=design.variables.filter(canPair),cols=vars.map(current);
 if(networkCache&&cols.length===networkCache.cols.length&&vars.every((v,i)=>networkCache.ids[i]===v.id&&cols[i]===networkCache.cols[i]))return networkCache;
 const pairs=[];
 let unavailable=0;
 for(let i=0;i<vars.length;i++)for(let j=i+1;j<vars.length;j++){
 const p=pairSummary(cols[i],cols[j]);
 if(!finite(p.r)){unavailable++;continue}
 pairs.push({variableIds:[vars[i].id,vars[j].id],r:p.r,n:p.n})
 }
 pairs.sort((a,b)=>Math.abs(b.r)-Math.abs(a.r));
 return networkCache={ids:vars.map(v=>v.id),cols,pairs,unavailable,total:vars.length*(vars.length-1)/2}
}
function networkList(levelOnly=false){
 const on=$('showObserved').checked;
 $('networkOptions').hidden=$('observedGroup').hidden=!on;
 const designed=$('showDesigned').checked;
 $('designGroup').hidden=!designed;
 netPairs=[];
 if(!on){observedSelection=networkSources=null;return}
 if(!levelOnly||!networkSources){
 const empty={pairs:[],total:0,unavailable:0};
 networkSources={
 pearson:$('netPearson').checked?networkPairs():empty,
 mixed:$('netGroups').checked?mixedNetwork():empty,
 cats:$('netCats').checked?catNetwork():empty
 }
 }
 const {pearson:{pairs,total,unavailable},mixed,cats}=networkSources;
 const level=diagramLevel(),sign=$('netSign').value;
 $('netLimits').textContent=levelLimits(level);
 const focus=$('netFocus').checked,center=selected();
 const visible=p=>meetsNetworkLevel(p,level)&&(!focus||p.variableIds.includes(center?.id))&&(!designed||!linkFor(...p.variableIds));
 netPairs=pairs.filter(p=>(sign==='all'||(sign==='pos'?p.r>0:p.r<0))&&visible(p))
 .concat(mixed.pairs.filter(p=>visible(p)&&(!isRank(p)||sign==='all'||(sign==='pos'?p.r>0:p.r<0))),cats.pairs.filter(p=>visible(p)&&(!isRank(p)||sign==='all'||(sign==='pos'?p.r>0:p.r<0))));
 const eligibleCount=netPairs.length;
 if($('netHidePerfect').checked)netPairs=netPairs.filter(p=>1-Math.abs(p.r)>1e-12);
 const hiddenPerfect=eligibleCount-netPairs.length;
 observedSelection=netPairs.find(p=>p.variableIds.every((id,i)=>observedSelection?.variableIds[i]===id))||null;
 const info=!data?'データを生成するかCSVを読み込んでください。':focus&&(!center||center.identifier)?'識別用以外の変数を選択してください。':!(total+mixed.total+cats.total)?'対象ペアがありません。':'';
 $('netCount').textContent='一覧 '+netPairs.length+'関係 ／ 全'+(total+mixed.total+cats.total)+'ペア（計算不可 '+(unavailable+mixed.unavailable+cats.unavailable)+(hiddenPerfect?'・完全一致で非表示 '+hiddenPerfect:'')+'） '+info;
 $('designedKey').hidden=designed;
 $('observedList').innerHTML=netPairs.map((p,i)=>{
 const linked=linkFor(...p.variableIds);
 return '<button class="linkRow '+(p===observedSelection?'chosen':'')+'" title="'+(linked?'ダブルクリックで設計対象から外す':'ダブルクリックで設計対象に追加')+'" onclick="relationClick(event,true,'+i+',true)"><b>'+esc(linkTitle(p))+'</b><small style="color:'+(isCat(p)?'#7738c9':isGroup(p)?'#b45000':netColor(p.r))+'">'+metricText(p)+'　有効 '+p.n+' ペア</small>'+(linked?'<span class="pill">◆ 設計済み</span>':'')+'</button>'
 }).join('')||'<small>該当する観測関係がありません。'+(designed?'設計済みのペアは除外します。':'')+'</small>'
}
const netColor=r=>r<0?'#bf3848':r>0?'#1764bd':'#64748b';
function inspectPair(i,center=false){
 const pair=netPairs[i];if(!pair)return;
 endPicking();activeLink=null;observedSelection=pair;error('');fold('R',false);
 if(!$('netFocus').checked){index=-1;cards.forEach(c=>c.classList.remove('active'))}
 listView();editor();$('editor').scrollTop=0;
 if(center&&pair.variableIds.some(id=>{
 const p=bounds(id),v=viewport;
 return p.x*v.zoom+v.x<0||p.y*v.zoom+v.y<0||(p.x+p.w)*v.zoom+v.x>board.clientWidth||(p.y+p.h)*v.zoom+v.y>board.clientHeight
 }))fit();
 drawLinks()
}
function toggleObserved(pair){
 const linked=linkFor(...pair.variableIds);
 if(linked){
 removeLink(linked.id);
 const i=netPairs.findIndex(p=>p.variableIds.every(id=>touches(linked,id)));
 if(i>=0)inspectPair(i);
 return
 }
 const [a,b]=pair.variableIds.map(variableById);
 createLink(a,b,false,pair.r)
}
function observedEditor(pair){
 renderObservedDetails(pair);
 if(linkFor(...pair.variableIds)){
 const button=$('promotePair');
 button.textContent='◆ 設計済み ・ 設計対象から外す';
 button.onclick=()=>toggleObserved(pair)
 }
}
function renderObservedDetails(pair){
 if(isCat(pair))return catEditor(pair,true);
 if(isGroup(pair))return groupEditor(pair,true);
 const [a,b]=pair.variableIds.map(variableById),p=pearson(current(a),current(b));
 $('editor').innerHTML='<h2>観測された関係</h2><div class="pad"><h3 style="overflow-wrap:0.01where">'+esc(linkTitle(pair))+'</h3><p>Pearsonの積率相関係数</p><b>実測 r = '+rText(p.r)+'</b><p>有効ペア数 '+p.n+'　決定係数 r² = '+fmt(p.r*p.r)+'</p>'+scatter('netPlot',p,a,b,'散布図と回帰直線')+'<p class="note">相関は因果関係を示すものではありません。実測値を目標に登録しても、データは変わりません。</p><button class="primary" id="promotePair">この関係を設計対象に追加</button></div>';
 $('promotePair').onclick=()=>createLink(a,b,false,p.r)
}
$('network').oninput=e=>{
 if(['ordinalMetric','ordinalPairMetric'].includes(e.target.id))return switchOrdinalMetric(e.target.value,false,e.target.id);
 const before=observedSelection;
 networkList(e.target.name==='netLevel');drawLinks();
 if(before&&!observedSelection)editor()
};

function measurement(r){
 if(isCat(r))return catMeasure(r);
 if(isGroup(r))return groupMeasure(r);
 const [a,b]=endpoints(r);return pairSummary(current(a),current(b))
}
function pairSummary(x,y){
 if(!x||!y)return pearson(x,y);
 let cache=pairCache.get(x);
 if(!cache){cache=new WeakMap();pairCache.set(x,cache)}
 if(!cache.has(y)){
 const {n,r:value,reason}=pearson(x,y);cache.set(y,{n,r:value,reason})
 }
 return cache.get(y)
}
function stateOf(r,p=measurement(r)){
 if(isCat(r))return catState(r,p);
 if(isGroup(r))return groupState(r,p);
 return p.missing?'データ未生成':p.reason?'計算不可':meets(p.r,r.target,r.tolerance)?'目標達成':'目標未達'
}
function executionLabel(r){
 return data?.adjustedLinks?.includes(r.id)?'調整履歴あり':'未調整'
}
function linkList(){
 networkList();
 $('jointAside').hidden=!relationships.length;
 $('jointAside').title='設定済みの関係をまとめて調整します。必要に応じてデータを生成します。';
 $('linkCount').textContent=relationships.length;
 $('linkList').innerHTML=relationships.map((r,i)=>{
 const p=measurement(r),status=stateOf(r,p)+(p.reason?'':' ・ '+effectText(r,p))+(targetSaved(r)?' ・ 一時保存済み':'');
 if(isCat(r))return '<button class="linkRow '+(r.id===activeLink?'chosen':'')+'" title="ダブルクリックで設計対象から外す" onclick="relationClick(event,false,'+i+',true)"><b>カテゴリー間の関連　'+esc(linkTitle(r))+'</b><small>'+(r.mode==='table'?'目標表':'目標 '+wholeKind(r)+' '+fmt(r.target))+'　実測 '+wholeValue(r,p)+'</small><span class="pill">'+status+'</span></button>';
 if(isGroup(r))return '<button class="linkRow '+(r.id===activeLink?'chosen':'')+'" title="ダブルクリックで設計対象から外す" onclick="relationClick(event,false,'+i+',true)"><b>'+(isRank(r)?'順位相関':'群間差')+'　'+esc(linkTitle(r))+'</b><small>'+groupCaption(r)+'</small><span class="pill">'+status+'</span></button>';
 return '<button class="linkRow '+(r.id===activeLink?'chosen':'')+'" title="ダブルクリックで設計対象から外す" onclick="relationClick(event,false,'+i+',true)"><b>相関　'+esc(linkTitle(r))+'</b><small>目標 r '+goalText(r.target)+'　実測 '+(p.missing?'—':rText(p.r))+'</small><span class="pill '+(status.startsWith('目標未達')?'warn':'')+'">'+status+'</span></button>'
 }).join('')||'<small>カード右上の接続ポイントをクリックするか、「＋ 追加」から変数を選べます。</small>'
}
function selectLink(i,center=false){
 endPicking();
 const r=relationships[i];if(!r)return;
 observedSelection=null;$('showDesigned').checked=true;
 if(!$('netFocus').checked||!touches(r,selected()?.id))index=-1;
 activeLink=r.id;fold('R',false);error('');
 cards.forEach((c,id)=>c.classList.toggle('active',id===selected()?.id));
 listView();editor();$('editor').scrollTop=0;
 if(center&& !workspace.hidden){
 const [a,b]=r.variableIds.map(bounds),v=viewport;
 const x=(a.x+b.x+a.w)/2,y=(a.y+b.y+a.h)/2;
 if(x*v.zoom+v.x<50||y*v.zoom+v.y<30||x*v.zoom+v.x>board.clientWidth-50||y*v.zoom+v.y>board.clientHeight-30)fit()
 }
 drawLinks()
}
function removeLink(id=activeLink){
 record();relationships=relationships.filter(r=>r.id!==id);activeLink=null;render()
}
