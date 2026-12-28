'use strict';
function openOutliers(j){
 const v=data.design.variables[j],col=data.columns[j],s=observed(v,col);
 const dialog=document.createElement('dialog');
 dialog.id='outliers';
 dialog.innerHTML=`
 <h2>外れ値の確認・修正　${esc(v.name)}</h2>
 <small>初期範囲は第1四分位数 − 1.5 × IQR から第3四分位数 ＋ 1.5 × IQR までです。範囲外の値を候補として選択します。</small>
 <div class="row"><label>下限（任意）<input id="outLow"></label><label>上限（任意）<input id="outHigh"></label>
 <button id="outReset">IQR法に戻す</button></div>
 <div class="outGrid"><div>
 <div class="row"><b id="outCount"></b><button id="outAll">すべて選択</button><button id="outNone">選択解除</button></div>
 <div id="outRows"></div></div>
 <div><div class="row"><select id="outMode" aria-label="修正方法"><option value="missing">値を削除（欠損にする）</option><option value="replace">指定値に置換</option></select>
 <input id="outValue" aria-label="置換後の値" placeholder="置換後の値" hidden></div>
 <h3>修正後のプレビュー</h3><div id="outPlot"></div></div></div>
 <p>選択したセルだけを変更します。行や他の変数は残ります。</p>
 ${choice(v,'outFix')}
 <div class="row dialogFoot"><span class="grow warn" role="alert" id="outError"></span><button id="outCancel">キャンセル</button><button class="primary" id="outApply" disabled>変更を適用</button></div>`;
 document.body.append(dialog);
 dialog.onclose=()=>dialog.remove();
 const low=$('outLow'),high=$('outHigh'),mode=$('outMode'),value=$('outValue'),apply=$('outApply');
 let rows=[],selectedRows=new Set(),pending=null;
 function preview(){
 pending=null;apply.disabled=true;
 $('outError').textContent='';
 $('outPlot').replaceChildren();
 $('outCount').textContent='候補 '+rows.length+' 件／選択 '+selectedRows.size+' 件';
 value.hidden=mode.value==='missing';
 try{
 const after=col.slice();
 if(selectedRows.size){
 const replacement=value.hidden?null:parseEdit(v,value.value);
 for(const i of selectedRows)after[i]=replacement;
 pending=plan(j,after,value.hidden?'外れ値を欠損に変更':'外れ値を指定値に置換');
 }
 const summary=stats(v,after);
 $('outPlot').innerHTML='<small>有効 '+summary.n+' 件　欠損 '+summary.missing+' 件　平均 '+fmt(summary.mean)+'</small>'+frequencyChart(v,after,summary);
 apply.disabled=!pending;
 }catch(err){$('outError').textContent=err.message}
 }
 function showRows(){
 $('outRows').innerHTML=rows.length?paged(rows,part=>part.map(i=>
 '<label class="row"><input type="checkbox" data-row="'+i+'" '+(selectedRows.has(i)?'checked':'')+'>'+ (i+1)+' 行目　<strong>'+esc(col[i])+'</strong></label>'
 ).join(''),30):'<p>候補がありません。上下限を調整できます。</p>';
 preview()
 }
 function findRows(){
 rows=[];selectedRows.clear();
 try{
 const {lo,hi}=limits(low.value.trim(),high.value.trim());
 col.forEach((x,i)=>{if(x!==null&&(+x<lo||+x>hi))rows.push(i)});
 rows.sort((a,b)=>Math.abs(col[b]-s.median)-Math.abs(col[a]-s.median));
 selectedRows=new Set(rows);
 showRows()
 }catch(err){showRows();$('outError').textContent=err.message}
 }
 function reset(){
 const margin=1.5*(s.q3-s.q1);
 low.value=finite(s.q1-margin)?s.q1-margin:'';
 high.value=finite(s.q3+margin)?s.q3+margin:'';
 findRows()
 }
 low.oninput=high.oninput=findRows;
 $('outReset').onclick=reset;
 $('outAll').onclick=()=>{selectedRows=new Set(rows);showRows()};
 $('outNone').onclick=()=>{selectedRows.clear();showRows()};
 $('outRows').onchange=e=>{
 const i=+e.target.dataset.row;
 if(e.target.checked)selectedRows.add(i);else selectedRows.delete(i);
 preview()
 };
 mode.onchange=value.oninput=preview;
 $('outCancel').onclick=()=>dialog.close();
 apply.onclick=()=>{
 try{applyColumn(pending,$('outFix')?.value==='fix');dialog.close()}
 catch(err){$('outError').textContent=err.message}
 };
 reset();dialog.showModal()
}
function histPair(a,b,lo,hi){
 if(!finite(lo)||!finite(hi))return '';
 const n=lo===hi?1:12;
 const bins=col=>{
 const counts=Array(n).fill(0);
 for(const x of col)if(x!==null)counts[lo===hi?0:Math.min(n-1,Math.floor((+x-lo)/(hi-lo)*n))]++;
 return counts
 };
 const A=bins(a),B=bins(b),peak=Math.max(1,...A,...B);
 return '<div class="hist pair">'+A.map((c,i)=>'<div title="'+fmt(lo+(hi-lo)*i/n)+' ～ '+fmt(lo+(hi-lo)*(i+1)/n)+'　'+c+' 件 → '+B[i]+' 件"><i style="height:'+100*c/peak+'%"></i><i style="height:'+100*B[i]/peak+'%"></i></div>').join('')+'</div><div class="row"><small>'+fmt(lo)+'</small><span class="grow"></span><small>共通階級・度数</small><span class="grow"></span><small>'+fmt(hi)+'</small></div>'
}
function compareValues(v,a,b,left,right,afterV=v){
 checkValues(v,a,a.length);
 if(!analyzable(v))return '';
 const s=observed(v,a),t=observed(afterV,b);
 let html='<div class="row"><b style="color:#6864b5">■ '+left+'</b><b style="color:#087c74">■ '+right+'</b><span class="grow"></span>有効 '+s.n+' → '+t.n+'　欠損 '+s.missing+' → '+t.missing+'</div>';
 if(quantitative(v)){
 const labels={n:'有効件数',mean:'平均値',median:'中央値',sd:'標準偏差',variance:'分散',min:'最小値',q1:'第1四分位数',q3:'第3四分位数',max:'最大値',missing:'欠損件数'};
 html+='<div class="compareGrid">'+table(['項目',left,right],Object.entries(labels).map(([k,name])=>[(s[k]!==t[k]?'● ':'')+name,fmt(s[k]),fmt(t[k])]))+'<div>'+histPair(a,b,Math.min(s.min??Infinity,t.min??Infinity),Math.max(s.max??-Infinity,t.max??-Infinity))+'<small>● は変化した項目です。四分位数は線形補間で計算します。</small></div></div>'
 }else{
 const x=new Map(s.levels.map(l=>[l.label,l])),y=new Map(t.levels.map(l=>[l.label,l]));
 const keys=[...new Set([...y.keys(),...x.keys()])];
 html+='<p>水準数　'+x.size+' → '+y.size+'</p>'+paged(keys,part=>table(['水準',left+' 件数',left+' 比率',right+' 件数',right+' 比率'],part.map(k=>[JSON.stringify(k),x.get(k)?.count??0,s.n?pct(x.get(k)?.ratio??0):'—',y.get(k)?.count??0,t.n?pct(y.get(k)?.ratio??0):'—']))+'<div class="bars">'+part.map(k=>'<span>'+esc(JSON.stringify(k))+'</span><div><div class="bar target" style="height:7px;width:'+100*(x.get(k)?.ratio||0)+'%"></div><div class="bar" style="height:7px;width:'+100*(y.get(k)?.ratio||0)+'%"></div></div><small>'+ (x.get(k)?.count||0)+' → '+(y.get(k)?.count||0)+'</small>').join('')+'</div>',30)
 }
 return html
}
function review(p){
 proposal=p;
 const {v,before,after,count,order,action}=p;
 const changed=[],targets=new Map();
 for(let i=0;i<after.length;i++){
 if(before[i]!==after[i])changed.push(i);
 if(!quantitative(v)&&before[i]!==null&&after[i]!==null){
 const dest=projection(v,after[i]);if(!targets.has(dest))targets.set(dest,new Set());
 targets.get(dest).add(projection(v,before[i]))
 }
 }
 const merges=[...targets].filter(([,s])=>s.size>1).map(([k,s])=>[...s].map(x=>JSON.stringify(x)).join('、')+' → '+JSON.stringify(k));
 $('reviewBody').innerHTML='<h3>'+esc(v.name)+' ・ '+esc(action)+'　変更 '+count+' 件</h3>'+
 (merges.length?'<p>統合　'+esc(merges.join(' ／ '))+'</p>':'')+compareValues(v,before,after,'編集前','編集後',{...v,order})+
 '<h3>変更する行</h3>'+paged(changed,part=>table(['行番号','現在値','修正後'],part.map(i=>[i+1,before[i],after[i]])),25);
 $('reviewChoice').innerHTML=choice(v,'reviewFix');$('reviewError').textContent='';$('review').showModal();$('review').scrollTop=0
}
function acceptReview(){
 try{
 applyColumn(proposal,$('reviewFix')?.value==='fix');$('review').close()
 }catch(err){$('reviewError').textContent=err.message}
}
$('review').onclose=()=>{proposal=null;$('reviewBody').replaceChildren()};
function priorComparison(which){
 const v=editVar(),i=baseIndex(v);
 let a,label;
 if(which==='original'){a=comparisonSource(v);label='CSV読み込み時'}
 else if(which==='baseline'){a=baseline?.columns[i];label='復元ポイント'}
 else if(lastEdit?.id===v.id){a=lastEdit.before;label='直前の編集前'}
 try{$('comparison').innerHTML=a?compareValues(v,a,data.columns[chart],label,'現在のデータ'):'比較対象がありません。'}
 catch{$('comparison').textContent='現在の型では比較できません。'}
}
function editScreen(d){
 const v=editVar(),col=data.columns[chart],s=analyzable(v)?observed(v,col):null,i=baseIndex(v);
 const refs={};
 if(lastEdit?.id===v.id)refs.last='直前の編集前';
 if(source(v))refs.original='CSV読み込み時';
 if(i>=0)refs.baseline='復元ポイント';
 const ref=s&&Object.keys(refs)[0];
 let html='<div class="clean"><div class="row"><label>編集する変数<select id="editVar" onchange="chooseColumn(this.value)">'+optionsFor(d.variables.map(x=>x.name),chart)+'</select></label><span class="pill">'+types[v.type]+'</span><span>'+(v.origin==='csv'?'CSV読み込み':'新規作成')+' ・ '+(locked(v)?'固定':'独立生成')+(s?'　有効 '+s.n+' 件 ／ 欠損 '+s.missing+' 件':' ・ 識別用（統計分析の対象外）')+'</span><span class="grow"></span>'+
 '</div>'+columnRestore(v);

 if(ref)html+='<details '+(ref==='last'?'open':'')+'><summary>現在のデータとの比較</summary><select onchange="priorComparison(this.value)">'+optionsFor(refs,ref)+'</select><div id="comparison"></div></details>';
 else if(s)html+='<small>CSV読み込み時のデータ・復元ポイントなし</small>';
 if(ref)queueMicrotask(()=>{if($('comparison'))priorComparison(ref)});
 if(s)html+=quantitative(v)?numericPanel(v,s):levelPanel(v,col,s);
 else if(!quantitative(v))html+=levelPanel(v,col,{levels:editLabels(v,col).map(label=>({label}))});
 return html+'<h3>値の検索・置換と個別編集</h3>'+filterControls(true)+replacePanel(v,s)+grid(true)+'</div>'
}
function boxPlot(s){
 if(!s.n||s.min===s.max)return '';
 const scale=x=>4+92*(x-s.min)/(s.max-s.min);
 const span=1.5*(s.q3-s.q1),col=data.columns[chart];
 let left=Infinity,right=-Infinity,points=new Set();
 for(const x of col)if(x!==null){
 if(+x<s.q1-span||+x>s.q3+span)points.add(Math.round(scale(+x)*10)/10);
 else{left=Math.min(left,+x);right=Math.max(right,+x)}
 }
 const pos=x=>'left:'+scale(x)+'%';
 return '<div class="boxPlot" aria-label="箱ひげ図"><div style="'+pos(left)+';width:'+(scale(right)-scale(left))+'%"></div><b style="'+pos(s.q1)+';width:'+(scale(s.q3)-scale(s.q1))+'%"></b><i style="'+pos(s.median)+'"></i>'+[...points].map(p=>'<em style="left:'+p+'%"></em>').join('')+'</div><small>箱ひげ図　箱は第1～第3四分位数、中央線は中央値。橙点は 1.5 × IQR の範囲外です。</small>'
}
function numericPanel(v,s){
 const metrics={mean:'平均値',median:'中央値',sd:'標準偏差',variance:'分散',min:'最小値',q1:'第1四分位数',q3:'第3四分位数',max:'最大値'};
 const bins=plot(data.design);
 return '<div class="compareGrid"><div class="metrics">'+Object.entries(metrics).map(([k,n])=>'<div><small>'+n+'</small><b>'+fmt(s[k])+'</b></div>').join('')+'</div><div>'+(s.n?bins.slice(bins.indexOf('<h3>')):'有効値なし')+'</div>'+boxPlot(s)+
 '<div class="row"><b>外れ値候補</b><select id="detect" onchange="detectFields()">'+optionsFor({iqr:'IQR法',sd:'標準偏差',range:'指定した値域'},work.rule)+'</select><label id="factor">k<input id="mult" type="number" min="0" step="0.01" value="'+numberField(work.k??1.5)+'"></label><input id="low" placeholder="下限（任意）" value="'+esc(work.a??'')+'"><input id="high" placeholder="上限（任意）" value="'+esc(work.b??'')+'"><button onclick="detectRows()">候補だけ表示</button></div><small>候補は誤りとは限りません。下の一覧で確認後、必要な値だけを修正してください。</small>'+
 (work.op==='outlier'?'<p class="pill">候補の条件　'+fmt(work.lo)+' 未満 または '+fmt(work.hi)+' 超（— は制限なし）</p>':'')
}
function detectFields(reset=true){
 const range=$('detect').value==='range';
 $('low').hidden=$('high').hidden=!range;$('factor').hidden=range;
 if(reset)$('mult').value=$('detect').value==='sd'?3:1.5
}
function limits(a,b,whole=false){
 if(!a&&!b)throw Error('下限または上限を入力してください。');
 if(a&&!numeric(a)||b&&!numeric(b)||whole&&(a&&!integer(+a)||b&&!integer(+b)))throw Error(whole?'上下限には整数を指定してください。':'上下限には数値を指定してください。');
 const lo=a?+a:-Infinity,hi=b?+b:Infinity;
 if(lo>hi)throw Error('上下限の大小を確認してください。');
 return {lo,hi}
}
function detectRows(){
 attempt(()=>{
 const rule=$('detect').value,k=+$('mult').value,a=$('low').value,b=$('high').value;
 const s=observed(editVar(),data.columns[chart]);
 let lo,hi;
 if(rule==='range')({lo,hi}=limits(a,b));
 else{
 if(!finite(k)||k<=0)throw Error('k は正の値にしてください。');
 const span=rule==='sd'?s.sd:s.q3-s.q1;
 if(s.n<2||!finite(span)||span<=0)throw Error('有効値不足、または散らばりが0です。指定した値域で確認してください。');
 lo=(rule==='sd'?s.mean:s.q1)-k*span;hi=(rule==='sd'?s.mean:s.q3)+k*span
 }
 work={op:'outlier',lo,hi,rule,k,a,b};results()
 })
}

