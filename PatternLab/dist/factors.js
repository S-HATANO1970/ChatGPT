"use strict";
const LabFactors = (() => {
  const mathApi=typeof module==="undefined"?globalThis.LabMath:require("./analysis.js");
  const dot=(a,b)=>a.reduce((s,x,i)=>s+x*b[i],0);
  const transpose=a=>a[0].map((_,j)=>a.map(row=>row[j]));
  const multiply=(a,b)=>{const cols=transpose(b);return a.map(row=>cols.map(col=>dot(row,col)));};
  const maxCount=p=>Math.max(0,Math.floor((2*p+1-Math.sqrt(8*p+1))/2+1e-10));

  // Kaiser正規化後、因子の組ごとに直交回転する。
  function varimax(loadings) {
    const n=loadings.length, k=loadings[0].length;
    const norm=loadings.map(row=>Math.sqrt(dot(row,row))||1);
    const a=loadings.map((row,i)=>row.map(x=>x/norm[i]));
    for(let pass=0;pass<100;pass++){
      let change=0;
      for(let i=0;i<k-1;i++) for(let j=i+1;j<k;j++){
        let u=0,v=0,c=0,d=0;
        for(const row of a){
          const x=row[i]**2-row[j]**2, y=2*row[i]*row[j];
          u+=x;v+=y;c+=x*x-y*y;d+=2*x*y;
        }
        const angle=Math.atan2(d-2*u*v/n,c-(u*u-v*v)/n)/4;
        change=Math.max(change,Math.abs(angle));
        for(const row of a){
          const x=row[i],y=row[j];
          row[i]=x*Math.cos(angle)+y*Math.sin(angle);
          row[j]=y*Math.cos(angle)-x*Math.sin(angle);
        }
      }
      if(change<1e-7) return a.map((row,i)=>row.map(x=>x*norm[i]));
    }
    throw new Error("回転が収束しません。回転なしを試してください。");
  }
  function orient(a){
    return transpose(transpose(a).map(col=>{
      const largest=col.reduce((x,y)=>Math.abs(x)>Math.abs(y)?x:y);
      return largest<0?col.map(v=>-v):col;
    }));
  }

  // 入力は標本標準偏差で標準化した完全ケース。
  function fit(z,k,rotate=true){
    const p=z[0]?.length||0;
    if(p<3) throw new Error("ばらつきのある量的変数を3つ以上選んでください。");
    if(z.length<=p) throw new Error("有効件数が変数数を超えるように変数を減らしてください。");
    if(!Number.isInteger(k)||k<1||k>maxCount(p)) throw new Error("因子数を減らしてください。");
    const r=multiply(transpose(z),z).map(row=>row.map(x=>x/(z.length-1)));
    const {eigen,vectors}=mathApi.symmetricEigen(r.map(row=>row.slice()));
    const values=eigen.map(item=>item.value);
    if(values.at(-1)<1e-10*values[0]) throw new Error("相関行列が特異です。重複する列や、他の列の組み合わせで決まる列を外してください。");
    const inv=vectors.map(row=>vectors.map(col=>eigen.reduce((s,{value,i})=>s+row[i]*col[i]/value,0)));
    let h=inv.map((row,i)=>Math.max(0,1-1/row[i])), raw, iterations=0, converged=false;
    while(iterations<300){
      iterations++;
      const reduced=r.map((row,i)=>row.map((x,j)=>i===j?h[i]:x));
      const eig=mathApi.symmetricEigen(reduced);
      if(!eig.eigen[k-1].value) throw new Error("正の固有値が不足しています。因子数を減らすか、関連する項目を選んでください。");
      raw=eig.vectors.map(row=>eig.eigen.slice(0,k).map(({value,i})=>Math.sqrt(value)*row[i]));
      const next=raw.map(row=>dot(row,row));
      converged=next.every((x,i)=>Math.abs(x-h[i])<1e-6);
      h=next;
      if(converged) break;
    }
    raw=orient(raw);
    const loadings=rotate && k>1?orient(varimax(raw)):raw;
    const valid=converged && h.every(x=>x<=1);
    const scores=valid?multiply(z,multiply(inv,loadings)):null;
    const residual=r.map((row,i)=>row.map((x,j)=>i===j?0:x-dot(loadings[i],loadings[j])));
    const rms=Math.sqrt(residual.reduce((s,row)=>s+dot(row,row),0)/(p*(p-1)));
    return {raw,loadings,h,scores,iterations,converged,values,rms,residual,unstable:values.at(-1)<1e-5*values[0]};
  }
  return {fit,maxCount};
})();
if(typeof module!=="undefined") module.exports=LabFactors;
