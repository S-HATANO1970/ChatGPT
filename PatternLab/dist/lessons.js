"use strict";
const lessons={
  A:{
    title:"買い方の違いを説明しよう",
    before:"年間購入金額と購入頻度の相関を調べる",
    steps:[
      ["cluster","6変数を標準化し、k-means法で K＝3 にします。購入頻度・平均購入単価・割引利用率から各群に名前を付けましょう。"],
      ["cluster","階層的クラスタリングのウォード法に切り替え、同じ K で分類が変わる顧客を調べましょう。"],
      ["combined","k-means法に戻し、主成分2軸で再分類します。所属の変わった顧客の元データを見比べましょう。"]
    ],
    example:"元の変数で分けると、割引利用率が約74%の群と、購入頻度が年約32回で割引利用率が約24%の群があります。頻度だけで買い方を説明できるでしょうか。",
    after:"元のクラスタ別に購入頻度の分布を比べる"
  },
  B:{
    title:"学習行動だけで分けた群に得点差はある？",
    before:"学習行動4変数から小テスト得点を予測する",
    steps:[
      ["cluster","小テスト得点を外し、学習行動4変数を標準化します。k-means法で K＝3 にして群ごとの特徴を読み取ります。"],
      ["pca","負荷量を確認し、授業出席率と自主学習時間がどの軸で異なる方向を向くか調べます。"],
      ["combined","分類に「元の変数」を選び、点を選択して元の得点を確認します。CSVには分類から外した小テスト得点も残ります。"]
    ],
    example:"標準設定では47人、49人、48人の3群に分かれます。平均得点が低い順に約54点、74点、80点です。学習行動と得点の関係だけから因果関係は決められません。",
    after:"クラスタ別に小テスト得点を比較し、箱ひげ図と多重比較を確認する"
  },
  C:{
    title:"食品の特徴を少ない軸で表そう",
    before:"栄養成分からエネルギーを説明する重回帰を試す",
    steps:[
      ["pca","全6変数を標準化して累積寄与率を読み、負荷量プロットでエネルギーに近い矢印を探します。"],
      ["pca","エネルギーを外し、主成分の解釈がどう変わるかメモします。比較後は6変数に戻します。"],
      ["combined","先頭の主成分を2個から6個まで増やし、元の変数での分類との一致件数を比較します。"]
    ],
    example:"PC1・PC2で分散の約81.9%を表せます。全成分を使うと点の間の距離は保たれます。2軸で近くても、他の軸では離れていることがあります。",
    after:"食品群ごとのエネルギーを箱ひげ図で比較する"
  },
  D:{
    title:"商品の評価に隠れた共通点を探そう",
    before:"評価項目の順位相関を調べ、まとまりを予想する",
    steps:[
      ["factor","商品評価6項目で2因子を抽出し、バリマックス回転の前後を比較します。使いやすさはどちらと関係しますか。"],
      ["pca","負荷量プロットと因子分析を比較します。分散を要約する軸と、項目に共通する変動を説明する因子の違いを書きます。"],
      ["combined","分類に因子得点を選び、元の分類から所属が変わった人を調べます。散布図の位置も因子得点に切り替えましょう。"]
    ],
    example:"品質評価・耐久性・機能性と、価格評価・デザイン評価のまとまりが見られます。2因子で再分類すると、標準設定では160件中17件の所属が変わります。",
    after:"使いやすさの平均を元の分類と因子得点による分類で比較する"
  }
};
const lessonNotes=new WeakMap();
const practiceMode=new URLSearchParams(location.search).get("practice")==="1";
function lessonPanel(page){
  const l=lessons[dataset.id];
  if(!l) return "";
  if(!lessonNotes.has(dataset)) lessonNotes.set(dataset,{done:[],note:"",open:practiceMode&&requestedSample===dataset.id});
  const state=lessonNotes.get(dataset);
  const link="../../DataLab/index.html?sample="+dataset.id;
  const preset="?sample="+dataset.id+"&practice=1#"+l.steps[0][0];
  const progress=state.done.filter(Boolean).length;
  return `<details class="panel section" id="lab-lesson" data-lesson="${dataset.id}" ${state.open?"open":""}>
    <summary>DataLab 連携実習　${l.title}　<span class="pill" id="lab-progress">${progress} / 3</span></summary>
    <p class="small">DataLabでの準備　${l.before}　<a target="_blank" rel="noopener" href="${link}" id="datalab-link">同じ教材を開く ↗</a></p>
    <div class="section-head"><h3>PatternLabで試す</h3><a class="btn" href="${preset}" target="_blank" rel="noopener">課題の初期設定で開く ↗</a></div>
    <p class="small muted">標準化・k-means++・K＝3・シード42・12回試行。${dataset.id==="B"?"小テスト得点を除く4変数を使います。":"全6変数を使います。"}</p>
    ${l.steps.map(([id,body],i)=>`<div style="display:flex;gap:10px;margin:12px 0;align-items:baseline"><input type="checkbox" id="lab-step-${i}" data-lesson-step="${i}" ${state.done[i]?"checked":""}><div><a href="#${id}" ${page===id?'aria-current="page"':""}>${i+1}. ${pages.find(p=>p[0]===id)[1]}</a>　<label for="lab-step-${i}">${body}</label></div></div>`).join("")}
    <label for="lab-note">実習メモ</label>
    <textarea id="lab-note" rows="3" style="display:block;width:100%;font:inherit;padding:8px" placeholder="予想・根拠となる数値・解釈を書きましょう">${escape(state.note)}</textarea>
    <div class="actions spaced"><button class="btn" id="lab-save">実習記録を保存（TXT）</button><span class="small muted">チェックとメモは教材ごとにこのタブを開いている間だけ保持します。</span></div>
    <details><summary>標準設定での読み取り例</summary><p>${l.example}</p></details>
    <p class="note">DataLabでの発展課題　${l.after}。<br><a href="#combined">統合分析</a>で「結果を CSV で保存」し、<a href="${link}#csv-file" target="_blank" rel="noopener">DataLabのCSV読み込み ↗</a>で選択します。「発展課題」の「条件を設定して実行」を押しましょう。</p>
    <p class="small muted">リンクで渡すのは教材IDだけです。別々に配布された場合はDataLabで同名の教材を選択してください。分類に使った変数の差は探索的に解釈します。</p>
  </details>`;
}

