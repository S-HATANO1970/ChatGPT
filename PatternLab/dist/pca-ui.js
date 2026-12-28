"use strict";
let fullPca, pcState;

function chooseAxes(){
  const {components,scores}=fullPca;
  if(pcState.axes.some(i=>i>=components.length)) pcState.axes=[0,1];
  pcState.keep=Math.min(pcState.keep,components.length);
  const select=row=>pcState.axes.map(i=>row[i]);
  projection={components:select(components),scores:scores.map(select)};
  comparison=null;
}

function pcSelector(key,label,value,offset=0){
  return `<label>${label} <select id="pc-${key}">${fullPca.components.map((c,i)=>
    `<option value="${i+offset}" ${value===i+offset?"selected":""}>${offset?c.number+"個":"PC"+c.number}</option>`).join("")}</select></label>`;
}

function pcAxes(){
  return `<div class="controls spaced">${pcSelector("x","横軸",pcState.axes[0])}
    ${pcSelector("y","縦軸",pcState.axes[1])}</div>
    <p class="small muted">${projection.components.map(c=>`PC${c.number}<span id="pc-title-${c.number}">${pcState.names[c.number]?"（"+escape(pcState.names[c.number])+"）":""}</span>`).join(" × ")}　表示する2軸の寄与率の合計 ${pct(projection.components[0].ratio+projection.components[1].ratio)}</p>`;
}

