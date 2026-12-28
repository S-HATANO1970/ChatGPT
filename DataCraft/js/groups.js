'use strict';
// 群間差。計算用のペアと保存用の目標を分離する。
const isGroup=r=>r?.type==='group_difference', pearsonLinks=()=>relationships.filter(r=>!isGroup(r)&&!isCat(r));
const groupVar=v=>analyzable(v)&&!quantitative(v);
const groupCache=new WeakMap();
function groupLabels(g,x){
 const keys=g.type==='binary'?['0','1']:[...(g.order||[]),...(g.levels||[]).map(l=>l.label)].map(String);
 const found=new Set();
 if(x)for(const t of x)if(t!==null)found.add(String(projection(g,t)));
 return [...new Set([...keys.filter(k=>g.retainLevels||!locked(g)||!x||found.has(k)||g.type==='binary'),...found])]
}
function groupStats(g,m,x=current(g),y=current(m)){
 if(!x||!y||x.length!==y.length)return {missing:true,reason:'データ生成後に計算できます。',groups:groupLabels(g,x).map(label=>({label,n:0}))};
 const byLabel=new Map(groupLabels(g,x).map(label=>[label,[]])),rows=[],values=[];
 for(let i=0;i<x.length;i++){
 if(x[i]===null||y[i]===null)continue;
 if(!finite(+y[i]))return {reason:'数値以外の値があります。',groups:[]};
 rows.push(i);values.push(+y[i]);byLabel.get(String(projection(g,x[i]))).push(+y[i])
 }
 const groups=Array.from(byLabel,([label,col])=>({label,...stats(m,col)})),all=stats(m,values),active=groups.filter(h=>h.n),n=rows.length;
 const total=(n-1)*all.variance,between=active.reduce((s,h)=>s+h.n*(h.mean-all.mean)**2,0);
 const reason=active.length<2?'有効な群が2つ未満です。':!(total>0&&finite(total))?'全平方和が0または計算範囲外です。':'';
 values.sort((a,b)=>a-b);
 const sums=[0];for(const t of values)sums.push(sums.at(-1)+t);
 for(const h of active){h.low=sums[h.n]/h.n;h.high=(sums[n]-sums[n-h.n])/h.n}
 return {groups,all,n,rows,total,reason,r:reason?undefined:Math.min(1,between/total)}
}
const isRank=r=>(isGroup(r)||isCat(r))&&r.mode==='spearman';
// 完全ペアの中で同順位には平均順位を与える。順序はラベルの辞書順ではなく水準順。
function rankMeasure(g,m,x,y,p=groupStats(g,m,x,y)){
 if(p.missing||!p.rows?.length)return p;
 const gx=new Map(),my=new Map();
 let offset=0;
 for(const h of p.groups){gx.set(h.label,offset+(h.n+1)/2);offset+=h.n}
 const sorted=p.rows.map(i=>+y[i]).sort((a,b)=>a-b);
 for(let i=0,j;i<sorted.length;i=j){
 j=i+1;while(j<sorted.length&&sorted[j]===sorted[i])j++;
 my.set(sorted[i],(i+j+1)/2)
 }
 const z=pearson(p.rows.map(i=>gx.get(catKey(g,x[i]))),p.rows.map(i=>my.get(+y[i])));
 return {...p,r:z.r,reason:z.reason||'',gx,my,X:z.X,Y:z.Y}
}
function groupMeasure(r){
 if(isRank(r)){
 const [g,m]=r.variableIds.map(variableById);
 return rankMeasure(g,m,current(g),current(m),groupMeasure({...r,mode:'eta'}))
 }
 const [g,m]=r.variableIds.map(variableById),x=current(g),y=current(m);
 if(data&&[g,m].some(v=>data.design.variables.some(old=>old.id===v.id&&old.type!==v.type)))return groupStats(g,m,null,null);
 if(!x||!y)return groupStats(g,m,x,y);
 let cache=groupCache.get(x);if(!cache){cache=new WeakMap();groupCache.set(x,cache)}
 const key=JSON.stringify([g.type,g.order,g.levels?.map(l=>l.label),m.type]);
 if(cache.get(y)?.key!==key)cache.set(y,{key,p:groupStats(g,m,x,y)});
 return cache.get(y).p
}
const etaTolerance=.03;
function setGroupMode(r,mode){
 const rank=mode==='spearman';
 if(rank!==isRank(r)){
 const previous=r.tolerance;
 r.tolerance=r.otherTolerance??(rank ? .1 : etaTolerance);
 r.otherTolerance=previous
 }
 r.mode=mode;
 if(!rank)r.target=Math.abs(r.target)
}
function newGroup(g,m,p=groupStats(g,m)){
 return {...newLink(g.id,m.id,p.r??.1),type:'group_difference',tolerance:etaTolerance,mode:'means',meanTolerance:Math.max(.01,(p.all?.sd||m.sd||1)*.02),
 means:p.groups.map(h=>[h.label,h.mean??m.mean??((+m.min + +m.max)/2||0)]),pattern:'custom',special:p.groups[0]?.label??''}
}
function validGroup(r){
 return (r.otherTolerance===undefined||finite(r.otherTolerance)&&r.otherTolerance>=0&&r.otherTolerance<=1)&&['means','eta','spearman'].includes(r.mode)&&r.target>=(isRank(r)?-1:0)&&r.tolerance<=1&&finite(r.meanTolerance)&&r.meanTolerance>=0&&typeof r.special==='string'&&Object.hasOwn(patterns,r.pattern)&&Array.isArray(r.means)&&r.means.every(a=>Array.isArray(a)&&a.length===2&&typeof a[0]==='string'&&finite(a[1]))&&new Map(r.means).size===r.means.length
}
function groupMismatch(r,p){
 const map=new Map(r.means);
 return map.size!==p.groups.length||p.groups.some(h=>!map.has(h.label))
}
function groupState(r,p){
 if(p.missing)return 'データ未生成';
 if(p.reason)return '計算不可';
 if(r.mode==='means'&&groupMismatch(r,p))return '要再設定';
 const goals=new Map(r.means);
 return (r.mode!=='means'?meets(p.r,r.target,r.tolerance):p.groups.every(h=>!h.n||meets(h.mean,goals.get(h.label),r.meanTolerance)))?'目標達成':'目標未達'
}
const groupGoal=r=>isRank(r)?'ρ='+fmt(r.target):r.mode==='eta'?'η²='+fmt(r.target):'群別平均';
const groupCaption=r=>groupGoal(r)+(isRank(r)?'　実測 ρ ':'　実測 η² ')+fmt(groupMeasure(r).r);
// F分布の上側確率を正則化不完全ベータ関数の連分数で評価
function logG(z){
 const co=[676.5203681218851,-1259.1392167224028,771.3234287776531,-176.6150291621406,12.507343278686905,-.13857109526572012,9.984369578019572e-6,1.5056327351493116e-7];
 let a=.9999999999998099;for(let i=0;i<co.length;i++)a+=co[i]/(z+i);
 return .9189385332046727+(z-.5)*Math.log(z+6.5)-z-6.5+Math.log(a)
}
function betaRatio(x,a,b){
 if(x<=0||x>=1)return x;
 if(x>(a+1)/(a+b+2))return 1-betaRatio(1-x,b,a);
 const safe=v=>Math.abs(v)<1e-280?1e-280:v;
 let c=1,d=1/safe(1-(a+b)*x/(a+1)),h=d;
 for(let i=1;i<=500;i++){
 const k=a+2*i;
 let delta;
 for(const t of [i*(b-i)*x/((k-1)*k),-(a+i)*(a+b+i)*x/(k*(k+1))]){
 d=1/safe(1+t*d);c=safe(1+t/c);delta=d*c;h*=delta
 }
 if(Math.abs(delta-1)<1e-13)return Math.exp(logG(a+b)-logG(a)-logG(b)+a*Math.log(x)+b*Math.log1p(-x))*h/a
 }
 return NaN
}
function welch(p){
 const a=p.groups.filter(h=>h.n),k=a.length;
 if(k<2||a.some(h=>h.n<2))return '検定不可（有効な2群以上、各群2件以上が必要）';
 const [u,v]=a;
 let F,df,label;
 if(k===2){
 const x=u.variance/u.n,y=v.variance/v.n;
 if(!(x+y))return '検定と d は算出不可（両群の分散が0）';
 const t=(v.mean-u.mean)/Math.sqrt(x+y);
 df=(x+y)**2/(x*x/(u.n-1)+y*y/(v.n-1));F=t*t;
 const pooled=Math.sqrt(((u.n-1)*u.variance+(v.n-1)*v.variance)/(u.n+v.n-2));
 label='Cohenの d = '+fmt((v.mean-u.mean)/pooled)+'（有効群の表示順で第2群 − 第1群、自由度加重のプール標準偏差）<br>Welchの両側 t 検定　t = '+fmt(t)+'　df = '+fmt(df)
 }else{
 if(a.some(h=>!h.variance))return 'Welchの分散分析は算出不可（群内分散が0）';
 const w=a.map(h=>h.n/h.variance),s=w.reduce((x,y)=>x+y,0),mean=a.reduce((z,h,i)=>z+w[i]*h.mean/s,0);
 const B=a.reduce((z,h,i)=>z+(1-w[i]/s)**2/(h.n-1),0);
 F=a.reduce((z,h,i)=>z+w[i]*(h.mean-mean)**2,0)/(k-1)/(1+2*(k-2)*B/(k*k-1));
 df=(k*k-1)/(3*B);
 label='Welchの一元配置分散分析　F = '+fmt(F)+'　df = '+(k-1)+', '+fmt(df)
 }
 const prob=betaRatio(df/(df+(k-1)*F),df/2,(k-1)/2);
 return label+'　p = '+(finite(prob)?fmt(prob):'算出不可（数値計算の限界）')
}

