'use strict';
// CSVの字句解析。引用符内の行末はそのまま保持する。
function parseCSV(text){
 const rows=[];let fields=[],cell='',quoted=false,closed=false;
 function endField(){fields.push(cell===''?null:cell);cell='';closed=false}
 for(let i=0;i<text.length;i++){
 const c=text[i];
 if(quoted){
 if(c!=='"')cell+=c;
 else if(text[i+1]==='"'){cell+='"';i++}
 else{quoted=false;closed=true}
 }else if(c===',')endField();
 else if(c==='\r'||c==='\n'){
 endField();rows.push(fields);fields=[];
 if(c==='\r'&&text[i+1]==='\n')i++
 }else if(c==='"'&&!cell&&!closed)quoted=true;
 else if(closed||c==='"')throw Error((rows.length+1)+' 行目の引用符が不正です。');
 else cell+=c
 }
 if(quoted)throw Error('閉じていない引用符があります。');
 if(fields.length||cell||closed){endField();rows.push(fields)}
 if(rows.length<2)throw Error('見出しと1行以上のデータが必要です。');
 const headers=rows.shift().map(s=>s??'');
 const bad=rows.findIndex(r=>r.length!==headers.length);
 if(bad>=0)throw Error((bad+2)+' 行目の列数が見出しと一致しません。');
 if(rows.length*headers.length>10000000)throw Error('1,000万セル以内のCSVを指定してください。');
 return {headers,columns:headers.map((_,i)=>rows.map(r=>r[i])),size:rows.length}
}
const numeric=x=>/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(String(x).trim())&&finite(+x);
function infer(col){
 const a=col.filter(x=>x!==null);
 if(!a.length)return ['nominal','全件欠損のため型は未確定です。'];
 if(a.some(x=>/^[+-]?0\d/.test(x.trim())||numeric(x)&&Number.isInteger(+x)&&!integer(+x)))return ['nominal','コードや長い番号を文字列で保持します。'];
 if(!a.every(numeric))return ['nominal',''];
 if(a.every(x=>+x===0||+x===1))return ['binary',''];
 if(a.every(x=>integer(+x)))return new Set(a).size<=10
  ?['ordinal','値が10種類以下のため順序尺度を選択しました。数量を表す場合は「整数値」に変更してください。']
  :['integer',''];
 return ['continuous','']
}
// 「NA」は正当なカテゴリ名でもあるため、置換は列ごとの明示操作に限定する。
const isNA=x=>typeof x==='string'&&x.trim()==='NA';

