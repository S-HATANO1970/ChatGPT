const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
module.exports=async()=>{
 const root=path.join(__dirname,'..','dist');
 const dom=new JSDOM(fs.readFileSync(path.join(root,'index.html'),'utf8'),{url:'http://localhost:8000/',runScripts:'outside-only'});
 const w=dom.window;w.structuredClone=structuredClone;
 const saved=new Map(),calls=[];let serial=0,active;
 w.Worker=class{
  postMessage(message){calls.push(message);const {action,payload,id}=message;let data,error;
   if(action==='init')data={version:'test',limits:{max_file_bytes:10*1024*1024,max_datasets:5,max_total_file_bytes:20*1024*1024,max_results:3}};
   if(action==='load'){
    if(payload.filename==='bad.csv')error='CSVの形式を読み取れません。';
    else {active='dataset-'+(++serial);data={dataset_id:active,filename:payload.filename,rows:30,columns:2,variables:[{name:'x',type:'numeric',can_log:true,use:true,missing:0,examples:['1']},{name:'y',type:'numeric',can_log:false,use:true,missing:0,examples:['0']}],preview:[[1,0]]};saved.set(active,structuredClone(data));}
   }
   if(action==='save_project')data=new Uint8Array([80,75]);
   if(action==='open_project'){
    const metadata=calls.findLast(c=>c.action==='save_project').payload.metadata;
    const original=saved.get(active);
    active='dataset-'+(++serial);
    const copy={...original,dataset_id:active};
    saved.set(active,copy);
    data={data:copy,metadata,source:new ArrayBuffer(20),names:['x','y'],transforms:metadata.transforms};
   }
   if(action==='transform'){
    data=saved.get(active);
    data.variables.splice(1,0,{name:payload.name+'_'+payload.method,type:'numeric',use:true,missing:0,examples:['0']});
    data.columns++;data.preview[0].splice(1,0,0);
   }
   if(action==='configure'){data=saved.get(active);data.variables=payload.schema.map((v,i)=>({...data.variables[i],...v}));}
   if(action==='switch_dataset'){active=payload.dataset_id;data=saved.get(active);}
   if(action==='close_dataset'){saved.delete(payload.dataset_id);active=saved.keys().next().value;data=active?saved.get(active):null;}
   if(action==='analyze')data={row_count:30,n:30,excluded:0,warnings:[],preprocessing:[],tables:[{title:'結果 '+active,columns:['値'],rows:[[serial]]}],graphs:[]};
   setImmediate(()=>this.onmessage({data:{id,data:structuredClone(data),error}}));
  }
  terminate(){}
 };
 w.eval(fs.readFileSync(path.join(root,'app.js'),'utf8'));
 const q=s=>{const e=w.document.querySelector(s);assert.ok(e,s);return e;};
 const click=s=>q(s).click();
 const settle=async()=>{for(let i=0;i<8;i++)await new Promise(r=>setImmediate(r));};
 const change=(s,value)=>{const e=q(s);e.value=value;e.dispatchEvent(new w.Event('change',{bubbles:true}));};
 const upload=async files=>{
   const e=q('#csv-file');Object.defineProperty(e,'files',{configurable:true,value:files.map(name=>({name,size:20,arrayBuffer:async()=>new ArrayBuffer(0)}))});
   e.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
 };
 click('[data-action=init]');await settle();
 assert.equal(q('#csv-file').multiple,true);
 await upload(['同名.csv']);
 const first=q('#dataset-select').value;
 assert.equal(q('[data-add-dataset]').disabled,false);
 click('#variable-form [type=submit]');await settle();
 click('[data-method=ols]');change('[name=target]','y');click('[name=predictor][value=x]');change('[data-degree=x]','3');
 click('#analysis-form [type=submit]');await settle();
 const firstResult=q('#output').textContent;
 assert.match(firstResult,/多項式：x 3次/);
 click('[data-add-dataset]');
 assert.equal(w.document.querySelector('[data-add-dataset]'),null);
 assert.equal(q('[data-close-dataset]').disabled,false);
 let readLarge=false;
 const sizeInput=q('#csv-file');
 Object.defineProperty(sizeInput,'files',{configurable:true,value:[0,1].map(i=>({name:'big'+i+'.csv',size:10*1024*1024,arrayBuffer:async()=>{readLarge=true;return new ArrayBuffer(0);}}))});
 sizeInput.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
 assert.equal(readLarge,false);
 assert.match(q('#message').textContent,/20 MiB/);
 await upload(['同名.csv']);
 const second=q('#dataset-select').value;
 assert.notEqual(first,second);
 assert.equal(q('#dataset-select').options.length,2);
 click('#variable-form [type=submit]');await settle();
 click('#analysis-form [type=submit]');await settle();
 assert.match(q('#output').textContent,/結果 dataset-2/);
 change('#dataset-select',first);await settle();
 assert.equal(q('[data-degree=x]').value,'3');
 assert.match(q('#output').textContent,/結果 dataset-1/);
 assert.doesNotMatch(q('#output').textContent,/結果 dataset-2/);
 assert.equal(q('#result-history').options.length,1);
 click('[data-step="4"]');
 assert.equal(q('#observation-dataset').hidden,false);
 assert.equal(q('#observation-dataset #dataset-select').value,first);
 assert.equal(w.document.querySelectorAll('#dataset-select').length,1);
 change('#dataset-select',second);await settle();
 assert.equal(q('#structure').hidden,false);
 assert.equal(q('#dataset-select').value,second);
 change('#dataset-select',first);await settle();
 click('[data-step="3"]');
 assert.equal(q('#observation-dataset').hidden,true);
 assert.equal(q('#controls #dataset-select').value,first);
 // Unconfirmed type edits survive switching and are not silently applied.
 click('[data-step="2"]');change('[data-type="0"]','category');
 click('[data-column="1"]');
 q('#var-search').value='y';
 q('#var-search').dispatchEvent(new w.Event('input'));
 change('#dataset-select',second);await settle();
 change('#dataset-select',first);await settle();
 assert.equal(q('#var-search').value,'y');
 assert.equal(q('#var-title').textContent,'y');
 assert.equal(q('[data-type="0"]').value,'category');
 assert.equal(q('[data-step="3"]').disabled,true);
 // Malformed additional CSV leaves the active data and every saved session intact.
 click('[data-add-dataset]');await upload(['bad.csv']);
 assert.equal(q('#dataset-select').value,first);
 assert.equal(q('#dataset-select').options.length,2);
 assert.match(q('#message').textContent,/CSVの形式/);
 await upload(['追加1.csv','追加2.csv']);
 assert.equal(q('#dataset-select').options.length,4);
 click('[data-add-dataset]');
 let read=false;const e=q('#csv-file');
 Object.defineProperty(e,'files',{configurable:true,value:[0,1].map(i=>({name:'over'+i+'.csv',size:1,arrayBuffer:async()=>{read=true;return new ArrayBuffer(0);}}))});
 e.dispatchEvent(new w.Event('change',{bubbles:true}));await settle();
 assert.equal(read,false);
 assert.match(q('#message').textContent,/5件/);
 for(let i=0;i<4;i++){click('[data-close-dataset]');await settle();}
 assert.equal(w.document.querySelector('#dataset-select'),null);
 assert.ok(q('#csv-file'));
 assert.equal(saved.size,0);
 await upload(['transform.csv']);
 assert.deepEqual(Array.from(q('[data-conversion="0"]').options,o=>o.value),['z','ln','log10']);
 assert.deepEqual(Array.from(q('[data-conversion="1"]').options,o=>o.value),['z']);
 click('[data-identifier="0"]');
 click('[data-identifier="1"]');
 click('#variable-form [type=submit]');await settle();
 assert.match(q('#controls').textContent,/分析対象の変数がありません/);
 assert.match(q('#output').textContent,/識別用/);
 click('#controls [data-step="2"]');
 click('[data-identifier="1"]');
 click('#variable-form [type=submit]');await settle();
 assert.deepEqual(Array.from(q('[name=target]').options,o=>o.value).filter(Boolean),['y']);
 for(const mode of ['ml','stats']){
   click('#controls button[data-mode='+mode+']');
   const methods=Array.from(w.document.querySelectorAll('button[data-method]'),b=>b.dataset.method);
   assert.ok(methods.length);
   for(const method of methods){
     click('[data-method="'+method+'"]');
     assert.equal(q('#analysis-form').querySelector('[value="x"]'),null,method);
   }
 }
 click('[data-method=ols]');
 assert.equal(q('[name=show_identifiers]').checked,false);
 click('#controls [data-step="2"]');
 click('[data-identifier="0"]');
 click('#variable-form [type=submit]');await settle();
 change('[name=target]','y');
 click('[name=predictor][value=x]');
 click('#controls [data-step="2"]');
 click('[data-identifier="0"]');
 click('#variable-form [type=submit]');await settle();
 assert.equal(q('#analysis-form').querySelector('[value="x"]'),null);
 click('#controls [data-step="2"]');
 click('[data-identifier="0"]');
 click('#variable-form [type=submit]');await settle();
 assert.equal(q('[name=predictor][value=x]').checked,false);
 click('#controls [data-step="2"]');
 click('[data-identifier="0"]');
 click('#variable-form [type=submit]');await settle();
 click('#controls [data-step="2"]');
 click('[data-identifier="0"]');
 change('[data-type="1"]','category');
 assert.equal(w.document.querySelector('[data-transform="1"]'),null);
 click('[data-use="1"]');
 change('[data-conversion="0"]','ln');
 click('[data-transform="0"]');await settle();
 assert.equal(q('#var-title').textContent,'x_ln');
 assert.equal(q('[data-editor="1"]').hidden,false);
 assert.equal(q('#output th.var-active').textContent,'x_ln');
 assert.equal(q('[data-type="1"]').getAttribute('aria-label'),'x_lnの型');
 assert.equal(q('[data-type="2"]').value,'category');
 assert.equal(q('[data-use="2"]').checked,false);
 w.URL.createObjectURL=()=>'blob:test';
 w.URL.revokeObjectURL=()=>{};
 let filename;
 w.HTMLAnchorElement.prototype.click=function(){filename=this.download;};
 click('[data-save-project]');await settle();
 assert.match(filename,/\.dworks$/);
 assert.equal(calls.at(-1).payload.metadata.confirmed,false);
 click('[data-add-dataset]');
 await upload([filename]);
 assert.equal(calls.at(-1).action,'open_project');
 assert.equal(q('[data-type="2"]').value,'category');
 assert.equal(q('[data-use="2"]').checked,false);
 dom.window.close();
 console.log('Dataset UI OK: duplicate filenames, settings/history, unconfirmed edits, multi-upload, atomic failure, preflight limits and close');
};
if(require.main===module)module.exports().catch(e=>{console.error(e);process.exitCode=1;});
