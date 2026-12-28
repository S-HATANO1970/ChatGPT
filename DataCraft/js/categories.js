'use strict';
// カテゴリー間の関連。variableIds は行、列の順。
const isCat=r=>r?.type==='categorical_association', catCache=new WeakMap();
const transposeGrid=t=>t[0]?.map((_,j)=>t.map(row=>row[j]))||[];
const catCopy=t=>t.map(row=>row.slice()),catSame=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const catSum=a=>a.reduce((s,x)=>s+x,0);
const catPatterns={custom:'カスタム',ind:'独立に近い',more:'指定セルを多く',less:'指定セルを少なく',diag:'対角線に集中',rev:'逆対角線に集中'};
// 正則化上側不完全ガンマ。小さい x は級数、大きい x は連分数。
function chiTail(df,chi){
 const a=df/2,x=chi/2;
 if(!x)return 1;
 const scale=Math.exp(a*Math.log(x)-x-logG(a));
 if(x<a+1){
 let t=1/a,s=t;
 for(let k=1;k<=10000;k++){t*=x/(a+k);s+=t;if(t<s*1e-15)return Math.max(0,1-scale*s)}
 }else{
 let b=x+1-a,c=1e280,d=1/b,h=d;
 for(let k=1;k<=10000;k++){
 const u=k*(a-k);b+=2;d=1/((b+u*d)||1e-280);c=(b+u/c)||1e-280;
 const f=c*d;h*=f;if(Math.abs(f-1)<1e-14)return Math.min(1,h*scale)
 }
 }
 return null
}
const catP=p=>!finite(p.prob)?'算出不可':p.prob<1e-12?'＜ 10⁻¹²':'= '+fmt(p.prob);
function catStats(A,B,t){
 const R=t.map(catSum),C=B.map((_,j)=>catSum(t.map(row=>row[j]))),n=catSum(R);
 const I=R.flatMap((x,i)=>x?[i]:[]),J=C.flatMap((x,j)=>x?[j]:[]);
 const df=(I.length-1)*(J.length-1),den=n*Math.min(I.length-1,J.length-1);
 const p={A,B,t,R,C,n,I,J,df,den};
 if(!n||I.length<2||J.length<2)return {...p,reason:n?'両軸に有効なカテゴリーが2つ以上必要です。':'有効ペアがありません。'};
 let chi=0,min=Infinity,low=0;
 for(const i of I)for(const j of J){
 const e=R[i]*C[j]/n;chi+=(t[i][j]-e)**2/e;min=Math.min(min,e);if(e<5)low++
 }
 return {...p,chi,min,low,prob:chiTail(df,chi),r:Math.min(1,Math.sqrt(chi/den))}
}
const catKey=(v,x)=>String(projection(v,x));
function crossData(a,b,x=current(a),y=current(b)){
 const A=groupLabels(a,x),B=groupLabels(b,y);
 if(A.length*B.length>100000)return {A:[],B:[],t:[],reason:'10万セルを超えます。カテゴリーを統合するか識別用に指定してください。',large:true};
 const t=A.map(()=>B.map(()=>0));
 if(!x||!y||x.length!==y.length)return {...catStats(A,B,t),missing:true,reason:'データ生成後に計算できます。'};
 const rows=new Map(A.map((k,i)=>[k,i])),cols=new Map(B.map((k,i)=>[k,i]));
 for(let i=0;i<x.length;i++)if(x[i]!==null&&y[i]!==null)t[rows.get(catKey(a,x[i]))][cols.get(catKey(b,y[i]))]++;
 return catStats(A,B,t)
}
const ordinalPair=(a,b)=>a?.type==='ordinal'&&b?.type==='ordinal';
// 有効ペアの周辺度数から各水準の中心化した平均順位を求め、セル度数で重み付けする。
function ordinalCross(p){
 if(p.reason)return p;
 function ranks(keys,counts){
 let offset=0,ss=0;
 const map=new Map();
 keys.forEach((key,i)=>{
 const value=offset+(counts[i]-p.n)/2;
 map.set(key,value);ss+=counts[i]*value*value;offset+=counts[i]
 });
 return {map,scale:1,norm:Math.sqrt(ss)}
 }
 const X=ranks(p.A,p.R),Y=ranks(p.B,p.C);
 let sum=0;
 for(const i of p.I)for(const j of p.J)sum+=p.t[i][j]*X.map.get(p.A[i])*Y.map.get(p.B[j]);
 return {...p,r:clampR(sum/X.norm/Y.norm),X,Y,gx:X.map,my:Y.map,ranked:true}
}
function catMeasure(r){
 if(isRank(r))return ordinalCross(catMeasure({...r,mode:'v'}));
 const [a,b]=r.variableIds.map(variableById),x=current(a),y=current(b);
 if(!x||!y||[a,b].some(v=>data.design.variables.find(z=>z.id===v.id)?.type!==v.type))return crossData(a,b,null,null);
 let cache=catCache.get(x);if(!cache){cache=new WeakMap();catCache.set(x,cache)}
 const key=JSON.stringify([a,b].map(v=>[v.type,v.order,v.levels?.map(l=>l.label)]));
 if(cache.get(y)?.key!==key)cache.set(y,{key,p:crossData(a,b,x,y)});
 return cache.get(y).p
}
function newCat(a,b,p=crossData(a,b)){
 return {...newLink(a.id,b.id,p.r??.3),type:'categorical_association',mode:p.missing?'v':'table',A:p.A,B:p.B,cells:catCopy(p.t),pattern:'custom',cell:[0,0]}
}
// 組み合わせの向きは独立時の期待度数との差で判定する。
// 旧形式の単一指定も同じ配列として読み取る。
const pairGoals=r=>r.directions??(r.focus?[r.focus]:[]);
const hasPairGoal=r=>isCat(r)&&r.mode==='v'&&(!!r.trend||pairGoals(r).length>0);
const trendText=sign=>sign===1?'徐々に増える':sign===-1?'徐々に減る':'指定なし';
// 順序軸の各水準で、相手カテゴリーの条件付き比率、または相手の平均水準番号を比較する。
function trendSeries(trend,p,label){
 const {axis}=trend,levels=axis?p.B:p.A,other=axis?p.A:p.B,k=other.indexOf(label);
 return levels.map((_,i)=>{
 const n=axis?p.C[i]:p.R[i];
 if(!n)return null;
 const count=j=>axis?p.t[j][i]:p.t[i][j];
 if(label!==null)return k<0?null:count(k)/n;
 return other.reduce((sum,x,j)=>sum+(j+1)*count(j),0)/n
 })
}
function trendGap(trend,p){
 let gap=0;
 for(const {label,sign} of trend.items){
 const values=trendSeries(trend,p,label);
 for(let i=1;i<values.length;i++){
 const a=values[i-1],b=values[i];
 if(a===null||b===null)gap++;
 else if(sign*(b-a)<=0)gap+=1+Math.abs(b-a)
 }
 }
 return gap
}
function trendReport(r,p,q){
 const {axis,items}=r.trend,levels=axis?p.B:p.A;
 const rows=[];
 for(const {label,sign} of items){
 const title=(label===null?'平均水準番号':label+' の割合')+' ・ '+trendText(sign);
 for(const z of q?[p,q]:[p])rows.push([title+(q?(z===p?'（前）':'（後）'):''),...trendSeries(r.trend,z,label).map(x=>x===null?'—':label===null?fmt(x):pct(x))])
 }
 return table(['傾向',...levels],rows)
}
function pairGap(r,p){
 if(!hasPairGoal(r))return 0;
 if(!p.A||!p.B||!p.n)return 1;
 if(r.trend)return trendGap(r.trend,p);
 let gap=0;
 for(const {row,col,sign} of pairGoals(r)){
 const i=p.A.indexOf(row),j=p.B.indexOf(col);
 if(i<0||j<0){gap++;continue}
 const diff=sign*(p.t[i][j]-p.R[i]*p.C[j]/p.n);
 if(diff<=0)gap+=1-diff
 }
 return gap
}
function directionIssue(r,p){
 if(!hasPairGoal(r))return '';
 if(r.trend){
 const {axis,items}=r.trend,other=axis?p.A:p.B;
 if(items.some(x=>x.label!==null&&!other.includes(x.label)))return 'カテゴリーが変わりました。指定をクリアしてください。';
 if(items.length===other.length&&items.every(x=>x.sign===items[0].sign))return '全カテゴリーの割合を同時に増減させることはできません。';
 return ''
 }
 const rows=new Map(),cols=new Map();
 for(const {row,col,sign} of pairGoals(r)){
 if(!p.A.includes(row)||!p.B.includes(col))return 'カテゴリーが変わりました。指定をクリアして再設定してください。';
 rows.set(row,(rows.get(row)||0)+sign);
 cols.set(col,(cols.get(col)||0)+sign)
 }
 for(const [label,sum] of rows)if(Math.abs(sum)===p.B.length)return '行「'+label+'」のすべてを同じ方向には指定できません。';
 for(const [label,sum] of cols)if(Math.abs(sum)===p.A.length)return '列「'+label+'」のすべてを同じ方向には指定できません。';
 return ''
}
// 指定した全セルに重みを付け、行・列合計を合わせながら目標 V に近い強さを探す。
function directionGrid(r,p,target){
 const signs=p.A.map(()=>p.B.map(()=>0));
 for(const {row,col,sign} of pairGoals(r)){
 const i=p.A.indexOf(row),j=p.B.indexOf(col);
 if(i>=0&&j>=0)signs[i][j]=sign
 }
 if(r.trend){
 const {axis,items}=r.trend,levels=axis?p.B:p.A,other=axis?p.A:p.B;
 const slope=new Map(items.map(x=>[x.label,x.sign]));
 const score=(i,n)=>2*i/Math.max(1,n-1)-1;
 levels.forEach((_,i)=>other.forEach((label,j)=>{
 const value=score(i,levels.length)*(slope.has(null)?slope.get(null)*score(j,other.length):slope.get(label)||0);
 signs[axis?j:i][axis?i:j]=value
 }))
 }
 let lo=0,hi=6,best=p.t,loss=Infinity;
 for(let k=0;k<10;k++){
 const scale=(lo+hi)/2;
 const t=catFit(p,signs.map((row,i)=>row.map((sign,j)=>p.R[i]*p.C[j]/p.n*Math.exp(scale*sign))));
 const q=catStats(p.A,p.B,t),score=pairGap(r,q)+Math.abs(q.r-target);
 if(score<loss){loss=score;best=t}
 if(q.r<target)lo=scale;else hi=scale
 }
 return best
}
// 目標件数の許容率。整数件数なので、許容できる差の端数は切り捨てる。
const tableTolerance=r=>r.tableTolerance??20;
function cellExcess(value,goal,rate){
 return Math.max(0,Math.abs(value-goal)-Math.floor(goal*rate/100+1e-10))
}
function validCat(r){
 if(r.tableTolerance!==undefined&&(!finite(r.tableTolerance)||r.tableTolerance<0||r.tableTolerance>100))return false;
 const labels=a=>Array.isArray(a)&&a.every(x=>typeof x==='string')&&new Set(a).size===a.length;
 if(r.trend){
 const {axis,items}=r.trend;
 if(![0,1].includes(axis)||!Array.isArray(items)||!items.length||items.some(x=>!x||![-1,1].includes(x.sign)||!(typeof x.label==='string'||x.label===null&&items.length===1))||new Set(items.map(x=>x.label)).size!==items.length)return false
 }
 const goals=pairGoals(r);
 if(!Array.isArray(goals)||goals.some(x=>!x||![-1,1].includes(x.sign)||typeof x.row!=='string'||typeof x.col!=='string')||new Set(goals.map(x=>JSON.stringify([x.row,x.col]))).size!==goals.length)return false;
 return labels(r.A)&&labels(r.B)&&['table','v','spearman'].includes(r.mode)&&r.target>=(isRank(r)?-1:0)&&r.tolerance<=1&&Object.hasOwn(catPatterns,r.pattern)&&Array.isArray(r.cell)&&r.cell.length===2&&r.cell.every(x=>integer(x)&&x>=0)&&Array.isArray(r.cells)&&r.cells.length===r.A.length&&r.cells.every(row=>Array.isArray(row)&&row.length===r.B.length&&row.every(x=>Number.isSafeInteger(x)&&x>=0))
}
function alignedCells(r,p){
 const a=new Map(r.A.map((x,i)=>[x,i])),b=new Map(r.B.map((x,i)=>[x,i]));
 if(a.size!==p.A.length||b.size!==p.B.length||p.A.some(x=>!a.has(x))||p.B.some(x=>!b.has(x)))return null;
 return p.A.map(x=>p.B.map(y=>r.cells[a.get(x)][b.get(y)]))
}
const marginsMatch=(p,q)=>catSame(p.R,q.R)&&catSame(p.C,q.C);
function catState(r,p){
 if(p.missing)return 'データ未生成';
 if(r.mode!=='table')return p.reason?'計算不可':!pairGap(r,p)&&meets(p.r,r.target,r.tolerance)?'目標達成':'目標未達';
 if(!p.n)return '計算不可';
 const t=alignedCells(r,p);
 if(!t)return '要再設定';
 return tableGap(p.t,t,tableTolerance(r))===0?'目標達成':'目標未達'
}
function catNetwork(){
 const vars=design.variables.filter(groupVar),pairs=[];let total=0,unavailable=0;
 for(let i=0;i<vars.length;i++)for(let j=0;j<i;j++){
 const variableIds=[vars[j].id,vars[i].id],type='categorical_association',mode=ordinalPair(vars[j],vars[i])?$('ordinalPairMetric').value:'v',{r,n}=catMeasure({variableIds,type,mode});total++;
 if(finite(r))pairs.push({variableIds,type,mode,r,n});else unavailable++
 }
 return {total,unavailable,pairs:pairs.sort((a,b)=>Math.abs(b.r)-Math.abs(a.r))}
}
function catInfo(p){
 if(p.ranked)return '<p><b>Spearman ρ = '+fmt(p.r)+'</b>　有効 '+p.n+' ペア</p><small>両変数の水準順を使い、同順位には平均順位を割り当てます。</small>';
 if(p.reason)return '<p class="warn">'+esc(p.reason)+'　有効 '+(p.n??'—')+' ペア</p>';
 return '<p><b>Cramérの V = '+fmt(p.r)+'</b>　有効 '+p.n+' ペア<br>Pearson χ² = '+fmt(p.chi)+'（補正なし）　df = '+p.df+'　p '+catP(p)+'</p><small>最小期待度数 '+fmt(p.min)+' ／ 5未満 '+p.low+' セル（'+pct(p.low/(p.I.length*p.J.length))+'） ／ 1未満 '+(p.min<1?'あり':'なし')+'</small>'+(p.low?'<p class="warn">期待度数が小さいため、近似 p 値の解釈には注意してください。</p>':'')
}
function catValue(p,i,j,mode){
 const o=p.t[i][j],a=p.R[i],b=p.C[j],e=a*b/p.n;
 if(mode==='row')return o/a;
 if(mode==='col')return o/b;
 if(mode==='all')return o/p.n;
 if(mode==='expected')return e;
 if(mode==='resid')return (o-e)/Math.sqrt(e*(1-a/p.n)*(1-b/p.n));
 return o
}
function catTable(p,mode='count'){
 const ratio=['row','col','all'].includes(mode);
 let peak=1;
 if(mode==='count')for(const row of p.t)for(const x of row)peak=Math.max(peak,x);
 return '<div class="scroll catGrid"><table><thead><tr><th>行 ＼ 列</th>'+p.B.map(k=>'<th>'+esc(k)+'</th>').join('')+'<th>件数</th></tr></thead><tbody>'+p.A.map((label,i)=>'<tr><th>'+esc(label)+'</th>'+p.B.map((_,j)=>{
 const x=catValue(p,i,j,mode);
 if(!finite(x))return '<td>算出不可</td>';
 const opacity=Math.min(.57,Math.abs(x)/(ratio?1:mode==='resid'?3:mode==='expected'?p.n:peak)*.57);
 return '<td style="background:rgba('+(x<0?'234,98,55':'119,82,212')+','+opacity+')">'+(ratio?pct(x):fmt(x))+'</td>'
 }).join('')+'<th>'+p.R[i]+'</th></tr>').join('')+'<tr><th>件数</th>'+[...p.C,p.n].map(x=>'<th>'+x+'</th>').join('')+'</tr></tbody></table></div>'
}
function catBars(p){
 const color=j=>'hsl('+(261+j*137.5)%360+' 55% 54%)';
 return '<div class="catBars"><b>行ごとの構成比（100%）</b><div>'+p.B.map((b,j)=>'<span style="color:'+color(j)+'">■ '+esc(b)+'</span> ').join('')+'</div>'+p.A.map((a,i)=>'<div>'+esc(a)+'<div style="display:flex;height:18px;background:#eee">'+p.t[i].map((v,j)=>v?'<span title="'+esc(p.B[j])+' '+pct(v/p.R[i])+'" style="width:'+100*v/p.R[i]+'%;background:'+color(j)+'"></span>':'').join('')+'</div></div>').join('')+'</div>'
}
function catDetail(p,showBars=true,mode='count'){
 return catInfo(p)+(p.large||p.missing?'':'<label>クロス集計・ヒートマップ<select id="catDisplay"><option value="count">観測度数</option><option value="row"'+(mode==='row'?' selected':'')+'>行パーセント</option><option value="col">列パーセント</option><option value="all">全体パーセント</option><option value="expected">期待度数</option><option value="resid">調整済み標準化残差</option></select></label><div id="catHeat">'+catTable(p,mode)+'</div><small>残差は紫が期待より多く、橙が少ない組み合わせです。</small>'+(showBars?catBars(p):''))
}
function ordinalPairSelector(a,b,analysis=false){
 if(!ordinalPair(a,b))return '';
 return '<label>表示指標<select class="ordinalPairView" onchange="switchOrdinalMetric(this.value,'+analysis+',&quot;ordinalPairMetric&quot;)"><option value="spearman">Spearman順位相関（ρ）</option><option value="v" '+($('ordinalPairMetric').value==='v'?'selected':'')+'>CramérのV</option></select></label>'
}
let catAxes=[];
function catAnalysis(d){
 const vars=d.variables.filter(groupVar);
 if(vars.length<2)return '<p class="pad">識別用を除く質的変数が2つ必要です。</p>';
 const a=vars.find(v=>v.id===catAxes[0])||vars[0],b=vars.find(v=>v!==a&&v.id===catAxes[1])||vars.find(v=>v!==a);
 catAxes=[a.id,b.id];const raw=crossData(a,b),p=ordinalPair(a,b)&&$('ordinalPairMetric').value==='spearman'?ordinalCross(raw):raw;
 queueMicrotask(()=>bindHeat(p));
 return '<div class="pad"><div class="row">'+catAxes.map((id,i)=>'<label>'+(i?'列':'行')+'変数<select onchange="if(catAxes.includes(this.value))catAxes.reverse();else catAxes['+i+']=this.value;results()">'+vars.map(v=>'<option value="'+esc(v.id)+'" '+(v.id===id?'selected':'')+'>'+esc(v.name)+'</option>').join('')+'</select></label>').join('')+'<button onclick="catAxes.reverse();results()">行と列を入れ替え</button></div>'+ordinalPairSelector(a,b,true)+catDetail(p)+'</div>'
}
function bindHeat(p,root=$('result')){
 const el=root.querySelector('#catDisplay');if(el)el.onchange=()=>root.querySelector('#catHeat').innerHTML=catTable(p,el.value)
}