function affectedRows(col,test){
 const rows=[];let count=0;
 col.forEach((x,i)=>{if(test(x)){count++;if(rows.length<8)rows.push(i+1)}});
 return {count,text:rows.join('・')+'行目'+(count>rows.length?' ほか'+(count-rows.length)+'件':'')}
}
function acceptsValue(type,x){
 if(x===null)return true;
 if(!finite(x)&&!(typeof x==='string'&&x.length))return false;
 if(type==='nominal'||type==='ordinal')return true;
 return numeric(x)&&(type==='continuous'||integer(+x)&&(type!=='binary'||+x===0||+x===1))
}
function conversionProblem(v,col,importing=false){
 const invalid=x=>!acceptsValue(v.type,x);
 const rows=affectedRows(col,invalid);
 if(!rows.count)return '';
 const sample=col.find(invalid),na=col.some(x=>invalid(x)&&isNA(x));
 const example=JSON.stringify(String(sample).slice(0,65));
 let tip='「名義尺度」で読み込み、分析モードの「変数編集」で対象の値を修正してから型を変更してください。';
 if(!importing)tip='「データを編集」で対象の値を修正するか、欠損値に置換してから型を変更してください。';
 if(v.type==='binary')tip='二値に使えるのは0と1だけです。'+tip;
 if(v.type==='integer'&&numeric(sample))tip=Number.isInteger(+sample)?'正確に扱える整数の範囲を超えています。識別番号は名義尺度で保持してください。':'小数が含まれています。小数を残す場合は「連続値」を選んでください。';
 if(importing&&col.some(x=>invalid(x)&&!numeric(x)))tip='「数値に変換できない文字列を欠損値として扱う」を選ぶか、名義尺度で読み込んでください。';
 if(na)tip='「NA」は空欄ではなく文字列です。'+(importing?'「欠損値として扱う文字列」に NA を追加するか、この列の「NAを欠損にする」を選んでください。':tip);
 return '「'+v.name+'」の'+rows.count+'件は'+types[v.type]+'として扱えません。見出しを除くデータ'+rows.text+'（例 '+example+'）。\n'+tip
}
function checkValues(v,col,size,importing=false){
 if(!Array.isArray(col)||col.length!==size)throw Error(v.name+' の行数が一致しません。');
 if(!col.every(x=>acceptsValue(v.type,x)))throw Error(conversionProblem(v,col,importing))
}
function toggleImportNA(i){
 const f=stage.fields[i];f.clean=!f.clean;refreshImport(i)
}
function importType(i,manual){
 stage.fields[i].manual=manual;refreshImport(i)
}
// CSVの文字列はそのまま保持し、プレビューと確定時に同じ判定を使う。
function missingTokens(){
 return new Set($('missingTokens').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean))
}
function addMissingExamples(){
 const tokens=missingTokens();
 for(const token of ['N/A','不明','未回答'])tokens.add(token);
 $('missingTokens').value=[...tokens].join('\n');refreshImport()
}
function matchesMarker(f,x){
 return typeof x==='string'&&f.markers.has(x.trim())
}
function importMissing(f,x){
 if(x===null)return true;
 if(matchesMarker(f,x))return true;
 return f.useInvalid&&!numeric(x)
}
function refreshImport(only){
 if(!stage)return;
 const {raw,fields}=stage;
 const tokens=missingTokens(),all=tokens.has('NA'),invalid=$('invalidNumbers').checked;
 let replaced=0,missing=0;
 fields.forEach((f,i)=>{
 if(only===undefined||i===only){
 const col=raw.columns[i],select=f.select;
 f.markers=new Set(tokens);
 if(f.clean)f.markers.add('NA');
 const counts=new Map();
 const marked=affectedRows(col,x=>{
 if(!matchesMarker(f,x))return false;
 const key=x.trim();counts.set(key,(counts.get(key)||0)+1);return true
 });
 const [inferred,note]=marked.count?infer(col.filter(x=>!matchesMarker(f,x))):[f.type,f.note];
 if(!f.manual)select.value=inferred;
 const type=select.value;
 f.useInvalid=invalid&&['continuous','integer','binary'].includes(type);
 const nonNumber=x=>x!==null&&!matchesMarker(f,x)&&!numeric(x);
 const bad=['continuous','integer','binary'].includes(type)?affectedRows(col,nonNumber):{count:0};
 f.markerCount=marked.count;f.invalidCount=f.useInvalid?bad.count:0;
 f.changes=f.markerCount+f.invalidCount;
 const remaining=affectedRows(col,x=>!importMissing(f,x)&&!acceptsValue(type,x));
 const notes=[f.headerNote,note];
 if(f.na.count&&!f.markers.has('NA'))notes.push('NA '+f.na.count+'件（'+f.na.text+'）');
 if(marked.count)notes.push([...counts].map(([key,n])=>'「'+key+'」'+n+'件').join('・')+' → 欠損（'+marked.text+'）');
 if(bad.count){
 const examples=[...new Set(col.filter(nonNumber).slice(0,8))].slice(0,3).map(x=>JSON.stringify(x.slice(0,40)));
 notes.push('数値に変換できない文字列 '+bad.count+'件（'+bad.text+'、例 '+examples.join('、')+'）'+(f.useInvalid?' → 欠損':''))
 }
 if(remaining.count)notes.push(types[type]+'として扱えない値が'+remaining.count+'件あります。型または欠損設定を確認してください。');
 const nulls=f.empty+f.changes;
 f.status.innerHTML='<span>有効 '+(raw.size-nulls)+' 件 ／ 欠損 '+nulls+' 件</span>'+
 '<span class="naHint">'+esc(notes.filter(Boolean).join('\n'))+'</span>'+
 (f.na.count&&!all?'<button type="button" aria-pressed="'+f.clean+'" onclick="toggleImportNA('+i+')">'+(f.clean?'✓ NAを欠損にする（取消）':'NAを欠損にする')+'</button>':'')+
 (f.manual?'<button type="button" onclick="importType('+i+',false)">自動推定に戻す（'+types[inferred]+'）</button>':'')
 }
 replaced+=f.changes;missing+=f.empty+f.changes
 });
 $('csvTotals').textContent='新たに欠損にする値 '+replaced+' 件 ／ 空欄を含む欠損の合計 '+missing+' 件';
 $('importPreview').innerHTML=table(raw.headers,Array.from({length:Math.min(5,raw.size)},(_,i)=>raw.columns.map((col,j)=>importMissing(fields[j],col[i])?null:col[i])));
 $('importError').textContent=''
}
let csvFile=null,stage=null;
async function openCSV(file){
 csvFile={name:file.name,bytes:await file.arrayBuffer()};
 $('missingTokens').value=$('missingTokens').defaultValue;$('invalidNumbers').checked=false;
 $('encoding').value='auto';$('importer').showModal();decodeCSV()
}
function decodeCSV(){
 $('csvOptions').hidden=true;stage=null;$('accept').disabled=true;$('importBody').innerHTML='';$('importError').textContent='';
 try{
 let code=$('encoding').value;
 const decode=enc=>new TextDecoder(enc,{fatal:true}).decode(csvFile.bytes);
 if(code==='auto'){try{decode('utf-8');code='utf-8'}catch{code='shift_jis'}}
 const raw=parseCSV(decode(code)),used=new Set();
 const fields=raw.headers.map((header,i)=>{
 let base=header.replace(/[\r\n]+/g,' ').trim()||'変数'+(i+1),name=base,k=2;
 while(used.has(name))name=base+'_'+k++;
 used.add(name);
 const [type,note]=infer(raw.columns[i]);
 const na=affectedRows(raw.columns[i],isNA);
 return {name,type,na,note,clean:false,manual:false,empty:raw.columns[i].filter(x=>x===null).length,headerNote:header!==name?'空欄・重複・改行等の列名を補正しました。':''}
 });
 stage={raw,fields};
 $('importBody').innerHTML='<h3>'+esc(csvFile.name)+'　'+raw.size+' 行 × '+fields.length+' 列　'+(code==='utf-8'?'UTF-8':'Shift_JIS / CP932')+'</h3>'+
 '<div id="importPreview"></div><p>読み込み後の先頭5行までを表示します。CSV読み込み時の値は別に保持します。行番号は見出しを除きます。</p>'+
 '<div class="mapping"><b>列名</b><b>変数型</b><b>識別用</b><b>確認事項</b>'+
 fields.map((f,i)=>'<input aria-label="列名 '+(i+1)+'" value="'+esc(f.name)+'"><select aria-label="型 '+(i+1)+'" onchange="importType('+i+',true)">'+optionsFor(types,f.type)+'</select><input type="checkbox" aria-label="識別用 '+(i+1)+'"><small></small>').join('')+'</div>';
 const selects=$('importBody').querySelectorAll('.mapping select');
 fields.forEach((f,i)=>{f.select=selects[i];f.status=f.select.nextElementSibling.nextElementSibling});
 $('csvOptions').hidden=false;refreshImport();
 $('accept').disabled=false
 }catch(err){$('importError').textContent='CSVを読み込めません。文字コードと内容を確認してください。 '+err.message}
}
function importRows(){
 try{
 const {raw,fields}=stage,controls=$('importBody').querySelectorAll('input,select');
 const d={...blank(),name:csvFile.name.replace(/\.csv$/i,'')||'CSV',size:raw.size,includeId:false};
 const original={size:raw.size,headers:raw.headers,columns:raw.columns,ids:[],types:[],missingRows:[]},fixed=new Map();
 const editLog=[],columns=[];
 d.variables=fields.map((f,i)=>{
 const id=crypto.randomUUID(),type=controls[i*3+1].value;
 const v={id,name:controls[i*3].value.trim(),type,origin:'csv',method:'fixed',identifier:controls[i*3+2].checked,sourceId:id};
 const col=f.changes?raw.columns[i].map(x=>importMissing(f,x)?null:x):raw.columns[i];
 checkValues(v,col,d.size,true);
 original.ids.push(id);original.types.push(f.changes?f.type:type);columns.push(col);
 original.missingRows.push(f.changes?col.flatMap((x,j)=>x===null&&raw.columns[i][j]!==null?[j]:[]):[]);
 if(v.identifier)fixed.set(id,col);
 if(f.markerCount)editLog.push({action:f.markers.size===1&&f.markers.has('NA')?'NAを欠損値に置換':'指定文字列を欠損値に置換',name:v.name,count:f.markerCount});
 if(f.invalidCount)editLog.push({action:'数値変換できない文字列を欠損値に置換',name:v.name,count:f.invalidCount});
 return v.identifier?{...v,identifierOnly:true}:independent(v,col)
 });
 validate(d);
 const current={design:structuredClone(d),columns};
 if(replaceDesign(d,{original,fixed,current,editLog}))$('importer').close()
 }catch(err){$('importError').textContent=err.message}
}
$('importer').onclose=()=>{stage=csvFile=null;$('importBody').replaceChildren()};

