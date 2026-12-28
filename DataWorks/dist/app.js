(() => {
  'use strict';
  // 分析を追加するときの確認順（下の節番号で検索）
  //   01  labels / menus に手法 ID を登録。既存例は「群別分析」の group。
  //   07 → 08 → 15  config で初期値、renderAnalysisControls で入力欄と検証、change で変更処理を確認。
  //   09 → 10 → 11  runAnalysis の送信内容、conditionText の条件表示、resultVisuals の図表を確認。
  //   13  pythonExample / rExample と resultCode の依存パッケージを確認。
  //   予測に対応する場合は 12、「データの観察」から起動する場合は 15 の analyze-selection も確認。
  // 手法 ID は共通処理の対象一覧や除外条件にも現れる。既存の類似手法を ID で検索すると追いやすい。

  // ── 01  共通の表示処理と分析メニュー ──────────────────────────────

  const $ = id => document.getElementById(id);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // [登録] labels のキーが手法 ID。menus の配列順が画面上の表示順になる。
  const matrixLabels={pearson:'Pearson相関',spearman:'Spearman順位相関',polychoric:'ポリコリック相関（順序尺度のみ）',mixed:'混合相関（量的・順序尺度）'};
  const clusterLabels={kmeans:'K-means',medoids:'Gower距離＋K-medoids',hierarchical:'Gower距離＋階層型（群平均法）'};
  const glmFamilies = {gaussian:'正規（恒等リンク）',binomial:'二項（ロジットリンク）',poisson:'ポアソン（対数リンク）',gamma:'ガンマ（対数リンク）'};
  const labels = {glm:'一般化線形モデル（GLM）',sem:'共分散構造分析(SEM)',reliability:'信頼性分析',pca:'主成分分析(PCA)',cfa:'確認的因子分析(CFA)',efa:'探索的因子分析(EFA)',descriptive:'記述統計',correlation:'相関・偏相関',group:'群別分析',paired:'対応のある群の比較',cross:'クロス集計',ca:'コレスポンデンス分析',contingency:'対数線形・RC連関モデル',ols:'単回帰・重回帰',binary_logit:'二値ロジスティック回帰分析',multinomial_logit:'多項ロジスティック回帰分析',ordinal_logit:'順序ロジスティック回帰分析',regression:'回帰',classification:'分類',cluster:'クラスタリング'};
  const twoGroupTests=new Set(['t_test','brunner_munzel','mann_whitney']);
  const pairedLabels={wilcoxon:'Wilcoxon符号付順位検定',sign:'符号検定（2群）',friedman:'Friedman検定（3群以上）'};
  const groupTestLabels={jt:'Jonckheere–Terpstra検定（順序のある3群以上）',welch:'Welch ANOVA＋Games–Howell',t_test:'t検定（独立2群・Student／Welch）',brunner_munzel:'Brunner–Munzel（標準ノンパラメトリック・2群）',mann_whitney:'Mann–Whitney U（独立2群）',kruskal:'Kruskal–Wallis（独立3群以上）'};
  const mlEncodings={numeric:'元の数値',ordinal:'段階番号（0始まり）',onehot:'One-Hot',cumulative:'累積ダミー',rank:'順位変換（平均順位）'};
  const classTargets=vars=>[...vars.filter(v=>v.type==='category'),...vars.filter(v=>v.type==='ordinal'&&v.category_count>=2&&v.category_count<=20)];
  const canEvaluateOrder=(vars,target)=>vars.some(v=>v.name===target&&v.type==='category'&&v.can_ordinal);
  const modelLabels = {ordered_logit:'順序ロジスティック回帰',ordered_probit:'順序プロビット回帰',linear:'線形回帰',ridge:'リッジ回帰',knn:'k近傍回帰',logistic:'ロジスティック回帰',tree:'決定木',forest:'ランダムフォレスト',boosting:'勾配ブースティング決定木',svm:'SVM（RBF）'};
  const modelLabel=(config,key=config.model)=>
    (config.ordered&&!key.startsWith('ordered_')?'累積二値分類・':'')+modelLabels[key];
  const statsGroups = [
    ['基本統計・相関', ['descriptive','correlation']],
    ['群の比較', ['group','paired']],
    ['クロス集計・連関', ['cross','ca','contingency']],
    ['回帰分析', ['ols','binary_logit','multinomial_logit','ordinal_logit','glm']],
    ['多変量解析・尺度分析', ['cluster','pca','efa','cfa','sem','reliability']]
  ];
  const menus = {stats:statsGroups.flatMap(([,methods])=>methods),ml:['regression','classification','cluster','pca']};

  // ── 02  アプリの状態と Worker 通信 ──────────────────────────────

  const state = {step:0,mode:'stats',method:'descriptive',runtime:false,version:'',busy:false,
    data:null,draft:[],confirmed:false,revision:0,view:'result',history:[],selected:null,configs:{},notice:'',error:false,limits:{max_file_bytes:10*1024*1024,max_results:3}};
  const datasets=new Map();
  let activeDataset=null;
  const datasetKeys=['data','draft','confirmed','revision','view','history','selected','configs','mode','method','step'];
  let worker = null, nextId = 0;
  const pending = new Map();
  const categoryLabel = v => v.category_count === 2 ? '質的変数(2値)' : '質的変数';
  const isNumeric = v => v.type === 'numeric' || v.type === 'ordinal';
  const typeLabel = v => v.type === 'ordinal' ? '順序尺度' : v.type === 'numeric' ? '量的変数' : categoryLabel(v);
  const number = value => value === null ? '—' : typeof value === 'number' ? (value!==0&&Math.abs(value)<.00001?value.toExponential(4):value.toLocaleString('ja-JP',{maximumSignificantDigits:7})) : typeof value === 'boolean' ? (value ? 'はい':'いいえ') : String(value);

  function notify(text = '', error = false) {
    state.notice = text;state.error = error;
    $('message').hidden = !text;$('message').textContent = text;$('message').classList.toggle('error',error);
    $('message').setAttribute('role',error?'alert':'status');
    const status = $('runtime-progress');if(status) status.textContent = text;
  }
  function createWorker() {
    worker = new Worker('./worker.js?v=layout-2-' + Date.now(), {type:'module'});
    worker.onmessage = ({data}) => {
      if(data.type === 'progress'){notify(data.message);return;}
      const promise = pending.get(data.id);if(!promise)return;
      pending.delete(data.id);
      if(data.error){console.error(data.detail || data.error);promise.reject(new Error(data.error));}else promise.resolve(data.data);
    };
    worker.onerror = event => {
      const error = new Error(event.message || 'Python実行環境との接続が切れました。ページを再読み込みしてください。');
      for(const promise of pending.values())promise.reject(error);pending.clear();
      imported=null;worker.terminate();worker=null;state.runtime=false;
      datasets.clear();activeDataset=null;
      state.data=null;state.draft=[];state.confirmed=false;state.history=[];state.selected=null;state.configs={};state.step=0;
    };
  }
  function request(action,payload={}) {
    if(!worker)createWorker();
    const id = ++nextId;
    return new Promise((resolve,reject)=>{pending.set(id,{resolve,reject});worker.postMessage({id,action,payload},['load','open_project','save_project','open_model','predict_csv'].includes(action)?[payload.content]:[]);});
  }
  async function operation(action, description) {
    if(state.busy)return;
    state.busy=true;notify(description);render();
    try {await action();}
    catch(error){notify(error.message || String(error),true);}
    finally{state.busy=false;render();}
  }

  // ── 03  画面遷移・変数ラベル・全体の再描画 ──────────────────────────────

  function allowedStep(step) {
    return step===0 || step===1&&state.runtime || step===2&&!!state.data || (step===3||step===4)&&state.confirmed;
  }
  function navigate(step) {
    if(state.busy || !allowedStep(step))return;
    if(state.step===2&&step===3&&!state.confirmed){notify('変数設定を確定してから分析に進んでください。',true);return;}
    const item=datasets.get(activeDataset);
    if(state.step===4&&step===3&&item?.viewpoint==='prediction'&&item.lastSupervised){
      state.mode='ml';
      state.method=item.lastSupervised;
    }
    state.step=step;notify();render();
  }
  let display;
  function named(raw,formatted=display.name(raw)){
    return raw===formatted?escape(raw):'<span title="'+escape(raw)+'">'+escape(formatted)+'</span>';
  }
  const phrase=raw=>named(raw,display.text(raw));
  const modelNames=model=>[model.target,...model.features.map(f=>f.name)];
  if($('label-mode'))$('label-mode').onchange=()=>{
    const pending=$('label-value')?.value;
    render();
    if(pending!==undefined&&$('label-value'))$('label-value').value=pending;
  };
  function render() {
    const mode=$('label-mode');
    if(mode)mode.disabled=!!state.busy;
    const labelsMap=(imported||datasets.get(activeDataset))?.labels||new Map();
    display=window.VariableLabels?.display(labelsMap,mode?.value||'both')||{name:v=>v,text:v=>v,tooltip:v=>v,labels:labelsMap};
    document.body.dataset.mode=state.mode;
    document.body.dataset.page=imported?'model':['setup','csv','variables','analysis','structure'][state.step];
    syncDivider();
    // Keep the existing analysis step ID in dataset snapshots.
    const steps=[[0,'環境準備'],[1,'データ読込'],[2,'変数設定'],[4,'データの観察'],[3,'分析']];
    $('steps').innerHTML=steps.map(([id,name],i)=>`<button type="button" data-step="${id}" ${state.step===id?'aria-current="step"':''} ${!allowedStep(id)||state.busy?'disabled':''}>${i+1} ${name}</button>`).join('');
    const structure=state.step===4&&!imported;
    $('layout').hidden=structure;
    $('structure').hidden=!structure;
    const observationDataset=$('observation-dataset');
    observationDataset.hidden=!structure;
    if(structure)$('controls').querySelector('.dataset-picker')?.remove();
    observationDataset.innerHTML=structure?datasetControls():'';
    observationDataset.querySelectorAll('button').forEach(button=>{button.disabled ||= state.busy;});
    if(structure)display.descriptive=state.configs.descriptive;
    if(structure&&window.Observation?.updatePending?.(display))return;
    window.Observation?.close();
    if(structure){
      cleaningPreview(datasets.get(activeDataset));
      if(window.Observation)window.Observation.show($('structure'),datasets.get(activeDataset),state.data,state.revision,display,regressionMethod,request);
      else $('structure').textContent='データの観察を読み込めませんでした。上のメニューから分析に進めます。';
      return;
    }
    $('mode-tag').textContent=state.mode==='stats'?'統計処理':'機械学習';
    $('output-title').textContent=state.step===0?'はじめに':state.step===3?'結果ワークスペース':state.step===2?'データプレビュー':'データ確認';
    if(imported){
      document.body.dataset.mode='ml';
      $('steps').querySelectorAll('button').forEach(b=>b.disabled=true);
      $('output-title').textContent='取り込んだモデルの予測';
      $('controls').innerHTML='<button type="button" id="close-model">モデルを閉じて元の画面に戻る</button>'+batchForm(imported.config)+predictionForm()+modelPicker();
    }else{
      renderControls();
      if(state.step===1)$('controls').insertAdjacentHTML('beforeend',modelPicker());
    }
    renderOutput();
    if(!imported&&state.step===2)bindVariableSettings();
    if(state.busy){
      $('controls').querySelectorAll('button,input,select,summary').forEach(el=>{
        if(el.tagName==='SUMMARY')el.setAttribute('aria-disabled','true');else el.disabled=true;
      });
    }
    notify(state.notice,state.error);
  }
  // 変数の設定値・分析に使える変数・選択中の結果を取り出す。
  function variableSettings({name,type,use,isIdentifier=false}){return {name,type,use,isIdentifier};}
  function dashboardSubset(){
    const item=datasets.get(activeDataset);
    return item?.structure&&item.viewpoint!=='prediction'&&item.structure.revision===state.revision?item.structure.scope?.subset:null;
  }
  function scopeBanner(scope,editable=false){
    if(!scope)return '';
    return `<div class="df-notice">抽出対象 ${scope.indices.length.toLocaleString()} / ${scope.total.toLocaleString()} 件　${escape(scope.label)}
      ${editable?'<button type="button" data-step="4">条件を編集</button> <button type="button" data-clear-scope>全件に戻す</button>':''}</div>`;
  }
  function enabledVariables(){return state.data?.variables.filter(v=>v.use&&!v.isIdentifier)||[];}
  function selectedResult(){return state.history.find(entry=>entry.id===state.selected)||state.history.at(-1);}

  // ── 04  データセットの切り替え・ファイル入出力 ──────────────────────────────

  function saveDataset() {
    if(!activeDataset||!datasets.has(activeDataset))return;
    const snapshot=Object.fromEntries(datasetKeys.map(key=>[key,state[key]]));
    snapshot.step=state.step<2?(state.confirmed?3:2):state.step;
    datasets.get(activeDataset).snapshot=snapshot;
  }
  function markAvailableModels(ids) {
    if(!ids)return;
    const available=new Set(ids);
    const histories=new Set([state.history,...Array.from(datasets.values(),item=>item.snapshot?.history).filter(Boolean)]);
    for(const history of histories)for(const entry of history){
      const model=entry.result.prediction_model;
      if(model)entry.modelExpired=!available.has(model.id);
    }
  }
  function cleaningActions(){
    if(!datasets.get(activeDataset)?.pendingCleaning)return '';
    return '<span class="clean-pending">クリーニング未確定</span><button type="button" data-clean-commit class="primary">変更を確定</button><button type="button" data-clean-discard>下書きを破棄</button>';
  }
  function datasetControls() {
    if(!state.runtime||!datasets.size)return '';
    const max=state.limits.max_datasets??5;
    return `<section class="dataset-picker" aria-label="CSVの切り替え"><label class="field" for="dataset-select">使用するCSV（${datasets.size}件）<select id="dataset-select" ${state.busy?'disabled':''}>${Array.from(datasets,([id,item],i)=>`<option value="${escape(id)}" ${id===activeDataset?'selected':''}>${i+1}. ${escape(id===activeDataset?state.data.filename:item.snapshot.data.filename)}</option>`).join('')}</select></label><div class="actions">${state.step===1?'':`<button type="button" data-add-dataset ${datasets.size>=max?'disabled':''}>データを追加</button>`}${[2,4].includes(state.step)?'<button type="button" data-clean>データクリーニング</button>':''}${cleaningActions()}<button type="button" data-save-project ${state.busy?'disabled':''}>DataWorks形式で保存</button><button type="button" data-close-dataset>このデータを閉じる</button></div><p class="note">保存ファイルにはCSV・変数設定・クリーニング履歴が含まれます。分析条件・結果履歴は含まれません。保持は最大${max}件、合計20 MiB・100万セルです。</p></section>`;
  }
  function renderControls() {
    const previous=$('analysis-conditions');
    const menu=$('analysis-methods');
    const menuTop=menu?.scrollTop??0;
    const sameMethod=menu?.querySelector('[data-method][aria-pressed="true"]')?.dataset.method===state.method
      &&menu.querySelector('[data-mode][aria-pressed="true"]')?.dataset.mode===state.mode
      &&$('dataset-select')?.value===String(activeDataset);
    const conditionsTop=sameMethod?previous.scrollTop:0;
    renderAnalysisControls();
    const picker=datasetControls();
    if(picker)$('controls').insertAdjacentHTML('afterbegin',picker+'<hr>');
    if(state.step===3){
      const conditions=$('analysis-conditions');
      if(state.mode==='ml')conditions.insertAdjacentHTML('beforeend',modelPicker());
      if($('analysis-methods'))$('analysis-methods').scrollTop=menuTop;
      conditions.scrollTop=conditionsTop;
    }
  }
  // 実行環境の準備とデータセットの管理
  async function initialize(){
    if(location.protocol==='file:'){notify('start-app.cmdを実行し、表示されるローカルURLから開いてください。',true);return;}
    if(state.runtime){navigate(1);return;}
    await operation(async()=>{
      try{const data=await request('init');state.runtime=true;state.version=data.version;if(data.limits)state.limits=data.limits;state.step=1;notify('Python環境の準備ができました。CSVを選択してください。');}
      catch(error){worker?.terminate();worker=null;for(const p of pending.values())p.reject(error);pending.clear();throw error;}
    },'Python環境を準備しています…');
  }
  async function switchDataset(id) {
    if(state.busy||id===activeDataset||!datasets.has(id))return;
    const observing=state.step===4;
    await operation(async()=>{
      saveDataset();
      const d=await request('switch_dataset',{dataset_id:id});
      const snapshot=datasets.get(id).snapshot;
      Object.assign(state,snapshot);
      activeDataset=id;state.data=d;
      if(observing&&state.confirmed)state.step=4;
      markAvailableModels(d.available_model_ids);
      notify(`${d.filename} に切り替えました。`);
    },'CSVを切り替えています…');
  }
  async function closeDataset() {
    if(state.busy||!activeDataset)return;
    if(datasets.get(activeDataset).pendingCleaning&&!confirm('未確定の下書きがあります。保存せずにこのCSVを閉じますか？'))return;
    await operation(async()=>{
      saveDataset();
      const id=activeDataset,name=state.data.filename;
      const d=await request('close_dataset',{dataset_id:id});
      datasets.delete(id);
      if(d){
        activeDataset=d.dataset_id;
        Object.assign(state,datasets.get(activeDataset).snapshot);
        state.data=d;markAvailableModels(d.available_model_ids);
      }else{
        activeDataset=null;
        Object.assign(state,{data:null,draft:[],confirmed:false,revision:0,view:'result',history:[],selected:null,configs:{},step:1,mode:'stats',method:'descriptive'});
      }
      notify(`${name} を閉じました。`);
    },'CSVを閉じています…');
  }
  // プロジェクトの保存と CSV / .dworks の読み込み
  const isProject=file=>/\.dworks$/i.test(file.name);
  async function saveProject(){
    await operation(async()=>{
      const item=datasets.get(activeDataset);
      const metadata={variables:state.draft.map(variableSettings),confirmed:state.confirmed,
        labels:Object.fromEntries(item.labels),transforms:item.transforms.map(({name,method,target})=>({name,method,target}))};
      if(item.dashboardLayout)metadata.dashboardLayout=item.dashboardLayout;
      if(item.cleaning)metadata.cleaning=item.cleaning;
      if(item.pendingCleaning)metadata.pendingCleaning=item.pendingCleaning.log;
      if(item.savedGroups?.length)metadata.dashboardGroups=item.savedGroups;
      const ca=state.configs.ca;
      if(ca?.target&&ca.predictors.length)metadata.ca={row:ca.predictors[0],col:ca.target,x:ca.caX,y:ca.caY,mode:ca.caMode,active:state.method==='ca'};
      const bytes=await request('save_project',{content:item.source.slice(0),metadata});
      download(bytes,'application/octet-stream',state.data.filename.replace(/\.csv$/i,'')+'.dworks');
      notify('DataWorksファイルのダウンロードを開始しました。');
    },'データと変数設定を保存しています…');
  }
  async function loadFiles(files) {
    if(state.busy||!files.length)return;
    const max=state.limits.max_datasets??5;
    if(datasets.size+files.length>max){notify(`保持できるCSVは${max}件までです。不要なデータを閉じてください。`,true);return;}
    if(files.some(file=>!isProject(file)&&file.size>state.limits.max_file_bytes)){notify('CSVファイルは1件10 MiB以下にしてください。',true);return;}
    if(Array.from(datasets.values(),item=>item.size).reduce((a,b)=>a+b,0)+files.filter(file=>!isProject(file)).reduce((n,file)=>n+file.size,0)>(state.limits.max_total_file_bytes??20*1024*1024)){notify('保持するCSVの合計は20 MiB以下にしてください。不要なデータを閉じてください。',true);return;}
    for(const file of files)if(!await loadFile(file))break;
  }
  async function loadFile(file){
    let loaded=false;
    const project=isProject(file);
    if(project&&file.size>33*1024*1024){notify('DataWorksファイルは33 MiB以下にしてください。',true);return false;}
    await operation(async()=>{
      const bytes=await file.arrayBuffer();
      const saved=project?await request('open_project',{content:bytes}):null;
      const source=saved?.source??bytes.slice(0);
      const d=saved?.data??await request('load',{filename:file.name,content:bytes});
      saveDataset();
      state.data=d;state.draft=structuredClone(d.variables);state.confirmed=false;state.history=[];state.selected=null;state.configs={};state.revision=0;state.step=2;state.view='result';state.mode='stats';state.method='descriptive';
      // Only initialize the editable draft. Preserve the original schema until confirmation.
      let defaultFailed=false;
      try{if(!saved)window.DataWorksCSV?.applyDefaults(source,state.draft,d.rows);}
      catch{defaultFailed=true;}
      activeDataset=d.dataset_id??('dataset-'+nextId);
      const item={size:project?source.byteLength:file.size,snapshot:null,source,names:saved?.names??d.variables.map(v=>v.name),
        transforms:saved?.transforms??[],labels:new Map()};
      datasets.set(activeDataset,item);
      await window.VariableLabels?.restore(item,d.filename,project);
      if(saved){
        item.labels=new Map(Object.entries(saved.metadata.labels));
        item.cleaning=saved.metadata.cleaning;
        if(saved.metadata.pendingCleaning)item.pendingCleaning={log:saved.metadata.pendingCleaning};
        state.draft.forEach((v,i)=>Object.assign(v,saved.metadata.variables[i]));
        state.confirmed=saved.metadata.confirmed;
        state.revision=state.confirmed?1:0;
        item.dashboardLayout=window.DashboardLayout?.restore(saved.metadata.dashboardLayout);
        item.savedGroups=window.DashboardGroups?.restore(saved.metadata.dashboardGroups)??[];
        const ca=saved.metadata.ca;
        if(ca&&[ca.row,ca.col].every(n=>state.draft.some(v=>v.name===n))&&ca.row!==ca.col){
          const previous=state.method;
          state.method='ca';
          const c=config();
          Object.assign(c,{target:ca.col,predictors:[ca.row]});
          if(Number.isInteger(ca.x)&&Number.isInteger(ca.y)&&ca.x!==ca.y){c.caX=ca.x;c.caY=ca.y;}
          if(['both','row','col'].includes(ca.mode))c.caMode=ca.mode;
          if(!ca.active)state.method=previous;
        }
      }
      saveDataset();
      markAvailableModels(d.available_model_ids);
      loaded=true;
      if(saved)notify(file.name+' を復元しました。'+(item.pendingCleaning?'クリーニングの下書きがあります。分析には確定済みのデータを使います。':state.confirmed?'そのまま分析に進めます。':'変数設定は未確定です。'));
      else if(defaultFailed)notify('順序尺度を自動判定できませんでした。変数の型を確認してください。',true);
      else notify(`${file.name} を読み込みました。変数の型と使用対象を確認してください。`);
    },'データを読み込んでいます…');
    return loaded;
  }

  // ── 05  変数設定・変換・確定 ──────────────────────────────

  function cleaningPreview(item){
    const pending=item.pendingCleaning;
    if(!pending)return null;
    if(!pending.preview){
      const {rows,names}=Cleaning.replay(pending.log);
      const source=new TextEncoder().encode(Cleaning.csv([names,...rows])).buffer;
      pending.preview={source,names,transforms:[],rows:rows.length};
    }
    return pending.preview;
  }
  async function commitCleaning(item,id,csv,log,names){
    const bytes=new TextEncoder().encode(csv);
    const data=await request('clean_csv',{dataset_id:id,csv});
    const old=new Map(state.draft.map(v=>[v.name,v]));
    const draft=structuredClone(data.variables);
    for(const v of draft){
      const prev=old.get(v.name);
      if(!prev){v.isIdentifier=false;continue;}
      v.use=prev.use;v.isIdentifier=prev.isIdentifier;
      if(prev.type==='category'&&state.data.variables.find(x=>x.name===v.name)?.type==='numeric')v.type='category';
      if(prev.type==='ordinal'&&v.can_ordinal)v.type='ordinal';
    }
    Object.assign(item,{cleaning:log,pendingCleaning:null,source:bytes.buffer,size:bytes.byteLength,names,transforms:[],structure:null,panel:null});
    for(const key of item.labels.keys())if(!names.includes(key))item.labels.delete(key);
    Object.assign(state,{data,draft,step:2,confirmed:false,history:[],selected:null,configs:{},view:'result',revision:state.revision+1});
    markAvailableModels(data.available_model_ids);
    saveDataset();
    notify('変更を反映しました。変数の型・識別用の設定を確認して確定してください。');
    window.Observation?.close();
  }
  async function openCleaning(column,hint){
    const item=datasets.get(activeDataset),id=activeDataset;
    // 品質画面で使用した型変換済みの値と元の行位置を、再描画前に保持する。
    const model=(item.pendingCleaning?.preview??item).structure;
    const duplicateScope=hint==='duplicates'?{columns:model.vars,indices:model.scope?.subset?.indices}:null;
    if(duplicateScope)column=model.vars[0].name;
    // ダッシュボードでは識別用・未使用列が省かれるため、元の列名で照合する。
    const layout=item.dashboardLayout;
    const focus=column??(item.viewpoint==='dashboard'?layout?.boards[layout.active]?.focus:null);
    const target=state.step===2?state.draft[variablePanel().index]?.name:focus;
    const names=cleaningPreview(item)?.names??state.draft.map(v=>v.name);
    const index=Math.max(0,names.indexOf(target));
    await operation(async()=>{
      const source=item.pendingCleaning?null:await request('export_dataset');
      const history=structuredClone(item.pendingCleaning?.log??item.cleaning);
      if(!item.pendingCleaning&&history&&item.transforms.length){
        const now=Cleaning.parse(source),prior=Cleaning.replay(history);
        now.names.forEach((name,pos)=>{
          if(!prior.names.includes(name))Cleaning.push(history,{title:'変換列 '+name,name,pos,add:now.rows.map(r=>r[pos]),count:now.rows.length});
        });
      }
      const prioritize=state.step===4&&names[index]===focus;
      Cleaning.open({source,history,index,prioritize,vars:state.draft,download,
        pending:!!item.pendingCleaning,dashboard:state.confirmed,hint,duplicateScope,
        quality:state.step===4&&item.viewpoint==='quality',
        hold(log){
          item.pendingCleaning={log};
          if(state.confirmed){if(state.step!==4||item.viewpoint!=='quality')item.viewpoint='dashboard';state.step=4;}
          window.Observation?.close();
          notify('適用済みの処理を下書きに保持しました。');
          render();
        },
        async commit(csv,log,names){
          await commitCleaning(item,id,csv,log,names);
          render();
      }});
      notify();
    },'クリーニングの準備中…');
  }
  function variablePanel(){
    const item=datasets.get(activeDataset);
    return item.panel??={index:0,query:'',scroll:0};
  }
  function renderVariableSettings(disabled){
    const panel=variablePanel(),vars=state.draft;
    const ids=vars.filter(v=>v.isIdentifier).length;
    const used=vars.filter(v=>v.use&&!v.isIdentifier).length;
    $('controls').innerHTML=`<form id="variable-form">
      <section class="var-list" aria-label="変数一覧">
        <h3>変数一覧 <small id="var-count"></small></h3>
        <div class="label-tools">
          <button type="button" id="label-bulk">変数ラベル一括登録</button>
          <button type="button" id="label-export" ${display.labels.size?'':'disabled'}>ラベルCSV保存</button>
          <button type="button" id="label-persist" title="同じブラウザで同名・同内容のCSVを開いたときに復元します">ラベルをブラウザに保存</button>
          <small>同じ名前・内容のCSVで復元します。変更後は再保存してください。</small>
        </div>
        <input id="var-search" type="search" placeholder="変数名・ラベルで検索" aria-label="変数名・ラベルで検索" value="${escape(panel.query)}">
        <small>チェックで使用を指定し、変数名で詳細を表示</small>
        <div id="var-rows">${vars.map((v,i)=>`<div class="variable var-row">
          <input type="checkbox" aria-label="${escape(display.tooltip(v.name))}を使用" data-use="${i}" ${v.use?'checked':''}>
          <button type="button" data-column="${i}"><span title="${escape(display.tooltip(v.name))}">${escape(display.name(v.name))}</span>
          ${v.isIdentifier?'<b>ID</b>':''}${scaleBadge(v)}${v.autoOrdinal&&!v.isIdentifier?'<small>順序を確認</small>':''}</button>
        </div>`).join('')}<p id="var-empty" hidden>一致する変数がありません。</p></div>
      </section>
      <section class="var-inspector" aria-label="選択した変数の詳細">
        <h3 id="var-title"></h3>
        <label class="field">変数ラベル<textarea id="label-value" rows="2" placeholder="任意"></textarea></label>
        <div class="label-tools"><button type="button" id="label-set">登録・更新</button><button type="button" id="label-delete">削除</button></div>
        ${vars.map((v,i)=>`<div data-editor="${i}" hidden>${variableEditor(v,i,disabled)}
          <p class="note">例　${escape(v.examples.join('、')||'—')} ／ 欠損 ${v.missing}件</p></div>`).join('')}
        <div id="var-summary"></div>
        <details><summary>型の判定と変換について</summary>
          <p class="note">欠損を除く値がすべて整数で最大値が7以下なら順序尺度、0と1の2値だけなら質的変数が初期値です。順序尺度の分析には元の数値を使います。識別用（ID）は分析候補から除外します。</p>
          <p class="note">変換すると元の列の直後に新しい列を追加します。標準化は標本標準偏差（n−1）を使用します。対数変換には欠損を除く全値が正の有限数であることが必要です。</p></details>
      </section>
      <div class="var-footer"><span>全 ${vars.length} 変数　<strong>分析に使用 ${used}</strong>　識別用（ID） ${ids}</span>
        <button class="primary" type="submit">設定を確定してデータの観察へ</button>
        <button type="submit" id="direct-analysis">設定を確定して分析へ</button></div>
    </form>`;
  }
  function bindVariableSettings(){
    const item=datasets.get(activeDataset),panel=variablePanel();
    const names=state.draft.map(v=>v.name);
    const refresh=message=>{notify(message);render();};
    $('label-bulk').onclick=()=>window.VariableLabels.bulk(item,names,n=>refresh(n+'件の変数ラベルを適用しました。'));
    $('label-export').onclick=()=>download(window.VariableLabels.csv(item.labels),'text/csv;charset=utf-8','変数ラベル.csv');
    $('label-persist').onclick=()=>{
      try{window.VariableLabels.persist(item);notify('このブラウザにラベルを保存しました。同名・同内容のCSVで復元します。');}
      catch(e){notify(e.message,true);}
    };
    $('label-set').onclick=()=>{
      const value=$('label-value').value.trim();
      if(!value){notify('変数ラベルを入力してください。',true);return;}
      item.labels.set(names[panel.index],value);refresh('変数ラベルを登録しました。');
    };
    $('label-delete').onclick=()=>{item.labels.delete(names[panel.index]);refresh('変数ラベルを削除しました。');};
    const rows=$('var-rows'),search=$('var-search'),buttons=Array.from(rows.querySelectorAll('button'));
    const editors=$('variable-form').querySelectorAll('[data-editor]');
    const [preview,overview]=$('output').querySelectorAll('table');
    function selectColumn(index){
      panel.index=index;
      const v=state.draft[index];
      buttons.forEach((b,i)=>{
        b.setAttribute('aria-pressed',i===index);
        editors[i].hidden=i!==index;
      });
      $('var-title').textContent=display.name(v.name);
      $('var-title').title=v.name;
      $('label-value').value=item.labels.get(v.name)||'';
      $('label-delete').disabled=!item.labels.has(v.name);
      $('var-title').parentElement.scrollTop=0;
      const summary=$('var-summary');
      summary.replaceChildren();
      if(window.DataWorksCSV&&window.StructureMetrics){
        try{
          if(panel.version!==item.transforms.length){
            panel.columns=DataWorksCSV.workingColumns({...item,rows:state.data.rows});
            panel.version=item.transforms.length;
          }
          const raw=panel.columns.get(v.name);
          if(v.type==='numeric'&&raw.some(x=>x!==null&&!Number.isFinite(+x))){
            summary.textContent='数値に変換できない値があります。変数の型を確認してください。';
          }else{
            showVariableStats(summary,DataWorksCSV.describe(panel.columns,v));
          }
        }catch(error){
          summary.textContent='全行の統計量を表示できません。';
          console.warn(error);
        }
      }
      for(const tr of preview.rows){
        tr.querySelector('.var-active')?.classList.remove('var-active');
        tr.cells[index]?.classList.add('var-active');
      }
      overview.querySelector('.var-active')?.classList.remove('var-active');
      const selected=overview.tBodies[0]?.rows[index];
      selected?.classList.add('var-active');
      const head=preview.rows[0].cells[index],wrap=preview.parentElement;
      wrap.scrollLeft=head.offsetLeft-(wrap.clientWidth-head.offsetWidth)/2;
      if(selected)overview.parentElement.scrollTop=selected.offsetTop-overview.parentElement.clientHeight/2;
    }
    function filter(){
      panel.query=search.value;
      const query=panel.query.trim().toLowerCase();
      let count=0;
      buttons.forEach((b,i)=>{
        const match=names[i].toLowerCase().includes(query)||!!item.labels.get(names[i])?.toLowerCase().includes(query);
        b.parentElement.hidden=!match;
        if(match)count++;
      });
      $('var-count').textContent=count+' / '+buttons.length;
      $('var-empty').hidden=count>0;
    }
    search.oninput=()=>{filter();rows.scrollTop=0;};
    search.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing){
        e.preventDefault();
        buttons.find(b=>!b.parentElement.hidden)?.click();
      }
    };
    buttons.forEach((b,i)=>b.onclick=()=>selectColumn(i));
    rows.onscroll=()=>{if(rows.isConnected)panel.scroll=rows.scrollTop;};
    filter();rows.scrollTop=panel.scroll;
    if(panel.reveal){
      const row=buttons[panel.index].parentElement;
      rows.scrollTop=row.offsetTop-rows.clientHeight/2;
      panel.reveal=false;
    }
    selectColumn(panel.index);
  }
  // 変数ごとの統計と編集画面
  function showVariableStats(root,{summary:s}){
    root.innerHTML=`<h4>基本統計量</h4><p>有効 ${s.n.toLocaleString()} 件　欠損 ${s.missing.toLocaleString()} 件</p>`;
    if(!s.n)return;
    if(!s.levels){
      const stats=[['平均値',s.mean],['標準偏差',s.sd],['最小値',s.min],['第1四分位数',s.q1],['中央値',s.median],['第3四分位数',s.q3],['最大値',s.max]];
      root.insertAdjacentHTML('beforeend',table(['項目','値'],stats.map(([k,x])=>[k,x??null])));
      return;
    }
    root.insertAdjacentHTML('beforeend','<p class="note">全 '+s.levels.length+' 水準 ・ 有効件数に対する割合</p><div class="var-levels"></div><button type="button">続きを表示</button>');
    const more=root.querySelector('button');
    let start=0;
    function append(){
      const part=s.levels.slice(start,start+50);
      root.querySelector('.var-levels').insertAdjacentHTML('beforeend',part.map(([key,n])=>{
        const pct=n/s.n*100;
        return `<div><span title="${escape(key)}">${escape(key)}</span><i><b style="width:${pct}%"></b></i><span>${n}</span><strong>${pct.toFixed(1)}%</strong></div>`;
      }).join(''));
      start+=part.length;more.hidden=start===s.levels.length;
    }
    more.onclick=append;append();
  }
  function variableEditor(v,i,disabled){
    return `<label class="field">変数の型<select data-type="${i}" aria-label="${escape(v.name)}の型"><option value="numeric" ${v.type==='numeric'?'selected':''}>量的変数</option>${v.can_ordinal?`<option value="ordinal" ${v.type==='ordinal'?'selected':''}>順序尺度</option>`:''}<option value="category" ${v.type==='category'?'selected':''}>${categoryLabel(v)}</option></select></label>
        ${v.autoOrdinal&&!v.isIdentifier?'<p class="note">整数コードから順序尺度と仮定しました。順序に意味がありますか？ 性別や地域など、番号が区別だけを表す場合は「質的変数」に変更してください。</p>':''}
        <div class="variable-line identifier-line"><label><input type="checkbox" data-identifier="${i}" aria-label="${escape(v.name)}を識別用に指定" ${v.isIdentifier?'checked':''}>識別用（ID）</label><small>ユニーク数 ${v.category_count??'—'}</small></div>
        ${v.type==='numeric'?`<div class="variable-line transform-line">
          <select data-conversion="${i}" aria-label="${escape(v.name)}の変換方法" ${disabled}>
            ${[['z','標準化'],['ln','自然対数'],['log10','常用対数']].filter(([key])=>key==='z'||v.can_log).map(([key,label])=>`<option value="${key}" ${v.conversion===key?'selected':''}>${label} (_${key})</option>`).join('')}
          </select>
          <button type="button" data-transform="${i}" ${disabled}>変換</button>
        </div>`:''}`;
  }
  async function transformVariable(index){
    if(datasets.get(activeDataset).pendingCleaning){notify('変換列を追加する前にクリーニングの下書きを確定または破棄してください。',true);return;}
    const {name,conversion:method='z'}=state.draft[index];
    await operation(async()=>{
      const data=await request('transform',{name,method});
      const added=data.variables[index+1];
      const item=datasets.get(activeDataset);
      item.transforms.push({name,method,target:added.name});
      window.VariableLabels?.reconcile(item,data.variables,data.renames);
      const restored=item.derivedLabels?.find(([key,,parent,op])=>key===added.name&&parent===name&&op===method);
      if(restored)item.labels.set(added.name,restored[1]);
      state.data=data;
      state.draft.splice(index+1,0,structuredClone(added));
      Object.assign(variablePanel(),{index:index+1,query:'',reveal:true});
      state.confirmed=false;
      state.revision++;
      notify(`「${added.name}」を追加しました。欠損 ${added.missing}件。`);
    },'変数を変換しています…');
  }
  async function confirmVariables(direct=false){
    await operation(async()=>{
      const schema=state.draft.map(variableSettings);
      const identifiersChanged=schema.some((v,i)=>v.isIdentifier!==Boolean(state.data.variables[i].isIdentifier));
      const d=await request('configure',{schema});
      window.VariableLabels?.reconcile(datasets.get(activeDataset),d.variables,d.renames);
      const changed=JSON.stringify(schema)!==JSON.stringify(state.data.variables.map(variableSettings));
      state.data=d;state.draft=structuredClone(d.variables);state.confirmed=true;if(changed||state.revision===0)state.revision++;

      const enabled=enabledVariables();
      window.PredictionSettings?.revalidate(datasets.get(activeDataset),state.configs,enabled,{
        regression:enabled.filter(isNumeric),classification:classTargets(enabled)
      });
      const allowed=new Set(enabled.map(v=>v.name));
      for(const c of Object.values(state.configs)){
        if(identifiersChanged)delete c.show_identifiers;
        if(!allowed.has(c.target))c.target='';
        c.predictors=c.predictors.filter(n=>allowed.has(n));
        c.controls=c.controls.filter(n=>allowed.has(n));
      }
      state.step=direct||!window.Observation?3:4;
      notify(state.step===3?'変数設定を確定しました。分析方法と対象を選択してください。':'');
    },'変数設定を確認しています…');
  }

  // ── 06  分析条件で共用する入力欄と評価方法 ──────────────────────────────

  function scaleBadge(v){
    return v ? `<small class="variable-type-badge" data-scale="${v.type}">${typeLabel(v)}</small>` : '';
  }
  function field(label,key,options,value,labelVariable) {
    const variables=['target','group','layer','paired_second','focal'].includes(key)
      ? new Map(enabledVariables().map(v=>[v.name,v])) : null;
    if(/^(ml|ordinal)_mode_/.test(key))labelVariable=enabledVariables().find(v=>v.name===label);
    const title=labelVariable ? named(labelVariable.name)+' '+scaleBadge(labelVariable) : escape(label);
    const items=options.map(o=>{
      const [v,t,disabled]=Array.isArray(o)?o:[o,o];
      const variable=v&&variables?.get(v);
      const tooltip=variable&&display.labels.has(v)?'title="'+escape(v)+'" ':'';
      const content=variable ? escape(display.name(v))+' '+scaleBadge(variable) : escape(t);
      return `<option ${tooltip}value="${escape(v)}" ${String(v)===String(value)?'selected':''} ${disabled?'disabled':''}>${content}</option>`;
    }).join('');
    const picker=variables?'<button type="button"><selectedcontent></selectedcontent></button>':'';
    return `<label class="field">${title}<select name="${key}"${variables?' class="variable-picker"':''}>${picker}${items}</select></label>`;
  }
  function numericField(label,key,value,min,max,step=1){return `<label class="field">${escape(label)}<input name="${key}" type="number" value="${escape(value)}" min="${min}" max="${max}" step="${step}"></label>`;}
  const evaluationLabels={holdout:'ホールドアウト法',kfold:'K分割交差検証',repeated:'反復K分割交差検証'};
  const isCV=c=>['kfold','repeated'].includes(c.evaluation);
  function cvLabel(c){
    return (c.evaluation==='repeated'?'反復':'')+(c.method==='classification'?(c.cv_split==='plain'?'通常のKFold・':'層化'):'')+
      c.folds+'分割交差検証'+(c.evaluation==='repeated'?'（'+c.repeats+'反復）':'');
  }

  // ── 07  手法別の入力補助と分析条件の初期化 ──────────────────────────────

  function efaLimit(p) {
    let limit=0;
    for(let k=1;k<p&&(p-k)**2>=p+k;k++)limit=k;
    return limit;
  }
  function predictorOption(variable, c, method) {
    const {name,type}=variable;
    const checked=c.predictors.includes(name);
    const disabled=method!=='cluster'&&name===c.target;
    const checkbox=`<input type="checkbox" name="predictor" value="${escape(name)}" ${checked?'checked':''} ${disabled?'disabled':''}>`;
    const badge=scaleBadge(variable);
    if(!['ols','regression','classification'].includes(method)||type!=='numeric'){
      return `<label class="check">${checkbox}<span>${named(name)}</span>${badge}</label>`;
    }
    const degree=Object.hasOwn(c.degrees??{},name)?c.degrees[name]:1;
    return `<div class="check polynomial-option"><label class="polynomial-variable">${checkbox}<span>${named(name)}</span></label><input type="range" min="1" max="5" step="1" value="${degree}" data-degree="${escape(name)}" aria-label="${escape(name)}の多項式の次数" ${checked&&!disabled?'':'disabled'}><output>${degree}次</output>${badge}</div>`;
  }

  // 分割表モデルの候補・組み合わせの調整・入力欄
  const twoWayModels={independence:'独立モデル',linear_by_linear:'線形×線形連関モデル',rc1:'RC(1)',rc2:'RC(2)',saturated:'飽和モデル'};
  const threeWayModels={'[A][B][C]':'完全独立','[AB][C]':'同時独立（C）','[AC][B]':'同時独立（B）','[BC][A]':'同時独立（A）',
    '[AC][BC]':'Cを固定してAとBが独立','[AB][AC]':'Aを固定してBとCが独立','[AB][BC]':'Bを固定してAとCが独立',
    '[AB][AC][BC]':'均一連関','[ABC]':'飽和モデル'};
  function contingencyOptions(c,vars){
    const pair=[c.target,c.predictors[0]].map(n=>vars.find(v=>v.name===n));
    const size=Math.min(...pair.map(v=>v?.category_count??0));
    const reasons=c.predictors.length===2?{}:{
      linear_by_linear:pair.every(v=>v?.type==='ordinal')?'':'行・列とも順序尺度が必要です',
      rc1:size>=3?'':'行・列とも3カテゴリ以上が必要です',
      rc2:size>=4?'':'行・列とも4カテゴリ以上が必要です'};
    return Object.entries(c.predictors.length===2?threeWayModels:twoWayModels)
      .map(([k,v])=>[k,c.predictors.length===2?v+' '+k:v,reasons[k]]);
  }
  function prepareContingency(c,candidates,vars){
    c.rc_max_iter??=2500;
    c.rc_starts??=8;
    if(!candidates.some(v=>v.name===c.predictors[1]))c.predictors=c.predictors.slice(0,1);
    const key=JSON.stringify([c.target,...c.predictors]);
    const options=contingencyOptions(c,vars);
    if(c.tableKey!==key){
      c.tableKey=key;
      c.models=c.predictors.length===2?['[A][B][C]','[AC][BC]','[AB][AC][BC]','[ABC]']:['independence','linear_by_linear','rc1','saturated'];
      Object.assign(c,{score_mode:'equal',row_scores:'',column_scores:'',graph_model:'',graph_page:1});
    }
    c.models=options.filter(([k,,reason])=>!reason&&c.models.includes(k)).map(([k])=>k);
    if(!c.models.includes(c.graph_model))c.graph_model='';
    if(!c.models.includes('linear_by_linear'))c.score_mode='equal';
    c.residual_adjustment??='none';
  }
  function contingencyFields(c,vars){
    const choices=vars.filter(v=>v.name!==c.target);
    let html=field('行の変数（A）','group',choices.map(v=>[v.name,v.name]),c.predictors[0]);
    html+=field('層の変数（C）','layer',[['','なし（2変数）'],...choices.filter(v=>v.name!==c.predictors[0]).map(v=>[v.name,v.name])],c.predictors[1]??'');
    const options=contingencyOptions(c,vars);
    html+='<fieldset class="predictors"><legend>比較するモデル</legend>'+options.map(([k,v,reason])=>
      '<label class="check"><input type="checkbox" name="fit_model" value="'+k+'" '+(c.models.includes(k)?'checked ':'')+(reason?'disabled':'')+'><span>'+v+(reason?'<br><small>'+reason+'</small>':'')+'</span></label>').join('')+'</fieldset>';
    if(c.models.includes('linear_by_linear')){
      html+=field('順序尺度の得点','score_mode',[['equal','等間隔（1, 2, …）'],['numeric','元の数値'],['custom','任意の得点']],c.score_mode);
      if(c.score_mode==='custom'){
        html+='<p class="note">カテゴリの昇順に、増加する得点をカンマ区切りで入力します。</p>';
        for(const [key,label] of [['row_scores','行'],['column_scores','列']])
          html+='<label class="field">'+label+'得点<input type="text" required name="'+key+'" value="'+escape(c[key])+'" placeholder="1, 2, 4, 7"></label>';
      }
    }
    if(c.models.some(k=>['independence','linear_by_linear'].includes(k)))
      html+=field('残差のp値（独立・線形×線形）','residual_adjustment',[['none','補正なし'],['holm','Holm法（各モデルの全セル）']],c.residual_adjustment);
    if(c.models.some(k=>k.startsWith('rc'))){
      html+='<details><summary>RC推定の詳細設定</summary>'+
        numericField('初期値の試行回数','rc_starts',c.rc_starts,1,20)+
        numericField('各試行の最大反復回数','rc_max_iter',c.rc_max_iter,1,10000)+
        '<p class="note">既定は8回・各2,500反復です。RC(2)ではRC(1)も推定して初期値に利用します。設定を増やすと処理時間が長くなります。</p></details>';
    }
    html+=field('グラフの表示','graph_model',[['','モデル比較・残差・RC得点'],...options.filter(([k])=>c.models.includes(k))],c.graph_model);
    if(c.predictors.length===2){
      const layers=vars.find(v=>v.name===c.predictors[1]).category_count;
      const pages=Math.ceil((c.graph_model?5*layers:1+layers*(1+c.models.length))/8);
      if(pages>1)html+=numericField('グラフのページ（最大'+pages+'）','graph_page',c.graph_page,1,pages);
    }
    return html+'<p class="note">各モデルの詳細グラフは「グラフの表示」で選べます。数値表は選択した全モデル分を出力します。</p>';
  }
  // [設定] 手法ごとに設定を保持し、利用可能な変数に合わせて選択値を調整する。
  const semKey=n=>'sem_'+encodeURIComponent(n);
  const semFactors=c=>Array.from(new Set(c.assignments.filter(Boolean)));
  const semNodes=c=>[...semFactors(c),...c.predictors.filter((n,i)=>!c.assignments[i])];
  const semLabel=([a,b,op,k])=>`${a} ${op==='~'?'→':'↔'} ${b}${k?' ['+k+']':''}`;
  function semConfig(c,vars){
    c.target='';
    c.paths??=[];c.bootstrap??=0;c.compare??=null;
    c.predictors=vars.filter(v=>isNumeric(v)&&c[semKey(v.name)]).map(v=>v.name);
    c.semOrdinal=vars.filter(v=>v.type==='ordinal'&&c.predictors.includes(v.name)).map(v=>v.name);
    c.estimator??='auto';
    if(c.semOrdinal.length&&c.estimator==='ml')c.estimator='auto';
    c.assignments=c.predictors.map(n=>c[semKey(n)]==='observed'?'':c[semKey(n)]);
    c.loadings=Object.fromEntries(c.predictors.flatMap((n,i)=>{
      const f=c.assignments[i],val=c['loading_'+semKey(n)];
      return f&&c.assignments.indexOf(f)!==i&&val?[[n,val]]:[];
    }));
    return c;
  }
  function semError(c){
    const factors=semFactors(c);
    if(c.predictors.length<2||c.predictors.length>20)return '量的変数・順序尺度を2〜20個指定してください。';
    if(factors.some(f=>c.predictors.includes(f)))return '因子名と同じ名前の観測変数があります。別の因子番号を選択してください。';
    if(factors.some(f=>c.assignments.filter(g=>g===f).length<3))return '各因子に3項目以上割り当ててください。';
    if(!c.paths.length&&!factors.length)return '構造パスまたは共分散を追加してください。';
    for(const [a,b,op] of c.paths){
      const nodes=op==='~'?semNodes(c):[...factors,...c.predictors];
      if(a===b||!nodes.includes(a)||!nodes.includes(b))return 'パスの起点と終点を確認してください。';
    }
    if(!Number.isInteger(c.seed)||c.seed<0||c.seed>4294967295)return '乱数シードを確認してください。';
    if(c.bootstrap!==0&&(!Number.isInteger(c.bootstrap)||c.bootstrap<100||c.bootstrap>5000))return '反復数は0または100〜5000で指定してください。';
    return '';
  }
  function semPreview(c){
    const factors=semFactors(c), names=[...semNodes(c),...c.predictors.filter((n,i)=>c.assignments[i])];
    if(!names.length)return '';
    const edges=[...c.paths,...c.assignments.flatMap((f,i)=>f?[[f,c.predictors[i],'=~','']]:[])];
    const y=n=>24+names.indexOf(n)*46;
    const lines=edges.map(([a,b,op,k])=>{
      if(!names.includes(a)||!names.includes(b)||a===b)return '';
      const cov=op==='~~',x=cov?62:218,off=(cov?-1:1)*Math.min(76,18+Math.abs(y(a)-y(b))*.22);
      return `<path d="M${x},${y(a)} C${x+off},${y(a)} ${x+off},${y(b)} ${x},${y(b)}" fill="none" stroke="${cov?'#b45309':'#2563eb'}" stroke-width="1.6" ${cov?'stroke-dasharray="4 2" marker-start="url(#semTip)"':''} marker-end="url(#semTip)"><title>${escape(semLabel([a,b,op==='=~'?'~':op,k]))}</title></path>`;
    }).join('');
    const nodes=names.map(n=>{
      const f=factors.includes(n),label=f?n:display.name(n);
      return `<g transform="translate(140 ${y(n)})"><title>${escape(label)}</title>${f?'<ellipse rx="75" ry="18" fill="#e1efff" stroke="#2563eb"/>':'<rect x="-75" y="-16" width="150" height="32" rx="4" fill="#f2faf8" stroke="#16834a"/>'}<text text-anchor="middle" y="4" font-size="12" fill="#18324b">${escape(label.length>11?label.slice(0,10)+'…':label)}</text></g>`;
    }).join('');
    return `<fieldset><legend>パス図のプレビュー</legend><svg viewBox="0 0 280 ${names.length*46+4}" style="width:100%;max-width:340px" role="img" aria-label="実線は回帰と因子負荷、破線は共分散"><defs><marker id="semTip" orient="auto-start-reverse" markerWidth="6" markerHeight="6" refX="5" refY="3"><path d="M0 0 L6 3 L0 6Z" fill="#334155"/></marker></defs>${lines}${nodes}</svg><p class="note">楕円は因子、破線は共分散</p></fieldset>`;
  }
  function semFields(c,vars){
    const factors=semFactors(c), nodes=semNodes(c);
    const options=[['','使用しない'],['observed','観測変数'],...Array.from({length:6},(_,i)=>['F'+(i+1),'因子 F'+(i+1)])];
    const constraint=(key,val)=>`<label class="field">制約<input name="${key}" value="${escape(val)}" placeholder="自由推定" maxlength="32"></label>`;
    const ordered=c.semOrdinal.length>0;
    const auto=ordered?'DWLS':'ML';
    let html=field('推定方法','estimator',[['auto','自動選択（'+auto+'）'],['ml','最尤法（ML）',ordered],['uls','非加重最小二乗法（ULS）'],['dwls','対角重み付き最小二乗法（DWLS）']],c.estimator);
    html+='<p class="note">'+(ordered?'順序尺度は2〜10段階。背後の連続変数の分散を1に固定します。量的変数とは混合相関を用います。':'自動選択では量的変数のみならML、順序尺度を含むとDWLSを使います。')+'</p>';
    if(ordered||['uls','dwls'].includes(c.estimator))html+='<p class="note">比較にはWald検定を使用します。ブートストラップは反復ごとに相関を再推定します。</p>';
    html+='<fieldset><legend>1　観測変数と測定モデル</legend><p class="note">パス解析では「観測変数」を選択。各因子の先頭項目の負荷量は1に固定します。</p>';
    for(const v of vars.filter(isNumeric)){
      const key=semKey(v.name),i=c.predictors.indexOf(v.name),f=c.assignments[i];
      html+=field(v.name,key,options,c[key]||'',v);
      if(f&&c.assignments.indexOf(f)!==i)html+=constraint('loading_'+key,c.loadings[v.name]);
    }
    html+='</fieldset><fieldset><legend>2　構造パスと共分散</legend><p class="note">未指定の共分散は0。↔ は内生変数・測定項目では残差間の共分散です。制約は空欄で自由、数値で固定、同じ英字ラベルで等値（非標準化）。</p>';
    c.paths.forEach(([a,b,op,k],i)=>{
      const list=[['','選択してください'],...(op==='~'?nodes:[...factors,...c.predictors]).map(n=>[n,factors.includes(n)?n:display.name(n)])];
      html+=`<fieldset><legend>関係 ${i+1}</legend>`+field('種類',`edge_${i}_2`,[['~','→ 回帰'],['~~','↔ 共分散']],op)+field('起点',`edge_${i}_0`,list,a)+field('終点',`edge_${i}_1`,list,b)+constraint(`edge_${i}_3`,k)+`<button type="button" data-sem="${i}">削除</button></fieldset>`;
    });
    html+=`<button type="button" data-sem="add" ${nodes.length<2&&c.predictors.length<2?'disabled':''}>＋ 関係を追加</button></fieldset>`;
    html+=semPreview(c);
    return html+field('比較モデルで除外する関係','semCompare',[['','比較なし'],...c.paths.flatMap((e,i)=>e[3]?[]:[[String(i),semLabel(e)]])],c.compare??'')+
      numericField('ブートストラップ回数（0で無効）','bootstrap',c.bootstrap,0,5000)+numericField('乱数シード','seed',c.seed,0,4294967295)+
      '<p class="note">反復は100〜5000回。回数が多いほど時間がかかります。</p>';
  }
  function semCode(p,language,ordinal=[]){
    const estimator=(!p.estimator||p.estimator==='auto'?(ordinal.length?'dwls':'ml'):p.estimator);
    if(language==='Python')return `import sys
sys.path.insert(0, "dist/python")
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.sem_analyzer import SEMAnalyzer
model = SEMAnalyzer(StatisticalDataset(data[items], x=items))
model.analyze(assignments=${pythonLiteral(p.assignments)}, paths=${pythonLiteral(p.paths)},
              ordinal=${pythonLiteral(ordinal)}, estimator=${pythonLiteral(estimator)},
              loadings=${pythonLiteral(p.loadings)}, bootstrap=${p.bootstrap}, seed=${p.seed}, compare=${pythonLiteral(p.compare)}).print_results()`;
    const id=n=>p.predictors.includes(n)?'x'+(p.predictors.indexOf(n)+1):n;
    const term=(n,k)=> (k?(Number.isFinite(Number(k))?Number(k):'lab_'+k)+'*':'')+id(n);
    const lines=semFactors(p).map(f=>f+' =~ '+p.predictors.filter((n,i)=>p.assignments[i]===f).map((n,i)=>term(n,i&&Object.hasOwn(p.loadings,n)?p.loadings[n]:i?'':1)).join(' + '));
    const syntax=skip=>rLiteral([...lines,...p.paths.flatMap(([a,b,op,k],i)=>i===skip?[]:[id(b)+' '+op+' '+term(a,k)]),...[...p.predictors,...semFactors(p)].filter(n=>!ordinal.includes(n)).map(n=>id(n)+' ~~ '+id(n))]);
    return `x <- data[items]
names(x) <- paste0("x", seq_along(items))
estimate <- function(lines) lavaan::sem(paste(lines, collapse="\\n"), data=x,
  estimator="${estimator.toUpperCase()}", ${ordinal.length?'ordered='+rLiteral(ordinal.map(id))+', parameterization="delta", ':''}
  fixed.x=FALSE, auto.cov.lv.x=FALSE, auto.cov.y=FALSE, auto.var=FALSE)
${estimator==='ml'?'':'# lavaanとの照合用。重み・標準誤差・適合度の補正方法がDataWorksと異なる場合があります。'}
fit <- estimate(${syntax(null)})
print(summary(fit, standardized=TRUE, fit.measures=TRUE, rsquare=TRUE))
# 行は終点、列は起点。全経路を合計し、直接効果を引いて間接効果を求める。
effects <- function(fit, std=FALSE) {
  nodes <- ${rLiteral(semNodes(p).map(id))}
  B <- matrix(0, length(nodes), length(nodes), dimnames=list(nodes,nodes))
  pe <- lavaan::parameterEstimates(fit, standardized=std)
  reg <- pe[pe$op=="~", , drop=FALSE]
  if(nrow(reg)) B[cbind(reg$lhs,reg$rhs)] <- if(std) reg$std.all else reg$est
  total <- solve(diag(nrow(B))-B)-diag(nrow(B))
  dimnames(total) <- dimnames(B)
  list(direct=B, indirect=total-B, total=total)
}
print(effects(fit))
print(effects(fit, TRUE))
lavaan::modindices(fit, sort.=TRUE, maximum.number=20)${p.compare===null?'':'\nreduced <- estimate('+syntax(p.compare)+')\n'+(estimator==='ml'?'lavaan::lavTestLRT(fit, reduced)':'print(lavaan::fitMeasures(reduced))\n# 除外した係数のWald検定は指定モデルのz値とp値を参照')}${p.bootstrap?'\nset.seed('+p.seed+')\nboot <- lavaan::bootstrapLavaan(fit, R='+p.bootstrap+', FUN=function(m) c(coef(m),unlist(effects(m))))\napply(boot, 2, quantile, c(.025,.975), na.rm=TRUE)':''}`;
  }
  const cfaKey=name=>'cfa_'+encodeURIComponent(name);
  function ensureConfig(method){
    return state.configs[method]??={target:'',predictors:[],controls:[],correlation_type:'pearson',group_test:'welch',dunn:true,difference_decimals:'',model:method==='classification'?'logistic':'linear',bins:'auto',test_fraction:.2,seed:42,scale:true,max_depth:'',n_estimators:100,max_features:'sqrt',learning_rate:.1,clusters:3,pca_boundary:true};
  }
  function syncAnalysis(){
    if(state.step!==3||!window.PredictionSettings?.supervised(state.method))return;
    const item=datasets.get(activeDataset),scope=dashboardSubset(),view=item?.viewpoint;
    PredictionSettings.fromAnalysis(item,state.method,config(),enabledVariables());
    if(scope)item.viewpoint=view;
  }
  function config() {
    const vars=enabledVariables(), numeric=vars.filter(isNumeric), category=vars.filter(v=>v.type==='category'||(['group','cross','ca','contingency'].includes(state.method)&&v.type==='ordinal'));
    const c=ensureConfig(state.method);
    if(state.method==='sem')return semConfig(c,vars);
    if(state.method==='cfa'){
      c.target='';
      c.correlated??=true;
      c.predictors=vars.filter(v=>isNumeric(v)&&c[cfaKey(v.name)]).map(v=>v.name);
      c.assignments=c.predictors.map(n=>c[cfaKey(n)]);
      return c;
    }
    c.interactions??=[];
    if(state.method==='glm')c.family??='gaussian';
    const targets=state.method==='glm'&&c.family==='binomial'?category.filter(v=>v.category_count===2):state.method==='descriptive'?vars:state.method==='multinomial_logit'?category.filter(v=>v.category_count>=3&&v.category_count<=20):state.method==='ordinal_logit'?vars.filter(v=>v.type==='ordinal'&&v.category_count>=3&&v.category_count<=20):state.method==='binary_logit'?category.filter(v=>v.category_count===2):state.method==='classification'?classTargets(vars):['cross','ca','contingency'].includes(state.method)?category:numeric;
    if(!targets.some(v=>v.name===c.target)&&!window.PredictionSettings?.isCleared(c))c.target=targets[0]?.name||'';
    c.predictors=c.predictors.filter(n=>vars.some(v=>v.name===n)&&(['cluster','correlation','efa','pca','reliability'].includes(state.method)||n!==c.target));
    // 分類の目的変数と、分類・回帰の共通設定
    if(state.method==='classification'){
      c.ordered=targets.some(v=>v.name===c.target&&v.type==='ordinal');
      if(!canEvaluateOrder(targets,c.target))delete c.ordinal_evaluation;
      if(!c.ordered&&c.model.startsWith('ordered_'))c.model='logistic';
    }
    if(['classification','regression'].includes(state.method)){
      c.evaluation??='holdout';
      c.folds??=5;
      c.repeats??=10;
      c.ml_modes=Object.fromEntries(vars.filter(v=>v.type==='ordinal'&&c.predictors.includes(v.name)).map(v=>[v.name,Object.hasOwn(c.ml_modes??{},v.name)?c.ml_modes[v.name]:'numeric']));
    }
    // 回帰分析の目的変数・基準カテゴリ・説明変数の設定
    if(['ols','binary_logit','multinomial_logit','ordinal_logit','glm'].includes(state.method)){
      c.ordinal_modes=Object.fromEntries(vars.filter(v=>v.type==='ordinal'&&c.predictors.includes(v.name)).map(v=>[v.name,Object.hasOwn(c.ordinal_modes??{},v.name)?c.ordinal_modes[v.name]:'numeric']));
    }
    if(state.method==='multinomial_logit'){
      const levels=targets.find(v=>v.name===c.target)?.multinomial_levels??[];
      if(!levels.includes(c.reference))c.reference=levels[0]??'';
    }
    if(state.method==='binary_logit'||state.method==='glm'&&c.family==='binomial'){
      const levels=targets.find(v=>v.name===c.target)?.binary_levels??[];
      if(!levels.includes(c.event))c.event=levels[1]??'';
      if(!c.predictors.includes(c.focal))c.focal=c.predictors.find(n=>numeric.some(v=>v.name===n))??c.predictors[0]??'';
    }
    if(state.method==='ols'&&c.degrees===undefined)c.degrees=Object.fromEntries((c.squares??[]).map(name=>[name,2]));
    if(['ols','regression','classification'].includes(state.method)){
      c.degrees=Object.fromEntries(Object.entries(c.degrees??{}).filter(([name])=>c.predictors.includes(name)&&numeric.some(v=>v.name===name)));
    }
    if(state.method==='ols'){
      c.interactions=c.interactions.filter(pair=>pair.every(name=>c.predictors.includes(name)));
      delete c.squares;
      c.center_numeric??=false;
    }
    // 相関行列を使う手法とクラスタリング
    if(['pca','efa','reliability'].includes(state.method))c.matrix_method??='pearson';
    if(state.method==='cluster')c.cluster_method??='kmeans';
    if(['pca','reliability'].includes(state.method)){
      c.target='';
      c.predictors=c.predictors.filter(n=>numeric.some(v=>v.name===n));
    }
    if(state.method==='reliability'){
      c.reverse=(c.reverse??[]).filter(n=>c.predictors.includes(n));
      if(c.predictors.length!==2||!c.predictors.every(n=>vars.some(v=>v.name===n&&v.type==='ordinal')))c.agreement=false;
    }
    if(state.method==='efa'){
      c.target='';
      c.factor_mode??='auto';
      c.rotation??='promax';
      c.factors??=1;
      c.predictors=c.predictors.filter(n=>numeric.some(v=>v.name===n));
      c.factors=Math.min(c.factors,Math.max(1,efaLimit(c.predictors.length)));
    }
    // 相関・偏相関の変数選択と計算方法
    if(state.method==='correlation'){
      c.target='';
      c.predictors=c.predictors.filter(n=>numeric.some(v=>v.name===n));
      c.controls=['kendall','mixed','polychoric'].includes(c.correlation_type)?[]:c.controls.filter(n=>numeric.some(v=>v.name===n)&&!c.predictors.includes(n));
    }
    const ordered=name=>vars.some(v=>v.name===name&&v.type==='ordinal');
    if(state.method==='correlation'){
      const hasOrdinal=[...c.predictors,...c.controls].some(ordered);
      if(hasOrdinal!==c.rankRecommended){
        if(hasOrdinal&&c.correlation_type==='pearson')c.correlation_type='spearman';
        c.rankRecommended=hasOrdinal;
      }
    }
    if(state.method==='paired'){
      c.paired_test??='wilcoxon';
      c.posthoc??=true;
      c.predictors=c.predictors.filter(n=>numeric.some(v=>v.name===n));
      if(c.paired_test!=='friedman'){
        c.predictors=c.predictors.slice(0,1);
        const rank=[c.target,...c.predictors].some(ordered);
        if(rank!==c.signRecommended&&!c.pairedManual)c.paired_test=rank?'sign':'wilcoxon';
        c.signRecommended=rank;
      }
    }
    if(state.method==='descriptive'){
      const ordinal=vars.filter(v=>v.type==='ordinal').map(v=>v.name);
      c.ordinal=ordinal.includes(c.target);
      c.categorical=category.some(v=>v.name===c.target);
      c.predictors=c.ordinal?c.predictors.filter(n=>ordinal.includes(n)):[];
    }
    // 群別分析・クロス集計・分割表モデルで使う変数の候補
    if(['group','cross','ca','contingency'].includes(state.method)){
      const candidates=category.filter(v=>v.name!==c.target);
      if(!candidates.some(v=>v.name===c.predictors[0]))c.predictors=candidates.length?[candidates[0].name]:[];
      if(state.method==='contingency')prepareContingency(c,candidates,category);
      if(state.method==='group'){
        const group=candidates.find(v=>v.name===c.predictors[0]);
        const key=JSON.stringify([c.target,group?.name,group?.type,group?.category_count,ordered(c.target)]);
        if(c.groupKey!==key){
          if(ordered(c.target))c.group_test=group?.category_count===2?'mann_whitney':'kruskal';
          else c.group_test=group?.category_count===2?'t_test':'welch';
          c.groupManual=false;
          c.groupKey=key;
        }
      }
      if(state.method==='group'&&twoGroupTests.has(c.group_test)&&!candidates.some(v=>v.name===c.predictors[0]&&v.category_count===2))c.group_test='welch';
    }
    return c;
  }

  // ── 08  分析メニューと条件フォームの描画 ──────────────────────────────

  function renderAnalysisControls() {
    const disabled=state.busy?'disabled':'';
    if(state.step===0){
      $('controls').innerHTML=`<h3>Python実行環境</h3><p class="note">ボタンを押すとPyodide・NumPy・pandasを読み込みます。分析用ライブラリは必要な時に追加します。</p><button type="button" class="primary" data-action="init" ${disabled}>${state.runtime?'準備済み・データ読込へ':state.busy?'読み込み中…':'Pyodideを読み込む'}</button>${state.busy?'<progress class="progress" aria-label="環境準備中"></progress>':''}<p id="runtime-progress" class="loading-line note"></p><p class="note">初回はインターネット接続が必要です。CSVデータは外部に送信されません。</p>${state.runtime?`<p class="note">Pyodide ${escape(state.version)}</p>`:''}`;return;
    }
    if(state.step===1){
      $('controls').innerHTML=`<h3>CSV・DataWorksファイル読込</h3><p class="note">ヘッダーあり・カンマ区切り<br>UTF-8 / Shift_JIS</p><label class="field">CSV・.dworks（複数選択可）<input id="csv-file" type="file" accept=".csv,.dworks,text/csv" multiple ${disabled}></label><p class="note">元CSVの上限：10 MiB・20,000行・100列・500,000セル。空欄・NA・N/A・NULL・「-」は欠損値です。</p>${state.data?`<p class="note">現在：${escape(state.data.filename)}<br>追加したCSVは上の一覧から切り替えられます。前のデータと設定・結果履歴も保持します。</p><button type="button" data-step="${state.confirmed?3:2}">現在のデータに戻る</button>`:''}`;return;
    }
    if(state.step===2){renderVariableSettings(disabled);return;}
    if(!enabledVariables().length){$('controls').innerHTML=`<section id="analysis-conditions" class="no-variables"><p>分析対象の変数がありません。変数設定で識別用を解除し、使用する変数を選択してください。</p><button type="button" data-step="2">変数設定に戻る</button></section>`;return;}
    // [入力] config と同じ変数型を候補に含める。手法を除外する条件にも注意。
    const c=config(),vars=enabledVariables(),numeric=vars.filter(isNumeric),category=vars.filter(v=>v.type==='category'||(['group','cross','ca','contingency'].includes(state.method)&&v.type==='ordinal'));
    let fields='';const method=state.method;
    if(method==='classification'){
      const choices=classTargets(vars).map(v=>[v.name,v.name+'（'+typeLabel(v)+'）']);
      if(window.PredictionSettings?.isCleared(c))choices.unshift(['','選択してください']);
      fields+=field('目的変数','target',choices,c.target);
      if(c.ordered)fields+='<p class="note">順序分類では数値の昇順で段階を決めます。累積二値分類は各境界を超える確率を個別に学習します。</p>';
      fields+=field(c.ordered?'順序分類モデル':'モデル','model',Object.entries(modelLabels).filter(([k])=>k!=='linear'&&k!=='ridge'&&k!=='knn'&&(c.ordered||!k.startsWith('ordered_'))).map(([k])=>[k,modelLabel(c,k)]),c.model);
      if(canEvaluateOrder(vars,c.target))fields+=`<label class="check"><input type="checkbox" name="ordinal_evaluation" ${c.ordinal_evaluation?'checked':''}>目的変数の順序を考慮して予測性能を追加評価する</label>
        <p class="note">数値の昇順に意味がある場合に選択してください。学習方法は変えず、段階のずれをMAEや重み付きκ係数などで評価します。</p>`;
    }
    if(method==='regression')fields+=field('モデル','model',Object.entries(modelLabels).filter(([k])=>['linear','ridge','knn','tree','forest','boosting'].includes(k)),c.model);
    if(method==='regression'&&c.model==='knn'){
      fields+=numericField('近傍数 k（空欄は5）','n_neighbors',c.n_neighbors??5,1,Number.MAX_SAFE_INTEGER);
      fields+='<p class="note">ユークリッド距離が近い学習データ k 件の目的変数を平均します。単位が異なる場合は標準化を推奨します。保存モデルには前処理後の説明変数と目的変数の学習データが含まれます。</p>';
    }
    if(method==='regression'&&c.model==='ridge'){
      fields+=numericField('正則化の強さ α（空欄は1）','alpha',c.alpha??1,0,Number.MAX_VALUE,'any');
      fields+='<p class="note">α は正の値を指定します。大きいほど係数を強く縮めます。単位が異なる場合は詳細設定で標準化を推奨します。</p>';
    }
    if(method==='ordinal_logit'){
      fields+=field('目的変数（順序尺度・3〜20段階）','target',vars.filter(v=>v.type==='ordinal'&&v.category_count>=3&&v.category_count<=20).map(v=>v.name),c.target);
      fields+='<p class="note">回答値は数値の昇順で扱います。各境界で共通の係数を仮定し、より高い段階に入るオッズを推定します。</p>';
    }
    else if(method==='multinomial_logit'){
      const targets=category.filter(v=>v.category_count>=3&&v.category_count<=20);
      fields+=field('目的変数（質的変数・3〜20カテゴリ）','target',targets.map(v=>v.name),c.target);
      if(c.target)fields+=field('基準カテゴリ','reference',targets.find(v=>v.name===c.target).multinomial_levels,c.reference);
      fields+='<p class="note">カテゴリに順序を仮定せず、基準カテゴリと他の各カテゴリを比較します。</p>';
    }
    else if(method==='glm'){
      fields+=field('分布とリンク関数','family',Object.entries(glmFamilies),c.family);
      const binary=c.family==='binomial';
      const targets=binary?category.filter(v=>v.category_count===2):numeric;
      fields+=field(binary?'目的変数（質的変数・2値）':c.family==='poisson'?'目的変数（0以上の整数）':c.family==='gamma'?'目的変数（正の値）':'目的変数','target',targets.map(v=>v.name),c.target);
      if(binary&&c.target)fields+=field('イベント（確率を推定する値）','event',targets.find(v=>v.name===c.target).binary_levels,c.event);
    }
    else if(method==='binary_logit'){
      const targets=category.filter(v=>v.category_count===2);
      fields+=field('目的変数（質的変数・2値）','target',targets.map(v=>v.name),c.target);
      if(c.target)fields+=field('イベント（確率を推定する値）','event',targets.find(v=>v.name===c.target).binary_levels,c.event);
    }
    else if(!['cluster','correlation','efa','sem','cfa','pca','reliability','classification'].includes(method))fields+=field(method==='descriptive'?'対象変数':method==='group'?'集計する量的・順序尺度の変数':method==='paired'?'第1変数（例：介入前）':method==='contingency'?'列の変数（B）':['cross','ca'].includes(method)?'列の変数':'目的変数','target',[['','選択してください'],...(method==='descriptive'?vars:['cross','ca','contingency','classification'].includes(method)?category:numeric).map(v=>[v.name,v.name])],c.target);
    if(method==='group'){
      const groups=category.filter(v=>v.name!==c.target&&(!c.groupManual||!twoGroupTests.has(c.group_test)||v.category_count===2||vars.some(t=>t.name===c.target&&t.type==='ordinal')));
      fields+=field('グループ変数','group',groups.map(v=>[v.name,`${v.name}（${typeLabel(v)}）`]),c.predictors[0]);
    }
    else if(method==='contingency')fields+=contingencyFields(c,category);
    else if(['cross','ca'].includes(method)){
      if(method==='ca')fields+='<p class="note">順序尺度は昇順で表示し、計算では順序や間隔を使いません。</p>';
      fields+=field('行の変数','group',[['','選択してください'],...category.filter(v=>v.name!==c.target).map(v=>[v.name,v.name])],c.predictors[0]);
    }
    else if(method==='paired'&&c.paired_test!=='friedman')fields+=field('第2変数（例：介入後）','paired_second',[['','選択してください'],...numeric.filter(v=>v.name!==c.target).map(v=>[v.name,v.name])],c.predictors[0]);
    else if(method==='correlation'){
      fields+=`<fieldset class="predictors"><legend>分析対象（量的変数と順序尺度を計2〜20個）</legend><button type="button" data-select-predictors>全部選択</button>${numeric.map(v=>`<label class="check"><input type="checkbox" name="predictor" value="${escape(v.name)}" ${c.predictors.includes(v.name)?'checked':''} ${c.controls.includes(v.name)?'disabled':''}><span>${named(v.name)}</span>${scaleBadge(v)}</label>`).join('')}</fieldset>`;
      if(['mixed','polychoric'].includes(c.correlation_type))fields+='<p class="note">順序尺度同士はポリコリック、量的変数との組み合わせはポリシリアル、量的変数同士はPearson相関を計算します。順序尺度は20段階までです。</p>';
      else if(c.rankRecommended)fields+='<p class="note">順序尺度にはSpearmanまたはKendallの順位相関を推奨します。</p>';
      fields+=field('相関係数の種類','correlation_type',[['pearson','Pearsonの積率相関係数'],['spearman','Spearmanの順位相関係数'],['kendall','Kendallの順位相関係数（τ-b）'],['polychoric',matrixLabels.polychoric],['mixed',matrixLabels.mixed]],c.correlation_type);
      fields+=`<fieldset class="predictors" ${['kendall','mixed','polychoric'].includes(c.correlation_type)?'disabled':''}><legend>統御変数（任意・量的変数と順序尺度を計10個まで）</legend>${numeric.map(v=>`<label class="check"><input type="checkbox" name="control" value="${escape(v.name)}" ${c.controls.includes(v.name)?'checked':''} ${c.predictors.includes(v.name)?'disabled':''}><span>${named(v.name)}</span>${scaleBadge(v)}</label>`).join('')}</fieldset><p class="note">${['kendall','mixed','polychoric'].includes(c.correlation_type)?'この方法では偏相関を計算しません。統御変数の指定を解除しています。':'統御変数を指定すると通常の相関に加えて偏相関を表示します。'}</p><p class="note">相関・偏相関は因果関係を意味しません。各p値の多重比較補正は行いません。</p>`;
    }
    else if(!['descriptive','efa','sem','cfa','pca','paired','reliability'].includes(method))fields+=`<fieldset class="predictors"><legend>${method==='cluster'?'使用する変数':'説明変数（複数選択）'}</legend><button type="button" data-select-predictors>全部選択</button>${vars.map(v=>predictorOption(v,c,method)).join('')}</fieldset>`;
    if(['ols','regression','classification'].includes(method))fields+='<p class="note">チェックした量的説明変数の次数を1〜5次から選べます。指定した次数まで、その変数のべき乗を追加します。</p>';
    if(c.ml_modes&&Object.keys(c.ml_modes).length){
      fields+='<fieldset class="predictors"><legend>順序尺度の説明変数</legend>';
      for(const [name,mode] of Object.entries(c.ml_modes))fields+=field(name,'ml_mode_'+vars.findIndex(v=>v.name===name),Object.entries(mlEncodings),mode);
      fields+='<p class="note">変換の基準は学習データから求めます。累積ダミーは各境界以上を1、未満を0にします。</p></fieldset>';
    }
    if(c.ordinal_modes&&Object.keys(c.ordinal_modes).length){
      fields+='<fieldset class="predictors"><legend>順序尺度の説明変数</legend>';
      for(const [name,mode] of Object.entries(c.ordinal_modes)){
        fields+=field(name,'ordinal_mode_'+vars.findIndex(v=>v.name===name),[['numeric','元の数値（等間隔を仮定）'],['dummy','ダミー変数（最低段階と比較）'],['cumulative','累積ダミー変数（隣接段階を比較）']],mode);
      }
      fields+='<p class="note">累積ダミーは各段階以上なら1、それ未満なら0です。効果の方向は固定しません。</p></fieldset>';
    }
    if(method==='binary_logit'&&c.predictors.length){
      fields+=field('予測確率曲線の横軸','focal',c.predictors,c.focal);
      fields+='<p class="note">他の量的変数は中央値、質的変数は基準カテゴリに固定します。横軸が質的変数の場合はカテゴリごとの確率と95%信頼区間を表示します。</p>';
    }
    // 行列の種類・信頼性分析・因子数の設定
    if(method==='sem')fields+=semFields(c,vars);
    if(method==='cfa'){
      const choices=[['','使用しない'],...Array.from({length:6},(_,i)=>'F'+(i+1))];
      fields+='<p class="note">量的変数・順序尺度を各因子に3項目以上、合計20項目まで割り当てます。順序尺度は数値の昇順で2〜20段階です。欠損のない行を使用し、因子分散は1、誤差間の相関は0に固定します。</p>';
      fields+='<fieldset class="predictors"><legend>項目と因子</legend>'+numeric.map(v=>
        field(v.name,cfaKey(v.name),choices,c[cfaKey(v.name)]??'',v)).join('')+'</fieldset>';
      const ordered=numeric.filter(v=>v.type==='ordinal'&&c.predictors.includes(v.name));
      fields+=ordered.length?'<p class="note">'+(ordered.length===c.predictors.length?'ポリコリック相関':'混合相関')+'と非加重最小二乗法（ULS）を使用します。順序項目は潜在正規分布を仮定します。χ²は平均・分散補正（ULSMV型）を行い、p値・CFI・TLI・RMSEA・SRMRを表示します。</p>':'<p class="note">量的変数のみの場合は多変量正規性を仮定し、最尤法で推定します。</p>';
      if(new Set(c.assignments).size>1)fields+='<label class="check"><input type="checkbox" name="correlated" '+(c.correlated?'checked':'')+'>因子間相関を推定する（オフで直交）</label>';
    }
    if(['efa','pca','reliability'].includes(method)){
      fields+=field('相関行列','matrix_method',Object.entries(matrixLabels),c.matrix_method);
      if(['mixed','polychoric'].includes(c.matrix_method))fields+='<p class="note">順序尺度は20段階まで。潜在正規分布を仮定します。'+(method==='efa'?'平行分析では各項目を200回並べ替えるため、計算に時間がかかります。':'')+'</p>';
      const isPca=method==='pca';
      fields+=method==='reliability'?'<p class="note">同じ概念を測る質問項目を選択します。順序尺度版αにはポリコリック相関を選んでください。</p>':isPca?'<p class="note">主成分分析は、複数の変数のばらつきを少数の軸にまとめる方法です。変数は平均0・標準偏差1にそろえます。</p>':'<p class="note">因子分析は、複数の変数に共通する特徴を少数の「因子」として整理する方法です。どの変数が同じ因子と強く関係するかを調べ、その因子が何を表しているかを考えます。</p>';
      fields+='<fieldset class="predictors"><legend>量的変数・順序尺度（'+(method==='efa'?3:2)+'〜20個）</legend><button type="button" data-select-predictors>全部選択</button>'+numeric.map(v=>
        predictorOption(v,c,method)
      ).join('')+'</fieldset>';
      if(method==='reliability'&&c.predictors.length){
        fields+='<fieldset class="predictors"><legend>逆転項目（任意）</legend>'+c.predictors.map(n=>`<label class="check"><input type="checkbox" name="reverse" value="${escape(n)}" ${c.reverse.includes(n)?'checked':''}><span>${named(n)}</span>${scaleBadge(vars.find(v=>v.name===n))}</label>`).join('')+'<p class="note">項目ごとの観測最小値＋最大値から回答値を引きます。</p></fieldset>';
        if(c.predictors.length===2&&c.predictors.every(n=>vars.some(v=>v.name===n&&v.type==='ordinal')))fields+=`<label class="check"><input type="checkbox" name="agreement" ${c.agreement?'checked':''}>同一尺度の評価者間一致度（重み付きκ）</label>`;
      }
      if(method==='efa'){
        const limit=efaLimit(c.predictors.length);
        fields+=field('因子数','factor_mode',[['auto','自動（平行分析）'],['manual','手動']],c.factor_mode);
        if(c.factor_mode==='manual'&&limit>0)fields+=numericField('抽出する因子数（1〜'+limit+'）','factors',c.factors,1,limit);
        fields+=field('回転法（2因子以上）','rotation',[['promax','Promax（斜交回転）'],['varimax','Varimax（直交回転）']],c.rotation);
      }
    }
    if(method==='ols'){
      const pairs=c.predictors.length<=20?c.predictors.flatMap((a,i)=>c.predictors.slice(i+1).map(b=>[a,b])):[];
      const squareOptions=numeric.filter(v=>c.predictors.includes(v.name)&&(!c.ordinal_modes[v.name]||c.ordinal_modes[v.name]==='numeric'));
      fields+=`<fieldset class="predictors"><legend>交互作用（2変数の組み合わせ・任意）</legend>${pairs.map(pair=>`<label class="check"><input type="checkbox" name="interaction" value="${escape(JSON.stringify(pair))}" ${c.interactions.some(selected=>selected.length===2&&pair.every(name=>selected.includes(name)))?'checked':''}><span>${pair.map(n=>named(n)+' '+scaleBadge(vars.find(v=>v.name===n))).join(' × ')}</span></label>`).join('')||'<p class="note">説明変数を2つ以上、20個以下選ぶと組み合わせを指定できます。</p>'}</fieldset>`;
      fields+=`<fieldset class="predictors"><legend>平均中心化（任意）</legend><label class="check"><input type="checkbox" name="center_numeric" ${c.center_numeric?'checked':''} ${squareOptions.length?'':'disabled'}>量的説明変数を平均中心化する</label><p class="note">中心化を選ぶと、各量的説明変数から学習データの平均を引いてから、交互作用と多項式を計算します。</p></fieldset><p class="note">主効果を残して、選んだ2変数の交互作用を追加します。量的×量的・量的×質的・質的×質的に対応。交互作用・多項式・ダミー変数の展開後は合計20列までです。</p>`;
    }
    if(method==='group'){
      const binary=category.some(v=>v.name===c.predictors[0]&&v.category_count===2);
      const orderedGroup=category.some(v=>v.name===c.predictors[0]&&v.type==='ordinal');
      if(vars.some(v=>v.name===c.target&&v.type==='ordinal'))fields+='<p class="note">順序尺度には2群でMann–Whitney UまたはBrunner–Munzel、3群以上でKruskal–Wallisを推奨します。</p>';
      fields+=field('検定方法','group_test',Object.entries(groupTestLabels).map(([key,label])=>[key,label,key==='jt'?!orderedGroup||binary:twoGroupTests.has(key)&&!binary]),c.group_test);
      if(c.group_test==='jt')fields+=field('群の値が大きくなるときの傾向','direction',[['two-sided','両側'],['greater','増加'],['less','減少']],c.direction??'two-sided');
      if(!binary)fields+='<p class="note">t検定、Brunner–Munzel、Mann–Whitney Uを選ぶには、グループ変数に2値の質的変数または順序尺度を指定してください。</p>';
      if(c.group_test==='kruskal')fields+=`<label class="check"><input type="checkbox" name="dunn" ${c.dunn?'checked':''}>Dunnの多重比較（Holm補正）を実行</label>`;
      if(c.group_test==='t_test')fields+='<p class="note">独立した2群の平均を両側検定で比較します。各群2件以上が必要です。Student・Welchの結果と効果量d・rを併記します。</p>';
      else fields+='<p class="note">独立した群を比較します。ノンパラメトリック検定を単純な中央値の差の検定とは解釈しません。</p>';
    }
    if(method==='cross')fields+='<p class="note">順序尺度は数値の昇順で集計します。両方が順序尺度なら関連係数と線形傾向検定を表示します。</p>';
    if(method==='paired'){
      fields+=field('検定方法','paired_test',Object.entries(pairedLabels),c.paired_test);
      if(c.paired_test==='friedman')fields+=`<fieldset class="predictors"><legend>同じ対象の追加項目（2〜19個）</legend>${numeric.filter(v=>v.name!==c.target).map(v=>predictorOption(v,c,method)).join('')}</fieldset><label class="check"><input type="checkbox" name="posthoc" ${c.posthoc?'checked':''}>ペア別の符号検定（Holm補正）</label>`;
      else if(c.signRecommended||c.paired_test==='sign')fields+='<p class="note">順序尺度には符号検定を推奨します。同じ尺度で測った2項目の増減を比較し、同値を検定から除きます。</p>';
    }
    if(method==='paired'&&c.paired_test==='wilcoxon')fields+=`<p class="note">Wilcoxon符号付順位検定（両側）。同じ行が同じ対象のペアです。差は第2変数−第1変数、差0は順位計算から除外します。</p><details><summary>詳細設定</summary>${numericField('差の丸め桁数（空欄は丸めなし）','difference_decimals',c.difference_decimals,0,12)}<p class="note">浮動小数点の丸め誤差が同順位に影響する場合に、測定精度に合わせて指定してください。</p></details>`;
    if(method==='descriptive'&&c.ordinal){
      const others=vars.filter(v=>v.type==='ordinal'&&v.name!==c.target);
      fields+='<h4>順序尺度の記述統計</h4>';
      if(others.length)fields+=`<fieldset class="predictors"><legend>同じ尺度で比較する項目（任意・計20個まで）</legend>
        ${others.map(v=>predictorOption(v,c,method)).join('')}</fieldset>`;
      fields+=`<p class="note">項目ごとに未回答を除きます。尺度を空欄にすると、選択した全項目の回答値を昇順に並べます。</p>
        <label class="field">尺度の値（低い順・カンマ区切り）<input type="text" name="levels" placeholder="例　1,2,3,4,5" value="${escape(c.levels??'')}"></label>
        <label class="field">値ラベル（同じ順・任意）<input type="text" name="value_labels" placeholder="不満,やや不満,普通,やや満足,満足" value="${escape(c.value_labels??'')}"></label>
        ${numericField('上位・下位それぞれの段階数（空欄は最大2段階）','box_width',c.box_width??'',1,99999)}
        <label class="check"><input type="checkbox" name="moments" ${c.moments?'checked':''}>等間隔とみなして平均・標準偏差・分散も表示</label>`;
    }else if(method==='descriptive'&&!c.categorical)fields+=`<details><summary>詳細設定</summary>${field('ヒストグラムの階級数','bins',[['auto','自動'],['5','5'],['10','10'],['20','20'],['30','30']],c.bins)}</details>`;
    // 機械学習の評価方法とモデル別の詳細設定
    if(method==='regression'||method==='classification'){
      const boosting=c.model==='boosting';
      fields+=field('評価方法','evaluation',Object.entries(evaluationLabels),c.evaluation);
      if(isCV(c)){
        if(method==='classification')fields+=field('分割方法','cv_split',[['stratified','層化KFold'],['plain','通常のKFold']],c.cv_split??'stratified');
        fields+=numericField('分割数（K）','folds',c.folds,2,10);
        if(c.evaluation==='repeated')fields+=numericField('反復回数','repeats',c.repeats,2,20);
        fields+=`<p class="note">${method==='classification'?c.cv_split==='plain'?'カテゴリの比率を保たずに分割します。1件だけのカテゴリはその1件を検証するときに予測できません。各分割の学習には2カテゴリ以上が必要です。':'各カテゴリの比率を保ちます。分割数より件数が少ないカテゴリがある場合は「通常のKFold」を選べます。':''}各分割で前処理から学習し、評価後に全件で予測用モデルを学習します。分割数や反復回数を増やすと処理に時間がかかります。</p>`;
      }
      if(!isCV(c)&&method==='classification')fields+=field('分割方法','holdout_split',[['stratified','層化分割'],['plain','層化なし']],c.holdout_split??'stratified');
      if(method==='classification'&&c.ordered)fields+='<p class="note">順序分類では学習側に全段階が必要です。評価側にない段階は警告を表示します。</p>';
      fields+='<details><summary>詳細設定</summary>';
      if(!isCV(c))fields+=numericField('テストデータの割合（%）','test_percent',c.test_fraction*100,10,50);
      fields+=`${numericField('乱数シード','seed',c.seed,0,4294967295)}<label class="check"><input type="checkbox" name="scale" ${c.scale?'checked':''}>量的な説明変数を標準化</label>`;
      if(['tree','forest','boosting'].includes(c.model))fields+=numericField(`木の最大深さ（空欄は${boosting?3:10}）`,'max_depth',c.max_depth,1,20);
      if(c.model==='forest'||boosting)fields+=numericField(boosting?'ブースティング反復数':'木の本数','n_estimators',c.n_estimators,10,500);
      if(c.model==='forest')fields+=field('分岐で使う変数数','max_features',[['sqrt','平方根'],['log2','log₂'],['all','すべて']],c.max_features);
      if(boosting)fields+=numericField('学習率（空欄は0.1）','learning_rate',c.learning_rate??.1,.01,1,.01);
      if(method==='classification'&&!c.ordered&&!isCV(c))fields+=`<label class="check"><input type="checkbox" name="pca_boundary" ${c.pca_boundary?'checked':''}>PCA決定境界も表示</label>`;
      fields+='</details>';
    }
    if(method==='cluster'){
      fields+=field('手法','cluster_method',Object.entries(clusterLabels),c.cluster_method);
      if(c.cluster_method!=='kmeans')fields+='<p class="note">量的・質的・順序尺度を組み合わせられます。有効行は1,500件までです。</p>';
      fields+=numericField('クラスタ数','clusters',c.clusters,2,30);
      if(c.cluster_method!=='hierarchical')fields+='<details><summary>詳細設定</summary>'+numericField('乱数シード','seed',c.seed,0,4294967295)+'</details>';
    }
    // [検証] 実行できない理由を reason に入れる。後の判定で上書きされる場合がある。
    const groupCount=method==='group'?state.data.group_counts?.[c.predictors[0]]?.[c.target]:undefined;
    let reason='';
    if(method==='sem')reason=semError(c);
    if(method==='cfa'&&(!c.assignments.length||c.assignments.some(f=>c.assignments.filter(a=>a===f).length<3)))reason='使用する各因子に3項目以上を割り当ててください。';
    if(method==='contingency'&&!c.models.length)reason='モデルを1つ以上選択してください。';
    if(method==='classification'&&!c.target)reason='目的変数に使える質的変数または2〜20段階の順序尺度がありません。';
    if(method==='ordinal_logit'&&!c.target)reason='変数設定で3〜20段階の列を順序尺度に指定してください。';
    if(method==='multinomial_logit'&&!c.target)reason='変数設定で3〜20カテゴリの列を質的変数に指定してください。';
    if((method==='binary_logit'||method==='glm'&&c.family==='binomial')&&!c.target)reason='目的変数に使える質的変数(2値)がありません。変数設定を確認してください。';
    if(method==='paired'&&c.paired_test==='friedman'&&(c.predictors.length<2||c.predictors.length>19))reason='第1変数を含めて3〜20項目を選択してください。';
    if(method==='group'&&groupCount!==undefined){
      if(twoGroupTests.has(c.group_test)&&groupCount!==2)reason=`欠損除外後は${groupCount}群です。この検定にはちょうど2群が必要です。`;
      else if(['kruskal','jt'].includes(c.group_test)&&groupCount<3)reason=`欠損除外後は${groupCount}群です。この検定には3群以上が必要です。`;
      else if(c.group_test==='welch'&&groupCount<2)reason='Welch ANOVAには2群以上が必要です。';
      if(groupCount>20)reason='群別分析は20群以下にしてください。';
    }
    if(['correlation','cfa','efa','pca','reliability'].includes(method)&&c.predictors.length>20)reason='分析対象は20変数以下に絞ってください。';
    if((c.matrix_method==='polychoric'||method==='correlation'&&c.correlation_type==='polychoric')&&c.predictors.some(n=>!vars.some(v=>v.name===n&&v.type==='ordinal')))reason='順序尺度だけを選択するか混合相関に変更してください。';
    const valid=!reason&&(['sem','pca','reliability'].includes(method)?c.predictors.length>=2&&c.predictors.length<=20:['efa','cfa'].includes(method)?c.predictors.length>=3&&c.predictors.length<=20:method==='correlation'?c.predictors.length>=2&&c.predictors.length<=20&&c.controls.length<=10:method==='cluster'?c.predictors.length>0:!!c.target&&(method==='descriptive'||c.predictors.length>0));
    if(['ols','regression','classification','cluster','pca'].includes(method)&&!isCV(c)&&state.data.variables.some(v=>v.isIdentifier)){
      fields+=`<label><input type="checkbox" name="show_identifiers" ${c.show_identifiers?'checked':''}> 個別の結果表とそのCSVに識別用変数を表示する</label>`;
    }
    // メニューとフォームを組み立て、予測とコード表示の領域を追加する。
    const methodButtons = methods => methods.map(m=>`<button type="button" data-method="${m}" aria-pressed="${m===method}">${labels[m]}</button>`).join('');
    const menuHtml = state.mode==='stats'
      ? statsGroups.map(([title,methods])=>`<section class="method-group" style="--method-count:${methods.length}"><h3>${title}</h3>${methodButtons(methods)}</section>`).join('')
      : methodButtons(menus.ml);
    const splitOverrideNotice=method==='classification'&&c.splitOverrideReason?`<p class="split-override-notice" role="status"><strong>分割方法を変更しています</strong><br>${escape(c.splitOverrideReason)} 学習・テスト分割は「層化なし」、交差検証は「通常のKFold」を使用します。これは分割エラーを避けるための変更で、カテゴリ件数の不足は解消しません。</p>`:'';
    $('controls').innerHTML=`<section id="analysis-methods" aria-label="分析メニュー"><div class="mode-switch"><button type="button" data-mode="stats" aria-pressed="${state.mode==='stats'}">統計処理</button><button type="button" data-mode="ml" aria-pressed="${state.mode==='ml'}">機械学習</button></div><div class="analysis-menu">${menuHtml}</div></section>
      <section id="analysis-conditions" aria-label="分析条件">${scopeBanner(dashboardSubset(),true)}<h3>${labels[method]}の設定</h3>${selectionGuide(c,vars)}<form id="analysis-form">${splitOverrideNotice}${fields}<p class="note">${method==='correlation'&&!['mixed','polychoric'].includes(c.correlation_type)?'通常の相関はペアごとに欠損・無限値を除外。偏相関は統御変数を含む共通の完全ケースを使用します。':'分析で使用する変数の欠損行・無限値を除外します。'}</p>${method==='sem'?`<p class="note text-danger sem-error" ${reason?'':'hidden'}>${escape(reason)}</p>`:!valid?`<p class="note text-danger">${escape(reason||'分析に必要な型の変数と対象を指定してください。')}</p>`:''}<button class="primary" type="submit" ${!valid||state.busy?'disabled':''}>${state.busy?'分析を実行しています…':'分析を実行'}</button></form><div class="actions"><button type="button" data-step="4">データの観察に戻る</button><button type="button" data-step="2">変数設定に戻る</button><button type="button" data-step="1">CSVを追加・切り替え</button></div><p class="footer-note">${escape(state.data.filename)} ／ ${state.data.rows.toLocaleString()}行・${vars.length}変数使用</p></section>`;
    $('analysis-conditions').insertAdjacentHTML('beforeend',predictionForm()+`<hr><section class="desktop-code" aria-labelledby="desktop-code-title">
  <h3 id="desktop-code-title">デスクトップ用コード</h3>
  <div class="code-toolbar">
    <div class="tabs code-tabs" role="tablist" aria-label="コードの言語">
      <button type="button" role="tab" id="code-tab-Python" data-code-language="Python" aria-controls="result-code-panel">Python</button>
      <button type="button" role="tab" id="code-tab-R" data-code-language="R" aria-controls="result-code-panel">R</button>
    </div>
    <button type="button" id="code-copy" data-copy-result-code disabled>全コードコピー</button>
    <label class="code-wrap-toggle"><input type="checkbox" id="code-wrap">折り返し</label>
  </div>
  <div id="result-code-panel" role="tabpanel">
    <p class="note">同じCSVと必要なライブラリを用意してください。表示中の分析条件を反映した例です。</p>
    <pre class="result-code" tabindex="0"><code id="result-code"></code></pre>
    <button type="button" id="code-expand" aria-controls="result-code" hidden>全文を表示</button>
    <p id="result-code-status" class="note" role="status"></p>
  </div>
</section>`);
  }

  // ── 09  分析の実行と履歴への保存 ──────────────────────────────

  async function runAnalysis(){
    syncAnalysis();
    // [実行] 実行時点の条件を複製し、Worker に渡す値と履歴用の設定を分ける。
    const c=structuredClone(config());c.method=state.method;
    const signature=currentSignature();const mode=state.mode;const filename=state.data.filename;
    const scope=dashboardSubset();
    if(scope&&!scope.indices.length){notify('抽出結果が0件です。条件を変更してください。',true);return;}
    const payload={...c};
    if(scope)payload.dashboard_rows={indices:scope.indices,total:scope.total,label:scope.label,dataset_id:activeDataset};
    if(payload.max_features==='all')payload.max_features=1.0;
    const schema=state.data.variables.map(variableSettings);
    await operation(async()=>{
      const result=await request('analyze',payload);
      const id=Date.now()+'-'+nextId;
      state.history.push({id,time:new Date().toLocaleString('ja-JP'),config:c,payload,schema,mode,filename,signature,result,revision:state.revision,predictionValues:{}});
      while(state.history.length>state.limits.max_results)state.history.shift();
      markAvailableModels(result.available_model_ids);
      state.selected=id;state.view='result';notify('分析が完了しました。');
    },'分析を準備しています…');
  }

  // ── 10  結果に表示する分析条件の要約 ──────────────────────────────

  function conditionText(c){
    const parts=[];
    // [要約] 手法固有の条件を組み立てた後、モデルや行列の設定を補う。
    if(c.method==='descriptive'&&c.ordinal)parts.push('順序尺度：'+[c.target,...c.predictors].join('、'),'順序：'+(c.levels||'昇順'),'両端の段階数：'+(c.box_width||'自動'),c.moments?'平均等あり':'平均等なし');
    else if(c.method==='descriptive'&&c.categorical)parts.push('対象：'+c.target,'カテゴリ別の度数・割合');
    else if(c.method==='descriptive')parts.push('対象：'+c.target,'階級数：'+(c.bins==='auto'?'自動':c.bins));
    else if(c.method==='reliability')parts.push('対象：'+c.predictors.join('、'),'逆転：'+(c.reverse.join('、')||'なし'),...(c.agreement?['評価者間一致度']:[]));
    else if(c.method==='pca')parts.push('対象：'+c.predictors.join('、'),'標準化あり');
    else if(c.method==='sem')parts.push('推定法：'+(c.estimator==='auto'||!c.estimator?(c.semOrdinal?.length?'DWLS':'ML'):c.estimator.toUpperCase()),...semFactors(c).map(f=>f+'：'+c.predictors.filter((_,i)=>c.assignments[i]===f).join('、')),...c.paths.map(semLabel),...Object.entries(c.loadings).map(([n,v])=>n+' の負荷量：'+v),...(c.compare===null?[]:['比較で除外：'+semLabel(c.paths[c.compare])]),'反復：'+c.bootstrap);
    else if(c.method==='cfa')parts.push(...Array.from(new Set(c.assignments),f=>f+'：'+c.predictors.filter((_,i)=>c.assignments[i]===f).join('、')),...(new Set(c.assignments).size>1?[c.correlated?'因子間相関あり':'直交']:[]));
    else if(c.method==='efa')parts.push('対象：'+c.predictors.join('、'),'因子数：'+(c.factor_mode==='auto'?'自動':c.factors+'（手動）'),'回転法（2因子以上）：'+(c.rotation==='varimax'?'Varimax':'Promax'));
    else if(c.method==='correlation')parts.push('対象：'+c.predictors.join('、'),'種類：'+(matrixLabels[c.correlation_type]??c.correlation_type),'統御変数：'+(c.controls.join('、')||'なし'));
    else if(c.method==='paired'&&c.paired_test!=='wilcoxon')parts.push(pairedLabels[c.paired_test],[c.target,...c.predictors].join('、'),...(c.paired_test==='friedman'&&c.posthoc?['ペア別符号検定・Holm補正']:[]));
    else if(c.method==='paired')parts.push('第1変数：'+c.target,'第2変数：'+c.predictors[0],'Wilcoxon符号付順位検定','差の丸め：'+(c.difference_decimals===''?'なし':c.difference_decimals+'桁'));
    else if(c.method==='contingency'){
      parts.push('行 A：'+c.predictors[0],'列 B：'+c.target);
      if(c.predictors[1])parts.push('層 C：'+c.predictors[1]);
      parts.push(c.models.map(k=>twoWayModels[k]??k).join('、'));
      if(c.models.some(k=>k.startsWith('rc')))parts.push('RC初期値：'+c.rc_starts+'回、各上限'+c.rc_max_iter+'反復');
      if(c.models.includes('linear_by_linear'))parts.push('得点：'+({equal:'等間隔',numeric:'元の数値',custom:c.row_scores+' ／ '+c.column_scores})[c.score_mode]);
      if(c.models.some(k=>['independence','linear_by_linear'].includes(k)))parts.push(c.residual_adjustment==='holm'?'残差のp値：Holm法':'残差のp値：補正なし');
      parts.push('グラフ：'+(twoWayModels[c.graph_model]||c.graph_model||'比較')+'（'+c.graph_page+'ページ）');
    }
    else if(['ca','cross'].includes(c.method))parts.push('行：'+c.predictors[0],'列：'+c.target);
    else if(c.method==='group')parts.push('集計対象：'+c.target,'グループ：'+c.predictors[0],'検定：'+groupTestLabels[c.group_test],...(c.group_test==='jt'?[({greater:'増加',less:'減少'})[c.direction]??'両側']:[]),...(c.group_test==='kruskal'?['Dunn・Holm：'+(c.dunn?'実行':'なし')]:[]));
    else {if(c.method!=='cluster')parts.push('目的変数：'+c.target);parts.push((c.method==='cluster'?'使用変数：':'説明変数：')+c.predictors.join('、'));}
    const powers=Object.entries(c.degrees??{}).filter(([,degree])=>degree>1);
    if(powers.length)parts.push('多項式：'+powers.map(([name,degree])=>name+' '+degree+'次').join('、'));
    for(const [name,mode] of Object.entries(c.ordinal_modes??{}))parts.push(name+'：'+({numeric:'数値',dummy:'ダミー',cumulative:'累積ダミー'})[mode]);
    if(c.method==='multinomial_logit')parts.push('基準カテゴリ：'+c.reference);
    if(c.method==='glm')parts.push(glmFamilies[c.family]+(c.family==='binomial'?'、イベント：'+c.event:''));
    if(c.method==='binary_logit')parts.push('イベント：'+c.event,'予測確率の横軸：'+c.focal);
    if(c.method==='ols'){
      parts.push('交互作用：'+(c.interactions?.map(pair=>pair.join(' × ')).join('、')||'なし'));
      parts.push('平均中心化：'+(c.center_numeric?'あり':'なし'));
    }
    if(['regression','classification'].includes(c.method)){
      if(c.ordered)parts.push(c.model.startsWith('ordered_')?'順序分類':'順序分類・累積二値分類');
      if(c.ordinal_evaluation)parts.push('順序を考慮した追加評価あり');
      for(const [name,mode] of Object.entries(c.ml_modes??{}))parts.push(name+'：'+mlEncodings[mode]);
      parts.push(isCV(c)?cvLabel(c):'テスト：'+Math.round(c.test_fraction*100)+'%'+(c.method==='classification'?(c.holdout_split==='plain'?'（層化なし）':'（層化）'):''),'シード：'+c.seed,'標準化：'+(c.scale?'あり':'なし'));
      if(['tree','forest'].includes(c.model))parts.push('最大深さ：'+(c.max_depth||'10'));
      if(c.model==='knn')parts.push('近傍数 k：'+(c.n_neighbors||5));
      if(c.model==='ridge')parts.push('正則化の強さ α：'+(c.alpha||1));
      if(c.model==='forest')parts.push('木の本数：'+c.n_estimators,'分岐変数：'+(c.max_features==='all'?'すべて':c.max_features));
      if(c.model==='boosting')parts.push('最大深さ：'+(c.max_depth||3),'反復数：'+c.n_estimators,'学習率：'+(c.learning_rate||.1));
    }
    if(c.matrix_method)parts.push(matrixLabels[c.matrix_method]);
    if(c.method==='cluster')parts.push(clusterLabels[c.cluster_method],'クラスタ数：'+c.clusters,...(c.cluster_method==='hierarchical'?[]:['シード：'+c.seed]));
    return parts.join(' ／ ');
  }

  // ── 11  データと分析結果の表示・表・グラフ ──────────────────────────────

  function table(columns,rows,limit=200,highlightRows=[],totalRows=rows.length,highlightCells=[],options={}) {
    const variableColumn=/^(変数[名12１２AB]?|列名|項目名?|説明変数|目的変数|特徴量名?|統御変数|因子|ペア|係数名|共変量|対象変数|第[12]変数|効果|予測変数|パラメータ|項|要因)$/;
    const categories=options.method==='cross'||/混同行列/.test(options.title);
    const heading=(c,i)=>{
      if(options.preview)return named(c);
      if(!options.title||categories&&i>0)return escape(c);
      return display.labels.has(c)?named(c):phrase(c);
    };
    function cell(v,i,row){
      if(i>0&&typeof v==='number'&&['row_ratio','column_ratio'].includes(options.cross_key))return v.toFixed(2)+'%';
      if(categories)return escape(typeof v==='number'&&options.decimals!==undefined?v.toFixed(options.decimals):number(v));
      if(!options.preview&&i===1&&columns[1]==='値'&&variableColumn.test(row[0])&&typeof v==='string')return phrase(v);
      if(typeof v==='string'&&!options.preview&&variableColumn.test(columns[i]))
        return display.labels.has(v)?named(v):phrase(v);
      return escape(typeof v==='number'&&options.decimals!==undefined?v.toFixed(options.decimals):number(v));
    }
    function predictionStyle(column,index,value){
      if(column===options.predictionColumn||index===options.predictionRow)return 'prediction-column ';
      if(options.correctness&&column===3){
        if(value==='正解')return 'prediction-correct ';
        if(value==='不正解')return 'prediction-wrong ';
      }
      return '';
    }
    return `<div class="table-wrap"><table><thead><tr>${columns.map((c,i)=>`<th scope="col"${i===options.predictionColumn?' class="prediction-column"':''}>${heading(c,i)}</th>`).join('')}</tr></thead><tbody>${rows.slice(0,limit).map((row,index)=>`<tr${highlightRows[index]===true?' class="significant-row"':''}>${row.map((v,column)=>`<td class="${predictionStyle(column,index,v)}${v===null?'missing':typeof v==='number'?'number':''}${highlightCells[index]?.[column]===true?' significant-cell':''}${options.loading_matrix&&typeof v==='number'?(Math.abs(v)<.30?' loading-weak':Math.abs(v)<.40?' loading-related':' loading-strong'):''}">${cell(v,column,row)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${totalRows>limit?`<p class="note">先頭${limit}行を表示しています。CSV保存では全${totalRows.toLocaleString()}行を出力します。</p>`:''}`;
  }
  function dataOutput(){
    const d=state.data;
    const variables=state.step===2?state.draft:d.variables;
    const note=state.step===2?'「変数の概要」には選択中の設定を表示します。分析には設定の確定後に反映されます。':'';
    return `<div class="summary-block"><h3>${escape(d.filename)}</h3><div class="file-meta"><span><strong>${d.rows.toLocaleString()}</strong> 行</span><span><strong>${d.columns.toLocaleString()}</strong> 変数</span></div><p class="note">先頭${d.preview.length}行を表示。欠損は表とCSVで「NA」と表示します。${note}</p><button type="button" data-export-dataset>全列をCSV出力</button></div>${table(d.variables.map(v=>v.name),d.preview.map(row=>row.map(x=>x??'NA')),200,[],d.preview.length,[],{preview:true})}<h3>変数の概要</h3>${table(['変数','型','分析','ユニーク数','欠損数'],variables.map(v=>[v.name,typeLabel(v),v.isIdentifier?'識別用':v.use?'使用':'除外',v.category_count,v.missing]))}`;
  }
  function currentSignature(){return JSON.stringify({...config(),method:state.method,revision:state.revision,subset:dashboardSubset()?.indices});}
  // クロス集計専用の表示
  function crossVisuals(result,sections,gallery){
    const byKey=new Map(result.tables.map((t,i)=>[t.cross_key,sections[i]]));
    const choices=[['cross_table','実測度数'],['expected','期待度数'],['row_ratio','行%'],['column_ratio','列%']];
    const current=result.cross_view??'cross_table';
    const switcher=choices.map(([key,label])=>`<button type="button" data-cross-view="${key}" aria-pressed="${key===current}">${label}</button>`).join('');
    const block=(key,group,active)=>`<div data-cross-${group}="${key}" ${active===key?'':'hidden'}>${byKey.get(key)}</div>`;
    const extra=sections.filter((_,i)=>!result.tables[i].cross_key).join('');
    return `<div class="result-visuals cross-results">
      <section class="cross-band" aria-label="主な結果">
        <div class="section-heading"><h3>主な結果</h3><div class="tabs" role="group" aria-label="クロス集計の表示">${switcher}</div></div>
        <div class="cross-grid">
          <div class="cross-counts">${choices.map(([k])=>block(k,'counts',current)).join('')}</div>
          <div class="cross-tests">${byKey.get('chi_squared')}${byKey.get('cramer_v')}</div>
        </div>
      </section>
      <section class="cross-band" aria-label="詳細・探索">
        <h3>詳細・探索</h3>
        <div class="cross-grid">
          ${byKey.get('std_residuals')}${byKey.get('adj_residuals')}
        </div>
        <div class="cross-grid cross-p">
          ${byKey.get('none')}${byKey.get('holm')}
        </div>${extra}
      </section>
      ${gallery?'<h3 class="gallery-title">グラフ</h3>'+gallery:''}
    </div>`;
  }
  // 結果に含まれるグラフと手法固有の表示
  // 全軸の表を保持し、表示する座標だけを切り替える。
  class CorrespondenceVisualizer {
    constructor(result,c){
      const [axes,row,col]=result.tables;
      this.axes=axes.rows;
      this.groups=[row,col];
      this.names=[display.name(c.predictors[0]),display.name(c.target)];
      const k=this.axes.length;
      this.x=k>2&&this.axes[c.caX]?c.caX:0;
      this.y=k<2?null:k>2&&this.axes[c.caY]&&c.caY!==this.x?c.caY:(this.x===0?1:0);
      this.mode=c.caMode||'both';
      this.dims=this.y===null?[this.x]:[this.x,this.y];
    }
    label(i){return '第'+(i+1)+'軸 ('+this.axes[i][3].toFixed(2)+'%)';}
    project(t){
      const idx=[0,1,2,3,...this.dims.flatMap(i=>[4+3*i,5+3*i,6+3*i])];
      return {...t,columns:[...idx.map(i=>t.columns[i]),'表示軸 cos²合計'],
        rows:t.rows.map(r=>[...idx.map(i=>r[i]),r[6]==null?'—':this.dims.reduce((s,i)=>s+r[6+3*i],0)])};
    }
    chart(){
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      const points=[],colors=['#185bb1','#bf5107'];
      this.groups.forEach((t,g)=>{
        if(this.mode===['col','row'][g])return;
        t.rows.forEach(r=>points.push({g,id:r[0],name:String(r[1]),x:r[4+3*this.x],y:this.y===null?0:r[4+3*this.y]}));
      });
      const h=Math.max(this.y===null?350:580,110+Math.ceil(points.length/2)*22);
      canvas.width=1920;canvas.height=h*2;ctx.scale(2,2);
      ctx.fillStyle='white';ctx.fillRect(0,0,960,h);
      ctx.font='16px sans-serif';ctx.textAlign='center';
      this.names.forEach((n,g)=>{
        ctx.fillStyle=colors[g];ctx.fillText((g?'▲ 列 C　':'● 行 R　')+n,260+440*g,24,420);
      });
      const cx=480,cy=h/2,scale=Math.min(305/Math.max(...points.map(p=>Math.abs(p.x)),1e-15),
        (cy-72)/Math.max(...points.map(p=>Math.abs(p.y)),1e-15));
      function line(x,y,a,b,color){
        ctx.strokeStyle=color;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(a,b);ctx.stroke();
      }
      line(cx,45,cx,h-45,'#8193ab');
      if(this.y!==null)line(142,cy,818,cy,'#8193ab');
      else for(const y of [cy-50,cy+50])line(142,y,818,y,'#bcc8da');
      ctx.fillStyle='#243b58';ctx.fillText(this.label(this.x),cx,h-14);
      if(this.y!==null)ctx.fillText(this.label(this.y),cx,47);
      ctx.font='15px sans-serif';
      points.forEach(p=>{p.px=cx+p.x*scale;p.py=cy+(this.y===null?(p.g?50:-50):-p.y*scale);});
      points.sort((a,b)=>a.px-b.px);
      for(const side of [-1,1]){
        const half=Math.ceil(points.length/2);
        const list=(side<0?points.slice(0,half):points.slice(half)).sort((a,b)=>a.py-b.py);
        let last=42;
        list.forEach((p,i)=>{
          const y=Math.max(last+22,Math.min(p.py,h-58-22*(list.length-i-1)));
          last=y;
          const x=cx+side*340;
          line(p.px,p.py,x,y,colors[p.g]+'66');
          ctx.fillStyle=colors[p.g];ctx.textAlign=side<0?'right':'left';
          ctx.fillText(p.id+(ctx.measureText(p.id+' '+p.name).width<128?' '+p.name:''),x+side*4,y+5);
        });
      }
      for(const {px:x,py:y,g} of points){
        ctx.fillStyle=colors[g];ctx.beginPath();
        if(g){ctx.moveTo(x,y-7);ctx.lineTo(x-7,y+5);ctx.lineTo(x+7,y+5);ctx.closePath();}
        else ctx.arc(x,y,6,0,2*Math.PI);
        ctx.fill();ctx.strokeStyle='white';ctx.stroke();
      }
      return {title:'コレスポンデンス分析マップ（主座標）',png:canvas.toDataURL().split(',')[1]};
    }
    render(sections,gallery){
      const [r,c]=this.groups.map(t=>t.rows.length);
      const info='<p>'+r+' 行 × '+c+' 列　総慣性 '+Number(this.axes.reduce((s,a)=>s+a[2],0).toPrecision(6));
      const counts='<details><summary>実測度数を表示</summary>'+sections[3]+'</details>';
      if(!this.axes.length)return info+'</p><p>実測度数が独立の場合の期待度数と一致するため、表示できる軸がありません。</p>'+counts;
      const select=(key,title,options,v)=>'<label>'+title+' <select data-ca="'+key+'">'+options.map(([val,label])=>'<option value="'+val+'" '+(val===v?'selected':'')+'>'+label+'</option>').join('')+'</select></label>';
      const options=this.axes.map((a,i)=>[i,this.label(i)]);
      return info+'　表示軸の寄与率合計 '+this.dims.reduce((s,i)=>s+this.axes[i][3],0).toFixed(2)+'%</p><div class="actions">'+
        (this.axes.length>2?select('caX','横軸',options,this.x)+select('caY','縦軸',options,this.y):'')+
        select('caMode','表示', [['both','両方'],['row','行のみ'],['col','列のみ']],this.mode)+'</div>'+gallery+
        (this.y===null?'<p>1軸のみです。上下の位置は行と列の区別に使っています。</p>':'')+
        '<p class="note">行同士が近いほど列の構成比が似ており、列同士も同様です。表示していない軸で差がある場合があります。行と列の点の距離だけで関連の強さは判断できません。個別の組み合わせはクロス集計の構成比と調整済み残差で確認してください。</p>'+
        sections[0]+'<p class="note">質量は全体に占める割合、貢献度はその軸を特徴づける度合いです。cos²合計が1に近いほど、原点からの距離を表示軸でよく表せています。度数が少ない点の位置は変動しやすくなります。CSVには全軸を保存します。</p>'+sections[1]+sections[2]+counts;
    }
  }
  function resultVisuals(result,config){
    const ca=config.method==='ca'?new CorrespondenceVisualizer(result,config):null;
    if(ca?.axes.length)result.graphs=[ca.chart()];
    const contextual=['descriptive','group','cross','paired'].includes(config.method);
    const names=[config.target,...config.predictors].filter(Boolean);
    const context=contextual&&names.some(k=>display.name(k)!==k)?
      '<p class="note">'+(config.method==='cross'?'行　'+named(names[1])+'　／　列　'+named(names[0]):names.map(k=>named(k)).join(' ／ '))+'</p>':'';
    const charts=result.graphs.map((g,i)=>`<figure class="result-chart">
      <div class="section-heading"><figcaption>${phrase(g.title)}</figcaption>
        <div class="chart-actions"><button type="button" data-expand-chart="${i}" aria-haspopup="dialog" aria-label="${escape(g.title)}を拡大">拡大</button>
        <button type="button" data-png="${i}">PNG保存</button></div>
      </div>
      <img data-chart="${i}" src="data:image/png;base64,${g.png}" alt="${escape(g.title)}" loading="lazy">
    </figure>`).join('');
    const gallery=charts?`<div class="result-gallery">${charts}</div>`:'';
    const sections=result.tables.map((t,i)=>{
      if(ca?.axes.length&&(i===1||i===2))t=ca.project(t);
      const compact=t.columns.length<=4&&(t.row_count??t.rows.length)<=12;
      return `<section ${t.model_key?'data-fit-table="'+escape(t.model_key)+'"':''} class="result-section result-table${compact?' compact-table':''}">
        <div class="section-heading"><h3>${phrase(t.title)}</h3><button type="button" data-csv="${i}">CSV保存</button></div>
        ${t.note?`<p class="note">${phrase(t.note)}</p>`:''}
        ${context}${table(t.columns,t.rows,200,t.highlight_rows,t.row_count,t.highlight_cells,{...t,method:config.method})}
        ${t.note_after?`<p class="note">${phrase(t.note_after)}</p>`:''}
        ${t.warning_after?`<p class="warning" role="alert">${phrase(t.warning_after)}</p>`:''}
      </section>${i===result.graph_after_table?gallery:''}`;
    });
    if(ca)return ca.render(sections,gallery);
    if(config.method==='cross'&&result.tables.some(t=>t.cross_key==='expected'))return crossVisuals(result,sections,gallery);
    if(result.model_labels){
      const start=result.tables.findIndex(t=>t.model_key);
      if(start>=0)sections.splice(start,0,'<label class="field">表示するモデルの詳細表<select id="fit-tables"><option value="">すべて</option>'+
        Object.entries(result.model_labels).map(([k,v])=>'<option value="'+escape(k)+'">'+escape(v)+'</option>').join('')+'</select></label>');
    }
    if(gallery&&result.graph_after_table===undefined)sections.push('<h3 class="gallery-title">グラフ</h3>',gallery);
    return sections.length?`<div class="result-visuals">${sections.join('')}</div>`:'';
  }
  function visibleChart(graph,index){
    const src=$('output').querySelector('img[data-chart="'+index+'"]')?.src;
    return {...graph,title:display.text(graph.title),png:src?.split(',')[1]||graph.png};
  }
  function expandChart(graph){
    const dialog=document.createElement('dialog');
    dialog.className='chart-dialog';
    dialog.setAttribute('aria-labelledby','expanded-chart-title');
    dialog.innerHTML='<div class="section-heading"><h3 id="expanded-chart-title"></h3><button type="button" autofocus>閉じる</button></div><div class="chart-image"><img></div>';
    dialog.querySelector('h3').textContent=graph.title;
    const image=dialog.querySelector('img');
    image.alt=graph.title;
    image.src='data:image/png;base64,'+graph.png;
    dialog.querySelector('button').onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }
  function renderOutput(){
    if(imported){$('output').innerHTML=batchOutput(imported.batch)+predictionOutput(imported);return;}
    renderCodeView();
    if(state.step===0){$('output').innerHTML=`<div class="empty"><h3>統計・機械学習ワークスペース</h3>
      <ol start="2" class="setup-flow"><li><b>データ読込</b>データをプレビューで確認</li><li><b>変数設定</b>変数の型と使用する列を指定</li><li><b>データの観察</b>変数の関係や予測の準備状況を確認（任意）</li><li><b>分析</b>統計処理や機械学習を実行</li></ol>
      <p class="note">ブラウザを閉じると明示的にブラウザに保存した変数ラベルを除き、データ・設定・結果は消去されます。データと変数設定はDataWorks形式、結果はCSV・PNGで保存してください。</p></div>`;return;}
    if(state.step!==3){$('output').innerHTML=state.data?dataOutput():'<div class="empty"><h3>CSVを選択してください</h3><p>読み込み後にデータ概要とプレビューを表示します。</p></div>';return;}
    let html=`<div class="tabs"><button type="button" data-view="result" aria-pressed="${state.view==='result'}">分析結果</button><button type="button" data-view="data" aria-pressed="${state.view==='data'}">データ確認</button></div>`;
    if(state.view==='data'){$('output').innerHTML=html+dataOutput();return;}
    if(!enabledVariables().length){$('output').innerHTML=html+dataOutput();return;}
    if(!state.history.length){$('output').innerHTML=html+`<div class="empty"><h3>分析結果をここに表示します</h3><p>左のメニューから分析方法と対象変数を選び、実行してください。</p></div>`;return;}
    html+=`<label for="result-history">実行履歴（${state.history.length}件／直近3件まで保持）</label><select class="history-select" id="result-history">${state.history.map(r=>`<option title="${escape(r.config.target||r.config.predictors.join('・'))}" value="${r.id}" ${r.id===state.selected?'selected':''}>${escape(r.time)} ／ ${labels[r.config.method]}${r.config.model&&['regression','classification'].includes(r.config.method)?'・'+modelLabel(r.config):''} ／ ${escape(r.config.target?display.name(r.config.target):r.config.predictors.map(display.name).join('・'))}${isCV(r.config)?' ／ '+escape(cvLabel(r.config)):''}</option>`).join('')}</select>`;
    const entry=state.history.find(r=>r.id===state.selected)||state.history.at(-1),r=entry.result;
    const dirty=entry.signature!==currentSignature();
    html+=`<div class="summary-block">${scopeBanner(entry.payload.dashboard_rows)}<span class="tag ${entry.mode}">${entry.mode==='stats'?'統計処理':'機械学習'}</span><h3 style="margin-top:12px">${labels[entry.config.method]}${['regression','classification'].includes(entry.config.method)?'｜'+modelLabel(entry.config):''}</h3><p>${phrase(conditionText(entry.config))}</p><p class="note">${escape(entry.filename)} ／ ${escape(entry.time)}</p>${dirty?'<p class="badge-dirty">表示中の結果は実行時の条件です。現在の設定で更新するには再実行してください。</p>':''}</div><div class="banner">読み込み ${r.row_count.toLocaleString()}件${r.usage_text?'<br>'+escape(r.usage_text):` ／ 使用 ${r.n.toLocaleString()}件 ／ 欠損・無限値による除外 ${r.excluded.toLocaleString()}件`}${r.cv_count?' ／ 検証 '+r.cv_count+'回':''}${r.train_count!==undefined?`<br>学習 ${r.train_count.toLocaleString()}件 ／ テスト ${r.test_count.toLocaleString()}件`:''}</div>`;
    const warnings=r.warnings.map(w=>`<p class="warning">${phrase(w)}</p>`).join('');
    if(!r.interpretation)html+=warnings;
    if(entry.config.method==='cross'&&entry.revision===state.revision)
      html+='<div class="actions"><button type="button" data-open-ca>コレスポンデンス分析で配置を見る →</button><button type="button" data-open-contingency>対数線形・RC連関モデルで詳しく分析する →</button></div>';
    if(entry.config.method==='ca'&&entry.revision===state.revision)
      html+='<div class="actions"><button type="button" data-return-cross>クロス集計で構成比と残差を確認 →</button></div>';
    html+=predictionOutput(entry);
    if(r.preprocessing.length)html+=`<details><summary>前処理の内容</summary>${r.preprocessing.map(p=>`<p class="note">${phrase(p)}</p>`).join('')}</details>`;
    html+=resultVisuals(r,entry.config);
    if(r.interpretation)html+=`<section class="result-section"><h3>分析上の注意事項</h3>${warnings}<h3>結果をどう読むか</h3><p>${phrase(r.interpretation)}</p></section>`;
    $('output').innerHTML=html;
    window.VariableLabels?.paintGraphs($('output'),r.graphs,display,entry.config);
  }

  // ── 12  保存モデルと予測・一括評価 ──────────────────────────────

  let imported=null;
  function batchForm(model){
    const names=model.features.map(f=>display.mode==='label'&&display.labels.has(f.name)?named(f.name)+'（'+escape(f.name)+'）':named(f.name)).join('、');
    return `<hr><section class="prediction-section"><h3>CSVで一括予測</h3>
      <p>予測対象　<strong>${named(model.target)}</strong></p>
      <p class="note">必要な列（CSVには元の変数名を使用）　${names}</p>
      <label class="field">予測用CSVを選択<input id="batch-file" type="file" accept=".csv,text/csv"></label>
      <p class="note">「${escape(model.target)}」列があれば、実測値と比較して${model.method==='regression'?'残差':'正誤'}と評価指標を表示します。列がなくても予測できます。</p>
      <p class="note">列順は自由です。ヘッダー付きのUTF-8・Shift_JISに対応します（10 MiB・2万行・100列・50万セルまで）。</p></section>`;
  }
  function batchEvaluation({evaluation:e,total,failed}){
    if(!e)return '';
    const excluded=total-failed-e.count;
    let html=`<section class="batch-evaluation"><h4>今回のCSVの評価　${named(e.target)}</h4>
      <p>評価対象 <strong>${e.count.toLocaleString()}件</strong> ／ 全${total.toLocaleString()}件</p>`;
    if(excluded||failed)html+=`<p class="note">評価対象外　実測値の欠損・不正など ${excluded.toLocaleString()}件 ／ 予測不可 ${failed.toLocaleString()}件</p>`;
    if(!e.count)return html+'<p class="warning">実測値と予測値の両方がそろった行がないため、評価指標は計算できません。</p></section>';
    const classification=e.method==='classification';
    const metrics=Object.entries(e.metrics);
    html+=`<div class="metric-grid">${metrics.map(([key,value])=>{
      const percent=key.endsWith('正解率');
      const display=percent&&value!==null?(value*100).toLocaleString('ja-JP',{maximumFractionDigits:2})+'%':number(value);
      return `<div><span>${escape(key)}</span><strong>${escape(display)}</strong></div>`;
    }).join('')}</div>`;
    if(classification){
      html+=`<p>正解 ${e.correct.toLocaleString()}件 ／ 不正解 ${(e.count-e.correct).toLocaleString()}件</p>`;
      if(e.unknown)html+=`<p class="warning">学習時にないカテゴリの実測値 ${e.unknown.toLocaleString()}件を不正解に含めています。</p>`;
      if(e.ranked!==undefined)html+=`<p class="note">段階別の指標と二乗重み付きκは、学習時の段階に対応する${e.ranked.toLocaleString()}件で評価します。</p>`;
      html+=`<details><summary>混同行列（行は実測、列は予測）</summary>
        ${table(['実測 ＼ 予測',...e.classes],e.matrix)}
        <p class="note">macroは実測または予測に出現したカテゴリごとの指標の単純平均です。分母が0のカテゴリは0として計算します。</p></details>`;
    }else{
      html+='<p class="note">残差 ＝ 実測値 − 予測値。正の残差は予測が実測より小さいことを示します。</p>';
      if(e.metrics['R²']===null)html+='<p class="note">R²は評価対象が1件の場合や実測値が一定の場合など、計算できないときは「—」で表示します。</p>';
    }
    return html+'</section>';
  }
  function batchOutput(batch){
    if(!batch)return '';
    const {filename,total,failed,warned,columns,preview}=batch;
    return `<section class="prediction-output"><h3>一括予測の結果</h3>
      <p>${escape(filename)} ／ 全${total.toLocaleString()}件</p>
      <div class="banner">予測済み ${(total-failed).toLocaleString()}件（うち学習範囲外 ${warned.toLocaleString()}件） ／ 予測不可 ${failed.toLocaleString()}件</div>
      ${failed?'<p class="warning">予測できなかった行は予測欄を空にし、「予測メモ」に理由を記録しました。</p>':''}
      <button class="primary" id="save-batch" type="button" ${state.busy?'disabled':''}>予測結果付きCSVを保存</button>
      ${batchEvaluation(batch)}
      <p class="note">プレビューでは予測結果を先に表示します。保存時は元の列の右側に結果を追加します。データ番号は画面表示用です。</p>
      ${table(columns,preview,20,[],total,[],{preview:true,predictionColumn:batch.evaluation?2:1,correctness:batch.evaluation?.method==='classification'})}</section>`;
  }
  function predictCSV(file){
    const entry=imported;
    if(!entry||!file||state.busy)return;
    entry.batch=null;
    operation(async()=>{
      if(file.size>10*1024*1024)throw new Error('CSVファイルは10 MiB以下にしてください。');
      const result=await request('predict_csv',{model_id:entry.config.id,content:await file.arrayBuffer()});
      entry.batch={...result,filename:file.name};
      notify('一括予測が完了しました。「予測結果付きCSVを保存」で全行を出力できます。');
    },'CSVの各行を予測しています…');
  }
  // モデルの選択・保存と個別予測の入力欄
  function modelPicker(){
    return '<hr><label class="field">学習済みモデルを取り込む<input type="file" id="open-model" accept=".json,.dwmodel"></label><p class="note">暗号化なしは .json、暗号化ありは .dwmodel を選択します。暗号化したファイルは保存時と同じブラウザ・プロファイル・サイトで開いてください。元のCSVは不要です。</p>';
  }
  function formatNotice(format){
    return format==='encrypted'
      ? '保存時と同じブラウザ・プロファイル・サイトでのみ開けます。サイトデータを消去すると復元できません。'
      : 'テキストエディタで読めるJSON形式（.json）です。別のPCやブラウザでも使えます。学習データ由来の情報を含むため、共有先にご注意ください。';
  }
  function modelSaveControls(entry,model){
    if(!['regression','classification'].includes(model.method))return '';
    const format=entry.saveFormat??(model.legacy?'encrypted':'portable');
    return `<label class="field">モデルの保存形式<select id="model-format" aria-describedby="format-note">
      <option value="portable" ${format==='portable'?'selected':''}>暗号化なし</option>
      <option value="encrypted" ${format==='encrypted'?'selected':''}>暗号化あり</option>
    </select></label><p class="note" id="format-note">${formatNotice(format)}</p>
    <button type="button" id="save-model">学習済みモデルを保存</button>`;
  }
  function predictionForm(){
    const entry=imported||selectedResult(),model=entry?.result.prediction_model;
    if(!model)return '';
    const title=labels[entry.config.method]+(['regression','classification'].includes(entry.config.method)?'・'+modelLabel(entry.config):'');
    if(entry.modelExpired)return `<hr><section class="prediction-section"><h3>新しいデータで予測</h3><p class="warning">保持できる予測モデルは全CSVで最新3件です。このデータで分析を再実行すると予測できます。</p></section>`;
    if(entry.revision!==state.revision)return `<hr><section class="prediction-section"><h3>新しいデータで予測</h3><p class="note">${escape(title)} ／ ${escape(entry.time)}</p><p class="warning">変数設定を変更したため、このモデルでは新規予測できません。分析を再実行してください。</p></section>`;
    const values=entry.predictionValues||{};
    const disabled=state.busy?'disabled':'';
    const fields=model.features.map((feature,index)=>{
      const id='new-value-'+index,value=values[feature.name]??'';
      if(feature.type==='category'||feature.type==='ordinal')return `<label class="field" for="${id}">${named(feature.name)}<select id="${id}" data-new-feature="${index}" required ${disabled}><option value="">選択してください</option>${feature.categories.map(v=>`<option value="${escape(v)}" ${v===value?'selected':''}>${escape(v)}</option>`).join('')}</select></label>`;
      return `<label class="field" for="${id}">${named(feature.name)}<input id="${id}" data-new-feature="${index}" type="number" step="any" value="${escape(value)}" required ${disabled}><small>学習時：${escape(number(feature.minimum))}〜${escape(number(feature.maximum))}</small></label>`;
    }).join('');
    return `<hr><section class="prediction-section"><h3>新しいデータで予測</h3><p class="note">モデル：${escape(title)}<br>${escape(entry.time)} ／ 目的変数：${named(model.target)}</p>${modelSaveControls(entry,model)}<p class="note">学習時と同じ説明変数に、新しい値を入力してください。</p><form id="prediction-form">${fields}<button type="submit" class="primary" ${disabled}>${state.busy?'処理中…':'新しいデータを予測'}</button></form>${entry.predictionError?`<p role="alert" class="warning">${escape(entry.predictionError)}</p>`:''}<p class="note">予測結果とモデルの評価指標は右ペインに表示します。</p></section>`;
  }
  // モデル情報と予測結果の表示
  function modelInformation(model,isImported){
    if(!['regression','classification'].includes(model.method))return '';
    const training=model.training;
    const renderTable=t=>{
      if(!Array.isArray(t?.columns)||!Array.isArray(t.rows)||!t.rows.every(Array.isArray))return '';
      return `<h4>${phrase(t.title)}</h4>${t.note?`<p class="note">${phrase(t.note)}</p>`:''}${table(t.columns,t.rows,t.rows.length,[],t.rows.length,[],t)}`;
    };
    const details=Array.isArray(model.details)?model.details:[];
    if(!details.length&&!training)return '';
    let html='<section class="result-section model-information"><h3>学習済みモデルの情報</h3>';
    if(isImported){
      html+=`<p><strong>${escape(modelLabels[model.model])}</strong>　目的変数　${named(model.target)}</p>`;
      if(Array.isArray(training?.counts)&&training.counts.every(Array.isArray)){
        html+=`<div class="file-meta">${training.counts.map(([name,value])=>`<span>${escape(name)} <strong>${escape(number(value))}</strong></span>`).join('')}</div>`;
      }
    }
    for(const t of details){
      // The analysis page already has exportable coefficient and importance tables.
      if(!isImported&&!model.ordered&&['切片と特徴量の重み','特徴量重要度'].includes(t?.title))continue;
      if(t?.title==='前処理後の特徴量'){
        html+='<details><summary>特徴量と標準化の設定</summary>'+renderTable(t)+'</details>';
      }else html+=renderTable(t);
    }
    if(isImported){
      if(Array.isArray(training?.preprocessing)){
        html+='<details><summary>学習時の前処理</summary>'+training.preprocessing.map(v=>`<p class="note">${phrase(v)}</p>`).join('')+'</details>';
      }
      if(Array.isArray(training?.tables)&&training.tables.length){
        html+='<details><summary>学習時の評価結果</summary>'+training.tables.map(renderTable).join('')+'</details>';
      }
    }
    return html+'</section>';
  }
  function predictionOutput(entry){
    const model=entry.result.prediction_model;
    if(!model)return '';
    const result=entry.predictionResult;
    const metricRows=Object.entries(model.metrics).map(([key,value])=>[key,key==='テスト正解率'&&value!==null?number(value*100)+'%':value]);
    let html=`<section class="prediction-output" aria-labelledby="prediction-title"><h3 id="prediction-title">新しいデータの予測結果</h3>`;
    if(result){
      html+=`<div class="banner"><span>${named(result.target)}の予測</span><br><strong class="prediction-value">${escape(number(result.prediction))}</strong>${result.predicted_probability!==undefined?`<p>予測カテゴリの推定確率：${escape(number(result.predicted_probability*100))}%</p>`:''}</div>`;
      html+=`<p class="note">今回入力した説明変数</p>${table(['変数','入力値'],Object.entries(result.values))}`;
      if(result.prediction_interval)html+=`<p>95%予測区間：${escape(number(result.prediction_interval.lower))} 〜 ${escape(number(result.prediction_interval.upper))}</p>`;
      if(result.probabilities)html+=`<h4>カテゴリ別の推定確率</h4>${table(['カテゴリ','推定確率'],result.probabilities.map(p=>[p.class,number(p.probability*100)+'%']),200,[],result.probabilities.length,[],{predictionRow:result.probabilities.findIndex(p=>p.class===result.prediction)})}`;
      html+=result.warnings.map(w=>`<p class="warning">${phrase(w)}</p>`).join('');
    }else html+='<p class="note">1件ずつ予測する場合は、左側の「新しいデータで予測」に説明変数の値を入力してください。</p>';
    html+=`<h4>${entry===imported?'学習時の評価指標':'モデルの評価指標'}</h4><p class="note">${escape(model.evaluation)}</p><div class="prediction-metrics">${table(['指標','値'],metricRows)}</div><p class="note">${entry.batch?.evaluation?'今回のCSVの評価は一括予測の結果に表示しています。':'個別予測では正解を入力していないため、その1件の実際の精度は計算できません。'}${model.method==='classification'?'推定確率とテスト正解率は別の指標です。':''}</p></section>`;
    return html+modelInformation(model,entry===imported);
  }
  async function runPrediction(){
    if(state.busy)return;
    const entry=imported||selectedResult(),model=entry?.result.prediction_model;
    if(!model||entry.modelExpired||entry.revision!==state.revision){notify('分析を再実行してから新規予測を行ってください。',true);return;}
    const values={};
    $('prediction-form').querySelectorAll('[data-new-feature]').forEach(el=>{values[model.features[+el.dataset.newFeature].name]=el.value;});
    entry.predictionValues=values;entry.predictionResult=null;entry.predictionError='';
    await operation(async()=>{
      try{
        entry.predictionResult=await request('predict',{model_id:model.id,values});
        if(!imported){state.selected=entry.id;state.view='result';}notify('新しいデータの予測が完了しました。');
      }catch(error){entry.predictionError=error.message;throw error;}
    },'学習済みモデルで予測しています…');
  }

  // ── 13  デスクトップ用コードの生成（Python / R） ──────────────────────────────

  // ここで作る文字列は利用者向けのコード例。ブラウザ内の分析は 09 の request から実行する。
  function pythonLiteral(value) {
    if(value===null)return 'None';
    if(typeof value==='boolean')return value?'True':'False';
    if(Array.isArray(value))return '['+value.map(pythonLiteral).join(', ')+']';
    if(typeof value==='object')return '{'+Object.entries(value).map(([key,item])=>pythonLiteral(key)+': '+pythonLiteral(item)).join(', ')+'}';
    return JSON.stringify(value);
  }

  function rLiteral(value) {
    if(value==null)return 'NULL';
    if(typeof value==='boolean')return value?'TRUE':'FALSE';
    if(Array.isArray(value))return value.length?'c('+value.map(rLiteral).join(', ')+')':'character(0)';
    if(typeof value==='object'){
      const entries=Object.entries(value);
      return 'setNames(list('+entries.map(([,v])=>rLiteral(v)).join(', ')+'), '+rLiteral(entries.map(([k])=>k))+')';
    }
    return JSON.stringify(value);
  }

  function formulaTerms(p, categorical, language, polynomial=false) {
    const quote=language==='R' ? name=>'`'+name.replace(/[\\`]/g,'\\$&')+'`' : name=>'Q('+pythonLiteral(name)+')';
    const term=name=>language==='Python'&&categorical.includes(name)?'C('+quote(name)+')':quote(name);
    const terms=(p.predictors??[]).map(term);
    if(polynomial){
      for(const [name,degree] of Object.entries(p.degrees??{})){
        for(let i=2;i<=degree;i++)terms.push('I('+quote(name)+'^'+i+')');
      }
    }else{
      for(const [a,b] of p.interactions??[])terms.push(term(a)+':'+term(b));
      const degrees={...Object.fromEntries((p.squares??[]).map(name=>[name,2])),...p.degrees};
      for(const [name,degree] of Object.entries(degrees)){
        for(let i=2;i<=degree;i++)terms.push('I('+quote(name)+(language==='R'?'^':' ** ')+i+')');
      }
    }
    return terms.join(' + ');
  }

  // Python の交差検証と分割表モデルのコード例
  function pythonCV(p,setup,orderedFit,estimator,args,newFrame){
    const cls=p.method==='classification',splitter=cls&&p.cv_split!=='plain'?'StratifiedKFold':'KFold';
    const fit=p.ordered?`levels = np.sort(y_train.unique())
if len(levels) != y.nunique(): raise ValueError("学習データには全段階が必要です。")
if y_test is not None and y_test.nunique() < len(levels): print("検証データにない段階", np.setdiff1d(levels,y_test))
z = preprocess.fit_transform(x_train)
${orderedFit}
probs = probabilities(x_test)
predicted = levels[probs.argmax(axis=1)]`:`model = make_pipeline(preprocess, ${estimator}(${args}))
model.fit(x_train, y_train)
predicted = model.predict(x_test)`;
    const body=setup+fit;
    return `from sklearn.model_selection import ${splitter}
from sklearn.metrics import cohen_kappa_score
from scipy.stats import spearmanr

def evaluate(x_train, x_test, y_train, y_test):
${body.trim().split('\n').map(line=>'    '+line).join('\n')}
${newFrame?'    if y_test is None: return None, '+(p.ordered?'probs':'predicted'):''}
${cls?`    report = classification_report(y_test, predicted, output_dict=True, zero_division=0)
    scores = dict(accuracy=report["accuracy"], **report["macro avg"])
    del scores["support"]${p.ordered||p.ordinal_evaluation?`
${p.ordered?'':`    values = pd.to_numeric(model.classes_)
    levels = np.sort(values)
    probs = model.predict_proba(x_test)[:, np.argsort(values)]`}
    all_levels = np.unique(pd.to_numeric(y))
    aligned = np.zeros((len(y_test), len(all_levels)))
    aligned[:, np.searchsorted(all_levels, levels)] = probs
    levels, probs = all_levels, aligned
    a = np.searchsorted(levels, pd.to_numeric(y_test))
    b = np.searchsorted(levels, pd.to_numeric(predicted))
    delta = b-a
    dist = probs.cumsum(axis=1)[:, :-1] - (a[:, None] <= np.arange(len(levels)-1))
    scores.update(MAE=np.mean(abs(delta)), RMSE=np.mean(delta**2)**.5,
                  within1=np.mean(abs(delta)<=1), RPS=np.mean(dist**2),
                  linear_kappa=cohen_kappa_score(a,b,labels=np.arange(len(levels)),weights="linear"),
                  quadratic_kappa=cohen_kappa_score(a,b,labels=np.arange(len(levels)),weights="quadratic"),
                  Spearman=spearmanr(a,b).statistic, over=np.mean(delta>0), under=np.mean(delta<0))`:''}`:`    scores = dict(R2=r2_score(y_test,predicted) if y_test.nunique()>1 else np.nan,
                  RMSE=mean_squared_error(y_test,predicted)**.5, MAE=mean_absolute_error(y_test,predicted))`}
    return scores${newFrame?', '+(p.ordered?'probs':'predicted'):''}

rng = np.random.RandomState(${p.seed})
rows = []
for repeat in range(${p.evaluation==='repeated'?p.repeats:1}):
    cv = ${splitter}(n_splits=${p.folds}, shuffle=True, random_state=rng)
    for train, valid in cv.split(x, y):
        rows.append(evaluate(x.iloc[train], x.iloc[valid], y.iloc[train], y.iloc[valid])${newFrame?'[0]':''})
scores = pd.DataFrame(rows)
print(scores.agg(["mean", "std", "count"]).T)
scores.plot.box(subplots=True, layout=(-1, 3), figsize=(10, 9), showmeans=True)
plt.tight_layout()
plt.show()${newFrame?'\n'+newFrame+'# 全件で再学習して予測\nprint(evaluate(x, new, y, None)[1])':''}`;
  }

  function contingencyExample(p,language){
    const ranks=p.models.filter(k=>k.startsWith('rc')).map(k=>Number(k.slice(2)));
    const log=p.models.filter(k=>!k.startsWith('rc'));
    const score=k=>p.score_mode==='custom'?p[k].split(/[,，、]/).map(Number):p.score_mode;
    if(language==='Python'){
      const q=pythonLiteral;
      const lines=['# DataWorks の python フォルダをモジュール検索パスに追加してください。',
        'from stats_program.statistical_dataset import StatisticalDataset',
        'from stats_program.loglinear_analyzer import LogLinearAnalyzer',
        'from stats_program.rc_association_analyzer import RCAssociationAnalyzer',
        'dataset = StatisticalDataset(data, y='+q(p.target)+', x=items)'];
      if(log.length)lines.push('log = LogLinearAnalyzer(dataset, models='+q(log)+',',
        '    row_scores='+q(score('row_scores'))+', column_scores='+q(score('column_scores'))+',',
        '    residual_adjustment='+q(p.residual_adjustment)+')','log.analyze().print_results()');
      if(ranks.length)lines.push('rc = RCAssociationAnalyzer(dataset, dimensions='+q(ranks)+', max_iter='+q(p.rc_max_iter)+', n_starts='+q(p.rc_starts)+')','rc.analyze().print_results()');
      return lines.join('\n');
    }
    const vars=[p.predictors[0],p.target,...p.predictors.slice(1)];
    const lines=['counts <- table('+vars.map((v,i)=>'ABC'[i]+' = data[['+rLiteral(v)+']]').join(', ')+')','print(counts)','cells <- as.data.frame(counts)'];
    for(const k of log){
      let formula=({independence:'A + B',saturated:'A * B',linear_by_linear:'A + B + I(u*v)'})[k];
      if(!formula)formula=k.match(/[ABC]+/g).map(term=>[...term].join(' * ')).join(' + ');
      if(k==='linear_by_linear'){
        for(const [v,axis,key] of [['u','A','row_scores'],['v','B','column_scores']]){
          const s=p.score_mode==='custom'?rLiteral(score(key)):p.score_mode==='numeric'?'as.numeric(levels(cells$'+axis+'))':'seq_along(levels(cells$'+axis+'))';
          lines.push('cells$'+v+' <- '+s+'[as.integer(cells$'+axis+')]');
        }
      }
      lines.push('# '+k,'fit <- glm(Freq ~ '+formula+', data=cells, family=poisson())','print(c(deviance=deviance(fit), df=df.residual(fit), AIC=AIC(fit), BIC=-2*as.numeric(logLik(fit))+fit$rank*log(sum(counts))))');
      if(['independence','linear_by_linear'].includes(k))lines.push('if (df.residual(fit)>0) {',
        '  ps <- 2*pnorm(-abs(rstandard(fit, type="pearson")))',
        '  print(array(p.adjust(ps, method='+rLiteral(p.residual_adjustment)+'), dim(counts), dimnames(counts)))','}');
    }
    for(const d of ranks)lines.push('print(logmult::rc(counts, nd='+d+', weighting="none"))');
    return lines.join('\n');
  }
  // [Python] 手法別のコード例
  function pythonExample(entry, categorical, count) {
    const p=entry.payload, method=p.method;
    const q=pythonLiteral, group=p.predictors?.[0], seed=p.seed??42;
    const prediction=entry.predictionResult;
    const newFrame=prediction?'new = pd.DataFrame(['+q(entry.predictionValues)+'])\nfor name in numeric: new[name] = new[name].astype(float)\n':'';
    switch(method){
      case 'efa':
        return count>0?`from statsmodels.multivariate.factor import Factor

# DataWorksで抽出された因子数を指定。収束・回転の既定値はライブラリに従います。
fit = Factor(data[items], n_factor=${count}, method="pa").fit()
${count>1?p.rotation==='varimax'?'fit.rotate("varimax")\n':'fit.rotate("promax")\nprint(fit.rotation_matrix.T @ fit.rotation_matrix)  # 因子間相関\n':''}print(pd.DataFrame(fit.loadings, index=items))
print(pd.Series(fit.communality, index=items, name="共通性"))`:
          'print("DataWorksでは因子を抽出していません。因子数を見直してください。")';
      case 'descriptive':
        if(p.categorical)return `counts = data[${q(p.target)}].value_counts()
print(pd.DataFrame({'度数': counts, '割合（%）': counts * 100 / counts.sum()}))
print(counts[counts == counts.max()].index.tolist())`;
        if(p.ordinal)return `items = ${q([p.target,...p.predictors])}
levels = ${p.levels?.trim()?q(p.levels.split(/[,、]/).map(Number)):'sorted(data[items].stack().unique())'}
shares = {}
for name in items:
    x = data[name].dropna()
    counts = x.value_counts().reindex(levels, fill_value=0)
    pct = 100 * counts / len(x)
    shares[name] = pct
    print(name, len(x), "欠損", len(data)-len(x))
    print(pd.DataFrame({"度数": counts, "割合": pct, "累積割合": pct.cumsum()}))
    print([levels[counts.cumsum().searchsorted(len(x)*p)] for p in (.25,.5,.75)])
    print("最頻値", counts[counts == counts.max()].index.tolist())
    ${p.moments?'print(x.mean(), x.std(), x.var())':''}
pd.DataFrame(shares).T.plot.barh(stacked=True)
plt.show()`;
        return `x = data[${q(p.target)}]
print(x.describe())
print("分散", x.var(), "歪度", x.skew(), "尖度", x.kurt())  # pandasの補正あり推定
plt.hist(x, bins=${q(p.bins??'auto')})
plt.xlabel(x.name)
plt.show()`;
      case 'correlation': {
        const kind=p.correlation_type??'pearson';
        const controls=p.controls??[];
        return `# pip install pingouin
import pingouin as pg

print(data[items].corr(method=${q(kind)}))
print(pg.pairwise_corr(data[items], method=${q(kind)}, nan_policy="pairwise"))
${controls.length?`controls = ${q(controls)}
# 偏相関には全対象変数・統御変数が揃う行だけを使用
print(pg.pairwise_corr(data[items + controls].dropna(), columns=items, covar=controls, method=${q(kind)}))`:''}`.trimEnd();
      }
      case 'paired':
        if(p.paired_test==='sign')return `from scipy.stats import binomtest
a, b = data[${q(p.target)}], data[${q(group)}]
print(pd.crosstab(a, b))
if (a != b).any():
    print(binomtest(int((b > a).sum()), int((a != b).sum())))`;
        if(p.paired_test==='friedman')return `from scipy.stats import friedmanchisquare, binomtest
from itertools import combinations
from statsmodels.stats.multitest import multipletests
x = data[${q([p.target,...p.predictors])}]
test = friedmanchisquare(*x.to_numpy().T)
print(test, "W", test.statistic / (len(x)*(x.shape[1]-1)))
${p.posthoc?`pairs = list(combinations(x, 2))
ps = [binomtest(int((x[b]>x[a]).sum()), int((x[b]!=x[a]).sum())).pvalue if (x[b]!=x[a]).any() else 1 for a,b in pairs]
for (a,b), adj in zip(pairs, multipletests(ps, method="holm")[1]):
    print(a, b, adj if (x[b]!=x[a]).any() else None)`:''}`;
        return `from scipy.stats import wilcoxon

difference = data[${q(group)}] - data[${q(p.target)}]
${p.difference_decimals!==undefined&&p.difference_decimals!==''&&p.difference_decimals!==null?`difference = difference.round(${p.difference_decimals})\n`:''}print(difference.describe())
# exact/近似/置換の選択はSciPyの既定値に従います。
if difference.ne(0).any():
    print(wilcoxon(difference))
else:
    print("すべての差が0です。")`;
      case 'cross':
        return `from scipy.stats import chi2_contingency, norm
from scipy.stats.contingency import association

counts = pd.crosstab(data[${q(group)}], data[${q(p.target)}])
print(counts)
print(100 * counts.div(counts.sum(axis=1), axis=0))
print(100 * counts.div(counts.sum(axis=0), axis=1))
test = chi2_contingency(counts, correction=False)
print(test)
expected = test[3]
total = expected.sum()
z = (counts.to_numpy() - expected) / (expected * (1 - expected.sum(axis=1, keepdims=True)/total) * (1 - expected.sum(axis=0)/total))**0.5
ps = 2 * norm.sf(abs(z))
from statsmodels.stats.multitest import multipletests
holm = multipletests(ps.ravel(), method="holm")[1].reshape(ps.shape)
print(pd.DataFrame(ps, index=counts.index, columns=counts.columns))
print(pd.DataFrame(holm, index=counts.index, columns=counts.columns))
print("Cramér V", association(counts, method="cramer"))${entry.schema.filter(v=>v.type==='ordinal'&&[group,p.target].includes(v.name)).length===2?`
from scipy.stats import kendalltau, somersd
from statsmodels.stats.contingency_tables import Table
for variant in ("b","c"):
    print(kendalltau(data[${q(group)}], data[${q(p.target)}], variant=variant))
print(somersd(counts.to_numpy()), somersd(counts.to_numpy().T))
print(Table(counts.to_numpy(), shift_zeros=False).test_ordinal_association())`:''}`;
      case 'group': {
        const method=p.group_test??'welch';
        if(method==='jt')return `from scipy.stats import kendalltau, mannwhitneyu
from itertools import combinations
groups = [s.to_numpy() for _, s in data.groupby(${q(group)}, sort=True)[${q(p.target)}]]
print("J", sum(mannwhitneyu(b, a, method="asymptotic").statistic for a,b in combinations(groups, 2)))
print(kendalltau(data[${q(group)}], data[${q(p.target)}], method="asymptotic", alternative=${q(p.direction??'two-sided')}))`;
        const call={welch:'print(pg.welch_anova(data=data, dv=target, between=group))\nprint(pg.pairwise_gameshowell(data=data, dv=target, between=group))',
          t_test:"import numpy as np\na, b = samples\nsd = np.sqrt(((len(a)-1)*a.var(ddof=1)+(len(b)-1)*b.var(ddof=1))/(len(a)+len(b)-2))\nfor name, equal in [(\"Student\", True), (\"Welch\", False)]:\n    test = stats.ttest_ind(a, b, equal_var=equal)\n    diff = a.mean() - b.mean()\n    print(name, test, diff, test.confidence_interval(), \"d\", diff/sd,\n          \"r\", test.statistic/np.sqrt(test.statistic**2 + test.df))",
          kruskal:'print(stats.kruskal(*samples))'+(p.dunn!==false?'\nprint(sp.posthoc_dunn(data, val_col=target, group_col=group, p_adjust="holm"))':''),
          mann_whitney:'print(stats.mannwhitneyu(*samples))',
          brunner_munzel:'print(stats.brunnermunzel(*samples, distribution="t"))'}[method];
        return `${method==='welch'?'# pip install pingouin\nimport pingouin as pg':method==='kruskal'&&p.dunn!==false?'# pip install scikit-posthocs\nimport scikit_posthocs as sp\nfrom scipy import stats':'from scipy import stats'}

target, group = ${q(p.target)}, ${q(group)}
groups = data.groupby(group)[target]
print(groups.describe())
${method==='welch'?'':'samples = [values.to_numpy() for _, values in groups]\n'}${call}`;
      }
      case 'pca':
        return `from sklearn.decomposition import PCA

x = data[items]
z = (x - x.mean()) / x.std()
model = PCA()
scores = model.fit_transform(z)
ratio = model.explained_variance_ratio_
print(pd.DataFrame({"固有値": model.explained_variance_, "寄与率": ratio, "累積寄与率": ratio.cumsum()}))
print(pd.DataFrame(model.components_.T * model.explained_variance_**0.5, index=items))  # 主成分負荷量
print(pd.DataFrame(model.components_.T, index=items))  # 主成分係数（標準化した変数の重み）
plt.scatter(scores[:, 0], scores[:, 1]) if scores.shape[1] > 1 else plt.plot(scores[:, 0])
plt.xlabel("主成分1")
plt.show()`;
      case 'multinomial_logit':
        return `import numpy as np
import statsmodels.api as sm
response = data[${q(p.target)}].astype(str)
levels = [${q(p.reference)}] + sorted(set(response) - {${q(p.reference)}})
X = pd.get_dummies(data[items], drop_first=True, dtype=float)
fit = sm.MNLogit(pd.Categorical(response, categories=levels).codes.astype(int), sm.add_constant(X.to_numpy())).fit()
print(levels, X.columns)
print(fit.summary())
print(np.exp(fit.params))
print(pd.DataFrame(fit.predict(), columns=levels))${prediction?'\n'+newFrame+'matrix = pd.get_dummies(pd.concat([data[items], new[items]], ignore_index=True), drop_first=True, dtype=float)\nprint(pd.DataFrame(fit.predict(sm.add_constant(matrix[X.columns].tail(1).to_numpy(), has_constant="add")), columns=levels))':''}`;
      case 'ordinal_logit':
        return `import numpy as np
from statsmodels.miscmodels.ordinal_model import OrderedModel
y = pd.Categorical(data[${q(p.target)}], ordered=True)
X = pd.get_dummies(data[items], drop_first=True, dtype=float)
fit = OrderedModel(y.codes, X.to_numpy(), distr="logit").fit(method="bfgs", maxiter=300)
print(fit.summary())
print("OR", np.exp(fit.params[:X.shape[1]]), X.columns)
print("閾値", fit.model.transform_threshold_params(fit.params)[1:-1])
print(pd.DataFrame(fit.predict(), columns=y.categories))${prediction?'\n'+newFrame+'matrix = pd.get_dummies(pd.concat([data[items], new[items]], ignore_index=True), drop_first=True, dtype=float)\nprint(pd.DataFrame(fit.predict(matrix[X.columns].tail(1).to_numpy()), columns=y.categories))':''}`;
      case 'glm':
        return `import statsmodels.api as sm
from statsmodels.genmod import families
y = ${p.family==='binomial'?'(data['+q(p.target)+'] == '+q(p.event)+').astype(int)':'data['+q(p.target)+']'}
X = pd.get_dummies(data[items], drop_first=True, dtype=float)
fit = sm.GLM(y, sm.add_constant(X), family=families.${({gaussian:'Gaussian()',binomial:'Binomial()',gamma:'Gamma(link=families.links.Log())',poisson:'Poisson()'})[p.family]}).fit()
print(fit.summary())`;
      case 'binary_logit':
        return `import numpy as np
import statsmodels.api as sm
y = (data[${q(p.target)}] == ${q(p.event)}).astype(int)
X = pd.get_dummies(data[items], drop_first=True, dtype=float)
fit = sm.Logit(y, sm.add_constant(X)).fit()
print(fit.summary())
print(np.exp(pd.concat([fit.params.rename('OR'), fit.conf_int()], axis=1)))`;
      case 'ols': {
        const formula='Q('+q(p.target)+') ~ '+formulaTerms(p,categorical,'Python');
        return `import statsmodels.formula.api as smf

${p.center_numeric?'means = data[numeric].mean()\ndata[numeric] = data[numeric] - means\n':''}model = smf.ols(${q(formula)}, data=data).fit()
print(model.summary())${prediction?'\n'+newFrame+(p.center_numeric?'new[numeric] = new[numeric] - means\n':'')+'print(model.get_prediction(new).summary_frame())':''}`;
      }
      case 'cluster':
        return `from sklearn.cluster import KMeans
from sklearn.preprocessing import StandardScaler
from sklearn.metrics import silhouette_score

x = pd.get_dummies(data[items], columns=${q(categorical)}, dtype=float)
z = StandardScaler().fit_transform(x)
model = KMeans(n_clusters=${p.clusters??3}, n_init=10, random_state=${seed}).fit(z)
print(pd.Series(model.labels_).value_counts().sort_index())
print(pd.DataFrame(model.cluster_centers_, columns=x.columns))
# ここでは全件でシルエットを評価します。
if 1 < len(set(model.labels_)) < len(z):
    print("シルエット", silhouette_score(z, model.labels_))`;
      case 'regression':
      case 'classification': {
        const cls=method==='classification';
        const model=p.model??(cls?'logistic':'linear');
        const [module,estimator,args]={
          ordered_logit:['linear_model','LogisticRegression',''],ordered_probit:['linear_model','LogisticRegression',''],
          linear:['linear_model','LinearRegression',''],
          knn:['neighbors','KNeighborsRegressor',`n_neighbors=${Number(p.n_neighbors||5)}, algorithm="kd_tree"`],
          ridge:['linear_model','Ridge',`alpha=${Number(p.alpha||1)}`],
          logistic:['linear_model','LogisticRegression','max_iter=2000'],
          tree:['tree',cls?'DecisionTreeClassifier':'DecisionTreeRegressor',`max_depth=${p.max_depth||10}, random_state=${seed}`],
          forest:['ensemble',cls?'RandomForestClassifier':'RandomForestRegressor',`n_estimators=${p.n_estimators??100}, max_depth=${p.max_depth||10}, max_features=${q(p.max_features??'sqrt')}, random_state=${seed}`],
          boosting:['ensemble',cls?'GradientBoostingClassifier':'GradientBoostingRegressor',`n_estimators=${p.n_estimators??100}, max_depth=${p.max_depth||3}, learning_rate=${p.learning_rate||.1}, random_state=${seed}`],
          svm:['svm','SVC',`probability=True, random_state=${seed}`]
        }[model];
        const steps=p.degrees??{}, scale=p.scale!==false;
        const modes=p.ml_modes??{}, encoded=Object.values(modes).some(m=>m!=='numeric');
        const orderedFit=p.ordered?(model.startsWith('ordered_')?`from statsmodels.miscmodels.ordinal_model import OrderedModel
from scipy.linalg import qr
centered = z-z.mean(axis=0)
keep = qr(centered, pivoting=True, mode="economic")[2][:np.linalg.matrix_rank(centered)]
fit = OrderedModel(np.searchsorted(levels, y_train), z[:, keep], distr="${model==='ordered_probit'?'probit':'logit'}").fit(method="bfgs", maxiter=300, disp=False)
def probabilities(frame):
    return fit.predict(preprocess.transform(frame)[:, keep])`:`from scipy.optimize import isotonic_regression
models = [${estimator}(${args}).fit(z, y_train > v) for v in levels[:-1]]
def probabilities(frame):
    X = preprocess.transform(frame)
    above = np.column_stack([m.predict_proba(X)[:,1] for m in models])
    above = np.array([isotonic_regression(row, increasing=False).x for row in above])
    return -np.diff(above, axis=1, prepend=1., append=0.)`):'';
        const prep=(p.predictors??[]).map(name=>{
          if(modes[name]==='cumulative')return '    (FunctionTransformer(lambda a: (a.to_numpy() >= np.sort(x_train['+q(name)+'].unique())[1:]).astype(float)), '+q([name])+'),';
          if(categorical.includes(name)||modes[name]==='onehot')return '    (OneHotEncoder(handle_unknown="ignore", sparse_output=False), '+q([name])+'),';
          const degree=steps[name]??1;
          const power='PolynomialFeatures('+degree+', include_bias=False)';
          const transform=degree>1?(scale?'make_pipeline('+power+', StandardScaler())':power):scale?'StandardScaler()':'"passthrough"';
          return '    ('+transform+', '+q([name])+'),';
        });
        const header=`from sklearn.compose import make_column_transformer
from sklearn.pipeline import make_pipeline
import numpy as np
from sklearn.preprocessing import FunctionTransformer, OneHotEncoder
from sklearn.preprocessing import ${[categorical.length?'OneHotEncoder':'',Object.values(steps).some(d=>d>1)?'PolynomialFeatures':'',scale?'StandardScaler':''].filter(Boolean).join(', ')||'StandardScaler'}
${isCV(p)?'':'from sklearn.model_selection import train_test_split'}
from sklearn.${module} import ${estimator}
from sklearn.metrics import ${cls?'classification_report, confusion_matrix':'r2_score, mean_squared_error, mean_absolute_error'}

x, y = data[items], data[${q(p.target)}]
`;
        const setup=`${encoded?`maps = {}
for name, mode in ${q(modes)}.items():
    if mode in ("ordinal", "rank"):
        x = x_train[name]
        lv = np.sort(x.unique())
        scores = np.arange(len(lv)) if mode == "ordinal" else x.rank().groupby(x).first().sort_index().to_numpy()
        maps[name] = (lv, scores)
def encode(frame):
    frame = frame.copy()
    for name, (lv, scores) in maps.items():
        frame[name] = np.interp(frame[name], lv, scores)
    return frame
x_train, x_test = encode(x_train), encode(x_test)
`:''}preprocess = make_column_transformer(
${prep.join('\n')}
)
`;
        if(isCV(p))return header+pythonCV(p,setup,orderedFit,estimator,args,newFrame);
        return `${header}x_train, x_test, y_train, y_test = train_test_split(
    x, y, test_size=${p.test_fraction??.2}, random_state=${seed}${cls&&p.holdout_split!=='plain'?', stratify=y':''}
)
${setup}${p.ordered?`levels = np.sort(y_train.unique())
if len(levels) != y.nunique(): raise ValueError("学習データには全段階が必要です。")
if y_test.nunique() < len(levels): print("テストデータにない段階", np.setdiff1d(levels,y_test))
z = preprocess.fit_transform(x_train)
${orderedFit}
from sklearn.metrics import cohen_kappa_score
probs = probabilities(x_test)
a = np.searchsorted(levels, y_test)
b = probs.argmax(axis=1)
print(confusion_matrix(a,b,labels=np.arange(len(levels))))
print(classification_report(a,b,zero_division=0))
print("MAE", np.mean(abs(b-a)), "RMSE", np.mean((b-a)**2)**.5)
print("±1", np.mean(abs(b-a)<=1), "QWK", cohen_kappa_score(a,b,labels=np.arange(len(levels)),weights="quadratic"))
print("RPS", np.mean((probs.cumsum(axis=1)[:,:-1]-(a[:,None]<=np.arange(len(levels)-1)))**2))${prediction?'\n'+newFrame+'print(pd.DataFrame(probabilities('+(encoded?'encode(new)':'new')+'), columns=levels))':''}`:`model = make_pipeline(preprocess, ${estimator}(${args}))
model.fit(x_train, y_train)
predicted = model.predict(x_test)
${cls?'print(confusion_matrix(y_test, predicted))\nprint(classification_report(y_test, predicted, zero_division=0))':'print("R²", r2_score(y_test, predicted))\nprint("RMSE", mean_squared_error(y_test, predicted)**0.5)\nprint("MAE", mean_absolute_error(y_test, predicted))'}${prediction?'\n'+newFrame+(encoded?'new = encode(new)\n':'')+'print(model.predict(new))'+(cls?'\nprint(model.predict_proba(new))':''):''}`}`;
      }
    }
  }



  // [R] 手法別のコード例
  function rExample(entry, categorical, count) {
    const p=entry.payload, method=p.method, q=rLiteral;
    const group=p.predictors?.[0], seed=p.seed??42;
    const newFrame=entry.predictionResult?'\nnew <- as.data.frame('+q(entry.predictionValues)+', check.names = FALSE)\nnew[numeric] <- lapply(new[numeric], as.numeric)\n':'';
    switch(method){
      case 'efa':
        return count>0?`# DataWorkssで抽出された因子数を使用。収束・回転の既定値はpsychに従います。
x <- na.omit(data[items])
result <- fa(
  x,
  nfactors = ${count},
  fm = "pa",
  rotate = "${count>1?(p.rotation??'promax'):'none'}",
  scores = "none"
)
print(result$loadings, cutoff = 0)
${count>1&&p.rotation!=='varimax'?'print(result$Phi)\n':''}print(result$communality)`:
          'print("DataWorkssでは因子を抽出していません。因子数を見直してください。")';
      case 'descriptive':
        if(p.categorical)return `counts <- table(data[[${q(p.target)}]])
print(cbind(counts, 100 * prop.table(counts)))
print(names(counts)[counts == max(counts)])`;
        if(p.ordinal)return `items <- ${q([p.target,...p.predictors])}
lev <- ${p.levels?.trim()?q(p.levels.split(/[,、]/).map(Number)):'sort(unique(unlist(data[items])))'}
shares <- lapply(items, function(name) {
  x <- na.omit(data[[name]])
  n <- table(factor(x, levels=lev))
  pct <- 100 * prop.table(n)
  print(name)
  print(cbind(n, pct, cumsum(pct)))
  print(lev[quantile(match(x, lev), c(.25,.5,.75), type=1)])
  print(lev[n == max(n)])
  ${p.moments?'print(c(mean(x), sd(x), var(x)))':''}
  pct
})
barplot(do.call(cbind, shares), horiz=TRUE, names.arg=items, legend.text=lev)`;
        return `x <- data[[${q(p.target)}]]
print(summary(x))
print(c(sd = sd(x), variance = var(x), IQR = IQR(x)))
# 自動階級幅や端点の扱いはhistの既定値に従います。
hist(x, breaks = ${q(p.bins==null||p.bins==='auto'?'Sturges':p.bins)}, xlab = ${q(p.target)})`;
      case 'cross':
        return `counts <- table(data[[${q(group)}]], data[[${q(p.target)}]])
test <- chisq.test(counts, correct = FALSE)
print(counts)
print(100 * prop.table(counts, 1))
print(100 * prop.table(counts, 2))
print(test$expected)
print(test)
print(test$stdres)
ps <- 2 * pnorm(-abs(test$stdres))
print(ps)
print(array(p.adjust(as.vector(ps), method="holm"), dim(ps), dimnames(ps)))${entry.schema.filter(v=>v.type==='ordinal'&&[group,p.target].includes(v.name)).length===2?`
print(DescTools::GoodmanKruskalGamma(counts))
print(DescTools::KendallTauB(counts))
print(DescTools::StuartTauC(counts))
print(DescTools::SomersDelta(counts, direction="row"))
print(DescTools::SomersDelta(counts, direction="column"))`:''}`;
      case 'correlation': {
        const kind=p.correlation_type??'pearson', controls=p.controls??[];
        return `# p値の近似法や欠損処理の詳細はpsychの既定値に従います。
result <- psych::corr.test(data[items], method = ${q(kind)}, adjust = "none")
print(result$r)
print(result$p)
${controls.length?`# 偏相関には全対象変数・統御変数が揃う行だけを使用
controls <- ${q(controls)}
x <- na.omit(data[c(items, controls)])
for (pair in combn(items, 2, simplify = FALSE)) {
  print(pair)
  print(ppcor::pcor.test(x[[pair[1]]], x[[pair[2]]], x[controls], method = ${q(kind)}))
}`:''}`.trimEnd();
      }
      case 'paired':
        if(p.paired_test==='sign')return `a <- data[[${q(p.target)}]]
b <- data[[${q(group)}]]
print(table(a, b))
if (any(a != b)) print(binom.test(sum(b > a), sum(b != a)))`;
        if(p.paired_test==='friedman')return `x <- data[${q([p.target,...p.predictors])}]
test <- friedman.test(as.matrix(x))
print(test)
print(test$statistic/(nrow(x)*(ncol(x)-1)))
${p.posthoc?`pairs <- combn(names(x), 2, simplify=FALSE)
ps <- sapply(pairs, function(pair) {
  d <- x[[pair[2]]] - x[[pair[1]]]
  if (any(d != 0)) binom.test(sum(d > 0), sum(d != 0))$p.value else NA_real_
})
print(data.frame(pair=sapply(pairs, paste, collapse=" / "), p=p.adjust(ps, "holm", n=length(pairs))))`:''}`;
        return `difference <- data[[${q(group)}]] - data[[${q(p.target)}]]
${p.difference_decimals!==undefined&&p.difference_decimals!==''&&p.difference_decimals!==null?`difference <- round(difference, ${p.difference_decimals})\n`:''}print(summary(difference))
# exactと近似の選択はRの既定値に従います。
if (any(difference != 0)) print(wilcox.test(difference, correct = FALSE))`;
      case 'group': {
        const method=p.group_test??'welch';
        if(method==='jt')return `print(clinfun::jonckheere.test(data[[${q(p.target)}]], data[[${q(group)}]], alternative=${q(({greater:'increasing',less:'decreasing'})[p.direction]??'two.sided')}))`;
        const call={
          welch:'print(oneway.test(y ~ group, data = x))\nprint(rstatix::games_howell_test(x, y ~ group))',
          t_test:"samples <- split(x$y, x$group)\na <- samples[[1]]\nb <- samples[[2]]\nsd_pool <- sqrt(((length(a)-1)*var(a)+(length(b)-1)*var(b))/(length(a)+length(b)-2))\nfor (equal in c(TRUE, FALSE)) {\n  fit <- t.test(a, b, var.equal = equal)\n  print(fit)\n  print(c(d = (mean(a)-mean(b))/sd_pool, r = unname(fit$statistic/sqrt(fit$statistic^2 + fit$parameter))))\n}",
          kruskal:'print(kruskal.test(y ~ group, data = x))'+(p.dunn!==false?'\nprint(rstatix::dunn_test(x, y ~ group, p.adjust.method = "holm"))':''),
          mann_whitney:'print(wilcox.test(y ~ group, data = x))',
          brunner_munzel:'samples <- split(x$y, x$group)\nprint(lawstat::brunner.munzel.test(samples[[1]], samples[[2]]))'
        }[method];
        return `x <- data.frame(y = data[[${q(p.target)}]], group = factor(data[[${q(group)}]]))
print(by(x$y, x$group, summary))
${call}
boxplot(y ~ group, data = x, ylab = ${q(p.target)})`;
      }
      case 'pca':
        return `result <- prcomp(data[items], scale. = TRUE)
print(summary(result))
print(sweep(result$rotation, 2, result$sdev, "*"))  # 主成分負荷量
print(result$rotation)  # 主成分係数（標準化した変数の重み）
print(result$x)
plot(result, type = "lines")`;
      case 'multinomial_logit':
        return `response <- relevel(factor(data[[${q(p.target)}]]), ref=${q(p.reference)})
fit <- nnet::multinom(response ~ ., data=data[items], Hess=TRUE, maxit=300)
print(summary(fit))
print(exp(coef(fit)))
print(predict(fit, type="probs"))${newFrame?newFrame+'print(predict(fit, newdata=new, type="probs"))':''}`;
      case 'ordinal_logit':
        return `response <- ordered(data[[${q(p.target)}]])
fit <- MASS::polr(response ~ ., data=data[items], method="logistic", Hess=TRUE)
print(summary(fit))
print(exp(coef(fit)))
print(fit$zeta)
print(predict(fit, type="probs"))${newFrame?newFrame+'print(predict(fit, newdata=new, type="probs"))':''}`;
      case 'glm':
        return `response <- ${p.family==='binomial'?'as.integer(data[['+q(p.target)+']] == '+q(p.event)+')':'data[['+q(p.target)+']]'}
fit <- glm(response ~ ., data=data[items], family=${p.family==='gamma'?'Gamma(link="log")':p.family+'()'})
print(summary(fit))
print(confint.default(fit))`;
      case 'binary_logit':
        return `response <- as.integer(data[[${q(p.target)}]] == ${q(p.event)})
fit <- glm(response ~ ., data = data[items], family = binomial())
print(summary(fit))
print(exp(cbind(OR = coef(fit), confint.default(fit))))`;
      case 'ols':
        return `${p.center_numeric?'means <- colMeans(data[numeric])\ndata[numeric] <- sweep(data[numeric], 2, means)\n':''}fit <- lm(as.formula(${q(formulaTerms({predictors:[p.target]},[],'R')+' ~ '+formulaTerms(p,categorical,'R'))}), data = data)
print(summary(fit))
plot(fit, which = 1)${newFrame?p.center_numeric?newFrame+'new[numeric] <- sweep(new[numeric], 2, means)\nprint(predict(fit, new, interval = "prediction"))':newFrame+'print(predict(fit, new, interval = "prediction"))':''}`;
      case 'cluster':
        return `# Rのkmeansでは初期値・既定の最適化法がDataWorksと異なります。
set.seed(${seed % 2147483647})
x <- model.matrix(~ . - 1, data = data[items])
z <- scale(x[, apply(x, 2, sd) > 0, drop = FALSE])
fit <- kmeans(z, centers = ${p.clusters??3}, nstart = 10)
print(fit$centers)
print(table(fit$cluster))
# ここでは全件でシルエットを評価します。
print(summary(cluster::silhouette(fit$cluster, dist(z))))`;
      case 'regression':
      case 'classification': {
        const cls=method==='classification';
        const model=p.model??(cls?'logistic':'linear');
        const form=formulaTerms({predictors:[p.target]},[],'R')+' ~ '+formulaTerms(p,categorical,'R',true);
        const trainMethod={linear:'lm',ridge:'glmnet',knn:'knn',logistic:'multinom',tree:'rpart',forest:'ranger',boosting:'gbm',svm:'svmRadial'}[model];
        const extra={
          linear:'',
          knn:`, tuneGrid = data.frame(k = ${Number(p.n_neighbors||5)})`,
          ridge:`, standardize = FALSE, tuneGrid = data.frame(alpha = 0, lambda = ${Number(p.alpha||1)} / ${isCV(p)||Object.values(p.ml_modes??{}).some(v=>v!=='numeric')?'nrow(x)':'nrow(train)'})`,
          logistic:', trace = FALSE, tuneGrid = data.frame(decay = 0)',
          tree:', tuneGrid = data.frame(cp = 0),\n    control = rpart::rpart.control(maxdepth = '+(p.max_depth||10)+')',
          forest:', num.trees = '+(p.n_estimators??100)+', max.depth = '+(p.max_depth||10)+',\n    tuneGrid = data.frame(mtry = mtry, splitrule = "'+(cls?'gini':'variance')+'", min.node.size = 1)',
          boosting:`, verbose = FALSE, bag.fraction = 1,
    tuneGrid = data.frame(n.trees = ${p.n_estimators??100}, interaction.depth = ${p.max_depth||3},
                          shrinkage = ${p.learning_rate||.1}, n.minobsinnode = 1)`,
          svm:', tuneLength = 1'
        }[model];
        if(isCV(p)||p.ordered||Object.values(p.ml_modes??{}).some(v=>v!=='numeric')){
          const orderedLink=model.startsWith('ordered_');
          const trainCall=`caret::train(x=x, y=y, method="${trainMethod}", trControl=caret::trainControl(method="none", classProbs=${p.ordered?'TRUE':'FALSE'})${p.scale?', preProcess=c("center","scale")':''}${extra??''})`;
          return `# Rの分割・推定器の既定値により数値は異なる場合があります。
set.seed(${seed%2147483647})
target <- ${q(p.target)}
response <- ${cls?'factor(data[[target]])':'data[[target]]'}
${isCV(p)?`k <- ${p.folds}
folds <- replicate(${p.evaluation==='repeated'?p.repeats:1}, {
  ${cls&&p.cv_split!=='plain'?'caret::createFolds(response, k=k, returnTrain=TRUE)':'split_ids <- sample(rep(seq_len(k), length.out=nrow(data)))\n  lapply(seq_len(k), function(i) which(split_ids != i))'}
}, simplify=FALSE)
evaluate <- function(idx, final=FALSE) {`:cls&&p.holdout_split==='plain'?`idx <- sample.int(nrow(data), nrow(data)-ceiling(nrow(data)*${p.test_fraction}))`:`idx <- as.vector(caret::createDataPartition(response, p=${1-p.test_fraction}, list=FALSE))`}
modes <- ${q(p.ml_modes??{})}
degrees <- ${q(p.degrees??{})}
encode <- function(frame) {
  blocks <- lapply(items, function(nm) {
    ref <- data[[nm]][idx]
    v <- frame[[nm]]
    lv <- sort(unique(ref))
    mode <- modes[[nm]]
    if (is.factor(ref) || identical(mode,"onehot")) return(outer(as.character(v),as.character(lv),"==")*1)
    if (identical(mode,"cumulative")) return(outer(v,lv[-1],">=")*1)
    if (length(mode)>0 && mode %in% c("rank","ordinal")) {
      sc <- if (mode=="rank") rank(ref)[match(lv,ref)] else seq_along(lv)-1
      return(if (length(lv)==1) rep(sc[1],length(v)) else approx(lv,sc,xout=v,rule=2)$y)
    }
    d <- degrees[[nm]]
    outer(v,seq_len(if(is.null(d)) 1 else d),"^")
  })
  out <- do.call(cbind,blocks)
  colnames(out) <- paste0("X",seq_len(ncol(out)))
  as.data.frame(out)
}
x <- encode(data[idx,,drop=FALSE])
test <- encode(${isCV(p)&&newFrame?'if(final) new else ':''}data[-idx,,drop=FALSE])
${model==='forest'?'width <- ncol(x)\nmtry <- max(1, '+(p.max_features==='log2'?'floor(log2(width))':p.max_features==='sqrt'?'floor(sqrt(width))':'width')+')\n':''}${p.ordered?`lev <- levels(response)
train_rating <- droplevels(response[idx])
train_levels <- levels(train_rating)
if (length(train_levels) != length(lev)) stop("学習データには全段階が必要です。")
if (length(idx) < nrow(data) && any(table(response[-idx]) == 0)) warning("評価データにない段階があります。")
${orderedLink?`train <- x
if (length(train_levels)==2) {
  train$rating <- as.integer(train_rating)-1
  fit <- glm(rating ~ .,data=train,family=binomial(link="${model==='ordered_logit'?'logit':'probit'}"))
  probs <- function(d) { p <- predict(fit,d,type="response"); cbind(1-p,p) }
} else {
  train$rating <- ordered(train_rating,levels=train_levels)
  fit <- MASS::polr(rating ~ .,data=train,method="${model==='ordered_logit'?'logistic':'probit'}",Hess=TRUE)
  probs <- function(d) predict(fit,d,type="probs")
}`:`fits <- lapply(seq_len(length(train_levels)-1),function(j) {
  y <- factor(ifelse(as.integer(train_rating)>j,"above","below"))
  ${trainCall}
})
probs <- function(d) {
  a <- do.call(cbind,lapply(fits,function(f) predict(f,d,type="prob")[,"above"]))
  t(apply(a,1,function(v) {
    q <- if(length(v)>1) -isoreg(-v)$yf else v
    -diff(c(1,q,0))
  }))
}`}
pr <- probs(test)
${isCV(p)&&newFrame?'if(final) return(pr)':''}
b <- match(train_levels[max.col(pr,ties.method="first")],lev)
a <- as.integer(response[-idx])
${isCV(p)?'':`print(table(actual=lev[a],predicted=lev[b]))
print(c(accuracy=mean(a==b),MAE=mean(abs(a-b)),RMSE=sqrt(mean((a-b)^2)),within1=mean(abs(a-b)<=1)))
${newFrame?newFrame+'print(probs(encode(new)))':''}`}`:`y <- ${cls&&isCV(p)&&p.cv_split==='plain'?'droplevels(response[idx])':'response[idx]'}
fit <- ${trainCall}
${isCV(p)?`pred <- predict(fit,test)
${newFrame?'if(final) return(pred)':''}
actual <- response[-idx]
${cls?`lev <- ${p.ordinal_evaluation?'levels(response)[order(as.numeric(levels(response)))]':'levels(response)'}
a <- match(actual,lev)
b <- match(pred,lev)`:`err <- actual-pred
c(R2=1-sum(err^2)/sum((actual-mean(actual))^2), RMSE=sqrt(mean(err^2)), MAE=mean(abs(err)))`}`:`print(caret::postResample(predict(fit,test),response[-idx]))
${newFrame?newFrame+'print(predict(fit,encode(new)))':''}`}`}${isCV(p)?`
${cls?`cm <- table(factor(a,levels=seq_along(lev)),factor(b,levels=seq_along(lev)))
scores <- c(accuracy=mean(a==b), F1=mean(2*diag(cm)/(rowSums(cm)+colSums(cm)),na.rm=TRUE))
${p.ordered||p.ordinal_evaluation?`w <- outer(seq_along(lev),seq_along(lev),"-")^2
expected <- outer(rowSums(cm),colSums(cm))/sum(cm)
scores <- c(scores, MAE=mean(abs(a-b)), RMSE=sqrt(mean((a-b)^2)), within1=mean(abs(a-b)<=1),
            QWK=1-sum(w*cm)/sum(w*expected))`:''}
scores`:''}
}
scores <- do.call(rbind,lapply(do.call(c,folds),evaluate))
scores[!is.finite(scores)] <- NA
print(cbind(mean=colMeans(scores,na.rm=TRUE), sd=apply(scores,2,sd,na.rm=TRUE)))
par(mfrow=c(ceiling(ncol(scores)/3),3))
for (nm in colnames(scores)) boxplot(scores[,nm],main=nm)
${newFrame?newFrame+'print(evaluate(seq_len(nrow(data)),TRUE))':''}`:''}`;
        }
        return `# データ分割・推定器の既定値はRに従います。
set.seed(${seed % 2147483647})
form <- as.formula(${q(form)})
target <- ${q(p.target)}
${cls?'data[[target]] <- factor(data[[target]])\n':''}index <- ${cls&&p.holdout_split==='plain'?`sample.int(nrow(data), nrow(data)-ceiling(nrow(data)*${p.test_fraction}))`:`as.vector(caret::createDataPartition(data[[target]], p = ${1-(p.test_fraction??.2)}, list = FALSE))`}
train <- data[index, , drop = FALSE]
test <- data[-index, , drop = FALSE]
${model==='forest'?`width <- ncol(model.matrix(form, train)) - 1
mtry <- max(1, ${p.max_features==='log2'?'floor(log2(width))':p.max_features==='sqrt'||p.max_features===undefined?'floor(sqrt(width))':'width'})
`:''}fit <- caret::train(
    form, data = train, method = "${trainMethod}",
    trControl = caret::trainControl(method = "none")${p.scale!==false?',\n    preProcess = c("center", "scale")':''}${extra}
)
predicted <- predict(fit, test)
${cls?'print(caret::confusionMatrix(predicted, test[[target]]))':'print(caret::postResample(predicted, test[[target]]))'}${newFrame?newFrame+'print(predict(fit, new))':''}`;
      }
    }
  }

  // Mirror the fitted ordinal contrasts in both code tabs, including OLS interactions.
  function ordinalExample(entry,language){
    const p=entry.payload, levels=entry.result.ordinal_levels??{}, lines=[];
    const values={...entry.predictionValues}, replacements=new Map();
    const r=language==='R', q=r?rLiteral:pythonLiteral;
    for(const [name,steps] of Object.entries(levels)){
      const cumulative=p.ordinal_modes[name]==='cumulative', op=cumulative?'>=':'==';
      const cols=steps.slice(1).map(step=>{
        const col=cumulative?name+' ≥ '+step:name+'_'+step+'.0';
        lines.push(r?`data[[${q(col)}]] <- as.numeric(data[[${q(name)}]] ${op} ${step})`:
          `data[${q(col)}] = (data[${q(name)}] ${op} ${step}).astype(float)`);
        if(entry.predictionResult)values[col]=Number(cumulative?Number(values[name])>=step:Number(values[name])===step);
        return col;
      });
      replacements.set(name,cols);
      delete values[name];
    }
    const expand=n=>replacements.get(n)??[n];
    const predictors=p.predictors.flatMap(expand);
    const interactions=(p.interactions??[]).flatMap(([a,b])=>expand(a).flatMap(x=>expand(b).map(y=>[x,y])));
    lines.push((r?'items <- ':'items = ')+q(predictors));
    return {lines,entry:{...entry,predictionValues:values,payload:{...p,predictors,interactions}}};
  }

  // 尺度や相関行列の種類に応じたコード例
  function scaleExample(entry,language,categorical,count){
    const p=entry.payload, method=p.method, matrix=method==='correlation'?p.correlation_type:p.matrix_method;
    const ordinal=entry.schema.filter(v=>v.type==='ordinal'&&p.predictors.includes(v.name)).map(v=>v.name);
    if(method==='sem')return semCode(p,language,ordinal);
    if(method==='cfa'){
      if(language==='Python')return `# DataWorks の dist/python を検索パスに追加
import sys
sys.path.insert(0, "dist/python")
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.cfa_analyzer import CFAAnalyzer
model = CFAAnalyzer(StatisticalDataset(data[items], x=items))
model.analyze(assignments=${pythonLiteral(p.assignments)}, correlated=${pythonLiteral(p.correlated)}, ordinal=${pythonLiteral(ordinal)}).print_results()`;
      const model=Array.from(new Set(p.assignments),f=>f+' =~ '+p.assignments.flatMap((a,i)=>a===f?['x'+(i+1)]:[]).join(' + '));
      return `x <- data[items]
names(x) <- paste0("x", seq_along(items))
fit <- lavaan::cfa(paste(${rLiteral(model)}, collapse="\\n"), data=x,
                   std.lv=TRUE, orthogonal=${p.correlated?'FALSE':'TRUE'}, ${ordinal.length?'ordered='+rLiteral(ordinal.map(n=>'x'+(p.predictors.indexOf(n)+1)))+', estimator="ULSMV"':'likelihood="wishart"'})
summary(fit, standardized=TRUE, fit.measures=TRUE)${ordinal.length?'\n# 補正法の実装差によりDataWorksと数値が異なる場合があります。\nlavaan::fitMeasures(fit, c("chisq.scaled", "pvalue.scaled", "cfi.scaled", "tli.scaled", "rmsea.scaled", "srmr"))':''}`;
    }
    const mixedCluster=method==='cluster'&&p.cluster_method&&p.cluster_method!=='kmeans';
    if(!mixedCluster&&method!=='reliability'&&!(['pca','efa','correlation'].includes(method)&&
      (['mixed','polychoric'].includes(matrix)||method!=='correlation'&&matrix==='spearman')))return '';
    if(language==='Python'){
      const q=pythonLiteral;
      const [module,cls,options,args]={
        cluster:['cluster_analyzer','MixedClusterAnalyzer',', n_clusters='+p.clusters+', random_state='+p.seed,'method='+q(p.cluster_method)+', categorical='+q(categorical)],
        reliability:['reliability_analyzer','ReliabilityAnalyzer','','method='+q(matrix)+', reverse='+q(p.reverse??[])+', agreement='+q(!!p.agreement)],
        correlation:['scale_matrix_analyzer','ScaleMatrixAnalyzer','','method='+q(matrix)],
        pca:['pca_analyzer','PCAAnalyzer','','matrix_method='+q(matrix)],
        efa:['factor_analyzer','FactorAnalyzer','','matrix_method='+q(matrix)+', mode='+q(p.factor_mode)+', factors='+q(p.factors)+', rotation='+q(p.rotation??'promax')]
      }[method];
      return `# DataWorks の python フォルダをモジュール検索パスに追加
import sys
sys.path.insert(0, "python")
from stats_program.statistical_dataset import StatisticalDataset
from stats_program.${module} import ${cls}
dataset = StatisticalDataset(data[items].dropna(), x=items)
analyzer = ${cls}(dataset${options})
results = analyzer.analyze(ordinal=${q(ordinal)}, ${args}).results
for name, value in results.items():
    print(name, value, sep="\\n")`;
    }
    const q=rLiteral;
    const start=`x <- na.omit(data[items])
ord <- ${q(ordinal)}
`;
    if(mixedCluster)return start+`x[ord] <- lapply(x[ord], ordered)
d <- cluster::daisy(x, metric="gower")
${p.cluster_method==='medoids'?'# PAMはアプリの交互更新法と異なるため、割当が変わることがあります。\ngroups <- cluster::pam(d, k='+p.clusters+', diss=TRUE)$clustering':'tree <- hclust(d, method="average")\nplot(tree)\ngroups <- cutree(tree, k='+p.clusters+')'}
print(groups)
print(summary(cluster::silhouette(groups,d)))`;
    const latent=['polychoric','mixed'].includes(matrix);
    const base=start+(method==='reliability'?`for(n in ${q(p.reverse??[])}) x[[n]] <- sum(range(x[[n]]))-x[[n]]
`:'')+(latent?`# install.packages("polycor")
getR <- function(d) {
  d[ord] <- lapply(d[ord], ordered)
  polycor::hetcor(d, ML=FALSE, std.err=FALSE, pd=FALSE)$correlations
}
`:`getR <- function(d) cor(d,method="${matrix}")
`)+`R <- getR(x)
print(R)
`;
    if(method==='correlation')return base;
    if(method==='pca')return base+`e <- eigen(R, symmetric=TRUE)
print(e$values/sum(e$values))
print(sweep(e$vectors,2,sqrt(pmax(e$values,0)),"*"))`;
    if(method==='efa')return base+`set.seed(42)
ref <- replicate(200,eigen(getR(as.data.frame(lapply(x,sample),check.names=FALSE)),symmetric=TRUE)$values)
print(apply(ref,1,quantile,0.95))
${count?'print(psych::fa(R,nfactors='+count+',fm="pa",rotate="'+(count>1?(p.rotation??'promax'):'none')+'",n.obs=nrow(x)))':'# 抽出なし'}`;
    return base+`# install.packages("psych")
print(psych::alpha(x,check.keys=FALSE))
print(psych::alpha(R,n.obs=nrow(x),check.keys=FALSE)$total)
if(ncol(x)>=3) {
  l <- as.numeric(psych::fa(R,nfactors=1,fm="minres",rotate="none")$loadings)
  print(sum(l)^2/(sum(l)^2+sum(1-l^2)))
}
${p.agreement?'print(psych::cohen.kappa(x))':''}`;
  }

  // [コード生成] 履歴の設定から使用パッケージや前処理を含むコードを組み立てる。
  function caExample(entry,language){
    const target=entry.payload.target;
    if(language==='R')return `# Simple correspondence analysis
levels_ca <- function(x) if(is.numeric(x)) sort(unique(x)) else sort(unique(x),method="radix")
a <- data[[items[1]]]
b <- data[[${rLiteral(target)}]]
N <- table(factor(a,levels=levels_ca(a)), factor(b,levels=levels_ca(b)))
print(N)
P <- N / sum(N)
r <- rowSums(P)
c_mass <- colSums(P)
E <- outer(r, c_mass)
fit <- svd((P-E)/sqrt(E))
tol <- max(dim(P)) * .Machine$double.eps * max(1,fit$d[1])
ix <- which(fit$d > tol & seq_along(fit$d) < min(dim(P)))
if (!length(ix)) {
  print("Total inertia = 0")
} else {
  d <- fit$d[ix]
  eig <- d^2
  pct <- 100*eig/sum(eig)
  print(data.frame(d,eig,pct,cumulative=cumsum(pct)))
  print(sum(eig))
  Frow <- sweep(fit$u[,ix,drop=FALSE]/sqrt(r),2,d,"*")
  Gcol <- sweep(fit$v[,ix,drop=FALSE]/sqrt(c_mass),2,d,"*")
  orientation <- apply(Frow,2,function(x) sign(x[which(abs(x)>=max(abs(x))*(1-1e-12))[1]]))
  report <- function(coords,mass,counts) {
    coords <- sweep(coords,2,orientation,"*")
    dist2 <- rowSums(coords^2)
    dist2[dist2 <= tol^2] <- NA_real_
    list(counts=counts,mass=mass,coordinates=coords,
         contribution=sweep(100*mass*coords^2,2,eig,"/"),cos2=coords^2/dist2)
  }
  print(report(Frow,r,rowSums(N)))
  print(report(Gcol,c_mass,colSums(N)))
}`;
    return `import numpy as np
N = pd.crosstab(data[items[0]], data[${pythonLiteral(target)}])
print(N)
P = N.to_numpy(dtype=float) / N.to_numpy().sum()
r, c = P.sum(axis=1), P.sum(axis=0)
E = np.outer(r, c)
U, s, Vt = np.linalg.svd((P-E)/np.sqrt(E), full_matrices=False)
tol = max(P.shape)*np.finfo(float).eps*max(1, s[0])
k = min(min(P.shape)-1, int((s > tol).sum()))
d = s[:k]
eig = d**2
print("Total inertia", eig.sum())
if k:
    pct = 100*eig/eig.sum()
    print(pd.DataFrame(dict(d=d,eigenvalue=eig,pct=pct,cumulative=pct.cumsum())))
    F = U[:,:k]*d/np.sqrt(r[:,None])
    G = Vt.T[:,:k]*d/np.sqrt(c[:,None])
    peak = abs(F).max(axis=0)
    orientation = np.sign(F[np.argmax(abs(F)>=peak*(1-1e-12),axis=0),np.arange(k)])
    for coords,mass,counts in [(F,r,N.sum(axis=1)),(G,c,N.sum())]:
        dist2 = (coords**2).sum(axis=1,keepdims=True)
        print(pd.DataFrame(dict(counts=counts,mass=mass)))
        print("coordinates",coords*orientation)
        print("contribution",100*mass[:,None]*coords**2/eig)
        print("cos2",coords**2/np.where(dist2>tol**2,dist2,np.nan))`;
  }

  function resultCode(entry, language='Python') {
    if(!entry)return '';
    const p=entry.payload, method=p.method, items=p.predictors??[];
    const additional=[p.target,...(p.controls??[])].filter(Boolean);
    const columns=[...new Set([...items,...additional])];
    const categorical=entry.schema.filter(v=>v.type==='category'&&columns.includes(v.name)).map(v=>v.name);
    const converted=Object.keys(entry.result.ordinal_levels??{}).length?ordinalExample(entry,language):{lines:[],entry};
    const numeric=items.filter(name=>!categorical.includes(name)&&!Object.hasOwn(entry.result.ordinal_levels??{},name));
    const factorSummary=entry.result.tables.find(t=>t.title==='分析結果の概要');
    const count=Number(Object.fromEntries(factorSummary?.rows??[])['抽出した因子数'])||0;
    const scaleCode=method==='ca'?caExample(entry,language):method==='contingency'?contingencyExample(p,language):scaleExample(entry,language,categorical,count);
    if(language==='R'){
      const packages=[];
      if(['cfa','sem'].includes(method))packages.push('lavaan');
      if(method==='contingency'&&p.models.some(k=>k.startsWith('rc')))packages.push('logmult');
      if(method==='multinomial_logit')packages.push('nnet');
      if(method==='ordinal_logit')packages.push('MASS');
      if(method==='efa'&&count>0)packages.push('psych');
      if(method==='cross'&&entry.schema.filter(v=>v.type==='ordinal'&&columns.includes(v.name)).length===2)packages.push('DescTools');
      if(method==='group'&&p.group_test==='jt')packages.push('clinfun');
      if(method==='correlation')packages.push('psych',...(p.controls?.length?['ppcor']:[]));
      if(method==='group'){
        if((p.group_test??'welch')==='welch'||p.group_test==='kruskal'&&p.dunn!==false)packages.push('rstatix');
        if(p.group_test==='brunner_munzel')packages.push('lawstat');
      }
      if(['regression','classification'].includes(method)){
        packages.push('caret');
        if(p.ordered&&p.model.startsWith('ordered_'))packages.push('MASS');
        const modelPackage={ridge:'glmnet',forest:'ranger',boosting:'gbm',svm:'kernlab',tree:'rpart',logistic:'nnet'}[p.model??(method==='classification'?'logistic':'linear')];
        if(modelPackage)packages.push(modelPackage);
        if(p.model==='boosting')packages.push('plyr');
      }
      return [
        ...(packages.length?['# install.packages('+rLiteral(packages)+')']:[]),
        ...(method==='efa'&&count>0?['library(psych)','']:[]),
        '# Shift_JISのCSVでは fileEncoding = "CP932" に変更します。',
        'data <- read.csv('+rLiteral(entry.filename)+', fileEncoding = "UTF-8-BOM",',
        '                 check.names = FALSE, colClasses = "character",',
        '                 na.strings = c("", "NA", "N/A", "NULL", "-"))',
        'names(data) <- trimws(names(data))',
        ...(entry.payload.dashboard_rows?['data <- data[c('+entry.payload.dashboard_rows.indices.map(i=>i+1).join(',')+'), , drop = FALSE]']:[]),
        'items <- '+rLiteral(items),
        'data <- data[unique(c(items, '+rLiteral(additional)+'))]',
        'numeric_columns <- setdiff(names(data), '+rLiteral(categorical)+')',
        'data[numeric_columns] <- lapply(data[numeric_columns], function(x) {',
        '  x <- as.numeric(x)',
        '  replace(x, !is.finite(x), NA_real_)',
        '})',
        ...(['glm','binary_logit','multinomial_logit','ordinal_logit','ols','regression','classification','cluster'].includes(method)&&categorical.length?[
          'categories <- '+rLiteral(categorical),
          'data[categories] <- lapply(data[categories], factor)'
        ]:[]),
        ...(method==='correlation'||method==='efa'||p.ordinal?[]:['data <- na.omit(data)']),
        ...(entry.predictionResult||method==='ols'&&p.center_numeric?['numeric <- '+rLiteral(numeric)]:[]),
        ...converted.lines,'',scaleCode||rExample(converted.entry,categorical,count)
      ].join('\n');
    }
    const example=scaleCode||pythonExample(converted.entry,categorical,count);
    const plot=example.includes('plt.');
    return [
      'import pandas as pd',
      ...(plot?['import matplotlib.pyplot as plt',"plt.rcParams['font.family'] = 'MS Gothic'"]:[]),
      '',
      '# Shift_JISのCSVでは encoding="cp932" に変更します。',
      'data = pd.read_csv('+pythonLiteral(entry.filename)+', encoding="utf-8-sig",',
      '                   dtype=str,',
      '                   keep_default_na=False, na_values=["", "NA", "N/A", "NULL", "-"], skipinitialspace=True)',
      'data.columns = data.columns.str.strip()',
      ...(entry.payload.dashboard_rows?['data = data.iloc['+JSON.stringify(entry.payload.dashboard_rows.indices)+'].copy()']:[]),
      'items = '+pythonLiteral(items),
      'data = data[list(dict.fromkeys(items + '+pythonLiteral(additional)+'))].copy()',
      'for name in data.columns.difference('+pythonLiteral(categorical)+'):' ,
      '    data[name] = pd.to_numeric(data[name]).replace([float("inf"), -float("inf")], float("nan"))',
      ...(method==='correlation'||p.ordinal?[]:['data = data.dropna()']),
      ...converted.lines,
      ...(entry.predictionResult||method==='ols'&&p.center_numeric?['numeric = '+pythonLiteral(numeric)]:[]),
      '',example
    ].join('\n');
  }


  // ── 14  コードのプレビュー・強調表示・コピー ──────────────────────────────

  const codeView = {language:'Python', wrap:false, expanded:false, entryId:null, source:''};
  const codePreviewLines = 27;

  function highlightCodeLine(line) {
    const tokens=/#.*$|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b(?:import|from|as|def|for|in|if|else|elif|print|return|function|library|TRUE|FALSE|NULL|True|False|None)\b/g;
    let html='', end=0;
    for(const match of line.matchAll(tokens)){
      const token=match[0];
      const kind=token.startsWith('#')?'comment':/^["']/.test(token)?'string':'keyword';
      html+=escape(line.slice(end,match.index))+'<span class="code-'+kind+'">'+escape(token)+'</span>';
      end=match.index+token.length;
    }
    return html+escape(line.slice(end));
  }

  function renderCodeView() {
    const field=$('result-code');
    if(!field)return;
    const entry=selectedResult();
    if(codeView.entryId!==entry?.id){
      codeView.entryId=entry?.id;
      codeView.expanded=false;
    }
    const source=resultCode(entry,codeView.language);
    codeView.source=source;
    const lines=source?source.split('\n'):[];
    const long=lines.length>codePreviewLines;
    const shown=codeView.expanded?lines:lines.slice(0,codePreviewLines);
    const markup=shown.map((line,index)=>
      '<span class="code-line" data-line="'+(index+1)+'"><span>'+highlightCodeLine(line)+'</span></span>'
    ).join('\n');
    field.innerHTML=markup||'分析を実行すると、ここにコードが表示されます。';
    $('result-code-panel').setAttribute('aria-labelledby','code-tab-'+codeView.language);
    field.parentElement.classList.toggle('code-wrap',codeView.wrap);
    for(const tab of $('controls').querySelectorAll('[data-code-language]')){
      const selected=tab.dataset.codeLanguage===codeView.language;
      tab.setAttribute('aria-selected',String(selected));
      tab.tabIndex=selected?0:-1;
    }
    $('code-wrap').checked=codeView.wrap;
    $('code-copy').disabled=!source||state.busy;
    const toggle=$('code-expand');
    toggle.hidden=!long;
    toggle.setAttribute('aria-expanded',String(codeView.expanded));
    toggle.textContent=codeView.expanded?'短く表示':'全文を表示（全'+lines.length+'行）';
    $('result-code-status').textContent='';
  }

  async function copyResultCode() {
    const source=codeView.source;
    if(!source)return;
    let copied=false;
    try {
      await navigator.clipboard.writeText(source);
      copied=true;
    } catch {
      const temporary=document.createElement('textarea');
      temporary.value=source;
      temporary.readOnly=true;
      temporary.style.cssText='position:fixed;left:-9999px;top:0';
      document.body.appendChild(temporary);
      temporary.select();
      try {copied=Boolean(document.execCommand?.('copy'));} catch {}
      temporary.remove();
      $('code-copy')?.focus();
    }
    const status=$('result-code-status');
    if(!status||source!==codeView.source)return;
    if(copied){
      status.textContent='全コードをコピーしました。';
      return;
    }
    codeView.expanded=true;
    renderCodeView();
    const selection=window.getSelection();
    const range=document.createRange();
    range.selectNodeContents($('result-code'));
    selection.removeAllRanges();
    selection.addRange(range);
    status.textContent='全コードを選択しました。Ctrl+Cでコピーしてください。';
  }


  // ── 15  ダウンロードと画面イベント ──────────────────────────────

  function download(content,type,filename){
    const url=URL.createObjectURL(new Blob([content],{type}));const a=document.createElement('a');a.href=url;a.download=filename.replace(/[\\/:*?"<>|]/g,'_');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  // [データの観察] 選択した変数と指標を分析手法・条件に変換する。
  function regressionMethod(name){
    const v=enabledVariables().find(v=>v.name===name);
    if(v?.type==='numeric')return {method:'ols'};
    if(v?.type==='category'&&v.category_count===2)return {method:'binary_logit'};
    if(v?.category_count>=3&&v.category_count<=20){
      if(v.type==='category')return {method:'multinomial_logit'};
      if(v.type==='ordinal')return {method:'ordinal_logit'};
    }
    if(v?.type==='ordinal'&&v.category_count===2)
      return {reason:'2段階の順序尺度は順序回帰の対象外です。二値ロジスティック回帰を使う場合は、変数設定で質的変数に変更してください。'};
    return {reason:'目的変数には量的変数、2〜20カテゴリの質的変数、または3〜20段階の順序尺度を選択してください。'};
  }
  const origins=new WeakMap();
  function pairOptions(x,y){
    const options=[];
    const categorical=v=>['ordinal','category'].includes(v.type);
    const add=(kind,label,a=x,b=y)=>options.push({kind,label,a:a.name,b:b.name});
    if(isNumeric(x)&&isNumeric(y)){
      add('r','Pearson相関');
      add('ρ','Spearman順位相関');
    }
    for(const [group,target] of [[x,y],[y,x]]){
      if(categorical(group)&&isNumeric(target))add('η²','群別分析（群：'+display.name(group.name)+'）',group,target);
    }
    if(categorical(x)&&categorical(y)){
      add('V','クロス集計');
      add('ca','コレスポンデンス分析');
      add('table','分割表モデル');
    }
    for(const [target,predictor] of [[x,y],[y,x]]){
      const {method}=regressionMethod(target.name);
      if(method)options.push({kind:'regression',a:target.name,predictors:[predictor.name],
        label:labels[method]+'（目的変数：'+display.name(target.name)+'）'});
    }
    return options;
  }
  function selectionGuide(c,vars){
    const origin=origins.get(c);
    let html='';
    if(origin?.revision===state.revision){
      html='<p class="note">'+escape(origin.message)+'</p>';
      if(origin.options)html+='<details open><summary>観察した2変数でできる分析</summary><div class="actions">'+
        origin.options.map((o,i)=>'<button type="button" data-pair-choice="'+i+'">'+escape(o.label)+'</button>').join('')+'</div></details>';
    }
    if(state.method==='ols'&&vars.some(v=>v.name===c.target&&v.type==='ordinal'))
      html+='<p class="note">重回帰では段階の間隔を等しいと仮定します。観察からは等間隔を仮定しない順序ロジスティック回帰（3〜20段階）を優先します。2段階なら質的変数に変更して二値ロジスティック回帰を使えます。</p>';
    return html;
  }
  function openSelection({kind,a,b,predictors}){
    const vars=enabledVariables(),find=name=>vars.find(v=>v.name===name);
    const x=find(a),y=find(b);
    const invalid=()=>notify('選択した変数または型が分析条件に合いません。変数設定と観察図を確認してください。',true);
    if(!x)return invalid();
    let method,settings,message,options;
    if(kind==='regression'){
      const choice=regressionMethod(a);
      if(!choice.method)return notify(choice.reason,true);
      if(!predictors?.length)return notify('目的変数と直接関係する説明変数を表示してください。',true);
      if(predictors.some(n=>n===a||!find(n)))return invalid();
      method=choice.method;
      settings={target:a,predictors:[...predictors]};
      if(predictors.length===1)options=pairOptions(x,find(predictors[0]));
      const scale=x.type==='numeric'?'量的変数':x.category_count+(x.type==='ordinal'?'段階の順序尺度':'カテゴリの質的変数');
      message=display.name(a)+' は'+scale+'のため'+labels[method]+'を選択しました。観察図から説明変数を'+predictors.length+'個引き継ぎ、設定を初期化しました。同じデータで変数を選んで推定するため、p値が小さく、信頼区間が狭く出ることがあります。図の関係は因果の向きを示しません。';
    }else if(kind==='single'){
      method='descriptive';
      settings={target:a,predictors:[]};
    }else{
      if(!y||x===y)return invalid();
      options=pairOptions(x,y);
      const option=options.find(o=>o.kind===kind&&o.a===a&&o.b===b);
      if(!option)return invalid();
      method=({r:'correlation','ρ':'correlation','η²':'group',V:'cross',ca:'ca',table:'contingency'})[kind];
      settings=method==='correlation'
        ?{predictors:[a,b],controls:[],correlation_type:kind==='ρ'?'spearman':'pearson',rankRecommended:[x,y].some(v=>v.type==='ordinal')}
        :{target:b,predictors:[a]};
      message='観察から '+display.name(a)+' と '+display.name(b)+' を引き継ぎ、'+option.label+'を選択しました。';
    }
    state.mode='stats';
    state.method=method;
    if(kind==='regression')delete state.configs[method];
    const c=Object.assign(config(),settings);
    if(method==='group')delete c.groupKey;
    origins.set(c,{revision:state.revision,message:message||'観察から '+display.name(a)+' を引き継ぎました。',options});
    navigate(3);
    if(kind==='single')$('analysis-form')?.querySelector('button[type=submit]')?.click();
  }
  $('structure').addEventListener('prediction-edit',()=>{
    if(state.step===4&&state.confirmed)window.PredictionSettings?.fromObservation(datasets.get(activeDataset),ensureConfig);
  });
  $('structure').addEventListener('prediction-release',()=>{
    if(state.step===4)window.PredictionSettings?.release(datasets.get(activeDataset),state.configs);
  });
  $('structure').addEventListener('analyze-selection',({detail})=>{
    if(!state.busy&&state.step===4&&state.confirmed)openSelection(detail);
  });
  document.addEventListener('click',event=>{
    const button=event.target.closest('button');if(!button||button.disabled)return;
    if(button.dataset.pairChoice!==undefined&&!state.busy){
      const option=origins.get(config())?.options?.[Number(button.dataset.pairChoice)];
      if(option)openSelection(option);
      return;
    }
    if(button.dataset.sem!==undefined){
      const c=config();
      if(button.dataset.sem==='add')c.paths.push(['','','~','']);
      else {c.paths.splice(Number(button.dataset.sem),1);c.compare=null;}
      renderControls();renderOutput();return;
    }
    if(button.id==='save-batch' && imported?.batch){
      const {csv,filename}=imported.batch;
      download('\ufeff'+csv,'text/csv;charset=utf-8',filename.replace(/\.csv$/i,'')+'_予測結果.csv');
      return;
    }
    if(button.id==='close-model'){
      operation(async()=>{await request('close_model');imported=null;notify();},'モデルを閉じています…');return;
    }
    if(button.id==='save-model'){
      const entry=imported||selectedResult(),model=entry.result.prediction_model;
      const format=entry.saveFormat=$('model-format').value;
      operation(async()=>{
        const file=await request('save_model',{model_id:model.id,format,variable_labels:Array.from(display.labels).filter(([k])=>modelNames(model).includes(k))});
        const encrypted=format==='encrypted';
        download(file,encrypted?'application/octet-stream':'application/json;charset=utf-8',
          model.target+'_'+model.model+(encrypted?'_暗号化.dwmodel':'_共有用.json'));
        notify(format==='encrypted'?'暗号化したモデルのダウンロードを開始しました。':'共有用モデル（暗号化なし）のダウンロードを開始しました。');
      },'モデルを保存しています…');return;
    }
    if(button.hasAttribute('data-clean-commit')){
      if(state.busy)return;
      const item=datasets.get(activeDataset),id=activeDataset;
      if(!item.pendingCleaning||!confirm('下書きの変更をまとめて確定しますか？ 現在の分析条件・結果はリセットされ、変換列は値として固定されます。'))return;
      operation(async()=>{
        const preview=cleaningPreview(item);
        await commitCleaning(item,id,new TextDecoder().decode(preview.source),item.pendingCleaning.log,preview.names);
      },'クリーニングを確定しています…');
      return;
    }
    if(button.hasAttribute('data-clean-discard')){
      if(!state.busy&&confirm('このCSVのクリーニング下書きを破棄し、確定済みのデータに戻しますか？')){
        datasets.get(activeDataset).pendingCleaning=null;
        window.Observation?.close();notify('下書きを破棄しました。');render();
      }
      return;
    }
    if(button.hasAttribute('data-clean')){if(!state.busy)openCleaning(button.dataset.cleanColumn,button.dataset.cleanHint);return;}
    if(button.hasAttribute('data-save-project')){saveProject();return;}
    if(button.hasAttribute('data-export-dataset')){
      operation(async()=>{
        const csv=await request('export_dataset',{explicit_na:true});
        download('\ufeff'+csv,'text/csv;charset=utf-8',state.data.filename.replace(/\.csv$/i,'')+'_データ.csv');
      },'CSVを作成しています…');
      return;
    }
    if(button.dataset.transform!==undefined){transformVariable(+button.dataset.transform);return;}
    if(button.hasAttribute('data-clear-scope')&&!state.busy){
      window.DashboardFilters.apply(datasets.get(activeDataset).structure,[]);
      render();return;
    }
    if(button.dataset.step!==undefined){navigate(+button.dataset.step);return;}
    if(button.hasAttribute('data-copy-result-code')){copyResultCode();return;}
    if(button.dataset.codeLanguage){
      codeView.language=button.dataset.codeLanguage;
      codeView.expanded=false;
      renderCodeView();
      return;
    }
    if(button.id==='code-expand'){
      codeView.expanded=!codeView.expanded;
      renderCodeView();
      return;
    }
    if(button.hasAttribute('data-add-dataset')){navigate(1);return;}
    if(button.hasAttribute('data-close-dataset')){closeDataset();return;}
    if(button.dataset.action==='init'){initialize();return;}
    if(button.dataset.mode&&!state.busy){
      state.mode=button.dataset.mode;
      state.method=(state.mode==='ml'&&datasets.get(activeDataset)?.lastSupervised)||menus[state.mode][0];
      notify();render();return;
    }
    if(button.matches('[data-open-ca],[data-return-cross],[data-open-contingency]')&&!state.busy){
      const current=selectedResult(),source=current.config;
      state.mode='stats';state.method=button.hasAttribute('data-open-ca')?'ca':button.hasAttribute('data-return-cross')?'cross':'contingency';
      Object.assign(config(),{target:source.target,predictors:[source.predictors[0]],tableKey:null});
      notify();render();
      if(state.method!=='cross')$('analysis-form')?.querySelector('button[type=submit]')?.click();
      return;
    }
    // 分析メニューでの手法切り替え
    if(button.dataset.method&&!state.busy){
      state.method=button.dataset.method;
      if(state.configs[state.method]?.target)syncAnalysis();
      notify();render();return;
    }
    if(button.hasAttribute('data-select-predictors')&&!state.busy){
      const inputs=button.closest('fieldset').querySelectorAll('input[name="predictor"]:enabled');
      config().predictors=Array.from(inputs,input=>input.value);
      syncAnalysis();
      renderControls();
      renderOutput();
      $('analysis-form').querySelector('[data-select-predictors]').focus();
      return;
    }
    if(button.dataset.view){state.view=button.dataset.view;render();return;}
    const entry=state.history.find(r=>r.id===state.selected);
    if(!entry)return;
    if(button.dataset.crossView){
      const key=entry.result.cross_view=button.dataset.crossView;
      for(const b of $('output').querySelectorAll('[data-cross-view]'))b.setAttribute('aria-pressed',String(b.dataset.crossView===key));
      for(const panel of $('output').querySelectorAll('[data-cross-counts]'))panel.hidden=panel.dataset.crossCounts!==key;
      return;
    }
    if(button.dataset.expandChart!==undefined){
      expandChart(visibleChart(entry.result.graphs[+button.dataset.expandChart],button.dataset.expandChart));
      return;
    }
    if(button.dataset.csv!==undefined){
      if(state.busy)return;
      const t=entry.result.tables[+button.dataset.csv];
      operation(async()=>{
        const exported=await request('export',{table_id:t.id});
        download('\ufeff'+exported.csv,'text/csv;charset=utf-8',`${labels[entry.config.method]}_${t.title}.csv`);
        notify('CSVを保存しました。');
      },'CSVを生成しています…');
    }
    if(button.dataset.png!==undefined){const g=visibleChart(entry.result.graphs[+button.dataset.png],button.dataset.png);const bytes=Uint8Array.from(atob(g.png),c=>c.charCodeAt(0));download(bytes,'image/png',`${labels[entry.config.method]}_${g.title}.png`);}
  });
  document.addEventListener('keydown',event=>{
    const language=event.target.dataset.codeLanguage;
    if(!language||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    const next=event.key==='Home'?'Python':event.key==='End'?'R':language==='Python'?'R':'Python';
    const tab=$('code-tab-'+next);
    if(!tab.disabled){tab.click();tab.focus();}
  });
  document.addEventListener('submit',event=>{
    if(event.target.id==='variable-form'){event.preventDefault();confirmVariables(event.submitter?.id==='direct-analysis');}
    if(event.target.id==='analysis-form'){event.preventDefault();runAnalysis();}
    if(event.target.id==='prediction-form'){event.preventDefault();runPrediction();}
  });
  document.addEventListener('input',event=>{
    const el=event.target;
    if(state.method==='sem'&&el.closest('#analysis-form')&&el.tagName==='INPUT'){
      const c=config();
      if(el.name.startsWith('edge_')){
        const i=Number(el.name.split('_')[1]);
        c.paths[i][3]=el.value.trim();
        if(c.compare===i)c.compare=null;
        const select=el.form.elements.semCompare;
        select.innerHTML=new Option('比較なし','').outerHTML;
        c.paths.forEach((e,j)=>{if(!e[3])select.add(new Option(semLabel(e),String(j)));});
        select.value=c.compare??'';
      }else c[el.name]=el.type==='number'?Number(el.value):el.value.trim();
      const reason=semError(c);
      el.form.querySelector('[type=submit]').disabled=!!reason||state.busy;
      const note=el.form.querySelector('.sem-error');
      note.textContent=reason;note.hidden=!reason;
      return;
    }
    if(el.dataset.degree!==undefined){
      el.nextElementSibling.textContent=el.value+'次';
      return;
    }
    if(el.dataset.newFeature===undefined)return;
    const entry=imported||selectedResult(),feature=entry?.result.prediction_model?.features[+el.dataset.newFeature];
    if(!feature)return;
    entry.predictionValues??={};entry.predictionValues[feature.name]=el.value;
    entry.predictionResult=null;entry.predictionError='';renderOutput();
  });
  // [変更] 入力値を設定に反映する。候補や入力欄が変わる項目は末尾の再描画条件も確認する。
  document.addEventListener('change',event=>{
    const el=event.target;
    if(el.dataset.ca){
      const e=selectedResult(), v=new CorrespondenceVisualizer(e.result,e.config);
      const opts={caX:v.x,caY:v.y,caMode:v.mode};
      const key=el.dataset.ca;
      opts[key]=key==='caMode'?el.value:Number(el.value);
      if(opts.caX===opts.caY)opts[key==='caX'?'caY':'caX']=key==='caX'?v.x:v.y;
      const current=e.signature===currentSignature();
      Object.assign(e.config,opts);
      if(current){Object.assign(config(),opts);e.signature=currentSignature();}
      renderOutput();return;
    }
    if(el.id==='model-format'){
      (imported||selectedResult()).saveFormat=el.value;
      $('format-note').textContent=formatNotice(el.value);
      return;
    }
    if(el.id==='batch-file'){predictCSV(el.files[0]);return;}
    if(el.id==='open-model'){
      const file=el.files[0];
      if(file)operation(async()=>{
        if(file.size>128*1024*1024)throw new Error('モデルファイルは128 MiB以下にしてください。');
        const model=await request('open_model',{filename:file.name,content:await file.arrayBuffer()});
        imported={labels:window.VariableLabels?.valid(model.variable_labels,modelNames(model)),config:model,result:{prediction_model:model},revision:state.revision,time:file.name,predictionValues:{}};
        notify(model.legacy?'暗号化されたモデルを取り込みました。「暗号化なし」で保存すると他のPCでも使えます。':'モデルを取り込みました。説明変数を入力して予測できます。');
      },'モデルを取り込んでいます…');
      return;
    }
    if(el.id==='code-wrap'){
      codeView.wrap=el.checked;
      renderCodeView();
      return;
    }
    if(el.id==='dataset-select'){switchDataset(el.value);return;}
    if(el.id==='csv-file'&&el.files[0]){loadFiles(Array.from(el.files));return;}
    if(el.id==='fit-tables'){
      for(const section of $('output').querySelectorAll('[data-fit-table]'))section.hidden=!!el.value&&section.dataset.fitTable!==el.value;
      return;
    }
    if(el.id==='result-history'){state.selected=el.value;render();return;}
    if(el.dataset.conversion!==undefined){state.draft[+el.dataset.conversion].conversion=el.value;return;}
    if(el.matches('#variable-form [data-identifier],#variable-form [data-use],#variable-form [data-type]')){
      const index=Number(el.dataset.identifier??el.dataset.use??el.dataset.type);
      const key=el.dataset.identifier!==undefined?'isIdentifier':el.dataset.use!==undefined?'use':'type';
      if(key==='type')delete state.draft[index].autoOrdinal;
      state.draft[index][key]=key==='type'?el.value:el.checked;
      variablePanel().index=index;
      state.confirmed=false;render();return;
    }
    if(!el.closest('#analysis-form'))return;
    const c=config();
    if(state.method==='sem'){
      if(el.tagName==='INPUT'){
        el.dispatchEvent(new Event('input',{bubbles:true}));
        renderOutput();return;
      }
      if(el.name.startsWith('edge_')){
        const [,i,j]=el.name.split('_');
        c.paths[i][j]=el.value.trim();
        if(c.compare===Number(i))c.compare=null;
      }else if(el.name==='semCompare')c.compare=el.value===''?null:Number(el.value);
      else c[el.name]=el.type==='number'?Number(el.value):el.value.trim();
      renderControls();renderOutput();return;
    }
    if(state.method==='contingency'&&['layer','fit_model','graph_model','score_mode','group','target'].includes(el.name)){
      if(el.name==='layer')c.predictors=[c.predictors[0],el.value].filter(Boolean);
      else if(el.name==='fit_model')c.models=Array.from(el.form.querySelectorAll('[name=fit_model]:checked'),input=>input.value);
      else if(el.name==='group')c.predictors=[el.value,...c.predictors.slice(1).filter(n=>n!==el.value)];
      else c[el.name]=el.value;
      c.graph_page=1;
      renderControls();renderOutput();return;
    }
    if(el.name.startsWith('ml_mode_')){
      const variable=enabledVariables()[Number(el.name.slice('ml_mode_'.length))];
      c.ml_modes[variable.name]=el.value;
      syncAnalysis();
      renderControls();renderOutput();return;
    }
    if(el.name.startsWith('ordinal_mode_')){
      const variable=enabledVariables()[Number(el.name.slice('ordinal_mode_'.length))];
      c.ordinal_modes[variable.name]=el.value;
      renderControls();renderOutput();return;
    }
    if(el.name==='group_test')c.groupManual=true;
    if(el.name==='paired_test')c.pairedManual=true;
    if(el.name==='target')delete c.ordinal_evaluation;
    if(el.name==='target'||el.name==='predictor')delete c.splitOverrideReason;
    if(el.dataset.degree!==undefined)c.degrees={...c.degrees,[el.dataset.degree]:Number(el.value)};
    else if(el.name==='predictor')c.predictors=Array.from($('analysis-form').querySelectorAll('[name=predictor]:checked'),x=>x.value);
    else if(el.name==='interaction')c.interactions=Array.from($('analysis-form').querySelectorAll('[name=interaction]:checked'),x=>JSON.parse(x.value));
    else if(['group','paired_second'].includes(el.name))c.predictors=el.value?[el.value]:[];
    else if(el.name==='reverse')c.reverse=Array.from($('analysis-form').querySelectorAll('[name=reverse]:checked'),x=>x.value);
    else if(el.name==='control')c.controls=Array.from($('analysis-form').querySelectorAll('[name=control]:checked'),x=>x.value);
    else if(el.name==='test_percent')c.test_fraction=Number(el.value)/100;
    else if(el.type==='checkbox')c[el.name]=el.checked;
    else if(el.type==='number')c[el.name]=el.value===''?'':Number(el.value);
    else {
      if(el.name==='target'&&state.method==='descriptive'){
        Object.assign(c,{levels:'',value_labels:'',box_width:'',moments:false,predictors:[]});
      }
      c[el.name]=el.value;
    }
    if(el.validity?.valid!==false)syncAnalysis();
    if(state.method==='cfa'||['target','model','evaluation','cv_split','predictor','group','paired_second','paired_test','control','correlation_type','group_test','factor_mode','matrix_method','cluster_method','family'].includes(el.name))renderControls();
    renderOutput();
  });

  // ── 16  ペインの幅調整と初回描画 ──────────────────────────────

  const divider=$('divider'),layout=$('layout');let dragging=false;
  let csvWidth=320,standardWidth=35,variableWidth=350,conditionsWidth=360;
  function syncDivider(){
    if(document.body.dataset.page==='analysis'){
      divider.setAttribute('aria-label','分析条件の幅');
      divider.setAttribute('aria-valuemin','290');
      divider.setAttribute('aria-valuemax','620');
      divider.setAttribute('aria-valuenow',conditionsWidth);
      divider.setAttribute('aria-valuetext',conditionsWidth+'px');
      return;
    }
    divider.setAttribute('aria-label','左右のペイン幅');
    const csv=document.body.dataset.page==='csv',variables=document.body.dataset.page==='variables';
    const value=csv?csvWidth:variables?variableWidth:standardWidth;
    divider.setAttribute('aria-valuemin',csv?270:variables?280:25);
    divider.setAttribute('aria-valuemax',csv?500:variables?520:55);
    divider.setAttribute('aria-valuenow',Math.round(value));
    divider.setAttribute('aria-valuetext',Math.round(value)+(csv||variables?'px':'%'));
  }
  function setWidth(value){
    if(document.body.dataset.page==='analysis'){
      conditionsWidth=Math.max(290,Math.min(620,Math.round(value)));
      layout.style.setProperty('--conditions-width',conditionsWidth+'px');
    }else if(document.body.dataset.page==='csv'){
      csvWidth=Math.max(270,Math.min(500,value));
      layout.style.setProperty('--csv-width',csvWidth+'px');
    }else if(document.body.dataset.page==='variables'){
      variableWidth=Math.max(280,Math.min(520,value));
      layout.style.setProperty('--var-width',variableWidth+'px');
    }else{
      standardWidth=Math.max(25,Math.min(55,value));
      layout.style.setProperty('--left',standardWidth+'%');
    }
    syncDivider();
  }
  divider.addEventListener('pointerdown',e=>{dragging=true;divider.setPointerCapture(e.pointerId);});
  const pixelDivider=()=>['csv','variables','analysis'].includes(document.body.dataset.page);
  divider.addEventListener('pointermove',e=>{
    if(!dragging)return;
    if(document.body.dataset.page==='analysis'){
      setWidth(e.clientX-$('analysis-conditions').getBoundingClientRect().left);
      return;
    }
    const rect=layout.getBoundingClientRect(),x=e.clientX-rect.left;
    setWidth(pixelDivider()?x:x/rect.width*100);
  });
  divider.addEventListener('dblclick',()=>{if(document.body.dataset.page==='analysis')setWidth(360);});
  divider.addEventListener('pointerup',()=>{dragging=false;});divider.addEventListener('pointercancel',()=>{dragging=false;});
  divider.addEventListener('keydown',e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();const step=pixelDivider()?16:2;setWidth(Number(divider.getAttribute('aria-valuenow'))+(e.key==='ArrowRight'?step:-step));}});
  // イベント登録後に初期画面を描画する。
  render();
})();
