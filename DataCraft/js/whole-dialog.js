'use strict';
function wholeSettings(w){
 return {naturalWeight:w.naturalWeight,rules:globalOptions.rules,references:w.nodes.filter(n=>n.ref).map(n=>[n.v.id,n.v.type,n.ref]),policy:w.policy,tols:w.tols.slice(),permissions:w.nodes.filter(n=>n.can).map(n=>[n.v.id,n.permission,n.custom]),level:w.level,seed:w.seed,weights:w.edges.map(e=>[e.r.id,e.previousWeight]),moves:w.nodes.filter(n=>n.can).map(n=>[n.v.id,n.move,locked(n.v)])}
}
function wholeDetails(e){
 const {r,p,q}=e;
 if(e.kind!=='目標表'&&hasPairGoal(r)&&!e.problem){
 if(r.trend)return '<details '+(q?'open':'')+'><summary>'+esc(linkTitle(r))+' ・ 水準ごとの傾向</summary>'+trendReport(r,p,q)+'</details>';
 const rows=pairGoals(r).map(({row,col,sign})=>{
 const i=p.A.indexOf(row),j=p.B.indexOf(col);
 const goal=[row+' × '+col,sign>0?'多い':'少ない',p.t[i]?.[j]??'—'];
 if(!q||!q.n||i<0||j<0)return goal;
 const expected=q.R[i]*q.C[j]/q.n,count=q.t[i][j];
 return [...goal,count,fmt(expected),(count-expected)*sign>0?'達成':'未達']
 });
 return '<details '+(q?'open':'')+'><summary>'+esc(linkTitle(r))+' ・ '+rows.length+' セル指定</summary>'+table(['組み合わせ','指定','調整前',...(q?['調整後','独立時の期待度数','判定']:[])],rows)+'</details>'
 }
 if(e.problem||!['群別平均','目標表'].includes(e.kind))return '';
 const html=e.goal?'<div class="groupCharts"><div>目標'+catTable(catStats(p.A,p.B,e.goal))+'</div><div>調整前'+catTable(p)+'</div>'+(q?'<div>調整後'+catTable(q)+'</div>':'')+'</div>':
 table(['群','目標','調整前',...(q?['調整後']:[])],p.groups.map(h=>[h.label,fmt(new Map(r.means).get(h.label)),fmt(h.mean),...(q?[fmt(q.groups.find(g=>g.label===h.label)?.mean)]:[])]));
 return '<details><summary>'+esc(linkTitle(r))+' ・ '+e.kind+'の詳細</summary>'+html+'</details>'
}
function openWhole(generated=false,singleId=null,preview=false,strictOnly=false,fresh=false,rebuildSize=null,initialPolicy=null){
 attempt(()=>{
 generated=generated||!data||data.design.size!==design.size||relationships.some(r=>r.variableIds.some(id=>{
 const v=variableById(id),old=data.design.variables.find(x=>x.id===id);
 return !old||old.type!==v.type||old.method!==v.method
 }));
 whole=makeWhole(generated||rebuildSize!==null,fresh,rebuildSize);
 if(singleId){
 whole.singleId=singleId;
 whole.policy=strictOnly?'strict':'relation';
 for(const e of whole.edges)e.previousWeight=e.r.id===singleId?5:e.previousWeight;
 configureFlex(whole)
 }
 if(strictOnly||initialPolicy){whole.policy=strictOnly?'strict':initialPolicy;configureFlex(whole)}
 showWhole(whole);
 if(preview&&!$('wholeStart').disabled)startWhole()
 })
}
function showWhole(w){
 whole=w;wholeSetup();$('wholeDialog').showModal()
}
function wholeTargetsChanged(w){
 return JSON.stringify(w.edges.map(e=>e.r))!==JSON.stringify(relationships)
}
function checkWholeSource(w){
 if(w.base!==data||JSON.stringify([design,relationships])!==w.signature)throw Error('データまたは設計が更新されました。再実行してください。');
 validateLinks(design,w.edges.map(e=>e.r))
}
function saveWholeDesign(){
 try{
 checkWholeSource(whole);record();finishWhole(whole)
 }catch(err){$('wholeNotice').textContent=err.message}
}
function finishWhole(w){
 relationships=w.edges.map(e=>e.r);
 if(!w.singleId)globalOptions=wholeSettings(w);
 closeWhole();render();if(workspace.hidden)results()
}
function targetField(e,i,tolerance=false){
 const scalar=!['群別平均','目標表'].includes(e.kind);
 if(!scalar&&!tolerance&&e.p.reason&&e.problem)return '算出不可';
 if(!scalar&&!tolerance)return '<button class="soft pairTargetButton" onclick="editWholePair('+i+')">'+(isCat(e.r)?'目標表を編集':'平均値を編集')+'</button>';
 if(tolerance&&e.kind==='目標表')return '<input class="wholeNumber" type="number" min="0" max="100" step="1" required aria-label="'+esc(linkTitle(e.r))+' 目標件数の許容誤差（%）" value="'+tableTolerance(e.r)+'" oninput="changeWholeNumber(this,'+i+',true)">%';
 const min=!tolerance&&['r','ρ'].includes(e.kind)?-1:0;
 const max=tolerance?(e.kind==='群別平均'?null:e.kind==='r'?2:1):1;
 const label=esc(linkTitle(e.r))+' '+(tolerance?'許容誤差':'目標 '+e.kind);
 return '<input class="wholeNumber" aria-label="'+label+'" title="'+label+'" type="number" step="0.001" required min="'+min+'" '+(max===null?'':'max="'+max+'"')+' value="'+fmt(tolerance?wholeTol(e.r):e.r.target)+'" oninput="changeWholeNumber(this,'+i+','+tolerance+')">'
}
function changeWholeNumber(input,i,tolerance){
 const e=whole.edges[i],row=input.closest('tr');
 if(validDecimal(input)){
 e.r[tolerance?(e.kind==='群別平均'?'meanTolerance':e.kind==='目標表'?'tableTolerance':'tolerance'):'target']=input.valueAsNumber;
 refreshWholeEdge(e)
 }
 const bad=[...row.querySelectorAll('.wholeNumber')].some(el=>!validDecimal(el));
 row.querySelector('.wholeState').textContent=bad?'範囲外・未入力':e.problem||stateOf(e.r,e.p);
 wholeNotice()
}
function editWholePair(i){
 const w=whole,e=w.edges[i],draft=structuredClone(e.r),dialog=$('pairTarget'),root=$('targetForm');
 const lookup=id=>id==='editor'?root:root.querySelector('#'+id);
 function show(){
 const noop=()=>{};
 const ctx={$:lookup,p:e.p,measure:r=>evaluatePair(r,e.a,e.b),flex:e.flex,issue:q=>tableIssue(e,q),record:noop,render:show,linkList:noop,drawLinks:noop};
 (isCat(draft)?catEditor:groupEditor)(draft,false,ctx);
 root.querySelectorAll('#cFlip,#cStart,#gStart,button[onclick="removeLink()"]').forEach(el=>el.hidden=true);
 lookup(isCat(draft)?'cMove':'gMove').parentElement.hidden=true;
 root.querySelector('h2').textContent=linkTitle(draft)+' ・ 目標設定';
 $('pairError').textContent=''
 }
 show();
 $('acceptTarget').onclick=()=>{
 const start=lookup(isCat(draft)?'cStart':'gStart');
 if(start.disabled){
 $('pairError').textContent='入力範囲とカテゴリーを確認してください。';return
 }
 if(lookup('cProposal')?.childElementCount){
 $('pairError').textContent='補正案を採用するか、案をキャンセルしてください。';return
 }
 const wasBlocked=!!e.problem;
 e.r=draft;e.p=evaluatePair(draft,e.a,e.b);refreshWholeEdge(e);
 if(wasBlocked&&!e.problem)e.w=e.previousWeight??1;
 const scroll=$('wholeDialog').scrollTop,grid=$('wholeBody').querySelector('.scroll'),top=grid.scrollTop,left=grid.scrollLeft;
 dialog.close();wholeSetup();
 const next=$('wholeBody').querySelector('.scroll');next.scrollTop=top;next.scrollLeft=left;$('wholeDialog').scrollTop=scroll
 };
 dialog.showModal();dialog.scrollTop=0
}
$('pairTarget').onclose=()=>{$('targetForm').replaceChildren();$('acceptTarget').onclick=null};
function normalPairContext(){return {$,record,render,linkList,drawLinks}}

