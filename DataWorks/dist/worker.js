// One worker owns the dataset and serializes all Python operations.
const VERSION = '0.29.0';
const CDN = `https://cdn.jsdelivr.net/pyodide/v${VERSION}/full/`;
const SOURCES = ['stats_program/__init__.py', 'stats_program/statistical_dataset.py',
  'stats_program/base_analyzer.py', 'stats_program/analysis_output.py',
  'stats_program/statistics/descriptive_analyzer.py', 'stats_program/statistics/group_descriptive_analyzer.py',
  'stats_program/statistics/t_test_analyzer.py', 'stats_program/statistics/t_test_visualizer.py',
  'stats_program/statistics/contingency_model_utils.py', 'stats_program/statistics/rc_optimizer.py',
  'stats_program/statistics/loglinear_analyzer.py', 'stats_program/statistics/rc_association_analyzer.py',
  'stats_program/statistics/contingency_visualizer.py', 'stats_program/statistics/loglinear_visualizer.py',
  'stats_program/statistics/rc_association_visualizer.py', 'stats_program/statistics/correspondence_analyzer.py', 'stats_program/statistics/crosstab_analyzer.py', 'stats_program/statistics/ordinal_tests.py', 'stats_program/statistics/ols_analyzer.py',
  'stats_program/statistics/logistic_regression_analyzer.py', 'stats_program/statistics/binary_logit_analyzer.py',
  'stats_program/statistics/glm_analyzer.py', 'stats_program/statistics/glm_visualizer.py',
  'stats_program/statistics/binary_logit_visualizer.py',
  'stats_program/statistics/multinomial_logit_analyzer.py', 'stats_program/statistics/multinomial_logit_visualizer.py',
  'stats_program/statistics/ordinal_logit_analyzer.py', 'stats_program/statistics/ordinal_logit_visualizer.py',
  'stats_program/machine_learning/ordinal_classifier_analyzer.py', 'stats_program/machine_learning/ordinal_classifier_visualizer.py',
  'stats_program/machine_learning/cross_validation.py',
  'stats_program/machine_learning/split_plan.py',
  'stats_program/statistics/scale_matrix_analyzer.py', 'stats_program/statistics/reliability_analyzer.py',
  'stats_program/statistics/scale_visualizer.py',
  'stats_program/machine_learning/model_summary.py', 'stats_program/machine_learning/portable_model.py', 'stats_program/machine_learning/ml_preprocessing.py', 'stats_program/machine_learning/base_regression_ML_analyzer.py',
  'stats_program/machine_learning/knn_regressor_analyzer.py', 'stats_program/machine_learning/knn_regressor_visualizer.py',
  'stats_program/machine_learning/ridge_regression_analyzer.py', 'stats_program/machine_learning/ridge_regression_visualizer.py',
  'stats_program/machine_learning/linear_regression_ML_analyzer.py', 'stats_program/machine_learning/decision_tree_regressor_analyzer.py',
  'stats_program/machine_learning/random_forest_regressor_analyzer.py', 'stats_program/machine_learning/gradient_boosting_analyzers.py',
  'stats_program/machine_learning/base_classifier_analyzer.py', 'stats_program/machine_learning/logistic_regression_classifier_analyzer.py',
  'stats_program/machine_learning/decision_tree_classifier_analyzer.py', 'stats_program/machine_learning/random_forest_classifier_analyzer.py',
  'stats_program/machine_learning/svm_classifier_analyzer.py', 'stats_program/machine_learning/base_classifier_visualizer.py',
  'stats_program/base_visualizer.py', 'stats_program/graph_output.py',
  'stats_program/plot_helpers.py', 'stats_program/analyzer_types.py', 'stats_program/machine_learning/model_plots.py',
  'stats_program/statistics/descriptive_visualizer.py', 'stats_program/statistics/group_descriptive_visualizer.py',
  'stats_program/statistics/crosstab_visualizer.py', 'stats_program/statistics/ols_visualizer.py',
  'stats_program/machine_learning/regression_visualizer.py', 'stats_program/machine_learning/linear_regression_ML_visualizer.py',
  'stats_program/machine_learning/decision_tree_regressor_visualizer.py', 'stats_program/machine_learning/random_forest_regressor_visualizer.py',
  'stats_program/machine_learning/logistic_regression_classifier_visualizer.py', 'stats_program/machine_learning/decision_tree_classifier_visualizer.py',
  'stats_program/machine_learning/random_forest_classifier_visualizer.py', 'stats_program/machine_learning/svm_classifier_visualizer.py',
  'stats_program/statistics/correlation_visualizer.py', 'stats_program/statistics/nonparametric_visualizer.py',
  'stats_program/statistics/pca_visualizer.py', 'stats_program/statistics/factor_visualizer.py',
  'stats_program/machine_learning/cluster_analyzer.py', 'stats_program/machine_learning/cluster_visualizer.py',
  'stats_program/statistics/pca_analyzer.py', 'stats_program/statistics/factor_analyzer.py',
  'stats_program/statistics/sem_analyzer.py', 'stats_program/statistics/sem_least_squares.py', 'stats_program/statistics/sem_visualizer.py',
  'stats_program/statistics/cfa_analyzer.py', 'stats_program/statistics/cfa_visualizer.py',
  'stats_program/_test_data.py', 'stats_program/statistics/correlation_analyzer.py', 'stats_program/statistics/partial_correlation_analyzer.py',
  'stats_program/statistics/brunner_munzel_analyzer.py', 'stats_program/statistics/mann_whitney_analyzer.py',
  'stats_program/statistics/kruskal_wallis_analyzer.py', 'stats_program/statistics/wilcoxon_signed_rank_analyzer.py',
  'statistical_extensions.py', 'statistical_extension_display.py', 'efa.py', 'web_core.py'];
