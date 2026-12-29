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

  function inverseGram(a){
    const {eigen,vectors}=mathApi.symmetricEigen(multiply(transpose(a),a));
    if(!(eigen.at(-1).value>1e-10*eigen[0].value))
      throw new Error("Promax回転が不安定です。因子数を減らすか、Varimaxを試してください。");
    return vectors.map(row=>vectors.map(col=>eigen.reduce((s,{value,i})=>s+row[i]*col[i]/value,0)));
  }

  function promax(base){
    // Kaiser正規化したバリマックス解を符号付き4乗の目標に最小二乗で合わせる。
    const a=base.map(row=>{
      const norm=Math.sqrt(dot(row,row))||1;
      return row.map(x=>x/norm);
    });
    const target=a.map(row=>row.map(x=>x*Math.abs(x)**3));
    const t=multiply(inverseGram(a),multiply(transpose(a),target));
    // 因子分散を1にし、最大絶対負荷量が正になる向きにそろえる。
    const cov=inverseGram(t);
    const pattern=multiply(base,t);
    const scale=transpose(pattern).map((col,j)=>
      Math.sqrt(cov[j][j])*(col.reduce((x,y)=>Math.abs(x)>Math.abs(y)?x:y)<0?-1:1));
    const loadings=pattern.map(row=>row.map((x,j)=>x*scale[j]));
    const phi=cov.map((row,i)=>row.map((x,j)=>x/(scale[i]*scale[j])));
    return {loadings,phi,structure:multiply(loadings,phi)};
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
    const base=rotate && rotate!=="none" && k>1?orient(varimax(raw)):raw;
    const {loadings,phi,structure}=rotate==="promax" && k>1?promax(base):{loadings:base,phi:null,structure:base};
    const valid=converged && h.every(x=>x<=1);
    const scores=valid?multiply(z,multiply(inv,structure)):null;
    const residual=r.map((row,i)=>row.map((x,j)=>i===j?0:x-dot(structure[i],loadings[j])));
    const rms=Math.sqrt(residual.reduce((s,row)=>s+dot(row,row),0)/(p*(p-1)));
    return {raw,loadings,phi,structure,h,scores,iterations,converged,values,rms,residual,unstable:values.at(-1)<1e-5*values[0]};
  }
  return {fit,maxCount};
})();
if(typeof module!=="undefined") module.exports=LabFactors;