function groupPlot(p,box=false,other=null,goals=null){
 const groups=p.groups,range=[];
 for(const h of [...groups,...(other?.groups||[])]){
 if(!h.n)continue;
 range.push(h.min,h.max,h.mean-(h.sd||0),h.mean+(h.sd||0))
 }
 if(goals)for(const x of goals.values())if(finite(x))range.push(x);
 if(!range.length)return '';
 const lo=range.reduce((a,b)=>Math.min(a,b)),hi=range.reduce((a,b)=>Math.max(a,b));
 const X=v=>30+260*((v-lo)/(hi-lo||1));
 return '<div class="groupPlot"><b>'+ (box?'箱ひげ図（最小・Q1・中央値・Q3・最大）':other?'平均値　青＝調整前　橙＝調整後':goals?'平均値　青＝現在　橙＝目標':'平均値 ± 標本標準偏差')+'</b><div class="row"><small>'+fmt(lo)+'</small><span class="grow"></span><small>'+fmt(hi)+'</small></div>'+groups.map((h,i)=>{
 const dot=(v,c,y)=>finite(v)?'<circle cx="'+X(v)+'" cy="'+y+'" r="5" fill="'+c+'"/>':'';
 const line=(a,b)=>'<path stroke="#275d90" stroke-width="2" d="M'+X(a)+' 6v12m0 -6H'+X(b)+'v6m0 -6v-6"/>';
 const shape=!h.n?'':box?line(h.min,h.max)+'<rect x="'+X(h.q1)+'" y="4" width="'+(X(h.q3)-X(h.q1))+'" height="16" fill="#cde6ff" stroke="#275d90"/><path stroke="#173760" stroke-width="3" d="M'+X(h.median)+' 3v18"/>':(!other&&!goals&&finite(h.sd)?line(h.mean-h.sd,h.mean+h.sd):'')+dot(h.mean,'#1764bd',other||goals?7:12);
 return '<div>'+esc(h.label)+'<svg viewBox="0 0 320 24" width="100%">'+shape+dot(other?.groups.find(t=>t.label===h.label)?.mean??goals?.get(h.label),'#cc6000',17)+'</svg></div>'
 }).join('')+'</div>'
}
function groupDetail(p,showBox=true){
 const row=h=>[h.label,h.n,...['mean','median','sd','variance','min','max','q1','q3'].map(k=>fmt(h[k]))];
 return '<p><b>η² = '+fmt(p.r)+'</b>　有効ペア '+(p.n??'—')+'</p>'+esc(p.reason||'')+(p.all?'<small>η² は全変動に占める群間変動の割合です。因果関係は示しません。</small>'+table(['群','件数','平均','中央値','標準偏差','分散','最小','最大','Q1','Q3'],[...p.groups.map(row),row({...p.all,label:'全体'})])+'<small>— は算出不可。標本標準偏差と不偏分散には2件以上必要です。</small><p>'+welch(p)+'</p><div class="groupCharts">'+(showBox?groupPlot(p,true):'')+groupPlot(p)+'</div>':'')
}
// 観測指標の切り替えは設計済みの目標に影響しない。
const observedMetric=g=>g.type==='ordinal'?$('ordinalMetric').value:'eta';
function switchOrdinalMetric(value,analysis,id='ordinalMetric'){
 $(id).value=value;
 const before=observedSelection;
 networkList();drawLinks();
 if(before){
 // 表示水準を下回っても詳細から元の指標に戻せるようにする。
 observedSelection??=networkSources?.[isCat(before)?'cats':'mixed'].pairs.find(p=>p.variableIds.every((id,i)=>before.variableIds[i]===id))||null;
 editor()
 }
 if(analysis)results();
}
function mixedDetail(g,m,analysis=false){
 if(g.type!=='ordinal')return groupDetail(groupStats(g,m));
 const rank=observedMetric(g)==='spearman';
 const control='<label>表示指標<select class="mixedMetric" onchange="switchOrdinalMetric(this.value,'+analysis+')"><option value="spearman">Spearman順位相関（ρ）</option><option value="eta" '+(rank?'':'selected')+'>群間差（η²）</option></select></label>';
 if(!rank)return control+groupDetail(groupStats(g,m));
 const p=rankMeasure(g,m,current(g),current(m));
 return control+'<p><b>Spearman ρ = '+rText(p.r)+'</b>　有効ペア '+(p.n??0)+'</p>'+
 (p.reason?'<p class="warn">'+esc(p.reason)+'</p>':'')+
 '<small>水準順　'+esc(p.groups.map(h=>h.label).join(' → '))+'<br>欠損を含むペアを除き、同順位には平均順位を使います。</small>'+
 table(['水準','件数','平均順位（順序尺度）'],p.groups.map(h=>[h.label,h.n,h.n?fmt(p.gx?.get(h.label)):'—']))
}
let groupAxes=[];
function groupAnalysis(d){
 const lists=[d.variables.filter(groupVar),d.variables.filter(canPair)];
 if(lists.some(l=>!l.length))return '<div class="pad">識別用を除く質的変数と量的変数が必要です。</div>';
 const [g,m]=lists.map((l,i)=>l.find(v=>v.id===groupAxes[i])||l[0]);
 groupAxes=[g.id,m.id];
 return '<div class="pad"><div class="row">'+lists.map((l,i)=>'<label>'+(i?'測定変数':'群分け変数')+'<select onchange="groupAxes['+i+']=this.value;results()">'+l.map(v=>'<option value="'+esc(v.id)+'" '+(v.id===groupAxes[i]?'selected':'')+'>'+esc(v.name)+'</option>').join('')+'</select></label>').join('')+'</div>'+mixedDetail(g,m,true)+'</div>'
}
const patterns={custom:'カスタム',equal:'均等',up:'段階的に上昇',down:'段階的に下降',high:'指定群のみ高い',low:'指定群のみ低い'};
function groupMeanSliders(m,p,goals){
 const [lower,upper]=flexBounds(m),rule=adjustmentRule(m.id);
 const center=p.all?.mean??m.mean??0,span=3*(p.all?.sd||m.sd||1);
 let lo=rule.lower?(lower??p.all?.min??center-span):center-span;
 let hi=rule.upper?(upper??p.all?.max??center+span):center+span;
 // 保存済みの目標やパターンで作った値を表示時に切り詰めない。
 for(const value of goals.values()){lo=Math.min(lo,value);hi=Math.max(hi,value)}
 if(lo===hi){lo-=span;hi+=span}
 const step=Math.min(.01,10**Math.floor(Math.log10((hi-lo)/100)));
 return '<div class="scroll meanSliders">'+p.groups.map(h=>{
 const value=goals.get(h.label);
 return '<div class="meanSlider"><div><b>'+esc(h.label)+'</b><small>現在 '+fmt(h.mean)+'</small><span>目標 <output>'+fmt(value)+'</output></span></div>'+
 '<input aria-label="'+esc(h.label)+' の目標平均" type="range" class="gMean" min="'+lo+'" max="'+hi+'" step="'+step+'" value="'+(value??center)+'" '+(finite(value)?'':'disabled')+'>'+
 '<div><small>'+fmt(lo)+'</small><small>'+fmt(hi)+'</small></div></div>'
 }).join('')+'</div>'
}
function groupEditor(r,seen=false,ctx=normalPairContext()){
 const {$,record,render,linkList,drawLinks}=ctx;
 const [g,m]=r.variableIds.map(variableById),rank=isRank(r),p=ctx.measure?ctx.measure(r):groupMeasure(r),map=new Map(r.means||[]),eta=r.mode!=='means',symbol=rank?'ρ':'η²';
 const header='<h2>'+(seen?'観測された関係':'関係の詳細')+(rank?' ・ Spearman順位相関':' ・ 群間差')+'</h2><div class="pad groupForm"><b>群分け　'+esc(g.name)+'<br>測定　'+esc(m.name)+'</b>';
 if(seen){
 $('editor').innerHTML=header+'<button class="primary" id="promotePair">この関係を設計対象に追加</button>'+mixedDetail(g,m)+'</div>';
 $('promotePair').onclick=()=>createLink(g,m);return
 }
 const opt=(v,name,on)=>'<option value="'+esc(v)+'" '+(on?'selected':'')+'>'+esc(name)+'</option>';
 const settings='<label>目標設定方法<select id="gMode">'+opt('means','カテゴリーごとの平均値',!eta)+opt('eta','効果量（η²）',eta&&!rank)+(g.type==='ordinal'?opt('spearman','Spearman順位相関（ρ）',rank):'')+'</select></label>';
 const move='<label>並べ替えのみの場合の対象<select id="gMove">'+[m,g].map(v=>opt(v.id,v.name,v.id===r.adjustVariableId)).join('')+'</select></label>';
 $('editor').innerHTML=header+'<div>現在の '+symbol+'　<b>'+fmt(p.r)+'</b>　<small>有効 '+(p.n??'—')+' ペア</small></div>'+
 (!ctx.p&&p.n?'<section aria-label="現在のデータの群別分布"><h3>現在のデータの群別分布</h3>'+groupPlot(p,true)+'</section>':'')+settings+
 (eta?'':'<label>平均値パターン<select id="gPattern">'+Object.entries(patterns).map(([k,v])=>opt(k,v,k===r.pattern)).join('')+'</select></label>'+
 '<label>指定群<select id="gSpecial">'+p.groups.map(h=>opt(h.label,h.label,h.label===r.special)).join('')+'</select></label>'+
 (groupMismatch(r,p)?'<b class="warn">カテゴリーが変わりました。目標を再設定してください。</b>':'')+
 groupMeanSliders(m,p,map)+
 '<button id="gReset">'+(p.missing?'目標平均を初期値に戻す':'現在の群別平均で再設定')+'</button><details class="pairOptions"><summary>全体平均・η²に合わせる</summary><div><button id="gCenter">全体平均に合わせる</button>')+
 (rank?'<label>水準が上がるときの傾向<select id="gTrend">'+opt(1,'徐々に増える',r.target>0)+opt(-1,'徐々に減る',r.target<0)+'<option disabled value="0" '+(!r.target?'selected':'')+'>ρ = 0</option></select></label>':'')+
 '<label>'+(eta?'目標 '+symbol:'パターンの目標 η²')+'<input id="gEta" type="number" min="'+(rank?-1:0)+'" max="1" step="0.001" value="'+fmt(r.target)+'"></label><input id="gSlide" type="range" aria-label="目標 '+symbol+'" min="'+(rank?-1:0)+'" max="1" step=".001" value="'+fmt(r.target)+'">'+
 (rank?'<small>水準順　'+esc(p.groups.map(h=>h.label).join(' → '))+'<br>正なら後の水準ほど高く、負なら低くなります。</small>':eta?'<small>高くする群を指定するには「カテゴリーごとの平均値」を選びます。</small>':'<button id="gScale">パターンを目標 η² に合わせる</button></div></details>')+
 '<label>許容誤差（'+(eta?symbol:'平均値の単位')+'）<input id="gTol" type="number" min="0" '+(eta?'max="1"':'')+' step="0.001" value="'+fmt(eta?r.tolerance:r.meanTolerance)+'"></label>'+
 '<div id="gFeedback"></div><button id="gStart" class="primary" onclick="openJoint()">関係を同時調整</button>'+
 '<details class="pairOptions"><summary>調整の詳細</summary><div>'+move+'<div id="gExtra"></div></div></details>'+
 '<details><summary>現在の群別統計と検定結果</summary>'+groupDetail(rank?(ctx.measure?ctx.measure({...r,mode:'eta'}):groupStats(g,m)):p,!!ctx.p)+'</details><button onclick="removeLink()">関係を削除</button></div>';
 const fields=[...$('editor').querySelectorAll('.gMean')], editedMeans=new Set();
 function refresh(){
 linkList();drawLinks();
 const invalid=[...fields,$('gTol'),...(eta?[$('gEta')]:[])].some(t=>!validDecimal(t));
 const goals=new Map(r.means),bad=!eta&&groupMismatch(r,p);
 $('gStart').disabled=invalid||bad||(!ctx.flex&&!!p.reason);
 let html='<b>'+stateOf(r,p)+'</b> '+esc(p.reason||'')+(invalid?'<p class="warn">入力値と範囲を確認してください。</p>':'');
 if(!eta){
 $('gCenter').disabled=invalid||bad||!!p.reason;
 $('gScale').disabled=invalid||bad||!!p.reason||!validDecimal($('gEta'));
 $('gSpecial').parentElement.hidden=!['high','low'].includes(r.pattern);
 if(!bad){
 html+=groupPlot(p,false,null,goals);
 if(!p.reason){
 const diff=meanShift(r,p);
 html+='<details><summary>全体平均との比較</summary><p>有効ペアの平均 '+fmt(p.all.mean)+'　現在の人数での目標加重平均 '+fmt(p.all.mean+diff)+'　差 '+fmt(diff)+'</p>'+(Math.abs(diff)>r.meanTolerance?'<small>'+(m.origin==='csv'||locked(m)?'列全体の平均を維持し、変更可能な群の人数配分も調整します。':'生成列の平均を変更して指定した群平均を目指します。')+'</small>':'')+
 '</details><details><summary>並べ替えのみの参考範囲</summary>'+table(['群','下限','上限','判定'],p.groups.map(h=>[h.label,fmt(h.low),fmt(h.high),!h.n?'対象外':goals.get(h.label)<h.low||goals.get(h.label)>h.high?'範囲外':'範囲内']))+'</details>'
 }
 }
 }
 $('gFeedback').innerHTML=html;
 if(!ctx.p){
 const missing=fields.findIndex(t=>!finite(t.valueAsNumber));
 const problem=bad?'水準が変わりました。「現在の群別平均で再設定」を押してから目標平均を編集してください。':
 missing>=0?'「'+p.groups[missing].label+'」の目標平均を入力してください。':
 invalid?(rank?'目標ρは−1～1、許容誤差は0～1で入力してください。':eta?'目標η²と許容誤差を0～1で入力してください。':'許容誤差に0以上の数値を入力してください。'):'';
 $('gExtra').replaceChildren();
 adjustmentAction($('gStart'),$('gFeedback'),r,problem,$('gExtra'))
 }
 }
 $('gMode').onchange=e=>{record();setGroupMode(r,e.target.value);render()};
 if(rank)$('gTrend').onchange=e=>{
 record();r.target=+e.target.value*(Math.abs(r.target)||.5);
 $('gSlide').value=r.target;$('gEta').value=fmt(r.target);refresh()
 };
 $('gMove').onchange=e=>{record();r.adjustVariableId=e.target.value;refresh()};
 for(const t of [$('gTol'),$('gEta'),$('gSlide'),...fields])t.oninput=()=>{
 if(validDecimal(t)){
 record(t);
 if(t.id==='gTol')r[eta?'tolerance':'meanTolerance']=+t.value;
 else if(t.id){r.target=+t.value;$(t.id==='gEta'?'gSlide':'gEta').value=t.id==='gEta'?r.target:fmt(r.target);if(rank)$('gTrend').value=Math.sign(r.target)}
 else{t.parentElement.querySelector('output').textContent=fmt(t.valueAsNumber);r.pattern=$('gPattern').value='custom';editedMeans.add(t);if(fields.every(f=>finite(f.valueAsNumber)))r.means=p.groups.map((h,i)=>[h.label,editedMeans.has(fields[i])?fields[i].valueAsNumber:map.get(h.label)])}
 }
 refresh()
 };
 if(!eta){
 const preset=(action)=>{
 const kind=$('gPattern').value,key=$('gSpecial').value;
 const prior=new Map(r.means);
 let vals=p.groups.map((h,i)=>({custom:prior.get(h.label),equal:0,up:i,down:-i,high:+(h.label===key),low:-Number(h.label===key)})[kind]);
 const n=p.n||vals.length,weights=p.groups.map(h=>p.n?h.n:1);
 const center=vals.reduce((s,v,i)=>s+v*weights[i]/n,0);
 vals=vals.map(v=>v-center);
 const ss=vals.reduce((s,v,i)=>s+v*v*weights[i],0);
 if(action==='scale'&&!ss&&r.target>0){alert('均等な平均値では正のη²を指定できません。');return}
 const [base,sd]=locked(m)?[p.all?.mean,p.all?.sd]:theory(m);
 const fallback=finite(base)?base:0;
 const factor=action==='scale'?(ss?Math.sqrt(r.target*p.total/ss):0):
 (p.all?.sd||sd||1)*Math.sqrt(.1*n/(ss||n));
 const shift=action==='center'?meanShift(r,p):0;
 const next=p.groups.map((h,i)=>[h.label,action==='reset'?h.mean??fallback:action==='center'?prior.get(h.label)-shift:Number(((p.all?.mean??fallback)+vals[i]*factor).toPrecision(6))]);
 if(next.some(a=>!finite(a[1])))return alert('目標値を確認してください。');
 record();r.special=key;r.pattern=action==='reset'?'custom':kind;r.means=next;render()
 };
 $('gPattern').onchange=e=>{if(e.target.value==='custom'){record();r.pattern='custom';refresh()}else preset('pattern')};
 $('gSpecial').onchange=()=>preset('pattern');$('gScale').onclick=()=>preset('scale');$('gReset').onclick=()=>preset('reset');$('gCenter').onclick=()=>preset('center')
 }
 refresh()
}
function meanShift(r,p){
 const goals=new Map(r.means);
 return p.groups.reduce((s,h)=>s+h.n*goals.get(h.label)/p.n,0)-p.all.mean
}

