'use strict';
function statistics(d){
 const columns=analysisColumns(d);
 if(!columns.length)return noAnalysisColumns;
 let html='<div class="pad"><div class="note">標準偏差は標本標準偏差、分散は不偏分散（分母 n−1）です。理論値は範囲制限・丸め前の分布に基づきます。構成比の分母は有効件数です。CSV読み込み時の比較にも現在の変数型を使い、指定した欠損値や数値型に合わない値は欠損として集計します。— は算出不可または対象外です。</div>';
 columns.forEach(({v,i})=>{
 const s=stats(v,data.columns[i]),raw=comparisonSource(v);
 const before=raw?observed(v,raw):null;
 html+='<h3>'+esc(v.name)+'　<small>'+types[v.type]+' ・ '+(locked(v)?'固定':'独立生成')+'　現在のデータ 有効 '+s.n+'／欠損 '+s.missing+(before?'　CSV読み込み時 有効 '+before.n+'／欠損 '+before.missing:!raw?'　CSV読み込み時のデータなし':'')+'</small></h3>';
 if(quantitative(v)){
 const row=(title,a)=>[title,a.n,a.missing,...[a.mean,a.sd,a.variance,a.median,a.min,a.max].map(fmt)];
 const rows=[row('現在のデータ',s)];
 if(before)rows.unshift(row('CSV読み込み時',before));
 if(!locked(v))rows.push(['設定・理論','—',v.missing,...theory(v).map(fmt),'—','—','—']);
 html+=table(['区分','有効','欠損','平均値','標準偏差','分散','中央値','最小値','最大値'],rows)
 }else{
 const a=new Map(s.levels.map(l=>[l.label,l])),b=new Map(before?.levels.map(l=>[l.label,l]));
 const labels=new Set([...a.keys(),...b.keys()]);
 html+=table(['水準','現在のデータ 度数','現在のデータ 構成比'],Array.from(labels,key=>{
 const x=a.get(key);
 return [key,x?.count??0,s.n?pct(x?.ratio??0):'—']
 }));
 if(before||!locked(v))html+='<details><summary>CSV読み込み時の構成比・独立生成の設定を確認</summary>'+table(['水準',...(before?['CSV読み込み時 度数','CSV読み込み時 構成比']:[]),...(!locked(v)?['独立生成の設定確率']:[])],Array.from(labels,key=>{
 const y=b.get(key);
 return [key,...(before?[y?.count??0,before.n?pct(y?.ratio??0):'—']:[]),...(!locked(v)?[pct(a.get(key)?.p??0)]:[])]
 }))+'</details>'
 }
 });
 return html+'</div>'
}
function plot(d){
 const columns=analysisColumns(d);
 if(!columns.length)return noAnalysisColumns;
 const {v,i:selectedIndex}=columns.find(x=>x.i===chart)??columns[0];
 const col=data.columns[selectedIndex],s=stats(v,col);
 let html='<div class="pad"><div class="row"><label>表示する変数<select onchange="chart=+this.value;results()">'+columns.map(({v:x,i})=>'<option value="'+i+'" '+(i===selectedIndex?'selected':'')+'>'+esc(x.name)+'</option>').join('')+'</select></label><small>有効 '+s.n+'　欠損 '+s.missing+'</small></div>';
 html+=frequencyChart(v,col,s)+outlierButton(v,s,selectedIndex);
 if(!quantitative(v)&&!locked(v))html+='<h3>出現比率の比較　<small style="color:#686cc8">■ 設定確率</small>　<small style="color:#087c74">■ 実測（欠損を除く）</small></h3><div class="bars">'+s.levels.map(l=>frequencyBar(l.label,l.p,pct(l.p),'target')+frequencyBar('',l.ratio||0,pct(l.ratio))).join('')+'</div>';
 return html+'</div>'
}
function frequencyBar(label,width,text,cls=''){
 return '<span>'+esc(label)+'</span><div><div class="bar '+cls+'" style="width:'+100*width+'%"></div></div><b>'+text+'</b>'
}
function frequencyChart(v,col,s=observed(v,col)){
 if(!s.n)return '<p>有効なデータがありません。</p>';
 if(!quantitative(v)){
 const peak=s.levels.reduce((m,l)=>Math.max(m,l.count),1);
 return '<h3>水準別度数</h3>'+paged(s.levels,part=>'<div class="bars">'+part.map(l=>frequencyBar(l.label,l.count/peak,l.count+' 件')).join('')+'</div>',50)
 }
 const discrete=v.type==='integer';
 const lo=s.min-(discrete?.5:0),hi=s.max+(discrete?.5:0),span=hi-lo;
 const n=s.max===s.min?1:discrete&&Number.isInteger(span)&&span<=20?span:Math.min(20,Math.ceil(Math.log2(s.n)+1));
 const bins=Array(n).fill(0);
 for(const x of col)if(x!==null){
 const fraction=span===Infinity?(x/2-lo/2)/(hi/2-lo/2):span?(x-lo)/span:0;
 bins[Math.min(n-1,Math.floor(fraction*n))]++
 }
 const peak=Math.max(...bins);
 const boundary=i=>fmt(lo*(1-i/n)+hi*(i/n));
 return '<h3>ヒストグラム　<small>縦軸は度数 ・ 棒にカーソルを合わせると階級を表示</small></h3><div class="hist">'+bins.map((c,i)=>'<div class="bin" title="'+boundary(i)+' 以上 '+boundary(i+1)+(i===n-1?' 以下':' 未満')+'　'+c+' 件" style="height:'+100*c/peak+'%"><span>'+c+'</span></div>').join('')+'</div><div class="row"><small>'+fmt(lo)+'</small><span class="grow"></span><small>'+esc(v.name)+'</small><span class="grow"></span><small>'+fmt(hi)+'</small></div>'
}
function currentFrequency(v){
 const j=data?.design.variables.findIndex(x=>x.id===v.id)??-1;
 if(!analyzable(v)||j<0)return '';
 const actual=data.design.variables[j],col=data.columns[j],s=observed(actual,col);
 return '<section class="currentFrequency" aria-label="現在のデータの度数分布"><h3>現在のデータの度数分布</h3><small>有効 '+s.n+' 件　欠損 '+s.missing+' 件</small>'+frequencyChart(actual,col,s)+outlierButton(actual,s,j)+'</section>'
}
function outlierButton(v,s,j){
 return quantitative(v)&&s.n?'<button onclick="openOutliers('+j+')">外れ値を確認・修正</button>':''
}
function results(){
 statusView();$('editTools').innerHTML=editTools();
 if(!data){$('result').innerHTML='<div class="empty"><svg width="54" height="46" viewBox="0 0 54 46" fill="none" stroke="#9db2c5" stroke-width="2"><rect x="3" y="4" width="48" height="38" rx="5"/><path d="M3 16H51M3 29H51M18 16V42M35 16V42"/></svg><strong>データはまだ生成されていません</strong>変数を設定し、画面上部の「データ生成」を押してください。</div>';return}
 const d=data.design;
 if(view.j>=d.variables.length||view.sort>=d.variables.length)view={};
 $('result').innerHTML='<div class="row pad"><b>現在のデータ　'+d.size.toLocaleString()+' 行　'+d.variables.length+' 変数</b><small>'+(d.includeId?'＋ ID列':'')+'</small><span class="grow"></span><small>'+(d.variables.every(locked)?'全列固定':'使用シード　'+d.seed)+'</small></div>'+[preview,statistics,plot,editScreen,correlationAnalysis,groupAnalysis,catAnalysis][tab](d);
 conditionFields();if($('detect'))detectFields(false)
}
function render(){observedSelection=null;if(!activeRelation())activeLink=null;error('');settings();listView();editor();draw();historyButtons();statusView()}
