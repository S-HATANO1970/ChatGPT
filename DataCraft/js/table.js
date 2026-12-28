'use strict';
// 結果表示は生成時の設計だけを参照する
function statusView(){
 const old=stale();
 $('m0.01').disabled=!design.variables.length;
 $('allFixed').disabled=!design.variables.some(v=>!locked(v));
 $('state').textContent=data&&!old&&data.design.variables.every(locked)?'固定データ':!data?'未生成':old?'設計変更あり':'生成済み';
 $('state').className='pill '+(!data||old?'warn':'');
 $('resizeOpen').disabled=!data;$('csv').disabled=!data||old;
 const generateButton=$('generate');
 try{
 validateGeneration(design);validateLinks(design,relationships);
 generateButton.disabled=false;generateButton.title=''
 }catch(err){
 generateButton.disabled=true;generateButton.title=err.message
 }
 $('tabs').innerHTML=['データプレビュー','記述統計','分布の可視化','変数編集','相関分析','群間差・順位相関','クロス集計'].map((s,i)=>'<button class="'+(tab===i?'active':'')+'" onclick="tab='+i+';editing=false;work={};results()">'+s+'</button>').join('')+'<span class="grow"></span>'+(relationships.length?'<button onclick="mode(false);selectLink(0,true)">関係 '+relationships.filter(r=>stateOf(r)==='目標達成').length+' / '+relationships.length+' 達成</button>':'')+'<span class="pill '+(!data||old?'warn':'')+'">'+(old?'設計変更あり・前回の結果を表示中':$('state').textContent)+'</span>'
}
// 多水準の識別番号などは表示するページだけをDOMに追加する。
let pageSerial=0;
function paged(items,drawPage,limit=100,initial=0){
 if(items.length<=limit)return drawPage(items,0);
 const id='levelsPage'+(++pageSerial);
 let start=Math.floor(initial/limit)*limit;
 function content(){
 const end=Math.min(items.length,start+limit);
 return '<div class="row" style="padding:6px 0"><small class="grow">'+(start+1)+'–'+end+' / '+items.length+'</small><button type="button" data-page="-1" '+(!start?'disabled':'')+'>前へ</button><button type="button" data-page="1" '+(end===items.length?'disabled':'')+'>次へ</button></div>'+drawPage(items.slice(start,end),start)
 }
 queueMicrotask(()=>{
 const el=$(id);if(!el)return;
 el.onclick=e=>{
 if(!e.target.dataset.page)return;
 start+=Number(e.target.dataset.page)*limit;el.innerHTML=content()
 }
 });
 return '<div id="'+id+'">'+content()+'</div>'
}
function table(headers,rows){
 if(rows.length>100)return paged(rows,part=>table(headers,part));
 return '<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>x===null?'<td class="na">欠損</td>':'<td>'+esc(finite(x)?fmt(x):x)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>'
}
