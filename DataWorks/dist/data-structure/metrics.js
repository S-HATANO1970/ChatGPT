'use strict';
globalThis.StructureMetrics=(()=>{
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
  function moments(x){
    const mean=x.reduce((s,v)=>s+v,0)/x.length;
    const ss=x.reduce((s,v)=>s+(v-mean)**2,0);
    return {mean,ss,sd:Math.sqrt(ss/(x.length-1))};
  }

  const compare=new Intl.Collator('ja',{numeric:true}).compare;
  function ranks(values,column,cache){
    // Reuse ranks only when this pair includes every row of the column.
    const reusable=cache&&values.length===column.values.length;
    if(reusable&&cache.has(column))return cache.get(column);
    const counts=new Map();
    for(const v of values)counts.set(v,(counts.get(v)||0)+1);
    let offset=0;
    for(const v of Array.from(counts.keys()).sort((a,b)=>a-b)){
      const size=counts.get(v);
      counts.set(v,offset+(size+1)/2);
      offset+=size;
    }
    const result=values.map(v=>counts.get(v));
    if(reusable)cache.set(column,result);
    return result;
  }
  function measure(a,b,rankCache=null){
    const x=[],y=[];
    for(let i=0;i<a.values.length;i++){
      const u=a.values[i],v=b.values[i];
      if(u!==null&&v!==null){x.push(u);y.push(v);}
    }
    const n=x.length;
    if(n<2)return {};
    if(a.type!=='category'&&b.type!=='category'){
      const ordinal=a.type==='ordinal'||b.type==='ordinal';
      const u=ordinal?ranks(x,a,rankCache):x,v=ordinal?ranks(y,b,rankCache):y;
      const X=standardized(u),Y=standardized(v);
      if(!X||!Y)return {};
      let dot=0;
      for(let i=0;i<n;i++)dot+=X.u[i]*Y.u[i];
      return {kind:ordinal?'ρ':'r',n,x:u,y:v,X,Y,value:Math.min(1,Math.max(-1,dot))};
    }
    if(b.type==='numeric'){
      const groups=new Map(),all=moments(y);
      if(!all.ss||y.every(v=>v===y[0]))return {};
      for(let i=0;i<n;i++){
        if(!groups.has(x[i]))groups.set(x[i],[]);
        groups.get(x[i]).push(y[i]);
      }
      if(groups.size<2)return {};
      let between=0;
      for(const values of groups.values()){
        between+=values.length*(moments(values).mean-all.mean)**2;
      }
      return {kind:'η²',n,groups,value:Math.min(1,between/all.ss)};
    }
    const labels=v=>rankCache?Array.from(new Set(v)):Array.from(new Set(v)).sort(compare);
    const rows=labels(x),cols=labels(y);
    if(rows.length<2||cols.length<2||rows.length*cols.length>100000)return {};
    const index=v=>new Map(v.map((k,i)=>[k,i]));
    const ix=index(rows),iy=index(cols),R=rows.map(()=>0),C=cols.map(()=>0);
    const cells=rows.map(()=>cols.map(()=>0));
    for(let k=0;k<n;k++){
      const i=ix.get(x[k]),j=iy.get(y[k]);
      R[i]++;C[j]++;cells[i][j]++;
    }
    let chi=0,low=0;
    cells.forEach((row,i)=>row.forEach((v,j)=>{
      const e=R[i]*C[j]/n;
      chi+=(v-e)**2/e;
      if(e<5)low++;
    }));
    const value=Math.sqrt(chi/n/Math.min(rows.length-1,cols.length-1));
    return {kind:'V',n,rows,cols,cells,R,C,chi,low,value:Math.min(1,value)};
  }
  function network(vars){
    const pairs=[],rankCache=new Map();
    let unavailable=0;
    for(let i=0;i<vars.length;i++)for(let j=i+1;j<vars.length;j++){
      const [a,b]=vars[i].type==='numeric'&&vars[j].type!=='numeric'?[j,i]:[i,j];
      const {kind,value,n}=measure(vars[a],vars[b],rankCache);
      if(Number.isFinite(value))pairs.push({a,b,kind,value,n});
      else unavailable++;
    }
    pairs.sort((a,b)=>Math.abs(b.value)-Math.abs(a.value));
    return {vars,pairs,unavailable};
  }
function stats(values){
 const n=values.length;
 let mean=0,m2=0,k=0;
 for(const x of values){const delta=x-mean;mean+=delta/++k;m2+=delta*(x-mean)}
 values.sort((a,b)=>a-b);
 const variance=n>1?m2/(n-1):null;
 const quantile=p=>{const h=(n-1)*p,j=Math.floor(h),t=h-j;return values[j]*(1-t)+values[Math.ceil(h)]*t};
 return {n,mean,variance,q1:quantile(.25),q3:quantile(.75),sd:n>1?Math.sqrt(variance):null,median:values[(n-1)>>1]/2+values[n>>1]/2,min:values[0],max:values.at(-1)}
}
  return {network,measure,moments,stats};
})();


