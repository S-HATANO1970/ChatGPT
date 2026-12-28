'use strict';
window.PredictionView=(()=>{
  const tasks={
    regression:['回帰','連続する数値を予測します。','来月の売上額を予測する'],
    binary:['二値分類','二つの選択肢のどちらかを予測します。','試験の合否を予測する'],
    multi:['多クラス分類','順序のない三つ以上の選択肢から一つを予測します。','通学手段を徒歩・自転車・電車から予測する'],
    ordinal:['順序分類','順序のある段階を予測します。段階の間隔が同じとは限りません。','満足度を低・中・高で予測する']
  };
  const groups={numeric:'量的変数',category:'質的変数',ordinal:'順序尺度'};
  const {appearance,cardBody,variableDetails,esc,fmt,percent}=window.DataStructure.variableUI;

  const english={regression:'Regression',binary:'Binary Classification',multi:'Multiclass Classification',ordinal:'Ordinal Classification'};
  const typical={numeric:'回帰',category:'二値分類・多クラス分類',ordinal:'順序分類'};
  const thresholds={missing:.2,majority:.8,small:10,levels:20};
  const layouts=`<div class="layout-buttons" role="group" aria-label="配置方法">
    <button type="button" data-arrange="type">種類別に配置</button>
    <button type="button" data-arrange="order">データ順に配置</button></div>`;
  function layoutControl(root,state,key,draw){
    const buttons=root.querySelectorAll('[data-arrange]');
    function mark(){for(const b of buttons)b.setAttribute('aria-pressed',String(b.dataset.arrange===state[key]));}
    for(const b of buttons)b.onclick=()=>{
      if(state[key]===b.dataset.arrange)return;
      state[key]=b.dataset.arrange;mark();draw();
    };
    mark();
  }
  function typeText(v){
    const s=v.summary;
    return groups[v.type]+(s.levels?'・'+s.levels.length+(v.type==='ordinal'?'段階':'水準'):'');
  }
  function contents(v){
    return cardBody(v,{type:typeText(v),histogram:mini(v.summary)});
  }
  // 記述統計で入力された値ラベルを表示用のコピーだけに反映する。
  function withLabels(vars,config){
    if(!config?.ordinal||!config.value_labels?.trim())return vars;
    const names=new Set([config.target,...(config.predictors||[])]);
    const affected=vars.filter(v=>v.type==='ordinal'&&names.has(v.rawName));
    const observed=new Set(affected.flatMap(v=>v.summary.levels.map(([value])=>value)));
    const split=s=>s.split(/[,、]/).map(x=>x.trim());
    const labels=split(config.value_labels);
    const values=config.levels?.trim()?split(config.levels).map(x=>/^[+-]?\d+$/.test(x)?Number(x):NaN):[...observed].sort((a,b)=>a-b);
    const map=new Map(values.map((x,i)=>[x,x+' '+labels[i]]));
    if(values.length!==labels.length||map.size!==values.length||labels.includes('')||
        !values.every(Number.isFinite)||[...observed].some(x=>!map.has(x)))return vars;
    for(const v of affected){
      v.summary={...v.summary,levels:v.summary.levels.map(([x,n])=>[map.get(x),n])};
    }
    return vars;
  }
  function details(root,v){
    variableDetails(root,v);
    const s=v.summary;
    root.querySelector('.ds-title').insertAdjacentHTML('afterend',
      `<div class="profile-meta">${v.label?'<span class="profile-label">'+esc(v.rawName)+' ／ '+esc(v.label)+'</span>':''}${typeText(v)}　欠損率 ${percent(s.missing,s.n+s.missing)}
      ${!s.levels&&s.n?'　ユニーク値 '+s.unique+' 種類':''}</div>`);
    if(!s.n)return;
    if(!s.levels){
      root.querySelector('.ds-distribution').insertAdjacentHTML('afterend',box(s));
      const table=root.querySelector('table'),note=table.nextElementSibling;
      const more=document.createElement('details');
      more.innerHTML='<summary>基本統計量を詳しく見る</summary>';
      table.before(more);more.append(table,note);
    }else{
      const mode=s.levels.find(([,n])=>n===v.largest);
      root.querySelector('.profile-meta').insertAdjacentHTML('beforeend',
        `<br>最頻値　${esc(mode[0])}（${v.largest} 件・${percent(v.largest,s.n)}）`);
    }
  }
  function candidate(column,s,index,display){
    const {type,name:rawName}=column;
    const k=s.levels?.length;
    const group=type;
    const task=type==='numeric'?'regression':type==='ordinal'?(k>20?'regression':'ordinal'):k===2?'binary':k>2?'multi':null;
    const counts=s.levels?.map(([,count])=>count);
    const smallest=k?Math.min(...counts):0;
    const largest=k?Math.max(...counts):0;
    const warnings=[];
    let reason='';
    if(column.isIdentifier)reason='識別用IDは目的変数に使用できません。';
    else if(!column.use)reason='変数設定で分析対象から除外されています。';
    else if(!s.n)reason='有効な値がありません。';
    else if(k===1||type==='numeric'&&s.min===s.max)reason='値がすべて同じで、予測する違いがありません。';
    else if(type==='category'&&k>50)reason='現在の分類は50水準までです。';
    else if(type==='ordinal'&&k>20)warnings.push('20段階を超えるため順序分類は使えません。回帰では元の数値の間隔に意味があると仮定します。');
    if(!reason){
      if(s.missing/(s.n+s.missing)>=thresholds.missing)warnings.push('欠損が全体の20%以上です。使える事例が減ります。');
      if(k&&task!=='regression'){
        if(largest/s.n>=thresholds.majority)warnings.push('最多クラスが80%以上です。正解率だけでは少数クラスの予測力が分かりません。');
        if(k>=thresholds.levels)warnings.push('水準数が多いため、分割後の各クラスの件数を確認してください。');
        if(smallest===1){
          const one=s.levels.find(([,n])=>n===1);
          warnings.push('「'+one[0]+'」は1件だけです。学習側とテスト側の両方には含められません。');
        }else if(smallest<thresholds.small)warnings.push('最少クラスが10件未満です。分け方によって評価が変わりやすくなります。');
        if(smallest<2||Math.ceil(s.n*.2)<k)warnings.push('標準の層化分割（テスト20%）は件数が不足します。');
      }else{
        if(s.n<4)warnings.push('学習・評価に各2件を確保できません。');
        else if(s.n<thresholds.small&&Math.ceil(s.n*.2)>=2)warnings.push('有効件数が少ないため、少数の事例で評価が大きく変わります。');
        else if(Math.ceil(s.n*.2)<2)warnings.push('テスト20%では評価に必要な2件を確保できません。');
        if(s.outliers)warnings.push('外れ値候補があります。入力ミスか、意味のある値かを確認しましょう。');
        if(Math.abs(s.skew)>=1)warnings.push('分布に強い偏りがあります。平均値と中央値を比べてみましょう。');
      }
    }
    return {index,rawName,label:display.labels?.get(rawName),name:display.name(rawName),type,summary:s,group,task,smallest,largest,reason,warnings,
      excluded:column.isIdentifier||!column.use,
      status:reason?'利用不可':warnings.length?'要注意':'利用可能'};
  }

  function mini(s){
    if(!s.bins)return '';
    const peak=Math.max(...s.bins);
    return `<span class="target-mini" role="img" aria-label="ヒストグラム">${s.bins.map(n=>
      `<i style="height:${100*n/peak}%" title="${n} 件"></i>`).join('')}</span>`;
  }

  function box(s){
    const [low,high]=s.whiskers;
    const x=v=>s.max===s.min?150:10+280*(v-s.min)/(s.max-s.min);
    return `<h4>箱ひげ図</h4>
      <svg viewBox="0 0 300 54" role="img" aria-label="箱ひげ図　中央値 ${fmt(s.median)}、ひげの範囲 ${fmt(low)} 〜 ${fmt(high)}" width="100%">
        <g stroke="currentColor" fill="none">
          <path d="M${x(low)} 27H${x(high)} M${x(low)} 17v20 M${x(high)} 17v20"/>
          <rect x="${x(s.q1)}" y="11" width="${x(s.q3)-x(s.q1)}" height="32" fill="var(--tint)"/>
          <path d="M${x(s.median)} 11v32" stroke-width="3"/>
          ${[s.min,s.max].filter(v=>v<low||v>high).map(v=>`<circle cx="${x(v)}" cy="27" r="3"/>`).join('')}
        </g>
      </svg>
      <p>ひげの範囲 ${fmt(low)} 〜 ${fmt(high)}　外れ値候補 ${s.outliers} 件</p>
      <small>箱は中央の50%です。箱の両端から箱幅の1.5倍を超える値を外れ値候補とし、図では両端の極値のみを点で示します。</small>
      <p>四分位範囲 ${fmt(s.q3-s.q1)}　歪度 ${fmt(s.skew)}${s.skew==null?'':s.skew>0?'（右に裾）':s.skew<0?'（左に裾）':'（偏りなし）'}</p>`;
  }

  function reference(v,task=v.task){
    const s=v.summary;
    if(!s.n)return '';
    let content;
    if(s.levels&&task!=='regression'){
      const modes=s.levels.filter(([,count])=>count===v.largest);
      content=`最頻値「${esc(modes[0][0])}」${modes.length>1?'（同率 '+modes.length+' 水準）':''}だけを予測した場合の正解率 <b>${percent(v.largest,s.n)}</b>`;
    }else{
      content=`平均値 ${fmt(s.mean)} で予測した RMSE <b>${fmt(s.rmse)}</b><br>中央値 ${fmt(s.median)} で予測した MAE <b>${fmt(s.mae)}</b>`;
    }
    return `<div class="target-reference"><h4>ベースラインの参考値</h4>${content}
      <p>この列の有効な全 ${s.n} 件を使った値です。学習用と評価用には分けていません。</p></div>`;
  }

  // 同じボタンを候補一覧・目的変数・説明変数の間で移動する。
  function variableCard(v,role){
    const badge=v.reason?'利用不可':v.summary?.n===0?'利用不可':v.smallest<2&&v.summary?.levels?.length>1?'少数カテゴリ':'';
    if(!v.card){
      const button=v.card=document.createElement('button');
      button.type='button';
      button.dataset.columnIndex=v.index;
      button.dataset.kind=appearance(v)[0];
      button.innerHTML=contents(v)+`<span class="target-tags"><span>${v.task?tasks[v.task][0]:'課題未定'}</span><b>${v.warnings.length?'⚠ ':''}${v.status}</b></span>${badge?`<em class="target-alert-badge">⚠ ${badge}</em>`:''}`;
    }
    const button=v.card;
    button.onclick=null;
    button.className=role==='feature'?'feature-body':role==='target'?'target-card target-summary':'target-card';
    button.title=v.rawName+' ／ '+v.name;
    button.querySelector('.target-tags').hidden=role!=='candidate';
    if(role==='candidate'){
      button.dataset.status=v.status;
      button.title+='　'+(v.reason||v.status);
    }else delete button.dataset.status;
    return button;
  }

  function moveCard(v,action){
    const from=v.card.getBoundingClientRect();
    action();
    const button=v.card;
    button.focus({preventScroll:true});
    if(!button.animate||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const to=button.getBoundingClientRect();
    if(!from.width||!to.width)return;
    button.animate([{transform:`translate(${from.left-to.left}px,${from.top-to.top}px)`,opacity:.65},
      {transform:'translate(0,0)',opacity:1}],{duration:200,easing:'ease-out'});
  }

  function render(panel,state,vars,context){
    const guide=panel.querySelector('#prediction-guide');
    const center=panel.querySelector('.ds-center');
    const detail=panel.querySelector('#prediction-details');
    const candidates=vars.filter(v=>!v.excluded);
    const find=name=>candidates.find(v=>v.rawName===name);
    const confirmed=find(state.target);
    if(!confirmed||confirmed.reason||confirmed.type!==state.type){
      state.target=null;
    }else{
      if(!PredictionFeatures.options(confirmed).includes(state.task))state.task=confirmed.task;
      PredictionFeatures.show({panel,state,vars,target:confirmed,tasks,groups,variableCard,details,typeText,layouts,layoutControl,reference,...context,
        replaceTarget:v=>{
          if(v.reason||v.rawName===state.target)return;
          state.evaluationSettings={...window.PredictionSettings.defaults};
          state.candidate=v.rawName;
          Object.assign(state,{target:v.rawName,type:v.type,task:v.task,predictors:null,detail:null,featureCache:null,featureScroll:0,previous:null});
          panel.dispatchEvent(new CustomEvent('prediction-edit',{bubbles:true}));
          render(panel,state,vars,context);
        },
        release:()=>moveCard(confirmed,()=>{
          panel.dispatchEvent(new CustomEvent('prediction-release',{bubbles:true}));
          state.previous={name:state.target,type:state.type,task:state.task,predictors:state.predictors,scroll:state.featureScroll,layout:state.featureLayout,cache:state.featureCache};
          Object.assign(state,{candidate:state.target,target:null,type:null,task:null,predictors:null,detail:null,featureCache:null});
          render(panel,state,vars,context);
          const list=center.querySelector('.target-list'),box=list.getBoundingClientRect(),card=confirmed.card.getBoundingClientRect();
          if(card.top<box.top||card.bottom>box.bottom)confirmed.card.scrollIntoView?.({block:'nearest'});
        })});
      return;
    }
    guide.innerHTML='<h3>予測課題の種類</h3>'+Object.entries(tasks).map(([key,[title,text,example]])=>
      `<div data-task="${key}"><h4>${title}<small>${english[key]}</small></h4>${text}<small>例　${example}</small></div>`).join('');
    center.innerHTML=`<div class="ds-tools target-tools"><div><h3>何を予測したいですか？</h3>
      <span>予測したい変数（目的変数）を選択してください。</span></div>${layouts}</div>
      <div class="target-list"></div>`;
    const list=center.querySelector('.target-list');
    list.onscroll=()=>{state.targetScroll=list.scrollTop;};
    if(!find(state.candidate))state.candidate=state.target;
    layoutControl(center,state,'layout',()=>{draw();list.scrollTop=0;});

    function draw(){
      list.replaceChildren();
      for(const [key,title] of state.layout==='order'?[[null,null]]:Object.entries(groups)){
        const items=candidates.filter(v=>!key||v.group===key);
        if(!items.length)continue;
        if(key){
          const heading=document.createElement('h4');
          heading.textContent=title+'（'+items.length+'変数）　｜　'+typical[key];
          list.append(heading);
        }
        const grid=document.createElement('div');
        grid.className='target-cards';
        for(const v of items)grid.append(variableCard(v,'candidate'));
        list.append(grid);
      }
      if(!candidates.length)list.textContent='候補がありません。変数設定で識別用ID以外の変数を使用してください。';
      highlight();
    }
    function highlight(){
      const candidate=find(state.candidate);
      for(const button of list.querySelectorAll('button')){
        const v=vars[button.dataset.columnIndex];
        button.setAttribute('aria-pressed',String(v===candidate));
      }
      for(const entry of guide.querySelectorAll('[data-task]'))entry.classList.toggle('recommended',entry.dataset.task===candidate?.task);
    }
    function inspect(v){
      if(!v){
        detail.innerHTML='<h3>変数の詳細</h3><p>中央の変数カードを選択すると、データの分布や予測対象としての注意事項を確認できます。</p>';
        return;
      }
      const s=v.summary;
      details(detail,v);
      const split=s.levels&&s.n&&v.task!=='regression'?`<p>最少クラス ${v.smallest} 件（${percent(v.smallest,s.n)}）<br>最多クラス ${v.largest} 件（${percent(v.largest,s.n)}）</p>
        ${v.reason?'':`<p>層化分割では各クラスに2件以上、学習側・テスト側にそれぞれ${s.levels.length}件以上が必要です。層化K分割では、最少クラスの件数が分割数の上限になります。</p>`}`:'';
      detail.querySelector('.profile-meta').insertAdjacentHTML('afterend',`
        <div class="target-decision">
          <strong>${v.status}${v.task?'　推奨　'+tasks[v.task][0]:''}</strong>
          ${v.type==='ordinal'&&s.levels.length===2?'<p>2段階のため二値分類に相当します。現在の分析では尺度を保ったまま順序分類として扱います。</p>':''}
          ${v.reason?`<p>${v.reason}</p>`:''}
          ${v.warnings.map(text=>`<p class="target-warning">⚠ ${esc(text)}</p>`).join('')}
          <button type="button" class="primary" ${v.reason?'disabled':''}>この変数を目的変数に設定</button>
        </div>`);
      detail.insertAdjacentHTML('beforeend',split+reference(v)+'<small>件数や偏りの注意表示は学習用の目安です。</small>');
      const confirmTarget=()=>{
        state.targetScroll=list.scrollTop;
        const old=state.previous;
        const priorTarget=state.target??old?.name;
        if(priorTarget&&priorTarget!==v.rawName){
          state.evaluationSettings??={...window.PredictionSettings.defaults};
          state.evaluationSettings.holdout_split='stratified';
          state.evaluationSettings.cv_split='stratified';
          delete state.evaluationSettings.splitOverrideReason;
        }
        const restore=old?.name===v.rawName&&old.type===v.type&&PredictionFeatures.options(v).includes(old.task);
        state.featureLayout=restore?old.layout:state.layout;
        Object.assign(state,{target:v.rawName,type:v.type,task:restore?old.task:v.task,predictors:restore?old.predictors:null,
          detail:null,featureCache:restore?old.cache:null,featureScroll:restore?old.scroll:0,previous:null});
        moveCard(v,()=>render(panel,state,vars,context));
        panel.dispatchEvent(new CustomEvent('prediction-edit',{bubbles:true}));
      };
      detail.querySelector('.target-decision button').onclick=confirmTarget;
    }

    list.onclick=e=>{
      const card=e.target.closest('[data-column-index]');
      if(!card)return;
      const v=vars[card.dataset.columnIndex];
      state.candidate=v.rawName;
      highlight();
      inspect(v);
    };
    list.ondblclick=e=>{
      const card=e.target.closest('[data-column-index]');
      if(!card)return;
      const v=vars[card.dataset.columnIndex];
      if(v.reason)return;
      state.candidate=v.rawName;
      inspect(v);
      detail.querySelector('.target-decision button')?.click();
    };
    draw();
    list.scrollTop=state.targetScroll||0;
    inspect(find(state.candidate));
  }

  async function show(panel,item,data,revision,display,request){
    const state=item.prediction??={layout:'type'};
    if(state.revision!==revision){
      state.revision=revision;
      state.previous=null;
      state.profiles=null;
      state.featureCache=null;
    }
    const pending=state.profiles??=request('target_profiles',{dataset_id:data.dataset_id});
    try{
      const profiles=await pending;
      if(!panel.isConnected||pending!==state.profiles)return;
      render(panel,state,withLabels(data.variables.map((column,i)=>candidate(column,profiles[i],i,display)),display.descriptive),
        {request,data,transforms:item.transforms||[]});
    }catch(error){
      if(pending===state.profiles)state.profiles=null;
      if(!panel.isConnected)return;
      const center=panel.querySelector('.ds-center');
      center.textContent='候補を表示できません。'+error.message;
      const retry=document.createElement('button');
      retry.textContent='再試行';
      retry.onclick=()=>{retry.disabled=true;show(panel,item,data,revision,display,request);};
      center.append(retry);
    }
  }
  return {show};
})();
