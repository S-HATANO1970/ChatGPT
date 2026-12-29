"use strict";

const combinedStates=new WeakMap();
let combinedExport=[];
function groupMeans(rows,labels){
  const sums=Array.from({length:k},()=>rows[0].map(()=>0)), counts=Array(k).fill(0);
  rows.forEach((row,i)=>{
    counts[labels[i]]++;
    row.forEach((x,j)=>sums[labels[i]][j]+=x);
  });
  return sums.map((row,g)=>row.map(x=>x/counts[g]));
}

function compareScores(rows,key){
  if(comparison?.base!==cluster || comparison.key!==key){
    const fit=km.tree?treeFit(rows):kmFit(rows,false);
    const aligned=math.alignLabels(cluster.labels,fit.labels,k);
    comparison={base:cluster,key,...aligned,centers:groupMeans(prepared.matrix,aligned.labels)};
  }
  return comparison;
}

function combinedChanges(fit,title,scores,axes){
  const counts=Array.from({length:k},()=>Array(k).fill(0)), changed=[];
  fit.labels.forEach((b,i)=>{
    const a=cluster.labels[i];
    counts[a][b]++;
    if(a!==b) changed.push([`<button class="btn" data-point="${i}" aria-pressed="${i===point}">${recordForPoint(i)}</button>`,marker(a)+(a+1),marker(b)+(b+1)]);
  });
  return `<section class="panel section"><h2>元の変数と${title}での分類を比較</h2>
    <p class="note"><strong>${fit.changed} / ${fit.labels.length} 件（${pct(fit.changed/fit.labels.length)}）</strong>の所属が変わりました。番号は一致する件数が最大になるように対応づけています。一致率は分類の正しさを表す指標ではありません。</p>
    <div class="equal">${[cluster,fit].map((model,i)=>`<div><h3>${i?title:"元の変数"}</h3>${scatter(scores,axes,model.labels,recordForPoint,null,point,true)}</div>`).join("")}</div>
    <p class="small">両図の点の位置は同じです。表の行は元の変数、列は${title}での所属です。対角線以外の件数に注目しましょう。</p>
    ${table(["元 ＼ 比較先",...counts.map((_,i)=>marker(i)+(i+1))],counts.map((r,i)=>[marker(i)+(i+1),...r.map((n,j)=>i===j?`<strong class="heat" style="background:var(--accent)">${n}</strong>`:n)]),"クラスタ対応表")}
    ${changed.length?`<details id="changed-list"><summary>所属が変わったデータ（${changed.length}件）</summary><p>データIDを選ぶと上の散布図と元データで確認できます。</p>${table(["データID","元の変数",title],changed,"所属変更一覧")}</details>`:""}
    </section>`;
}

