'use strict';
// プレビュー専用。探索開始時の列と採用候補を同じ軸で比較する。
const naturalColors=['#4267ac','#087c74'];
function naturalBins(values,lo,hi,count){
 const bins=Array(count).fill(0);
 for(const x of values)if(x!==null){
 const i=lo===hi?Math.floor(count/2):Math.floor((+x-lo)/(hi-lo)*count);
 bins[Math.max(0,Math.min(count-1,i))]++
 }
 return bins
}
function naturalProfile(v,col,bounds){
 const s=stats(v,col),counts=new Map();
 const fence=1.5*(s.q3-s.q1);
 let low=0,high=0,out=0,peak=0,mode;
 for(const x of col)if(x!==null){
 const y=+x;
 if(y===bounds[0])low++;
 if(y===bounds[1])high++;
 if(y<s.q1-fence||y>s.q3+fence)out++;
 const n=(counts.get(y)||0)+1;counts.set(y,n);
 if(n>peak){peak=n;mode=y}
 }
 const frequent=[...counts].filter(([,c])=>c>1).sort((a,b)=>b[1]-a[1]).slice(0,10).map(([x])=>x);
 return {...s,low,high,out,peak,mode,frequent}
}
function naturalBox(s,x,y,color){
 if(!s.n)return '';
 return `<path d="M${x(s.min)} ${y}H${x(s.max)} M${x(s.min)} ${y-4}v8 M${x(s.max)} ${y-4}v8" stroke="${color}"/>
 <rect x="${x(s.q1)}" y="${y-5}" width="${Math.max(1,x(s.q3)-x(s.q1))}" height="10" fill="white" stroke="${color}"/>
 <path d="M${x(s.median)} ${y-6}v12" stroke="${color}" stroke-width="3"/>`
}
function naturalAxis(lo,hi){
 return x=>lo===hi?240:32+416*((x-lo)/(hi-lo))
}
function naturalTicks(lo,hi,y){
 return (lo===hi?[.5]:[0,.25,.5,.75,1]).map(f=>`<text x="${32+416*f}" y="${y}" text-anchor="middle">${fmt(lo*(1-f)+hi*f)}</text>`).join('')
}
function naturalFrequencies(profiles,cols){
 const keys=new Set(profiles.flatMap(s=>s.frequent));
 if(!keys.size)return '<p>調整前後とも重複した値はありません。</p>';
 const counts=cols.map(col=>{
 const map=new Map();
 for(const x of col)if(x!==null&&keys.has(+x))map.set(+x,1+(map.get(+x)||0));
 return map
 });
 return '<details><summary>同じ値への集中 ・ 調整前後それぞれの重複件数上位10値</summary>'+table(['値','調整前','調整後'],[...keys].map(k=>[String(k),...counts.map((m,i)=>{
 const c=m.get(k)||0;return c+'件（'+pct(c/profiles[i].n)+'）'
 })]))+'</details>'
}
function naturalVariable(n){
 const cols=[n.orig,n.col],v=n.v;
 if(!quantitative(v)){
 const counts=cols.map(col=>{
 const m=new Map();let total=0;
 for(const x of col)if(x!==null){const k=catKey(v,x);m.set(k,(m.get(k)||0)+1);total++}
 return {m,total}
 });
 const keys=new Set(counts.flatMap(c=>[...c.m.keys()]));
 return '<h4>カテゴリー別の構成比</h4><div class="natLevels">'+[...keys].map(k=>'<b>'+esc(k)+'</b>'+counts.map(({m,total},i)=>{
 const c=m.get(k)||0,rate=c/total;
 return `<div><meter min="0" max="1" value="${rate}" style="accent-color:${naturalColors[i]}"></meter> ${c}件（${pct(rate)}）</div>`
 }).join('')).join('')+'</div>'
 }
 const s=stats(v,n.orig);
 if(!s.n)return '<p>有効な値がありません。</p>';
 const bounds=flexBounds(v).map((x,i)=>x??(i?s.max:s.min));
 const profiles=cols.map(col=>naturalProfile(v,col,bounds));
 const lo=Math.min(...profiles.map(a=>a.min)),hi=Math.max(...profiles.map(a=>a.max)),x=naturalAxis(lo,hi);
 const count=lo===hi?1:Math.min(24,Math.ceil(Math.sqrt(s.n)),v.type==='integer'?hi-lo+1:Infinity);
 const bins=cols.map(col=>naturalBins(col,lo,hi,count)),max=Math.max(...bins.flat()),width=416/count;
 const graph=bins.map((row,i)=>{
 const color=naturalColors[i];let sum=0,path='M32 182';
 const bars=row.map((c,j)=>{
 const h=102*c/max,left=32+j*width;
 sum+=c;path+='H'+(left+width)+'V'+(182-42*sum/profiles[i].n);
 return `<rect x="${left}" y="${114-h}" width="${width-.6}" height="${h}" fill="${color}" fill-opacity=".38" stroke="${color}" stroke-width=".6"><title>${i?'調整後':'調整前'}　${c}件</title></rect>`
 }).join('');
 return bars+`<path d="${path}" stroke="${color}" stroke-width="2" fill="none"/>`+naturalBox(profiles[i],x,215+18*i,color)
 }).join('');
 const rate=(a,k)=>a[k]+'件（'+pct(a[k]/a.n)+'）';
 const row=(name,f)=>[name,...profiles.map(f)];
 return `<div class="natPair"><div><h4>ヒストグラム・累積比率・箱ひげ図</h4>
 <svg viewBox="0 0 480 264" role="img" aria-label="調整前後の度数と累積比率、箱ひげ図">
 <path d="M32 12V114H448 M32 140V182H448" fill="none" stroke="#b6c4d1"/>
 <text x="28" y="16" text-anchor="end">${max}</text><text x="1" y="144">100%</text><text x="8" y="182">0%</text>
 ${graph}${naturalTicks(lo,hi,256)}</svg><small>箱は中央50%、中央線は中央値、ひげは最小～最大。累積比率は階級ごとの集計です。</small></div>`+
 table(['指標','調整前','調整後'],[
 row('有効 / 欠損',a=>a.n+' / '+a.missing),row('平均 / 標準偏差',a=>fmt(a.mean)+' / '+fmt(a.sd)),
 row('下限 '+fmt(bounds[0]),a=>rate(a,'low')),row('上限 '+fmt(bounds[1]),a=>rate(a,'high')),
 row('外れ値候補',a=>rate(a,'out')),row('最多の値',a=>a.peak>1?fmt(a.mode)+'（'+a.peak+'件）':'重複なし')
 ])+'</div><small>上下限は指定値、未指定なら調整前の最小・最大です。外れ値候補は各時点の第1・第3四分位数から四分位範囲の1.5倍を超えて外側にある値です。</small>'+naturalFrequencies(profiles,cols)
}
function naturalOverlap(a,b){
 const na=catSum(a),nb=catSum(b);
 if(!na||!nb)return null;
 return catSum(a.map((c,i)=>Math.min(c/na,b[i]/nb)))
}
function naturalGroupData(e){
 const sets=['orig','col'].map(key=>{
 const groups=new Map();
 e.a[key].forEach((v,i)=>{
 const y=e.b[key][i];if(v===null||y===null)return;
 const k=catKey(e.a.v,v);
 if(!groups.has(k))groups.set(k,[]);
 groups.get(k).push(+y)
 });
 return groups
 });
 const keys=new Set(sets.flatMap(m=>[...m.keys()]));
 const labels=[...new Set([...(e.a.labels||[]),...keys])].filter(k=>keys.has(k));
 if(!labels.length)return {};
 let lo=Infinity,hi=-Infinity;
 for(const m of sets)for(const values of m.values()){
 const range=limitsOf(values);lo=Math.min(lo,range.min);hi=Math.max(hi,range.max)
 }
 const x=naturalAxis(lo,hi),count=lo===hi?1:Math.min(24,Math.max(4,Math.ceil(Math.sqrt(e.p.n))),e.b.v.type==='integer'?hi-lo+1:Infinity);
 const bins=sets.map(m=>labels.map(k=>naturalBins(m.get(k)||[],lo,hi,count)));
 return {sets,labels,lo,hi,x,count,bins}
}
function naturalGroups(e){
 const {sets,labels,lo,hi,x,count,bins}=naturalGroupData(e);
 if(!bins)return '<p>有効ペアがありません。</p>';
 const goals=new Map(e.kind==='群別平均'?e.r.means:[]);
 const charts=labels.map((k,j)=>{
 const goal=goals.get(k);
 return '<div><b>'+esc(k)+(finite(goal)?'　目標平均 '+fmt(goal):'')+'</b><div class="natPair">'+sets.map((m,i)=>{
 const values=m.get(k)||[],s=stats(e.b.v,values),color=naturalColors[i];
 if(!s.n)return '<small>有効ペアなし</small>';
 const row=bins[i][j],peak=Math.max(...row);
 const points=row.map((c,h)=>[32+416*(h+.5)/count,22*c/peak]);
 const edge=sign=>points.map(([u,v])=>u+','+(28+sign*v));
 const dots=[];
 for(let t=0;t<Math.min(120,s.n);t++){
 const v=values[Math.floor(t*s.n/Math.min(120,s.n))];
 dots.push(`<circle cx="${x(v)}" cy="${28+((t*37)%23)-11}" r="2.2" opacity=".48" fill="${color}"/>`)
 }
 return `<div><small>${i?'調整後':'調整前'}　n = ${s.n}　平均 ${fmt(s.mean)}　SD ${fmt(s.sd)}</small>
 <svg viewBox="0 0 480 94" role="img" aria-label="群別の分布と個別値">
 <polygon points="32,28 ${edge(1).join(' ')} 448,28 ${edge(-1).reverse().join(' ')}" fill="${color}" opacity=".19"/>
 ${dots.join('')}${naturalBox(s,x,64,color)}${naturalTicks(lo,hi,88)}</svg></div>`
 }).join('')+'</div></div>'
 }).join('');
 const pairs=[];
 for(let j=0;j<labels.length;j++)for(let k=j+1;k<labels.length;k++){
 pairs.push([labels[j]+' × '+labels[k],...bins.map(rows=>{
 const ovl=naturalOverlap(rows[j],rows[k]);return ovl===null?'—':pct(ovl)
 })])
 }
 return '<h4>群別分布 ・ '+esc(e.b.v.name)+'</h4><div class="natGroups">'+charts+'</div><small>幅は各群の相対的な度数、点は各群最大120件、箱は中央50%です。</small>'+
 (pairs.length?'<h4>分布の重なり（OVL 推定値）</h4>'+table(['群の組み合わせ','調整前','調整後'],pairs)+'<small>共通の'+count+'階級で各群の相対度数の小さい方を合計。100%で同じ分布、0%で共通する階級なし。標本数や階級幅に左右されます。</small>':'')
}
function naturalRelation(e){
 const {p,q,r}=e;
 const goal=e.observed?e.kind+' ・ 未設定':e.goal?'目標表 ±'+tableTolerance(r)+'%':e.kind==='群別平均'?'群別平均 ±'+r.meanTolerance:e.kind+' '+r.target+' ±'+r.tolerance;
 const status=e.observed?'有効 '+q.n+' 件':e.problem||(!e.previousWeight?'対象外':flexState(e,q));
 const head='<div class="natStatus"><b>'+esc(goal)+'</b><span>調整前 '+esc(wholeValue(r,p))+' → 調整後 '+esc(wholeValue(r,q))+'</span><strong>'+esc(status)+'</strong></div>';
 if(e.a.issue||e.b.issue||!p.n||!q.n)return head+'<p>比較できる有効ペアがありません。</p>';
 if(isGroup(r))return head+naturalGroups(e);
 if(isCat(r))return head+(p.large||q.large||!p.t||!q.t?'':'<div class="natPair"><div>調整前 ・ 行比率'+catTable(p,'row')+'</div><div>調整後 ・ 行比率'+catTable(q,'row')+'</div></div>');
 if(!p.x||!q.x)return head;
 const axes=['x','y'].map(k=>{
 const a=limitsOf(p[k]),b=limitsOf(q[k]);
 return {min:Math.min(a.min,b.min),max:Math.max(a.max,b.max)}
 });
 return head+'<div class="natPair">'+[p,q].map((m,i)=>scatter((e.observed?'impactScatter':'natScatter')+i,m,e.a.v,e.b.v,i?'調整後':'調整前',axes,naturalColors[i])).join('')+'</div><small>共通の座標軸で表示。上と右は周辺分布、オレンジの線は回帰直線です。</small>'
}
function naturalPreview(w){
 const edges=w.edges.filter(e=>e.q),nodes=w.nodes.filter(n=>!n.issue&&!n.v.identifier&&n.orig&&n.col);
 if(!edges.length||!nodes.length)return '';
 const opts=(items,label)=>items.map((a,i)=>'<option value="'+i+'">'+esc(label(a))+'</option>').join('');
 return `<section class="natural"><h3>データの自然さ</h3>
 <div class="natLegend"><b>● 調整前</b><b>● 調整後</b><small>${w.generated?'今回生成した調整前の候補':'現在のデータ'}と適用予定の値を比較します。</small></div>
 <label>関係と達成状況<select id="natEdge">${opts(edges,e=>linkTitle(e.r)+' ・ '+(!e.previousWeight?'対象外':e.problem||flexState(e,e.q)))}</select></label>
 <div id="natRelation"></div>
 <label>変数の分布<select id="natNode">${opts(nodes,n=>n.v.name)}</select></label>
 <div id="natVariable"></div></section>`
}
function bindNaturalPreview(w){
 const edge=$('natEdge'),node=$('natNode');
 if(!edge||!node)return;
 const edges=w.edges.filter(e=>e.q),nodes=w.nodes.filter(n=>!n.issue&&!n.v.identifier&&n.orig&&n.col);
 node.onchange=()=>{$('natVariable').innerHTML=naturalVariable(nodes[+node.value])};
 edge.onchange=()=>{
 const e=edges[+edge.value];
 $('natRelation').innerHTML=naturalRelation(e);
 const i=nodes.indexOf(e.b);if(i>=0)node.value=i;
 node.onchange()
 };
 edge.onchange()
}
