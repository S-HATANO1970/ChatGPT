'use strict';
// 全体調整の設定のみを保存。探索用の配列はダイアログ内に限定する。
let globalOptions={},whole=null;
const budgets=[[50000,1000,4000,1],[300000,4000,14000,3],[1200000,12000,40000,6]];
const priorityName=w=>({0:'対象外',0.2:'低',1:'標準',5:'高'})[w];
function readGlobal(o){
 if(o===undefined)return {};
 if(o?.naturalWeight!==undefined&&(!integer(o.naturalWeight)||o.naturalWeight<0||o.naturalWeight>100))throw Error('自然さの優先度は0～100の整数で指定してください。');
 if(o?.references!==undefined&&(!Array.isArray(o.references)||!o.references.every(x=>Array.isArray(x)&&named(x[0])&&x[2]&&(Array.isArray(x[2].rates)?x[2].rates.every(t=>Array.isArray(t)&&typeof t[0]==='string'&&finite(t[1])&&t[1]>=0&&t[1]<=1):finite(x[2].mean)&&finite(x[2].sd)&&x[2].sd>=0))))throw Error('分布目標が不正です。');
 if(o?.policy!==undefined&&(!Object.hasOwn(policies,o.policy)||!Array.isArray(o.tols)||o.tols.length!==3||!o.tols.every(x=>finite(x)&&x>=.01)||!Array.isArray(o.permissions)||!o.permissions.every(x=>Array.isArray(x)&&named(x[0])&&[0,1,2].includes(x[1])&&typeof x[2]==='boolean')))throw Error('変更許可または許容誤差が不正です。');
 if(!o||!budgets[o.level]||!integer(o.level)||!integer(o.seed)||o.seed<0||o.seed>4294967295||
 !Array.isArray(o.weights)||!Array.isArray(o.moves)||!o.weights.every(x=>Array.isArray(x)&&named(x[0])&&[0,.2,1,5].includes(x[1]))||
 !o.moves.every(x=>Array.isArray(x)&&named(x[0])&&typeof x[1]==='boolean'&&typeof x[2]==='boolean'))throw Error('全体調整の設定が不正です。');
 return o
}
const wholeKind=r=>isRank(r)?'ρ':isGroup(r)?r.mode==='means'?'群別平均':'η²':isCat(r)?r.mode==='table'?'目標表':'V':'r';
const allowsPartialTable=w=>w.edges.some(e=>e.previousWeight&&e.kind==='目標表')&&w.edges.every(e=>!e.previousWeight||e.kind==='目標表');
const wholeTol=r=>isGroup(r)&&r.mode==='means'?r.meanTolerance:isCat(r)&&r.mode==='table'?tableTolerance(r):r.tolerance;
const wholeGoal=r=>['群別平均','目標表'].includes(wholeKind(r))?'詳細参照':fmt(r.target);
const wholeValue=(r,p)=>p.reason?'算出不可':(isRank(r)?'ρ ':isGroup(r)?'η² ':isCat(r)?'V ':'r ')+fmt(p.r);
function evaluatePair(r,a,b){
 if(!a||!b||a.issue||b.issue)return {reason:a?.issue||b?.issue||'未生成の列があります。'};
 const x=a.col,y=b.col;
 if(isCat(r)){
 const p=crossData(a.axis,b.axis,x,y);
 return isRank(r)?ordinalCross(p):p
 }
 if(isRank(r))return rankMeasure(a.axis,b.v,x,y);
 if(isGroup(r))return groupStats(a.axis,b.v,x,y);
 return pearson(x,y)
}
function relationSource(d,links,size){
 const before=data.design.size,rows=resizeRows(before,size,d.seed),fixedColumns=new Map(fixed),notices=[];
 const tableIds=new Set(links.filter(r=>wholeKind(r)==='目標表').flatMap(r=>r.variableIds));
 d.size=size;
 for(const v of d.variables){
 if(locked(v)){
 const values=fixed.get(v.id);
 if(values?.length===before&&before!==size)fixedColumns.set(v.id,Array.from(rows,i=>values[i]));
 continue
 }
 v.missing=v.origin==='csv'&&tableIds.has(v.id)?0:Math.round(v.missing/before*size)
 }
 const source=generate(d,fixedColumns);
 for(const [j,v] of d.variables.entries()){
 if(!quantitative(v)||v.identifier||locked(v)&&size===before)continue;
 const old=data.design.variables.findIndex(x=>x.id===v.id&&x.type===v.type);
 if(old<0)continue;
 const ref=existingRange({v,orig:data.columns[old]});
 if(!ref)continue;
 if(size===before&&v.missing===before-ref.ids.length){
 const values=source.columns[j].filter(x=>x!==null);
 let next=0;
 source.columns[j]=data.columns[old].map(x=>x===null?null:values[next++])
 }
 const col=source.columns[j],ids=col.flatMap((x,i)=>x===null?[]:[i]);
 const span=ref.max-ref.min;
 let sum=ref.sum/ref.ids.length*ids.length;
 if(span&&ids.length<2)throw Error(v.name+' の最小値と最大値を維持するには、有効値が2件以上必要です。');
 if(span)sum=Math.max(span,Math.min(span*(ids.length-1),sum));
 if(v.type==='integer')sum=Math.round(sum);
 if(ids.length&&Math.abs(sum/ids.length-ref.sum/ref.ids.length)>1e-9)notices.push(v.name+' の平均は、この有効件数で実現できる最も近い値に調整します。');
 const epsilon=v.type==='integer'?0:32*Number.EPSILON*Math.max(Math.abs(sum),span);
 for(const i of ids)col[i]=Math.max(ref.min,Math.min(ref.max,col[i]));
 if(ids.length&&!restoreRange({v,existing:true,anchor:{...ref,ids,sum,epsilon}},col))throw Error(v.name+' の平均・最小・最大を再生成できません。');
 }
 return {source,notices}
}
function makeWhole(generated,fresh=false,rebuildSize=null){
 if(!relationships.length)throw Error('先に関係を設計してください。');
 validateLinks(design,relationships);
 const d=structuredClone(design);
 if(generated&&fresh){
 do{d.seed=seed()}while(d.seed===design.seed||d.seed===data?.design.seed)
 }
 if(rebuildSize!==null&&(!integer(rebuildSize)||rebuildSize<1||rebuildSize*d.variables.length>10000000))throw Error('正の行数を指定し、生成後のデータを1,000万セル以内にしてください。');
 if(generated)for(const v of d.variables)if(!locked(v)&&(rebuildSize===null||v.type!=='ordinal'))delete v.order;
 const rebuilt=rebuildSize!==null?relationSource(d,relationships,rebuildSize):null;
 const source=rebuilt?.source??(generated?generate(d):data);
 if(!source)throw Error('現在のデータがありません。「データ生成」を利用できます。');
 const opts=globalOptions,weights=new Map(opts.weights),prefs=new Map(opts.moves?.map(x=>[x[0],x]));
 const nodes=d.variables.map(v=>{
 const j=source.design.variables.findIndex(z=>z.id===v.id),col=source.columns[j],old=source.design.variables[j];
 const issue=!col?'未生成':old.type!==v.type||old.method!==v.method||col.length!==d.size?'型・生成方法・行数の変更を生成に反映してください。':'';
 const pref=prefs.get(v.id),target=relationships.some(r=>r.adjustVariableId===v.id);
 const can=!v.identifier&&!issue&&relationships.some(r=>touches(r,v.id));
 return {v,axis:groupVar(v)&&col?{...v,order:groupLabels(v,col),retainLevels:true}:v,j,col,orig:col,issue,can,target,move:can&&(pref&&pref[2]===locked(v)?pref[1]:!locked(v)&&target),edges:[]}
 });
 const byId=new Map(nodes.map(n=>[n.v.id,n]));
 const edges=structuredClone(relationships).map(r=>{
 const [a,b]=r.variableIds.map(id=>byId.get(id)),p=evaluatePair(r,a,b);
 if(rebuilt&&wholeKind(r)==='目標表'&&p.n){
 const cells=alignedCells(r,p);
 if(cells&&catSum(cells.map(catSum))&&catSum(cells.map(catSum))!==p.n)Object.assign(r,{A:p.A,B:p.B,cells:scaleGoal(cells,p.n)})
 }
 const e={r,a,b,p,w:weights.get(r.id)??1,previousWeight:weights.get(r.id)??1};
 refreshWholeEdge(e);
 return e
 });
 const w=initFlex({source,generated,rebuild:!!rebuilt,notices:rebuilt?.notices??[],nodes,edges,level:opts.level??1,seed:opts.seed??d.seed,base:data,signature:JSON.stringify([design,relationships])},rebuilt?{...opts,policy:'relation'}:opts);
 return w
}
function strictEdge(e){
 const {r,p}=e;
 e.kind=wholeKind(r);e.goal=null;e.problem=p.reason||'';e.warning='';
 if(e.kind==='目標表'&&p.n>0){
 e.goal=alignedCells(r,p);
 e.problem=e.goal?'':'カテゴリーに合わせて目標表を再設定してください。';
 if(e.goal&&!marginsMatch(p,catStats(p.A,p.B,e.goal)))e.warning='現在の周辺度数と異なります。変更許可の範囲で目標表に近づけます。'
 }
 if(!e.problem&&e.kind!=='目標表'){
 if(e.kind==='群別平均'){
 if(groupMismatch(r,p))e.problem='群別の目標を再設定してください。';
 else{
 const map=new Map(r.means);
 if(Math.abs(meanShift(r,p))>r.meanTolerance)e.warning='目標加重平均が全体平均と不一致。';
 if(p.groups.some(h=>h.n&&(map.get(h.label)<h.low-r.meanTolerance||map.get(h.label)>h.high+r.meanTolerance)))e.warning+='群別平均が範囲外。'
 }
 }else if(e.kind==='r'){
 const {min,max}=e.range??=rangeOf(p);
 if(r.target<min-r.tolerance||r.target>max+r.tolerance)e.warning='範囲外（'+fmt(min)+' ～ '+fmt(max)+'）'
 }else if(e.kind==='V'&&p.I.length===2&&p.J.length===2&&!meets(exactV(p,r.target).closest,r.target,r.tolerance))e.warning=exactNote(p,r)
 }
 if(e.problem)e.w=0;
}
function triangleChecks(edges){
 const out=[],links=edges.filter(e=>e.kind==='r').map(e=>e.a.j<e.b.j?e:{...e,a:e.b,b:e.a}),map=new Map(),key=(a,b)=>JSON.stringify([a.j,b.j].sort((x,y)=>x-y));
 for(const e of links)map.set(key(e.a,e.b),e);
 for(const e of links)for(const f of links){
 if(e===f||![f.a,f.b].includes(e.a))continue;
 const c=f.a===e.a?f.b:f.a,g=map.get(key(e.b,c));
 if(!g||e.a.j>Math.min(e.b.j,c.j)||e.b.j>c.j)continue;
 if(!catSame(e.p.rows,f.p.rows)||!catSame(e.p.rows,g.p.rows)){out.push('有効行が異なる三つ組は半正定値判定を省略しました。');continue}
 // 単位ベクトル間の角度の三角不等式と周長 2π の条件を区間で判定。
 const tri=[e,f,g],bad=scale=>{
 const lo=tri.map(({r})=>Math.acos(clampR(r.target+scale*r.tolerance))),hi=tri.map(({r})=>Math.acos(clampR(r.target-scale*r.tolerance)));
 return catSum(lo)>2*Math.PI+1e-10||lo.some((v,i)=>v>catSum(hi)-hi[i]+1e-10)
 };
 if(bad(0))out.push([e.a,e.b,c].map(z=>z.v.name).join('・')+(bad(1)?' は許容誤差を含めても相関が矛盾します。':' の中心目標は矛盾しますが許容誤差内には余地があります。'))
 }
 return [...new Set(out)]
}
function strictCheck(w){
 const active=w.edges.filter(e=>e.w),warnings=triangleChecks(active);
 for(const n of w.nodes){
 n.edges=active.filter(e=>n===e.a||n===e.b);
 n.buckets=[];n.eligible=0;
 if(!n.move||!n.edges.length)continue;
 const cols=n.edges.map(e=>(e.a===n?e.b:e.a).orig),bins=new Map();
 for(let i=0;i<n.orig.length;i++){
 if(n.orig[i]===null)continue;
 const mask=cols.map(c=>c[i]===null?'0':'1').join('');
 if(!mask.includes('1'))continue;
 if(!bins.has(mask))bins.set(mask,[]);bins.get(mask).push(i)
 }
 for(const rows of bins.values())if(rows.some(i=>n.orig[i]!==n.orig[rows[0]])){n.buckets.push(rows);n.eligible+=rows.length}
 if(bins.size>1||n.eligible<n.orig.length*.8)warnings.push(n.v.name+' は欠損パターン・同値の制約で交換候補 '+n.eligible+' 行／'+bins.size+' 区分。')
 }
 let possible=false;
 for(const e of active){
 if(e.warning)warnings.push(linkTitle(e.r)+'　'+e.warning);
 if(stateOf(e.r,e.p)!=='目標達成'){
 if(!e.a.eligible&&!e.b.eligible)warnings.push(linkTitle(e.r)+' は両端が固定または交換可能な行なし。');
 else possible=true
 }
 }
 const error=!active.length?'有効な関係を選択してください。':!possible&&active.some(e=>stateOf(e.r,e.p)!=='目標達成')?'未達の関係で交換できる変数がありません。調整可の列を選択してください。':'';
 return {error,warnings,active}
}
function penalty(x,tol,unit=.02){
 const gap=Math.max(0,Math.abs(x)-tol-1e-12);
 return (gap/(tol||unit))**2
}
function tableGap(t,goal,rate=0){
 let sum=0;t.forEach((row,i)=>row.forEach((x,j)=>sum+=cellExcess(x,goal[i][j],rate)));return sum
}
function primaryTable(active,singleId){
 return active.find(e=>e.goal&&e.r.id===singleId)
}
function primaryTableWeight(tables,primary){
 // 選択した表の1件分の差を、他の目標表で生じ得る差の合計より重くする。
 return 1+catSum(tables.filter(e=>e.goal&&e!==primary).map(e=>e.w*(e.p.n+catSum(e.goal.map(catSum)))))
}
function wholeLoss(e,p){
 if(e.goal)return tableGap(p.t,e.goal,tableTolerance(e.r));
 if(p.reason)throw Error(p.reason);
 if(e.kind==='群別平均'){
 const goals=new Map(e.r.means),hs=p.groups.filter(h=>h.n);
 return catSum(hs.map(h=>penalty(h.mean-goals.get(h.label),e.r.meanTolerance,p.all.sd*.02)))/hs.length
 }
 return penalty(p.r-e.r.target,e.r.tolerance)+10*pairGap(e.r,p)
}

