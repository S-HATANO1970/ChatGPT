"use strict";
let km, kmIndex = 0, kmTimer;
function kmStop() {
  clearInterval(kmTimer);
  kmTimer = null;
}

function kmFit(matrix, trace) {
  const initial = km.ids.map(id => prepared.rowIndices.indexOf(id));
  return math.kmeans(matrix,k,km.seed,km.runs,{init:km.init,initial,trace});
}

function kmSelect(id,label,items,current) {
  return `<label>${label} <select id="km-${id}">${items.map(([value,name]) =>
    `<option value="${value}" ${value === current ? "selected":""}>${name}</option>`).join("")}</select></label>`;
}

function kmControls() {
  return `<div class="km-settings spaced">
    ${kmSelect("init","初期中心",[["plus","k-means++"],["random","ランダム"],["manual","手動指定"]],km.init)}
    ${km.init === "manual" ? km.ids.map((id,i)=>kmSelect("id-"+i,"中心 "+(i+1),
      prepared.rowIndices.map((r,j)=>[r,recordForPoint(j)]),id)).join("") :
    `${kmSelect("runs","試行回数",[[1,"1回"],[12,"12回の最良"]],km.runs)}
    <label>乱数シード <input id="km-seed" type="number" min="0" max="4294967295" required value="${km.seed}"></label>
    <button class="btn" id="km-new">シードを変える</button>
    <span class="small muted">${km.init==="plus"?"既存の中心から遠い点ほど選ばれやすくなります。":"異なる位置の点を無作為に選びます。"} 同じ条件とシードで結果を再現できます。</span>`}
  </div>`;
}

function kmPlot(f) {
  const rows = prepared.matrix;
  const axis = (j,a,b) => {
    const values = rows.map(r=>r[j]);
    const lo = Math.min(...values), hi = Math.max(...values);
    return r => a+(b-a)*(r[j]-lo)/(hi-lo || 1);
  };
  const x = axis(km.x,44,572), y = prepared.active.length>1 ? axis(km.y,256,24) : ()=>140;
  const dots = rows.map((r,i)=>`<circle cx="${x(r)}" cy="${y(r)}" r="4" fill="${colors[f.labels[i]] || "#70859b"}" opacity=".72"><title>${recordForPoint(i)} ${f.labels.length?"・クラスタ "+(f.labels[i]+1):""}</title></circle>`).join("");
  const centers = f.centers.map((r,i)=>{
    const other = (f.next || f.from)?.[i];
    const path = other ? `<line x1="${x(other)}" y1="${y(other)}" x2="${x(r)}" y2="${y(r)}" stroke="#203349" stroke-width="2" stroke-dasharray="4 3"/>
      <circle cx="${x(other)}" cy="${y(other)}" r="9" fill="white" stroke="${colors[i]}" stroke-width="3"/>` : "";
    return path + `<g transform="translate(${x(r)} ${y(r)})">
      ${f.phase==="move" && !matchMedia("(prefers-reduced-motion: reduce)").matches ? `<animateTransform attributeName="transform" type="translate" from="${x(other)} ${y(other)}" to="${x(r)} ${y(r)}" dur=".55s"/>`:""}
      <circle r="13" fill="white" stroke="${colors[i]}" stroke-width="4"/><text y="5" text-anchor="middle" font-size="15" font-weight="700">${i+1}</text></g>`;
  }).join("");
  const ticks = [0,.5,1].map(t=>{
    const tick = j=>{
      const values=rows.map(r=>r[j]);
      return fmt(Math.min(...values)*(1-t)+Math.max(...values)*t);
    };
    return `<text x="${44+t*528}" y="289" text-anchor="middle">${tick(km.x)}</text>${prepared.active.length>1?`<text x="2" y="${260-t*232}">${tick(km.y)}</text>`:""}`;
  }).join("");
  return `<svg viewBox="0 0 600 298" role="img" aria-label="点の所属と番号付きの中心"><path d="M30 12V272H590" stroke="#bbcbd3" fill="none"/><g font-size="11">${ticks}</g>${dots}${centers}</svg>`;
}

