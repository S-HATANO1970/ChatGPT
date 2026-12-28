'use strict';
// 「中」は表示値に丸める前に、有効ペアから判定する。
// V の尺度は出現度数が正の水準だけを使い、候補ごとに更新する。
function effectBand(r,p){
 if(isGroup(r)&&!isRank(r))return [.06,.14];
 const d=isCat(r)&&!isRank(r)?Math.max(1,Math.min(p.I?.length||0,p.J?.length||0)-1):1;
 return [.3/Math.sqrt(d),.5/Math.sqrt(d)]
}
function levelDeficit(p){
 const counts=p.groups?.map(h=>h.n)??(p.R?[...p.R,...p.C]:[]);
 return counts.reduce((s,n)=>s+Math.max(0,5-n),0)
}
function signedEffect(r,p){
 return (isRank(r)||wholeKind(r)==='r')&&r.target?Math.sign(r.target)*p.r:Math.abs(p.r)
}
function medium(r,p){
 return !p.reason&&finite(p.r)&&!pairGap(r,p)&&!levelDeficit(p)&&signedEffect(r,p)>=effectBand(r,p)[0]
}
function effectText(r,p){
 if(hasPairGoal(r)&&!p.reason&&pairGap(r,p))return '組み合わせ未達';
 if(levelDeficit(p))return '5件未満の水準あり';
 if(p.reason||!finite(p.r))return '算出不可';
 const [lo,hi]=effectBand(r,p),v=Math.abs(p.r);
 return v<lo?'中未満':!medium(r,p)?'符号不一致':v>=hi?'大':'中'
}
const effectGuide='必須条件は効果量「中」以上と各水準5件以上（有効ペア）です。|r|・|ρ| ≥ 0.30、η² ≥ 0.06、V × √d ≥ 0.30（d は少ない側の有効水準数 − 1）。相関の符号を守り、より強い指定値も目指します。';
function effectFloor(r,p){
 const scalar=['r','V','η²','ρ'].includes(wholeKind(r));
 return Math.max(effectBand(r,p)[0],scalar?Math.abs(r.target):0)
}
function mediumTarget(r,p){
 const sign=isRank(r)||wholeKind(r)==='r'?Math.sign(r.target)||Math.sign(p.r)||1:1;
 return sign*Math.min(1,effectFloor(r,p)+.01)
}
function effectLoss(e,p){
 if(p.reason)return 1e6+levelDeficit(p);
 const r=e.request.r;
 const v=signedEffect(r,p);
 const miss=(medium(r,p)?0:1)+100*levelDeficit(p)+100*Math.max(0,effectFloor(r,p)-v)**2;
 const original=e.request;
 const loss=original.problem?0:wholeLoss(original,p);
 return miss+10*pairGap(r,p)+.01*(finite(loss)?loss/(1+loss):1)
}
function mediumProposal(e,p,k,rnd){
 const original=e.request;
 if(!original.problem&&k%5===0&&original.kind==='群別平均'){
 return proposeFlex({...e,kind:original.kind,goal:original.goal,r:original.r},p,k,rnd)
 }
 if(isRank(e.r)){
 // 並べ替えで順位を対応させ、部分的に混ぜて指定の強さに近づける。
 const rows=validRows(e),n=e.b.move?e.b:e.a;
 if(!rows.length)return [];
 const order=new Map(e.a.labels.map((label,i)=>[label,i]));
 const ix=i=>order.get(catKey(e.a.v,e.a.col[i]));
 const second=isCat(e.r)?new Map(e.b.labels.map((label,i)=>[label,i])):null;
 const iy=i=>second?second.get(catKey(e.b.v,e.b.col[i])):+e.b.col[i];
 const dir=e.r.target<0?-1:1;
 const src=rows.slice().sort((i,j)=>n===e.b?dir*(iy(i)-iy(j)):dir*(ix(i)-ix(j)));
 rows.sort((i,j)=>n===e.b?ix(i)-ix(j):iy(i)-iy(j));
 const col=n.col.slice();
 if(k%3!==2){
 rows.forEach((i,j)=>col[i]=n.col[src[j]]);
 const swaps=rows.length*rnd()*(1-Math.abs(e.r.target));
 if(k)for(let j=0;j<swaps;j++){
 const h=Math.floor(rnd()*rows.length);
 [col[rows[j]],col[rows[h]]]=[col[rows[h]],col[rows[j]]]
 }
 }else{
 const i=rows[Math.floor(rnd()*rows.length)],j=rows[Math.floor(rnd()*rows.length)];
 [col[i],col[j]]=[col[j],col[i]]
 }
 return [[n,col]]
 }
 if(hasPairGoal(e.r)&&!p.reason&&k%4===0&&(e.a.access===2||e.b.access===2)){
 const t=directionGrid(e.r,p,e.r.target);
 return flexTable(e,p,validRows(e),t,rnd)
 }
 const base=mediumTarget(original.r,p);
 const target=k<2?base:Math.sign(base)*Math.min(1,Math.abs(base)+rnd()*.35);
 const guided={...e,r:{...e.r,target}};
 // 群を測定値の順に割り当てる。強い関連から部分的に混ぜて他の関係も探索する。
 if(e.kind==='η²'&&e.a.access===2&&(p.reason||k%4===1)){
 const rows=validRows(e).sort((i,j)=>+e.b.col[i]-e.b.col[j]),labels=e.a.labels,x=e.a.col.slice();
 const order=labels.slice();
 for(let i=order.length-1;i>0;i--){const j=Math.floor(rnd()*(i+1));[order[i],order[j]]=[order[j],order[i]]}
 rows.forEach((i,j)=>x[i]=e.a.values.get(order[Math.floor(j*order.length/rows.length)]));
 if(k>1)for(let j=0;j<rows.length*rnd()*.6;j++){
 const a=rows[Math.floor(rnd()*rows.length)],b=rows[Math.floor(rnd()*rows.length)];
 [x[a],x[b]]=[x[b],x[a]]
 }
 return [[e.a,x]]
 }
 if(e.kind==='V'&&e.a.access===2&&e.b.access===2&&k%4===1){
 const rows=validRows(e),x=e.a.col.slice(),y=e.b.col.slice();
 for(let j=rows.length-1;j>0;j--){const h=Math.floor(rnd()*(j+1));[rows[j],rows[h]]=[rows[h],rows[j]]}
 for(const [n,col] of [[e.a,x],[e.b,y]])rows.forEach((i,j)=>col[i]=n.values.get(n.labels[Math.floor(j*n.labels.length/rows.length)]));
 return [[e.a,x],[e.b,y]]
 }
 return proposeFlex(guided,p,k,rnd)
}
function effectEdge(e){
 if(e.kind==='目標表')return {...e};
 const r={...e.r,target:mediumTarget(e.r,e.p)};
 if(isGroup(r)&&!isRank(r))r.mode='eta';
 const f={...e,r,request:e};
 refreshWholeEdge(f);
 return f
}
async function searchWhole(w,job,show){
 const work={...w,edges:w.rebuild?w.edges.map(e=>({...e})):w.edges.map(effectEdge)};

 const z=await searchTargets(work,job,show);
 for(const e of w.edges)e.q=evaluatePair(e.r,e.a,e.b);
 if(w.naturalWeight&&!job.stop)await refineNatural(w,z,job,show);
 const requested=w.edges.filter(e=>e.previousWeight);
 z.total=requested.length;
 z.hits=requested.filter(e=>w.rebuild||e.kind==='目標表'?flexState(e,e.q)==='目標達成':medium(e.r,e.q)).length;
 if(!w.rebuild)z.reason=z.hits===z.total?'必須条件をすべて達成 ・ '+(z.reason==='全目標達成'?'探索完了':z.reason):z.reason==='全目標達成'?'必須条件未達あり':z.reason;
 return z
}
function missingMedium(w){
 return w.edges.filter(e=>e.previousWeight&&e.kind!=='目標表'&&!medium(e.r,evaluatePair(e.r,e.a,e.b))).map(e=>linkTitle(e.r))
}
async function searchTargets(w,job,show=()=>{}){
 const nodes=w.nodes.filter(n=>n.can);
 const referenceCount=Math.max(1,nodes.filter(n=>!n.existing).length);
 const dist=()=>catSum(nodes.map(n=>distributionCost(n,w.tols)))/referenceCount;
 for(const n of w.nodes)n.col=n.orig;
 const initialDist=dist();
 if(w.policy==='strict'){
 const z=await searchStrict(w,job,show);
 return {...z,initialDist,distribution:initialDist,relation:z.best}
 }
 const {active,error}=wholeCheck(w);if(error)throw Error(error);
 const rnd=randomSource(w.seed),start=performance.now(),[limit,ms]=budgets[w.level],balanced=w.policy==='balanced';
 const statsMap=new Map(),costs=new Map(),distMap=new Map(),ops={},history=[];
 const tables=active.filter(e=>e.goal),otherEdges=active.filter(e=>!e.goal);
 const primary=primaryTable(tables,w.singleId),primaryWeight=primaryTableWeight(tables,primary);
 const cost=(e,p)=>e.goal?(e===primary?primaryWeight:e.w)*wholeLoss(e,p):e.request?e.w*effectLoss(e,p):p.reason?1e8*e.w:e.w*(wholeLoss(e,p)+(!w.rebuild&&needsGroups(e,p)?1e4:0));
 function assess(affected,changed){
 const measures=new Map(),losses=new Map(),distances=new Map();
 for(const e of affected){
 const p=evaluatePair(e.r,e.a,e.b);
 measures.set(e,p);losses.set(e,cost(e,p))
 }
 for(const n of changed)distances.set(n,distributionCost(n,w.tols));
 const subtotal=edges=>catSum(edges.map(e=>losses.get(e)??costs.get(e)));
 const tableLoss=subtotal(tables),relation=tableLoss+subtotal(otherEdges);
 const distribution=catSum(nodes.map(n=>distances.get(n)??distMap.get(n)))/referenceCount;
 const secondary=subtotal(otherEdges)+(balanced?distribution:0);
 const score=tables.length?tableLoss+.1*(secondary/(1+secondary)):secondary;
 return {measures,losses,distances,relation,distribution,score,tableLoss}
 }
 function accept(s){
 for(const [e,p] of s.measures)statsMap.set(e,p);
 for(const [e,c] of s.losses)costs.set(e,c);
 for(const [n,d] of s.distances)distMap.set(n,d)
 }
 const initial=assess(active,nodes).score;
 for(const n of nodes)if(n.access===2&&n.edges.length&&quantitative(n.v))n.col=n.orig.map(x=>x===null||(+x>=n.lo&&+x<=n.hi)?x:numericProposal(n,+x));
 for(const n of nodes)if(n.access===2&&n.edges.length&&!projectAdjustment(n,n.col))throw Error(n.v.name+' の上下限・平均・標準偏差の変更許可を確認してください。');
 let best=assess(active,nodes);accept(best);
 if(!finite(best.score))throw Error('目標値または分布の尺度を確認してください。');
 if(w.rebuild&&!job.stop&&tables.length){
 const columns=nodes.map(n=>n.col);
 seedTableAssignments(tables,rnd);
 const seeded=assess(active,nodes);
 if(seeded.score<=best.score){best=seeded;accept(best)}else nodes.forEach((n,i)=>n.col=columns[i])
 }
 
 let tries=0,accepted=0,last=0,tick=start,reason='',restarts=0;
 const hits=()=>active.filter(e=>flexState(e,statsMap.get(e))==='目標達成').length;
 const counts=new Map(),stagnant=[250,800,2000][w.level];
 // 探索中の損失最小解とは別に、優先度を加味した達成数が最大の候補を保持する。
 // 各提案は列のコピーを作るため、採用候補には参照だけを保存できる。
 let winner=null;
 function remember(s){
 let points=0;
 if(!w.rebuild)for(const f of otherEdges){const p=s.measures.get(f)??statsMap.get(f);if(medium(f.r,p))points+=10000+Math.round(5*f.w);if(flexState(f,p)==='目標達成')points+=Math.round(5*f.w)}
 if(!winner||s.tableLoss<winner.tableLoss||s.tableLoss===winner.tableLoss&&(points>winner.points||points===winner.points&&(s.score<winner.score||s.score===winner.score&&s.distribution<winner.distribution))){
 winner={points,score:s.score,tableLoss:s.tableLoss,distribution:s.distribution,columns:nodes.map(n=>n.col)};
 last=tries
 }
 }
 remember(best);
 while(true){
 const now=performance.now();
 if(job.stop){reason='途中停止';break}
 if(hits()===active.length){reason='全目標達成';break}
 if(now-start>=ms){reason='時間上限';break}
 if(tries>=limit){reason='反復上限';break}
 if(tries-last>=stagnant){reason='再構成・局所探索の改善停滞';break}
 if(now-tick>20){
 show({elapsed:now-start,tries,hits:hits(),total:active.length,best:best.score,score:best.score,restarts});
 await new Promise(resolve=>setTimeout(resolve,0));tick=performance.now();continue
 }
 const pool=active.filter(e=>(e.a.move||e.b.move)&&flexState(e,statsMap.get(e))!=='目標達成');
 if(!pool.length){reason='未達の関係は変更禁止';break}
 const weight=e=>Math.sqrt(costs.get(e))+e.w;
 let draw=rnd()*catSum(pool.map(weight));
 const e=(!tries&&pool.includes(primary)?primary:pool.find(x=>(draw-=weight(x))<=0))||pool.at(-1),k=counts.get(e)||0;
 counts.set(e,k+1);tries++;
 // 停滞時は達成数の多い配置からも再開し、別の列や組み合わせを試す。
 if(winner&&tries-last===Math.floor(stagnant/2)&&winner.score!==best.score){
 nodes.forEach((n,i)=>n.col=winner.columns[i]);
 best=assess(active,nodes);accept(best);restarts++;continue
 }
 const proposal=(e.request?mediumProposal:proposeFlex)(e,statsMap.get(e),k,rnd);
 // 少数水準を補う。余裕のある水準だけを移動元にする。
 for(const n of w.rebuild||e.goal?[]:[e.a,e.b]){
 if(!n.labels||n.access!==2)continue;
 const rows=validRows(e);
 if(rows.length<5*n.labels.length)continue;
 let item=proposal.find(([m])=>m===n);
 const col=item?item[1]:n.col.slice(),bins=new Map(n.labels.map(l=>[l,[]]));
 for(const i of rows)bins.get(catKey(n.v,col[i])).push(i);
 const spare=Array.from(bins.values()).flatMap(ids=>ids.slice(5));
 for(const [label,ids] of bins)while(ids.length<5){
 const i=spare.pop();ids.push(i);col[i]=n.values.get(label);
 if(!item){item=[n,col];proposal.push(item)}
 }
 }
 if(proposal.some(([n,col])=>n.access===2&&!projectAdjustment(n,col)))continue;
 const name=e.kind+' ・ '+(proposal.some(([n,c])=>!sameBag(n.col,c))?({r:'相関再構成',V:'カテゴリー移動','目標表':'表への割当','群別平均':'群平均移動','η²':'変動調整'})[e.kind]+'／値変更':'交換・維持');
 ops[name]=(ops[name]||0)+1;
 if(!proposal.length||proposal.every(([n,c])=>c.every((x,i)=>x===n.col[i])))continue;
 const affected=new Set(),rollback=new Map();
 let ok=true;
 for(const [n,col] of proposal){
 if(!n.labels&&col.some(x=>x!==null&&!finite(+x)))ok=false;
 rollback.set(n,n.col);n.col=col;
 for(const f of n.edges)affected.add(f)
 }
 const s=ok?assess(affected,rollback.keys()):null;
 const valid=s&&finite(s.score)&&[...affected].every(f=>{
 const q=s.measures.get(f);
 if(!f.goal&&q.reason&&!statsMap.get(f).reason&&!tables.length)return false;
 // 群を丸ごと消して平均の評価対象から外すことを防ぐ。
 if(e!==primary&&f.kind==='群別平均'&&f.p.groups.some((h,i)=>h.n&&!q.groups[i]?.n))return false;
 return true
 });
 if(valid)remember(s);
 if(valid&&(s.score<best.score||s.score===best.score&&s.distribution<best.distribution)){
 best=s;accept(s);last=tries;accepted++;history.push(fmt(best.score))
 }else for(const [n,col] of rollback)n.col=col
 }
 if(winner){
 nodes.forEach((n,i)=>n.col=winner.columns[i]);
 best=assess(active,nodes);accept(best);
 if(hits()===active.length)reason='全目標達成'
 }
 const plans=[];
 for(const n of nodes){
 const {orig,col,v,j}=n;if(orig===col)continue;
 verifyFlex(n,col);
 const count=col.reduce((s,x,i)=>s+(orig[i]!==x),0);
 if(count)plans.push({v:w.source.design.variables[j],j,before:orig,after:col,action:'全体調整',count,order:v.order||v.levels?.map(l=>l.label),groupOrder:v.type==='nominal'?groupLabels(v,orig):undefined,retainLevels:!!n.labels})
 }
 for(const e of w.edges)e.q=evaluatePair(e.r,e.a,e.b);
 const final=assess(active,nodes);
 if(final.score!==best.score||active.some(e=>e.q.n!==e.p.n))throw Error('最終集計が一致しません。');
 accept(final);
 return {plans,initial,best:final.score,relation:final.relation,initialDist,distribution:final.distribution,tries,restarts,reason,hits:hits(),total:active.length,elapsed:performance.now()-start,ops,accepted,history}
}
function rangeReport(w,preview){
 const cols=w.nodes.filter(n=>(n.anchor||n.ids)&&n.access===2&&w.edges.some(e=>e.w&&(e.a===n||e.b===n)));
 if(!cols.length)return '';
 const interval=(a,b)=>!finite(b)?'自由':a===b?fmt(a):fmt(a)+' ～ '+fmt(b);
 return '<h3>変数ごとの許容範囲</h3>'+table(['列','下限','上限','平均','標準偏差',...(preview?['調整後の平均','調整後のSD']:[])],cols.map(n=>{
 const s=preview?stats(n.v,n.col):null;
 return [n.v.name+(n.anchor?'（両端固定）':''),finite(n.lo)?fmt(n.lo):'自由',finite(n.hi)?fmt(n.hi):'自由',n.anchor?fmt(n.anchor.mean):interval(n.meanLow,n.meanHigh),interval(n.sdLow,n.sdHigh),...(preview?[fmt(s.mean),fmt(s.sd)]:[])]
 }))
}
function flexReport(w,z){
 return '<h3>'+policies[w.policy]+' ・ 加工済み教材データの候補</h3><p>初回探索の関係損失 '+fmt(z.relation)+(w.nodes.some(n=>n.ref)?'　新規生成列の分布損失 '+fmt(z.initialDist)+' → '+fmt(z.distribution):'')+'</p>'+rangeReport(w,true)+
 '<details><summary>探索診断と変更許可</summary>調整可 '+w.nodes.filter(n=>n.move).length+' 列（値の変更可 '+w.nodes.filter(n=>n.access===2).length+' 列）<p>変更禁止　'+esc(w.nodes.filter(n=>!n.move).map(n=>n.v.name).join('、')||'なし')+'</p>'+
 (z.ops?'採用 '+z.accepted+' ・ 棄却／変化なし '+(z.tries-(z.balance?.tries||0)-z.accepted)+'<p>'+Object.entries(z.ops).map(([k,v])=>k+' '+v+' 回').join(' ／ ')+'</p>最良損失（直近10件） '+z.history.slice(-10).join(' → '):'')+'</details>'+
 '<h3>分布の変化</h3>'+z.plans.map(p=>'<details><summary>'+esc(p.v.name)+' ・ '+(sameBag(p.before,p.after)?'並べ替えのみ':'値を変更')+' ・ '+p.count+' セル</summary>'+compareValues(p.v,p.before,p.after,'調整前','調整後')+'</details>').join('')
}