document.addEventListener("input",e=>{
  const state=lessonNotes.get(dataset);
  if(!state) return;
  if(e.target.id==="lab-note") state.note=e.target.value;
  if(e.target.dataset.lessonStep!==undefined){
    state.done[Number(e.target.dataset.lessonStep)]=e.target.checked;
    document.getElementById("lab-progress").textContent=state.done.filter(Boolean).length+" / 3";
  }
});
document.addEventListener("click",e=>{
  if(e.target.id!=="lab-save") return;
  const state=lessonNotes.get(dataset), l=lessons[dataset.id];
  const lines=[dataset.title+"　"+l.title,"DataLab　"+l.before,...l.steps.map(([,t],i)=>(state.done[i]?"[済] ":"[ ] ")+t),
    "発展課題　"+l.after,"","保存時の分析条件",prepared.active.map(i=>dataset.features[i][0]).join("、"),
    scaleLabel()+"　"+methodName()+"　K＝"+k,"","実習メモ",state.note];
  saveCsv("\uFEFF"+lines.join("\r\n"),"PatternLab-"+dataset.id+".txt","text/plain");
});

document.addEventListener("toggle",event=>{
  if(event.target.id==="lab-lesson" && event.target.dataset.lesson===dataset.id && event.target.isConnected)
    lessonNotes.get(dataset).open=event.target.open;
},true);