function kmFrame() {
  const f=cluster.frames[kmIndex];
  const caption={
    init:"初期中心を置く",assign:"最も近い中心に割り当てる",mean:"グループごとに平均を求める",
    move:"平均の位置に中心を移す",done:"所属が変わらず収束",limit:"反復上限に到達"
  }[f.phase];
  const history=cluster.frames.slice(1,kmIndex+1).map(s=>s.inertia);
  const points=history.map((v,i)=>[6+i*166/Math.max(1,history.length-1),54-48*v/(history[0]||1)]);
  return `<div class="km-summary">
    <div><span class="small muted">${kmIndex+1} / ${cluster.frames.length} ステップ　${f.iteration ? f.iteration+"巡目":""}</span>
    <h3>${caption}</h3>
    <div class="small">${f.phase==="mean"?"白丸が次の中心です。":f.phase==="move"?"破線は中心の移動を示します。":f.labels.length?(f.iteration===1?"初回の割り当て":"所属の変更")+"　"+f.changed+" 件":cluster.start.map(recordForPoint).join(" ・ ")}</div></div>
    <div class="small">距離の二乗和（SSE）<br><strong>${history.length?fmt(f.inertia):"未計算"}</strong>
    <svg viewBox="0 0 178 60" width="150" role="img" aria-label="二乗和の推移"><polyline points="${points.join(" ")}" fill="none" stroke="currentColor" stroke-width="2"/>${points.map(([a,b])=>`<circle cx="${a}" cy="${b}" r="3" fill="currentColor"/>`).join("")}</svg></div></div>
    ${kmPlot(f)}
    <div class="legend">${f.centers.map((_,i)=>`<span>${marker(i)}${i+1}　${f.counts?f.counts[i]:"–"} 件</span>`).join("")}</div>
    ${table(["中心",...prepared.active.map(variable)],f.centers.map((r,i)=>[marker(i)+(i+1),...r.map((v,j)=>fmt(v)+(f.next?" → "+fmt(f.next[i][j]):""))]),"中心の座標")}`;
}

function kmPanel() {
  const axes=prepared.active.map((j,i)=>[i,variable(j)]);
  return `<section class="panel section km-player"><h2>k-means法をステップ実行</h2>
  <p class="small">${km.init==="manual"?"手動指定":km.runs===1?"1回試行":"12回のうち二乗和が最小の第"+cluster.run+"試行"} ・ ${scaleLabel()}。全${axes.length}変数のユークリッド距離で所属を決めます。表示軸を変えても分類は同じです。</p>
  <div class="actions"><button class="btn" id="km-reset">最初に戻る</button><button class="btn" id="km-prev">戻る</button>
  <button class="btn primary" id="km-next">1ステップ進む</button><button class="btn" id="km-play">自動再生</button><button class="btn" id="km-end">最後まで実行</button></div>
  <div class="controls spaced">${kmSelect("x","横軸",axes,km.x)}${axes.length>1?kmSelect("y","縦軸",axes,km.y):""}</div>
  <div id="km-frame">${kmFrame()}</div>
  <p class="small muted">各点から所属する中心までの距離を二乗して足した値が SSE です。中心を動かす前後でどう変わりますか？</p></section>
  <h2 class="spaced">最終結果</h2><p class="small">以下の集計とCSVには、ステップの途中でも最終結果を使います。最終 SSE　${fmt(cluster.inertia)}</p>`;
}

function kmShow(index) {
  kmIndex=Math.max(0,Math.min(index,cluster.frames.length-1));
  if(kmIndex===cluster.frames.length-1) kmStop();
  view.querySelector("#km-play").textContent=kmTimer?"一時停止":"自動再生";
  view.querySelector("#km-frame").innerHTML=kmFrame();
}

document.addEventListener("click",event=>{
  switch(event.target.id) {
    case "km-new":
      km.seed=Math.floor(Math.random()*4294967296);
      clusterAgain(); render(); return;
    case "km-play":
      if(kmTimer) kmStop();
      else {
        if(kmIndex===cluster.frames.length-1) kmIndex=0;
        kmTimer=setInterval(()=>kmShow(kmIndex+1),1600);
      }
      kmShow(kmIndex); return;
    case "km-prev": case "km-next": case "km-reset": case "km-end":
      kmStop();
      kmShow({"km-prev":kmIndex-1,"km-next":kmIndex+1,"km-reset":0,"km-end":cluster.frames.length}[event.target.id]);
  }
});

document.addEventListener("change",event=>{
  const input=event.target;
  if(!input.id.startsWith("km-")) return;
  const key=input.id.slice(3), v=Number(input.value);
  if(key==="x" || key==="y") {
    const other=key==="x"?"y":"x";
    if(km[other]===v) {
      km[other]=km[key];
      view.querySelector("#km-"+other).value=km[other];
    }
    km[key]=v;
    kmShow(kmIndex); return;
  }
  if(key.startsWith("id-")) km.ids[Number(key.slice(3))]=v;
  else if(key==="init") {
    if(input.value==="manual") km.ids=cluster?.start.map(i=>prepared.rowIndices[i]) || [];
    km.init=input.value;
  } else {
    if(!input.reportValidity()) {input.value=km[key];return;}
    km[key]=v;
  }
  clusterAgain(); render();
});
