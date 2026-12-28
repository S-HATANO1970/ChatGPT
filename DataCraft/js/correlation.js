'use strict';
// Pearson相関。完全なペアだけを抽出し、中心化した単位ベクトルで計算する。
const clampR=r=>Math.max(-1,Math.min(1,r));
const rText=r=>finite(r)?fmt(r):'算出不可';
const goalText=fmt;
const meets=(r,t,e)=>finite(r)&&Math.abs(r-t)<=e+1e-12;
function standardized(a){
 let scale=0;
 for(const x of a)scale=Math.max(scale,Math.abs(x));
 if(!scale)return null;
 const origin=a[0]/scale;
 let sum=0;
 const u=Float64Array.from(a,x=>x/scale-origin);
 for(const x of u)sum+=x;
 const mean=sum/a.length;
 let ss=0;
 for(let i=0;i<u.length;i++){u[i]-=mean;ss+=u[i]*u[i]}
 if(!ss)return null;
 const norm=Math.sqrt(ss);
 for(let i=0;i<u.length;i++)u[i]/=norm;
 return {u,scale,center:origin+mean,norm}
}
function pearson(a,b){
 if(!a||!b)return {reason:'データ生成後に計算できます。',missing:true};
 if(a.length!==b.length)return {reason:'行数が一致しません。'};
 const rows=[],x=[],y=[];
 let invalid=false;
 for(let i=0;i<a.length;i++){
 if(a[i]===null||b[i]===null)continue;
 if(!(finite(a[i])||numeric(a[i]))||!(finite(b[i])||numeric(b[i]))){invalid=true;continue}
 rows.push(i);x.push(+a[i]);y.push(+b[i])
 }
 const n=rows.length;
 if(invalid)return {n,reason:'数値として扱えない値があります。'};
 if(n<2)return {n,x,y,reason:n?'有効ペアが2件未満です。':'両方が有効な行がありません。'};
 const X=standardized(x),Y=standardized(y);
 if(!X||!Y)return {n,x,y,reason:'有効ペアの一方または両方の分散が0です。'};
 let dot=0;
 for(let i=0;i<n;i++)dot+=X.u[i]*Y.u[i];
 return {r:clampR(dot),n,rows,x,y,X,Y}
}
function rangeOf(p){
 const {n,X,Y}=p;
 const ix=Array.from({length:n},(_,i)=>i).sort((a,b)=>X.u[a]-X.u[b]);
 const iy=Array.from({length:n},(_,i)=>i).sort((a,b)=>Y.u[a]-Y.u[b]);
 let min=0,max=0;
 for(let i=0;i<n;i++){
 max+=X.u[ix[i]]*Y.u[iy[i]];min+=X.u[ix[i]]*Y.u[iy[n-1-i]]
 }
 return {min:clampR(min),max:clampR(max),ix,iy}
}
// 探索は行番号の置換だけを操作。確定前の列は一切書き換えない。
async function permutation(p,range,target,tolerance,job){
 const {n,X,Y}=p,{ix,iy,min,max}=range,x=X.u,y=Y.u;
 const limit=Math.min(250000,Math.max(10000,n*50)),start=performance.now(),deadline=start+1500;
 let best=p.r,perm=Int32Array.from({length:n},(_,i)=>i),tries=0;
 const gap=r=>Math.abs(target-r),done=()=>meets(best,target,tolerance);
 if(done())return {perm,tries};
 // 同じ乱数列を用い、維持列とノイズを混ぜたスコアの順位に従って割り当てる。
 // スコアへの維持列の寄与を増やすと内積は単調非減少。両端は順序統計量から直接構成する。
 const rand=randomSource((design.seed^n^0x5ac341^(job.salt||0))>>>0);
 const noise=Float64Array.from(x,()=>Math.sqrt(-2*Math.log(1-rand())/n)*Math.cos(2*Math.PI*rand()));
 const score=new Float64Array(n);
 let low=-1,high=1;
 for(let round=0;round<14&&!done()&&!job.cancelled&&performance.now()<deadline;round++){
 const alpha=target>=max?1:target<=min?-1:round?(low+high)/2:target;
 const beta=Math.sqrt(1-alpha*alpha);
 const trial=new Int32Array(n);
 let order=ix;
 if(beta){
 for(let i=0;i<n;i++)score[i]=alpha*x[i]+beta*noise[i];
 order=Array.from({length:n},(_,i)=>i).sort((a,b)=>score[a]-score[b])
 }
 let dot=0;
 for(let i=0;i<n;i++){
 const j=order[i];trial[j]=iy[alpha===-1?n-1-i:i];dot+=x[j]*y[trial[j]]
 }
 tries++;
 if(gap(dot)<gap(best)){perm=trial;best=dot}
 if(target>=max||target<=min)break;
 if(dot>target)high=alpha;else low=alpha;
 if(round%4===3&&performance.now()-start>40){
 job.progress?.(tries,limit);await new Promise(resolve=>setTimeout(resolve,0))
 }
 }
 // 2行交換の内積差だけを計算する。小標本では全ペアを順に検査する。
 let stalled=0,i=0,j=1;
 while(!done()&&target>min&&target<max&&tries<limit&&stalled<Math.min(n*(n-1)/2,40000)&&!job.cancelled){
 if(n>200){i=Math.floor(rand()*n);j=(i+1+Math.floor(rand()*(n-1)))%n}
 const next=best+(x[i]-x[j])*(y[perm[j]]-y[perm[i]]);
 if(gap(next)<gap(best)-1e-15){
 [perm[i],perm[j]]=[perm[j],perm[i]];best=next;stalled=0
 }else stalled++;
 if(n<=200&&++j===n){i=(i+1)%(n-1);j=i+1}
 if(++tries%4096===0){
 if(performance.now()>=deadline)break;
 job.progress?.(tries,limit);
 await new Promise(resolve=>setTimeout(resolve,0))
 }
 }
 return {perm,tries}
}
function permutedColumn(p,col,perm){
 const after=col.slice();
 for(let i=0;i<p.n;i++)after[p.rows[i]]=col[p.rows[perm[i]]];
 return after
}

