"use strict";
const factorStates=new WeakMap();
let factorResult;
function factorState(){
  if(!factorStates.has(dataset)) factorStates.set(dataset,{
    count:["B","C"].includes(dataset.id)?1:2,rotation:"varimax",threshold:.4,names:[]
  });
  const s=factorStates.get(dataset);
  s.count=Math.max(1,Math.min(s.count,LabFactors.maxCount(prepared.active.length)));
  const key=JSON.stringify([selected,s.count,s.rotation]);
  if(key!==s.key){ s.key=key; s.names=[]; }
  return s;
}
function factorControls(){
  const s=factorState(), limit=LabFactors.maxCount(prepared.active.length);
  return `<div class="km-settings spaced">
    <label>因子数<select id="fa-count" ${limit?"":"disabled"}>${Array.from({length:limit},(_,i)=>`<option ${s.count===i+1?"selected":""}>${i+1}</option>`).join("")}</select></label>
    <label>回転<select id="fa-rotation" ${s.count===1?"disabled":""}>
    <option value="none">なし</option><option value="varimax" ${s.count>1&&s.rotation==="varimax"?"selected":""}>Varimax</option>
    <option value="promax" ${s.count>1&&s.rotation==="promax"?"selected":""}>Promax</option></select></label>
    <label>強調する負荷量<select id="fa-threshold">${[.3,.4,.5,.6,.7].map(x=>`<option value="${x}" ${s.threshold===x?"selected":""}>絶対値 ${x.toFixed(2)} 以上</option>`).join("")}</select></label>
    <p class="small muted">主因子法で相関行列を分析します。項目は常に標準化します。因子数はモデルの自由度が負にならない範囲で選べます。Varimaxは因子間の相関を0とし、Promaxは相関を認めます。1因子では回転しません。</p></div>`;
}