function pcSpectrum(){
  const cs=fullPca.components, count=pcState.keep;
  const width=Math.max(520,cs.length*46+80), step=(width-90)/cs.length;
  const x=i=>48+(i+.5)*step;
  const cumulative=cs[count-1].cumulative;
  const threshold=cs.findIndex(c=>c.cumulative>=.8-1e-12)+1;
  return `<section class="panel section"><h2>主成分をいくつ残す？</h2>
    <p class="small">スクリープロットの棒は固有値（左目盛）、折れ線は累積寄与率（右目盛）です。棒の高さの変化が緩やかになる位置を探しましょう。</p>
    <div class="controls">${pcSelector("keep","PC1から残す数",count,1)}
    <strong>累積寄与率 ${pct(cumulative)}</strong><span>残らない分散 ${pct(Math.max(0,1-cumulative))}</span></div>
    <div style="overflow:auto" tabindex="0"><svg style="width:100%;min-width:${width}px;display:block" viewBox="0 0 ${width} 238" role="img" aria-label="固有値と累積寄与率">
    ${[0,.25,.5,.75,1].map(t=>`<path d="M47 ${202-180*t}H${width-42}" stroke="#dae2ed"/><text x="43" text-anchor="end" y="${207-180*t}" font-size="12">${fmt(t*cs[0].eigenvalue)}</text><text x="${width-38}" y="${207-180*t}" font-size="12">${t*100}%</text>`).join("")}
    ${cs.map((c,i)=>{
      const h=180*c.eigenvalue/cs[0].eigenvalue;
      return `<rect x="${x(i)-step*.31}" y="${202-h}" width="${step*.62}" height="${h}" fill="${i<count?"#6558bf":"#cbd4e4"}" rx="3"><title>PC${i+1}　固有値 ${fmt(c.eigenvalue)}</title></rect><text x="${x(i)}" y="222" text-anchor="middle" font-size="13">PC${i+1}</text>`;
    }).join("")}
    <polyline points="${cs.map((c,i)=>x(i)+","+(202-180*c.cumulative)).join(" ")}" stroke="#b74912" stroke-width="2.5" fill="none"/>
    ${cs.map((c,i)=>`<circle cx="${x(i)}" cy="${202-180*c.cumulative}" r="4" fill="#b74912"><title>${pct(c.cumulative)}</title></circle>`).join("")}</svg></div>
    <p class="small muted">分散の80%を残すなら先頭から${threshold}個です。80%は目安の一例です。残す数は復元実験に使い、散布図の軸は別に選べます。</p>
    <details><summary>全主成分の固有値・寄与率</summary>${table(["主成分","固有値","寄与率","累積寄与率"],cs.map(c=>["PC"+c.number,fmt(c.eigenvalue),pct(c.ratio),pct(c.cumulative)]),"主成分一覧")}</details>
    <details><summary>元の値を復元して比べる</summary>${pcRestore()}</details>
  </section>`;
}

function pcRestore(){
  const i=point??0;
  const rows=prepared.active.map((column,j)=>{
    let v=fullPca.means[j];
    for(let t=0;t<pcState.keep;t++) v+=fullPca.scores[i][t]*fullPca.components[t].coefficients[j];
    if(observation.scale) v=v*prepared.stats[j].sd+prepared.stats[j].mean;
    const original=prepared.raw[i][j];
    const rounding=64*Number.EPSILON*Math.max(Math.abs(original),prepared.stats[j].sd,Math.abs(prepared.stats[j].mean));
    if(Math.abs(v-original)<=rounding) v=original;
    return [variable(column)+unit(column),fmtRaw(original),fmtRaw(v),fmtRaw(v-original)];
  });
  return `<p class="small">${recordForPoint(i)} の先頭${pcState.keep}成分の得点と係数から、元の単位で値を復元します。下の散布図で別の点も選べます。丸め誤差程度の差は0と表示します。</p>${table(["変数","元の値","復元値","復元値 − 元の値"],rows,"復元実験")}`;
}

function pcCircle(){
  const [a,b]=projection.components;
  if(!b.eigenvalue || !a.eigenvalue) return '<p class="note">分散がゼロの主成分との相関は定義できません。別の軸を選んでください。</p>';
  const arrows=prepared.active.map((col,j)=>{
    const x=180+144*a.loadings[j], y=180-144*b.loadings[j];
    return `<g><title>${variable(col)}　${fmt(a.loadings[j])} / ${fmt(b.loadings[j])}</title><path d="M180 180L${x} ${y}" stroke="#6454ba" stroke-width="1.8" marker-end="url(#pc-arrow)"/><text x="${x+(x>180?10:-10)}" y="${y+4}" text-anchor="middle" font-size="12">${j+1}</text></g>`;
  }).join("");
  return `<section class="panel section"><h2>負荷量プロット</h2>
  <p class="small">各矢印の横・縦の座標は、変数と各主成分得点との相関です。円周に近いほど、この2軸でよく表せます。長い矢印どうしが同方向なら正の相関、反対方向なら負の相関が示唆されます。</p>
  <div class="equal"><svg viewBox="0 0 360 360" role="img" aria-label="主成分負荷量の相関円" style="width:100%;max-height:410px">
  <defs><marker id="pc-arrow" markerWidth="5" markerHeight="5" refX="5" refY="2.5" orient="auto"><path d="M0 0L5 2.5L0 5Z" fill="#6454ba"/></marker></defs>
  <circle cx="180" cy="180" r="144" stroke="#abb9d0" fill="#f8faff"/><path d="M36 180H324M180 36V324" stroke="#abb9d0"/>
  <g font-size="12" text-anchor="middle"><text x="180" y="16">PC${b.number} +1</text><text x="180" y="354">−1</text><text x="12" y="184">−1</text><text x="340" y="161">PC${a.number}</text><text x="346" y="184">+1</text></g>${arrows}</svg>
  <div style="min-width:0;max-height:410px;overflow:auto">${table(["変数","PC"+a.number,"PC"+b.number,"説明率"],prepared.active.map((col,j)=>[(j+1)+" "+variable(col),fmt(a.loadings[j]),fmt(b.loadings[j]),pct(a.loadings[j]**2+b.loadings[j]**2)]),"変数ごとの負荷量と2軸による説明率")}</div></div></section>`;
}

function pcScores(i){
  const c=projection.components[0];
  const rows=prepared.active.map((col,j)=>{
    const value=prepared.matrix[i][j]-fullPca.means[j];
    return [variable(col),fmt(value),fmt(c.coefficients[j]),fmt(value*c.coefficients[j])];
  });
  return `<details><summary>全主成分の得点</summary>${table(["主成分","得点"],fullPca.scores[i].map((v,t)=>["PC"+(t+1),fmt(v)]),"主成分得点")}</details>
    <details><summary>横軸の得点を計算する</summary>
    <p class="small">${scaleLabel()}の各変数から平均を引き、係数を掛けて合計します。合計は丸める前の値で計算しています。</p>
    ${table(["変数","平均との差","係数","積"],rows,"主成分得点の計算")}
    <strong>合計　PC${c.number}　${fmt(fullPca.scores[i][c.number-1])}</strong></details>`;
}