// IPF 後に切り下げ、残余を小数部の大きいセルから配分する。
function catFit(p,t){
 const z=t.map(row=>row.map(x=>x+.001));
 for(let k=0;k<120;k++){
 for(let i=0;i<z.length;i++){
 const f=p.R[i]/(catSum(z[i])||1);z[i]=z[i].map(x=>x*f)
 }
 for(let j=0;j<p.B.length;j++){
 const f=p.C[j]/(catSum(z.map(row=>row[j]))||1);for(const row of z)row[j]*=f
 }
 if(z.every((row,i)=>Math.abs(catSum(row)-p.R[i])<1e-7))break
 }
 const R=p.R.slice(),C=p.C.slice(),rank=[];
 const grid=z.map((row,i)=>row.map((x,j)=>{
 const v=Math.min(R[i],C[j],Math.floor(x));R[i]-=v;C[j]-=v;rank.push([i,j,x-v]);return v
 }));
 rank.sort((a,b)=>b[2]-a[2]);
 for(const [i,j] of rank)if(R[i]&&C[j]){grid[i][j]++;R[i]--;C[j]--}
 for(const [i,j] of rank){const d=Math.min(R[i],C[j]);grid[i][j]+=d;R[i]-=d;C[j]-=d}
 return grid
}
function catPattern(p,kind,i,j){
 const w=p.R.map((v,x)=>p.C.map((u,y)=>v*u/p.n*(['diag','rev'].includes(kind)?(x===(kind==='diag'?y:p.B.length-1-y)?8:1):1)));
 if(kind==='more'||kind==='less'){
 const t=catCopy(p.t);
 for(const a of p.I)for(const b of p.J)if(i!==a&&j!==b){
 const d=kind==='more'?Math.min(t[i][b],t[a][j]):-Math.min(t[i][j],t[a][b]);
 changeFour(t,i,a,j,b,d)
 }
 return t
 }
 return catFit(p,w)
}
function changeFour(t,i,k,j,l,d){
 t[i][j]+=d;t[k][l]+=d;t[i][l]-=d;t[k][j]-=d
}
function exactV(p,target){
 const [i,k]=p.I,[j,l]=p.J,a=p.R[i],b=p.C[j],den=Math.sqrt(a*b*p.R[k]*p.C[l]);
 const low=Math.max(0,a+b-p.n),high=Math.min(a,b),v=x=>Math.abs(x*p.n-a*b)/den;
 let best=p.t[i][j],min=1,max=0;
 for(let x=low;x<=high;x++){
 const r=v(x);min=Math.min(min,r);max=Math.max(max,r);
 if(Math.abs(r-target)<Math.abs(v(best)-target))best=x
 }
 const t=catCopy(p.t);changeFour(t,i,k,j,l,best-p.t[i][j]);
 return {t,min,max,closest:v(best),tries:high-low+1}
}
function exactNote(p,r){
 if(p.reason||p.I.length!==2||p.J.length!==2)return '多カテゴリーの候補は探索結果です。最適性の保証はありません。';
 const {min,max,closest}=exactV(p,r.target);
 return '厳密な範囲 '+fmt(min)+' ～ '+fmt(max)+'（離散値）／ 最近値 '+fmt(closest)+(meets(closest,r.target,r.tolerance)?'':'。許容誤差内には到達できません。')
}
async function searchCat(p,r,job){
 if(p.I.length===2&&p.J.length===2)return exactV(p,r.target);
 const rng=randomSource((design.seed^712399)>>>0),pick=a=>a[Math.floor(rng()*a.length)];
 let best=p.t,err=Math.abs(p.r-r.target),tries=0,tick=performance.now(),start=tick;
 if(err<=r.tolerance)return {t:best,tries};
 for(let pass=0;pass<6;pass++){
 const t=pass===0?catCopy(p.t):pass===1?catFit(p,p.t.map(row=>row.map(()=>1))):catPattern(p,'more',pick(p.I),pick(p.J));
 let chi=catStats(p.A,p.B,t).chi,loss=Math.abs(Math.sqrt(chi/p.den)-r.target),idle=0;
 for(;idle<10000&&loss>1e-8&&tries<150000;idle++){
 if(!(tries++%1024)){
 if(performance.now()-start>2000)break;
 if(performance.now()-tick>16){$('corBody').textContent='目標表を探索中　'+tries+' 回';await new Promise(ok=>setTimeout(ok,0));if(job.cancelled)return;tick=performance.now()}
 }
 const i=pick(p.I),k=pick(p.I),j=pick(p.J),l=pick(p.J);
 if(i===k||j===l)continue;
 const limit=Math.min(t[i][l],t[k][j]);if(!limit)continue;
 const d=rng()<.6?1:1+Math.floor(rng()*limit);
 const delta=(a,b,h)=>h*(2*t[a][b]+h)*p.n/(p.R[a]*p.C[b]);
 const next=Math.max(0,chi+delta(i,j,d)+delta(k,l,d)+delta(i,l,-d)+delta(k,j,-d)),e=Math.abs(Math.sqrt(next/p.den)-r.target);
 if(e<loss-1e-14){changeFour(t,i,k,j,l,d);loss=e;chi=next;idle=0}
 }
 const check=Math.abs(catStats(p.A,p.B,t).r-r.target);
 if(check<err){best=t;err=check}
 if(err<1e-8||performance.now()-start>2000||tries>=150000)break
 }
 return {t:best,tries}
}
// 先に各セルで維持できる行を確保し、余剰の実値を列カテゴリー別に再利用する。
function assignCat(a,b,p,t,moveRow){
 const [u,v,A,B,need]=moveRow?[b,a,p.B,p.A,transposeGrid(t)]:[a,b,p.A,p.B,catCopy(t)];
 const x=current(u),y=current(v),out=y.slice(),pool=B.map(()=>[]),slots=A.map(()=>[]);
 const ri=new Map(A.map((v,i)=>[v,i])),ci=new Map(B.map((v,i)=>[v,i]));
 for(let k=0;k<x.length;k++){
 if(x[k]===null||y[k]===null)continue;
 const i=ri.get(catKey(u,x[k])),j=ci.get(catKey(v,y[k]));
 if(need[i][j])need[i][j]--;
 else{pool[j].push(y[k]);slots[i].push(k)}
 }
 need.forEach((row,i)=>row.forEach((n,j)=>{for(let k=0;k<n;k++)out[slots[i].pop()]=pool[j].pop()}));
 return out
}
async function startCat(){
 const r=activeRelation(),p=catMeasure(r),[a,b]=r.variableIds.map(variableById),v=variableById(r.adjustVariableId),move=v===a;
 if(corJob||p.reason)return;
 if(locked(v)&&!confirm('固定変数「'+v.name+'」のカテゴリーを並べ替えますか？適用すると固定値も更新します。'))return;
 const job={cancelled:false};corJob=job;corCandidate=null;
 const dialog=$('corDialog');dialog.querySelector('h2').textContent='カテゴリー間の関連 ・ 調整プレビュー';
 $('corBody').textContent='探索中…';$('corChoice').innerHTML='';$('corApply').hidden=true;$('corCancel').textContent='中断';dialog.showModal();dialog.scrollTop=0;
 try{
 for(const u of [a,b])editGuard(data.design.variables.find(z=>z.id===u.id));
 const start=performance.now(),direct=r.mode==='table';
 const result=direct?{t:alignedCells(r,p),tries:0}:await searchCat(p,r,job);if(job.cancelled)return;
 const {t,tries}=result;
 if(!t||!marginsMatch(p,catStats(p.A,p.B,t)))throw Error('目標表の周辺度数が一致しません。');
 const after=assignCat(a,b,p,t,move),before=current(v);
 const q=crossData({...a,order:p.A},{...b,order:p.B},move?after:current(a),move?current(b):after);
 if(!catSame(t,q.t)||!marginsMatch(p,q)||after.some((x,i)=>x===undefined||(x===null)!==(before[i]===null)))throw Error('目標表との照合に失敗しました。適用は行いません。');
 const count=after.reduce((s,x,i)=>s+(x!==before[i]),0),ms=performance.now()-start;
 $('corBody').innerHTML='<h3>'+esc(linkTitle(r))+'　'+catState(r,q)+'</h3><p>'+count+' 行変更　'+tries+' 候補・試行　'+fmt(ms)+' ms</p><p>'+(direct?'全セル一致（度数誤差 0）':'目標 V '+r.target+' ／ 絶対誤差 '+fmt(Math.abs(r.target-q.r))+' ／ '+exactNote(p,r))+'</p><div class="groupCharts"><div><b>調整前</b>'+catInfo(p)+catTable(p)+catBars(p)+'</div><div><b>'+(direct?'目標表':'探索した候補表')+'</b>'+catTable({...p,t})+'<p>有効ペアの行合計・列合計は一致。欠損位置と全カテゴリー件数を維持します。</p></div><div><b>調整後</b>'+catInfo(q)+catTable(q)+catBars(q)+'</div></div>'+impactPreview(r,after)+'<p class="warn">調整後の p 値は教材上の確認用です。母集団についての推論は正当化できません。</p>';
 if(count){
 const j=data.design.variables.findIndex(z=>z.id===v.id);
 corCandidate=plan(j,after,'カテゴリー間の関連調整（'+linkTitle(r)+'）',v.order);corCandidate.relationshipId=r.id;
 if(v.type==='nominal')corCandidate.groupOrder=move?p.A:p.B;
 $('corChoice').innerHTML=locked(v)?'現在値と固定値を更新します。':choice(v,'corFix').replaceAll('編集後','調整後').replace('編集結果','調整結果');
 $('corApply').hidden=false
 }
 }catch(e){$('corBody').textContent=e.message}finally{if(corJob===job){corJob=null;$('corCancel').textContent='キャンセル'}}
}

