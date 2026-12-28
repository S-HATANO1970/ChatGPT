'use strict';
// 全体調整の候補だけを参照する。描画用の並べ替えは行番号に限定。
function impactPreviewPanels(){
 return `<section class="natural" id="impactPanel"><h3>設定していない関係の変化</h3>
 <div id="impactSummary" role="status">比較対象を確認しています…</div>
 <div id="impactContent"></div></section>
 <section class="natural" id="recordPanel"><h3>レコード別の変更集中</h3>
 <div id="recordSummary"></div><div id="recordContent"></div></section>`
}
function impactPair(a,b){
 if(groupVar(b.v)&&canPair(a.v))[a,b]=[b,a];
 const type=groupVar(b.v)?'categorical_association':groupVar(a.v)?'group_difference':'pearson_correlation';
 const mode=ordinalPair(a.v,b.v)?$('ordinalPairMetric').value:isGroup({type})?observedMetric(a.v):undefined;
 const r={type,mode,variableIds:[a.v.id,b.v.id]};
 return {a,b,r,kind:wholeKind(r)}
}
function impactValues(e,detail=false){
 const {a,b,r}=e;
 const read=key=>{
 if(!detail&&e.kind==='r')return pairSummary(a[key],b[key]);
 return evaluatePair(r,{...a,col:a[key]},{...b,col:b[key]})
 };
 return [read('orig'),read('col')]
}
function impactEntry(e,p,q){
 const before=!p.reason&&finite(p.r)?p.r:null,after=!q.reason&&finite(q.r)?q.r:null;
 const delta=before===null||after===null?null:after-before;
 const strong=x=>x!==null&&meetsNetworkLevel({...e.r,r:x},networkLevels.strong);
 const reversed=before*after<0;
 const flag=before===null?'算出可能に':after===null?'算出不可に':!strong(before)&&strong(after)?'強い関係に':strong(before)&&!strong(after)?'強い関係を下回る':before*after<0?'符号反転':'';
 return {...e,before,after,delta,flag,reversed,n:q.n??0}
}
async function wholeImpacts(w){
 const root=$('impactContent'),summary=$('impactSummary');
 const changed=new Set(w.result.plans.map(p=>p.j));
 const nodes=w.nodes.filter(n=>!n.issue&&analyzable(n.v)&&n.col&&n.orig);
 const excluded=new Set(w.edges.map(e=>JSON.stringify(e.r.variableIds.slice().sort())));
 const list=[];let tick=performance.now(),checked=0,missing=0;
 if(changed.size)for(let i=0;i<nodes.length;i++)for(let j=0;j<i;j++){
 const a=nodes[j],b=nodes[i];
 if(!changed.has(a.j)&&!changed.has(b.j)||excluded.has(JSON.stringify([a.v.id,b.v.id].sort())))continue;
 if(performance.now()-tick>18){
 summary.textContent=checked+' 組を比較しました…';
 await new Promise(resolve=>setTimeout(resolve,0));
 if(!root.isConnected||whole!==w)return;
 tick=performance.now()
 }
 const e=impactPair(a,b),[p,q]=impactValues(e),item=impactEntry(e,p,q);
 checked++;
 if(item.before===null&&item.after===null){missing++;continue}
 if(item.delta===null||Math.abs(item.delta)>1e-10)list.push(item)
 }
 list.sort((a,b)=>(Math.abs(b.delta)||0)-(Math.abs(a.delta)||0));
 const strong=list.filter(e=>e.flag==='強い関係に').length;
 summary.textContent=checked?'変更列を含む未設定の関係 '+checked+' 組のうち、変化 '+list.length+' 組、新たに強い関係 '+strong+' 組、前後とも算出不可 '+missing+' 組。':'変更列を含む未設定の関係はありません。';
 dashboardValue('diagImpact',strong+' 組',strong>0);
 if(!list.length)return;
 root.innerHTML=`<small>強い関係の基準　${levelLimits(networkLevels.strong)}。変化量は調整後 − 調整前。指標によって尺度が異なります。</small>
 <div class="impactTools"><label>表示<select id="impactMode"><option value="delta">変化量</option><option value="before">調整前</option><option value="after">調整後</option></select></label>
 <label>絞り込み<select id="impactFilter"><option value="">すべて</option><option>強い関係に</option><option>符号反転</option>${[...new Set(list.map(e=>e.kind))].map(k=>'<option>'+k+'</option>').join('')}</select></label></div>
 <div class="impactSplit"><div id="impactGraph"></div><div id="impactList"></div></div>
 <details id="impactDetail"><summary>選択した関係を詳しく比較</summary><div id="impactCharts"></div></details>`;
 let rows;
 function select(i){
 const e=rows[i],[p,q]=impactValues(e,true);
 $('impactDetail').hidden=false;$('impactDetail').open=true;
 $('impactCharts').innerHTML='<h4>'+esc(linkTitle(e.r))+'</h4>'+naturalRelation({...e,p,q,observed:true});
 $('impactDetail').scrollIntoView({block:'nearest'})
 }
 root.addEventListener('click',event=>{
 const el=event.target.closest('[data-impact]');
 if(el)select(+el.dataset.impact)
 });
 function draw(){
 const mode=$('impactMode').value,filter=$('impactFilter').value;
 rows=list.filter(e=>!filter||e.flag===filter||filter==='符号反転'&&e.reversed||e.kind===filter).sort((a,b)=>Math.abs(b[mode])-Math.abs(a[mode]));
 $('impactDetail').hidden=true;$('impactDetail').open=false;
 $('impactGraph').innerHTML=impactGraph(rows,w,mode);
 const number=x=>x===null?'—':x&&Math.abs(x)<.00005?x.toExponential(1):String(+x.toFixed(4));
 $('impactList').innerHTML=rows.length?paged(rows,(part,start)=>'<div class="scroll"><table><thead><tr><th>未設定の関係</th><th>指標</th><th>前</th><th>後</th><th>変化量</th><th>有効数</th></tr></thead><tbody>'+part.map((e,i)=>`<tr><td><button class="soft" data-impact="${start+i}">${esc(linkTitle(e.r))}</button><small>${e.flag}</small></td><td>${e.kind}</td><td>${number(e.before)}</td><td>${number(e.after)}</td><td>${e.delta>0?'+':''}${number(e.delta)}</td><td>${e.n}</td></tr>`).join('')+'</tbody></table></div>',30):'該当する関係はありません。'
 }
 $('impactMode').onchange=$('impactFilter').onchange=draw;draw()
}
function impactGraph(rows,w,mode){
 if(!rows.length)return '';
 const top=rows.slice(0,8),nodes=[...new Set(top.flatMap(e=>[e.a,e.b]))];
 const points=new Map(nodes.map((n,i)=>{
 const angle=2*Math.PI*i/nodes.length;
 return [n,[213+138*Math.cos(angle),158+125*Math.sin(angle)]]
 }));
 function line(e,i){
 const [x,y]=points.get(e.a),[u,v]=points.get(e.b),observed=i>=0;
 const value=e[mode],large=observed&&Math.abs(e.delta)>=(e.kind==='η²' ? .03 : .1);
 const color=observed?large?'#c45c07':'#3875b8':flexState(e,e.q)==='目標達成'?'#087c74':'#b53747';
 return `<line x1="${x}" y1="${y}" x2="${u}" y2="${v}" stroke="${color}" stroke-width="${observed?2+4*Math.abs(value):1.6}" ${observed?'stroke-dasharray="6 4" data-impact="'+i+'"':''}><title>${esc(linkTitle(e.r))}　${observed?e.kind+' '+fmt(value):'設定済み'}</title></line>`
 }
 return `<svg viewBox="0 0 426 316" role="img" aria-label="未設定の関係と設定済みの関係">${w.edges.filter(e=>e.q&&e.previousWeight&&points.has(e.a)&&points.has(e.b)).map(e=>line(e,-1)).join('')}${top.map(line).join('')}
 ${nodes.map(n=>{
 const [x,y]=points.get(n),name=n.v.name;
 return `<g><title>${esc(name)}</title><rect x="${x-49}" y="${y-11}" width="98" height="22" rx="6" fill="white" stroke="#b8cddd"/><text x="${x}" y="${y+4}" text-anchor="middle" font-size="11">${esc(name.length>8?name.slice(0,7)+'…':name)}</text></g>`
 }).join('')}</svg>
 <small>選択した値の絶対値が大きい順に最大8組。破線は未設定、橙は変化幅が0.10以上（η²は0.03以上）。実線は設定済みで緑が達成、赤が未達。関係名を押すと詳細を表示します。</small>`
}
const impactSD=z=>z>0&&z<.005?'0.005未満':fmt(z);
function recordChange(n,i){
 const a=projection(n.v,n.orig[i]),b=projection(n.v,n.col[i]);
 if(a===b)return null;
 if(!quantitative(n.v))return {level:'cat',label:'カテゴリー変更'};
 const amount=Math.abs(b-a);
 if(amount<=8*Number.EPSILON*Math.max(Math.abs(a),Math.abs(b)))return null;
 if(!n.sd)return {level:'flat',label:'調整前の標準偏差が0または算出不可'};
 const z=amount/n.sd;
 return {level:z<.5?'small':z<1?'mid':'large',label:impactSD(z)+' SD',z}
}
function recordChanges(w){
 const size=w.source.design.size;
 const counts=new Uint32Array(size),peaks=new Float64Array(size);
 const plans=new Set(w.result.plans.map(p=>p.j));
 const columns=w.nodes.filter(n=>plans.has(n.j)).map(n=>{
 let sd=0;
 if(quantitative(n.v)){
 let k=0,mean=0,sum=0;
 for(const x of n.orig)if(x!==null){
 const d=+x-mean;mean+=d/++k;sum+=d*(+x-mean)
 }
 if(k>1)sd=Math.sqrt(sum/(k-1))
 }
 return {...n,sd}
 });
 let total=0,affected=0,max=0;
 for(const n of columns)for(let i=0;i<size;i++){
 const c=recordChange(n,i);if(!c)continue;
 if(!counts[i])affected++;
 total++;max=Math.max(max,++counts[i]);
 peaks[i]=Math.max(peaks[i],c.z||0)
 }
 const distribution=new Uint32Array(max+1);
 for(const count of counts)distribution[count]++;
 const top=Math.ceil(size*.1);
 let remaining=top,share=0;
 for(let k=max;k>0&&remaining;k--){
 const take=Math.min(remaining,distribution[k]);
 share+=k*take;remaining-=take
 }
 return {size,counts,peaks,columns,total,affected,max,distribution,top,share}
}
function showRecordChanges(w){
 const summary=$('recordSummary'),root=$('recordContent');
 if(!w.result.plans.length){summary.textContent='調整で値が変わったレコードはありません。';return}
 const {size,counts,peaks,columns,total,affected,max,distribution,top,share}=recordChanges(w);
 if(!total){summary.textContent='値の変更はありません。';return}
 const id=w.nodes.find(n=>n.v.identifier&&!n.issue&&n.orig);
 const name=i=>(i+1)+'行目'+(id&&id.orig[i]!==null?' ・ '+id.orig[i]:'');
 dashboardValue('diagRecords',pct(share/total),false);
 summary.innerHTML=`<div class="jointMetrics"><div>変更あり ${affected} / ${size} 行</div><div>変更セル ${total} 件</div><div>最多 ${max} 列 / 行</div><div>上位10%（${top}行）の変更シェア ${pct(share/total)}</div></div>
 <small>行番号は調整前の候補データの順です。変更シェアは変更列数の多い上位の行が、全変更セルに占める割合です。</small>`;
 root.innerHTML=`<div class="impactTools"><label>並び順<select id="recordOrder"><option value="count">変更列数の多い順</option><option value="peak">最大変化量の大きい順</option><option value="row">行番号順</option></select></label>
 <label>表示対象<select id="recordFilter"><option value="1">変更あり</option><option value="0">全レコード</option>${Array.from(distribution,(n,k)=>n?'<option value="eq'+k+'">'+k+'列変更（'+n+'行）</option>':'').join('')}</select></label></div>
 <div class="heatLegend"><span>変更なし</span><span class="small">0.5 SD 未満</span><span class="mid">0.5～1 SD 未満</span><span class="large">1 SD 以上</span><span class="cat">カテゴリー変更</span><span class="flat">標準化不可</span></div>
 <small>変化量は差の絶対値を各列の調整前の標本標準偏差で割った値です。変更対象列のみ表示します。行を選ぶと変更前後の値を確認できます。</small>
 <div id="recordGrid"></div><div id="recordDetail"></div>`;
 function detail(i){
 const rows=[];
 for(const n of columns){
 const c=recordChange(n,i);
 if(c)rows.push([n.v.name,String(n.orig[i]),String(n.col[i]),c.label])
 }
 $('recordDetail').innerHTML='<h4>'+esc(name(i))+' の変更 ・ '+rows.length+'列</h4>'+(rows.length?table(['変数','調整前','調整後','変化量'],rows):'<small>変更なし</small>');
 for(const tr of root.querySelectorAll('tr[data-record]'))tr.classList.toggle('chosenRecord',+tr.dataset.record===i)
 }
 function draw(){
 const filter=$('recordFilter').value,order=$('recordOrder').value;
 const rows=[];
 for(let i=0;i<size;i++)if(filter==='0'||(filter==='1'?counts[i]>0:counts[i]===+filter.slice(2)))rows.push(i);
 if(order!=='row')rows.sort((a,b)=>order==='peak'?peaks[b]-peaks[a]||counts[b]-counts[a]:counts[b]-counts[a]||peaks[b]-peaks[a]);
 $('recordGrid').innerHTML=paged(rows,part=>'<div class="scroll"><table class="recordHeat"><thead><tr><th>レコード</th><th>変更列数</th><th>最大変化量</th>'+columns.map(n=>'<th>'+esc(n.v.name)+'</th>').join('')+'</tr></thead><tbody>'+part.map(i=>{
 const cells=columns.map(n=>{
 const c=recordChange(n,i);
 return c?`<td class="${c.level}" title="${esc(n.v.name+'　'+n.orig[i]+' → '+n.col[i]+'　'+c.label)}">${c.z===undefined?c.level==='cat'?'変更':'※':impactSD(c.z)}</td>`:'<td>—</td>'
 }).join('');
 return `<tr data-record="${i}"><th><button class="soft">${esc(name(i))}</button></th><td>${counts[i]}</td><td>${peaks[i]?impactSD(peaks[i])+' SD':'—'}</td>${cells}</tr>`
 }).join('')+'</tbody></table></div>',Math.max(1,Math.min(25,Math.floor(2500/columns.length))));
 detail(rows[0])
 }
 $('recordGrid').onclick=event=>{
 const row=event.target.closest('tr[data-record]');
 if(row)detail(+row.dataset.record);
 else if(event.target.dataset.page){
 const first=root.querySelector('tr[data-record]');if(first)detail(+first.dataset.record)
 }
 };
 $('recordOrder').onchange=$('recordFilter').onchange=draw;draw()
}
