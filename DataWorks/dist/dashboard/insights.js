'use strict';
window.DashboardInsights=(()=>{
  const {esc,fmt}=DataStructure.variableUI;
  const pct=(n,total)=>(100*n/total).toFixed(1)+'%';
  const limits={r:.5,'ρ':.5,'η²':.2,V:.5};
  function collect(model,focus){
    const {vars,pairs,quality:q}=model;
    const notes=[];
    const add=(tag,text,i,action='plot',pair=null)=>notes.push({tag,text,i,action,pair});
    if(q.duplicates)add('品質',`IDを除く使用変数で、先行する行と一致する行が ${q.duplicates} 件あります。`,null,'quality');
    if(q.complete<q.n)add('欠損',`IDを除く使用変数が揃うのは ${q.complete} / ${q.n} 件です。使用変数によって分析対象の件数が変わります。`,null,'quality');
    vars.forEach(({summary:s,name,type},i)=>{
      const col=q.columns[i];
      if(!s.n){add('注意',`「${name}」には有効値がありません。`,i,'quality');return;}
      if(col.constant)add('注意',`「${name}」の有効値はすべて同じです。相関を計算できません。`,i);
      if(s.missing)add('欠損',`「${name}」の欠損は ${s.missing} 件（${pct(s.missing,q.n)}）です。`,i,'quality');
      if(col.count)add('分布',`「${name}」に四分位範囲に基づく外れ値候補が ${col.count} 件あります。`,i);
      if(s.n<10)add('注意',`「${name}」の有効値は ${s.n} 件です。少数の観測値が集計結果を大きく左右する場合があります。`,i);
      if(type==='numeric'&&s.n>=10&&s.q3>s.q1){
        const skew=((s.q3-s.median)-(s.median-s.q1))/(s.q3-s.q1);
        if(Math.abs(skew)>=.3)add('分布',`「${name}」は中央値から${skew>0?'上':'下'}側の四分位点までの幅が広く、中央50%の分布は非対称です（四分位歪度 ${skew.toFixed(2)}）。`,i);
      }
      if(s.levels?.length>1){
        const [key,n]=s.levels.reduce((a,b)=>a[1]>=b[1]?a:b);
        if(n/s.n>=.8)add('偏り',`「${name}」の ${pct(n,s.n)} が「${key}」に集中しています。分類では少数側の予測成績も確認してください。`,i);
        const rare=s.levels.filter(([,n])=>n<5).length;
        if(rare)add('注意',`「${name}」には5件未満の水準が ${rare} 個あります。群別の推定値が不安定な場合があります。`,i);
      }
    });
    for(const p of pairs){
      if(Math.abs(p.value)<limits[p.kind]||p.n<3)continue;
      const a=vars[p.a],b=vars[p.b];
      const metric=`${p.kind} = ${p.value.toFixed(3)}、有効 ${p.n} 件`;
      let text=`「${a.name}」と「${b.name}」に${['r','ρ'].includes(p.kind)?(p.value<0?'負の相関':'正の相関'):'関連'}があります（${metric}）。`;
      if(p.kind==='r'&&Math.abs(p.value)>=.9)text+=' 両方を説明変数にするときは多重共線性に注意してください。';
      if(p.kind==='η²'&&a.summary.levels.length<=100){
        text=()=>{
          const {groups}=StructureMetrics.measure(a,b);
          const means=Array.from(groups,([key,values])=>({key,n:values.length,mean:StructureMetrics.moments(values).mean})).sort((u,v)=>u.mean-v.mean);
          const lo=means[0],hi=means.at(-1);
          return `「${a.name}」別の「${b.name}」の平均は、最高が「${hi.key}」${fmt(hi.mean)}（${hi.n}件）、最低が「${lo.key}」${fmt(lo.mean)}（${lo.n}件）です（${metric}）。`;
        };
      }
      add(p.kind==='η²'?'群間差':'関連',text,p.a,'plot',p);
    }
    const priority=n=>n.i===focus||n.pair?.b===focus?0:1;
    return notes.sort((a,b)=>priority(a)-priority(b));
  }
  function render(root,model,display,focus,select,activate){
    const named={...model,vars:model.vars.map(v=>({...v,name:display?.name(v.name)??v.name}))};
    const notes=collect(named,focus);
    const tags=[...new Set(notes.map(n=>n.tag))];
    root.innerHTML=`<div class="di-head"><h3>データから見つかった特徴（${notes.length}）</h3>
      <select aria-label="特徴の種類"><option value="">すべて</option>${tags.map(t=>`<option>${t}</option>`).join('')}</select></div>
      <small>現在の対象行で集計し、注目変数に関する項目を優先しています。統計的有意差や因果関係を示すものではありません。</small>
      <div class="di-list"></div><button type="button" class="di-more">続きを表示</button>
      <details><summary>表示基準</summary>関連は有効3件以上で |r|・|ρ|・Cramér の V が 0.5 以上、η² が 0.2 以上。四分位歪度の絶対値は有効10件以上で 0.3 以上、カテゴリーの集中は80%以上を目安とします。|r| が 0.9 以上の場合は多重共線性への注意を表示します。外れ値候補は四分位範囲の1.5倍を基準にしています。</details>`;
    const list=root.querySelector('.di-list'),more=root.querySelector('.di-more'),filter=root.querySelector('select');
    let limit=4;
    function draw(){
      const shown=notes.map((n,j)=>({...n,j})).filter(n=>!filter.value||n.tag===filter.value);
      list.innerHTML=shown.slice(0,limit).map(n=>`<div class="di-row"><b>${n.tag}</b><span>${esc(typeof n.text==='function'?n.text():n.text)}</span>
        <button data-jump="${n.j}">${n.action==='quality'?'品質を確認':n.pair?'比較を見る':'分布を見る'}</button>
        ${n.i!==null&&model.vars[n.i].summary.n?`<button data-analyze="${n.j}">${n.pair?'分析の設定へ':'記述統計を実行'}</button>`:''}</div>`).join('')||'<p>表示基準に該当する特徴はありません。</p>';
      more.hidden=shown.length<=limit;
    }
    filter.onchange=()=>{limit=4;draw();};
    more.onclick=()=>{limit+=10;draw();};
    list.onclick=e=>{
      const btn=e.target.closest('button');
      if(!btn)return;
      const {i,pair:p,action}=notes[+(btn.dataset.jump??btn.dataset.analyze)];
      if(btn.dataset.analyze!==undefined){
        const detail=p?{kind:p.kind,a:model.vars[p.a].name,b:model.vars[p.b].name}:{kind:'single',a:model.vars[i].name};
        root.dispatchEvent(new CustomEvent('analyze-selection',{bubbles:true,detail}));
      }else if(action==='quality')activate('quality');
      else select(i,p?.b);
    };
    draw();
  }
  return {render,collect};
})();
