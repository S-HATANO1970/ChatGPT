'use strict';
function add(copy=false){
 record();activeLink=null;fold('R',false);
 const list=design.variables,src=selected();
 const v=copy?{...(locked(src)?independent(src):structuredClone(src)),id:crypto.randomUUID(),name:unique(src.name+'_コピー')}:variable(unique('変数'+(list.length+1)));
 
 positions.set(v.id,place(copy?positions.get(src.id):null));
 index=copy?index+1:list.length;list.splice(index,0,v);render();reveal(v.id);
 $('list').children[index].scrollIntoView({block:'nearest'});$('editor').scrollTop=0;$('common').querySelector('input').select()
}
function move(delta){
 record();
 const list=design.variables;const [v]=list.splice(index,1);
 if(delta){index+=delta;list.splice(index,0,v)}else{relationships=relationships.filter(r=>!touches(r,v.id));fixed.delete(v.id);positions.delete(v.id);index=-1}
 render();$('list').children[index]?.scrollIntoView({block:'nearest'})
}

function field(title,key,obj=selected(),kind='number',extra=''){
 if(key==='label'&&kind==='text')return '<label><textarea aria-label="水準名" data-key="label">'+esc(obj.label)+'</textarea></label>';
 if(kind==='number'){
 const decimal=['mean','sd','probability','weight'].includes(key)||(['min','max'].includes(key)&&obj.type==='continuous');
 extra+=' step="'+(decimal?'0.01':'1')+'"'
 }
 return '<label>'+title+'<input data-key="'+key+'" type="'+kind+'" value="'+esc(kind==='number'?numberField(obj[key]):obj[key]??'')+'" '+extra+'></label>'
}
function select(title,key,items,value){
 return '<label>'+title+'<select data-key="'+key+'">'+Object.entries(items).map(([k,s])=>'<option value="'+k+'" '+(k===value?'selected':'')+'>'+esc(s)+'</option>').join('')+'</select></label>'
}
function settings(){
 const lockedSize=data||original||design.variables.some(locked);
 const size=lockedSize
 ? '<label>サンプルサイズ<output>'+(data?.design.size??original?.size??design.size).toLocaleString()+' 行</output></label>'
 : field('サンプルサイズ','size',design,'number','min="1" required');
 const controls=size+(original?'':data
 ? '<label>乱数シード<output>'+data.design.seed+'</output></label>'
   +'<label class="wide">先頭に ID 列を自動生成<output>'+(data.design.includeId?'あり':'なし')+'</output></label>'
 : field('乱数シード','seed',design,'number','min="0" max="4294967295" required')
   +'<label class="row wide"><input type="checkbox" data-key="includeId" '+(design.includeId?'checked':'')+'>先頭に ID 列を自動生成</label>');
 $('settings').innerHTML='<div class="wide">'+field('データセット名','name',design,'text','required')+'</div>'+controls
 +'<div class="row wide"><button class="primary" type="submit">確定</button><button type="button" onclick="replaceDesign(blank())">＋ 新規作成</button></div>';
}
$('settings').onsubmit=event=>{
 event.preventDefault();
 const form=event.currentTarget, setting=key=>form.querySelector('[data-key="'+key+'"]');
 attempt(()=>{
 const name=setting('name').value.trim();
 if(!named(name))throw Error('データセット名を入力してください。');
 const next={...design,name};
 if(!original&&!data){
 next.size=setting('size')?.valueAsNumber??design.size;
 next.seed=setting('seed').valueAsNumber;
 next.includeId=setting('includeId').checked;
 validate(next)
 }
 if(next.name===design.name&&next.size===design.size&&next.seed===design.seed&&next.includeId===design.includeId)return;
 record();
 if(data&&next.name!==design.name)data={...data,design:{...data.design,name}};
 design=next;render()
 })
};

