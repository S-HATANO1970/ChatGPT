'use strict';
// 一時的な接続操作は設計情報・履歴には含めない。
let picking=false,pickSource=null;
function pairProblem(a,b){
 return linkError(a,b)||(linkFor(a.id,b.id)?'この変数ペアには既に関係があります。':'')
}
function sourceProblem(v){
 if(!v||v.identifier)return v?.identifier?'識別用変数には接続できません。':'変数を選択してください。';
 return ''
}
function markCandidates(a){
 board.classList.add('picking');
 cards.forEach((card,id)=>{
 const v=variableById(id);
 card.classList.toggle('sourceNode',a===v);
 card.classList.toggle('available',a?!pairProblem(a,v):!v.identifier)
 })
}
function clearMarks(){
 board.classList.remove('picking');
 cards.forEach(c=>c.classList.remove('available','sourceNode'))
}
function endPicking(){
 stopWire();
 if(!picking)return;
 picking=false;pickSource=null;clearMarks();
 $('pickBar').hidden=true;$('pickStart').closest('.strip').hidden=false;
 error('')
}
function startPicking(a=null){
 if(a&&sourceProblem(a))return error(sourceProblem(a));
 error('');picking=true;pickSource=a?.id??null;
 $('pickStart').closest('.strip').hidden=true;$('pickBar').hidden=false;
 const text=a?'「'+a.name+'」と接続する変数を選択してください。':'1つ目の変数を選択してください。';
 $('pickPrompt').textContent=text;$('pickPrompt').title=text;
 markCandidates(a);
 if(!board.querySelector('.available'))error(a?'接続できる相手がありません。別の変数を追加するか、既存の関係を確認してください。':'識別用を除く変数を追加してください。')
}
function pickNode(v){
 if(!pickSource)return startPicking(v);
 createLink(variableById(pickSource),v)
}
function createLink(a,b,fromDialog=false,target=.7){
 const msg=pairProblem(a,b);
 if(msg){if(fromDialog)$('dialogReason').textContent=msg;else error(msg);return false}
 endPicking();
 const r=groupVar(a)&&groupVar(b)?newCat(a,b):groupVar(a)?newGroup(a,b):groupVar(b)?newGroup(b,a):newLink(a.id,b.id,target);
 if(isCat(r)){r.mode='table';r.target=.3}
 if(isGroup(r)&&variableById(r.variableIds[0]).type==='ordinal'){setGroupMode(r,'spearman');r.target=.5}
 record();relationships.push(r);selectLink(relationships.length-1,fromDialog);historyButtons();
 if(fromDialog){
 const outside=[a,b].some(v=>{
 const p=bounds(v.id),z=viewport.zoom;
 return p.x*z+viewport.x<0||p.y*z+viewport.y<0||(p.x+p.w)*z+viewport.x>board.clientWidth||(p.y+p.h)*z+viewport.y>board.clientHeight
 });
 if(outside)fit()
 }
 return true
}
function linkOption(v,i,reason){
 return '<option value="'+i+'" '+(reason?'disabled':'')+'>'+esc(v.name)+'（'+types[v.type]+'）'+esc(reason?' — '+reason:'')+'</option>'
}
function openLinkDialog(){
 endPicking();error('');
 const vars=design.variables;
 const available=vars.filter(v=>!v.identifier);
 const degrees=new Map();
 for(const r of relationships)for(const id of r.variableIds)degrees.set(id,(degrees.get(id)||0)+1);
 const reasons=vars.map(v=>sourceProblem(v)||((degrees.get(v.id)||0)>=available.length-1?'接続できる相手がありません。':''));
 $('varA').innerHTML=vars.map((v,i)=>linkOption(v,i,reasons[i])).join('');
 $('varA').selectedIndex=index>=0&&!reasons[index]?index:reasons.findIndex(r=>!r);
 updatePartner();$('linkDialog').showModal()
}
function updatePartner(){
 const vars=design.variables,a=vars[$('varA').selectedIndex];
 const reasons=vars.map(v=>pairProblem(a,v));
 $('varB').innerHTML=vars.map((v,i)=>linkOption(v,i,reasons[i])).join('');
 $('varB').selectedIndex=reasons.findIndex(r=>!r);
 validatePartner()
}
function validatePartner(){
 const vars=design.variables,a=vars[$('varA').selectedIndex],b=vars[$('varB').selectedIndex];
 const msg=!a?'接続できる組み合わせがありません。識別用を除く未接続のペアが必要です。':pairProblem(a,b);
 const cat=!msg&&groupVar(a)&&groupVar(b),mixed=!msg&&!cat&&(groupVar(a)||groupVar(b));
 $('pairType').textContent=msg?'—':ordinalPair(a,b)?'Spearman順位相関（ρ）':cat?'カテゴリー間の関連（CramérのV）':mixed?(a.type==='ordinal'||b.type==='ordinal'?'Spearman順位相関（ρ）':'群間差（η²）'):'Pearsonの積率相関係数';
 $('dialogReason').textContent=msg||'追加後に目標を設定して調整できます。プレビューで適用するまでデータは変わりません。';
 $('addPair').disabled=!!msg
}
function submitLink(){
 const vars=design.variables;
 if(createLink(vars[$('varA').selectedIndex],vars[$('varB').selectedIndex],true))$('linkDialog').close()
}
// SVGとカードは同じ #world の論理座標を使用する。
function centerOf(id){
 const {x,y,w,h}=bounds(id);return {x:x+w/2,y:y+h/2}
}
function drawLinks(){
 if(workspace.hidden)return;
 const designed=$('showDesigned').checked?relationships:[];
 const obstacles=designed.length||netPairs.length?Array.from(cards.keys(),bounds):[],labels=[];
 const freeLabel=(x,y)=>!obstacles.some(p=>x>p.x-44&&x<p.x+p.w+44&&y>p.y-17&&y<p.y+p.h+17)&&!labels.some(p=>Math.abs(p.x-x)<84&&Math.abs(p.y-y)<30);
 function trace(r,i,seen){
 const showLabel=!seen||$('netLabels').checked||r===observedSelection;
 if(!r.variableIds.every(id=>cards.has(id)))return '';
 const [a,b]=r.variableIds.map(centerOf),dx=b.x-a.x,dy=b.y-a.y;
 const actual=seen?null:measurement(r);
 const selected=seen?r===observedSelection:activeLink===r.id,status=seen?'観測された関係':stateOf(r,actual);
 let x=(a.x+b.x)/2,y=(a.y+b.y)/2;
 // 隣接カードの間にラベル幅がなければ、短辺側へ線を折り出す。
 let path='M'+a.x+' '+a.y+' L'+b.x+' '+b.y;
 if(Math.abs(dx)<294&&Math.abs(dy)<200){
 const sign=y>158?-1:1;
 if(Math.abs(dx)>150){
 y=sign<0?Math.min(a.y,b.y)-110:Math.max(a.y,b.y)+110;
 path='M'+a.x+' '+a.y+' V'+y+' H'+b.x+' V'+b.y
 }else{
 x=Math.max(a.x,b.x)+155;
 path='M'+a.x+' '+a.y+' H'+x+' V'+b.y+' H'+b.x
 }
 }
 // 中間ノードや他のラベルに重なるときは、近くの空いた位置へ迂回する。
 const linked=seen&&linkFor(...r.variableIds);
 if((showLabel||linked)&&!freeLabel(x,y)){
 const mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
 search:for(let step=1;step<=16;step++){
 for(const [u,v] of [[0,1],[0,-1],[1,0],[-1,0],[1,1],[-1,1],[1,-1],[-1,-1]]){
 const cx=mx+u*step*24,cy=my+v*step*24;
 if(freeLabel(cx,cy)){x=cx;y=cy;path='M'+a.x+' '+a.y+' L'+x+' '+y+' L'+b.x+' '+b.y;break search}
 }
 }
 }
 if(showLabel||linked)labels.push({x,y});
 if(seen){
 const tag=showLabel?'<rect x="'+(x-40)+'" y="'+(y-13)+'" width="80" height="26" rx="9"/><text x="'+x+'" y="'+(y+4)+'">'+metricText(r)+'</text>':'';
 const badge=linked?'<g class="designMark" transform="translate('+(showLabel?x-40:x)+' '+y+')"><circle r="9" fill="#173d60" stroke="white" stroke-width="2"/><polygon points="0,-5 5,0 0,5 -5,0" fill="white"/></g>':'';
 return '<g data-observed="'+i+'" class="wire observed '+(selected?'selectedWire':'')+'" style="color:'+(isCat(r)?'#7738c9':isGroup(r)?'#d56a08':netColor(r.r))+';--weight:'+(1+4*Math.abs(r.r))+'px"><title>'+(linked?'設計済み ・ ダブルクリックで設計対象から外す':'ダブルクリックで設計対象に追加')+'　観測 '+esc(linkTitle(r))+'　'+metricText(r)+'　有効 '+r.n+' ペア</title><path class="hit" d="'+path+'"/><path class="stroke" d="'+path+'"/>'+tag+badge+'</g>'
 }
 const color=selected?'#5143cf':status==='目標達成'?'#06816e':status==='目標未達'?'#b66415':'#657b96';
 return '<g data-link="'+i+'" class="wire '+(selected?'selectedWire':'')+'" style="color:'+color+'"><title>ダブルクリックで設計対象から外す　'+esc(linkTitle(r))+'　'+status+'　実測 '+metricText(r,actual)+'</title><path class="hit" d="'+path+'"/><path class="stroke" d="'+path+'"/><rect x="'+(x-40)+'" y="'+(y-13)+'" width="80" height="26" rx="9"/><text x="'+x+'" y="'+(y+4)+'">'+metricText(r,actual)+'</text></g>'
 }
 const solid=designed.map((r,i)=>trace(r,i,false)).join('');
 const dashed=netPairs.map((r,i)=>trace(r,i,true));
 $('wireCount').textContent='破線 '+dashed.filter(Boolean).length+'本';
 const top=netPairs.indexOf(observedSelection);
 $('wires').innerHTML=dashed.filter((_,i)=>i!==top).reverse().join('')+solid+(dashed[top]||'');
}
function wireMove(e){
 const box=board.getBoundingClientRect(),port=cards.get(wire.id).querySelector('.port').getBoundingClientRect();
 const x=(port.left+port.width/2-box.left-viewport.x)/viewport.zoom;
 const y=(port.top+port.height/2-box.top-viewport.y)/viewport.zoom;
 $('rubber').setAttribute('d','M'+x+' '+y+' L'+(e.clientX-box.left-viewport.x)/viewport.zoom+' '+(e.clientY-box.top-viewport.y)/viewport.zoom)
}
function stopWire(){
 if(!wire)return;
 const ptr=wire.pointer;wire=null;
 if(board.hasPointerCapture(ptr))board.releasePointerCapture(ptr);
 $('rubber').removeAttribute('d');clearMarks()
}
function beginWire(e,id){
 const a=variableById(id);
 if(sourceProblem(a))return error(sourceProblem(a));
 error('');wire={id,pointer:e.pointerId,x:e.clientX,y:e.clientY,drag:false};board.setPointerCapture(e.pointerId);
 markCandidates(a)
}
board.addEventListener('pointerup',e=>{
 if(wire?.pointer!==e.pointerId)return;
 const a=variableById(wire.id),dest=document.elementFromPoint(e.clientX,e.clientY)?.closest('.node');
 const drag=wire.drag||Math.hypot(e.clientX-wire.x,e.clientY-wire.y)>=5;
 stopWire();
 if(!drag)startPicking(a);
 else if(dest)createLink(a,variableById(dest.dataset.id))
});
board.addEventListener('pointercancel',stopWire);
document.addEventListener('keydown',e=>{
 if(e.key==='Escape')endPicking();
 if(e.key==='Delete'&&!picking&&!wire&&activeLink&&!workspace.hidden&&!document.querySelector('dialog[open]')&&!e.target.closest('input,textarea,select'))removeLink()
});
function relationEditor(r){
 if(isCat(r))return catEditor(r);
 if(isGroup(r))return groupEditor(r);
 const [,b]=endpoints(r),vars=r.variableIds.map(variableById);
 const [x,y]=vars,p=pearson(current(x),current(y));
 $('editor').innerHTML='<h2>関係の詳細</h2><div class="pad relationForm"><strong>'+esc(linkTitle(r))+'</strong><small>Pearsonの積率相関係数 ・ 方向なし</small>'+
 (p.n?scatter('designedScatter',p,x,y,'現在のデータの散布図'):'')+
 '<label>目標相関係数<input id="targetR" type="number" min="-1" max="1" step="0.001" value="'+fmt(r.target)+'" oninput="configureLink(this)"></label>'+
 '<input type="range" aria-label="目標相関係数" id="rangeR" min="-1" max="1" step="0.001" value="'+fmt(r.target)+'" oninput="configureLink(this)">'+
 '<label>許容誤差<input id="toleranceR" type="number" min="0" max="2" step="0.001" value="'+fmt(r.tolerance)+'" oninput="configureLink(this)"></label>'+
 '<div id="relationState"></div><button class="primary" id="adjustButton" onclick="openJoint()">関係を同時調整</button>'+
 '<details class="pairOptions"><summary>調整の詳細</summary><div><label>優先して調整する変数<select id="adjustR" onchange="configureLink(this)">'+optionsFor(vars.map(v=>v.name),vars.indexOf(b))+'</select></label>'+
 '<div id="rExtra"></div></div></details><button onclick="removeLink()">関係を削除</button></div>';
 relationStatus()
}
function configureLink(el){
 const r=activeRelation(),v=el.id==='adjustR'?+el.value:el.valueAsNumber;
 const max=el.id==='toleranceR'?2:1;
 if(!finite(v)||v>max||v<(max===2?0:-1)){
 el.setCustomValidity('指定範囲を確認してください。');$('adjustButton').disabled=$('saveTarget').disabled=true;$('saveTargetStatus').textContent='';
 $('relationState').textContent=max===2?'許容誤差は0～2で指定してください。':'目標相関係数は −1～1 で指定してください。';return
 }
 el.setCustomValidity('');
 record(el.id==='adjustR'?null:el);
 if(el.id==='adjustR')r.adjustVariableId=r.variableIds[v];
 else if(el.id==='toleranceR')r.tolerance=v;
 else{r.target=v;if(el.id==='rangeR'){$('targetR').value=fmt(v);$('targetR').setCustomValidity('')}else $('rangeR').value=v}
 linkList();drawLinks();relationStatus()
}
function relationStatus(){
 const r=activeRelation(),[a,b]=endpoints(r),p=measurement(r);
 const invalid=!validDecimal($('targetR'))||!validDecimal($('toleranceR'));
 const status=stateOf(r);
 let html='<p class="pill '+(status==='目標達成'?'':'warn')+'">'+status+'</p>';
 if(invalid)html+='<p class="warn">目標値または許容誤差が範囲外です。</p>';
 if(!p.missing)html+='<small>今回のデータ ・ '+executionLabel(r)+'</small><br><b>現在の r　'+rText(p.r)+'</b><p>有効ペア '+p.n+' 件</p>';
 if(p.reason)html+='<p>'+p.reason+'</p>';
 else{
 if(!p.range){const {min,max}=rangeOf(pearson(current(a),current(b)));p.range={min,max}}
 const {min,max}=p.range;
 html+='<p>絶対誤差　'+fmt(Math.abs(p.r-r.target))+'</p><details><summary>並べ替えのみの到達範囲</summary><p>'+rText(min)+' ～ '+rText(max)+'</p>通常の相関調整はこの範囲を超えて値を再構成できます。</details>';
 if(p.n===2)html+='<small>2件の相関は −1 または 1 に限られます。</small>'
 }
 if(locked(b))html+='<p class="notice">「'+esc(b.name)+'」は固定変数です。調整を適用すると固定値も更新します。</p>';
 $('relationState').innerHTML=html;
 $('rExtra').replaceChildren();
 adjustmentAction($('adjustButton'),$('relationState'),r,invalid?'目標は−1～1、許容誤差は0～2で入力してください。':'',$('rExtra'))
}

