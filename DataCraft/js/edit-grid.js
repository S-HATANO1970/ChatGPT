'use strict';
// 表示行は元の行番号の配列。CSVや列配列は並べ替えない。
function optionsFor(items,value){
 return Object.entries(items).map(([k,s])=>'<option value="'+esc(k)+'" '+(String(value)===k?'selected':'')+'>'+esc(s)+'</option>').join('')
}
function chooseColumn(i){chart=+i;work={};results()}
function openEdit(){tab=3;work={};showOriginal=false;mode(true)}
function filterControls(single){
 const state=single?work:view,d=data.design,j=single?chart:state.j||0,v=d.variables[j];
 const filters={all:'全件',equal:'完全一致',contains:'文字列を含む',missing:'欠損値のみ'};
 if(quantitative(v))Object.assign(filters,{min:'以上',max:'以下',inside:'範囲内',outside:'範囲外'});
 if(analyzable(v)&&state.op==='outlier')filters.outlier='外れ値候補のみ';
 return '<div class="row filters">'+(single?'':'<select id="filterCol" aria-label="絞り込み列" onchange="view={j:+this.value};page=0;results()">'+optionsFor(d.variables.map(x=>x.name),j)+'</select>')+
 '<select id="condition" aria-label="条件" onchange="conditionFields()">'+optionsFor(filters,state.op)+'</select>'+
 '<input id="term" aria-label="検索値" placeholder="値・下限" value="'+esc(state.a??'')+'"><input id="until" aria-label="上限" placeholder="上限" value="'+esc(state.b??'')+'">'+
 '<button onclick="filterRows('+single+')">絞り込み</button><button onclick="clearRows('+single+')">解除</button></div>'
}
function conditionFields(){
 const op=$('condition')?.value;if(!op)return;
 $('term').hidden=['all','missing','outlier'].includes(op);$('until').hidden=!['inside','outside'].includes(op)
}
function clearRows(single){
 if(single)work={};else{view={};page=0}
 results()
}
function filterRows(single){
 attempt(()=>{
 const j=single?chart:+$('filterCol').value,op=$('condition').value,a=$('term').value,b=$('until').value;
 const v=data.design.variables[j];
 if(op==='outlier')return detectRows();
 if(!['all','missing'].includes(op)&&a==='')throw Error('検索値を指定してください。');
 if((['min','max','inside','outside'].includes(op)||op==='equal'&&quantitative(v))&&!numeric(a))throw Error('数値を指定してください。');
 if(['inside','outside'].includes(op)&&(!numeric(b)||+b<+a))throw Error('上限は下限以上の数値を指定してください。');
 const state={j,op,a,b};
 if(single)work=state;else{view=state;page=0}
 results()
 })
}
function matches(v,x,{op,a,b,lo,hi}){
 if(!op||op==='all')return true;
 if(op==='missing')return x===null;
 if(x===null)return false;
 switch(op){
 case 'equal':return quantitative(v)?+x===+a:String(x)===a;
 case 'contains':return String(x).includes(a);
 case 'min':return +x>=+a;
 case 'max':return +x<=+a;
 case 'inside':return +x>=+a&&+x<=+b;
 case 'outside':return +x<+a||+x>+b;
 case 'outlier':return +x<lo||+x>hi
 }
 return false
}
function rowIds(single){
 const state=single?work:view,j=single?chart:state.j||0,d=data.design;
 const ids=[];
 for(let i=0;i<d.size;i++)if(matches(d.variables[j],data.columns[j][i],state))ids.push(i);
 if(state.dir){
 const k=state.sort,v=d.variables[k],col=data.columns[k],rank=v.type==='ordinal'?new Map(editLabels(v,col).map((x,i)=>[x,i])):null;
 const key=x=>rank?rank.get(ordinalValue(x)):v.type==='nominal'?String(x):+x;
 const cmp=new Intl.Collator('ja',{numeric:true});
 ids.sort((a,b)=>{
 const x=col[a],y=col[b];if(x===null||y===null)return (x===null)-(y===null);
 return state.dir*(v.type==='nominal'?cmp.compare(key(x),key(y)):key(x)-key(y))
 })
 }
 return ids
}
function sortRows(single,k){
 const s=single?work:view;
 s.dir=k===-1?0:s.sort!==k||!s.dir?1:s.dir===1?-1:0;s.sort=k;s.page=0;if(!single)page=0;results()
}
function grid(single){
 const d=data.design,state=single?work:view,ids=rowIds(single);
 const cols=single?[chart]:d.variables.map((_,i)=>i),auto=!single&&d.includeId;
 const pages=Math.max(1,Math.ceil(ids.length/50)),n=Math.min(pages-1,single?state.page||0:page);
 if(single)state.page=n;else page=n;
 const editable=single||editing;
 const heads=cols.map(j=>'<th><button title="昇順 → 降順 → 元の順序" onclick="sortRows('+single+','+j+')">'+esc(d.variables[j].name)+(state.sort===j&&state.dir?(state.dir===1?' ↑':' ↓'):' ↕')+'</button></th>').join('');
 return '<div class="row gridbar"><b id="hits">'+ids.length+' 件</b><small>列名で昇順・降順・元の順序を切替'+(editable?' ／ ダブルクリックまたは Enter で編集':'')+'</small><span class="grow"></span><button onclick="sortRows('+single+',-1);">元の行順</button></div>'+
 '<div class="scroll"><table id="cells" class="'+(editable?'editable':'')+'"><thead><tr><th>行番号</th>'+(auto?'<th>ID</th>':'')+heads+'</tr></thead><tbody>'+
 ids.slice(n*50,n*50+50).map(i=>'<tr><td class="rownum">'+(i+1)+'</td>'+(auto?'<td>'+(i+1)+'</td>':'')+
 cols.map(j=>{
 const x=data.columns[j][i];
 return '<td data-r="'+i+'" data-c="'+j+'" '+(editable?'tabindex="0" ondblclick="openCell(this)" onkeydown="if(event.key===\'Enter\'){event.preventDefault();openCell(this)}"':'')+'>'+(x===null?showValue(null):esc(finite(x)&&!d.variables[j].identifier?fmt(x):x))+'</td>'
 }).join('')+'</tr>').join('')+'</tbody></table></div><div class="row gridbar"><span class="grow"></span><button onclick="'+(single?'work.page':'page')+'--;results()" '+(!n?'disabled':'')+'>‹ 前へ</button>'+ (n+1)+' / '+pages+'<button onclick="'+(single?'work.page':'page')+'++;results()" '+(n+1>=pages?'disabled':'')+'>次へ ›</button></div>'
}
function preview(d){
 const toggle=original?'<button class="'+(!showOriginal?'soft':'')+'" onclick="clearSource(false)">現在のデータ</button><button class="'+(showOriginal?'soft':'')+'" onclick="clearSource(true)">CSV読み込み時</button>':'';
 const top='<div class="row gridbar">'+toggle+'<span class="grow"></span>';
 if(!showOriginal)return top+'<button class="'+(!editing?'soft':'')+'" onclick="editing=false;results()">閲覧</button><button class="'+(editing?'primary':'')+'" onclick="editing=true;results()">編集</button></div>'+filterControls(false)+grid(false);
 return top+'<small>参照専用 ・ '+original.size+' 行 × '+original.headers.length+' 列 ・ CSV出力は現在のデータのみ</small></div>'+paged(Array.from({length:original.size},(_,i)=>i),ids=>table(['行番号',...original.headers],ids.map(i=>[i+1,...original.columns.map(c=>c[i])])),50)
}
function clearSource(flag){editing=false;showOriginal=flag;results()}
function openCell(td){
 attempt(()=>{
 const j=+td.dataset.c,i=+td.dataset.r,v=data.design.variables[j],col=data.columns[j],x=col[i];
 editGuard(v);
 const all=Array.from($('cells').querySelectorAll('[data-r]')),k=all.indexOf(td);
 cell={i,j,v,col,td,k,all};td.classList.add('focused');
 let field='';
 if(['binary','ordinal'].includes(v.type)){
 const labels=editLabels(v,col);
 field='<select id="cellValue">'+labels.map(l=>'<option value="'+esc(l)+'" '+(x!==null&&String(x)===String(l)?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select>';
 if(v.type==='ordinal')field+='<label class="row"><input id="addRank" type="checkbox">新しい水準を追加</label><input id="newRank" placeholder="水準名"><label>追加位置（1から）<input type="number" id="rankAt" min="1" max="'+(labels.length+1)+'" value="'+(labels.length+1)+'"></label>'
 }else if(v.type==='nominal'){
 field='<textarea id="cellValue" rows="2">'+esc(x??'')+'</textarea><select aria-label="既存水準" onchange="$(\'cellValue\').value=this.value;$(\'nullCell\').checked=false"><option disabled selected>既存水準から選択</option>'+editLabels(v,col).map(l=>'<option value="'+esc(l)+'">'+esc(l)+'</option>').join('')+'</select>'
 }else field='<input id="cellValue" inputmode="decimal" placeholder="'+types[v.type]+'" value="'+esc(v.identifier?x??'':numberField(x))+'">';
 $('cellFields').innerHTML='<h3>'+esc(v.name)+'　'+(i+1)+' 行目 ・ '+types[v.type]+'</h3>'+field+'<label class="row"><input id="nullCell" type="checkbox" '+(x===null?'checked':'')+'>欠損値にする</label>'+choice(v,'cellFix');
 $('cellError').textContent='';$('cellDialog').showModal();$('cellValue').focus();$('cellValue').select?.();
 $('cellFields').oninput=e=>{if(e.target.id==='cellValue')cell.valueEdited=true;if(['cellValue','newRank','addRank'].includes(e.target.id))$('nullCell').checked=false}
 })
}
function choice(v,id){
 return locked(v)?'<small>現在値と固定値を更新します。</small>':'<label>編集後の扱い<select id="'+id+'"><option value="fix">編集後の値を固定する</option><option value="keep" selected>独立生成の設定を維持する</option></select></label><small class="warn">独立生成を維持した場合、次回の生成で編集結果が失われます。</small>'
}
function commitCell(step=0){
 try{
 const {i,j,v,col,k,all} =cell;
 const next=all[k+step]?.dataset;
 const add=$('addRank')?.checked&&!$('nullCell').checked;
 const x=$('nullCell').checked?null:quantitative(v)&&!v.identifier&&!cell.valueEdited&&col[i]!==null?col[i]:parseEdit(v,$(add?'newRank':'cellValue').value);
 let order;
 if(add){
 order=editLabels(v,col);
 const at=+$('rankAt').value;
 if(!integer(at)||at<1||at>order.length+1||order.includes(x))throw Error('新しい水準名と有効な位置を指定してください。');
 order.splice(at-1,0,x)
 }
 if(v.type==='nominal'&&x!==null&&!editLabels(v,col).includes(x)&&!confirm('新しい水準「'+x+'」を追加しますか？'))return;
 if(!Object.is(projection(v,col[i]),x)){
 const after=col.slice();after[i]=x;
 applyColumn(plan(j,after,'セル編集（'+(i+1)+' 行目）',order),$('cellFix')?.value==='fix')
 }
 $('cellDialog').close();
 if(step&&next){
 const dest=$('cells')?.querySelector('[data-r="'+next.r+'"][data-c="'+next.c+'"]');
 if(dest){dest.focus();openCell(dest)}
 }else if(step){
 const single=tab===3,now=single?work.page:page;
 if(now+step>=0&&(now+step)*50<rowIds(single).length){
 if(single)work.page+=step;else page+=step;
 results();const dest=Array.from($('cells').querySelectorAll('[data-r]')).at(step===1?0:-1);
 if(dest){dest.focus();openCell(dest)}
 }
 }
 }catch(err){$('cellError').textContent=err.message}
}
$('cellDialog').onclose=()=>{document.querySelectorAll('.focused').forEach(el=>{if(!$('cellDialog').open||el!==cell.td)el.classList.remove('focused')})};
$('cellDialog').onkeydown=e=>{
 if(e.isComposing||e.target.tagName==='BUTTON')return;
 if(e.key==='Enter'&&!e.shiftKey||e.key==='Tab'){e.preventDefault();commitCell(e.key==='Tab'?e.shiftKey?-1:1:0)}
};

