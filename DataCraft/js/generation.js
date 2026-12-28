'use strict';
// 生成処理
function randomSource(s){
 return ()=>{let t=s=(s+0x6D2B79F5)>>>0;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296}
}
function round(x,v){return v.type==='integer'?Math.round(x):Number(x.toFixed(v.digits))}
function categories(v){
 if(v.type==='binary')return [{label:0,p:(100-v.probability)/100},{label:1,p:v.probability/100}];
 const sum=v.levels.reduce((s,l)=>s+l.weight,0);
 return v.levels.map(l=>({label:l.label,p:l.weight/sum}))
}
// [0,1] 上で密度が直線的に変わる分布の逆累積分布関数。谷型は中央で左右対称。
function boundedQuantile(distribution,u){
 switch(distribution){
 case 'decreasing':return 1-Math.sqrt(1-u);
 case 'increasing':return Math.sqrt(u);
 case 'valley':return (1+Math.sign(u-.5)*Math.sqrt(Math.abs(2*u-1)))/2;
 default:return u
 }
}
function sampler(v,r){
 if(!quantitative(v)){
 let sum=0;const levels=categories(v).filter(l=>l.p>0).map(l=>({value:l.label,end:sum+=l.p}));
 return ()=>{const u=r();return (levels.find(l=>u<l.end)||levels.at(-1)).value}
 }
 if(v.distribution==='normal'&&v.sd===0)return ()=>v.mean;
 const a=v.min??-Infinity,b=v.max??Infinity;
 if(v.type==='integer'&&v.distribution!=='normal'){
 // 上下限を含む各整数に同じ幅の区間を割り当てる。
 const n=b-a+1;
 return ()=>a+Math.floor(boundedQuantile(v.distribution,r())*n)
 }
 return ()=>{
 for(let i=0;i<10000;i++){
 let x;
 if(v.distribution==='normal')x=v.mean+v.sd*Math.sqrt(-2*Math.log(1-r()))*Math.cos(2*Math.PI*r());
 else {const u=boundedQuantile(v.distribution,r());x=a*(1-u)+b*u}
 if(x<a||x>b||!finite(x))continue;
 const y=round(x,v);
 if(y>=a&&y<=b)return y
 }
 throw Error('「'+v.name+'」の抽出が1万回以内に成功しませんでした。分布・上下限・桁数を見直してください。')
 }
}
function validateGeneration(d,fixedColumns=fixed){
 validate(d);
 if(!d.variables.length)throw Error('変数を追加してください。');
 if(d.size*d.variables.length>10000000)throw Error('ブラウザのメモリ保護のため、生成は1,000万セル以内にしてください。');
 for(const v of d.variables){
 if(!locked(v))continue;
 const col=fixedColumns.get(v.id);
 if(!col)throw Error('「'+v.name+'」の固定値がありません。完全なプロジェクトを読み込むか、独立生成に変更してください。');
 if(col.length!==d.size)throw Error('「'+v.name+'」の固定値の行数がサンプルサイズと一致しません。');
 }
}
function generate(d,fixedColumns=fixed){
 validateGeneration(d,fixedColumns);
 const r=randomSource(d.seed);
 const columns=d.variables.map(v=>{
 if(locked(v)){
 const col=fixedColumns.get(v.id);
 checkValues(v,col,d.size);return col
 }
 const values=Array.from({length:d.size},sampler(v,r));
 // 部分シャッフルで欠損行を重複なく抽出
 if(v.missing){
 const indices=Uint32Array.from({length:d.size},(_,i)=>i);
 for(let i=0;i<v.missing;i++){const j=i+Math.floor(r()*(d.size-i));values[indices[j]]=null;indices[j]=indices[i]}
 }
 return values
 });
 return {design:structuredClone(d),columns}
}
// カテゴリと欠損のパターンが一致する行の間で、数値列を同じ比率で補間する。
function synthesizeRows(source,columns,anchors){
 const {design:d,columns:originalColumns}=source;
 const features=d.variables.flatMap((v,j)=>{
 if(v.identifier)return [];
 const col=originalColumns[j];
 if(!quantitative(v))return [{v,j,col,numeric:false}];
 let min=Infinity,max=-Infinity,digits=v.digits??v.displayDigits??0;
 const inferDigits=v.type==='continuous'&&v.digits==null&&v.displayDigits==null;
 for(const x of col)if(x!==null){
 min=Math.min(min,+x);max=Math.max(max,+x);
 if(inferDigits&&digits<12)digits=Math.min(12,Math.max(digits,precision(x)))
 }
 return [{v,j,col,numeric:true,span:max/2-min/2,digits}]
 });
 const numericFeatures=features.filter(f=>f.numeric&&f.span>0);
 if(!numericFeatures.length)return new Set();
 const groups=new Map();
 const pools=Array.from({length:d.size},(_,i)=>{
 const key=JSON.stringify(features.map(f=>f.numeric?f.col[i]===null:projection(f.v,f.col[i])));
 if(!groups.has(key))groups.set(key,[]);
 const pool=groups.get(key);
 pool.push(i);return pool
 });
 const random=randomSource(d.seed^0x47a62b19),changed=new Set();
 const neighbors=new Map();
 anchors.forEach((anchor,k)=>{
 const pool=pools[anchor];
 if(pool.length<2)return;
 if(!neighbors.has(anchor)){
 let best=Infinity,neighbor=-1;
 for(let t=0;t<Math.min(pool.length,16);t++){
 const candidate=pool.length<=16?pool[t]:pool[Math.floor(random()*pool.length)];
 let distance=0;
 for(const {col,span} of numericFeatures){
 if(col[anchor]===null)continue;
 const delta=(+col[anchor]/2-+col[candidate]/2)/span;
 distance+=delta*delta
 }
 if(distance>0&&distance<best){best=distance;neighbor=candidate}
 }
 neighbors.set(anchor,neighbor)
 }
 const neighbor=neighbors.get(anchor);
 if(neighbor<0)return;
 const weight=random()*.5,rounding=random();
 for(const {v,j,col,digits} of numericFeatures){
 if(col[anchor]===null)continue;
 const a=+col[anchor],b=+col[neighbor];
 if(a===b)continue;
 const value=a*(1-weight)+b*weight;
 const floor=Math.floor(value);
 const rounded=v.type==='integer'?floor+Number(rounding<value-floor):Number(value.toFixed(digits));
 const bounded=Math.max(Math.min(a,b),Math.min(Math.max(a,b),rounded));
 if(finite(bounded)&&bounded!==a){
 columns[j][d.size+k]=bounded;changed.add(v.id)
 }
 }
 });
 return changed
}
// 統計
function theory(v){
 if(v.distribution==='normal')return [v.mean,v.sd,v.sd**2];
 const span=v.max-v.min;
 const discrete=v.type==='integer',n=span+1;
 let mean=v.min/2+v.max/2,variance=discrete?span*(span+2)/12:span**2/12;
 if(v.distribution==='decreasing'||v.distribution==='increasing'){
 // 右上がりの整数の重みは 1,3,...,2n-1。中心まわりの二次モーメントは一様分布と同じ。
 const shift=discrete?(n-1/n)/6:span/6;
 mean+=v.distribution==='decreasing'?-shift:shift;
 variance=discrete?variance-shift**2:span**2/18
 }else if(v.distribution==='valley'){
 // 奇数個のときだけ中央の区間が谷の底をまたぐ。
 variance=discrete?(n**2-2+(n%2?1/n**2:0))/8:span**2/8
 }
 return [mean,Math.sqrt(variance),variance]
}
function stats(v,col){
 if(locked(v)&&!quantitative(v))return observed(v,col);
 const values=col.filter(x=>x!==null).map(x=>projection(v,x)),n=values.length,missing=col.length-n;
 if(!quantitative(v)){
 const counts=new Map();for(const x of values)counts.set(x,(counts.get(x)||0)+1);
 const levels=new Map(categories(v).map(l=>[l.label,l]));
 for(const label of counts.keys())if(!levels.has(label))levels.set(label,{label,p:0});
 const keys=new Set([...(v.order||[]),...levels.keys()]);
 return {n,missing,levels:[...keys].filter(k=>levels.has(k)).map(k=>{const count=counts.get(k)||0;return {...levels.get(k),count,ratio:n?count/n:null}})}
 }
 if(!n)return {n,missing};
 let mean=0,m2=0,k=0;
 for(const x of values){const delta=x-mean;mean+=delta/++k;m2+=delta*(x-mean)}
 values.sort((a,b)=>a-b);
 const variance=n>1?m2/(n-1):null;
 const quantile=p=>{const h=(n-1)*p,j=Math.floor(h),t=h-j;return values[j]*(1-t)+values[Math.ceil(h)]*t};
 return {n,missing,mean,variance,q1:quantile(.25),q3:quantile(.75),sd:n>1?Math.sqrt(variance):null,median:values[(n-1)>>1]/2+values[n>>1]/2,min:values[0],max:values.at(-1)}
}