async function groupSearch(r,p,g,m,x,y,job){
 const moveG=r.adjustVariableId===g.id,col=moveG?x:y,after=col.slice(),eta=r.mode==='eta';
 const hs=p.groups,map=new Map(hs.map((h,i)=>[h.label,i])),goals=new Map(r.means);
 const sums=hs.map(h=>h.n?h.n*(h.mean-p.all.mean):0),target=hs.map(h=>goals.get(h.label)-p.all.mean);
 const part=(i,s)=>eta?s*s/hs[i].n/p.total:(s/hs[i].n-target[i])**2;
 let score=hs.reduce((z,h,i)=>z+(h.n?part(i,sums[i]):0),0);
 const loss=v=>eta?Math.abs(v-r.target):v;
 const rnd=randomSource((design.seed^1234567)>>>0),start=performance.now(),limit=Math.min(1000000,Math.max(60000,p.n*200));
 let tick=start,last=0,t=0;
 if(groupState(r,p)!=='目標達成')for(;t<limit&&t-last<30000&&loss(score)>1e-12;t++){
 if(!(t%1024)){
 if(performance.now()-start>2400)break;
 if(performance.now()-tick>15){$('corBody').textContent='探索中　'+t+' / '+limit;await new Promise(ok=>setTimeout(ok,0));if(job.cancelled)return;tick=performance.now()}
 }
 const i=p.rows[Math.floor(rnd()*p.n)],j=p.rows[Math.floor(rnd()*p.n)];
 const labels=moveG?after:x;
 const a=map.get(String(projection(g,labels[i]))),b=map.get(String(projection(g,labels[j])));
 if(a===b)continue;
 const values=moveG?y:after,delta=values[j]-values[i];
 const A=sums[a]+delta,B=sums[b]-delta;
 const next=score+(part(a,A)-part(a,sums[a]))+(part(b,B)-part(b,sums[b]));
 if(loss(next)<loss(score)){
 score=next;last=t;sums[a]=A;sums[b]=B;[after[i],after[j]]=[after[j],after[i]]
 }
 }
 const q=groupStats(moveG&&g.type==='nominal'?{...g,order:hs.map(h=>h.label)}:g,m,moveG?after:x,moveG?y:after);
 const actual=z=>eta?loss(z.r):z.groups.reduce((s,h)=>s+(h.n?(h.mean-goals.get(h.label))**2:0),0);
 if(q.reason||q.n!==p.n||actual(q)>actual(p)+1e-8||Math.abs(actual(q)-loss(score))>1e-7*(1+actual(q)))throw Error('再検証に失敗しました。値の範囲を確認してください。');
 return {q,after,t,ms:performance.now()-start}
}
async function startGroup(){
 const r=activeRelation(),[g,m]=r.variableIds.map(variableById),v=variableById(r.adjustVariableId),p=measurement(r),eta=r.mode==='eta';
 if(corJob||p.reason)return;
 if(locked(v)&&!confirm('固定変数「'+v.name+'」を並べ替えますか？適用すると固定値も更新します。'))return;
 const job={cancelled:false};corJob=job;corCandidate=null;
 $('corDialog').querySelector('h2').textContent='群間差の調整プレビュー';
 $('corBody').textContent='探索中…';$('corChoice').innerHTML='';$('corApply').hidden=true;$('corCancel').textContent='中断';$('corDialog').showModal();$('corDialog').scrollTop=0;
 try{
 for(const a of [g,m])editGuard(data.design.variables.find(z=>z.id===a.id));
 const result=await groupSearch(r,p,g,m,current(g),current(m),job);if(job.cancelled)return;
 const {q,after,t,ms}=result,goals=new Map(r.means),before=current(v),count=after.reduce((n,x,i)=>n+(x!==before[i]),0);
 const center=eta?0:p.all.mean+meanShift(r,p);
 const target=eta?r.target:p.groups.reduce((s,h)=>s+h.n*(goals.get(h.label)-center)**2,0)/p.total;
 const previous=new Map(p.groups.map(h=>[h.label,h]));
 $('corBody').innerHTML='<h3>'+esc(linkTitle(r))+'　'+groupState(r,q)+'</h3><p>'+count+' 行変更 ／ 有効 '+p.n+' ペア　'+t+' 回 ・ '+fmt(ms)+' ms</p>'+
 table([eta?'目標 η²':'平均差からの参考 η²','調整前 η²','調整後 η²','η²絶対誤差'],[[target,p.r,q.r,Math.abs(q.r-target)].map(fmt)])+
 table(['群','件数 前→後','調整前','目標','調整後','絶対誤差'],q.groups.map(h=>[h.label,previous.get(h.label).n+' → '+h.n,fmt(previous.get(h.label).mean),eta?'—':fmt(goals.get(h.label)),fmt(h.mean),eta?'—':fmt(Math.abs(h.mean-goals.get(h.label)))]))+
 '<p>有効ペアの全体平均 '+fmt(p.all.mean)+' → '+fmt(q.all.mean)+'　標準偏差 '+fmt(p.all.sd)+' → '+fmt(q.all.sd)+'。値の集合と欠損位置は維持されます。</p>'+
 '<div class="groupCharts"><div>調整前'+groupPlot(p,true)+'<p>'+welch(p)+'</p></div><div>調整後'+groupPlot(q,true)+'<p>'+welch(q)+'</p></div></div>'+groupPlot(p,false,q)+impactPreview(r,after);
 if(count){
 const j=data.design.variables.findIndex(z=>z.id===v.id);
 corCandidate=plan(j,after,'群間差調整（'+linkTitle(r)+'）',v.order);corCandidate.relationshipId=r.id;
 if(v.type==='nominal')corCandidate.groupOrder=p.groups.map(h=>h.label);
 $('corChoice').innerHTML=locked(v)?'現在値と固定値を更新します。':choice(v,'corFix').replaceAll('編集後','調整後').replace('編集結果','調整結果');
 $('corApply').hidden=false
 }
 }catch(e){$('corBody').textContent=e.message}finally{if(corJob===job){corJob=null;$('corCancel').textContent='キャンセル'}}
}
function studySample(){
 const d=blank();d.name='学生の学習状況';d.seed=12345;
 const [g,b,h,t,o]=d.variables=[variable('学年','nominal',{levels:[1,2,3,4].map(i=>({label:i+'年',weight:1}))}),variable('学習習慣','binary'),variable('学習時間','continuous',{mean:3,sd:1,min:0}),variable('テスト得点','continuous',{mean:70,sd:12,min:0,max:100}),variable('授業満足度','ordinal',{levels:Array.from({length:5},(_,i)=>level('ordinal',i))})];
 const cols=generate(d).columns;
 function demo(a,v,pattern,rel){
 const p=groupStats(a,v,cols[d.variables.indexOf(a)],cols[d.variables.indexOf(v)]),r=newGroup(a,v,p);
 const shift=p.groups.reduce((s,h,i)=>s+rel[i]*h.n/p.n,0);
 r.means=p.groups.map((h,i)=>[h.label,p.all.mean+rel[i]-shift]);r.pattern=pattern;r.special=r.means.at(-1)[0];r.target=p.groups.reduce((s,h,i)=>s+h.n*(rel[i]-shift)**2,0)/p.total;return r
 }
 d.relationships=[demo(g,t,'up',[0,3,6,9]),demo(b,h,'up',[0,.6]),demo(g,h,'high',[0,0,0,.6]),newLink(h.id,t.id,.5)];
 return d
}

function mixedNetwork(){
 const pairs=[];let unavailable=0,total=0;
 for(const g of design.variables.filter(groupVar))for(const m of design.variables.filter(canPair)){
 const variableIds=[g.id,m.id],type='group_difference',mode=observedMetric(g),{r,n}=groupMeasure({variableIds,type,mode});total++;
 if(!finite(r)){unavailable++;continue}
 pairs.push({variableIds,type,mode,r,n})
 }
 return {pairs:pairs.sort((a,b)=>Math.abs(b.r)-Math.abs(a.r)),total,unavailable}
}
function metricText(relation,measurement=relation){
 const symbol=isRank(relation)?'ρ':isCat(relation)?'V':isGroup(relation)?'η²':'r';
 return symbol+' = '+fmt(measurement.r)
}