// 変更表は元の水準をキーとする。複数置換でも変換結果を再検索しない。
let levelAction='';
function levelPanel(v,col,s){
 mapping=new Map();levelRows=s.levels.slice();levelAction='水準編集';
 const groups=new Map();
 for(const {label} of levelRows){
 const key=String(label).normalize('NFKC').trim().toLowerCase();
 if(!groups.has(key))groups.set(key,[]);
 groups.get(key).push(JSON.stringify(label))
 }
 const suggestions=[...groups.values()].filter(g=>g.length>1);
 return '<h3>水準の編集　'+levelRows.length+' 水準</h3>'+
 (v.type==='binary'?'<p>文字列を設定する場合は名義尺度に変更してください。</p><button onclick="normalizeLevels(4)">0 と 1 を入れ替え</button>':'<div class="row">'+['全角・半角を統一','前後の空白を除去','英字を大文字に','英字を小文字に'].map((n,i)=>'<button onclick="normalizeLevels('+i+')">'+n+'</button>').join('')+'</div><small>全角・半角は NFKC で統一します。記号などの変化もプレビューで確認してください。</small>')+
 (suggestions.length?'<p class="notice">表記ゆれ候補　'+esc(suggestions.slice(0,12).map(g=>g.join(' ／ ')).join('　・　'))+'</p>':'')+
 (v.type==='ordinal'?'<p>矢印は変更後の水準順を指定します。同じ名前に統合すると先にある位置を使います。</p>':'')+
 '<div id="levelsEdit">'+levelGrid()+'</div><div class="row"><button class="primary" onclick="reviewLevels()">水準変更をプレビュー</button><button onclick="results()">水準案をリセット</button></div>'
}
function levelGrid(start=0){
 const v=editVar();
 return paged(levelRows,part=>'<div class="scroll"><table><thead><tr><th>現在の水準</th>'+(analyzable(v)?'<th>件数</th><th>構成比</th>':'')+'<th>変更後の水準</th><th>欠損にする</th>'+(v.type==='ordinal'?'<th>順序</th>':'')+'</tr></thead><tbody>'+part.map(l=>{
 const i=levelRows.indexOf(l),dest=mapping.has(l.label)?mapping.get(l.label):l.label;
 const field=v.type==='binary'?'<select onchange="mapLevel('+i+',this.value)">'+optionsFor(['0','1'],dest??l.label)+'</select>':'<textarea aria-label="変更後の水準" oninput="mapLevel('+i+',this.value)">'+esc(dest??l.label)+'</textarea>';
 return '<tr><td>'+esc(JSON.stringify(l.label))+'</td>'+(analyzable(v)?'<td>'+l.count+'</td><td>'+pct(l.ratio)+'</td>':'')+'<td>'+field+'</td><td><input type="checkbox" aria-label="欠損にする" '+(dest===null?'checked':'')+' onchange="mapLevel('+i+',this.checked?null:this.closest(\'tr\').querySelector(\'select,textarea\').value)"></td>'+
 (v.type==='ordinal'?'<td><button onclick="shiftLevel('+i+',-1)">↑</button><button onclick="shiftLevel('+i+',1)">↓</button></td>':'')+'</tr>'
 }).join('')+'</tbody></table></div>',30,start)
}
function mapLevel(i,value){
 mapping.set(levelRows[i].label,value);
 if(value!==null)$('levelsEdit').querySelectorAll('tbody tr')[i%30].querySelector('input').checked=false
}
function shiftLevel(i,delta){
 if(!levelRows[i+delta])return;
 [levelRows[i],levelRows[i+delta]]=[levelRows[i+delta],levelRows[i]];
 $('levelsEdit').innerHTML=levelGrid(i+delta)
}
function normalizeLevels(n){
 const funcs=[x=>String(x).normalize('NFKC'),x=>String(x).trim(),x=>String(x).replace(/[a-z]/g,c=>c.toUpperCase()),x=>String(x).replace(/[A-Z]/g,c=>c.toLowerCase()),x=>1-Number(x)];
 for(const {label} of levelRows){
 const old=mapping.has(label)?mapping.get(label):label;
 if(old!==null)mapping.set(label,funcs[n](old))
 }
 levelAction=['全角・半角統一','前後空白の除去','大文字統一','小文字統一','二値反転'][n];
 $('levelsEdit').innerHTML=levelGrid()
}
function reviewLevels(){
 attempt(()=>{
 const v=editVar(),col=data.columns[chart],lookup=new Map();
 for(const {label} of levelRows)lookup.set(label,mapping.has(label)?parseEdit(v,mapping.get(label)):label);
 const after=col.map(x=>{
 if(x===null)return null;
 const key=projection(v,x),dest=lookup.get(key);return dest===key?x:dest
 });
 review(plan(chart,after,levelAction,[...lookup.values()].filter(x=>x!==null)))
 })
}
function replacePanel(v,s){
 const ops={set:'セル全体を指定値に置換',null:'欠損値に置換'};
 if(v.type==='nominal')ops.part='一致した部分だけ置換';
 if(quantitative(v)){
 ops.clip='上下限に丸め込む';
 if(v.type==='continuous')ops.round='実際の値を小数桁で丸める';
 if(s?.n)Object.assign(ops,{mean:'欠損を平均値で補完',median:'欠損を中央値で補完'})
 }else if(s?.n)ops.mode='欠損を最頻値で補完';
 return '<div class="row replace"><select id="operation" onchange="replaceFields()">'+optionsFor(ops,'set')+'</select><input id="dest" placeholder="置換後の値"><input id="capLow" hidden placeholder="下限"><input id="capHigh" hidden placeholder="上限"><input hidden id="digitsEdit" type="number" min="0" max="12" value="1"><button onclick="reviewReplacement()">置換をプレビュー</button></div>'+
 (!s?'<small>対象は絞り込み後の全ページです。</small>':'<small>対象は絞り込み後の全ページです。補完は対象内の欠損だけに適用し、統計量は変更前の列全体から計算します。'+(v.type==='integer'?'補完値は最も近い整数（ちょうど半分は大きい方）に丸めます。':!quantitative(v)?'最頻値が複数の場合は最初の水準を使います。':'')+'</small>')
}
function replaceFields(){
 const op=$('operation').value;
 $('dest').hidden=!['set','part'].includes(op);$('capLow').hidden=$('capHigh').hidden=op!=='clip';$('digitsEdit').hidden=op!=='round'
}
function reviewReplacement(){
 attempt(()=>{
 const op=$('operation').value,v=editVar(),col=data.columns[chart],after=col.slice(),s=analyzable(v)?observed(v,col):null,dest=$('dest').value;
 if($('condition').value!==(work.op||'all')||!$('term').hidden&&$('term').value!==work.a||!$('until').hidden&&$('until').value!==work.b)
 throw Error('検索条件が変わりました。「絞り込み」で対象行と件数を確認してください。');
 if(op==='part'&&work.op!=='contains')throw Error('「文字列を含む」で絞り込んでから部分置換してください。');
 const bounds=op==='clip'?limits($('capLow').value,$('capHigh').value,v.type==='integer'):null;
 const digits=$('digitsEdit').valueAsNumber;
 if(op==='round'&&(!integer(digits)||digits<0||digits>12))throw Error('桁数は0～12の整数を指定してください。');
 let fill;
 if(op==='mode')fill=s.levels.reduce((a,b)=>a.count>=b.count?a:b).label;
 if(op==='mean'||op==='median')fill=v.type==='integer'?Math.round(s[op]):s[op];
 for(const i of rowIds(true)){
 const x=col[i];let y;
 if(op==='set')y=dest;
 else if(op==='null')y=null;
 else if(op==='part')y=String(x).split(work.a).join(dest);
 else if(op==='clip'){if(x===null)continue;y=Math.max(bounds.lo,Math.min(bounds.hi,+x))}
 else if(op==='round'){if(x===null)continue;y=Number(Number(x).toFixed(digits))}
 else{if(x!==null)continue;y=fill}
 const parsed=parseEdit(v,y);
 if(parsed!==projection(v,x))after[i]=parsed
 }
 review(plan(chart,after,$('operation').selectedOptions[0].textContent))
 })
}
