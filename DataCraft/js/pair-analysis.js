'use strict';
// 散布図は同じ列の組を使い、並べ替え前後で表示範囲を共有する。
function limitsOf(a){
 let min=Infinity,max=-Infinity;
 for(const x of a){min=Math.min(min,x);max=Math.max(max,x)}
 return {min,max}
}
function scatter(id,p,a,b,title,axes=null,color=null){
 if(!p.n||!p.x||!p.y)return '<p>'+esc(p.reason)+'</p>';
 queueMicrotask(()=>{
 const c=$(id);if(!c)return;
 const ctx=c.getContext('2d'),W=448,H=280;
 ctx.setTransform(2,0,0,2,0,0);
 ctx.clearRect(0,0,W,H);
 const [X,Y]=axes||[limitsOf(p.x),limitsOf(p.y)];
 const position=(v,{min,max})=>{
 if(min===max)return .5;
 const span=max-min;
 return finite(span)?(v-min)/span:(v/2-min/2)/(max/2-min/2)
 };
 const tx=x=>67+350*position(x,X),ty=y=>235-207*position(y,Y);
 ctx.font='12px Segoe UI, sans-serif';ctx.fillStyle='#485c76';ctx.strokeStyle='#dde6ef';ctx.textAlign='center';
 for(let i=0;i<=4;i++){
 const x=67+i*87.5,y=235-i*51.75;
 ctx.beginPath();ctx.moveTo(x,28);ctx.lineTo(x,235);ctx.moveTo(67,y);ctx.lineTo(417,y);ctx.stroke();
 ctx.fillText(fmt(X.min*(1-i/4)+X.max*i/4),x,252,78);
 ctx.fillText(fmt(Y.min*(1-i/4)+Y.max*i/4),32,y+4,59)
 }
 ctx.font='bold 13px Segoe UI, sans-serif';ctx.fillText('横軸　'+a.name,235,H-6,365);ctx.fillText('縦軸　'+b.name,235,15,365);
 if(axes){
 ctx.fillStyle=color+'99';
 for(const [values,range,horizontal] of [[p.x,X,true],[p.y,Y,false]]){
 const bins=naturalBins(values,range.min,range.max,20),peak=Math.max(...bins);
 bins.forEach((c,i)=>{
 if(horizontal)ctx.fillRect(67+i*17.5,28,16,-10*c/peak);
 else ctx.fillRect(418,235-(i+1)*10.35,24*c/peak,9)
 })
 }
 }
 ctx.save();ctx.beginPath();ctx.rect(63,24,358,215);ctx.clip();
 ctx.fillStyle=color?color+'82':'#0b827782';
 for(let i=0;i<p.n;i++){
 ctx.beginPath();ctx.arc(tx(p.x[i]),ty(p.y[i]),p.n>2000?1.7:3,0,2*Math.PI);ctx.fill()
 }
 if(!p.reason){
 const predict=x=>(p.Y.center+p.r*(x/p.X.scale-p.X.center)*p.Y.norm/p.X.norm)*p.Y.scale;
 ctx.beginPath();ctx.moveTo(tx(X.min),ty(predict(X.min)));ctx.lineTo(tx(X.max),ty(predict(X.max)));ctx.strokeStyle='#b45c28';ctx.lineWidth=1.6;ctx.stroke();
 }
 ctx.restore()
 });
 return '<figure class="scatter"><figcaption>'+esc(title)+'　r = '+rText(p.r)+'</figcaption><canvas id="'+id+'" width="896" height="560" aria-label="'+esc(a.name+'と'+b.name+'の散布図')+'"></canvas></figure>'
}
function distributionCheck(v,col,after){
 const a=stats(v,col),b=stats(v,after);
 const names={n:'有効件数',missing:'欠損件数',mean:'平均値',sd:'標準偏差',variance:'分散',min:'最小値',q1:'第1四分位数',median:'中央値',q3:'第3四分位数',max:'最大値'};
 return '<p>同じ値を重複も含めて並べ替えます。度数分布と欠損位置は変わりません。</p>'+table(['項目','調整前','調整後'],Object.entries(names).map(([k,label])=>[label,fmt(a[k]),fmt(b[k])]))
}
function impactPreview(r,col){
 const others=impacted(r);
 if(!others.length)return '';
 return '<h3>他の関係への影響</h3>'+table(['関係','目標','調整前','調整後','調整後の状態'],others.map(other=>{
 if(isCat(other)){
 const [a,b]=other.variableIds.map(variableById),q=crossData(a,b,a.id===r.adjustVariableId?col:current(a),b.id===r.adjustVariableId?col:current(b));
 const after=isRank(other)?ordinalCross(q):q;
 return ['カテゴリー間 '+linkTitle(other),other.mode==='table'?'目標表':wholeKind(other)+' '+fmt(other.target),wholeValue(other,measurement(other)),wholeValue(other,after),stateOf(other,after)]
 }
 if(isGroup(other)){
 const [g,m]=other.variableIds.map(variableById),q=(isRank(other)?rankMeasure:groupStats)(g,m,g.id===r.adjustVariableId?col:current(g),m.id===r.adjustVariableId?col:current(m));
 return [(isRank(other)?'順位相関 ':'群間差 ')+linkTitle(other),groupGoal(other),wholeValue(other,measurement(other)),wholeValue(other,q),stateOf(other,q)]
 }
 const [x,y]=endpoints(other).map(v=>v.id===r.adjustVariableId?col:current(v));
 const q=pearson(x,y);
 return [linkTitle(other),goalText(other.target),rText(measurement(other).r),rText(q.r),stateOf(other,q)]
 }))
}
async function startAdjustment(){
 if(corJob)return;
 const r=activeRelation(),[a,b]=endpoints(r);
 if(locked(b)&&!confirm('「'+b.name+'」は固定変数です。相関調整で行への値の割り当てを変更しますか？平均値や標準偏差などの分布は維持されます。プレビューで適用するまで変更されません。'))return;
 const dialog=$('corDialog');dialog.querySelector('h2').textContent='相関調整のプレビュー';
 const salt=Math.imul(design.variables.indexOf(a),7919)^Math.imul(design.variables.indexOf(b)-1,104729);
 const job={salt,cancelled:false,progress:(n,m)=>{$('corBody').textContent='探索中　'+n+' / 上限 '+m+' 回'}};
 corJob=job;corCandidate=null;
 $('corBody').textContent='有効ペアと到達可能範囲を計算しています…';$('corChoice').innerHTML='';$('corApply').hidden=true;$('corCancel').textContent='中断';dialog.showModal();dialog.scrollTop=0;
 try{
 await new Promise(resolve=>setTimeout(resolve,20));
 if(job.cancelled)return;
 const col=current(b),x=current(a),p=pearson(x,col);
 if(p.reason)throw Error(p.reason);
 const start=performance.now(),range=rangeOf(p);
 const {perm,tries}=await permutation(p,range,r.target,r.tolerance,job);
 if(job.cancelled)return;
 const after=permutedColumn(p,col,perm),q=pearson(x,after);
 if(q.reason||Math.abs(q.r-r.target)>Math.abs(p.r-r.target)+1e-12)throw Error('相関の再検証に失敗したため、変更しません。');
 const ms=performance.now()-start;
 let count=0;for(let i=0;i<col.length;i++)if(col[i]!==after[i])count++;
 const success=meets(q.r,r.target,r.tolerance);
 const outside=r.target>range.max+1e-12||r.target<range.min-1e-12;
 $('corBody').innerHTML='<div class="row"><h3>'+esc(linkTitle(r))+'</h3><span class="pill '+(success?'':'warn')+'">'+(success?'目標達成':'目標未達')+'</span><small>'+tries+' 回 ・ '+fmt(ms)+' ms</small></div>'+
 (outside?'<p class="warn">目標値は到達可能範囲外です。目標値は変更しません。</p>':'')+
 (!count?'<p>'+(success?'現在の割り当てで既に許容誤差を満たしています。':'より近い割り当ては見つかりませんでした。')+' 変更はありません。</p>':'')+
 table(['目標 r','調整前','調整後','絶対誤差','許容誤差','有効ペア','変更行数'],[[goalText(r.target),rText(p.r),rText(q.r),fmt(Math.abs(q.r-r.target)),fmt(r.tolerance),p.n,count]])+
 '<div class="scatterPair">'+scatter('priorScatter',p,a,b,'調整前')+scatter('nextScatter',q,a,b,'調整後')+'</div>'+
 '<small>橙線は回帰直線です。両方に値がある行だけを対象とし、欠損を含む行はそのまま維持します。</small>'+
 impactPreview(r,after)+'<h3>「'+esc(b.name)+'」の分布を確認</h3>'+distributionCheck(b,col,after);
 if(count){
 const j=data.design.variables.findIndex(v=>v.id===b.id);
 corCandidate=plan(j,after,'相関調整（'+linkTitle(r)+'）');corCandidate.relationshipId=r.id;
 $('corChoice').innerHTML=locked(b)?'<small>「'+esc(b.name)+'」の現在値と固定値を更新します。</small>':choice(b,'corFix').replaceAll('編集後','調整後').replace('編集結果','調整結果');
 $('corApply').hidden=false
 }
 }catch(err){if(!job.cancelled)$('corBody').textContent=err.message}
 finally{if(corJob===job){corJob=null;$('corCancel').textContent='キャンセル'}}
}
function cancelAdjustment(){
 if(corJob)corJob.cancelled=true;
 corCandidate=null;corJob=null;$('corDialog').close()
}
$('corDialog').oncancel=e=>{e.preventDefault();cancelAdjustment()};
function confirmAdjustment(){
 if(!corCandidate)return;
 try{applyColumn(corCandidate,$('corFix')?.value==='fix');cancelAdjustment()}
 catch(err){$('corChoice').textContent=err.message}
}
function correlationAnalysis(d){
 const vars=d.variables.filter(canPair);
 const links=pearsonLinks().length?'<div class="row"><h3>設計した相関関係</h3><span class="grow"></span>'+(pearsonLinks().length>1?'<button id="jointAnalysis" class="primary" onclick="openJoint()">関係を同時調整</button>':'')+'</div><p class="note">データ生成では自動調整しません。関係を選択すると設計画面で調整できます。</p><div class="linkSummary">'+relationships.map((r,i)=>isGroup(r)?'':'<button onclick="mode(false);selectLink('+i+',true)">'+esc(linkTitle(r))+'　目標 '+goalText(r.target)+' ／ 実測 '+rText(measurement(r).r)+'　'+stateOf(r)+' ・ '+executionLabel(r)+'</button>').join('')+'</div>':'';
 if(vars.length<2)return '<div class="pad">'+links+'識別用を除く量的変数が2つ以上必要です。</div>';
 let [a,b]=analysisPair.map(id=>vars.find(v=>v.id===id));
 a??=vars[0];if(!b||a===b)b=vars.find(v=>v!==a);analysisPair=[a.id,b.id];
 const p=pearson(current(a),current(b)),r=linkFor(a.id,b.id);
 const picker=(v,i)=>'<label>'+(i?'縦軸':'横軸')+'<select id="axis'+i+'" onchange="axisChange('+i+',this.value)">'+optionsFor(vars.map(x=>x.name),vars.indexOf(v))+'</select></label>';
 const cols=vars.map(current),matrixValues=vars.map(()=>[]);
 const matrix=vars.map((v,i)=>'<tr><th>'+esc(v.name)+'</th>'+vars.map((u,j)=>{
 if(j>=i){
 const {r,n,reason}=pairSummary(cols[i],cols[j]);
 matrixValues[i][j]=matrixValues[j][i]={r,n,reason}
 }
 const t=matrixValues[i][j],val=t.r;
 const color=!finite(val)?'#f1f3f7':(val>=0?'rgba(12,155,135,':'rgba(224,119,57,')+Math.abs(val)*.54+')';
 const value=rText(val);
 return '<td style="background:'+color+'" title="'+esc(t.reason||'有効ペア '+t.n+' 件')+'">'+(i===j?value:'<button onclick="matrixPair('+i+','+j+')">'+value+'</button>')+'</td>'
 }).join('')+'</tr>').join('');
 return '<div class="pad">'+links+'<h3>Pearsonの積率相関係数</h3><div class="row">'+picker(a,0)+picker(b,1)+'<b>r = '+rText(p.r)+'</b>有効ペア '+p.n+' 件'+(r?'　目標 '+goalText(r.target):'')+'</div>'+
 (p.n===2?'<p class="warn">2件のみでは相関は ±1 に限られます。</p>':'')+
 '<div class="corGrid"><div class="analysisScatter">'+scatter('pairPlot',p,a,b,'現在のデータ')+'<small>橙線は回帰直線です。</small></div><div>'+
 '<h3>相関行列</h3><small>各ペアで欠損を除外します。緑は正、橙は負です。数値を選択すると散布図が切り替わります。</small>'+
 '<div class="scroll"><table class="matrix"><thead><tr><th>変数</th>'+vars.map(v=>'<th>'+esc(v.name)+'</th>').join('')+'</tr></thead><tbody>'+matrix+'</tbody></table></div></div></div></div>'
}
function matrixPair(i,j){
 const vars=data.design.variables.filter(canPair);analysisPair=[vars[i].id,vars[j].id];results()
}
function axisChange(i,value){
 const id=data.design.variables.filter(canPair)[+value].id;
 if(analysisPair[1-i]===id)analysisPair.reverse();else analysisPair[i]=id;
 results()
}

