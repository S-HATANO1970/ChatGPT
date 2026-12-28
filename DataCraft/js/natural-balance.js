'use strict';
// 自然さは調整前からの変化で評価する。値域や各列の変更許可は緩めない。
function balanceText(value){
 return '関係の達成度 '+(100-value)+'　：　自然さ '+value
}
function balanceControl(w){
 return `<section class="balanceControl"><label for="naturalWeight">候補選びの優先度</label>
 <output id="balanceText" for="naturalWeight">${balanceText(w.naturalWeight)}</output>
 <input type="range" id="naturalWeight" min="0" max="100" step="1" value="${w.naturalWeight}" oninput="whole.naturalWeight=+this.value;$('balanceText').textContent=balanceText(whole.naturalWeight)">
 <div><span>関係の達成度を優先</span><span>自然さを優先</span></div>
 <small>左端は従来の探索です。右に動かすほど、調整前の分布や個々の値を保つ候補を優先します。目標の許容範囲を外れる場合があります。変更許可と適用条件は維持します。</small></section>`
}
function naturalReference(n){
 const numeric=quantitative(n.v),s=numeric?stats(n.v,n.orig):null;
 const bounds=numeric?flexBounds(n.v).map((x,i)=>x??(i?s.max:s.min)):[];
 const scale=s?.sd||1,span=s?.max-s?.min;
 const key=numeric?x=>span?(+x<s.min?-1:+x>s.max?16:Math.min(15,Math.floor(16*((+x-s.min)/span)))):Math.sign(+x-s.min):x=>catKey(n.v,x);
 const freq=new Map();
 let valid=0,ends=0;
 for(const x of n.orig)if(x!==null){
 valid++;const k=key(x);freq.set(k,(freq.get(k)||0)+1);
 if(bounds.includes(+x))ends++
 }
 return {numeric,s,bounds,scale,key,freq,valid,ends}
}
function naturalDistance(n,ref){
 const {numeric,s,bounds,scale,key,freq,valid,ends}=ref;
 if(!valid)return {distance:0,tv:0,edge:0};
 const counts=new Map();
 let shift=0,bound=0,out=0,sum=0,mean=0,k=0;
 const fence=numeric?1.5*(s.q3-s.q1):0;
 for(let i=0;i<n.col.length;i++){
 const x=n.col[i],old=n.orig[i];if(x===null)continue;
 const group=key(x);counts.set(group,(counts.get(group)||0)+1);
 if(!numeric){shift+=group!==key(old)?1:0;continue}
 const d=+x-mean;mean+=d/++k;sum+=d*(+x-mean);
 shift+=Math.min(1,Math.abs(x-old)/scale);
 if(bounds.includes(+x))bound++;
 const outside=y=>y<s.q1-fence||y>s.q3+fence;
 if(outside(+x)&&!outside(+old))out++
 }
 let common=0;
 for(const [group,c] of counts)common+=Math.min(c,freq.get(group)||0);
 const tv=1-common/valid,edge=Math.max(0,bound-ends)/valid;
 const sd=k>1?Math.sqrt(Math.max(0,sum/(k-1))):0;
 const spread=numeric?Math.min(1,Math.abs(sd-(s.sd||0))/scale):0;
 const distance=numeric?(3*tv+2*shift/valid+2*edge+out/valid+2*spread)/10:(tv+shift/valid)/2;
 return {distance,tv,edge}
}
// 並べ替えのみの場合、欠損パターンの同じ行の間で元の値を戻す。
function softenedColumn(n,fraction,rnd){
 const col=n.col.slice();
 if(n.access===1){
 for(const ids of n.buckets){
 const pool=new Map();
 for(const i of ids){
 if(!pool.has(col[i]))pool.set(col[i],[]);
 pool.get(col[i]).push(i)
 }
 for(const i of ids){
 if(col[i]===n.orig[i]||rnd()>=fraction)continue;
 const want=n.orig[i],available=pool.get(want);
 while(available?.length){
 const j=available.pop();
 if(col[j]!==want||col[j]===n.orig[j])continue;
 pool.get(col[i]).push(j);col[j]=col[i];col[i]=want;break
 }
 }
 }
 return col
 }
 for(let i=0;i<col.length;i++){
 if(col[i]===null||col[i]===n.orig[i])continue;
 if(quantitative(n.v))col[i]=numericProposal(n,(1-fraction)*col[i]+fraction*n.orig[i]);
 else if(rnd()<fraction)col[i]=n.orig[i]
 }
 return projectAdjustment(n,col)?col:null
}
function preferenceLoss(e,p){
 if(!p.n||p.reason&&!e.goal)return 1;
 const achieved=flexState(e,p)==='目標達成';
 if(achieved)return 0;
 const loss=wholeLoss(e,p);
 if(!finite(loss))return 1;
 return .25+.75*(e.goal?Math.min(1,loss/p.n):loss/(1+loss))
}
async function refineNatural(w,z,job,show){
 const nodes=z.plans.map(p=>w.nodes.find(n=>n.j===p.j));
 const edges=w.edges.filter(e=>e.previousWeight&&!e.problem);
 if(!nodes.length||!edges.length)return;
 const start=performance.now(),rnd=randomSource(w.seed),weight=w.naturalWeight/100;
 const refs=nodes.map(naturalReference),total=catSum(edges.map(e=>e.previousWeight));
 const required=edges.map(e=>!w.rebuild&&!e.goal&&medium(e.r,e.q));
 function assess(){
 let loss=0,hits=0;
 for(const [i,e] of edges.entries()){
 const p=evaluatePair(e.r,e.a,e.b);
 if(p.n!==e.p.n||required[i]&&!medium(e.r,p))return null;
 if(e.kind==='群別平均'&&e.q.groups.some((g,j)=>g.n&&!p.groups[j]?.n))return null;
 const gap=preferenceLoss(e,p);
 if(!gap)hits++;
 loss+=gap*e.previousWeight
 }
 const distance=catSum(nodes.map((n,i)=>naturalDistance(n,refs[i]).distance))/nodes.length;
 return {score:(1-weight)*loss/total+weight*distance,distance,hits}
 }
 const base=assess();if(!base)return;
 let best=base,tries=0,tick=start;
 const original=nodes.map(n=>n.col);
 let winner=original;
 // まず全列で同じ割合を戻し、次に列単位で微調整する。
 const steps=[.05,.15,.3,.5,.75,1,.02,.1,.2,.4,.6,.9];
 const limit=steps.length+Math.min(48,6*nodes.length);
 for(let t=0;t<limit&&!job.stop;t++){
 const now=performance.now();
 if(now-start>[400,1200,3000][w.level])break;
 if(now-tick>30){
 show?.({elapsed:z.elapsed+now-start,tries:z.tries+tries,hits:best.hits,total:edges.length,best:best.score,score:best.score,restarts:z.restarts,refining:true});
 await new Promise(ok=>setTimeout(ok,0));tick=performance.now();
 if(job.stop)break
 }
 const joint=t<steps.length,one=(t-steps.length)%nodes.length;
 const f=joint?steps[t]:[.15,.4,1,.05,.7,.25][Math.floor((t-steps.length)/nodes.length)];
 let valid=true;
 for(const [i,n] of nodes.entries()){
 n.col=joint?original[i]:winner[i];
 if(!joint&&i!==one)continue;
 const next=softenedColumn(n,f,rnd);
 if(!next){valid=false;break}
 n.col=next
 }
 tries++;
 const candidate=valid?assess():null;
 if(candidate&&candidate.score<best.score-1e-12){best=candidate;winner=nodes.map(n=>n.col)}
 }
 nodes.forEach((n,i)=>n.col=winner[i]);
 z.balance={base,best,tries};z.tries+=tries;z.elapsed+=performance.now()-start;
 if(job.stop)z.reason='途中停止';
 if(best===base)return;
 z.plans=z.plans.filter((p,i)=>{
 const n=nodes[i];verifyFlex(n,n.col);
 p.after=n.col;p.count=n.col.reduce((c,x,j)=>c+(x!==n.orig[j]),0);return p.count>0
 });
 for(const e of w.edges)e.q=evaluatePair(e.r,e.a,e.b);
 z.distribution=catSum(w.nodes.filter(n=>n.can).map(n=>distributionCost(n,w.tols)))/Math.max(1,w.nodes.filter(n=>n.can&&!n.existing).length);
 z.reason=job.stop?'途中停止':'自然さを含めて候補を選択'
}

