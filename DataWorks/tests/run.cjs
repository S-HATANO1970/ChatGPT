const fs=require('node:fs');
const path=require('node:path');
const {loadPyodide}=require('pyodide');
require('./test-cleaning.cjs');
(async()=>{
  const runtime=await loadPyodide();
  await runtime.loadPackage(['numpy','pandas','scipy','matplotlib','scikit-learn','statsmodels']);
  const root=path.join(__dirname,'..','dist','python');
  for (const dir of ['stats_program','stats_program/statistics','stats_program/machine_learning']) {
    runtime.FS.mkdirTree('/home/pyodide/'+dir);
    for (const file of fs.readdirSync(path.join(root,dir))) {
      if (file.endsWith('.py')) runtime.FS.writeFile('/home/pyodide/'+dir+'/'+file,fs.readFileSync(path.join(root,dir,file),'utf8'));
    }
  }
  runtime.FS.writeFile('/home/pyodide/web_core.py',fs.readFileSync(path.join(root,'web_core.py'),'utf8'));
  runtime.FS.writeFile('/home/pyodide/statistical_extensions.py',fs.readFileSync(path.join(root,'statistical_extensions.py'),'utf8'));
  runtime.FS.writeFile('/home/pyodide/statistical_extension_display.py',fs.readFileSync(path.join(root,'statistical_extension_display.py'),'utf8'));
  runtime.FS.writeFile('/home/pyodide/efa.py',fs.readFileSync(path.join(root,'efa.py'),'utf8'));
  runtime.FS.mkdirTree('/home/pyodide/fonts');
  runtime.FS.writeFile('/home/pyodide/fonts/NotoSansJP-Regular.otf',fs.readFileSync(path.join(__dirname,'..','dist','assets','fonts','NotoSansJP-Regular.otf')));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_glm.py'),'utf8'));
  if(process.argv.includes('--glm'))return;
  if(process.argv.includes('--core'))return runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_core.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_ca.py'),'utf8'));
  if(process.argv.includes('--ca'))return;
  if(process.argv.includes('--sem-reference')){
    const output=require('node:child_process').execFileSync(process.env.RSCRIPT||'Rscript',
      [path.join(__dirname,'sem_reference.R')],{encoding:'utf8',windowsHide:true});
    const [data,expected]=output.split(/---\r?\n/);
    runtime.FS.writeFile('sem_data.csv',data);
    runtime.FS.writeFile('sem_expected.txt',expected);
    await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'compare_sem.py'),'utf8'));
  }
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_sem.py'),'utf8'));
  if(process.argv.includes('--sem'))return require('./test-extensions-ui.cjs')();
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_cfa.py'),'utf8'));
  if(process.argv.includes('--cfa'))return require('./test-extensions-ui.cjs')();
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_contingency_models.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_core.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_extensions.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_rank_analyzers.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_interactions.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_ols_analyzer.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_ols_visualizer.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_logistic_regression.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_visualizers.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_ml_regression_analyzers.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_ml_classification_analyzers.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_cluster_analyzer.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_efa.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_pca.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_multivariate_analyzers.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_datasets.py'),'utf8'));
  await runtime.runPythonAsync(fs.readFileSync(path.join(__dirname,'test_cleaning.py'),'utf8'));
  await require('./test-worker.cjs')();
  await require('./test-datasets-ui.cjs')();
  await require('./test-extensions-ui.cjs')();
  require('./test-ui.cjs');
})().catch(error=>{console.error(error);process.exitCode=1;});
