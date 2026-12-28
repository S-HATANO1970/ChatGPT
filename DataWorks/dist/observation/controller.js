'use strict';

// 観察の視点はデータセットに保持し、分析メニューの mode から独立させる。
window.Observation=(()=>{
  const relations=window.DataStructure;
  let container, predictionObserver, currentDisplay;

  function updatePending(display){
    if(!relations?.updatePending(display))return false;
    currentDisplay=display;
    document.body.dataset.mode='stats';
    return true;
  }

  function close(){
    container?.querySelector('#prediction-panel')?.evaluation?.close();
    predictionObserver?.disconnect();
    predictionObserver=null;
    relations?.close();
    container?.replaceChildren();
    container=null;
    currentDisplay=null;
  }

  function showPrediction(panel,item,data,revision,request){
    panel.innerHTML=`<div class="ds-grid prediction-grid">
      <aside id="prediction-guide"><h3>予測課題</h3></aside>
      <div class="ds-divider" data-pane="left" tabindex="0" role="separator" aria-orientation="vertical" aria-controls="prediction-guide" aria-label="予測課題の幅"></div>
      <div class="ds-center">目的変数の候補を集計しています…</div>
      <div class="ds-divider" data-pane="right" tabindex="0" role="separator" aria-orientation="vertical" aria-controls="prediction-details" aria-label="詳細の幅"></div>
      <aside class="ds-detail" id="prediction-details"><h3>詳細</h3></aside>
    </div>`;
    item.predictionWidths??={left:250,right:360};
    predictionObserver=relations?.enableSplitters(panel.firstElementChild,item.predictionWidths);
    if(window.PredictionView&&relations)window.PredictionView.show(panel,item,data,revision,currentDisplay,request);
    else panel.querySelector('.ds-center').textContent='候補画面を読み込めませんでした。';
  }

  function show(root,item,data,revision,display,regressionMethod,request){
    container=root;
    currentDisplay=display;
    root.innerHTML=`<div class="ds-head">
      <h2>データの観察</h2>
      <div class="observation-switch" role="group" aria-label="観察の視点">
        <button type="button" data-viewpoint="dashboard" aria-controls="dashboard-panel">ダッシュボード</button>
        <button type="button" data-viewpoint="quality" aria-controls="dashboard-panel">データの品質</button>
        <button type="button" data-viewpoint="relations" aria-controls="relation-panel">関係を探る</button>
        <button type="button" data-viewpoint="prediction" aria-controls="prediction-panel">予測に備える</button>
      </div>
      <small class="viewpoint-help"></small><span></span>
      <button type="button" data-step="2">変数設定に戻る</button>
      <button type="button" class="primary" data-step="3">分析へ →</button>
    </div>
    <div class="df-panel" hidden></div>
    <section id="dashboard-panel" aria-label="集計と品質" hidden></section>
    <section id="relation-panel" aria-label="関係を探る" aria-live="polite" hidden></section>
    <section id="prediction-panel" aria-label="予測に備える" hidden></section>`;
    root.querySelector('.ds-head span').textContent=data.filename+' ・ '+data.rows+' 行';
    const buttons=root.querySelectorAll('[data-viewpoint]');
    const dashboard=root.querySelector('#dashboard-panel');
    const graph=root.querySelector('#relation-panel');
    const prediction=root.querySelector('#prediction-panel');
    const filters=root.querySelector('.df-panel');
    function refresh(){
      relations.close();
      graph.replaceChildren();
      delete dashboard.dataset.loading;
      activate(item.viewpoint);
    }
    const original=item,committed=data;
    function activate(view){
      original.viewpoint=view;
      const preview=(view==='dashboard'||view==='quality')&&original.pendingCleaning?.preview;
      const item=preview||original;
      item.viewpoint=view;
      const data=preview?{...committed,rows:preview.rows,variables:preview.names.map(name=>
        committed.variables.find(v=>v.name===name)??{name,type:'category',use:true,isIdentifier:false}
      )}:committed;
      root.querySelector('.ds-head span').textContent=data.filename+' ・ '+data.rows+' 行'+
        (preview?'（下書き）':original.pendingCleaning?'（確定済みデータ）':'');
      const preparing=view==='prediction';
      root.querySelector('.viewpoint-help').textContent=preparing
        ?'予測したい変数を選び、学習に使用するデータや評価方法を確認します。'
        :'変数どうしの関係を観察し、詳しく調べたい組み合わせを見つけます。';
      if(!preparing)prediction.evaluation?.stop();
      document.body.dataset.mode=preparing?'ml':'stats';
      for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.viewpoint===view));
      const summary=view==='dashboard'||view==='quality';
      dashboard.hidden=!summary;
      graph.hidden=view!=='relations';
      prediction.hidden=!preparing;
      filters.hidden=preparing;
      const full=item.structure?.revision===revision?item.structure:null;
      const subset=full?.scope?.subset;
      const target=subset?Object.assign(subset,{source:item.source,names:item.names,transforms:item.transforms}):item;
      const mount=()=>{
        const api=window.DashboardFilters.mount(filters,item.structure,currentDisplay,refresh,activate);
        if(api)window.DashboardGroups.mount(filters,original,currentDisplay,refresh,item.structure);
        return api;
      };
      if(preparing&&subset){
        filters.hidden=false;
        filters.textContent='「予測に備える」とここから開く分析は全件が対象です。抽出した行で分析する場合はダッシュボードに戻ってください。';
      }
      if(!preparing&&full&&(!summary||!target.structure))mount();
      if(subset&&!subset.indices.length&&!preparing){
        dashboard.hidden=false;graph.hidden=true;
        dashboard.textContent='抽出結果は 0 件です。';
        return;
      }
      if(summary){
        root.querySelector('.viewpoint-help').textContent=view==='quality'?'欠損や重複、外れ値の候補を確認します。':'注目する変数を選び、分布やグループの違いを比較します。';
        if(preview)root.querySelector('.viewpoint-help').textContent='クリーニングの下書きを表示中です。分析には確定済みデータを使います。';
        if(!relations||!window.Dashboard){dashboard.textContent='ダッシュボードを読み込めませんでした。';return;}
        if(relations.isPending()&&dashboard.dataset.loading)return;
        if(relations?.isPending())relations.close();
        dashboard.dataset.loading='yes';
        relations.show(dashboard,target,data,revision,currentDisplay,null,(panel,model,labels)=>{
          delete dashboard.dataset.loading;
          const api=mount();
          if(subset)model.dashboard=item.structure.dashboard;
          original.dashboardFilename=data.filename;
          window.Dashboard.show(panel,model,labels,item.viewpoint,activate,item.structure,api,original);
          item.structure.dashboard=model.dashboard;
        });
        return;
      }
      delete dashboard.dataset.loading;
      dashboard.replaceChildren();
      if(relations?.isPending())relations.close();
      if(preparing){
        // 完成した関係図はスクロール位置や詳細表示も含めて保持する。
        // 計算中の場合は非表示のボードで初期配置を計算しない。

        if(!prediction.hasChildNodes())showPrediction(prediction,item,data,revision,request);
      }else if(!graph.hasChildNodes()){
        if(relations)relations.show(graph,target,data,revision,currentDisplay,regressionMethod,(panel,model,labels,method)=>{
          if(!full)mount();
          relations.render(panel,model,labels,method);
        });
        else graph.textContent='関係図を読み込めませんでした。';
      }
    }
    for(const button of buttons)button.onclick=()=>activate(button.dataset.viewpoint);
    activate(item.viewpoint??'dashboard');
  }

  return {show,close,updatePending};
})();
