'use strict';
// DataCraft の閲覧用グラフ、群別統計、クロス集計だけをローカルに閉じ込める。
window.StructureDetails=(root,a,b,esc,measurement,prefix='')=>{
const finite=Number.isFinite,catSum=a=>a.reduce((s,x)=>s+x,0);
function table(header,rows){
 const row=(data,tag)=>'<tr>'+data.map(v=>'<'+tag+'>'+esc(v)+'</'+tag+'>').join('')+'</tr>';
 return '<div class="scroll"><table><thead>'+row(header,'th')+'</thead><tbody>'+rows.map(r=>row(r,'td')).join('')+'</tbody></table></div>';
}
const {stats}=StructureMetrics;
const fmt=x=>finite(x)?Number(x.toPrecision(6)).toString():'—',pct=x=>finite(x)?fmt(x*100)+'%':'—';
const rText=fmt;
function limitsOf(a){
 let min=Infinity,max=-Infinity;
 for(const x of a){min=Math.min(min,x);max=Math.max(max,x)}
 return {min,max}
}
function ordinalBubbles(a,b){
 // One mark per observed pair. Allocate space by ordered level, not frequency.
 const counts=new Map(),ys=new Set();
 let peak=0;
 a.values.forEach((x,i)=>{
   const y=b.values[i];
   if(x===null||y===null)return;
   if(!counts.has(x))counts.set(x,new Map());
   const row=counts.get(x),n=(row.get(y)||0)+1;
   row.set(y,n);ys.add(y);peak=Math.max(peak,n);
 });
 const xs=Array.from(counts.keys()).sort((u,v)=>u-v);
 const levels=Array.from(ys).sort((u,v)=>u-v);
 const dx=360/xs.length,dy=280/levels.length;
 const tx=i=>64+(i+.5)*dx,ty=i=>310-(i+.5)*dy;
 const yIndex=new Map(levels.map((v,i)=>[v,i]));
 const maxRadius=Math.min(35,.43*dx,.43*dy);
 const ticks=(items,limit,draw)=>items.map((v,i)=>
   i%Math.ceil(items.length/limit)===0?draw(v,i):'').join('');
 const axes=ticks(xs,9,(v,i)=>`<path stroke="#dce5ed" d="M${tx(i)} 30V310"/><text x="${tx(i)}" y="330">${esc(v)}</text>`)+
   ticks(levels,12,(v,i)=>`<path stroke="#dce5ed" d="M64 ${ty(i)}H424"/><text text-anchor="end" x="56" y="${ty(i)+5}">${esc(v)}</text>`);
 const marks=[];
 xs.forEach((x,i)=>{
   for(const [y,n] of counts.get(x)){
     const radius=maxRadius*Math.sqrt(n/peak);
     const label=esc(a.name+' = '+x+'、'+b.name+' = '+y+'：'+n+'件');
     marks.push(`<g transform="translate(${tx(i)} ${ty(yIndex.get(y))})"><title>${label}</title>
       <circle r="${radius}" fill="#0b8277" fill-opacity=".88"/>
       ${radius>=5+4*String(n).length?'<text y="5" font-weight="bold" fill="white" pointer-events="none">'+n+'</text>':''}</g>`);
   }
 });
 return `<figure class="scatter"><figcaption>度数バブルチャート</figcaption>
   <small>縦軸　${esc(b.name)}</small>
   <svg width="100%" viewBox="0 20 448 322" role="img" aria-label="${esc(a.name+'と'+b.name+'の度数バブルチャート')}" text-anchor="middle" font-size="15" fill="#485c76">
     <rect x="64" y="30" width="360" height="280" fill="#f5f8fb"/>
     ${axes}${marks.join('')}
   </svg>
   <div style="text-align:center">横軸　${esc(a.name)}</div>
   <small>軸は元の水準を昇順に表示します。円の面積は度数に比例します。最大 ${peak} 件。円にマウスを合わせると件数を確認できます。</small></figure>`;
}
function scatter(id,p,a,b,title){
 if(p.reason)return '<p>'+esc(p.reason)+'</p>';
 queueMicrotask(()=>{
 const c=root.querySelector("canvas");if(!c)return;
 const ctx=c.getContext('2d'),W=448,H=280;
 ctx.scale(2,2);
 const X=limitsOf(p.x),Y=limitsOf(p.y);
 const tx=x=>67+350*(x-X.min)/(X.max-X.min),ty=y=>235-207*(y-Y.min)/(Y.max-Y.min);
 ctx.font='12px Segoe UI, sans-serif';ctx.fillStyle='#485c76';ctx.strokeStyle='#dde6ef';ctx.textAlign='center';
 for(let i=0;i<=4;i++){
 const x=67+i*87.5,y=235-i*51.75;
 ctx.beginPath();ctx.moveTo(x,28);ctx.lineTo(x,235);ctx.moveTo(67,y);ctx.lineTo(417,y);ctx.stroke();
 ctx.fillText(fmt(X.min+(X.max-X.min)*i/4),x,252,78);
 ctx.fillText(fmt(Y.min+(Y.max-Y.min)*i/4),32,y+4,59)
 }
 ctx.font='bold 13px Segoe UI, sans-serif';ctx.fillText('横軸　'+a.name,235,H-6,365);ctx.fillText('縦軸　'+b.name,235,15,365);
 ctx.save();ctx.beginPath();ctx.rect(63,24,358,215);ctx.clip();
 ctx.fillStyle='#0b827782';
 for(let i=0;i<p.n;i++){
 ctx.beginPath();ctx.arc(tx(p.x[i]),ty(p.y[i]),p.n>2000?1.7:3,0,2*Math.PI);ctx.fill()
 }
 if(p.kind==='ρ'){ctx.restore();return;}
 const predict=x=>(p.Y.center+p.r*(x/p.X.scale-p.X.center)*p.Y.norm/p.X.norm)*p.Y.scale;
 ctx.beginPath();ctx.moveTo(tx(X.min),ty(predict(X.min)));ctx.lineTo(tx(X.max),ty(predict(X.max)));ctx.strokeStyle='#b45c28';ctx.lineWidth=1.6;ctx.stroke();ctx.restore()
 });
 return '<figure class="scatter"><figcaption>'+esc(title)+'　'+p.kind+' = '+rText(p.r)+'</figcaption><canvas id="'+id+'" width="896" height="560" aria-label="'+esc(a.name+'と'+b.name+'の散布図')+'"></canvas></figure>'
}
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

function groupPlot(p,box=false){
 const groups=p.groups,range=[];
 for(const h of groups){
 if(!h.n)continue;
 range.push(h.min,h.max,h.mean-(h.sd||0),h.mean+(h.sd||0))
 }

 if(!range.length)return '';
 const lo=range.reduce((a,b)=>Math.min(a,b)),hi=range.reduce((a,b)=>Math.max(a,b));
 const X=v=>30+260*((v-lo)/(hi-lo||1));
 return '<div class="groupPlot"><b>'+ (box?'箱ひげ図（最小・Q1・中央値・Q3・最大）':'平均値 ± 標本標準偏差')+'</b><div class="row"><small>'+fmt(lo)+'</small><span class="grow"></span><small>'+fmt(hi)+'</small></div>'+groups.map((h,i)=>{
 const dot=(v,c,y)=>finite(v)?'<circle cx="'+X(v)+'" cy="'+y+'" r="5" fill="'+c+'"/>':'';
 const line=(a,b)=>'<path stroke="#275d90" stroke-width="2" d="M'+X(a)+' 6v12m0 -6H'+X(b)+'v6m0 -6v-6"/>';
 const shape=!h.n?'':box?line(h.min,h.max)+'<rect x="'+X(h.q1)+'" y="4" width="'+(X(h.q3)-X(h.q1))+'" height="16" fill="#cde6ff" stroke="#275d90"/><path stroke="#173760" stroke-width="3" d="M'+X(h.median)+' 3v18"/>':(finite(h.sd)?line(h.mean-h.sd,h.mean+h.sd):'')+dot(h.mean,'#1764bd',12);
 return '<div>'+esc(h.label)+'<svg viewBox="0 0 320 24" width="100%">'+shape+'</svg></div>'
 }).join('')+'</div>'
}
function groupDetail(p){
 const row=h=>[h.label,h.n,...['mean','median','sd','variance','min','max','q1','q3'].map(k=>fmt(h[k]))];
 return '<p><b>η² = '+fmt(p.r)+'</b>　有効ペア '+(p.n??'—')+'</p>'+esc(p.reason||'')+(p.all?'<small>η² は全変動に占める群間変動の割合です。因果関係は示しません。</small>'+table(['群','件数','平均','中央値','標準偏差','分散','最小','最大','Q1','Q3'],[...p.groups.map(row),row({...p.all,label:'全体'})])+'<small>— は算出不可。標本標準偏差と不偏分散には2件以上必要です。</small><p>'+welch(p)+'</p><div class="groupCharts">'+groupPlot(p,true)+groupPlot(p)+'</div>':'')
}
// 正則化上側不完全ガンマ。小さい x は級数、大きい x は連分数。
function chiTail(df,chi){
 const a=df/2,x=chi/2;
 if(!x)return 1;
 const scale=Math.exp(a*Math.log(x)-x-logG(a));
 if(x<a+1){
 let t=1/a,s=t;
 for(let k=1;k<=10000;k++){t*=x/(a+k);s+=t;if(t<s*1e-15)return Math.max(0,1-scale*s)}
 }else{
 let b=x+1-a,c=1e280,d=1/b,h=d;
 for(let k=1;k<=10000;k++){
 const u=k*(a-k);b+=2;d=1/((b+u*d)||1e-280);c=(b+u/c)||1e-280;
 const f=c*d;h*=f;if(Math.abs(f-1)<1e-14)return Math.min(1,h*scale)
 }
 }
 return null
}
const catP=p=>!finite(p.prob)?'算出不可':p.prob<1e-12?'＜ 10⁻¹²':'= '+fmt(p.prob);
function catStats(A,B,t){
 const R=t.map(catSum),C=B.map((_,j)=>catSum(t.map(row=>row[j]))),n=catSum(R);
 const I=R.flatMap((x,i)=>x?[i]:[]),J=C.flatMap((x,j)=>x?[j]:[]);
 const df=(I.length-1)*(J.length-1),den=n*Math.min(I.length-1,J.length-1);
 const p={A,B,t,R,C,n,I,J,df,den};
 if(!n||I.length<2||J.length<2)return {...p,reason:n?'両軸に有効なカテゴリーが2つ以上必要です。':'有効ペアがありません。'};
 let chi=0,min=Infinity,low=0;
 for(const i of I)for(const j of J){
 const e=R[i]*C[j]/n;chi+=(t[i][j]-e)**2/e;min=Math.min(min,e);if(e<5)low++
 }
 return {...p,chi,min,low,prob:chiTail(df,chi),r:Math.min(1,Math.sqrt(chi/den))}
}
function catInfo(p){
 if(p.reason)return '<p class="warn">'+esc(p.reason)+'　有効 '+(p.n??'—')+' ペア</p>';
 return '<p><b>Cramérの V = '+fmt(p.r)+'</b>　有効 '+p.n+' ペア<br>Pearson χ² = '+fmt(p.chi)+'（補正なし）　df = '+p.df+'　p '+catP(p)+'</p><small>最小期待度数 '+fmt(p.min)+' ／ 5未満 '+p.low+' セル（'+pct(p.low/(p.I.length*p.J.length))+'） ／ 1未満 '+(p.min<1?'あり':'なし')+'</small>'+(p.low?'<p class="warn">期待度数が小さいため、近似 p 値の解釈には注意してください。</p>':'')
}
function catValue(p,i,j,mode){
 const o=p.t[i][j],a=p.R[i],b=p.C[j],e=a*b/p.n;
 if(mode==='row')return o/a;
 if(mode==='col')return o/b;
 if(mode==='all')return o/p.n;
 if(mode==='expected')return e;
 if(mode==='resid')return (o-e)/Math.sqrt(e*(1-a/p.n)*(1-b/p.n));
 return o
}
function catTable(p,mode='count'){
 const ratio=['row','col','all'].includes(mode);
 let peak=1;
 if(mode==='count')for(const row of p.t)for(const x of row)peak=Math.max(peak,x);
 return '<div class="scroll catGrid"><table><thead><tr><th>行 ＼ 列</th>'+p.B.map(k=>'<th>'+esc(k)+'</th>').join('')+'<th>件数</th></tr></thead><tbody>'+p.A.map((label,i)=>'<tr><th>'+esc(label)+'</th>'+p.B.map((_,j)=>{
 const x=catValue(p,i,j,mode);
 if(!finite(x))return '<td>算出不可</td>';
 const opacity=Math.min(.57,Math.abs(x)/(ratio?1:mode==='resid'?3:mode==='expected'?p.n:peak)*.57);
 return '<td style="background:rgba('+(x<0?'234,98,55':'119,82,212')+','+opacity+')">'+(ratio?pct(x):fmt(x))+'</td>'
 }).join('')+'<th>'+p.R[i]+'</th></tr>').join('')+'<tr><th>件数</th>'+[...p.C,p.n].map(x=>'<th>'+x+'</th>').join('')+'</tr></tbody></table></div>'
}
function catBars(p){
 const color=j=>'hsl('+(261+j*137.5)%360+' 55% 54%)';
 return '<div class="catBars"><b>行ごとの構成比（100%）</b><div>'+p.B.map((b,j)=>'<span style="color:'+color(j)+'">■ '+esc(b)+'</span> ').join('')+'</div>'+p.A.map((a,i)=>'<div>'+esc(a)+'<div style="display:flex;height:18px;background:#eee">'+p.t[i].map((v,j)=>v?'<span title="'+esc(p.B[j])+' '+pct(v/p.R[i])+'" style="width:'+100*v/p.R[i]+'%;background:'+color(j)+'"></span>':'').join('')+'</div></div>').join('')+'</div>'
}
function catDetail(p){
 return catInfo(p)+(p.large||p.missing?'':'<label>クロス集計・ヒートマップ<select id="'+prefix+'catDisplay"><option value="count">観測度数</option><option value="row">行パーセント</option><option value="col">列パーセント</option><option value="all">全体パーセント</option><option value="expected">期待度数</option><option value="resid">調整済み標準化残差</option></select></label><div id="'+prefix+'catHeat">'+catTable(p)+'</div><small>残差は紫が期待より多く、橙が少ない組み合わせです。</small>'+catBars(p))
}
const p=measurement??StructureMetrics.measure(a,b);
p.r=p.value;
let content;
if(p.kind==='r'){
 content='<p>Pearsonの積率相関係数　<b>r = '+fmt(p.r)+'</b></p><p>有効ペア数 '+p.n+'　決定係数 r² = '+fmt(p.r**2)+'</p>'+scatter(prefix+'structurePlot',p,a,b,'散布図と回帰直線');
}else if(p.kind==='ρ'){
 content='<p>Spearmanの順位相関係数　<b>ρ = '+fmt(p.r)+'</b></p><p>有効ペア数 '+p.n+'</p><small>両方の値がある行だけで順位を付け、同じ値には平均順位を使います。</small>'+
   (a.type==='ordinal'&&b.type==='ordinal'?ordinalBubbles(a,b):
     scatter(prefix+'structurePlot',p,{name:a.name+'の順位'},{name:b.name+'の順位'},'順位の散布図'));
}else if(p.kind==='η²'){
 const groups=Array.from(p.groups,([label,values])=>({label,...stats(values)}));
 if(a.type==='ordinal')groups.sort((u,v)=>u.label-v.label);
 content=groupDetail({...p,groups,all:stats(Array.from(p.groups.values()).flat())});
}else{
 const cross=catStats(p.rows,p.cols,p.cells);
 content=catDetail(cross);
 root.onchange=e=>{
   if(e.target.id===prefix+'catDisplay')root.querySelector('#'+prefix+'catHeat').innerHTML=catTable(cross,e.target.value);
 };
}
root.innerHTML='<h3>'+esc(a.name)+' × '+esc(b.name)+'</h3>'+content+'<p class="note">観測された関連は因果関係を示すものではありません。</p>';
root.scrollTop=0;
};