function currentFactors(){
  const {count:k,rotation:choice}=factorState(), rotation=k>1?choice:"none";
  if(factorResult?.source!==prepared || factorResult.k!==k || factorResult.rotation!==rotation)
    factorResult={source:prepared,k,rotation,...LabFactors.fit(prepared.z,k,rotation)};
  return factorResult;
}
function factorResults(){
  const s=factorState(), k=s.count;
  const rotated=k>1&&s.rotation!=="none";
  try { currentFactors(); }
  catch(e) { factorResult=null; return errorBox(e.message); }
  const f=factorResult, cols=f.loadings[0].map((_,j)=>"F"+(j+1));
  const labels=cols.map((v,j)=>v+(s.names[j]?" "+escape(s.names[j]):""));
  const matrix=(a,title)=>table(["項目",...labels,"共通性","独自性"],a.map((row,i)=>[
    variable(prepared.active[i]),...row.map(v=>`<span class="heat" style="background:${heatColor(v*1.7)};font-weight:${Math.abs(v)>=s.threshold?800:400}">${fmt(v)}${Math.abs(v)>=s.threshold?" ★":""}</span>`),fmt(f.h[i]),fmt(1-f.h[i])]),title);
  const warn=[];
  if(!f.converged) warn.push("300回で収束しませんでした。");
  if(f.h.some(x=>x>1)) warn.push("共通性が1を超える不適解です（"+prepared.active.filter((_,i)=>f.h[i]>1).map(variable).join("、")+"）。");
  const total=f.h.reduce((a,b)=>a+b,0)/f.h.length;
  return `<section class="panel section"><h2>因子数を考える</h2>
    <p>相関行列の固有値が1を超えるのは <strong>${f.values.filter(x=>x>1+1e-10).length}個</strong>です。これは候補を探す目安です。仮説や負荷量の読みやすさと合わせて判断しましょう。</p>
    <div style="max-height:235px;overflow:auto">${f.values.map((x,i)=>`<div style="display:grid;grid-template-columns:4em 1fr 5em;align-items:center;gap:8px" class="small"><span>第${i+1}</span><div style="background:#f1f2f7"><div style="background:${x>1+1e-10?"#b46121":"#97a6bb"};height:12px;width:${100*x/f.values[0]}%"></div></div><span>${fmt(x)}</span></div>`).join("")}</div>
    </section>
    <section class="panel section"><h2>因子負荷量　${f.phi?"Promax回転後（パターン行列）":rotated?"Varimax回転後":"回転なし"}</h2>
    ${warn.length?`<p class="error" role="alert">${warn.join("")} 以下は診断用の暫定値です。得点は出力しません。因子数や項目を見直してください。</p>`:""}
    ${f.unstable?'<p class="note">相関行列が特異に近く、得点が不安定になる可能性があります。似た項目を見直しましょう。</p>':""}
    <p class="small">赤は正、青は負の関係です。★ は絶対値が ${s.threshold.toFixed(2)} 以上の負荷量です。複数の列に★がある項目にも注目しましょう。</p>
    ${matrix(f.loadings,f.phi?"パターン行列":"因子負荷量")}
    <p class="small">共通性は${f.phi?"因子間の相関を考慮して求めた、":"各行の負荷量の二乗和で、"}共通因子が説明する分散の割合です。独自性は残りの割合です。</p>
    ${f.phi?`<h3>因子間相関</h3>
    ${table(["因子",...labels],f.phi.map((row,i)=>[labels[i],...row.map(fmt)]),"因子間相関")}
    <details><summary>項目と因子の相関を見る（構造行列）</summary>
    <p>パターン行列は他の因子の影響を調整した係数、構造行列は各項目と因子の相関を示します。</p>
    ${matrix(f.structure,"構造行列")}</details>`:""}
    ${rotated?`<details><summary>回転前の負荷量と比較する</summary><p>回転の前後で各項目の共通性は変わりません。</p>${matrix(f.raw,"回転前の因子負荷量")}</details>`:""}
    <details><summary>抽出と残差を確認する</summary><p>重相関係数の二乗を初期共通性とする反復主因子法です。共通性の最大変化が 0.000001 未満で収束とします。反復 ${f.iterations} 回。${f.phi?"Promaxのべき指数は4です。":""}${rotated?"回転にはKaiser正規化を使用します。":""}</p>
    <p>共通性の平均は ${pct(total)}。相関の残差（観測値 − 再現値）の非対角成分の二乗平均平方根は ${fmt(f.rms)} です。</p>
    ${table(["残差",...prepared.active.map(variable)],f.residual.map((row,i)=>[variable(prepared.active[i]),...row.map((x,j)=>i===j?"—":fmt(x))]),"残差相関")}</details>
    </section>
    ${f.scores?`<section class="panel section"><h2>因子に名前をつける</h2><p class="small">絶対値の大きい項目を手がかりに、最初の仮説と照らし合わせましょう。因子の符号は反転できます。</p>
    ${cols.map((c,j)=>`<div class="name-row"><label for="fa-name-${j}">${c}　${prepared.active.map((col,i)=>({col,v:f.loadings[i][j]})).filter(o=>Math.abs(o.v)>=s.threshold).sort((a,b)=>Math.abs(b.v)-Math.abs(a.v)).slice(0,3).map(o=>variable(o.col)).join("、")||"強調項目なし"}</label><input id="fa-name-${j}" type="text" maxlength="24" placeholder="因子名" value="${escape(s.names[j]||"")}"></div>`).join("")}
    <button class="btn spaced" id="fa-save">名前を反映</button></section>
    <section class="panel section"><h2>因子得点</h2><p class="small">回帰法で推定した各データの得点です。0は平均付近を表します。${k>=2?"散布図は横軸 F1、縦軸 F2 です。":""}</p>
    ${k>=2?scatter(f.scores,[{factor:"F1"},{factor:"F2"}],null,recordForPoint,null,point):""}
    <label>データ ID <select id="point-select"><option value="">選択してください</option>${f.scores.map((_,i)=>`<option value="${i}" ${point===i?"selected":""}>${recordForPoint(i)}</option>`).join("")}</select></label>
    ${point===null?"":`<p>${labels.map((l,j)=>l+"　"+fmt(f.scores[point][j])).join(" ／ ")}</p>${table(["項目","元の値","標準化値"],prepared.active.map((col,j)=>[variable(col),fmtRaw(prepared.raw[point][j]),fmt(prepared.z[point][j])]),"選択したデータ")}`}
    <details><summary>全件の因子得点</summary><div style="max-height:300px;overflow:auto">${table(["ID",...labels],f.scores.map((row,i)=>[recordForPoint(i),...row.map(fmt)]),"因子得点一覧")}</div></details>
    <div class="actions spaced"><button class="btn" id="fa-loadings">負荷量 CSV ↓</button><button class="btn" id="fa-scores">因子得点 CSV ↓</button></div></section>`:""}`;
}

function factorAction(id){
  const s=factorState(), f=factorResult;
  if(id==="fa-save"){
    s.names=f.loadings[0].map((_,j)=>view.querySelector("#fa-name-"+j).value.trim());
    render();
    return;
  }
  const labels=f.loadings[0].map((_,j)=>"F"+(j+1)+(s.names[j]?" "+s.names[j]:""));
  if(id==="fa-loadings"){
    saveCsv(csv.write(["項目",...labels,"共通性","独自性"],f.loadings.map((row,i)=>
      [dataset.features[prepared.active[i]][0],...row,f.h[i],1-f.h[i]])),"loadings-"+dataset.id+".csv");
  } else {
    const positions=new Map(prepared.rowIndices.map((id,i)=>[id,i]));
    saveCsv(csv.write(["データID",...labels],dataset.rows.map((_,i)=>
      [record(i),...(f.scores[positions.get(i)]??labels.map(()=>""))])),"scores-"+dataset.id+".csv");
  }
}
