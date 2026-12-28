'use strict';
function distributionCost(n,tols){
 if(n.existing||n.v.type==='nominal')return 0;
 const s=stats(n.v,n.col),ref=n.ref;
 if(!s.n)return 0;
 if(quantitative(n.v)){
 const scale=ref.sd||1;
 return (penalty(s.mean-ref.mean,scale*tols[0]/100)+penalty((s.sd||0)-ref.sd,scale*tols[1]/100))/2
 }
 const counts=new Map(s.levels.map(h=>[String(h.label),h.ratio]));
 return catSum(ref.rates.map(([k,p])=>penalty((counts.get(k)||0)-p,tols[2]/100)))/Math.max(1,ref.rates.length)
}
function numericProposal(n,x){
 const d=n.v.type==='integer'?0:n.anchor?null:n.v.digits??n.v.displayDigits;
 const y=d==null?x:+x.toFixed(d);
 return Math.max(n.lo,Math.min(n.hi,y))
}
const otherNode=(e,n)=>e.a===n?e.b:e.a;
const validRows=e=>e.a.col.flatMap((x,i)=>x!==null&&e.b.col[i]!==null?[i]:[]);
function flexCorrelation(e,n,rows,rnd,joint){
 // 同一観測行の隣接列を直交化し、指定した内積を満たす射影を作る。
 const basis=[],y=rows.map(()=>0),dot=(x,z)=>x.reduce((s,t,i)=>s+t*z[i],0);
 function residual(x){
 for(const q of basis){const c=dot(q,x);for(let i=0;i<x.length;i++)x[i]-=q[i]*c}
 return Math.sqrt(dot(x,x))
 }
 let used=0;
 for(const f of [e,...(joint?n.edges.filter(f=>f!==e&&f.kind==='r'&&catSame(rows,validRows(f))):[])]){
 const x=standardized(rows.map(i=>+otherNode(f,n).col[i]))?.u;
 if(!x)continue;
 const diff=f.r.target-dot(x,y),len=residual(x);
 if(len<1e-9)continue;
 const c=diff/len;
 if(used+c*c>1+1e-9)continue;
 for(let i=0;i<x.length;i++){x[i]/=len;y[i]+=x[i]*c}
 basis.push(x);used+=c*c
 }
 let u=standardized(rows.map(i=>+n.col[i]))?.u,len=u?residual(u):0;
 if(len<1e-9){u=standardized(rows.map(()=>rnd())).u;len=residual(u)}
 const f=len>1e-9?Math.sqrt(Math.max(0,1-used))/len:0;
 const center=n.anchor?.mean??n.center??n.ref?.mean??0;
 let scale=n.anchor?(n.hi-n.lo)*(.08+.24*rnd()):n.spread||n.ref?.sd||1;
 const shape=y.map((v,i)=>Math.sqrt(rows.length-1)*(v+f*u[i]));
 // 各行を切り詰める前に、相関を保つ共通の倍率で上下限に収める。
 if(!n.anchor&&center>n.lo&&center<n.hi){
 for(const z of shape)if(z)scale=Math.min(scale,((z>0?n.hi:n.lo)-center)/z);
 scale=Math.max(scale,n.sdLow||0)
 }
 return shape.map(z=>center+scale*z)
}
function flexGroups(e,p,rows,rnd){
 const map=new Map(p.groups.map((h,i)=>[h.label,{...h,i}])),goals=new Map(e.r.means);
 const hs=rows.map(i=>map.get(catKey(e.a.v,e.a.col[i])));
 const errors=rows.map((i,k)=>+e.b.col[i]-hs[k].mean);
 if(e.kind==='群別平均')return errors.map((x,k)=>x+goals.get(hs[k].label));
 const between=standardized(hs.map(h=>h.mean))||standardized(hs.map(h=>h.i));
 let within=standardized(errors);
 if(!within||within.scale<1e-12){
 const noise=rows.map(()=>rnd()),sum=p.groups.map(()=>0);
 hs.forEach((h,i)=>sum[h.i]+=noise[i]);
 within=standardized(noise.map((x,i)=>x-sum[hs[i].i]/hs[i].n))
 }
 const t=e.r.target;
 const scale=e.b.anchor?(e.b.hi-e.b.lo)*(.08+.24*rnd()):p.all.sd||1;
 return rows.map((_,i)=>p.all.mean+scale*Math.sqrt(rows.length-1)*(Math.sqrt(t)*(between?.u[i]||0)+Math.sqrt(1-t)*(within?.u[i]||0)))
}
function flexV(e,p,rnd){
 const t=catCopy(p.t),pick=n=>Math.floor(rnd()*n),target=e.r.target;
 if(p.I.length===1&&p.J.length===1){
 const i=p.I[0],j=p.J[0];t[i][j]--;t[1-i%2][1-j%2]++
 }
 let best=p.reason?Infinity:Math.abs(p.r-target);
 const start=performance.now();
 for(let k=0;k<500&&best>e.r.tolerance&&performance.now()-start<9;k++){
 const i=pick(p.A.length),j=pick(p.B.length);
 if(!t[i][j])continue;
 const row=e.a.access===2&&(e.b.access!==2||rnd()<.5);
 const a=row?pick(p.A.length):i,b=row?j:pick(p.B.length);
 if(i===a&&j===b)continue;
 t[i][j]--;t[a][b]++;
 const q=catStats(p.A,p.B,t),err=Math.abs(q.r-target);
 if(err<best&&!tableIssue(e,q))best=err;
 else{t[i][j]++;t[a][b]--}
 }
 return t
}
function flexTable(e,p,rows,t,rnd){
 const {a,b}=e,left=catCopy(t),pending=[];
 const indices=(n,keys)=>{const m=new Map(keys.map((x,i)=>[x,i]));return i=>m.get(catKey(n.v,n.col[i]))};
 const ri=indices(a,p.A),ci=indices(b,p.B);
 for(let k=rows.length-1;k>0;k--){const j=Math.floor(rnd()*(k+1));[rows[k],rows[j]]=[rows[j],rows[k]]}
 for(const i of rows){if(left[ri(i)][ci(i)])left[ri(i)][ci(i)]--;else pending.push(i)}
 const slots=new Map(),key=(i,j)=>a.access!==2?i:b.access!==2?j:0;
 left.forEach((row,i)=>row.forEach((count,j)=>{
 if(!count)return;
 const k=key(i,j);if(!slots.has(k))slots.set(k,[]);
 for(let z=0;z<count;z++)slots.get(k).push([i,j])
 }));
 const x=a.col.slice(),y=b.col.slice();
 for(const i of pending){
 const pair=slots.get(key(ri(i),ci(i)))?.pop();if(!pair)return [];
 if(a.access===2)x[i]=a.values.get(p.A[pair[0]]);
 if(b.access===2)y[i]=b.values.get(p.B[pair[1]])
 }
 return [[a,x],[b,y]].filter(([n])=>n.access===2)
}
function seedTableAssignments(edges,rnd){
 const pending=edges.filter(e=>e.a.access===2&&e.b.access===2).sort((a,b)=>b.w-a.w);
 const assigned=new Set();
 while(pending.length){
 const next=pending.findIndex(e=>assigned.has(e.a)!==assigned.has(e.b));
 const [e]=pending.splice(Math.max(0,next),1);
 if(assigned.has(e.a)&&assigned.has(e.b))continue;
 const a=assigned.has(e.a)?{...e.a,access:0,move:false}:e.a;
 const b=assigned.has(e.b)?{...e.b,access:0,move:false}:e.b;
 for(const [n,col] of proposeFlex({...e,a,b},evaluatePair(e.r,a,b),0,rnd))n.col=col;
 assigned.add(e.a);assigned.add(e.b)
 }
}
// 有効行に各群を配置してから、平均を制約内へ移動する。丸め残差も群内で配分する。
function needsGroups(e,p){
 return e.flex&&e.kind==='群別平均'&&e.a.access===2&&p.groups?.some(h=>!h.n)
}
// 目標平均の加重和に合うよう各群に1件ずつ確保し、残りの人数を再配分する。
function assignForMeans(e,rows){
 const {a,b,r}=e,ordered=r.means.slice().sort((u,v)=>u[1]-v[1]);
 const count=ordered.length,extra=rows.length-count;
 const sizes=ordered.map((_,i)=>1+Math.floor(extra/count)+(i<extra%count?1:0));
 const mean=b.anchor.mean;
 let gap=mean*rows.length-catSum(ordered.map(([,goal],i)=>goal*sizes[i]));
 const to=gap>0?count-1:0;
 for(let j=0;j<count-1;j++){
 const from=to?j:count-1-j,delta=ordered[to][1]-ordered[from][1];
 if(!delta)continue;
 const move=Math.max(0,Math.min(sizes[from]-1,Math.round(gap/delta)));
 gap-=move*delta;sizes[from]-=move;sizes[to]+=move
 }
 const x=a.col.slice(),indices=rows.slice().sort((i,j)=>b.col[i]-b.col[j]);
 let k=0;
 ordered.forEach(([key],i)=>{
 for(let j=0;j<sizes[i];j++)x[indices[k++]]=a.values.get(key)
 });
 return x
}
function rebuildGroups(e,p,rows,rnd){
 const {a,b,r}=e,groups=p.groups,proposal=[];
 let x=a.col;
 if(e.kind==='群別平均'&&b.anchor&&a.access===2&&rows.length>=groups.length){
 x=assignForMeans(e,rows);
 proposal.push([a,x])
 }else if(a.access===2&&groups.some(h=>!h.n)&&rows.length>=groups.length){
 x=x.slice();
 rows.forEach((i,k)=>x[i]=a.values.get(groups[k%groups.length].label));
 proposal.push([a,x]);
 p=groupStats(a.v,b.v,x,b.col)
 }
 if(b.access!==2)return proposal;
 const y=b.col.slice(),cols=new Map(p.groups.map(h=>[h.label,[]]));
 for(const i of rows)cols.get(catKey(a.v,x[i])).push(i);
 if(e.kind==='群別平均'){
 const anchors=new Set();
 if(b.anchor){
 const sorted=rows.slice().sort((i,j)=>y[i]-y[j]);
 const first=sorted[0],last=sorted.at(-1);
 if(+y[first]===b.lo)anchors.add(first);
 if(+y[last]===b.hi)anchors.add(last)
 }
 for(const [key,goal] of r.means){
 const all=cols.get(key),ids=all?.filter(i=>!anchors.has(i));
 if(!ids?.length)continue;
 const fixedSum=all.reduce((s,i)=>anchors.has(i)?s+(+y[i]):s,0);
 const target=Math.max(b.lo,Math.min(b.hi,(goal*all.length-fixedSum)/ids.length));
 const step=b.v.type==='integer'?1:10**-(b.v.digits??b.v.displayDigits??10);
 const values=ids.map(i=>+y[i]);
 // 反復的に飽和した値を除いて、残る合計差を配る。
 for(let pass=0;pass<20;pass++){
 const gap=target*ids.length-catSum(values);
 if(Math.abs(gap)<1e-10)break;
 const free=z=>gap>0?z<b.hi:z>b.lo;
 const count=values.filter(free).length;if(!count)break;
 for(let j=0;j<ids.length;j++)if(free(values[j]))values[j]=Math.max(b.lo,Math.min(b.hi,values[j]+gap/count))
 }
 let residual=0;
 ids.forEach((i,j)=>{
 y[i]=numericProposal(b,values[j]+residual);
 residual+=values[j]-y[i]
 });
 let gap=target*ids.length-catSum(ids.map(i=>y[i]));
 for(const i of ids){
 if(Math.abs(gap)<step/2)break;
 const next=numericProposal(b,y[i]+gap);
 gap-=next-y[i];y[i]=next
 }
 }
 }else{
 const values=flexGroups({...e,a:{...a,col:x}},p,rows,rnd);
 rows.forEach((i,k)=>y[i]=numericProposal(b,values[k]))
 }
 proposal.push([b,y]);return proposal
}
// 片方の度数を保ったまま独立表と完全な対応表を混合し、最大剰余法で整数にする。
function rebuildV(e,p,rnd){
 const flip=e.a.access===2&&(e.b.access!==2||p.I.length<p.J.length);
 const fixedAxis=flip?e.b:e.a,counts=flip?p.C:p.R;
 const m=counts.length,n=flip?p.A.length:p.B.length;
 const size=fixedAxis.access===2?counts.map((_,i)=>Math.floor(p.n/m)+(i<p.n%m?1:0)):counts;
 const active=size.flatMap((z,i)=>z?[i]:[]);
 if(active.length<2)return null;
 const offset=Math.floor(rnd()*n),to=new Map(active.map((i,k)=>[i,(k+offset)%n]));
 const margins=Array(n).fill(0);
 for(const i of active)margins[to.get(i)]+=size[i];
 const t=size.map((s,i)=>{
 const weights=margins.map((z,j)=>s*((1-e.r.target)*z/p.n+e.r.target*Number(to.get(i)===j)));
 const row=weights.map(Math.floor),left=s-catSum(row);
 const rank=weights.map((x,j)=>[j,x-row[j]]).sort((a,b)=>b[1]-a[1]);
 for(let k=0;k<left;k++)row[rank[k][0]]++;
 return row
 });
 return flip?transposeGrid(t):t
}
function proposeFlex(e,p,k,rnd){
 const rows=validRows(e),pick=a=>a[Math.floor(rnd()*a.length)],changes=[e.a,e.b].filter(n=>n.access===2);
 const movable=[e.a,e.b].filter(n=>n.move);
 if(!movable.length)return [];
 const direct=changes.length&&(k<3||rnd()<.46);
 if(direct&&isCat(e.r)){
 const allocate=(goal,current,n)=>goal.some(row=>row.some(x=>x>0))?scaleGoal(goal,n):catCopy(current);
 let t;
 if(!e.goal)t=(k%3===0?rebuildV(e,p,rnd):null)||flexV(e,p,rnd);
 else if(e.a.access!==2)t=e.goal.map((row,i)=>allocate([row],[p.t[i]],p.R[i])[0]);
 else if(e.b.access!==2)t=transposeGrid(transposeGrid(e.goal).map((col,j)=>allocate([col],[p.t.map(row=>row[j])],p.C[j])[0]));
 else t=allocate(e.goal,p.t,p.n);
 return flexTable(e,p,rows,t,rnd)
 }
 if(direct&&isGroup(e.r)&&(k%3===0||p.reason))return rebuildGroups(e,p,rows,rnd);
 let n=pick(movable);
 if(direct&&e.kind==='r'){
 const constants=changes.filter(m=>!standardized(rows.map(i=>+m.col[i])));
 if(constants.length===2)return constants.map(m=>[m,m.col.map((x,i)=>x===null||otherNode(e,m).col[i]===null?x:numericProposal(m,+x+(rnd()-.5)*6))]);
 n=constants[0]||(k===0&&changes.find(m=>m.v.id===e.r.adjustVariableId))||pick(changes)
 }else if(direct&&isGroup(e.r)&&e.b.access===2)n=e.b;
 const col=n.col.slice();
 if(direct&&quantitative(n.v)){
 const values=e.kind==='r'?flexCorrelation(e,n,rows,rnd,k%3!==2):flexGroups(e,p,rows,rnd);
 const fraction=k<3||k%2===0?1:Math.pow(.5,1+Math.floor(rnd()*5));
 rows.forEach((i,j)=>col[i]=numericProposal(n,+col[i]+fraction*(values[j]-col[i])))
 }else{
 const i=pick(rows);
 if(n.access===1||rnd()<.35){
 const j=pick(rows);
 if(n.access===1&&n.edges.some(f=>f.goal&&(otherNode(f,n).col[i]===null)!==(otherNode(f,n).col[j]===null)))return [];
 [col[i],col[j]]=[col[j],col[i]]
 }else if(quantitative(n.v))col[i]=numericProposal(n,+col[i]+(rnd()-.5)*(n.anchor?n.hi-n.lo:Math.max(2,(n.spread||n.ref?.sd||1)*4)));
 else col[i]=n.values.get(pick(n.labels))
 }
 return [[n,col]]
}
function verifyFlex(n,col){
 checkValues(n.v,col,n.orig.length);
 if(col.some((v,i)=>(v===null)!==(n.orig[i]===null)))throw Error('欠損位置が不一致です。');
 if(!n.move&&!catSame(n.orig,col))throw Error('変更禁止列に差があります。');
 if(n.access===1&&!sameBag(n.orig,col))throw Error('並べ替えの検証に失敗しました。');
 if(n.ids&&!meetsMoments(n,...ruleMoments(n,col)))throw Error(n.v.name+' の平均または標準偏差が許容範囲外です。');
 if(n.anchor&&!keepsRange(n,col))throw Error(n.v.name+' の平均・最小・最大が一致しません。');
 if(quantitative(n.v)){
 if(col.some(x=>x!==null&&(+x<n.lo||+x>n.hi)))throw Error(n.v.name+' の上下限を確認してください。')
 }else if(col.some(x=>x!==null&&!n.values.has(catKey(n.v,x))))throw Error('未定義のカテゴリーです。')
}
function sameBag(a,b){
 const counts=new Map();
 for(const x of a)counts.set(x,(counts.get(x)||0)+1);
 for(const x of b){if(!counts.get(x))return false;counts.set(x,counts.get(x)-1)}
 return true
}