let pyodide, initializing, plotFontPromise, queue = Promise.resolve();
const status = (message) => postMessage({type:'progress', message});
async function ensurePlotFont() {
  if (!plotFontPromise) plotFontPromise = (async()=>{
    status('グラフ用の日本語フォントを準備しています…');
    const response = await fetch(new URL('./assets/fonts/NotoSansJP-Regular.otf',import.meta.url));
    if (!response.ok) throw new Error(`日本語フォントを取得できませんでした（HTTP ${response.status}）。`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if(bytes.byteLength>8*1024*1024 || String.fromCharCode(...bytes.subarray(0,4))!=='OTTO') {
      throw new Error('日本語フォントの形式またはサイズが不正です。assets/fontsを確認してください。');
    }
    pyodide.FS.mkdirTree('/home/pyodide/fonts');
    pyodide.FS.writeFile('/home/pyodide/fonts/NotoSansJP-Regular.otf',bytes);
    await pyodide.runPythonAsync('web_core.configure_plot_font()');
  })().catch(error=>{plotFontPromise=null;throw error;});
  return plotFontPromise;
}
async function initialize() {
  if (pyodide) return;
  if (initializing) return initializing;
  initializing = (async () => {
    status('Pyodideを読み込んでいます…');
    const {loadPyodide} = await import(CDN + 'pyodide.mjs');
    const runtime = await loadPyodide({indexURL:CDN});
    if (runtime.version !== VERSION) throw new Error('Pyodideのバージョンが固定環境と一致しません。');
    status('NumPy・pandasを準備しています…');
    await runtime.loadPackage(['numpy','pandas'], {messageCallback:status});
    for (const folder of ['statistics', 'machine_learning']) {
      runtime.FS.mkdirTree('/home/pyodide/stats_program/' + folder);
    }
    const sources = await Promise.all(SOURCES.map(async file => {
      const sourceUrl = new URL(`./python/${file}`, import.meta.url);
      sourceUrl.search = new URL(import.meta.url).search;
      const response = await fetch(sourceUrl, {cache:'no-cache'});
      if (!response.ok) throw new Error(`Pythonソースの取得に失敗しました：python/${file} (HTTP ${response.status})。ページを再読み込みしてください。解消しない場合は、DataWorks の dist 一式が同じ版で配置されているか確認してください。`);
      return [file, await response.text()];
    }));
    for (const [file, source] of sources) runtime.FS.writeFile(`/home/pyodide/${file}`, source);
    await runtime.runPythonAsync('import web_core, efa, stats_program.ols_analyzer, stats_program.pca_analyzer, stats_program.factor_analyzer; web_core.verify_versions()');
    pyodide = runtime;
    return {version:runtime.version};
  })();
  try {return await initializing;} finally {initializing = null;}
}
// Reuse the original non-exportable key. Serialize first writes across tabs.
async function legacyKey(create=false) {
  if (!self.crypto?.subtle || !self.indexedDB) throw new Error('暗号化にはHTTPSまたはlocalhostとブラウザのサイトデータ保存が必要です。');
  const candidate=create && await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  return new Promise((resolve,reject)=>{
    const open=indexedDB.open('DataWorks-models',1);
    open.onupgradeneeded=()=>{
      if(create)open.result.createObjectStore('keys');
      else open.transaction.abort();
    };
    open.onerror=()=>reject(new Error('暗号鍵を開けません。サイトデータの保存設定を確認してください。'));
    open.onsuccess=()=>{
      const db=open.result, tx=db.transaction('keys',create?'readwrite':'readonly');
      const store=tx.objectStore('keys'), read=store.get('v1');
      read.onsuccess=()=>{if(!read.result && create)store.add(candidate,'v1');};
      tx.oncomplete=()=>resolve(read.result || candidate);
      tx.onabort=()=>reject(new Error('暗号鍵を保存できません。サイトデータの保存設定を確認してください。'));
      db.close();
    };
  });
}
const modelHeader=()=>new TextEncoder().encode('DataWorks-1-'+VERSION);
const modelLimit=128*1024*1024;
async function saveModel(modelId,format='portable',variableLabels) {
  if(!['portable','encrypted'].includes(format))throw new Error('保存形式を選択してください。');
  const encrypted=format==='encrypted';
  const key=encrypted?await legacyKey(true):null;
  if(encrypted && !key)throw new Error('暗号鍵を取得できません。');
  pyodide.globals.set('_model_id',modelId);
  let proxy;
  try {
    pyodide.globals.set('_display_labels',JSON.stringify(variableLabels||[]));
    proxy=pyodide.runPython(encrypted?'web_core.model_bytes(_model_id, for_encryption=True, variable_labels=_display_labels)':'web_core.model_bytes(_model_id, variable_labels=_display_labels)');
    const bytes=proxy.toJs();
    if(bytes.byteLength+(encrypted?28:0)>modelLimit)throw new Error('モデルが128 MiBを超えています。');
    if(encrypted){
      const iv=crypto.getRandomValues(new Uint8Array(12));
      const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:modelHeader()},key,bytes);
      return new Blob([iv,cipher]);
    }
    return new Blob([bytes],{type:'application/json;charset=utf-8'});
  } finally {
    proxy?.destroy();
    pyodide.globals.delete('_model_id');
    pyodide.globals.delete('_display_labels');
  }
}
async function openModel(content,filename='') {
  if(!content.byteLength || content.byteLength>modelLimit)throw new Error('モデルファイルのサイズが不正です。');
  const portable=filename ? /\.json$/i.test(filename)
    : new TextDecoder().decode(new Uint8Array(content,0,Math.min(64,content.byteLength))).trimStart().startsWith('{');
  let bytes=content;
  if(!portable){
    try {
      const key=await legacyKey();
      if(!key || content.byteLength<=28)throw new Error();
      bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(content,0,12),additionalData:modelHeader()},key,new Uint8Array(content,12));
    } catch {
      throw new Error('モデルを確認できません。暗号化されたファイルは保存元のブラウザ・プロファイル・サイトで開いてください。');
    }
  }
  await pyodide.loadPackage(portable?['scipy']:['scipy','scikit-learn','statsmodels','matplotlib'],{messageCallback:status});
  const proxy=pyodide.toPy(new Uint8Array(bytes));
  try {
    pyodide.globals.set('_model_bytes',proxy);
    const metadata=JSON.parse(pyodide.runPython(portable
      ? 'web_core.restore_portable_model(_model_bytes)'
      : 'web_core.restore_authenticated_model(_model_bytes)'));
    return {...metadata,legacy:!portable};
  } finally {
    pyodide.globals.delete('_model_bytes');
    proxy.destroy();
  }
}
async function execute(message) {
  const {id, action, payload} = message;
  try {
    if (action === 'init') {
      await initialize();
      const limits = JSON.parse(await pyodide.runPythonAsync("__import__('json').dumps(web_core.limits())"));
      postMessage({id, data:{version:pyodide.version, limits}});return;
    }
    if (!pyodide) throw new Error('先にPyodideを読み込んでください。');
    if(action==='save_model'){postMessage({id,data:await saveModel(payload.model_id,payload.format,payload.variable_labels)});return;}
    if(action==='open_model'){postMessage({id,data:await openModel(payload.content,payload.filename)});return;}
    if (action === 'split_preview') {
      await pyodide.loadPackage(['scikit-learn']);
      await pyodide.runPythonAsync("web_core.verify_versions(['scikit-learn'])");
    }
    if (action === 'analyze') {
      const packages = ['scipy','matplotlib'];
      const {method, model, paired_test, group_test} = payload;
      if (['glm','ols','binary_logit','regression','classification','cluster','reliability'].includes(method))
        packages.push('scikit-learn');
      if (['glm','ols','binary_logit','multinomial_logit','ordinal_logit','cross','ca','contingency'].includes(method)
          || (method === 'classification' && ['ordered_logit','ordered_probit'].includes(model))
          || (method === 'paired' && ['sign','friedman'].includes(paired_test))
          || (method === 'group' && group_test === 'jt'))
        packages.push('statsmodels');
      status('分析ライブラリを準備しています…');
      await pyodide.loadPackage(packages, {messageCallback:status});
      pyodide.globals.set('_package_check',JSON.stringify(packages));
      try {await pyodide.runPythonAsync("web_core.verify_versions(__import__('json').loads(_package_check))");}
      finally {pyodide.globals.delete('_package_check');}
      try {await ensurePlotFont();}
      catch (error) {status(`${error.message} 数値結果の計算を続行します。`);}
      status('分析・グラフ作成を実行しています…');
    }
    let proxy, data;
    try {
      if (action === 'save_project' || action === 'open_project') {
        const saving = action === 'save_project';
        if(payload.content.byteLength > 33*1024*1024) throw new Error('ファイルが大きすぎます。');
        proxy = pyodide.toPy(new Uint8Array(payload.content));
        pyodide.globals.set('_csv_bytes', proxy);
        if(saving) pyodide.globals.set('_request_payload', JSON.stringify(payload.metadata));
        const result = await pyodide.runPythonAsync(saving
          ? "web_core.save_project(_csv_bytes, __import__('json').loads(_request_payload))"
          : "web_core.open_project(_csv_bytes)");
        try {
          if(saving) data=result.toJs();
          else {
            const [bytes, text]=result.toJs();
            data={...JSON.parse(text),source:bytes.slice().buffer};
          }
        } finally { result.destroy(); }
      } else if (action === 'load' || action === 'predict_csv') {
        const maxBytes = pyodide.runPython('web_core.MAX_FILE_BYTES');
        if (payload.content.byteLength > maxBytes) throw new Error('CSVファイルは10 MiB以下にしてください。');
        proxy = pyodide.toPy(new Uint8Array(payload.content));
        pyodide.globals.set('_csv_bytes', proxy);
        pyodide.globals.set('_csv_name', action==='load'?payload.filename:payload.model_id);
        const text = await pyodide.runPythonAsync(action==='load'
          ? "web_core.dispatch('load', {'content': _csv_bytes, 'filename': _csv_name, 'keep_existing': True})"
          : "web_core.dispatch('predict_csv', {'content': _csv_bytes, 'model_id': _csv_name})");
        data = JSON.parse(text);
      } else {
        pyodide.globals.set('_request_action', action);
        pyodide.globals.set('_request_payload', JSON.stringify(payload));
        const text = await pyodide.runPythonAsync("web_core.dispatch(_request_action, __import__('json').loads(_request_payload))");
        data = JSON.parse(text);
      }
    } finally {
      if (proxy) proxy.destroy();
      for (const name of ['_csv_bytes','_csv_name','_request_action','_request_payload']) {
        if (pyodide.globals.has(name)) pyodide.globals.delete(name);
      }
    }
    // Reply only after cleanup succeeds; never send success followed by an error.
    postMessage({id, data});
  } catch (error) {
    const raw = String(error.message || error);
    const match = raw.match(/(?:ValueError|TypeError|KeyError|RuntimeError): ([^\r\n]+)/g);
    postMessage({id, error:match ? match.at(-1).replace(/^\w+Error: /,'') : raw, detail:raw});
  }
}
self.onmessage = event => {queue = queue.then(() => execute(event.data)).catch(error => postMessage({id:event.data.id,error:String(error)}));};