// 候補の評価中は配列を変更せず、採用時だけ差分を反映する。
function prepareEdge(e){
 const {a,b,r,kind}=e,p=evaluatePair(r,a,b);
 e.loss=wholeLoss(e,p);
 const scalar=x=>penalty(x-r.target,r.tolerance);
 if(kind==='r'||isRank(r)){
 const x=i=>isRank(r)?p.gx.get(catKey(a.v,a.col[i])):a.col[i],y=i=>isRank(r)?p.my.get(isCat(r)?catKey(b.v,b.col[i]):+b.col[i]):b.col[i];
 let z=p.r;
 const dx=(u,v,X)=>(u/X.scale-v/X.scale)/X.norm;
 e.test=(i,j)=>{
 const next=clampR(z+dx(x(i),x(j),p.X)*dx(y(j),y(i),p.Y));
 return {loss:scalar(next),apply:()=>{z=next}}
 }
 }else if(isGroup(r)){
 const hs=p.groups,map=new Map(hs.map((h,i)=>[h.label,i])),goals=new Map(r.means);
 const sums=hs.map(h=>h.n?h.n*(h.mean-p.all.mean):0),k=hs.filter(h=>h.n).length;
 const part=(u,s)=>kind==='η²'?s*s/hs[u].n/p.total:penalty(s/hs[u].n+p.all.mean-goals.get(hs[u].label),r.meanTolerance,p.all.sd*.02)/k;
 let z=kind==='η²'?p.r:e.loss;
 e.test=(i,j)=>{
 const u=map.get(catKey(a.v,a.col[i])),v=map.get(catKey(a.v,a.col[j])),d=b.col[j]-b.col[i];
 if(u===v||!d)return;
 const U=sums[u]+d,V=sums[v]-d,next=Math.max(0,z+(part(u,U)-part(u,sums[u]))+(part(v,V)-part(v,sums[v])));
 return {loss:kind==='η²'?scalar(next):next,apply:()=>{sums[u]=U;sums[v]=V;z=next}}
 }
 }else{
 const A=new Map(p.A.map((x,i)=>[x,i])),B=new Map(p.B.map((x,i)=>[x,i])),t=catCopy(p.t),goal=e.goal;
 const rate=tableTolerance(e.r);
 let z=goal?tableGap(t,goal,rate):p.chi;
 if(goal)e.guide=(rows,node,rnd)=>{
 if(!z||a.col[rows[0]]===null||b.col[rows[0]]===null)return;
 const start=Math.floor(rnd()*rows.length);
 for(let k=0;k<Math.min(rows.length,128);k++){
 const i=rows[(start+k)%rows.length],u=A.get(catKey(a.v,a.col[i])),s=B.get(catKey(b.v,b.col[i]));
 if(t[u][s]<=goal[u][s])continue;
 const offset=Math.floor(rnd()*rows.length);
 for(let l=0;l<Math.min(rows.length,128);l++){
 const j=rows[(offset+l)%rows.length],v=A.get(catKey(a.v,a.col[j])),h=B.get(catKey(b.v,b.col[j]));
 if(v!==u&&h!==s&&(node===a?t[v][s]<goal[v][s]:t[u][h]<goal[u][h]))return [i,j]
 }
 return
 }
 };
 const diff=(u,v,d)=>goal?cellExcess(t[u][v]+d,goal[u][v],rate)-cellExcess(t[u][v],goal[u][v],rate):d*(2*t[u][v]+d)*p.n/(p.R[u]*p.C[v]);
 e.test=(i,j)=>{
 const u=A.get(catKey(a.v,a.col[i])),v=A.get(catKey(a.v,a.col[j])),s=B.get(catKey(b.v,b.col[i])),h=B.get(catKey(b.v,b.col[j]));
 if(u===v||s===h)return;
 const next=Math.max(0,z+diff(u,s,-1)+diff(v,h,-1)+diff(v,s,1)+diff(u,h,1));
 let extra=0;
 if(!goal&&hasPairGoal(r)){
 changeFour(t,u,v,s,h,-1);extra=10*pairGap(r,{...p,t});changeFour(t,u,v,s,h,1)
 }
 return {loss:goal?next:scalar(Math.sqrt(next/p.den))+extra,apply:()=>{changeFour(t,u,v,s,h,-1);z=next}}
 }
 }
}
const flipWhole=(n,i,j)=>{const x=n.col[i];n.col[i]=n.col[j];n.col[j]=x};
async function searchStrict(w,job,show=()=>{}){
 const {active,error}=wholeCheck(w);if(error)throw Error(error);
 const start=performance.now(),[limit,ms,idle,maxRestarts]=budgets[w.level];
 const moving=w.nodes.filter(n=>n.eligible),rnd=randomSource(w.seed),pick=l=>l[Math.floor(rnd()*l.length)];
 for(const n of w.nodes)n.col=n.eligible?n.orig.slice():n.orig;
 for(const e of active)prepareEdge(e);
 const secondary=active.some(e=>e.goal)?catSum(active.filter(e=>!e.goal).map(e=>e.w)):0;
 const primary=primaryTable(active,w.singleId),primaryWeight=primaryTableWeight(active,primary);
 // セル件数差は整数。重み付き件数差の最小刻み .2 より副目的の合計を小さくする。
 const scoreOf=(e,loss)=>secondary&&!e.goal?e.w/secondary*.1*(loss/(1+loss)):(e===primary?primaryWeight:e.w)*loss;
 const totalScore=()=>catSum(active.map(e=>scoreOf(e,e.loss)));
 const initial=totalScore(),trail=[];
 let best=initial,score=initial,tick=start,last=0,tries=0,restarts=0,kicks=0,reason='';
 if(!finite(score))throw Error('評価値が数値範囲を超えました。許容誤差を確認してください。');
 function rewind(){
 while(trail.length)flipWhole(...trail.pop());
 for(const e of active)prepareEdge(e);
 score=best=totalScore()
 }
 while(true){
 if(score<1e-18&&!trail.length){reason='全目標達成';break}
 if(tries>=limit){reason='反復上限';break}
 if(tries-last>=idle){
 if(restarts>=maxRestarts){reason='改善停滞・再探索終了';break}
 rewind();restarts++;last=tries;
 // 停滞時は未達の目標表を一時的な探索の起点にする。
 kicks=active.some(e=>e.goal&&e.loss>0&&(e.a.eligible||e.b.eligible))?1:4*restarts
 }
 if(!(tries%256)){
 const now=performance.now();
 if(now-start>=ms){reason='時間上限';break}
 if(now-tick>=16||!tries){
 show({elapsed:now-start,tries,best,score,restarts,hits:active.filter(e=>e.loss<1e-18).length,total:active.length});
 await new Promise(ok=>setTimeout(ok,0));tick=performance.now();
 if(job.stop){reason='途中停止';break}
 }
 }
 tries++;
 let n=pick(moving);
 if(rnd()<.75){
 const other=pick(moving),pressure=u=>u.edges.reduce((s,e)=>s+scoreOf(e,e.loss),0);
 if(pressure(other)>pressure(n))n=other
 }
 const escape=kicks&&active.find(e=>e.goal&&e.loss>0&&(e.a.eligible||e.b.eligible));
 if(escape)n=escape.b.eligible?escape.b:escape.a;
 const rows=pick(n.buckets),guide=n.edges.find(e=>e.goal&&e.loss>0);
 const [i,j]=(guide&&(escape||rnd()<.12)&&guide.guide(rows,n,rnd))||[pick(rows),pick(rows)];
 if(i===j||n.col[i]===n.col[j])continue;
 const edits=[];let delta=0;
 for(const e of n.edges){
 if(e.a.col[i]===null||e.b.col[i]===null)continue;
 const x=e.test(i,j);if(!x)continue;
 edits.push([e,x]);delta+=scoreOf(e,x.loss)-scoreOf(e,e.loss)
 }
 if(restarts&&tries-last<2500&&edits.some(([e,x])=>e.goal&&!e.loss&&x.loss>0))continue;
 if(!edits.length||!finite(delta)||(!kicks&&(delta>0||delta===0&&rnd()>.025)))continue;
 if(kicks)kicks--;
 for(const [e,x] of edits){x.apply();e.loss=x.loss}
 flipWhole(n,i,j);trail.push([n,i,j]);score=totalScore();
 if(score<best){best=score;trail.length=0;last=tries}
 }
 const estimated=best;rewind();
 if(Math.abs(estimated-best)>1e-6*(1+best)||best>initial+1e-8)throw Error('差分計算と再集計が一致しません。変更を保留しました。');
 const plans=[];
 for(const n of moving){
 const {v,j,orig,col}=n,counts=new Map();let count=0;
 for(let i=0;i<col.length;i++){
 if((orig[i]===null)!==(col[i]===null))throw Error('欠損位置が変わりました。');
 if(orig[i]!==col[i])count++;
 counts.set(orig[i],(counts.get(orig[i])||0)+1);counts.set(col[i],(counts.get(col[i])||0)-1)
 }
 if([...counts.values()].some(x=>x))throw Error('値の集合が一致しません。');
 if(count)plans.push({v:w.source.design.variables[j],j,before:orig,after:col,action:'全体調整',count,order:v.order||v.levels?.map(l=>l.label),groupOrder:v.type==='nominal'?groupLabels(v,orig):undefined})
 }
 for(const e of w.edges){
 e.q=evaluatePair(e.r,e.a,e.b);
 if(e.w&&(e.p.n!==e.q.n||e.q.reason))throw Error('有効ペアの検証に失敗しました。')
 }
 const hits=active.filter(e=>stateOf(e.r,e.q)==='目標達成').length;
 if(hits===active.length)reason='全目標達成';
 else if(reason==='全目標達成')reason='再集計で許容誤差外';
 return {plans,initial,best,tries,restarts,reason,hits,total:active.length,elapsed:performance.now()-start}
}

