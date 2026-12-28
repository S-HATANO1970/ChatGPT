'use strict';
window.VariableLabels=(()=>{
  const $=id=>document.getElementById(id);
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const statuses=['新規','更新','変更なし','未一致','エラー','空欄'];
  function inspect(text,names,current){
    const source=text.replace(/^\uFEFF/,'');
    const first=source.split(/[\r\n]/).find(s=>s.trim())||'';
    const sep=first.replace(/"(?:[^"]|"")*"/g,'').includes('\t')?'\t':',';
    let header=false;
    const records=[],counts=new Map(),known=new Set(names);
    DataWorksCSV.parse(source,sep,(fields,error)=>{
      if(!error&&fields.length===1&&!fields[0].trim())return;
      const [name='',label='']=fields;
      if(!header&&!records.length&&!error&&fields.length===2&&
        /^(variable|variable[_ ]?name|name|変数名)$/i.test(name.trim())&&
        /^(label|variable[_ ]?label|ラベル|変数ラベル)$/i.test(label.trim())){header=true;return;}
      const reason=error||(fields.length!==2?'2列で入力してください':!name.trim()?'変数名なし':'');
      records.push({name,label:label.trim(),reason});
      counts.set(name,(counts.get(name)||0)+1);
    },true);
    const totals=Object.fromEntries(statuses.map(s=>[s,0])),changes=new Map();
    for(const row of records){
      const {name,label}=row;
      row.old=known.has(name)?current.get(name)||'未設定':'—';
      if(name&&counts.get(name)>1)row.reason='変数名が重複・保留';
      row.status=row.reason?'エラー':!known.has(name)?'未一致':!label?'空欄':
        !current.has(name)?'新規':current.get(name)===label?'変更なし':'更新';
      totals[row.status]++;
      if(['新規','更新'].includes(row.status))changes.set(name,label);
    }
    return {records,totals,changes};
  }
  function csv(labels){
    const quote=x=>'"'+String(x).replaceAll('"','""')+'"';
    return '\uFEFFvariable,label\r\n'+Array.from(labels,([name,label])=>quote(name)+','+quote(label)).join('\r\n')+'\r\n';
  }
  function valid(entries,names){
    const allowed=new Set(names);
    return new Map((Array.isArray(entries)?entries:[]).filter(r=>Array.isArray(r)&&allowed.has(r[0])&&typeof r[1]==='string'&&r[1].trim()));
  }
  // Reconcile by original identifiers. Only explicit rename pairs transfer metadata.
  function reconcile(item,variables,renames=[]){
    const keys=new Map(renames);
    item.labels=valid(Array.from(item.labels,([k,v])=>[keys.get(k)??k,v]),variables.map(v=>v.name));
  }
  // Only explicit saves persist. Never store the source CSV or the user's answers.
  async function restore(item,filename,skipStored=false){
    item.labels=new Map();
    try{
      const digest=await crypto.subtle.digest('SHA-256',item.source);
      item.labelKey='DataWorks.labels.v1:'+filename+':'+Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
      if(skipStored)return;
      const saved=JSON.parse(localStorage.getItem(item.labelKey)||'[]');
      item.labels=valid(saved,item.names);
      item.derivedLabels=Array.isArray(saved)?saved.filter(r=>Array.isArray(r)&&!item.names.includes(r[0])):[];
    }catch{item.labelKey=null;}
  }
  function persist(item){
    if(!item.labelKey)throw Error('ブラウザ保存を利用できません。ラベルCSVを保存してください。');
    const saved=Array.from(item.labels,([k,v])=>{
      const derived=item.transforms?.find(t=>t.target===k);
      return derived?[k,v,derived.name,derived.method]:[k,v];
    });
    if(saved.length)localStorage.setItem(item.labelKey,JSON.stringify(saved));
    else localStorage.removeItem(item.labelKey);
    item.derivedLabels=[];
  }
  function display(labels,mode){
    const name=key=>{
      const value=labels.get(key);
      return !value||mode==='name'?key:mode==='label'?value:key+'：'+value;
    };
    const keys=Array.from(labels.keys()).filter(k=>k&&!Number.isFinite(+k)).sort((a,b)=>b.length-a.length);
    const pattern=keys.length&&mode!=='name'?new RegExp('(?<![a-zA-Z0-9_.])(?:'+keys.map(k=>k.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|')+')(?![a-zA-Z0-9.]|_[a-zA-Z])','gu'):null;
    const text=s=>typeof s==='string'&&pattern?s.replace(pattern,k=>name(k)):s;
    const tooltip=k=>labels.has(k)&&mode!=='name'?k+'：'+labels.get(k):k;
    return {name,text,mode,labels,tooltip};
  }
  function bulk(item,names,onApply){
    const dialog=document.createElement('dialog');
    dialog.className='label-dialog';
    dialog.setAttribute('aria-labelledby','label-heading');
    dialog.innerHTML=`<h2 id="label-heading">変数ラベル一括登録</h2>
      <p class="note">1行に変数名とラベルを入力します。CSV、Excelのタブ区切り、ヘッダー付き（variable,label）に対応しています。既存ラベルは更新されます。空欄と重複した変数は適用しません。</p>
      <label>CSV・TSVファイルを読み込む <input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values"></label>
      <textarea aria-label="変数ラベルの入力" placeholder="Q1,好みの授業形式&#10;Q2.1,小テストの効果" rows="6"></textarea>
      <div class="label-tools"><button type="button" id="label-match">照合してプレビュー</button><span role="status"></span></div>
      <div id="label-preview"></div>
      <div class="label-tools"><button type="button" id="label-cancel">キャンセル</button><button type="button" class="primary" id="label-apply" disabled>適用</button></div>`;
    document.body.append(dialog);
    const input=dialog.querySelector('textarea'),file=dialog.querySelector('input'),status=dialog.querySelector('[role=status]');
    let plan,serial=0;
    function reset(){
      serial++;plan=null;$('label-apply').disabled=true;
      $('label-preview').replaceChildren();status.textContent='';
    }
    function preview(){
      reset();
      plan=inspect(input.value,names,item.labels);
      status.textContent=statuses.map(k=>k+' '+plan.totals[k]+'件').join('　');
      $('label-preview').innerHTML='<table><thead><tr><th>変数名</th><th>現在のラベル</th><th>新しいラベル</th><th>状態</th></tr></thead><tbody>'+
        plan.records.map(r=>`<tr><td>${esc(r.name)}</td><td>${esc(r.old)}</td><td>${esc(r.label)}</td><td class="${r.reason?'text-danger':''}">${r.reason?'エラー・'+esc(r.reason):r.status==='未一致'?'変数なし':r.status}</td></tr>`).join('')+'</tbody></table>';
      $('label-apply').disabled=!plan.changes.size;
      $('label-apply').textContent='適用（'+plan.changes.size+'件）';
    }
    input.oninput=()=>{reset();$('label-apply').textContent='適用';};
    file.onchange=async()=>{
      const f=file.files[0];if(!f)return;
      reset();const id=serial;file.value='';
      try{
        const bytes=await f.arrayBuffer();
        if(serial!==id||!dialog.open)return;
        try{input.value=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
        catch{input.value=new TextDecoder('shift_jis',{fatal:true}).decode(bytes);}
        preview();
      }catch{if(id===serial&&dialog.open)status.textContent='ファイルを読み込めません。文字コードと内容を確認してください。';}
    };
    $('label-match').onclick=preview;
    $('label-cancel').onclick=()=>dialog.close();
    $('label-apply').onclick=()=>{
      if(!plan?.changes.size)return;
      for(const [key,value] of plan.changes)item.labels.set(key,value);
      dialog.close();onApply(plan.changes.size);
    };
    dialog.onclose=()=>dialog.remove();
    dialog.showModal();input.focus();
  }
  function paintGraphs(root,graphs,display,config){
    if(!display.labels.size||display.mode==='name')return;
    for(const image of root.querySelectorAll('img[data-chart]')){
      const graph=graphs[image.dataset.chart];
      const categorical=['cross','group','classification','binary_logit','ordinal_logit'].includes(config.method);
      const edits=(graph.text_positions||[]).filter(p=>!categorical||!['tick','legend'].includes(p.kind)).map(p=>({...p,value:display.text(p.text)})).filter(p=>p.value!==p.text);
      if(!edits.length)continue;
      image.title=Array.from(new Set(edits.map(p=>p.text))).join(' ／ ');
      const key=document.createElement('div');
      key.className='note chart-labels';
      for(const [raw,value] of new Map(edits.map(p=>[p.text,p.value]))){
        const entry=document.createElement('span');
        entry.textContent=value;entry.title=raw;
        if(key.childNodes.length)key.append(' ／ ');
        key.append(entry);
      }
      key.title=image.title;
      image.after(key);
      function paint(){
        if(!image.isConnected||!image.naturalWidth)return;
        const canvas=document.createElement('canvas');
        canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
        const ctx=canvas.getContext('2d');
        if(!ctx)return;
        ctx.drawImage(image,0,0);
        for(const p of edits){
          if(p.angle%90||p.text.includes('\n')||!p.w||!p.h)continue;
          const vertical=p.angle%180!==0;
          const length=vertical?p.h:p.w;
          const center=vertical?p.y+p.h/2:p.x+p.w/2;
          const space=Math.min(center,(vertical?canvas.height:canvas.width)-center)*2-6;
          const width=['axis','title'].includes(p.kind)?Math.min(space,Math.max(length,canvas.width*.42)):length;
          ctx.font=p.size+'px sans-serif';
          if(ctx.measureText(p.value).width>width*1.8)continue;
          ctx.save();
          ctx.fillStyle='white';
          ctx.fillRect(p.x,p.y,p.w,p.h);
          ctx.translate(p.x+p.w/2,p.y+p.h/2);ctx.rotate(-p.angle*Math.PI/180);
          ctx.fillStyle='#172033';ctx.textAlign='center';ctx.textBaseline='middle';
          ctx.fillText(p.value,0,0,width);
          ctx.restore();
        }
        image.src=canvas.toDataURL('image/png');
      }
      if(image.complete)paint();else image.addEventListener('load',paint,{once:true});
    }
  }
  return {inspect,csv,valid,display,restore,persist,bulk,paintGraphs,reconcile};
})();
