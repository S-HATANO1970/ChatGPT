const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const read=p=>fs.readFileSync(p,'utf8');
async function test(){
  const w=new JSDOM(read('index.html'),{url:'http://localhost/',runScripts:'outside-only'}).window;
  const d=w.document,q=s=>{const e=d.querySelector(s);assert.ok(e,s);return e;};
  const click=s=>q(s).click(),settle=()=>new Promise(r=>setImmediate(r));
  const change=e=>e.dispatchEvent(new w.Event('change',{bubbles:true}));
  const names=['Q1','Q2.1','Q2.2','Q7'];
  const bytes=s=>new TextEncoder().encode(s).buffer;
  const source=bytes(names.join(',')+'\n10,20,30,40\n11,21,31,41');
  const jobs=[];
  Object.defineProperty(w,'crypto',{value:require('node:crypto').webcrypto});
  w.structuredClone=structuredClone;w.TextDecoder=TextDecoder;
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;this.onclose();};
  w.Worker=class{
    postMessage({action,id,payload}){
      jobs.push({action,payload});
      const variables=names.map(name=>({name,type:'numeric',use:true,examples:[],missing:0}));
      const data=action==='analyze'?{row_count:2,n:2,excluded:0,warnings:[],preprocessing:[],graphs:[],
        tables:[{title:'相関',columns:['変数','Q1','Q2.1'],rows:[['Q1',1,.5],['Q2.1',.5,1]]}]}:
        {dataset_id:'1',filename:'test.csv',rows:2,columns:4,variables,preview:[[10,20,30,40]]};
      this.onmessage({data:{id,data}});
    }
  };
  for(const el of d.querySelectorAll('script[src]'))w.eval(read(el.getAttribute('src').split('?')[0]));
  const L=w.VariableLabels;
  const labels=new Map([['Q1','元'],['Q7','維持']]);
  const plan=L.inspect('\ufeffvariable,label\r\nQ2.2,"a,b""c"\rQ1,変更\nQ7,\nQ2.1,1\nQ2.1,2\nQ9,不明\nX,余分,列\n\n',names,labels);
  assert.deepEqual([...plan.changes.keys()],['Q2.2','Q1']);
  assert.equal(plan.changes.get('Q2.2'),'a,b"c');
  assert.deepEqual({...plan.totals},{新規:1,更新:1,変更なし:0,未一致:1,エラー:3,空欄:1});
  assert.equal(L.inspect('Q1,"a',names,labels).totals.エラー,1);
  assert.equal(L.inspect('Q1,元',names,labels).totals.変更なし,1);
  assert.equal(L.inspect(' Q1,別',names,labels).totals.未一致,1);
  assert.equal(L.inspect('Q1\t"a,b"\n',names,labels).changes.get('Q1'),'a,b');
  const item={labels:new Map([['old','保持'],['drop','除去'],['Q1','並替']])};
  L.reconcile(item,[{name:'Q1'},{name:'new'},{name:'added'}],[['old','new']]);
  assert.equal(item.labels.get('new'),'保持');assert.equal(item.labels.get('Q1'),'並替');
  assert.equal(item.labels.size,2);
  const original=new Map([['Q1','a,b"c\nd'],['Q7','同名']]);
  assert.equal(JSON.stringify([...L.inspect(L.csv(original),names,new Map()).changes]),JSON.stringify([...original]));
  click('[data-action=init]');await settle();
  Object.defineProperty(q('#csv-file'),'files',{value:[{name:'test.csv',size:source.byteLength,arrayBuffer:async()=>source.slice(0)}]});
  change(q('#csv-file'));
  for(let i=0;i<100&&!d.querySelector('#label-set');i++)await new Promise(r=>setTimeout(r,5));
  const set=v=>{q('#label-value').value=v;click('#label-set');};
  assert.equal(q('#var-title').textContent,'Q1');
  set('仮');set('変更');assert.equal(q('#var-title').textContent,'Q1：変更');
  click('#label-delete');assert.equal(q('#var-title').textContent,'Q1');
  click('#label-bulk');
  q('dialog textarea').value='Q2.1\t同名\nQ1\t同名';
  click('#label-match');assert.equal(q('#var-title').textContent,'Q1');
  click('#label-apply');
  assert.equal(q('#output th').textContent,'Q1：同名');
  click('#label-bulk');
  const file=q('dialog input');
  Object.defineProperty(file,'files',{value:[{arrayBuffer:async()=>bytes('variable,label\nQ7,"出席,率"')}]});
  change(file);await settle();click('#label-apply');
  click('#label-persist');
  for(const [filename,buf,count] of [['test.csv',source,3],['other.csv',source,0],['test.csv',bytes('other'),0]]){
    const item={source:buf,names};await L.restore(item,filename);
    assert.equal(item.labels.size,count);
    if(count)assert.equal(item.labels.get('Q7'),'出席,率');
  }
  const scales=names.map((_,i)=>q('[data-column="'+i+'"] .variable-type-badge[data-scale]').textContent);
  click('#direct-analysis');await settle();
  const mode=v=>{q('#label-mode').value=v;change(q('#label-mode'));};
  mode('label');
  for(const name of names.slice(0,2)){
    const option=q('select[name=target] option[value="'+name+'"]');
    assert.ok(option.textContent.endsWith(' '+scales[names.indexOf(name)]));
    assert.equal(option.title,name);assert.ok(option.textContent.startsWith('同名'));
  }
  const target=q('select[name=target]');target.value='Q2.1';change(target);
  click('#analysis-form [type=submit]');await settle();
  const job=jobs.find(j=>j.action==='analyze');
  assert.equal(job.payload.target,'Q2.1');
  const count=jobs.length;
  for(const [m,value] of [['name','Q1'],['both','Q1：同名'],['label','同名']]){
    mode(m);assert.equal(q('.result-table td').textContent,value);
    assert.equal(q('.result-table td:nth-child(3)').textContent,'0.5');
  }
  click('#steps [data-step="2"]');set('新しい名前');click('#steps [data-step="3"]');
  assert.equal(q('.result-table td').textContent,'新しい名前');
  assert.equal(jobs.length,count);
  w.close();console.log('Variable labels OK');
}
test().catch(e=>{console.error(e);process.exitCode=1;});
