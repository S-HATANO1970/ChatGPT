'use strict';
// 複数相関の同時調整。入力は読み取り専用。数値化した配列は評価にのみ使う。
function jointProblem(){
 validateLinks(design,relationships);
 if(!data||pearsonLinks().length<2)throw Error('データと2件以上の相関関係が必要です。');
 const nodes=[],byId=new Map();
 for(const id of new Set(pearsonLinks().flatMap(r=>r.variableIds))){
 const j=data.design.variables.findIndex(v=>v.id===id);
 if(j<0)throw Error('「'+variableById(id).name+'」を生成してから調整してください。');
 const v=data.design.variables[j],live=editGuard(v);
 const node={v:live,j,original:data.columns[j],incident:[],groups:[],eligible:0};
 nodes.push(node);byId.set(id,node)
 }
 const edges=pearsonLinks().map(r=>{
 const [a,b]=r.variableIds.map(id=>byId.get(id)),p=pearson(a.original,b.original);
 const edge={r,a,b,before:p.r,n:p.n,reason:p.reason};
 if(!p.reason){
 const {min,max}=rangeOf(p);
 edge.min=min;edge.max=max;
 a.incident.push({edge,other:b});b.incident.push({edge,other:a})
 }
 return edge
 });
 // 相手列の欠損パターンが同じ行でだけ交換する。各ペアの有効部分の平均・分散も一定になる。
 for(const node of nodes){
 if(!node.incident.length)continue;
 const buckets=new Map();
 const excluded=edges.filter(e=>e.reason&&(e.a===node||e.b===node)).map(e=>e.a===node?e.b:e.a);
 for(let i=0;i<node.original.length;i++){
 if(node.original[i]===null)continue;
 let mask='';
 for(const {other} of node.incident)mask+=other.original[i]===null?'0':'1';
 if(!mask.includes('1'))continue;
 for(const other of excluded)mask+=other.original[i]===null?'0':'1';
 if(!buckets.has(mask))buckets.set(mask,[]);
 buckets.get(mask).push(i)
 }
 for(const rows of buckets.values()){
 if(!rows.some(i=>+node.original[i]!==+node.original[rows[0]]))continue;
 node.eligible+=rows.length;node.groups.push(rows)
 }
 }
 return {nodes,edges,source:data}
}
function jointScore(edges,field){
 let sum=0,total=0,hits=0;
 for(const e of edges)if(!e.reason){
 sum+=(e[field]-e.r.target)**2;total++;
 if(meets(e[field],e.r.target,e.r.tolerance))hits++
 }
 return {hits,total,rmse:total?Math.sqrt(sum/total):null}
}
async function optimizeJoint(problem,chosen,job){
 const {nodes,edges,source}=problem,n=source.design.size;
 const start=performance.now(),random=randomSource((source.design.seed^0x391ec7)>>>0);
 const moves=[],active=edges.filter(e=>!e.reason);
 for(const node of nodes){
 node.col=chosen.has(node.v.id)?node.original.slice():node.original;
 node.bucket=null;
 if(node.col===node.original)continue;
 node.bucket=new Int32Array(n);
 node.groups.forEach((rows,i)=>{
 for(const row of rows)node.bucket[row]=i+1;
 moves.push({node,rows})
 })
 }
 // 各辺の中心化・正規化済みの値を元の行番号に対応させる。
 for(const e of active){
 const p=pearson(e.a.col,e.b.col);
 e.value=p.r;e.x=new Float64Array(n);e.y=new Float64Array(n);
 for(let i=0;i<p.n;i++){e.x[p.rows[i]]=p.X.u[i];e.y[p.rows[i]]=p.Y.u[i]}
 }
 const initial=jointScore(edges,'before');
 const limit=Math.min(2000000,Math.max(50000,120*n*Math.max(1,chosen.size)));
 const patience=Math.min(120000,Math.max(8000,12*n*chosen.size));
 let trials=0,swaps=0,idle=0,tick=start,stop='試行上限';
 const complete=()=>active.every(e=>meets(e.value,e.r.target,Math.min(e.r.tolerance,.0001)));
 const flip=(array,i,j)=>{const tmp=array[i];array[i]=array[j];array[j]=tmp};
 // 片側だけを交換した辺では正規化積和の差分を計算する。両端同時交換なら相関は不変。
 function gain(node,partner,i,j){
 let improvement=0;
 for(const {edge:e,other} of node.incident){
 if(other===partner)continue;
 const delta=(e.x[i]-e.x[j])*(e.y[j]-e.y[i]);
 improvement+=delta*(2*(e.r.target-e.value)-delta)
 }
 return improvement
 }
 function exchange(node,partner,i,j){
 flip(node.col,i,j);
 for(const {edge:e,other} of node.incident){
 if(other!==partner)e.value+=(e.x[i]-e.x[j])*(e.y[j]-e.y[i]);
 flip(e.a===node?e.x:e.y,i,j)
 }
 }
 if(!moves.length)stop='交換可能な行がありません';
 else if(initial.hits===initial.total)stop='すでに全ての計算可能な関係が許容誤差内です';
 else while(trials<limit){
 if(job.cancelled)return null;
 if(trials%1024===0){
 const now=performance.now();
 if(now-start>3000){stop='時間上限';break}
 if(now-tick>=14){
 job.progress?.(trials,limit,jointScore(edges,'value'));
 await new Promise(resolve=>setTimeout(resolve,0));tick=performance.now();
 if(job.cancelled)return null
 }
 }
 const {node,rows}=moves[Math.floor(random()*moves.length)];
 const u=Math.floor(random()*rows.length),i=rows[u],j=rows[(u+1+Math.floor(random()*(rows.length-1)))%rows.length];
 trials++;idle++;
 let partner=null;
 if(random()<.18){
 const other=node.incident[Math.floor(random()*node.incident.length)].other;
 if(other.bucket?.[i]&&other.bucket[i]===other.bucket[j])partner=other
 }
 const improvement=gain(node,partner,i,j)+(partner?gain(partner,node,i,j):0);
 if(improvement>1e-17){
 exchange(node,partner,i,j);
 if(partner)exchange(partner,node,i,j);
 swaps++;idle=0;
 if(complete()){stop='目標に収束';break}
 }
 if(idle>=patience){stop='改善が止まりました';break}
 }
 if(job.cancelled)return null;
 // 元の表記・重複数・欠損位置を直接検証してから通常の相関計算で再評価する。
 const plans=[];
 for(const node of nodes){
 if(node.col===node.original)continue;
 const counts=new Map();let count=0;
 for(let i=0;i<n;i++){
 const a=node.original[i],b=node.col[i];
 if(a===b)continue;
 if(a===null||b===null)throw Error('欠損位置が一致しません。');
 counts.set(a,(counts.get(a)||0)+1);counts.set(b,(counts.get(b)||0)-1);count++
 }
 if([...counts.values()].some(v=>v!==0))throw Error('値の集合が一致しません。');
 if(count)plans.push(plan(node.j,node.col,'相関の同時調整'))
 }
 for(const e of edges){
 const q=pearson(e.a.col,e.b.col);e.after=q.r;e.afterReason=q.reason;
 if(!e.reason&&(q.n!==e.n||q.reason||Math.abs(e.value-q.r)>1e-8))throw Error('相関の再検証に失敗しました。');
 e.x=e.y=null
 }
 const result=jointScore(edges,'after');
 if(result.rmse>initial.rmse+1e-12)throw Error('調整後の誤差が大きいため適用できません。');
 return {plans,initial,result,ms:performance.now()-start,trials,swaps,stop}
}
let joint=null;
function jointTable(problem,preview=false){
 const headers=['関係','目標 r','許容誤差','有効ペア','調整前',...(preview?['調整後','絶対誤差','誤差の変化']:[]),'判定・制約'];
 return table(headers,problem.edges.map(e=>{
 const {r,n,before,after}=e,value=preview?after:before;
 let note=e.reason||stateOf(r,{r:value});
 const movable=e.a.bucket||e.b.bucket;
 if(!e.reason){
 if(r.target<e.min-1e-12||r.target>e.max+1e-12)note+='（目標は単独範囲 '+rText(e.min)+' ～ '+rText(e.max)+' の外）';
 else if(!meets(value,r.target,r.tolerance)){
 if(preview&&!movable)note+='（両列を維持）';
 else if(n===2)note+='（2件のため ±1 のみ）';
 else if(preview)note+='（今回の探索では未達）'
 }
 }
 const diff=Math.abs(value-r.target)-Math.abs(before-r.target);
 return [linkTitle(r),goalText(r.target),r.tolerance,n,rText(before),...(preview?[rText(after),e.reason?'—':fmt(Math.abs(after-r.target)),e.reason?'—':Math.abs(diff)<1e-10?'変化なし':diff<0?'改善':'悪化']:[]),note]
 }))
}
function openJoint(){
 if(!prepareTarget())return;
 return openWhole(false,null,false,false,false,null,'relation')
}
function legacyJoint(){
 attempt(()=>{
 if($('targetR')&&(!validDecimal($('targetR'))||!validDecimal($('toleranceR'))))throw Error('入力中の目標値と許容誤差を確認してください。');
 const problem=jointProblem();
 const targets=new Set(pearsonLinks().map(r=>r.adjustVariableId));
 joint={problem,chosen:targets};
 jointSetup();$('jointDialog').showModal()
 })
}
function jointSetup(){
 const {problem,chosen}=joint;
 $('jointError').textContent='';
 $('jointBody').innerHTML='<p>計算可能なPearson相関の目標との二乗誤差を同じ重みで評価します。群間差は対象外で、同じ変数を使う群間差が変わることがあります。</p>'+
 jointTable(problem)+'<h3>行への割り当てを変更してよい変数</h3>'+
 '<p class="note">各関係の調整対象を初期選択しています。別の関係で維持側になっていても、ここで選んだ列は動きます。チェックを外した列は全行を維持します。</p>'+
 '<div class="jointNodes">'+problem.nodes.map(({v,eligible,incident},i)=>{
 const shared=pearsonLinks().some(r=>touches(r,v.id)&&r.adjustVariableId!==v.id)&&pearsonLinks().some(r=>r.adjustVariableId===v.id);
 return '<label><input type="checkbox" data-node="'+i+'" '+(eligible?chosen.has(v.id)?'checked':'':'disabled')+' onchange="jointSelection()"><span><b>'+esc(v.name)+'</b>　'+(locked(v)?'固定':'独立生成')+'<small>'+(eligible?'交換可能 '+eligible+' 行':incident.length?'交換できる異なる値がありません':'計算可能な関係なし')+(shared?' ・ 他の関係では維持側':'')+'</small></span></label>'
 }).join('')+'</div><p class="notice">元の値と欠損位置を保ち、相手列の欠損パターンが同じ行の間でのみ入れ替えます。固定列を選んだ場合も、適用すると固定値が更新されます。</p>';
 $('jointActions').innerHTML='<small class="grow" id="jointCount"></small><button onclick="closeJoint()">キャンセル</button><button id="findJoint" class="primary" onclick="runJoint()">同時調整をプレビュー</button>';
 jointSelection();$('jointDialog').scrollTop=0
}
function jointSelection(){
 const nodes=joint.problem.nodes;
 joint.chosen=new Set(Array.from($('jointBody').querySelectorAll('input:checked'),el=>nodes[+el.dataset.node].v.id));
 const count=nodes.filter(({v})=>joint.chosen.has(v.id)&&locked(v)).length;
 $('jointCount').textContent='選択 '+joint.chosen.size+' 変数（固定 '+count+'）';
 $('findJoint').disabled=!joint.chosen.size
}
async function runJoint(){
 const state=joint;
 const fixedNames=state.problem.nodes.filter(n=>state.chosen.has(n.v.id)&&locked(n.v)).map(n=>n.v.name);
 if(fixedNames.length&&!confirm('固定変数「'+fixedNames.join('」「')+'」を調整対象に含めます。適用すると分布と欠損位置を保ったまま行への割り当てと固定値が変わります。プレビューを作成しますか？'))return;
 state.job={cancelled:false,progress:(n,max,score)=>{
 $('jointProgress').value=n/max;$('jointMessage').textContent=n.toLocaleString()+' 回試行 ・ 許容誤差内 '+score.hits+' / '+score.total
 }};
 $('jointBody').innerHTML='<h3>全関係の誤差を評価しています</h3><progress id="jointProgress" max="1"></progress><p id="jointMessage"></p>';
 $('jointActions').innerHTML='<button onclick="closeJoint()">中断</button>';
 try{
 await new Promise(resolve=>setTimeout(resolve,20));if(state.job.cancelled)return;
 const result=await optimizeJoint(state.problem,state.chosen,state.job);
 if(state.job.cancelled||state!==joint)return;
 state.result=result;showJointResult()
 }catch(e){if(state===joint){jointSetup();$('jointError').textContent=e.message}}
}
function showJointResult(){
 const {problem,result}=joint,{initial,result:score,plans,ms,trials,swaps,stop}=result;
 const worsened=problem.edges.filter(e=>!e.reason&&Math.abs(e.after-e.r.target)>Math.abs(e.before-e.r.target)+1e-10);
 const lost=worsened.filter(e=>meets(e.before,e.r.target,e.r.tolerance)&&!meets(e.after,e.r.target,e.r.tolerance));
 $('jointBody').innerHTML='<div class="jointMetrics">'+
 '<div>許容誤差内<b>'+initial.hits+' → '+score.hits+' / '+score.total+' 件</b></div><div>二乗平均平方根誤差（RMSE）<b>'+fmt(initial.rmse)+' → '+fmt(score.rmse)+'</b></div><div>変更する変数<b>'+plans.length+' 列</b></div></div>'+
 '<small>'+esc(stop)+' ・ '+trials.toLocaleString()+' 回試行 ・ '+swaps.toLocaleString()+' 回採用 ・ '+fmt(ms)+' ms</small>'+
 (worsened.length?'<p class="warn">誤差が増える関係：'+esc(worsened.map(e=>linkTitle(e.r)).join('、'))+'。うち '+lost.length+' 件が新たに許容誤差を外れます。</p>':'')+
 jointTable(problem,true)+
 '<p class="note">個別に到達できる目標でも、共有する列や値の組み合わせによっては同時に達成できません。未達は実現不可能という判定ではありません。</p>'+
 (plans.length?'<h3>列ごとの変更内容</h3><p>全列で値の集合（重複を含む）と欠損位置の一致を確認しました。</p>':'<p>変更する値はありません。</p>')+
 plans.map(({v,j,count})=>'<div class="jointChange"><details><summary>'+esc(v.name)+' ・ '+count+' 行の割り当てを変更</summary><div id="jointDist'+j+'"></div></details>'+
 (locked(v)?'<b>固定値も更新</b>':'<select id="jointFix'+j+'" aria-label="'+esc(v.name)+'の調整後の扱い"><option value="fix">調整後の値を固定する</option><option value="keep" selected>独立生成の設定を維持する</option></select>')+'</div>').join('')+
 (plans.some(p=>!locked(p.v))?'<p class="warn">独立生成を維持した列は、次回のデータ生成で調整結果が失われます。</p>':'');
 $('jointBody').querySelectorAll('details').forEach((el,i)=>el.ontoggle=()=>{
 if(!el.open||joint?.result!==result)return;
 const {v,before,after,j}=plans[i],out=$('jointDist'+j);
 if(!out.hasChildNodes())out.innerHTML=distributionCheck(v,before,after)
 });
 $('jointActions').innerHTML='<button onclick="jointSetup()">対象を選び直す</button><span class="grow"></span><button onclick="closeJoint()">キャンセル</button><button class="primary" id="applyJoint" onclick="commitJoint()" '+(plans.length?'':'disabled')+'>変更を適用</button>';
 $('jointDialog').scrollTop=0
}
function commitJoint(){
 try{
 const {problem,result}=joint;
 if(problem.source!==data)throw Error('現在のデータが変更されました。調整をやり直してください。');
 const changes=result.plans.map(p=>({p,freeze:$('jointFix'+p.j)?.value==='fix'}));
 const links=problem.edges.filter(e=>!e.reason&&changes.some(c=>touches(e.r,c.p.v.id))).map(e=>e.r.id);
 applyColumns(changes,links);closeJoint()
 }catch(e){$('jointError').textContent=e.message}
}
function closeJoint(){
 if(joint?.job)joint.job.cancelled=true;
 joint=null;$('jointDialog').close();$('jointBody').replaceChildren()
}
$('jointDialog').oncancel=e=>{e.preventDefault();closeJoint()};

