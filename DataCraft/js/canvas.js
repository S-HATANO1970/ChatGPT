'use strict';
// キャンバスの座標と表示状態は生成条件から独立して管理
const board=$('board'),workspace=$('workspace'),cards=new Map();
const origin=()=>({x:0,y:0,zoom:1});
let viewport=origin(),positions=new Map(),gesture=null;
const past=[],future=[];
let editTarget=null;
function snapshot(){return {...structuredClone({design,index,positions,relationships,activeLink,globalOptions}),fixed:new Map(fixed),data,baseline,editLog,lastEdit}}
function historyButtons(){
 $('undo').disabled=!past.length;$('redo').disabled=!future.length
}
function record(el=null){
 if(el&&editTarget===el)return;
 editTarget=el;past.push(snapshot());if(past.length>80)past.shift();
 future.length=0;historyButtons()
}
document.addEventListener('focusout',()=>editTarget=null);
function travel(forward){
 endPicking();
 const from=forward?future:past,to=forward?past:future;
 if(!from.length||gesture)return;
 editTarget=null;to.push(snapshot());
 const id=data?.design.variables[chart]?.id;
 ({design,index,positions,relationships,activeLink,globalOptions,fixed,data,baseline,editLog,lastEdit}=from.pop());
 chart=Math.max(0,data?.design.variables.findIndex(x=>x.id===id)??0);resetFilters();render();if(workspace.hidden)results()
}
document.addEventListener('keydown',e=>{
 if(document.querySelector('dialog[open]')||e.target.closest('input,select,textarea,[contenteditable]')||!(e.ctrlKey||e.metaKey))return;
 const key=e.key.toLowerCase();
 if(key==='z'||key==='y'){e.preventDefault();travel(key==='y'||e.shiftKey)}
});
function mode(analysis){
 endPicking();
 if(!analysis){editing=false;work={}}else $('analysis').scrollTop=0
 workspace.hidden=analysis;$('analysis').hidden=!analysis;
 Array.from($('modes').children).forEach((b,i)=>{b.classList.toggle('active',i===Number(analysis));b.setAttribute('aria-pressed',b.classList.contains('active'))});
 if(!analysis)drawLinks();else stopWire();
 if(analysis){
 const i=data?.design.variables.findIndex(v=>v.id===selected()?.id);
 if(i>=0)chart=i;
 results()
 }
}
function fold(side,close=!workspace.classList.contains('hide'+side)){
 workspace.classList.toggle('hide'+side,close);
 $('split'+side).style.pointerEvents=close?'none':'';
 document.querySelector(side==='L'?'.strip button:first-child':'.strip button:last-child').setAttribute('aria-pressed',close)
}
for(const side of ['L','R']){
 const handle=$('split'+side);
 handle.onpointerdown=e=>{
 if(e.button!==0)return;
 e.preventDefault();handle.setPointerCapture(e.pointerId);
 const left=side==='L',prop=left?'--left':'--right';
 const start=handle.previousElementSibling.offsetWidth,room=$('center').clientWidth-320;
 const width=left?start:$('editor').offsetWidth;
 handle.onpointermove=m=>workspace.style.setProperty(prop,Math.max(left?210:280,Math.min(width+room,width+(m.clientX-e.clientX)*(left?1:-1)))+'px');
 handle.onlostpointercapture=()=>handle.onpointermove=null
 }
}
function transform(){
 const {x,y,zoom}=viewport;
 // 25～100%では当たり判定を画面上の32pxに保つ。全体表示でさらに縮む場合はカード幅内に収める。
 const world=$('world'),factor=Math.min(4,Math.max(.68,1/zoom)),compact=zoom<.72;
 world.classList.toggle('compact',compact);
 world.style.setProperty('--port-scale',factor);
 world.style.setProperty('--port-space',Math.max(36,(compact?21:31)*factor)+'px');
 world.style.setProperty('--port-inset',(compact?10*factor-16:1)+'px');
 world.style.setProperty('--port-top',(compact?Math.max(6,22-5*factor)-16:6)+'px');
 $('world').style.transform='translate('+x+'px,'+y+'px) scale('+zoom+')';
 board.style.backgroundSize=(22*zoom)+'px '+(22*zoom)+'px';
 board.style.backgroundPosition=x+'px '+y+'px';
 $('scale').textContent=Math.round(100*zoom)+'%'
}
function resetView(){viewport=origin();transform()}
function zoomBy(factor,x=board.clientWidth/2,y=board.clientHeight/2){
 if(gesture||wire)return;
 const v=viewport,zoom=Math.min(2,Math.max(.25,v.zoom*factor));
 viewport={zoom,x:x-(x-v.x)*zoom/v.zoom,y:y-(y-v.y)*zoom/v.zoom};transform()
}
board.addEventListener('wheel',e=>{
 e.preventDefault();
 const rect=board.getBoundingClientRect();
 zoomBy(e.deltaY<0?1.12:1/1.12,e.clientX-rect.left,e.clientY-rect.top)
},{passive:false});
function bounds(id){
 const card=cards.get(id);
 return {...positions.get(id),w:card.offsetWidth,h:card.offsetHeight}
}
function fit(){
 if(!cards.size)return resetView();
 let l=Infinity,t=Infinity,r=-Infinity,b=-Infinity;
 for(const id of cards.keys()){
 const {x,y,w,h}=bounds(id);
 l=Math.min(l,x);t=Math.min(t,y);r=Math.max(r,x+w);b=Math.max(b,y+h)
 }
 const W=board.clientWidth,H=board.clientHeight;
 const zoom=Math.min(1,(W-48)/(r-l),(H-48)/(b-t));
 viewport={zoom:Math.max(.001,zoom),x:(W-(l+r)*zoom)/2,y:(H-(t+b)*zoom)/2};transform()
}
function reveal(id){
 const {x,y,w,h}=bounds(id),v=viewport,W=board.clientWidth,H=board.clientHeight;
 if(x*v.zoom+v.x>=0&&(x+w)*v.zoom+v.x<=W&&y*v.zoom+v.y>=0&&(y+h)*v.zoom+v.y<=H)return;
 v.zoom=Math.min(v.zoom,(W-20)/w,(H-20)/h);
 v.x=W/2-(x+w/2)*v.zoom;v.y=H/2-(y+h/2)*v.zoom;transform()
}
function free(x,y){
 for(const p of positions.values())if(Math.abs(p.x-x)<220&&Math.abs(p.y-y)<225)return false;
 return true
}
function place(copy){
 const {x,y,zoom:z}=viewport;
 if(copy){
 for(const [dx,dy] of [[232,0],[0,232],[-232,0],[0,-232]])if(free(copy.x+dx,copy.y+dy))return {x:copy.x+dx,y:copy.y+dy};
 return {x:copy.x+32,y:copy.y+32}
 }
 const left=(16-x)/z,top=(16-y)/z;
 const right=(board.clientWidth-16-x)/z-204,bottom=(board.clientHeight-16-y)/z-165;
 const visible=Array.from(cards.keys(),bounds).filter(p=>p.x<=right+220&&p.x+p.w>=left-16&&p.y<=bottom+181&&p.y+p.h>=top-16);
 // 表示中のカードの端を候補にし、空きがなければ重なる面積が最小の場所を選ぶ
 function candidates(first,last,edges){
 const sorted=[...new Set([first,last,...edges.filter(a=>a>first&&a<last)])].sort((a,b)=>a-b);
 return sorted.length<=64?sorted:Array.from({length:64},(_,i)=>sorted[Math.round(i*(sorted.length-1)/63)])
 }
 const xs=candidates(left,right,visible.flatMap(p=>[p.x+p.w+20,p.x-224]));
 const ys=candidates(top,bottom,visible.flatMap(p=>[p.y+p.h+20,p.y-185]));
 let best={x:left,y:top},min=Infinity;
 for(const py of ys)for(const px of xs){
 let area=0;
 for(const p of visible){
 const w=Math.min(px+214,p.x+p.w+10)-Math.max(px-10,p.x-10);
 const h=Math.min(py+175,p.y+p.h+10)-Math.max(py-10,p.y-10);
 if(w>0&&h>0)area+=w*h;
 if(area>=min)break
 }
 if(!area)return {x:px,y:py};
 if(area<min){best={x:px,y:py};min=area}
 }
 return best
}
function gridMissing(){
 const cols=Math.max(1,Math.ceil(Math.sqrt(design.variables.length*board.clientWidth/Math.max(board.clientHeight,1))));
 const occupied=positions.size>0;
 let n=0;
 for(const v of design.variables)if(!positions.has(v.id)){
 let x,y;
 do{x=24+n%cols*232;y=24+Math.floor(n/cols)*230;n++}while(occupied&&!free(x,y));
 positions.set(v.id,{x,y})
 }
}
function alignNodes(){
 record();positions.clear();gridMissing();draw();fit()
}
function restoreLayout(layout){
 positions.clear();
 const valid=x=>finite(x)&&Math.abs(x)<=1e7;
 for(const {id} of design.variables){
 const p=layout?.nodes?.[id];
 if(valid(p?.x)&&valid(p?.y))positions.set(id,{x:p.x,y:p.y})
 }
 const incomplete=positions.size!==design.variables.length;
 gridMissing();draw();
 const v=layout?.viewport;
 if(!incomplete&&valid(v?.x)&&valid(v?.y)&&finite(v?.zoom)&&v.zoom>=.001&&v.zoom<=2){
 viewport={x:v.x,y:v.y,zoom:v.zoom};transform()
 }else fit()
}
function positionCard(id){
 const {x,y}=positions.get(id);
 cards.get(id).style.transform='translate('+x+'px,'+y+'px)'
}
const cardNumberFormat=new Intl.NumberFormat('en-US',{useGrouping:false,minimumFractionDigits:2,maximumFractionDigits:2});
const cardNumber=x=>finite(x)?cardNumberFormat.format(x).replace(/^-0\.00$/,'0.00'):'—';
function cardBody(v){
 const metric=(label,value)=>'<div class="metric"><span>'+label+'</span><strong>'+esc(value??'—')+'</strong></div>';
 let body='',extra='',missing=v.missing;
 if(!analyzable(v))body='統計分析の対象外';
 else if(locked(v))({body,extra='',missing}=fixedBody(v,metric));
 else if(quantitative(v)){
 body=metric('分布',distributions[v.distribution].split('（')[0]);
 if(v.distribution==='normal')body+=metric('平均値',cardNumber(v.mean))+metric('標準偏差',cardNumber(v.sd));
 if(v.min!==null||v.max!==null||v.distribution==='uniform')body+=metric('範囲',(v.min==null?'指定なし':cardNumber(v.min))+' ～ '+(v.max==null?'指定なし':cardNumber(v.max)))
 }else{
 const rows=categories(v);
 if(v.type!=='binary')extra='・'+rows.length+'水準';
 body=rows.slice(0,4).map(l=>'<div class="prob"><span title="'+esc(l.label)+'">'+esc(l.label)+'</span><i><em style="width:'+(finite(l.p)?Math.max(0,Math.min(100,l.p*100)):0)+'%"></em></i><small>'+pct(l.p)+'</small></div>').join('');
 if(rows.length>4)body+='<small>ほか '+(rows.length-4)+' 水準</small>'
 }
 return '<div class="nodeTop"><b title="'+esc(v.name)+'">'+esc(v.name||'未入力')+'</b><span>'+types[v.type]+extra+'</span></div><div class="details">'+body+'</div><footer><b>'+(locked(v)?(v.identifier?'識別用・固定':'固定・観測'):'独立生成・設定')+'</b>'+(analyzable(v)?'欠損 '+(missing??'—')+' 件':'')+'</footer>'
}
function refreshCard(v){
 const card=cards.get(v.id);
 card.className='node '+v.type+(v===selected()?' active':'');card.innerHTML=cardBody(v)+'<button class="port '+(v.identifier?'blocked':'')+'" aria-label="'+esc(v.name)+'の接続ポイント" title="'+(sourceProblem(v)||'ドラッグして変数間の関係を作成')+'"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M10 14l4-4M13 6l2-2a4.3 4.3 0 0 1 6 6l-4 4a4.3 4.3 0 0 1-6 0M11 18l-2 2a4.3 4.3 0 0 1-6-6l4-4a4.3 4.3 0 0 1 6 0"/></svg></button>';
 card.querySelector('.port').onclick=e=>{if(e.detail===0)pickNode(v)}
}
function draw(){
 endPicking();
 cards.clear();$('nodes').replaceChildren();
 $('intro').hidden=!!design.variables.length;$('align').disabled=!design.variables.length;
 for(const v of design.variables){
 const card=document.createElement('div');card.dataset.id=v.id;cards.set(v.id,card);
 $('nodes').append(card);refreshCard(v);positionCard(v.id)
 }
 transform();drawLinks()
}
function listView(){
 linkList();
 $('count').textContent=design.variables.length;
 $('list').innerHTML=design.variables.map((v,i)=>'<button class="item '+v.type+(i===index?' active':'')+'" onclick="choose('+i+',true)"><span class="symbol">'+symbols[v.type]+'</span><b class="grow" title="'+esc(v.name)+'">'+esc(v.name||'未入力')+'</b><small>'+types[v.type]+'</small></button>').join('')||'<div class="empty">変数はまだありません</div>';
 Array.from($('tools').children).forEach((b,i)=>b.disabled=!selected()||i===0&&!index||i===1&&index===design.variables.length-1)
}
function choose(i,fromList=false){
 endPicking();
 activeLink=null;observedSelection=null;
 cards.get(selected()?.id)?.classList.remove('active');
 index=i;listView();drawLinks();editor();$('editor').scrollTop=0;
 if(!selected())return;
 const id=selected().id;cards.get(id).classList.add('active');
 if(fromList){fold('R',false);reveal(id)}
 else $('list').children[i].scrollIntoView({block:'nearest'})
}
// 選択時に SVG と一覧を描き直すため、DOM 要素ではなく関係の ID で連続クリックを判定。
let lastRelationClick=null;
function relationClick(event,observed,i,fromList=false){
 const r=observed?netPairs[i]:relationships[i];if(!r)return;
 const key=observed?JSON.stringify(r.variableIds):r.id;
 const prev=lastRelationClick,now=performance.now();
 const twice=event.detail>0&&prev&&prev.observed===observed&&prev.key===key&&prev.fromList===fromList&&
 now-prev.time<=500&&Math.hypot(event.clientX-prev.x,event.clientY-prev.y)<=6;
 lastRelationClick=null;
 if(twice){
 if(observed&&observedSelection?.variableIds.every((id,j)=>id===r.variableIds[j])){
 toggleObserved(r);return
 }
 if(!observed&&activeLink===r.id){
 removeLink();
 const j=netPairs.findIndex(p=>p.variableIds.every(id=>touches(r,id)));
 if(j>=0)inspectPair(j);
 return
 }
 }
 if(event.detail>0)lastRelationClick={observed,key,fromList,time:now,x:event.clientX,y:event.clientY};
 if(observed)inspectPair(i,fromList);else selectLink(i,fromList)
}
board.addEventListener('click',e=>{
 const line=e.target.closest('[data-observed],[data-link]');
 if(!line||picking||wire)return;
 const observed=line.hasAttribute('data-observed');
 relationClick(e,observed,Number(observed?line.dataset.observed:line.dataset.link))
});
board.onpointerdown=e=>{
 if(e.button!==0||gesture||wire||e.target.closest('#intro'))return;
 if(picking&&e.target.closest('.node')){e.preventDefault();pickNode(variableById(e.target.closest('.node').dataset.id));return}
 if(e.target.closest('[data-observed],[data-link]'))return;
 lastRelationClick=null;
 
 
 if(e.target.closest('.port')){e.preventDefault();beginWire(e,e.target.closest('.node').dataset.id);return}
 const card=e.target.closest('.node'),id=card?.dataset.id;
 if(card)choose(design.variables.findIndex(v=>v.id===id));
 board.setPointerCapture(e.pointerId);
 gesture={pointer:e.pointerId,id,x:e.clientX,y:e.clientY,start:{...(card?positions.get(id):viewport)},moved:false}
};
board.onpointermove=e=>{
 if(wire?.pointer===e.pointerId){
 if(Math.hypot(e.clientX-wire.x,e.clientY-wire.y)>=5)wire.drag=true;
 if(wire.drag)wireMove(e);
 return
 }
 const g=gesture;if(!g||g.pointer!==e.pointerId)return;
 const dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(!g.moved){
 if(Math.hypot(dx,dy)<3)return;
 g.moved=true;board.classList.add('dragging');if(g.id)record()
 }
 if(g.id){
 positions.set(g.id,{x:g.start.x+dx/viewport.zoom,y:g.start.y+dy/viewport.zoom});positionCard(g.id);drawLinks()
 }else{viewport.x=g.start.x+dx;viewport.y=g.start.y+dy;transform()}
};
board.onlostpointercapture=e=>{
 if(wire?.pointer===e.pointerId)stopWire();
 if(gesture?.pointer!==e.pointerId)return;
 if(!picking&&!gesture.id&&!gesture.moved&&e.type!=='pointercancel')choose(-1);
 gesture=null;board.classList.remove('dragging')
};