function flexState(e,p){
 if(e.request&&(isRank(e.r)||hasPairGoal(e.r))&&!meets(p.r,e.request.r.target,e.request.r.tolerance))return '目標未達';
 if(e.request?.kind==='群別平均'&&!e.request.problem&&groupState(e.request.r,p)!=='目標達成')return '目標未達';
 if(e.request)return medium(e.request.r,p)&&signedEffect(e.request.r,p)>=effectFloor(e.request.r,p)?'目標達成':'目標未達';
 if(!p.reason&&needsGroups(e,p))return '目標未達';
 const s=stateOf(e.r,p);
 return e.flex&&e.goal&&!e.problem&&s==='要再設定'?'目標未達':s
}
function wholeSetup(){
 const w=whole;
 for(const e of w.edges)e.q=null;
 $('wholeDialog').querySelector('h2').textContent=w.generated?'データ生成＋全体調整':'全体調整';
 $('wholeBody').innerHTML=policyUI(w)+balanceControl(w)+'<p>'+(w.generated?'生成した候補を評価します。適用すると独立生成列は新しい値に置き換わります。キャンセルすると生成前の状態を維持します。':'現在のデータから候補を作ります。')+' 高 5・標準 1・低 0.2 は評価の重みです。達成を保証しません。変更許可と矛盾する目標は対象外です。</p><p class="note">目標と許容誤差を直接編集できます。「設定だけ保存」または「変更を適用」で個別の関係設定にも反映します。</p>'+
 '<div class="scroll"><table><thead><tr><th>設計した関係</th><th>指標</th><th>目標</th><th>現在</th><th>許容誤差</th><th>状態</th><th>個別の調整先</th><th>優先度</th></tr></thead><tbody>'+
 w.edges.map((e,i)=>'<tr><th>'+esc(linkTitle(e.r))+'</th><td>'+e.kind+((!e.p.reason||!e.problem)&&['η²','V','ρ'].includes(e.kind)?'<br><button class="pairMode" onclick="editWholePair('+i+')">方式変更</button>':'')+'</td><td>'+targetField(e,i)+'</td><td>'+wholeValue(e.r,e.p)+'</td><td>'+targetField(e,i,true)+'</td><td class="wholeState">'+esc(e.problem||flexState(e,e.p))+'</td><td>'+esc(variableById(e.r.adjustVariableId).name)+'</td><td><select aria-label="優先度 '+(i+1)+'" '+' onchange="whole.edges['+i+'].w=whole.edges['+i+'].previousWeight=+this.value;wholeNotice()">'+[5,1,.2,0].map(x=>'<option value="'+x+'" '+(x===e.previousWeight?'selected':'')+'>'+priorityName(x)+'</option>').join('')+'</select></td></tr>').join('')+'</tbody></table></div>'+
 w.edges.map(wholeDetails).join('')+permissionUI(w)+


 '<div class="row"><label>探索条件<select id="wholeLevel" onchange="whole.level=+this.value">'+['簡易','標準','念入り'].map((s,i)=>'<option value="'+i+'" '+(i===w.level?'selected':'')+'>'+s+'（'+fmt(budgets[i][0]/10000)+'万回・'+fmt(budgets[i][1]/1000)+'秒まで）</option>').join('')+'</select></label><label>探索シード<input type="number" id="wholeSeed" step="1" min="0" max="4294967295" value="'+w.seed+'" oninput="whole.seed=this.valueAsNumber;wholeNotice()"></label></div><div id="wholeNotice"></div>';
 $('wholeFoot').innerHTML='<span id="wholeBlocker" role="status"></span><button onclick="saveWholeDesign()" id="saveWhole">設定だけ保存</button><span class="grow"></span><button onclick="closeWhole()">キャンセル</button><button class="primary" id="wholeStart" onclick="startWhole()">全体調整を実行</button>';
 if(w.rebuild){
 $('saveWhole').hidden=true;
 $('wholeBody').insertAdjacentHTML('afterbegin','<p><b>'+w.source.design.size+' 行を指定した関係から再生成</b>。目標表の配分を新しい有効ペア数に換算しました。</p>'+w.notices.map(s=>'<p class="warn">'+esc(s)+'</p>').join(''))
 }
 if(w.singleId)$('wholeBody').insertAdjacentHTML('afterbegin','<p class="note">選択した関係を優先します。変更許可・優先度・探索条件は今回のみの設定です。目標値の編集は保存・適用時に反映します。</p>');
 if(w.nodes.some(n=>n.can&&n.access!==2)||w.policy!=='relation'){
 const unlock=document.createElement('button');
 unlock.textContent='関係優先で全列の値を変更可にする（識別用を除く）';
 unlock.onclick=()=>{w.policy='relation';wholeAll(2)};
 $('wholeBody').prepend(unlock)
 }
 $('wholeBody').insertAdjacentHTML('afterbegin','<p class="note">'+(w.edges.some(e=>e.previousWeight&&e.kind==='目標表')?'目標表は各セルの目標件数に対する±%（端数切り捨て）で判定します。許容範囲内では他の関係の改善を優先します。':'')+(w.rebuild||allowsPartialTable(w)?'一致しない場合も、プレビューの候補を適用できます。':effectGuide)+'</p>');wholeNotice();$('wholeDialog').scrollTop=0
}
function wholeAll(mode){
 for(const n of whole.nodes)if(n.can){n.permission=mode;n.custom=true}resetPolicy()
}
function wholeNotice(){
 const {error,warnings}=wholeCheck({...whole,edges:whole.edges.map(effectEdge)}),bad=!integer(whole.seed)||whole.seed<0||whole.seed>4294967295;
 let invalid;
 for(const el of $('wholeBody').querySelectorAll('.wholeNumber')){
 const ok=validDecimal(el);
 el.setAttribute('aria-invalid',String(!ok));
 if(!ok&&!invalid)invalid=el
 }
 const name=invalid?.getAttribute('aria-label')||invalid?.closest('label')?.textContent;
 const issue=invalid?name+' は '+invalid.min+(invalid.max?' ～ '+invalid.max:' 以上')+' で入力してください。':bad?'探索シードは0～4294967295の整数です。':error;
 $('wholeBlocker').textContent=issue||'';
 if(invalid?.closest('details'))invalid.closest('details').open=true;
 $('wholeBody').querySelectorAll('.pairMode,.pairTargetButton').forEach(b=>b.disabled=!!invalid);
 $('saveWhole').disabled=bad||!!invalid;$('wholeStart').disabled=!!error||bad||!!invalid;
 $('wholeNotice').innerHTML=[...warnings,error].filter(Boolean).map(s=>'<p class="warn">'+esc(s)+'</p>').join('')
 for(const e of whole.edges){
 if(!e.flex||!e.goal||!e.p.n||!e.problem)continue;
 const n=catSum(e.goal.map(catSum));
 if(!n||n===e.p.n)continue;
 const btn=document.createElement('button');
 btn.textContent=linkTitle(e.r)+' の目標比率で合計を'+e.p.n+'件に合わせる';
 btn.onclick=()=>{e.r.cells=scaleGoal(e.r.cells,e.p.n);e.r.pattern='custom';resetPolicy()};
 $('wholeNotice').append(btn)
 }
}
function closeWhole(){
 if(whole?.job){whole.job.stop=true;return}
 $('wholeDialog').close();$('wholeBody').replaceChildren();whole=null
}
$('wholeDialog').oncancel=e=>{e.preventDefault();closeWhole()};
async function startWhole(){
 const w=whole;
 const fixedNames=w.nodes.filter(n=>n.move&&n.eligible&&locked(n.v)).map(n=>n.v.name);
 if(w.policy==='strict'&&fixedNames.length&&!confirm('固定列「'+fixedNames.join('」「')+'」を並べ替えますか？適用すると固定値も更新します。'))return;
 w.job={stop:false};
 $('wholeFoot').innerHTML='<button id="wholeStop" onclick="whole.job.stop=true">途中停止して最良候補を確認</button>';
 try{
 w.result=await searchWhole(w,w.job,s=>{
 $('wholeBody').innerHTML='<h3>'+(s.refining?'自然さを比較中':s.restarts?'再探索 '+s.restarts+' 回目':'局所探索中')+'</h3><p>'+Math.round(s.elapsed)+' ms　'+s.tries+' 回　達成 '+s.hits+' / '+s.total+'</p><p>現在の損失 '+fmt(s.score)+'　最良 '+fmt(s.best)+'</p>'
 });
 wholePreview(w)
 }catch(e){wholeSetup();$('wholeNotice').textContent=e.message}
 finally{w.job=null}
}
function wholeChange(e){
 if(e.goal&&!e.problem){
 const d=wholeLoss(e,e.q)-wholeLoss(e,e.p);
 return d===0?'変化なし':d<0?'改善':'悪化'
 }
 if(e.problem||e.q.reason)return '比較不可';
 if(e.p.reason)return '算出可能に改善';
 const raw=p=>e.kind==='群別平均'?Math.sqrt(catSum(p.groups.filter(h=>h.n).map(h=>(h.mean-new Map(e.r.means).get(h.label))**2))/p.groups.filter(h=>h.n).length):Math.abs(p.r-e.r.target);
 const d=raw(e.q)-raw(e.p);
 return Math.abs(d)<1e-10?'変化なし':d<0?'改善':'悪化'
}
function wholeErrorText(e){
 const p=e.q;
 if(e.problem)return e.problem;
 if(e.goal)return '許容範囲外の差 '+wholeLoss(e,p)+'件（総差 '+tableGap(p.t,e.goal)+'件）';
 if(p.reason)return p.reason;
 if(e.kind==='群別平均'){
 const goals=new Map(e.r.means);
 return '最大 '+fmt(p.groups.reduce((s,h)=>h.n?Math.max(s,Math.abs(h.mean-goals.get(h.label))):s,0))
 }
 return fmt(Math.abs(p.r-e.r.target))
}

