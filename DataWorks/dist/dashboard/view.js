'use strict';
window.Dashboard=(()=>{
  const {esc,fmt,appearance}=window.DataStructure.variableUI;
  const num=x=>x.toLocaleString('ja-JP');
  const rate=(x,n)=>n?(100*x/n).toFixed(1)+'%':'—';
  const tile=(title,value,hint)=>`<article><small>${title}</small><strong>${value}</strong>${hint}</article>`;
  function summary(vars,q){
    const count=t=>vars.filter(v=>v.type===t).length;
    return `<div class="db-summary">
      ${tile('データ件数',num(q.n),'全行 ・ ID列は集計対象外')}
      ${tile('使用変数',vars.length,`量的 ${count('numeric')}　順序 ${count('ordinal')}　質的 ${count('category')}`)}
      ${tile('欠損率',rate(q.missing,q.n*vars.length),num(q.missing)+' セル')}
      ${tile('完全ケース',num(q.complete),'全行の '+rate(q.complete,q.n))}
    </div>`;
  }
  function cleanButton(v,count=0,hint=''){
    const label='データクリーニング'+(count?'（'+count+'件）':'');
    return `<button type="button" data-clean data-clean-column="${esc(v.rawName)}" data-clean-hint="${hint}" ${count?'class="has-issues"':''} title="全行の自動診断：${count}項目" aria-label="${esc(v.name)}の${label}">${label}</button>`;
  }
  function quality(vars,q,full){
    const rows=vars.map((v,i)=>({v,c:q.columns[i],count:full.vars[i].cleaningCount||0})).sort((a,b)=>b.v.summary.missing-a.v.summary.missing);
    const details=(title,list)=>list.length?`<details><summary>${title}</summary>${list.join('、')}</details>`:title;
    return `<div class="db-grid">
      <article><h3>欠損の組み合わせ</h3><p>同じ行で欠損している変数を件数順に表示（上位20通り）</p>
      ${q.patterns.map(([key,n])=>`<div class="db-line"><span>${key.split(',').map(i=>esc(vars[i].name)).join('・')}</span><b>${num(n)} 件</b></div>`).join('')||'欠損はありません。'}</article>
      <article><h3>重複行</h3><strong>${num(q.duplicates)} 件</strong>
      <div><button type="button" data-clean data-clean-hint="duplicates" aria-label="重複行のデータクリーニング" ${q.duplicates?'class="has-issues"':'disabled'}>データクリーニング（${num(q.duplicates)}件）</button></div>
      <p>IDを除く使用変数の値が欠損も含めて一致する、2行目以降の件数です。</p>
      ${q.examples.map(([r,first])=>`${r} 行目（${first} 行目と一致）`).join('、')}</article>
    </div>
    <article><h3>変数別の確認</h3>
    <p>量的変数の Q1 − 1.5 × IQR 未満、Q3 ＋ 1.5 × IQR 超を外れ値候補としています。重複と外れ値の行番号は先頭データを1行目として各20件まで表示します。ボタンの件数は全行を対象にした自動診断の項目数です。</p>
    <div class="scroll"><table><thead><tr><th>変数</th><th>有効</th><th>欠損</th><th>欠損率</th><th>外れ値候補</th><th>確認事項</th><th>操作</th></tr></thead>
    <tbody>${rows.map(({v,c,count})=>{
      const s=v.summary;
      const low=s.levels?.some(([,n])=>n<5);
      const note=!s.n?'有効値なし':c.constant?'定数列':low?'5件未満の水準あり':'—';
      const hint=c.count?'out':low&&!c.constant?'rare':'';
      const action=count||s.missing||c.count||note!=='—'?cleanButton(v,count,hint):'—';
      return `<tr><th>${esc(v.name)}</th><td>${num(s.n)}</td><td>${num(s.missing)}</td>
        <td><meter min="0" max="1" value="${s.missing/(q.n||1)}"></meter> ${rate(s.missing,q.n)}</td>
        <td>${c.numeric&&s.n?details(num(c.count)+' 件',c.rows.map(([r,x])=>`${r} 行目（${fmt(x)}）`)):'—'}</td>
        <td>${note}</td><td>${action}</td></tr>`;
    }).join('')}</tbody></table></div></article>`;
  }
  function profile(v){
    const s=v.summary;
    if(!s.n)return '有効値なし';
    if(v.type==='numeric')return `平均 ${fmt(s.mean)}　中央値 ${fmt(s.median)}　標準偏差 ${fmt(s.sd)}`;
    if(v.type==='ordinal'){
      let n=0;
      const median=s.levels.find(([,k])=>(n+=k)>=s.n/2)[0];
      return `中央値（下側） ${esc(median)}　${s.levels.length} 水準`;
    }
    const [mode,n]=s.levels.reduce((a,b)=>a[1]>=b[1]?a:b);
    return `最頻値 ${esc(mode)}（${rate(n,s.n)}）　${s.levels.length} 水準`;
  }
  function chart(v,plot,original){
    return `<small>${appearance(v)[1]}　有効 ${num(v.summary.n)}　欠損 ${num(v.summary.missing)}</small>
      ${plot?.html||''}<p>${profile(v)}</p>${original?`<small>全体　${profile(original)}</small>`:''}`;
  }
  function ranking(vars,pairs){
    const titles={r:'Pearson の相関係数',ρ:'Spearman の順位相関係数','η²':'群間差',V:'Cramér の V'};
    return Object.entries(titles).map(([kind,title])=>{
      const group=pairs.filter(p=>p.kind===kind).slice(0,5);
      if(!group.length)return '';
      return `<h4>${title}（${kind}）</h4>`+group.map(({other,value,n})=>
        `<button type="button" class="db-rank" data-compare="${other}" title="有効 ${n} 件・比較に設定">
          <span>${esc(vars[other].name)}</span><i><em style="width:${100*Math.abs(value)}%;background:${value<0?'#be4558':'#2678bc'}"></em></i>
          <b>${value.toFixed(3)}</b></button>`).join('');
    }).join('')||'算出可能な関連はありません。';
  }
  function show(panel,model,display,view,activate,full,api,item){
    const vars=model.vars.map(v=>({...v,rawName:v.name,name:display?.name(v.name)??v.name}));
    if(!vars.length){panel.textContent='変数設定で ID 以外の変数を選択してください。';return;}
    const q=model.quality;
    panel.innerHTML=summary(vars,q);
    if(full!==model)panel.insertAdjacentHTML('beforeend',`<small>全体の欠損率 ${rate(full.quality.missing,full.quality.n*vars.length)}　全体の完全ケース ${num(full.quality.complete)} 件</small>`);
    if(view==='quality'){
      panel.insertAdjacentHTML('beforeend',quality(vars,q,full));
      return;
    }
    const state=model.dashboard??={focus:Math.max(0,vars.findIndex(v=>v.summary.n>0)),compare:null};
    const plots=new Map();
    function renderChart(i){
      if(!plots.has(i))plots.set(i,DashboardFilters.distribution(full.vars[i],vars[i],i,full!==model));
      return chart(vars[i],plots.get(i),full!==model?full.vars[i]:null);
    }
    function bindCharts(parent){
      for(const svg of parent.querySelectorAll('svg[data-column]'))DashboardFilters.bind(svg,plots.get(+svg.dataset.column).bins,api);
    }
    const options=vars.map((v,i)=>`<option value="${i}">${esc(v.name)}</option>`).join('');
    panel.innerHTML=`<div class="db-picker">
      <label>注目する変数 <select class="db-focus">${options}</select></label>
      <label>比較する変数 <select class="db-compare">${options}</select></label>
      <button type="button" class="db-check">データの品質を確認</button></div>`;
    const focus=panel.querySelector('.db-focus'),compare=panel.querySelector('.db-compare');
    panel.querySelector('.db-check').onclick=()=>activate('quality');
    const index=name=>vars.findIndex(v=>v.rawName===name);
    const links=i=>model.pairs.filter(p=>p.a===i||p.b===i).map(p=>({...p,other:p.a===i?p.b:p.a}));
    const context=()=>[item.dashboardFilename,
      `対象 ${q.n} / ${full.quality.n} 件`,full.scope?.subset?.label].filter(Boolean).join('　');
    DashboardLayout.mount(panel,item,vars,context,(board,slots)=>{
      const column=index(board.focus),other=index(board.compare);
      if(column>=0)state.focus=column;
      if(other>=0)state.compare=other;
      function select(i,j=state.compare){
        const related=links(i);
        if(j==null||j===i||!vars[j])j=related.find(p=>vars[p.other].type==='category')?.other??related[0]?.other??vars.findIndex((_,k)=>k!==i);
        state.focus=i;state.compare=j;
        board.focus=vars[i].rawName;board.compare=vars[j]?.rawName??'';
        focus.value=String(i);compare.value=String(j);
        for(const o of compare.options)o.disabled=+o.value===i;
        compare.disabled=vars.length===1;
        slots.forEach((body,k)=>{
          const c=board.cards[k];
          const a=c.column?index(c.column):i,b=c.other?index(c.other):j;
          body.innerHTML=`<h3 class="dl-title">${esc(c.title)}</h3><div class="dl-content"></div>`;
          const root=body.lastElementChild;
          if(c.kind==='summary'){
            root.innerHTML=summary(vars,q)+(full===model?'':`<small>全体の欠損率 ${rate(full.quality.missing,full.quality.n*vars.length)}　全体の完全ケース ${num(full.quality.complete)} 件</small>`);
          }else if(c.kind==='insights'){
            root.innerHTML='<article class="db-insights"></article>';
            DashboardInsights.render(root.firstChild,model,display,i,(x,y)=>{
              select(x,y);
              panel.querySelector(y===undefined?'.db-feature':'.db-pair')?.scrollIntoView?.({block:'center'});
            },activate);
          }else if(c.kind==='list'){
            root.innerHTML='<h3>変数の分布一覧</h3><div class="db-list"></div><button type="button" class="db-more">続きを表示</button>';
            const more=root.lastElementChild,list=root.querySelector('.db-list');
            let start=0;
            const shown=Math.max(24,item.dashboardUI.listCount||24);
            more.onclick=()=>{
              list.insertAdjacentHTML('beforeend',vars.slice(start,start+24).map((v,t)=>{
                return `<article><div class="db-variable-actions">
                  <button type="button" data-focus="${start+t}" title="注目する変数に設定">${esc(v.name)}</button>
                  ${cleanButton(v,full.vars[start+t].cleaningCount)}
                </div>${renderChart(start+t)}</article>`;
              }).join(''));
              bindCharts(list);start+=24;more.hidden=start>=vars.length;
              item.dashboardUI.listCount=start;
            };
            list.onclick=e=>{
              const button=e.target.closest('[data-focus]');
              if(button){select(+button.dataset.focus);focus.focus();}
            };
            do{more.onclick();}while(start<shown&&!more.hidden);
          }else if(a<0||c.other&&b<0){
            root.textContent='指定した変数が使用できません。編集で変数を選び直してください。';
          }else if(c.kind==='feature'){
            root.innerHTML=`<article class="db-feature"><h3>${esc(vars[a].name)}</h3>${renderChart(a)}</article>`;
            bindCharts(root);
          }else if(c.kind==='ranking'){
            root.innerHTML=`<article><h3>${esc(vars[a].name)}との関連</h3><small>指標ごとに絶対値の上位5件を表示。選択すると比較できます。</small>
              <div class="db-links">${ranking(vars,a===i?related:links(a))}</div></article>`;
            root.onclick=e=>{
              const row=e.target.closest('[data-compare]');
              if(row)select(a,+row.dataset.compare);
            };
          }else if(c.kind==='pair'){
            root.innerHTML='<article class="db-pair"></article>';
            const pair=root.firstChild,p=(a===i?related:links(a)).find(p=>p.other===b);
            if(!p){
              pair.textContent=vars.length===1?'比較には2変数以上必要です。':'異なる2変数を選択してください。有効ペア不足、定数列、集計上限の場合も比較できません。';return;
            }
            const x=vars[p.a],y=vars[p.b];
            if(p.kind==='η²'&&x.summary.levels.length>100){pair.textContent='グループが100水準を超えるため、グラフを省略しました。';return;}
            const measurement=StructureMetrics.measure(x,y);
            window.StructureDetails(pair,x,y,esc,measurement,panel.querySelector('.db-pair')===pair?'db-':'db-'+k+'-');
            const canvas=pair.querySelector('canvas');
            if(canvas)DashboardFilters.scatter(canvas,{...measurement,a:p.a,b:p.b},x,y,api);
          }else{
            if(!plots.has(a))renderChart(a);
            DashboardWidgets.draw(root,c,vars[a],c.other?vars[b]:null,plots.get(a));
          }
        });
      }
      focus.onchange=()=>select(+focus.value);
      compare.onchange=()=>select(state.focus,+compare.value);
      select(state.focus);
    });
  }
  return {show};
})();