// 診断は選択された候補を再集計する。注意の表示は適用条件とは独立。
function repeatedRecords(nodes,key){
 if(!nodes.length)return {count:0,examples:[]};
 const seen=new Map(),examples=[];
 let count=0;
 for(let i=0;i<nodes[0][key].length;i++){
 const row=JSON.stringify(nodes.map(n=>projection(n.v,n[key][i])));
 if(seen.has(row)){
 count++;
 if(examples.length<30)examples.push([seen.get(row)+1,i+1])
 }else seen.set(row,i)
 }
 return {count,examples}
}
function diagnostics(w){
 const nodes=w.nodes.filter(n=>!n.issue&&!n.v.identifier&&n.orig&&n.col);
 const edges=w.edges.filter(e=>e.previousWeight&&e.q);
 const missed=edges.filter(e=>e.problem||flexState(e,e.q)!=='目標達成');
 const changed=new Set(w.result.plans.map(p=>p.j));
 const rows=[];
 for(const n of nodes){
 if(!changed.has(n.j))continue;
 const ref=naturalReference(n);
 if(!ref.valid)continue;
 const {tv,edge}=naturalDistance(n,ref);
 let out=0;
 if(ref.numeric){
 const count=(col,s)=>{
 const d=1.5*(s.q3-s.q1);
 return col.reduce((k,x)=>k+(x!==null&&(+x<s.q1-d||+x>s.q3+d)?1:0),0)
 };
 out=count(n.col,stats(n.v,n.col))-count(n.orig,ref.s)
 }
 rows.push({n,tv,edge,out})
 }
 const spread=rows.filter(o=>o.tv>=.2-1e-10).sort((a,b)=>b.tv-a.tv);
 const bounds=rows.filter(o=>o.edge>=.1).sort((a,b)=>b.edge-a.edge);
 const outliers=rows.filter(o=>o.out>0).sort((a,b)=>b.out-a.out);
 const separate=[];
 for(const e of edges)if(isGroup(e.r)&&e.p.n&&e.q.n&&!e.a.issue&&!e.b.issue){
 const {bins,labels}=naturalGroupData(e);
 if(!bins)continue;
 let zero=false;
 for(let i=0;i<labels.length&&!zero;i++)for(let j=0;j<i;j++){
 if(naturalOverlap(bins[1][i],bins[1][j])===0){zero=true;break}
 }
 if(zero)separate.push(e)
 }
 const before=repeatedRecords(nodes,'orig'),after=repeatedRecords(nodes,'col');
 const tile=(id,name,value,note,target,warn=false,key='')=>`<button id="${id}" data-key="${esc(key)}" data-section="${target}" class="diagTile ${warn?'review':''}"><span>${name}</span><strong>${value}</strong><small>${esc(note)}</small></button>`;
 const variableTile=(id,name,list,note)=>tile(id,name,list.length+' 変数',list.length?list[0].n.v.name+(list.length>1?' ほか':''):note,'natNode',!!list.length,list[0]?.n.v.id);
 const b=w.result.balance;
 return `<section id="diagnostics" class="natural"><h3>自然さの診断ダッシュボード</h3>
 <div class="natStatus"><b>${balanceText(w.naturalWeight)}</b>
 ${b?'<span>追加比較 '+b.tries+' 案　目標達成 '+b.base.hits+' → '+b.best.hits+' 件　変化指数 '+b.base.distance.toFixed(3)+' → '+b.best.distance.toFixed(3)+'</span>':'<span>追加比較なし</span>'}
 <button class="soft" onclick="wholeSetup();$('naturalWeight').focus()">優先度を変更</button></div>
 <div class="diagGrid">
 ${tile('diagGoals','指定目標の達成',(edges.length-missed.length)+' / '+edges.length,'許容誤差で判定','natEdge',!!missed.length,missed[0]?.r.id)}
 ${variableTile('diagSpread','分布の大きな変化',spread,'分布の差 20%以上')}
 ${variableTile('diagBounds','上下限への集中増加',bounds,'10ポイント以上増加')}
 ${variableTile('diagOut','外れ値候補の増加',outliers,'調整前より増えた列')}
 ${tile('diagGroups','群の分布が分離',separate.length+' 関係','重なりの推定値が0%','natEdge',!!separate.length,separate[0]?.r.id)}
 ${tile('diagImpact','新たに強い未設定の関係','集計中','変化の一覧を見る','impactPanel')}
 ${tile('diagDuplicates','重複行の変化',before.count+' → '+after.count+' 行','識別用の列を除く','duplicateDetails',after.count>before.count)}
 ${tile('diagRecords','上位10%の変更シェア','—','レコード別に確認','recordPanel')}
 </div>
 <small>項目を押すと詳細に移動します。橙色は確認の目安です。未達や分布の変化だけでは不自然とは判定できません。</small>
 <details><summary>診断の基準と変数別の内訳</summary>
 <p>分布の差は調整前後の構成比の差の絶対値を合計し、2で割った値です。量的変数は調整前の値域を16分割し、範囲外も区別します。20%以上の変化と、上下限の合計割合が10ポイント以上増えた列を表示します。群の分離は共通の階級に入る値のない群ペアがある場合です。</p>
 <p>変化指数は追加比較の開始時に変更のあった列の平均です。小さいほど元のデータに近く、量的変数では分布の差・個々の値の移動・上下限への集中増加・元の外れ値範囲への移動・標準偏差の変化、質的変数では構成比の差と変更割合を使います。未設定の関係、重複行、群の分離、変更の集中は確認用です。</p>
 ${table(['変更列','分布の差','上下限への集中増','外れ値候補の増減'],rows.map(o=>[o.n.v.name,pct(o.tv),quantitative(o.n.v)?fmt(100*o.edge)+' pt':'—',quantitative(o.n.v)?o.out:'—']))}</details>
 <details id="duplicateDetails"><summary>重複レコードの確認</summary>同一内容の2行目以降を数えます。調整後の先頭30組まで表示します。
 ${after.count?table(['最初の行','同じ内容の行'],after.examples):'重複なし'}</details>
 </section>`
}

function dashboardValue(id,text,warn){
 const el=$(id);
 if(!el)return;
 el.querySelector('strong').textContent=text;
 el.classList.toggle('review',warn)
}
function bindDiagnostics(w){
 $('diagnostics').onclick=event=>{
 const btn=event.target.closest('[data-section]');if(!btn)return;
 const {section,key}=btn.dataset,el=$(section);if(!el)return;
 if(section==='duplicateDetails')el.open=true;
 if(section==='impactPanel'&&$('impactFilter')&&$('diagImpact').classList.contains('review')){
 $('impactFilter').value='強い関係に';$('impactFilter').onchange()
 }
 if(key){
 const i=section==='natEdge'?w.edges.filter(e=>e.q).findIndex(e=>e.r.id===key):w.nodes.filter(n=>!n.issue&&!n.v.identifier&&n.orig&&n.col).findIndex(n=>n.v.id===key);
 if(i>=0){el.value=i;el.onchange()}
 }
 el.scrollIntoView({block:'start'})
 }
}