function wholePreview(w){
 const z=w.result;
 const selectedEdge=w.edges.find(e=>e.r.id===w.singleId);
 const summary=selectedEdge?'<h3>'+esc(linkTitle(selectedEdge.r))+' ・ 調整プレビュー</h3>'+
 table(['指標','目標','調整前','調整後','判定'],[[selectedEdge.kind,wholeGoal(selectedEdge.r),wholeValue(selectedEdge.r,selectedEdge.p),wholeValue(selectedEdge.r,selectedEdge.q),selectedEdge.problem||flexState(selectedEdge,selectedEdge.q)]])+
 (selectedEdge.goal&&!selectedEdge.problem?'<p>セル件数差の絶対値の合計　'+tableGap(selectedEdge.p.t,selectedEdge.goal)+' → '+tableGap(selectedEdge.q.t,selectedEdge.goal)+'</p>':'')+
 wholeDetails(selectedEdge)+'<p>変更 '+z.plans.length+' 列 ／ '+catSum(z.plans.map(p=>p.count))+' セル'+(w.edges.length>1?'　ほかの関係も合わせて調整しています。':'')+'</p>':'';
 $('wholeBody').innerHTML=summary+(w.generated?'<p class="warn">生成した候補との比較です。適用時は生成結果も反映します。</p>':'')+
 (selectedEdge?'<details><summary>すべての関係・分布の変化・探索の詳細</summary>':'')+
 '<h3>プレビュー ・ '+z.reason+'</h3><div class="jointMetrics"><div>対象 '+z.total+' 件　'+(w.rebuild?'目標達成 ':'必須条件達成 ')+z.hits+' ／ 未達 '+(z.total-z.hits)+'</div><div>初回探索の損失 '+fmt(z.initial)+' → '+fmt(z.best)+'</div><div>'+z.tries+' 回 ・ '+Math.round(z.elapsed)+' ms ・ 再探索 '+z.restarts+' 回</div><div>変更 '+z.plans.length+' 列 ／ '+catSum(z.plans.map(p=>p.count))+' セル</div></div>'+
 diagnostics(w)+naturalPreview(w)+impactPreviewPanels()+flexReport(w,z)+
 table(['関係','指標','優先度','目標','調整前','調整後','効果量','元の指定値','誤差の変化','調整後の誤差','許容誤差'],w.edges.map(e=>[linkTitle(e.r),e.kind,priorityName(e.previousWeight),wholeGoal(e.r),wholeValue(e.r,e.p),wholeValue(e.r,e.q),effectText(e.r,e.q),flexState(e,e.q),wholeChange(e),wholeErrorText(e),e.goal?'±'+wholeTol(e.r)+'%':wholeTol(e.r)]))+
 w.edges.filter(e=>e!==selectedEdge).map(wholeDetails).join('')+(selectedEdge?'</details>':'')+
 [...w.notices,...wholeCheck(w).warnings].map(s=>'<p class="warn">'+esc(s)+'</p>').join('')+
 (z.hits<z.total?'<p>目標の競合、型や上下限、探索時間などにより未達が残る場合があります。最良候補は実現限界を示すものではありません。</p>':'')+
 '<h3>適用後の扱い</h3><p>独立生成を維持すると再生成で調整結果が失われます。対象外の関係も変化することがあります。</p>'+
 z.plans.map(p=>'<div class="jointChange">'+esc(p.v.name)+'　'+p.count+' セル '+(locked(p.v)?'固定値を更新':'<select id="wf'+p.j+'"><option value="fix">調整後の値を固定</option><option value="keep" selected>独立生成を維持</option></select>')+'</div>').join('')+'<p class="warn" id="wholeError"></p>';
 bindDiagnostics(w);bindNaturalPreview(w);showRecordChanges(w);
 wholeImpacts(w).catch(err=>{if(whole===w&&$('impactSummary'))$('impactSummary').textContent=err.message});
 $('wholeFoot').innerHTML='<button onclick="wholeSetup()">条件を変更</button><span class="grow"></span><button onclick="closeWhole()">キャンセル</button><button id="wholeApply" class="primary" onclick="commitWhole()" '+(!allowsPartialTable(w)&&!w.generated&&!z.plans.length&&!wholeTargetsChanged(w)?'disabled':'')+'>変更を適用</button>';
 const failed=w.rebuild?[]:missingMedium(w);
 if(failed.length){
 const partial=allowsPartialTable(w);
 if(!partial)$('wholeApply').disabled=true;
 const message=partial?'効果量・水準ごとの件数・組み合わせの条件に未達があります。変更候補は適用できます。':'効果量・水準ごとの件数・指定した組み合わせの条件を満たさないため適用できません。';
 $('wholeBody').insertAdjacentHTML('afterbegin','<p class="warn">'+message+esc(failed.join('、'))+'。</p>')
 }
 $('wholeDialog').scrollTop=0
}
function commitWhole(){
 const w=whole;
 try{
 checkWholeSource(w);
 if(!w.rebuild&&!allowsPartialTable(w)&&missingMedium(w).length)throw Error('全対象で効果量「中」以上・各水準5件以上が必要です。');
 for(const p of w.result.plans){
 const n=w.nodes.find(n=>n.j===p.j);
 verifyFlex(n,p.after)
 }
 const changes=w.result.plans.map(p=>({p,freeze:locked(p.v)||$('wf'+p.j).value==='fix'}));
 const links=w.edges.filter(e=>e.previousWeight).map(e=>e.r.id);
 applyColumns(changes,links,w.generated?w.source:null);
 if(!changes.length&&!w.generated){record();showAdjustmentResults(links)}
 finishWhole(w)
 }catch(e){$('wholeError').textContent=e.message}
}