function catDiff(p,q){
 return '<div class="scroll catGrid"><table><tr><th>区分</th><th>現在</th><th>目標</th><th>差</th></tr>'+[...p.A,...p.B].map((x,i)=>{
 const row=i<p.A.length,j=row?i:i-p.A.length,k=row?'R':'C',d=q[k][j]-p[k][j];
 return '<tr '+(d?'style="background:#ffe1cc"':'')+'><td>'+(row?'行 ':'列 ')+esc(x)+'</td><td>'+p[k][j]+'</td><td>'+q[k][j]+'</td><td>'+(d>0?'+':'')+d+'</td></tr>'
 }).join('')+'</table></div>'
}
// 入力した全セルの相対比を保ち、端数を大きい順に配る。周辺度数は固定しない。
function scaleGoal(t,n){
 const values=t.flat(),max=Math.max(...values);
 if(!n)return t.map(row=>row.map(()=>0));
 if(!max)throw Error('配分先の入力値を少なくとも1つ正にしてください。');
 const weights=values.map(x=>x/max),total=catSum(weights);
 const exact=weights.map(x=>x/total*n),counts=exact.map(Math.floor);
 const order=exact.map((x,i)=>[i,x-counts[i]]).sort((a,b)=>b[1]-a[1]);
 for(const [i] of order.slice(0,n-catSum(counts)))counts[i]++;
 return t.map((row,i)=>row.map((_,j)=>counts[i*row.length+j]))
}
function ratioGoal(grid,p,mode){
 if(mode==='row')return grid.map((row,i)=>scaleGoal([row],p.R[i])[0]);
 if(mode==='column')return transposeGrid(transposeGrid(grid).map((col,j)=>scaleGoal([col],p.C[j])[0]));
 return scaleGoal(grid,p.n)
}
function strengthGrid(p,strong,kind,i,j,target){
 const base=catPattern(p,'ind'),special=['more','less'].includes(kind);
 let best=strong,err=Math.abs(catStats(p.A,p.B,strong).r-target);
 for(let k=0;k<32;k++){
 const raw=base.map((row,a)=>row.map((x,b)=>x+(strong[a][b]-x)*k/32));
 const t=catFit(p,raw);
 if(special&&(t[i][j]-p.t[i][j])*(kind==='more'?1:-1)<=0)continue;
 if(!special){
 const score=z=>catSum(z.map((row,a)=>row[kind==='diag'?a:row.length-1-a]));
 if(score(t)<=score(base))continue
 }
 const e=Math.abs(catStats(p.A,p.B,t).r-target);
 if(e<err){err=e;best=t}
 }
 return best
}