function combinedPage(){
  combinedExport=[];
  const download='<button class="btn" id="csv-download">結果を CSV で保存</button>';
  if(!cluster||!projection) return context()+(!cluster?errorBox(clusterError):"")+(!projection?errorBox(pcaError):"")+(cluster||projection?download:"");
  if(!combinedStates.has(dataset)) combinedStates.set(dataset,{source:"raw",plane:"pc",centers:true});
  const state=combinedStates.get(dataset);
  const s=factorState();
  let factors,reason="";
  try{
    factors=currentFactors();
    if(!factors.scores) reason=factors.converged?"共通性が1を超えたため":"因子抽出が収束しなかったため";
  }catch(e){reason=e.message;}
  const fs=factors?.scores;
  if(!fs && state.source==="factor") state.source="raw";
  if(!fs || s.count<2) state.plane="pc";
  const onFactors=state.plane==="factor";
  const scores=onFactors?fs:projection.scores;
  const axes=onFactors?[{factor:"F1"},{factor:"F2"}]:projection.components;
  const titles={raw:"元の変数",pair:projection.components.map(c=>"PC"+c.number).join("・"),keep:"先頭の主成分 "+pcState.keep+"個",factor:"因子得点 "+s.count+"個"};
  let active=cluster,warning="";
  if(state.source!=="raw"){
    try{
      const rows=state.source==="factor"?fs:state.source==="pair"?projection.scores:fullPca.scores.map(row=>row.slice(0,pcState.keep));
      const key=JSON.stringify([state.source,pcState.axes,pcState.keep,s.count,s.rotation]);
      active=compareScores(rows,key);
    } catch(e){warning=errorBox(e.message+" 元の変数での分類を表示します。");state.source="raw";}
  }
  const title=titles[state.source], compared=active!==cluster;
  const name=i=>compared?"クラスタ "+(i+1):clusterName(i);
  const factorNames=fs?fs[0].map((_,j)=>"F"+(j+1)+(s.names[j]?" "+s.names[j]:"")):[];
  if(compared) combinedExport.push({title:"クラスタ番号（"+title+"・対応済）",values:active.labels.map(x=>x+1)},
    {title:"所属変更",values:active.labels.map((x,i)=>x===cluster.labels[i]?"なし":"あり")});
  factorNames.forEach((label,j)=>combinedExport.push({title:label,values:fs.map(r=>r[j])}));
  const scoreRows=[];
  function addMeans(rows,labels){
    const means=groupMeans(rows,active.labels);
    labels.forEach((l,j)=>scoreRows.push([escape(l),...means.map(row=>fmt(row[j]))]));
  }
  addMeans(projection.scores,projection.components.map(c=>"PC"+c.number+(pcState.names[c.number]?" "+pcState.names[c.number]:"")));
  if(fs) addMeans(fs,factorNames);
  return context()+`<section class="panel section"><h2>何で分け、どこに描く？</h2>
    <div class="controls spaced"><label>分類に使うデータ <select id="mix-source">${Object.entries(titles).map(([id,t])=>`<option value="${id}" ${id===state.source?"selected":""} ${id==="factor"&&!fs?"disabled":""}>${t}</option>`).join("")}</select></label>
    ${state.source==="keep"?pcSelector("keep","PC1から使う数",pcState.keep,1):""}
    <label>散布図の位置 <select id="mix-plane"><option value="pc">主成分得点</option><option value="factor" ${onFactors?"selected":""} ${!fs||s.count<2?"disabled":""}>因子得点（F1・F2）</option></select></label></div>
    ${!onFactors?pcAxes():state.source==="pair"?pcSelector("x","分類用の第1軸",pcState.axes[0])+pcSelector("y","分類用の第2軸",pcState.axes[1]):""}
    <p class="small">色は<strong>${title}</strong>を使った${methodName()}（K = ${k}）です。位置は${onFactors?"F1・F2":"選択した主成分の得点"}です。元の変数とPCAは${scaleLabel()}、因子分析は常に標準化して計算します。</p>
    <p class="small muted">${fs?factorNames.map(escape).join(" ／ ")+"（"+(factors.rotation==="promax"?"Promax回転":factors.rotation==="varimax"?"Varimax回転":"回転なし")+"）"+(s.count===1?"。散布図には2因子以上必要です。":"")+(factors.unstable?" 相関行列が特異に近く、因子得点が不安定な可能性があります。":""):escape(reason)+"　因子得点は利用できません。"} <a href="#factor">因子分析の設定へ</a> ${dataset.id!=="D"?'<button class="btn" data-dataset="D">商品評価で試す</button>':""}</p>
    ${warning}
    <div class="actions"><label><input id="mix-centers" type="checkbox" ${state.centers?"checked":""}> 番号で平均位置を表示</label>
    ${!compared?'<button class="btn" id="compare">主成分2軸で再分類して比較</button>':""}</div>
    </section>
    <div class="section grid results-grid"><section class="panel"><h2>${onFactors?"因子得点":"PCA"} 散布図</h2>
    <div class="legend">${[null,...active.centers.map((_,i)=>i)].map(i=>`<button data-focus="${i??"all"}" id="focus-${i??"all"}" aria-pressed="${focus===i}">${i===null?"すべて":marker(i)+escape(name(i))}</button>`).join("")}</div>
    ${scatter(scores,axes,active.labels,recordForPoint,focus,point,false,state.centers?groupMeans(scores,active.labels):[])}
    </section><aside class="panel"><h2>点の元データ</h2>
    <label>データ ID <select id="point-select"><option value="">選択してください</option>${scores.map((_,i)=>`<option value="${i}" ${point===i?"selected":""}>${recordForPoint(i)}</option>`).join("")}</select></label>
    ${point!==null?`<p class="note">元の所属 ${marker(cluster.labels[point])}${escape(clusterName(cluster.labels[point]))}${compared?" → "+marker(active.labels[point])+escape(name(active.labels[point])):""}</p>
    <p class="small">${factorNames.map((n,j)=>escape(n)+"　"+fmt(fs[point][j])).join(" ／ ")}</p>`:""}
    ${pointDetails(false)}</aside></div>
    <div class="context"><p class="small">元データ、元のクラスタ番号、全主成分得点${compared?"、比較先の番号と所属変更":""}${fs?"、因子得点":""}を保存します。</p>${download}</div>
    ${compared?combinedChanges(active,title,scores,axes):""}
    <h2 class="spaced">${title}で分けたグループ</h2>
    ${clusterMetrics(active,name)}
    <section class="panel section"><h2>クラスタ別の平均得点</h2>
    ${table(["得点",...active.centers.map((_,i)=>marker(i)+escape(name(i)))],scoreRows,"クラスタ別の平均得点")}</section>
    ${profile(active,name)}
    ${questions(["散布図の軸だけを変えると、同じグループの点はどう見えますか。","分類に使う主成分を増やすと、元の分類との一致件数はどう変わりますか。","因子の平均得点が高いグループには、どの変数に特徴がありますか。"])}`;
}