function batchDialog(){
 $('batchItems').innerHTML=design.variables.map((v,i)=>'<label class="row"><input type="checkbox" value="'+i+'" '+(index===i?'checked':'')+'>'+esc(v.name)+'　<small>'+types[v.type]+' ・ '+(locked(v)?'固定':'独立生成')+'</small></label>').join('');
 $('batch').showModal()
}
function batchChange(method){
 const list=Array.from($('batchItems').querySelectorAll(':checked'),el=>design.variables[+el.value]);
 $('batch').close();setMethods(list,method)
}
function methodForm(v){
 const canFix=!!current(v)&&current(v).length===design.size;
 return '<div class="method">'+(current(v)?'<button class="soft" onclick="openEdit()">データを編集</button>':'')+'<small>由来　'+(v.origin==='csv'?'CSV読み込み':'新規作成')+'</small><label>生成・編集方法<select id="method" onchange="setMethods([selected()],this.value);editor()"><option value="fixed" '+(locked(v)?'selected':!canFix?'disabled':'')+'>固定</option><option value="independent" '+(!locked(v)?'selected':v.identifier?'disabled':'')+'>独立生成</option></select></label>'+
 (locked(v)?'<label class="row"><input type="checkbox" id="identifier" '+(v.identifier?'checked':'')+' onchange="toggleIdentifier(this.checked)">識別用として固定</label><small>型は集計方法だけを変更します。順序尺度の並びは観測値の下で指定できます。</small>':
 (canFix?'<label class="row"><input type="checkbox" id="identifier" onchange="toggleIdentifier(this.checked)">識別用として固定</label>':'')+'<small>'+(canFix?'固定すると現在の '+design.size+' 行を保持します。':'同じ行数の現在値がある場合のみ固定できます。')+' 次の生成時に設定を適用します。</small>')+
 columnRestore(v,true)+'</div>'
}
function toggleIdentifier(on){
 const v=selected();if(!confirmLinks(design.variables.map(x=>x===v?{...x,identifier:on}:x))){editor();return}
 if(on&&!locked(v)){
 const col=current(v);if(!col||col.length!==design.size){editor();return}
 const next={...freezeDefinition(v),identifier:true,identifierOnly:true};
 record();design.variables[index]=next;fixed.set(v.id,col);syncColumnDefinition(next,col)
 }else if(!on&&v.identifierOnly){
 const col=fixed.get(v.id),next=independent({...v,identifier:false},col);
 record();design.variables[index]=next;fixed.delete(v.id);if(col)syncColumnDefinition(next,col)
 }else{record();v.identifier=on;if(fixed.has(v.id))syncColumnDefinition(v,fixed.get(v.id))}
 relationships=keepLinksFor(design.variables);render();
 if(workspace.hidden)results()
}
function fixedInfo(v){
 const col=fixed.get(v.id);
 if(!col)return '<div class="wide warn">固定値がありません。プロジェクトを読み込むか独立生成に変更してください。</div>';
 if(!analyzable(v))return '<div class="wide">識別用のため統計分析から除外しています。'+(v.type==='ordinal'?ordinalControls(editLabels(v,col)):'')+'</div>';
 const s=observed(v,col);
 let html='<div class="wide"><b>現在の観測値</b><p>有効 '+s.n+' 件　欠損 '+s.missing+' 件</p>';
 if(quantitative(v)){
 html+=table(['項目','観測値'],[['平均値',fmt(s.mean)],['中央値',fmt(s.median)],['標準偏差',fmt(s.sd)],['分散',fmt(s.variance)],['最小値',fmt(s.min)],['最大値',fmt(s.max)],['最大小数桁数',s.digits]])
 }else{
 html+='<small>'+s.levels.length+' 水準</small>'+table(['水準','度数','構成比'],s.levels.map(l=>[l.label,l.count,pct(l.ratio)]));
 if(v.type==='ordinal')html+=ordinalControls(s.levels.map(l=>l.label))
 }
 return html+'</div>'
}
function ordinalControls(labels){
 return '<p>水準の順序</p>'+paged(labels,(part,start)=>part.map((l,j)=>{const i=start+j;return '<div class="row"><span class="grow">'+esc(l)+'</span><button onclick="rankLevel('+i+',-1)" '+(!i?'disabled':'')+'>↑</button><button onclick="rankLevel('+i+',1)" '+(i===labels.length-1?'disabled':'')+'>↓</button></div>'}).join(''),50,rankFocus)
}
function fixedBody(v,metric){
 const col=fixed.get(v.id);
 if(!col)return {body:'固定値がありません',missing:'—'};
 const s=observed(v,col);
 const body=quantitative(v)?metric('平均値',cardNumber(s.mean))+metric('標準偏差',cardNumber(s.sd))+metric('有効件数',s.n):
 s.levels.slice(0,4).map(l=>'<div class="prob"><span title="'+esc(l.label)+'">'+esc(l.label)+'</span><i><em style="width:'+(l.ratio||0)*100+'%"></em></i><small>'+pct(l.ratio)+'</small></div>').join('')+(s.levels.length>4?'<small>ほか '+(s.levels.length-4)+' 水準</small>':!s.n?'有効値なし':'');
 return {body,missing:s.missing,extra:s.levels?'・'+s.levels.length+'水準':''}
}
// 生成用の乱数を使わず、設定から相対的な密度・確率を描く。
function distributionPreview(v){
 const normal=v.distribution==='normal',discrete=v.type==='integer';
 const message=text=>'<div class="note">'+text+'</div>';
 const constant=normal&&finite(v.mean)&&v.sd===0&&v.min===v.max&&v.min===v.mean;
 if(constant)return message('すべての値が '+fmt(v.mean)+' になります。');
 if(normal&&(!finite(v.mean)||!finite(v.sd)||v.sd<=0))return message('平均値と正の標準偏差を入力してください。');
 if(!normal&&(!finite(v.min)||!finite(v.max)))return message('上下限を入力してください。');
 if(discrete&&[v.min,v.max].some(x=>x!==null&&!integer(x)))return message('上下限は整数で指定してください。');
 if(v.min!==null&&v.max!==null&&v.min>=v.max)return message('下限値を上限値より小さくしてください。');
 let a=v.min,b=v.max;
 if(normal){
 // 平均が範囲外なら、最も密度の高い端点を基準に表示する。
 const peak=Math.max(a??-Infinity,Math.min(b??Infinity,v.mean));
 const radius=Math.hypot(peak-v.mean,3.5*v.sd);
 a=Math.max(a??-Infinity,v.mean-radius);
 b=Math.min(b??Infinity,v.mean+radius);
 if(discrete){a=Math.round(a);b=Math.round(b)}
 }
 const span=b-a;
 if(!finite(span)||span<0||(!discrete&&span===0))return message('表示範囲を確認してください。');
 const z0=normal?Math.max(0,(a-v.mean)/v.sd,(v.mean-b)/v.sd):0;
 if(!finite(z0**2))return message('表示範囲を確認してください。');
 const density=t=>{
 if(normal)return Math.exp((z0**2-(((a-v.mean)+t*span)/v.sd)**2)/2);
 if(v.distribution==='decreasing')return 1-t;
 if(v.distribution==='increasing')return t;
 if(v.distribution==='valley')return Math.abs(2*t-1);
 return 1
 };
 let plot,caption='確率密度（丸め前）';
 if(discrete){
 const n=span+1,count=Math.min(n,40),bars=[];
 // 各区間の平均密度を近似。正規分布では整数への丸めと上下限による切断を考慮。
 for(let i=0;i<count;i++){
 const l=Math.round(i*n/count),r=Math.round((i+1)*n/count);
 let lo=l/n,hi=r/n;
 if(normal&&span){
 const limit=Math.hypot(z0,8)*v.sd;
 lo=Math.max(l-.5,(v.min??-Infinity)-a,v.mean-a-limit)/span;
 hi=Math.min(r-.5,(v.max??Infinity)-a,v.mean-a+limit)/span
 }
 let sum=0;
 for(let j=0;j<32;j++)sum+=density(lo+(hi-lo)*(j+.5)/32);
 bars.push({l,r,h:sum*(hi-lo)/(r-l)})
 }
 const max=Math.max(...bars.map(bar=>bar.h));
 if(!finite(max)||max<=0)return message('表示範囲を確認してください。');
 const step=280/n;
 plot=bars.map(({l,r,h})=>{
 const width=(r-l)*step,gap=Math.min(4,width*.22),height=74*h/max;
 const label=r-l===1?String(a+l):a+l+' ～ '+(a+r-1);
 return '<rect x="'+(l*step+gap/2)+'" y="'+(78-height)+'" width="'+(width-gap)+'" height="'+height+'" rx="1"><title>'+label+'</title></rect>'
 }).join('');
 caption=count===n?'出現確率':'区間内の平均出現確率'
 }else{
 const points=Array.from({length:141},(_,i)=>2*i+','+(78-74*density(i/140))).join(' ');
 plot='<polygon points="0,78 '+points+' 280,78" opacity=".15"/><polyline points="'+points+'" fill="none" stroke="currentColor" stroke-width="2.5"/>'
 }
 const each=discrete&&span<8;
 const ticks=each?Array.from({length:span+1},(_,i)=>a+i):[a,a+span/2,b];
 const labels=ticks.map(x=>'<span title="'+fmt(x)+'">'+fmt(x)+'</span>').join('');
 return '<div><b>分布プレビュー</b><small>'+caption+'</small></div>'+
 '<svg viewBox="0 0 280 82" role="img" aria-label="'+esc(distributions[v.distribution]+'　'+caption+'　'+fmt(a)+' ～ '+fmt(b))+'" fill="currentColor"><path d="M0 41H280" stroke="#dce4ed" stroke-dasharray="3 3"/>'+plot+'<path d="M0 78H280" stroke="#93abae"/></svg><div class="previewAxis'+(each?' each':'')+'">'+labels+'</div>'
}
function applyVariableSettings(){
 attempt(()=>{
 const v=selected();
 if(!v||locked(v))return;
 const previous=new Map(data?.design.variables.map((item,j)=>[item.id,j]));
 const next=structuredClone(design);
 const replaced=new Set();
 // 未編集の列と他の列の未反映設定を分けて保持する。
 const applied=next.variables.map(item=>{
 const j=previous.get(item.id);
 if(item.id!==v.id&&j!==undefined)return data.design.variables[j];
 if(!locked(item))delete item.order;
 replaced.add(item.id);
 return item
 });
 const generated=generate({...next,variables:applied});
 for(const [j,item] of applied.entries()){
 if(!replaced.has(item.id))generated.columns[j]=data.columns[previous.get(item.id)]
 }
 if(data){
 generated.edited=(data.edited||[]).filter(id=>previous.has(id)&&!replaced.has(id)&&applied.some(item=>item.id===id));
 generated.adjustedLinks=relationships.filter(r=>data.adjustedLinks?.includes(r.id)&&!touches(r,v.id)).map(r=>r.id)
 }
 record();
 design=next;data=generated;lastEdit=null;showOriginal=false;
 resetFilters();chart=index;networkCache=null;
 render();$('editor').scrollTop=0;
 $('applyFeedback').textContent='反映しました'
 })
}
function editor(){
 if(observedSelection)return observedEditor(observedSelection);
 if(activeRelation())return relationEditor(activeRelation());
 const v=selected();
 if(!v){$('editor').innerHTML='<h2>変数の詳細</h2><div class="empty">一覧またはキャンバスから<br>変数を選択してください。</div>';return}

 $('editor').innerHTML='<h2>変数の詳細 <span class="pill">'+(index+1)+' / '+design.variables.length+'</span></h2><div class="pad">'+currentFrequency(v)+methodForm(v)+'<div id="common" class="grid">'+field('変数名','name',v,'text')+select('変数の型','type',types,v.type)+(locked(v)?'':field('欠損値数','missing',v,'number','min="0"'))+'</div><div id="conditions"></div>'+adjustmentForm(v)+'</div>';
 if(locked(v)){$('conditions').innerHTML=fixedInfo(v);return}
 let html='';
 if(quantitative(v)){
 const normal=v.distribution==='normal',opt=normal?'（任意）':'';
 html=select('分布','distribution',distributions,v.distribution)+'<div class="wide" id="distributionPreview"></div>'+(normal?field('平均値','mean')+field('標準偏差','sd'):'')+field('下限値'+opt,'min')+field('上限値'+opt,'max')+(v.type==='continuous'?field('小数桁数','digits',v,'number','min="0" max="12"'):'')
 }else if(v.type==='binary')html=field('1 の出現確率（%）','probability',v,'number','min="0" max="100"');
 else html='<div class="row wide">'+field('水準数','length',v.levels,'number','min="1" max="'+Math.max(1000,v.levels.length)+'"')+'<button style="align-self:end" onclick="record();selected().levels.forEach(l=>l.weight=1);editor();changed()">均等に設定</button></div><div class="levels wide"><div class="level note"><span>順</span><span>水準名'+(v.type==='ordinal'?'（順序）':'')+'</span><span>重み</span><span>出現確率</span><span></span></div>'+v.levels.map((l,i)=>'<div class="level" data-i="'+i+'"><span>'+(i+1)+'</span>'+field('','label',l,'text')+field('','weight',l,'number','min="0"')+'<b id="p'+i+'"></b><button type="button" aria-label="'+(i+1)+'番目の水準を削除" onclick="removeLevel('+i+')" '+(v.levels.length===1?'disabled':'')+'>削除</button></div>').join('')+'</div>';
 $('conditions').innerHTML=html+'<div class="note wide" id="hint"></div>';
 $('common').insertAdjacentHTML('beforebegin','<div class="row"><button type="button" class="primary" id="applyVariable" onclick="applyVariableSettings()">反映</button><small id="applyFeedback" role="status"></small></div>');
 hint()
}
function hint(){
 const v=selected();if(!v||locked(v))return;
 if($('applyFeedback'))$('applyFeedback').textContent=data?'この変数を再生成します':'初回は全変数を生成します';
 if($('distributionPreview'))$('distributionPreview').innerHTML=distributionPreview(v);
 let s='';
 if(quantitative(v))s=v.distribution==='normal'?'分散 '+(finite(v.sd)?fmt(v.sd**2):'—')+'　｜　上下限を指定すると範囲外の値を再抽出するため、平均値や標準偏差が変わる場合があります。':(finite(v.min)&&finite(v.max)?'理論平均 '+fmt(theory(v)[0])+'　理論標準偏差 '+fmt(theory(v)[1]):'上下限を指定してください。');
 else if(v.type==='binary')s='0 の出現確率　'+(finite(v.probability)?fmt(100-v.probability)+'%':'—');
 else{categories(v).forEach((l,i)=>$('p'+i).textContent=pct(l.p));s=v.levels.every(l=>!l.weight)?'重みの合計を正にしてください。':'重みの合計を基に確率を計算します。'}
 $('hint').textContent=(v.origin==='csv'&&v.distribution==='normal'?'観測値を参考にした初期設定です。正規性は判定していません。 ':'')+s+'　標本の統計量には自然なばらつきが生じます。'
}
function removeLevel(i){
 const levels=selected().levels;
 if(levels.length<=1||!levels[i])return;
 const top=$('conditions').querySelector('.levels').scrollTop;
 record();levels.splice(i,1);editor();changed();
 $('conditions').querySelector('.levels').scrollTop=top
}
function changed(){error('');listView();if(selected())refreshCard(selected());drawLinks();hint();statusView();historyButtons()}
function update(e){
 const el=e.target,key=el.dataset.key;if(!key)return;
 const v=selected(),obj=el.closest('.level')?v.levels[+el.closest('.level').dataset.i]:v;
 const value=el.type==='checkbox'?el.checked:el.type==='number'?el.validity.badInput?NaN:el.value===''?null:+el.value:el.value;
 if(key==='type')return changeVariableType(v,value);
 if(key!=='length')record(el.matches('select,[type=checkbox]')?null:el);
 if(key==='length'){
 if(e.type!=='change')return;
 if(!integer(value)||value<1||value>Math.max(1000,v.levels.length)){el.value=v.levels.length;error('水準数は1～'+Math.max(1000,v.levels.length)+'の整数を指定してください。');return}
 if(value<=v.levels.length){
 el.value=v.levels.length;
 if(value<v.levels.length)error('水準を減らすには、対象の行の「削除」を押してください。');
 return
 }
 record();
 const names=new Set(v.levels.map(l=>String(l.label)));
 for(let i=v.levels.length;v.levels.length<value;i++){
 const next=level(v.type,i);
 if(names.has(String(next.label)))continue;
 v.levels.push(next)
 }
 editor()
 }else if(key==='distribution'){
 v.distribution=value;delete v.observedBounds;
 if(value!=='normal'){v.min??=0;v.max??=100;delete v.mean;delete v.sd}else{v.mean=50;v.sd=10;v.min=v.max=null}editor()
 }else obj[key]=key==='label'&&v.type==='ordinal'?ordinalValue(value):value;
 if(v?.observedBounds&&['min','max'].includes(key))delete v.observedBounds[key];
 changed()
}
$('editor').oninput=update;
$('editor').onchange=e=>{if(e.target.dataset.key==='length')update(e)};
