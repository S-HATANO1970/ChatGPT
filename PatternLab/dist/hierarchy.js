"use strict";
const linkages={
  ward:["ウォード法","結合によるクラスタ内平方和の増加が最小の組を選びます。高さは増加量の2倍の平方根です。"],
  single:["最短距離法","最も近い点どうしの距離を使います。細くつながる集まりを探してみましょう。"],
  complete:["最長距離法","最も遠い点どうしの距離を使います。広がりの小さい集まりができやすくなります。"],
  average:["群平均法","2群をまたぐすべての点の組について、距離の平均を使います。"]
};
let treeCache;
function treeFit(rows) {
  if(treeCache?.rows!==rows || treeCache.method!==km.link) {
    treeCache={rows,method:km.link,merges:math.hierarchy(rows,km.link)};
  }
  return math.cutTree(rows,treeCache.merges,k);
}
function methodName(){
  return km.tree ? "階層的クラスタリング（"+linkages[km.link][0]+"）":"k-means法";
}
function methodControls(){
  return `<div class="km-settings spaced"><label>分析手法<select id="cluster-method">
    <option value="km">k-means法</option><option value="tree" ${km.tree?"selected":""}>階層的クラスタリング</option></select></label>
    ${km.tree?`<label>結合法<select id="tree-link">${Object.entries(linkages).map(([id,[name]])=>`<option value="${id}" ${id===km.link?"selected":""}>${name}</option>`).join("")}</select></label>`:""}</div>`;
}
function dendrogram(detail,cut) {
  const {merges,order,labels}=cluster, n=order.length;
  const w=detail?Math.max(700,n*22+80):740;
  const top=merges.at(-1).height || 1;
  const y=h=>285-250*h/top;
  const coords=[];
  let svg="";
  for(let j=0;j<=4;j++) {
    const h=top*j/4;
    svg+=`<path d="M62 ${y(h)}H${w-10}" stroke="#dbe5e7"/><text x="56" y="${y(h)+5}" text-anchor="end">${fmt(h)}</text>`;
  }
  order.forEach((id,i)=>{
    const x=62+(i+.5)*(w-76)/n, color=colors[labels[id]];
    coords[id]={x,y:285,label:labels[id]};
    svg+=`<rect x="${x-(w-76)/n/2}" y="289" width="${(w-76)/n+.2}" height="9" fill="${color}"><title>${recordForPoint(id)} ・ ${labels[id]+1}</title></rect>`;
    if(detail) svg+=`<text transform="translate(${x-4} 304) rotate(90)" fill="${color}">${recordForPoint(id)}</text>`;
  });
  for(const m of merges) {
    const a=coords[m.left.id], b=coords[m.right.id], h=y(m.height);
    const label=m.id<2*n-k?a.label:null;
    coords[m.id]={x:(a.x+b.x)/2,y:h,label};
    svg+=`<path d="M${a.x} ${a.y}V${h}H${b.x}V${b.y}" stroke="${colors[label]||"#526274"}" stroke-width="1.6" fill="none"><title>結合 ${m.id-n+1} ・ ${m.size} 件 ・ 高さ ${fmt(m.height)}</title></path>`;
  }
  return `<svg viewBox="0 0 ${w} ${detail?390:310}" style="display:block;width:${detail?w+"px":"100%"};max-width:none" role="img" aria-label="樹形図。破線で分けた${k}群"><text x="8" y="17">高さ</text>${svg}<path d="M62 ${y(cut)}H${w-10}" stroke="#c73b25" stroke-dasharray="7 4" stroke-width="2"/></svg>`;
}
function treeCompare(){
  try {
    const ref=kmFit(prepared.matrix,false);
    const {labels,changed}=math.alignLabels(cluster.labels,ref.labels,k);
    const counts=cluster.roots.map(()=>Array(k).fill(0));
    labels.forEach((v,i)=>counts[cluster.labels[i]][v]++);
    return `<p>番号を一致件数が最大になるよう対応づけると、所属が異なるのは <strong>${changed} / ${labels.length} 件</strong>です。行は階層法、列は k-means法です。</p>
      ${table(["階層 ＼ k-means",...counts.map((_,i)=>i+1)],counts.map((row,i)=>[marker(i)+(i+1),...row]),"所属の比較")}`;
  } catch(error) {return errorBox(error.message);}
}
function treePanel(){
  const {merges,order,roots}=cluster,n=order.length;
  const lo=merges[n-k-1]?.height??0, hi=merges[n-k].height, cut=(lo+hi)/2;
  const describe=node=>node.id<n?recordForPoint(node.id):"結合 "+(node.id-n+1);
  return `<section class="panel section"><h2>樹形図（デンドログラム）</h2>
    <p class="small">${scaleLabel()}のユークリッド距離を使い、1件ずつの状態から近い組を順にまとめます。<strong>${linkages[km.link][0]}</strong>は${linkages[km.link][1]}</p>
    <div class="controls"><label for="tree-k">分割数 K　<strong>${k}</strong></label>
    <input id="tree-k" type="range" min="2" max="${Math.min(n,6)}" step="1" value="${k}" ${n===2?"disabled":""}>
    <button class="btn" id="tree-detail" aria-pressed="${!!km.detail}">${km.detail?"全体を表示":"データIDを表示"}</button></div>
    <div style="overflow:auto" tabindex="0">${dendrogram(km.detail,cut)}</div>
    <div class="legend">${roots.map((m,i)=>`<span>${marker(i)}${i+1}（${m.size}件）</span>`).join("")}</div>
    <p class="small">赤い破線は切断位置（高さ ${fmt(cut)}）です。${lo===hi?"同じ高さに結合が重なるため、結合順で分けています。":""}下から読み、どの枝が次に合流するか予想しましょう。</p>
    <details><summary>結合の履歴（全${n-1}回）</summary><div style="max-height:320px;overflow:auto">
    ${table(["結合","対象 A","対象 B","件数","高さ","残りの群"],merges.map((m,i)=>[i+1,describe(m.left),describe(m.right),m.size,fmt(m.height),n-i-1]),"結合履歴")}</div></details>
    <details><summary>同じ K の k-means法と比較する</summary>${treeCompare()}</details>
    </section><h2 class="spaced">${k}群の特徴</h2>`;
}