function catEditor(r,seen=false,ctx=normalPairContext()){
 const {$,record,render,linkList,drawLinks}=ctx;
 const [a,b]=r.variableIds.map(variableById),rank=isRank(r),bothOrdinal=ordinalPair(a,b),p=ctx.measure?ctx.measure(r):catMeasure(r),root=$('editor'),direct=r.mode==='table';
 let t=seen?null:alignedCells(r,p);
 const options=(list,n)=>list.map((x,i)=>'<option value="'+i+'" '+(i===n?'selected':'')+'>'+esc(x)+'</option>').join('');
 const header='<h2>'+(seen?'観測':'設計')+' ・ カテゴリー間の関連</h2><div class="pad groupForm"><b>行　'+esc(a.name)+' ／ 列　'+esc(b.name)+'</b>';
 const flip='<button id="cFlip">行と列を入れ替え</button>';
 if(seen){
 root.innerHTML=header+flip+'<button class="primary" id="promotePair">この関係を設計対象に追加</button>'+ordinalPairSelector(a,b)+catDetail(p)+'</div>';
 $('cFlip').onclick=()=>observedEditor({...r,variableIds:[b.id,a.id]});
 $('promotePair').onclick=()=>createLink(a,b);bindHeat(p,root);return
 }
 const sel=(id,arr,i)=>'<select id="'+id+'">'+options(arr,i)+'</select>';
 let form='';
 if(direct&&!p.large){
 form=p.missing?'<small>生成前は目標件数を入力できます。生成後に周辺度数を確認してください。</small>':'<button id="cReset">現在の表で目標を再設定</button>';
 if(!t)form+='<b class="warn">カテゴリーが変わりました。目標表を再設定してください。</b>';
 else if(p.A.length&&p.B.length){
 const grid='<div class="scroll catGrid"><table><tr><th>目標件数</th>'+p.B.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr>'+t.map((row,i)=>'<tr><th>'+esc(p.A[i])+'</th>'+row.map((n,j)=>'<td><input class="cNum" type="number" min="0" step="1" aria-label="'+esc(p.A[i]+' × '+p.B[j])+'" value="'+n+'"></td>').join('')+'</tr>').join('')+'</table></div>';
 if(p.n)form+='<label>入力方式<select id="cInputMode"><option value="count">件数</option><option value="row" selected>行比率</option><option value="column">列比率</option><option value="total">全体比率</option></select></label><small id="cRatioHint" hidden></small>';
 form+=grid;
 if(p.n)form+='<button id="cAllocate" hidden>比率から目標件数を設定</button><small id="cRatioError" class="warn" hidden></small>';
 if(!p.reason)form+='<details><summary>周辺度数を保つ4セル編集</summary><div class="catPair">行 '+sel('cr1',p.A,0)+sel('cr2',p.A,1)+'</div><div class="catPair">列 '+sel('cc1',p.B,0)+sel('cc2',p.B,1)+'</div><small>選んだ順の対角に加算し、反対側から減算します。負数で逆方向。</small><div class="row"><input type="number" id="cDelta" value="1" step="1" style="width:80px"><button id="cFour">4セルを変更</button></div></details>'+
 '<details><summary>パターンから目標表を作る</summary><label>関連パターン'+sel('cKind',Object.values(catPatterns),Object.keys(catPatterns).indexOf(r.pattern))+'</label><div class="catPair">対象 '+sel('ci',p.A,p.A.indexOf(r.A[r.cell[0]]))+sel('cj',p.B,p.B.indexOf(r.B[r.cell[1]]))+'</div><label><input type="checkbox" id="cStrength"> パターンに目標 V を併用</label><input id="cDesired" aria-label="パターンの目標V" type="number" min="0" max="1" step="0.001" value="'+fmt(r.target)+'"><button id="cPattern">パターンを目標表に反映</button></details><button id="cFit">現在の行・列合計に合わせる</button><div id="cProposal"></div>'
 }
 }
 const ordinal=a.type==='ordinal'||b.type==='ordinal';
 const axis=r.trend?.axis??(a.type==='ordinal'?0:1),ordered=[a,b][axis],other=[b,a][axis];
 const levels=axis?p.B:p.A,targets=axis?p.A:p.B,both=other.type==='ordinal';
 const directions=ordinal?'<b>水準ごとの傾向</b><small>'+esc(ordered.name)+' の順序　'+esc(levels.join(' → '))+'<br>'+esc(other.name)+(both?' の平均水準番号（'+esc(targets.join(' → '))+'）':' の各カテゴリーの割合')+'がどう変わるかを指定します。</small><div id="cDirections" class="groupForm"></div><div class="row"><span id="cCount" class="grow"></span><button id="cClear">指定をクリア</button></div>':'<b>組み合わせの指定</b><small>独立時の期待度数より「多い」「少ない」を選びます。指定なしのセルは自動調整します。</small><div class="scroll directionGrid" id="cDirections"></div><div class="row"><span id="cCount" class="grow"></span><button id="cClear">指定をクリア</button></div>';
 const settings='<label>目標設定方法'+sel('cMode',bothOrdinal?['クロス集計表を指定','CramérのVを指定','Spearman順位相関（ρ）']:['クロス集計表を指定','CramérのVを指定'],direct?0:rank?2:1)+'</label>';
 const rankForm=rank?'<small>'+esc(a.name)+'　'+esc(p.A.join(' → '))+'<br>'+esc(b.name)+'　'+esc(p.B.join(' → '))+'</small><label>水準が上がるときの傾向<select id="cTrendSign"><option value="1">徐々に増える</option><option value="-1" '+(r.target<0?'selected':'')+'>徐々に減る</option><option disabled value="0" '+(!r.target?'selected':'')+'>ρ = 0</option></select></label>':'';
 const move='<label>並べ替えのみの場合の対象'+sel('cMove',[a.name,b.name],r.adjustVariableId===a.id?0:1)+'</label>';
 const adjusted=!ctx.p&&data?.adjustedLinks?.includes(r.id)&&p.n;
 const currentDetails='<details'+(adjusted?' open':'')+'><summary>現在のクロス集計と検定結果</summary>'+catDetail(p,!!ctx.p,adjusted?'row':'count')+'</details>';
 root.innerHTML=header+settings+'<div>現在の '+(rank?'ρ':'V')+'　<b>'+fmt(p.r)+'</b>　<small>有効 '+(p.n??'—')+' ペア</small></div>'+
 (!ctx.p&&p.n&&!p.large?'<section aria-label="現在のデータのカテゴリー構成"><h3>現在のデータのカテゴリー構成</h3>'+catBars(p)+(adjusted?currentDetails:'')+'</section>':'')+(direct?flip:'')+
 (direct?form+'<label>目標件数の許容誤差（±%）<input id="cTableTol" type="number" min="0" max="100" step="1" value="'+tableTolerance(r)+'"></label><small>セルごとに目標件数に対する割合で指定します。端数は切り捨て、目標0件は0件のままです。0%で完全一致になります。</small>':(rank?rankForm:directions)+'<label>目標 '+(rank?'ρ':'CramérのV')+'<input id="cV" type="number" min="'+(rank?-1:0)+'" max="1" step="0.001" value="'+fmt(r.target)+'"></label><input aria-label="目標'+(rank?'ρ':'V')+'" type="range" id="cRange" min="'+(rank?-1:0)+'" max="1" step=".001" value="'+fmt(r.target)+'"><label>許容誤差<input type="number" id="cTol" min="0" max="1" step="0.001" value="'+fmt(r.tolerance)+'"></label><small>目標に合わせて値やカテゴリーの割合を自動調整します。</small>')+
 '<div id="cStatus"></div><button class="primary" id="cStart" onclick="openJoint()">関係を同時調整</button>'+
 '<details class="pairOptions"><summary>調整の詳細</summary><div>'+(direct?'':flip)+move+'<div id="cExtra"></div></div></details>'+
 (adjusted?'':currentDetails)+'<button onclick="removeLink()">関係を削除</button></div>';
 bindHeat(p,root);
 if(rank)$('cTrendSign').onchange=e=>{
 record();r.target=+e.target.value*(Math.abs(r.target)||.5);
 $('cRange').value=r.target;$('cV').value=fmt(r.target);refresh()
 };
 if(!direct&&!rank){
 const grid=$('cDirections');
 function drawGrid(){
 if(ordinal){
 const items=r.trend?.items||[];
 const labels=both?[null]:targets;
 grid.innerHTML=labels.map((label,i)=>{
 const sign=items.find(x=>x.label===label)?.sign||0;
 return '<label>'+esc(label??other.name)+'<select class="cTrend" data-index="'+i+'">'+[0,1,-1].map(v=>{
 const impossible=v&&!both&&labels.length>1&&labels.every(y=>y===label||items.some(x=>x.label===y&&x.sign===v));
 return '<option value="'+v+'" '+(sign===v?'selected ':'')+(impossible&&labels.length>2?'disabled':'')+'>'+trendText(v)+'</option>'
 }).join('')+'</select></label>'
 }).join('')+(!both&&targets.length===2?'<small>2カテゴリーの割合は合計100%になるため、もう一方は自動で逆方向になります。</small>':'')+(pairGoals(r).length?'<small>以前のセル指定を保持中です。傾向を選ぶと置き換わります。</small>':'');
 return
 }
 const values=new Map(pairGoals(r).map(x=>[JSON.stringify([x.row,x.col]),x.sign]));
 grid.innerHTML='<table><thead><tr><th>行／列</th>'+p.B.map(b=>'<th>'+esc(b)+'</th>').join('')+'</tr></thead><tbody>'+p.A.map((row,i)=>'<tr><th>'+esc(row)+'</th>'+p.B.map((col,j)=>{
 const sign=values.get(JSON.stringify([row,col]))||0;
 return '<td><select class="cDirection" data-i="'+i+'" data-j="'+j+'" data-sign="'+sign+'" aria-label="'+esc(row+' × '+col)+'">'+[[0,'指定なし'],[1,'多い'],[-1,'少ない']].map(([v,label])=>'<option value="'+v+'" '+(v===sign?'selected':'')+'>'+label+'</option>').join('')+'</select></td>'
 }).join('')+'</tr>').join('')+'</tbody></table>'
 }
 function preventConflicts(){
 if(ordinal)return;
 const rows=new Map(),cols=new Map();
 for(const {row,col,sign} of pairGoals(r)){
 rows.set(row,(rows.get(row)||0)+sign);cols.set(col,(cols.get(col)||0)+sign)
 }
 for(const el of grid.querySelectorAll('select')){
 const row=p.A[el.dataset.i],col=p.B[el.dataset.j],value=+el.value;
 for(const opt of el.options){
 const v=+opt.value;
 opt.disabled=!!v&&v!==value&&((rows.get(row)||0)-value===v*(p.B.length-1)||(cols.get(col)||0)-value===v*(p.A.length-1))
 }
 }
 }
 drawGrid();preventConflicts();
 grid.onchange=event=>{
 if(ordinal){
 const i=+event.target.dataset.index,sign=+event.target.value,label=both?null:targets[i];
 let items=(r.trend?.items||[]).filter(x=>x.label!==label);
 if(!both&&targets.length===2)items=sign?[{label:targets[1-i],sign:-sign}]:[];
 if(sign)items.push({label,sign});
 record();delete r.directions;delete r.focus;
 if(items.length)r.trend={axis,items};else delete r.trend;
 drawGrid();refresh();return
 }
 const el=event.target,row=p.A[el.dataset.i],col=p.B[el.dataset.j],sign=+el.value;
 record();r.directions=pairGoals(r).filter(x=>x.row!==row||x.col!==col);delete r.focus;
 if(sign)r.directions.push({row,col,sign});
 el.dataset.sign=sign;preventConflicts();refresh()
 };
 $('cClear').onclick=()=>{record();delete r.focus;delete r.directions;delete r.trend;drawGrid();preventConflicts();refresh()}
 }
 $('cFlip').onclick=()=>{record();if(r.trend)r.trend.axis=1-r.trend.axis;for(const item of pairGoals(r))[item.row,item.col]=[item.col,item.row];r.variableIds.reverse();[r.A,r.B]=[r.B,r.A];r.cells=r.A.length&&r.B.length?transposeGrid(r.cells):r.A.map(()=>[]);r.cell.reverse();render()};
 $('cMode').onchange=e=>{record();r.mode=['table','v','spearman'][+e.target.value];if(!isRank(r))r.target=Math.abs(r.target);render()};
 $('cMove').onchange=e=>{record();r.adjustVariableId=r.variableIds[+e.target.value];refresh()};
 const fields=[...root.querySelectorAll('.cNum')];
 const inputMode=$('cInputMode');
 const readGrid=()=>p.A.map((_,i)=>p.B.map((_,j)=>fields[i*p.B.length+j].valueAsNumber));
 const ratioMode=()=>inputMode&&inputMode.value!=='count';
 let ratioPending=false;
 function completeRatio(el){
 const mode=inputMode.value,value=el.valueAsNumber;
 if(!['row','column'].includes(mode)||!finite(value)||value<0||value>100)return;
 const k=fields.indexOf(el),width=p.B.length;
 const line=mode==='row'?fields.slice(k-k%width,k-k%width+width):p.A.map((_,i)=>fields[i*width+k%width]);
 const others=line.filter(x=>x!==el);
 let rest=100-value;
 for(const x of others){
 const next=x===others.at(-1)?rest:Math.min(rest,Math.max(0,x.valueAsNumber||0));
 x.value=+next.toFixed(10);
 rest=Math.max(0,rest-next)
 }
 }
 function ratioPreview(){
 const error=$('cRatioError'),apply=$('cAllocate');
 error.textContent='';apply.disabled=false;
 try{
 if(fields.some(el=>!finite(el.valueAsNumber)||el.valueAsNumber<0))throw Error('0以上の数値を入力してください。');
 if(inputMode.value!=='total'&&fields.some(el=>el.valueAsNumber>100))throw Error('比率は100%以下で入力してください。');
 return ratioGoal(readGrid(),p,inputMode.value)
 }catch(e){error.textContent=e.message;apply.disabled=true;return null}
 }
 function saveGrid(grid,kind='custom',el=null,cell=[0,0],target=null){
 record(el);if(target!==null)r.target=target;
 Object.assign(r,{A:p.A.slice(),B:p.B.slice(),cells:catCopy(grid),pattern:kind,cell});
 if(el){$('cProposal')?.replaceChildren();if($('cKind'))$('cKind').selectedIndex=0;refresh()}else render()
 }
 function refresh(){
 if(inputMode)$('cAllocate').toggleAttribute('data-pending',ratioPending);
 if(ratioPending){
 $('cStatus').textContent='目標件数を設定すると、配分結果を確認できます。';
 $('cStart').disabled=true;
 for(const id of ['cFit','cFour','cPattern'])if($(id))$(id).disabled=true;
 ratioPreview();
 if(!ctx.p){
 $('saveTargetStatus').textContent='';
 $('saveTarget').disabled=$('cStart').disabled=$('cAllocate').disabled||!validDecimal($('cTableTol'))
 }
 return
 }
 const invalid=direct?!validDecimal($('cTableTol'))||!ratioMode()&&fields.some(el=>!Number.isSafeInteger(el.valueAsNumber)||+el.value<0):[$('cV'),$('cTol')].some(el=>!validDecimal(el));
 let blocked=(!ctx.flex&&!!p.reason)||invalid||(direct&&!t),txt='<b>'+stateOf(r,p)+'</b>';
 const issue=directionIssue(r,p);
 if(!direct&&!rank){$('cCount').textContent=r.trend?'傾向を指定中':ordinal&&!pairGoals(r).length?'指定なし':pairGoals(r).length+' セル指定';$('cClear').disabled=!hasPairGoal(r)}
 if(issue){blocked=true;if(ctx.p)txt+='<p class="warn">'+esc(issue)+'</p>'}
 if(invalid)txt='<b class="warn">'+(direct?'件数は0以上の整数で入力してください。':rank?'目標ρは−1～1、許容誤差は0～1です。':'0～1の値を入力してください。')+'</b>';
 else if(direct&&t&&!p.large){
 const q=catStats(p.A,p.B,t),ok=ctx.flex?!ctx.issue(q):marginsMatch(p,q);
 txt+='<details id="cGoalDetails"'+(ratioMode()?' open':'')+'><summary>目標表の確認 ・ 計 '+q.n+' 件</summary>'+(!ok?'<b class="warn">'+esc(ctx.flex?ctx.issue(q):'現在と異なる行・列合計で調整します。')+'</b>':'')+catDiff(p,q)+catInfo(q)+catTable(q)+'<details><summary>目標の行％・列％</summary>行％'+catTable(q,'row')+'列％'+catTable(q,'col')+'</details>'+catBars(q)+'</details>'
 }
 $('cExtra').innerHTML=!direct&&!rank&&!p.reason?'<p>並べ替えのみの場合　'+exactNote(p,r)+'</p>':'';
 $('cStatus').innerHTML=txt;$('cStart').disabled=blocked;
 if(direct&&t&&!invalid&&!p.large&&p.n&&catSum(t.map(catSum))&&catSum(t.map(catSum))!==p.n){
 const scale=document.createElement('button');
 scale.textContent='入力した比率で合計を'+p.n+'件に合わせる';
 scale.onclick=()=>saveGrid(scaleGoal(t,p.n));
 $('cStatus').append(scale)
 }
 if(!ctx.p){
 const problem=issue|| (invalid?'上の入力エラーを修正してください。':p.large?p.reason:
 direct&&!t?'「現在の表で目標を再設定」を押して水準を合わせてください。':'');
 adjustmentAction($('cStart'),$('cStatus'),r,problem,$('cExtra'))
 }
 for(const id of ['cFit','cFour','cPattern'])if($(id))$(id).disabled=invalid;
 linkList();drawLinks()
 }
 if($('cReset'))$('cReset').onclick=()=>saveGrid(p.t);
 if(inputMode){
 const hint=$('cRatioHint'),apply=$('cAllocate'),error=$('cRatioError');
 function displayMode(initial=false){
 const mode=inputMode.value,ratio=ratioMode();
 ratioPending=ratio&&!initial;
 fields.forEach((el,k)=>{
 const i=Math.floor(k/p.B.length),j=k%p.B.length;
 el.step=ratio?'any':'1';
 el.max=ratio&&mode!=='total'?'100':'';
 if(!ratio){el.value=t[i][j];return}
 const total=initial?catSum(t[i]):mode==='row'?p.R[i]:mode==='column'?p.C[j]:p.n;
 el.value=total?fmt(100*(initial?t:p.t)[i][j]/total):0
 });
 root.querySelector('.catGrid th').textContent=ratio?inputMode.selectedOptions[0].textContent+'（%）':'目標件数';
 hint.hidden=apply.hidden=error.hidden=!ratio;
 if(ratio)hint.textContent={row:'各行の入力値の比で、現在の行合計を配分します。',column:'各列の入力値の比で、現在の列合計を配分します。',total:'全セルの入力値の比で、有効ペア数を配分します。'}[inputMode.value]+(mode==='total'?' 合計を100にそろえる必要はありません。':' 合計が100%になるよう、入力したセル以外の末尾から自動調整します。');
 $('cProposal')?.replaceChildren();
 if(!initial)refresh()
 }
 inputMode.onchange=()=>displayMode();
 displayMode(true);
 apply.onclick=()=>{
 const grid=ratioPreview();if(!grid)return;
 t=grid;ratioPending=false;saveGrid(grid,'custom',apply)
 }
 }
 fields.forEach(el=>el.oninput=()=>{
 $('cProposal')?.replaceChildren();
 if(ratioMode()){
 completeRatio(el);
 ratioPending=true;refresh()
 return
 }
 if(fields.some(x=>!Number.isSafeInteger(x.valueAsNumber)||+x.value<0))return refresh();
 fields.forEach((x,h)=>t[Math.floor(h/p.B.length)][h%p.B.length]=+x.value);saveGrid(t,'custom',el)
 });
 if(direct)$('cTableTol').oninput=event=>{
 const el=event.target;
 if(validDecimal(el)){record(el);r.tableTolerance=el.valueAsNumber}
 refresh()
 };
 if(!direct)for(const el of [$('cV'),$('cTol'),$('cRange')])el.oninput=()=>{
 if(validDecimal(el)){
 record(el);if(el.id==='cTol')r.tolerance=+el.value;else{r.target=+el.value;if(rank)$('cTrendSign').value=Math.sign(r.target);$(el.id==='cV'?'cRange':'cV').value=el.id==='cV'?el.value:fmt(r.target)}
 }
 refresh()
 };
 if($('cFit')){
 $('cFour').onclick=()=>{
 const [i,k,j,l,d]=['cr1','cr2','cc1','cc2','cDelta'].map(id=>$(id).value===''?NaN:+$(id).value);
 if(i===k||j===l||!Number.isSafeInteger(d))return alert('異なる2行・2列と整数の増減量を指定してください。');
 const z=catCopy(t);changeFour(z,i,k,j,l,d);
 if(z.some(row=>row.some(x=>x<0||!Number.isSafeInteger(x))))return alert('負の件数または範囲外の件数になります。');
 saveGrid(z)
 };
 function propose(z,title,kind='custom',cell=[0,0],target=null){
 const q=catStats(p.A,p.B,z);
 $('cProposal').innerHTML='<b>変更前</b>'+catTable(catStats(p.A,p.B,t))+'<b>'+title+'</b>'+catTable(q)+catInfo(q)+(marginsMatch(p,q)?'':'<p class="warn">列合計が異なります。採用後に周辺度数を合わせてください。</p>')+(target!==null&&!meets(q.r,target,r.tolerance)?'<p class="warn">パターンを維持した探索では目標 V に届きませんでした。</p>':'')+'<button id="cAdopt">目標表に採用</button><button onclick="this.parentElement.replaceChildren()">キャンセル</button>';
 $('cAdopt').onclick=()=>saveGrid(z,kind,null,cell,target);
 $('cProposal').scrollIntoView({block:'nearest'})
 }
 $('cPattern').onclick=()=>{
 const kind=Object.keys(catPatterns)[+$('cKind').value],i=+$('ci').value,j=+$('cj').value;
 const use=$('cStrength').checked,target=$('cDesired').valueAsNumber;
 if(use&&(!finite(target)||target<0||target>1))return alert('目標 V は0～1で入力してください。');
 if(use&&['custom','ind'].includes(kind))return alert('目標 V の併用は指定セルと対角線のパターンで利用できます。');
 if(kind==='custom')return saveGrid(t);
 if(['diag','rev'].includes(kind)){
 if(p.A.length!==p.B.length)return alert('対応するカテゴリー数が異なるため適用できません。');
 if(!confirm('現在の表示順でカテゴリーを'+(kind==='diag'?'同順':'逆順')+'に対応させますか？'))return
 }
 const z=catPattern(p,kind,i,j);
 if(['more','less'].includes(kind)&&z[i][j]===p.t[i][j])return alert('現在の周辺度数ではこれ以上変更できません。');
 if(use)return propose(strengthGrid(p,z,kind,i,j,target),'目標 V '+fmt(target)+' の候補',kind,[i,j],target);
 saveGrid(z,kind,null,[i,j])
 };
 root.querySelectorAll('#cKind,#ci,#cj,#cDesired,#cStrength').forEach(el=>el.oninput=()=>$('cProposal').replaceChildren());
 $('cFit').onclick=()=>{
 const z=catFit(p,t);
 $('cProposal').innerHTML='<b>補正前</b>'+catTable(catStats(p.A,p.B,t))+'<b>補正案</b>'+catTable(catStats(p.A,p.B,z))+'<small>0セルへの割り当ても許可して比例調整し、整数化しました。</small><button id="cAdopt">補正案を採用</button><button onclick="this.parentElement.replaceChildren()">キャンセル</button>';
 $('cAdopt').onclick=()=>saveGrid(z)
 }
 }
 refresh()
}
function associationSample(){
 const d=studySample(),[g,h,time,score,sat]=d.variables;
 d.name='学生の生活・学習状況';g.levels.pop();
 const sport=variable('運動習慣','binary'),breakfast=variable('朝食習慣','nominal',{levels:['毎日','時々','ほぼなし'].map(label=>({label,weight:1}))});
 d.variables=[g,sport,breakfast,h,sat,time,score,variable('睡眠時間','continuous',{mean:7,sd:1})];
 const cols=generate(d).columns,col=v=>cols[d.variables.indexOf(v)];
 const p=crossData(g,sport,col(g),col(sport)),first=newCat(g,sport,p);
 first.pattern='more';first.cell=[2,1];first.cells=catPattern(p,'more',2,1);
 const demo=(a,b)=>({...newCat(a,b,crossData(a,b,col(a),col(b))),mode:'v',target:.3});
 const group=newGroup(h,score,groupStats(h,score,col(h),col(score)));group.mode='eta';group.target=.12;
 d.relationships=[first,demo(breakfast,sport),demo(h,sat),group,newLink(time.id,score.id,.55)];
 return d
}

