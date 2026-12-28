'use strict';
window.PredictionFeatures=(()=>{
  const {appearance,esc,fmt,percent}=window.DataStructure.variableUI;
  function options(v){
    return v.task==='ordinal'?['ordinal','regression']:[v.task];
  }

  function show({panel,state,vars,target,tasks,groups,variableCard,details,typeText,layouts,layoutControl,reference,data,request,transforms,release,replaceTarget}){
    const guide=panel.querySelector('#prediction-guide');
    const detail=panel.querySelector('#prediction-details');
    const center=panel.querySelector('.ds-center');
    const features=vars.filter(v=>v!==target&&!v.excluded);
    const roots=new Map(transforms.map(t=>[t.target,t.name]));
    function source(name){
      const seen=new Set();
      while(roots.has(name)&&!seen.has(name)){seen.add(name);name=roots.get(name);}
      return name;
    }
    for(const v of features){
      const s=v.summary;
      v.blocked=!s.n?'全件欠損':(s.levels?s.levels.length===1:s.min===s.max)?'全件同一値':'';
    }
    const selected=new Set(state.predictors??features.filter(v=>!v.blocked).map(v=>v.rawName));
    // 分析で選んだ定数列等は、明示的に外すまで分割対象に含める。
    const selectable=v=>!v.blocked||selected.has(v.rawName);
    const choices=options(target);
    const classCounts=target.summary.levels?.map(([,n])=>n)??[];
    const splitWarning=classCounts.length>1&&Math.min(...classCounts)<2;
    if(splitWarning){
      state.evaluationSettings??={...window.PredictionSettings.defaults};
      state.evaluationSettings.holdout_split='plain';
      state.evaluationSettings.cv_split='plain';
      state.evaluationSettings.splitOverrideReason='カテゴリの最少件数が2件未満のため、層化分割から変更しました。';
    }
    state.targetSummary=target.summary;
    center.innerHTML=`<div class="feature-head">
      <div class="target-slot">
        <div class="target-role-bar"><strong>目的変数</strong>
          <button type="button" class="release-target" aria-label="目的変数の設定解除">× 設定解除</button>
        </div>
      </div>
      <div class="target-settings"><label>予測課題 <select id="prediction-task" ${choices.length===1?'disabled':''}>
        ${choices.map(k=>`<option value="${k}">${tasks[k][0]}${k===target.task?'（推奨）':''}</option>`).join('')}
      </select></label>
      <div class="target-selection" role="status"></div></div></div>
      <div class="ds-tools feature-tools"><strong>説明変数（特徴量）</strong><span class="feature-count" aria-live="polite"></span>
      <button type="button" data-select="all">すべて選択</button><button type="button" data-select="none">すべて解除</button>${layouts}</div>
      <div class="target-list"></div>`;
    const pinned=variableCard(target,'target');
    center.querySelector('.target-slot').append(pinned);
    const list=center.querySelector('.target-list');
    const task=center.querySelector('select');
    task.value=state.task;
    const evaluation=panel.evaluation=ObservationEvaluation.mount(center,guide,state,data,request);
    center.querySelector('.release-target').onclick=()=>{evaluation.close();panel.evaluation=null;state.featureScroll=list.scrollTop;delete state.evaluationSettings?.splitOverrideReason;release();};
    function explain(){
      center.querySelector('.target-selection').textContent=target.type==='ordinal'&&state.task==='regression'
        ?'段階番号への振り直しは行いません。元の数値の差を等間隔の単位として扱います。元の尺度は変わりません。'
        :state.task==='ordinal'?(target.summary.levels.length===2?'2段階の二値分類に相当し、現在は順序分類として扱います。':'段階の順序を考慮し、間隔が等しいとは仮定しません。'):tasks[state.task][1];
    }
    task.onchange=()=>{state.task=task.value;explain();if(state.detail===target.rawName)inspect(target);update();};
    explain();
    center.querySelector('.target-summary').onclick=()=>inspect(target);
    const cards=new Map(),sections=[];
    state.featureLayout??=state.layout;
    for(const v of features){
        const card=document.createElement('div');
        cards.set(v,card);
        card.className='feature-card';
        card.dataset.kind=appearance(v)[0];
        card.innerHTML=`<button type="button" class="feature-warning" hidden aria-label="${esc(v.name)}の注意事項を表示">⚠ 要注意</button>
          <label><input type="checkbox" aria-label="${esc(v.name)}を特徴量に使用" ${v.blocked?'disabled':''}><span></span></label>`;
        card.prepend(variableCard(v,'feature'));
        card.classList.toggle('blocked',!!v.blocked);
        card.querySelector('.feature-body').onclick=()=>inspect(v);
        card.querySelector('.feature-body').ondblclick=()=>{if(!v.blocked)replaceTarget?.(v);};
        card.querySelector('.feature-warning').onclick=()=>inspect(v);
        card.querySelector('input').onchange=e=>{
          // 特徴量を変更したため、以前の自動分割変更理由は再評価する。
          delete state.evaluationSettings?.splitOverrideReason;
          if(e.target.checked)selected.add(v.rawName);else selected.delete(v.rawName);
          update();
        };
    }
    function arrange(){
      list.replaceChildren();sections.length=0;
      if(!features.length){list.textContent='使用できるほかの変数がありません。変数設定で使用する列を確認してください。';return;}
      const sets=state.featureLayout==='order'?[[null,null]]:Object.entries(groups);
      for(const [key,title] of sets){
        const items=features.filter(v=>!key||v.group===key);
        if(!items.length)continue;
        if(key){
          const label=document.createElement('label');
          label.className='group-selection';
          label.innerHTML='<input type="checkbox"><span></span>';
          const box=label.firstChild;
          box.onchange=()=>{
            for(const v of items.filter(selectable))if(box.checked)selected.add(v.rawName);else selected.delete(v.rawName);
            update();
          };
          sections.push(()=>{
            const enabled=items.filter(selectable);
            box.disabled=!enabled.length;
            const n=enabled.filter(v=>selected.has(v.rawName)).length;
            box.checked=n>0&&n===enabled.length;
            box.indeterminate=n>0&&n<enabled.length;
            label.lastChild.textContent=title+'　'+n+' / '+enabled.length+' 選択中';
          });
          list.append(label);
        }
        const grid=document.createElement('div');
        grid.className='target-cards';
        for(const v of items)grid.append(cards.get(v));
        list.append(grid);
      }
      for(const refresh of sections)refresh();
    }
    layoutControl(center,state,'featureLayout',arrange);
    arrange();
    list.scrollTop=state.featureScroll||0;
    list.onscroll=()=>{state.featureScroll=list.scrollTop;};
    let profiles=null,failed=false;
    function warnings(v){
      if(v.blocked&&selected.has(v.rawName))return [v.blocked+'の列が選択されています。除外すると、この画面では再選択できません。'];
      if(v.blocked)return [v.blocked+'のため特徴量に使えません。'];
      const s=v.summary,notes=[],info=profiles?.[v.rawName];
      if(s.missing/(s.n+s.missing)>=.2)notes.push('欠損率 '+percent(s.missing,s.n+s.missing)+'。有効件数が減ります。');
      if(v.type==='category'&&(s.levels.length>=20||s.n/s.levels.length<5))
        notes.push(s.levels.length>50?'50水準を超えています。分析時の上限に注意してください。':'水準が多いか、各水準の事例が少ないため、未知の水準に注意してください。');
      if(source(v.rawName)===source(target.rawName))notes.push('データリークの可能性があります。目的変数と変換元が同じです。');
      else if(info&&(info.common>=20&&info.agreement>=.98||info.common>=2&&info.agreement===1))
        notes.push('データリークの可能性があります。共通の有効 '+info.common+' 件で目的変数との一致率は '+percent(info.agreement,1)+' です。');
      else if(Math.abs(info?.correlation)>=.99)
        notes.push('データリークの可能性があります。目的変数との相関係数は '+fmt(info.correlation)+' です。');
      return notes;
    }

    function inspect(v){
      state.detail=v?.rawName??null;
      pinned.setAttribute('aria-pressed',String(v===target));
      for(const [other,card] of cards)card.querySelector('button').setAttribute('aria-pressed',String(other===v));
      if(!v){
        detail.removeAttribute('data-kind');
        detail.innerHTML='<h3>特徴量の詳細</h3><p>カードを押すと分布と注意点を確認できます。チェック欄で予測に使う変数を選びます。</p>';
        return;
      }
      details(detail,v);
      if(v===target){
        detail.querySelector('.profile-meta').insertAdjacentHTML('afterend',`<p class="target-role">目的変数　${tasks[state.task][0]}</p>`);
        detail.insertAdjacentHTML('beforeend',reference(v,state.task));
        return;
      }
      detail.querySelector('.profile-meta').insertAdjacentHTML('afterend',`<div class="feature-notes"></div>
        <details><summary>予測時点で取得できる情報ですか？</summary>
        来店時に支払金額を予測する場合、退店時の満足度はまだ分かりません。後で得た情報を使うと、実際よりも高い予測性能が出ることがあります。</details>`);
      updateDetail(v);
    }
    function updateDetail(v){
      const info=profiles?.[v.rawName];
      const notes=detail.querySelector('.feature-notes');
      notes.innerHTML=`<strong>${!selectable(v)?'選択不可':(warnings(v).length?'要注意':'利用可能')+'　'+(selected.has(v.rawName)?'選択中':'未選択')}</strong>
        ${!selectable(v)?'':`<button type="button" class="toggle-feature">${selected.has(v.rawName)?'この特徴量を除外する':'この特徴量を使用する'}</button>`}
        <p>選択した列のいずれかに欠損・非有限値がある行は除外されます。</p>
        ${info?`<p>目的変数とこの列の両方が有効な事例は ${info.common} 件です。</p>`:''}
        ${warnings(v).map(w=>`<p class="target-warning">⚠ ${esc(w)}</p>`).join('')}`;
      if(selectable(v))notes.querySelector('button').onclick=()=>{
        cards.get(v).querySelector('input').click();
        notes.querySelector('button')?.focus({preventScroll:true});
      };
    }
    function update(edited=true){
      for(const refresh of sections)refresh();
      const available=features.filter(selectable);
      const chosen=available.filter(v=>selected.has(v.rawName));
      state.predictors=chosen.map(v=>v.rawName);
      center.querySelector('.feature-count').textContent='選択中 '+chosen.length+' / '+available.length+'変数';
      center.querySelector('[data-select=all]').disabled=chosen.length===available.length;
      center.querySelector('[data-select=none]').disabled=!chosen.length;
      const excluded=new Set(),flagged=[];
      for(const [v,card] of cards){
        const checked=selected.has(v.rawName);
        card.querySelector('input').disabled=!selectable(v);
        card.classList.toggle('blocked',!selectable(v));
        const notes=warnings(v);
        card.querySelector('input').checked=checked;
        card.classList.toggle('picked',checked);
        card.querySelector('label span').textContent=checked?'選択中':v.blocked||'未選択';
        card.querySelector('.feature-warning').hidden=!notes.length||!selectable(v);
        if(checked){
          if(notes.length)flagged.push(v);
          for(const i of profiles?.[v.rawName]?.excluded||[])excluded.add(i);
        }
        if(v.rawName===state.detail)updateDetail(v);
      }
      const n=target.summary.n-excluded.size;
      guide.innerHTML=`<h3>予測準備状況</h3>
        <div class="prep-target"><strong title="${esc(target.name)}">${esc(target.name)}</strong>${typeText(target)} ／ ${tasks[state.task][0]}</div>
        <h4>特徴量</h4>
        <div>選択中 ${chosen.length} ／ 選択可能 ${available.length}<br>未選択 ${available.length-chosen.length}　利用不可 ${features.length-available.length}</div>
        <dl class="feature-breakdown">${Object.entries(groups).map(([k,t])=>`<dt>${t}</dt><dd>${chosen.filter(v=>v.group===k).length}</dd>`).join('')}<dt>合計</dt><dd>${chosen.length}</dd></dl>
        <h4>データ件数</h4>
        <p>全 ${data.rows} 件</p><p>目的変数が有効　${target.summary.n} 件</p>
        ${profiles?`<p class="feature-total">選択列もすべて有効<br><b>${n} 件</b>（−${excluded.size} 件）<br>全体からの除外 ${data.rows-n} 件</p>`:failed?'<p class="target-warning">件数と一致率を取得できませんでした。</p>':'<p>有効件数を確認しています…</p>'}
        ${!chosen.length?'<p class="target-warning">特徴量が選択されていません。予測に利用する変数を選択してください。</p>':!n?'<p class="target-warning">有効な事例がありません。選択を見直してください。</p>':''}
        ${chosen.some(v=>v.summary.missing)?'<p class="target-warning">選択中の特徴量に欠損があります。</p>':''}
        ${features.length>available.length?'<p class="target-warning">選択不可の列はカードで理由を確認できます。</p>':''}
        <div class="split-check"></div>
        <div class="split-model-warning" role="alert"></div>
        <h4>選択中の注意点（${flagged.length}）</h4>
        ${flagged.map(v=>`<button type="button" data-warning="${v.index}">${esc(v.name)}<br>${esc(warnings(v)[0])}</button>`).join('')}
        <p>予測する時点で入手できる情報ですか？ 結果が出てから分かる情報が入ると、評価が過大になります。</p>
        <small>ID・分析対象外の列は表示していません。目的変数・特徴量・評価条件は分析画面と共有します。</small>`;
      for(const button of guide.querySelectorAll('[data-warning]'))button.onclick=()=>{
        const v=vars[button.dataset.warning];inspect(v);cards.get(v).querySelector('button').focus();
      };
      if(edited)panel.dispatchEvent(new CustomEvent('prediction-edit',{bubbles:true}));
      evaluation.refresh();
    }
    for(const button of center.querySelectorAll('[data-select]'))button.onclick=()=>{
      delete state.evaluationSettings?.splitOverrideReason;
      if(button.dataset.select==='all'){
        for(const v of features.filter(selectable))selected.add(v.rawName);
      }else selected.clear();
      update();
    };
    inspect(features.find(v=>v.rawName===state.detail)??target);
    update(false);
    const cache=state.featureCache??=request('feature_profiles',{dataset_id:data.dataset_id,target:target.rawName});
    cache.then(result=>{
      if(!list.isConnected||cache!==state.featureCache)return;
      profiles=result;
      update(false);
    }).catch(()=>{
      if(cache===state.featureCache)state.featureCache=null;
      if(list.isConnected){failed=true;update(false);}
    });
  }
  return {show,options};
})();
