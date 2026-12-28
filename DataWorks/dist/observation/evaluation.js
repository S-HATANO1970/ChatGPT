'use strict';
window.ObservationEvaluation=(()=>{
  const {esc,fmt,percent}=window.DataStructure.variableUI;
  const {defaults}=window.PredictionSettings;

  function mount(center,guide,state,data,request){
    const settings=state.evaluationSettings??={...defaults};
    const area=document.createElement('div');
    area.className='split-area';
    center.querySelector('.feature-head').after(area);
    area.innerHTML=`<div class="ds-tools split-fields">
      <label>評価方法<select name="evaluation"><option value="holdout">学習・テスト分割</option>
      <option value="kfold">K分割交差検証</option><option value="repeated">反復K分割交差検証</option></select></label>
      <label>テスト %<input name="test_fraction" type="number" min="10" max="50" required></label>
      <label>分割数<input name="folds" type="number" min="2" max="10" required></label>
      <label>反復<input name="repeats" type="number" min="2" max="20" required></label>
      <label>シード<input name="seed" type="number" min="0" max="4294967295" required></label>
      <label><input name="stratified" type="checkbox">層化</label>
    </div><div class="plan-output"></div>`;
    const fields=area.firstElementChild,output=area.lastElementChild;
    center.querySelector('.target-settings').append(fields);
    const inputs=Object.fromEntries([...fields.querySelectorAll('[name]')].map(el=>[el.name,el]));
    const initialWarning=state.targetSummary?.levels?.length>1&&Math.min(...state.targetSummary.levels.map(([,n])=>n))<2
      ?'カテゴリの最少件数が2件未満です。層化分割は使わず、層化なしまたは通常のKFoldで分析します。':' ';
    for(const [key,el] of Object.entries(inputs)){
      if(key!=='stratified')el.value=key==='test_fraction'?Math.round(settings[key]*100):settings[key];
    }
    let timer,serial=0,queued=null,running=false,tiles=null,previous=null;
    const isCV=()=>settings.evaluation!=='holdout';
    const isClass=()=>state.task!=='regression';
    const splitKey=()=>isCV()?'cv_split':'holdout_split';
    function controls(){
      inputs.test_fraction.parentElement.hidden=isCV();
      inputs.folds.parentElement.hidden=!isCV();
      inputs.repeats.parentElement.hidden=settings.evaluation!=='repeated';
      inputs.stratified.parentElement.hidden=!isClass();
      inputs.stratified.checked=settings[splitKey()]!=='plain';
    }
    function resultView(plan){
      guide.querySelector('.split-model-warning')?.replaceChildren();
      const cls=isClass(),cv=isCV(),label=cv?'検証':'テスト';
      const parts=plan.parts;
      const section=guide.querySelector('.split-check');
      const metrics=cls?[['accuracy','正解率']]:[['rmse','RMSE'],['mae','MAE']];
      const summaries=metrics.map(([key,name])=>{
        const mean=parts.reduce((sum,p)=>sum+p[key],0)/parts.length;
        const sd=parts.length>1?Math.sqrt(parts.reduce((sum,p)=>sum+(p[key]-mean)**2,0)/(parts.length-1)):0;
        const format=x=>cls?percent(x,1):fmt(x);
        return name+' '+format(mean)+(cv?'（標準偏差 '+format(sd)+'）':'');
      });
      const counts=new Map();
      if(cls)plan.values.forEach((v,i)=>{
        if(plan.membership[0][i]>=0)counts.set(v,(counts.get(v)||0)+1);
      });
      const warnings=[...plan.warnings];
      if(cls&&parts.some(p=>p.valid<20))warnings.push('評価が20件未満の回では、正解が1件変わると正解率が5ポイントを超えて変動します。');
      if(cls&&Math.min(...counts.values())<10)warnings.push('最少クラスが10件未満です。分け方によって評価が変わりやすくなります。');
      if(cls&&Math.max(...counts.values())>=plan.n*.8)warnings.push('最多クラスが80%以上です。少数クラスの成績も確認しましょう。');
      const minimum=state.targetSummary?.levels?.length>1?Math.min(...state.targetSummary.levels.map(([,n])=>n)):Math.min(...counts.values());
      const critical=cls&&minimum<2;
      if(critical)warnings.unshift('最少カテゴリが'+minimum+'件しかありません。少数カテゴリの事例が学習側・テスト側に十分入らず、評価結果が大きく変動する問題があります。これは分析上の重要な注意点です。層化なし、または通常のKFoldを使っても、このデータ不足そのものは解消しません。');
      section.innerHTML=`${critical?'<div class="split-critical" role="alert"><strong>重要な注意　カテゴリ件数が不足しています</strong><p>最少カテゴリが'+minimum+'件です。少数カテゴリを予測できたかを判断するには事例が不足しています。結果を確認するときは、正解率だけでなくカテゴリ別の件数も必ず確認してください。</p></div>':''}
        <h4>確認済み　分割可能</h4>
        ${cls?`<p>${counts.size} クラス　最少 ${Math.min(...counts.values())} 件</p>`:''}
        ${warnings.length?`<details open><summary>要注意（${warnings.length}）</summary>${warnings.map(w=>'<p class="target-warning">'+esc(w)+'</p>').join('')}</details>`:''}
        <h4>分割に基づくベースライン</h4>
        ${cv?'各回の評価値の平均（'+parts.length+' 回）<br>':''}${summaries.join('<br>')}
        <p class="fold-score"></p><small>学習側のみで${cls?'最頻値（同数なら元の行順で最初の値）':'平均値と中央値'}を決め、${label}側で評価しています。</small>`;
      function showPart(i){
        const p=parts[i];
        section.querySelector('.fold-score').textContent=(cv?'反復'+p.repeat+'・第'+p.fold+'回　':'')+
          (cls?'最頻値「'+p.mode+'」　正解率 '+percent(p.accuracy,1)+'。1件で '+fmt(100/p.valid)+' ポイント変動。':
          '平均 '+fmt(p.mean)+' → RMSE '+fmt(p.rmse)+' ／ 中央値 '+fmt(p.median)+' → MAE '+fmt(p.mae));
      }
      tiles=window.ObservationTiles.mount(output,plan,{cls,cv,label,showPart,previous});
      previous=plan.membership[0];
    }
    async function drain(){
      if(running||!queued||!area.isConnected)return;
      const {id,payload}=queued;
      queued=null;running=true;
      try{
        const plan=await request('split_preview',payload);
        if(id===serial&&area.isConnected)resultView(plan);
      }catch(error){
        if(id===serial&&area.isConnected){
          const key=splitKey();
          if(isClass()&&settings[key]!=='plain'){
            // 少数クラスなどで層化できない場合は、選択状態を保ったまま
            // 通常分割へ切り替えて観察を続けられるようにする。
            settings[key]='plain';
            controls();
            const check=guide.querySelector('.split-check');
            check.innerHTML='<p class="target-warning">層化分割はカテゴリ件数の条件を満たさないため作成できません。選択した変数は維持し、層化なしで分割計画を確認します。</p>';
            refresh();
          }else{
            output.textContent='分割計画を表示できません。';
            const message=error.message||String(error);
            const expansion=/展開後の説明変数|ダミー変数化後|100万セル/.test(message);
            if(expansion){
              output.innerHTML='<div class="split-critical" role="alert"><strong>分割計画を表示できません</strong><p>選択した特徴量をダミー変数化した後の列数が上限を超えています。カテゴリ変数・順序尺度を含む特徴量を減らしてください。分割方法を変えても、この制限は解消しません。</p></div>';
              guide.querySelector('.split-check').textContent='';
              const warning=guide.querySelector('.split-model-warning');
              if(warning)warning.innerHTML='<strong>予測モデルを作成できません</strong><p>特徴量の展開後の列数が上限を超えているため、この設定では真っ当な予測モデルを作成できません。特徴量を減らしてから再計算してください。</p>';
            }else{
              output.textContent='分割計画を表示できません。';
              guide.querySelector('.split-check').innerHTML='<p class="target-warning">実行不可　'+esc(message)+'</p>';
            }
          }
        }
      }finally{running=false;drain();}
    }
    function refresh(){
      controls();
      const id=++serial;
      clearTimeout(timer);queued=null;
      tiles?.close();tiles=null;
      const check=guide.querySelector('.split-check');
      check.innerHTML=initialWarning.trim()?'<p class="target-warning">'+esc(initialWarning)+'</p>':'';
      if(!state.predictors.length){output.textContent='特徴量を選ぶと分割計画を表示します。';return;}
      if(Object.values(inputs).some(el=>!el.parentElement.hidden&&!el.validity.valid)){
        output.textContent='分割条件を指定範囲の整数で入力してください。';return;
      }
      output.textContent='分割計画を計算しています…';
      timer=setTimeout(()=>{
        const payload={...settings,dataset_id:data.dataset_id,target:state.target,predictors:state.predictors,
          method:isClass()?'classification':'regression'};
        queued={id,payload};drain();
      },180);
    }
    fields.oninput=fields.onchange=e=>{
      const el=e.target;
      const key=el.name==='stratified'?splitKey():el.name;
      const before=settings[key];
      if(el.name==='stratified')settings[splitKey()]=el.checked?'stratified':'plain';
      else if(el.validity.valid)settings[el.name]=el.name==='evaluation'?el.value:Number(el.value)/(el.name==='test_fraction'?100:1);
      if(before!==settings[key])area.dispatchEvent(new CustomEvent('prediction-edit',{bubbles:true}));
      if(e.type==='input'||before!==settings[key])refresh();
    };
    return {refresh,stop:()=>tiles?.stop(),close:()=>{serial++;clearTimeout(timer);queued=null;tiles?.close();}};
  }
  return {mount};
})();
