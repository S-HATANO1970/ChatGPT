'use strict';
// 全体調整の許可は生成方法から独立させる。旧形式の moves は交換許可として読む。
const policies={relation:'関係優先',balanced:'分布にも配慮',strict:'並べ替えのみ'};
const permissions=['変更禁止','並べ替えのみ','値の変更可'];
// 変更許可は生成条件から独立させ、調整開始時の列を基準にする。
const ruleDefaults={lower:true,upper:true,mean:25,sd:null,legacy:false};
function readRules(rows=[]){
 if(!Array.isArray(rows)||!rows.every(row=>Array.isArray(row)&&named(row[0])&&row[1]&&
 ['lower','upper','legacy'].every(k=>typeof row[1][k]==='boolean')&&
 ['mean','sd'].every(k=>row[1][k]===null||finite(row[1][k])&&row[1][k]>=0)&&
 [0,1,2].includes(row[1].access)))throw Error('関連調整の変更許可が不正です。');
 return rows
}
function adjustmentRule(id){
 const saved=new Map(globalOptions.rules).get(id);
 const access=globalOptions.permissions?.find(p=>p[0]===id)?.[1]??saved?.access??2;
 return {...ruleDefaults,...saved,access}
}
function changeAdjustment(key,value){
 const v=selected(),r=adjustmentRule(v.id);
 if(typeof value==='number'&&(!finite(value)||value<0)){editor();return}
 record();
 if(key==='reset')Object.assign(r,ruleDefaults,{access:2});
 else r[key]=value;
 const rules=new Map(globalOptions.rules);
 rules.set(v.id,r);globalOptions.rules=[...rules];
 const p=globalOptions.permissions?.find(p=>p[0]===v.id);
 if(p){p[1]=r.access;p[2]=true}
 const y=$('editor').scrollTop;
 editor();$('editor').scrollTop=y
}
function adjustmentForm(v){
 if(v.identifier)return '';
 const r=adjustmentRule(v.id),numeric=quantitative(v);
 const toggle=(key,label)=>`<label class="row"><input type="checkbox" ${r[key]?'checked':''} onchange="changeAdjustment('${key}',this.checked)">${label}</label>`;
 const band=(key,label,initial)=>`<label>${label}<select onchange="changeAdjustment('${key}',this.value==='free'?null:+this.value)">
 <option value="0" ${r[key]===0?'selected':''}>固定</option>
 <option value="${initial}" ${r[key]>0?'selected':''}>許容幅を指定</option>
 <option value="free" ${r[key]===null?'selected':''}>自由</option></select></label>
 ${r[key]>0?`<label>±（%）<input type="number" min="0" step="any" value="${r[key]}" onchange="changeAdjustment('${key}',this.valueAsNumber)"></label>`:''}`;
 return `<section class="adjustRules"><h3>関連調整時の変更許可</h3>
 <select aria-label="関連調整時の変更許可" onchange="changeAdjustment('access',+this.value)">${permissions.map((s,i)=>`<option value="${i}" ${r.access===i?'selected':''}>${i===1?(numeric?'並べ替えのみ（分布固定）':'並べ替えのみ（件数固定）'):s}</option>`).join('')}</select>
 ${r.access!==2?'':numeric?toggle('legacy','平均・実測最小・最大を固定')+(r.legacy?'':`
 <div class="grid">${toggle('lower','下限値を守る')}${toggle('upper','上限値を守る')}</div>
 <div class="grid">${band('mean','平均値',25)}</div><div class="grid">${band('sd','標準偏差',10)}</div>
 <small>指定のない上下限は調整前の最小・最大を使います。平均の許容幅は上下限の差、標準偏差は調整前の標準偏差に対する割合です。分布形状は自由です。</small>`):'<small>カテゴリー別件数を変更できます。</small>'}
 <p><small>全体調整の開始時を基準にします。欠損位置は維持します。</small></p>
 <button onclick="changeAdjustment('reset')">変更許可を初期値に戻す</button></section>`
}
function numericLimits(n){
 const {v,orig,rule:r}=n,s=stats(v,orig);
 if(!s.n)return;
 const [lower,upper]=flexBounds(v);
 const lo=lower??s.min,hi=upper??s.max;
 n.lo=r.lower?lo:-Infinity;n.hi=r.upper?hi:Infinity;
 n.center=s.mean;n.spread=s.sd||0;
 if(r.legacy){
 n.anchor=existingRange(n);
 n.lo=Math.max(lower??-Infinity,s.min);n.hi=Math.min(upper??Infinity,s.max);
 return
 }
 const width=r.mean===null?Infinity:Math.max(0,hi-lo)*r.mean/100;
 n.meanLow=s.mean-width;n.meanHigh=s.mean+width;
 const delta=r.sd===null?Infinity:n.spread*r.sd/100;
 n.sdLow=Math.max(0,n.spread-delta);n.sdHigh=n.spread+delta;
 n.ids=orig.flatMap((x,i)=>x===null?[]:[i])
}
function ruleMoments(n,col){
 let mean=0,sum=0,k=0;
 for(const i of n.ids){
 const d=+col[i]-mean;mean+=d/++k;sum+=d*(+col[i]-mean)
 }
 return [mean,k>1?Math.sqrt(Math.max(0,sum/(k-1))):0]
}
function meetsMoments(n,mean,sd){
 const eps=64*Number.EPSILON*Math.max(1,Math.abs(mean),sd)*Math.sqrt(n.ids.length);
 return mean>=n.meanLow-eps&&mean<=n.meanHigh+eps&&sd>=n.sdLow-eps&&sd<=n.sdHigh+eps
}
function projectAdjustment(n,col){
 if(n.anchor)return restoreRange(n,col);
 if(!n.ids)return true;
 // 平均・標準偏差を許容区間へ投影。上下限で飽和した場合は再計算する。
 for(let pass=0;pass<12;pass++){
 const [mean,sd]=ruleMoments(n,col);
 if(meetsMoments(n,mean,sd))return true;
 const target=Math.max(n.meanLow,Math.min(n.meanHigh,mean));
 const tick=n.v.type==='integer'?1:10**-(n.v.digits??n.v.displayDigits??12);
 const margin=Math.min(tick/2,(n.sdHigh-n.sdLow)/2);
 const goal=sd<n.sdLow?n.sdLow+margin:sd>n.sdHigh?n.sdHigh-margin:sd;
 const scale=sd?goal/sd:1;
 let carry=0,changed=false;
 for(const i of n.ids){
 const raw=target+(+col[i]-mean)*scale+carry;
 const next=numericProposal(n,raw);
 carry=Math.max(n.lo,Math.min(n.hi,raw))-next;
 if(next!==+col[i])changed=true;
 col[i]=next
 }
 if(!changed)return false
 }
 return meetsMoments(n,...ruleMoments(n,col))
}
function flexBounds(v){
 const explicit=k=>v.observedBounds?.[k]===v[k]?null:v[k];
 return locked(v)?v.limits||[null,null]:[explicit('min')??null,explicit('max')??null]
}
// 既存列では最小・最大を実際に出現させ、残りの値で合計を合わせる。
// 大きな共通オフセットの影響を避けるため、最小値からの差を補償加算する。
function offsetSum(col,ids,lo){
 let sum=0,correction=0;
 for(const i of ids){
 const delta=(+col[i]-lo)-correction,next=sum+delta;
 correction=(next-sum)-delta;sum=next
 }
 return sum
}
function existingRange(n){
 const ids=n.orig.flatMap((x,i)=>x===null?[]:[i]);
 if(!ids.length)return null;
 const {min,max,mean}=stats(n.v,n.orig),sum=offsetSum(n.orig,ids,min);
 const epsilon=n.v.type==='integer'?0:32*Number.EPSILON*Math.max(Math.abs(sum),max-min);
 return {ids,min,max,mean,sum,epsilon}
}
function keepsRange(n,col){
 const {ids,min,max,sum,epsilon}=n.anchor;
 let low=Infinity,high=-Infinity;
 for(const i of ids){
 if(col[i]===null)return false;
 low=Math.min(low,+col[i]);high=Math.max(high,+col[i])
 }
 return low===min&&high===max&&Math.abs(offsetSum(col,ids,min)-sum)<=epsilon
}
// 生成した連続値は端数を次の行に繰り越して、列合計と指定桁数を両立させる。
function roundGenerated(n,col){
 if(n.existing||!integer(n.v.digits))return keepsRange(n,col);
 const {ids,min,max,sum}=n.anchor,scale=10**n.v.digits;
 if(![min,max,sum].every(x=>Number.isSafeInteger(Math.round(x*scale))&&Math.abs(x*scale-Math.round(x*scale))<1e-6))return keepsRange(n,col);
 let carry=0;
 for(const i of ids){
 if(col[i]===min||col[i]===max)continue;
 const raw=col[i]*scale+carry,tick=Math.round(raw);
 carry=raw-tick;col[i]=tick/scale
 }
 return keepsRange(n,col)
}
function restoreRange(n,col){
 const {ids,min,max,sum,epsilon}=n.anchor;
 if(keepsRange(n,col))return roundGenerated(n,col);
 if(min===max)return false;
 let low=ids[0],high=ids[0];
 for(const i of ids){
 if(+col[i]<+col[low])low=i;
 if(+col[i]>=+col[high])high=i
 }
 col[low]=min;col[high]=max;
 const free=ids.filter(i=>i!==low&&i!==high);
 // 同じ補正を配り、端に達したセルを次の配分から外す。
 for(let k=0;k<16;k++){
 const gap=sum-offsetSum(col,ids,min);
 if(Math.abs(gap)<=epsilon)break;
 const active=free.filter(i=>gap>0?+col[i]<max:+col[i]>min);
 if(!active.length)break;
 const shift=gap/active.length;
 if(n.v.type==='integer'&&Math.abs(shift)<1){
 for(let j=0;j<Math.abs(gap);j++)col[active[j]]=+col[active[j]]+Math.sign(gap);
 break
 }
 for(const i of active)col[i]=Math.max(min,Math.min(max,+col[i]+(n.v.type==='integer'?Math.trunc(shift):shift)))
 }
 let gap=sum-offsetSum(col,ids,min);
 for(const i of free){
 if(Math.abs(gap)<=epsilon)break;
 const old=+col[i],next=Math.max(min,Math.min(max,old+gap));
 gap-=next-old;col[i]=next
 }
 return roundGenerated(n,col)
}
function distRef(v,col){
 if(quantitative(v)){
 const [mean,sd]=theory(v);
 return {mean:mean??0,sd:sd??0}
 }
 const s=stats(v,col);
 return {rates:s.levels.map(h=>[String(h.label),h.p??0])}
}
function initFlex(w,o){
 w.naturalWeight=o.naturalWeight??0;
 w.policy=o.policy??(o.moves?'strict':'relation');w.tols=o.tols?.slice()||[10,10,5];
 const prefs=new Map(o.permissions?.map(x=>[x[0],x])??o.moves?.map(([id,on])=>[id,[id,+on,true]]));
 for(const n of w.nodes){
 const {v,orig}=n,p=prefs?.get(v.id);
 n.rule=adjustmentRule(v.id);
 n.can=!n.issue&&!v.identifier;n.permission=n.can?p?.[1]??n.rule.access:0;n.custom=!!p?.[2];
 if(!n.can)continue;
 n.existing=v.origin==='csv'||locked(v)||w.rebuild&&quantitative(v)&&w.base.design.variables.some(old=>old.id===v.id&&old.type===v.type);
 if(!n.existing)n.ref=distRef(v,orig);
 if(quantitative(v)){
 numericLimits(n);
 if(v.type==='integer'){n.lo=Math.ceil(n.lo);n.hi=Math.floor(n.hi)}
 }else{
 n.labels=groupLabels(v,orig);
 n.values=new Map(n.labels.map(k=>[k,v.type==='binary'?+k:v.type==='ordinal'?ordinalValue(k):k]));
 for(const x of orig)if(x!==null)n.values.set(catKey(v,x),x)
 }
 }
 configureFlex(w);return w
}
function configureFlex(w){
 for(const n of w.nodes){n.access=n.can?Math.min(n.permission,w.policy==='strict'?1:2):0;n.move=!!n.access}
 for(const e of w.edges){e.flex=w.policy!=='strict';refreshWholeEdge(e)}
}
function tableIssue(e,q){
 if(q.n!==e.p.n)return '目標表の総数が有効ペア数と異なります。';
 for(const [n,k] of [[e.a,'R'],[e.b,'C']]){
 if(n.access!==2&&!catSame(q[k],e.p[k]))return n.v.name+' の件数変更を許可してください。';
 
 }
 return ''
}
function refreshWholeEdge(e){
 e.w=e.previousWeight;
 strictEdge(e);
 const {p,r,a,b}=e;
 if(e.kind==='目標表')return;
 if(!e.flex||a.issue||b.issue||!(p.n>=2)||p.large)return;
 if(a.access!==2&&b.access!==2)return;
 e.warning='';e.problem='';
 if(isCat(r)){
 if([a,b].some((n,i)=>n.labels.length<2||(n.access!==2&&(i?p.J:p.I).length<2)))e.problem='両軸に2カテゴリー以上必要です。'
 }else if(isGroup(r)){
 if(p.groups.length<2||a.access!==2&&p.groups.filter(h=>h.n).length<2)e.problem='有効群が不足しています。';
 if(b.access!==2&&!p.all.sd)e.problem='測定列に変動が必要です。';
 if(e.kind==='群別平均'){
 if(groupMismatch(r,p))e.problem='目標平均を再設定してください。';
 if(r.means.some(([,x])=>x<b.lo-r.meanTolerance||x>b.hi+r.meanTolerance))e.warning='目標平均が指定上下限を超えます。'
 if(b.ids&&p.n===b.ids.length&&(r.means.every(([,x])=>x>b.meanHigh+r.meanTolerance)||r.means.every(([,x])=>x<b.meanLow-r.meanTolerance)))e.warning+=' 全群の目標が全体平均の許容範囲の同じ側にあります。平均の許容幅を広げてください。';
 if(b.anchor&&p.n===b.anchor.ids.length&&[1,-1].some(sign=>r.means.every(([,x])=>(x-b.anchor.mean)*sign>r.meanTolerance)))e.warning+=' すべての目標群平均が維持する全体平均の同じ側にあります。全群の同時達成はできません。'
 }
 }else{
 if([a,b].some(n=>n.access!==2&&!standardized(n.orig.filter((x,i)=>x!==null&&(n===a?b:a).orig[i]!==null).map(Number))))e.problem='定数列の値変更が必要です。';
 if(p.n===2)e.warning='2ペアの相関は ±1 に限られます。'
 }
 if([a,b].some(n=>quantitative(n.v)&&n.lo>=n.hi))e.problem='最小値と最大値が同じため変動を作れません。';
 if(p.reason&&!e.problem)e.warning+=' 初期状態は算出不可。再構成を試みます。';
 e.w=e.problem?0:e.previousWeight
}
function policyUI(w){
 return '<div class="row"><strong>調整方針</strong><select id="policy" onchange="whole.policy=this.value;resetPolicy()">'+Object.entries(policies).map(([k,t])=>'<option value="'+k+'" '+(k===w.policy?'selected':'')+'>'+t+'</option>').join('')+'</select><span>'+({relation:'優先度に応じた達成数を重視します。固定列も含めて値や比率を再構成できます。',balanced:'関係の誤差と分布のずれを併せて評価します。',strict:'既存値の集合と有効ペア内の分布を維持します。'})[w.policy]+'</span></div>'
}
function permissionUI(w){
 return '<h3>変数ごとの変更許可</h3><p>「値の変更可」では変数の詳細で指定した上下限・平均・標準偏差の条件を守ります。識別用と欠損位置は維持します。個別指定は方針を切り替えても保持し、並べ替えのみでは値変更を停止します。</p><div class="row">'+permissions.map((s,i)=>'<button '+(i===2&&w.policy==='strict'?'disabled':'')+' onclick="wholeAll('+i+')">すべて'+s+'</button>').join('')+'</div><div class="jointNodes">'+w.nodes.map((n,i)=>'<label style="display:grid"><span>'+esc(n.v.name)+' ・ '+esc(n.issue||(n.v.identifier?'識別用':locked(n.v)?'固定':'独立生成'))+'</span><select class="wholeVar" '+(n.can?'':'disabled')+' onchange="whole.nodes['+i+'].permission=+this.value;whole.nodes['+i+'].custom=true;resetPolicy()">'+permissions.map((s,k)=>'<option value="'+k+'" '+(n.access===k?'selected':'')+(k===2&&w.policy==='strict'?' disabled':'')+'>'+s+'</option>').join('')+'</select></label>').join('')+'</div>'+
 rangeReport(w,false)+(w.nodes.some(n=>n.ref)?'<details><summary>新規の独立生成列だけに使う分布目標</summary><p>CSV・固定列は分布評価の対象外です。基準SDが0の場合は1を使用します。</p><button onclick="for(const n of whole.nodes)if(n.ref)n.ref=distRef(n.v,n.orig);resetPolicy()">現在の分布・生成設定から目標を再取得</button>'+table(['列','分布目標'],w.nodes.filter(n=>n.ref).map(({v,ref})=>[v.name,ref.rates?ref.rates.map(([k,p])=>k+' '+pct(p)).join(' ／ '):'平均 '+fmt(ref.mean)+' ・ SD '+fmt(ref.sd)]))+'<div class="row">'+['平均（SDの%）','標準偏差（SDの%）','比率（ポイント）'].map((s,i)=>'<label>'+s+'<input class="wholeNumber" type="number" min="0.01" step="0.01" required value="'+numberField(w.tols[i])+'" oninput="whole.tols['+i+']=this.valueAsNumber;wholeNotice()"></label>').join('')+'</div></details>':'')
}
function resetPolicy(){
 const y=$('wholeDialog').scrollTop;
 configureFlex(whole);wholeSetup();$('wholeDialog').scrollTop=y
}
function wholeCheck(w){
 const x=strictCheck(w);
 for(const e of w.edges)if(e.previousWeight){
 if(e.kind==='目標表')continue;
 const issue=directionIssue(e.r,e.p);
 if(issue){x.error=linkTitle(e.r)+'　'+issue;return x}
 const required=5*Math.max(e.a.labels?.length||0,e.b.labels?.length||0);
 if(required&&e.p.n<required&&!w.rebuild&&!allowsPartialTable(w)){
 x.error=linkTitle(e.r)+' は各水準5件に有効ペアが最低'+required+'件必要です（現在'+e.p.n+'件）。サンプルサイズや欠損数を見直してください。';
 return x
 }
 }
 const conflict=w.nodes.find(n=>n.anchor&&n.access===2&&n.edges.length&&(n.lo>n.anchor.min||n.hi<n.anchor.max));
 if(conflict){x.error=conflict.v.name+' の指定上下限と既存の最小・最大が矛盾しています。上下限を確認してください。';return x}
 const invalid=w.nodes.find(n=>n.move&&quantitative(n.v)&&n.orig.some(x=>x!==null&&(+x<n.lo||+x>n.hi)));
 if(invalid&&invalid.access===1){x.error=invalid.v.name+' に指定上下限外の値があります。値の変更を許可するか生成し直してください。';return x}
 if(w.policy==='strict'){
 for(const e of w.edges)if(e.problem)x.warnings.push(linkTitle(e.r)+'　対象外 ・ '+e.problem);
 return x
 }
 x.warnings=triangleChecks(x.active.filter(e=>!e.p.reason));
 if(w.rebuild){
 const margins=new Map();
 for(const e of x.active)if(e.goal&&e.p.n===w.source.design.size){
 const q=catStats(e.p.A,e.p.B,e.goal);
 for(const [n,counts] of [[e.a,q.R],[e.b,q.C]]){
 const previous=margins.get(n);
 if(previous&&!catSame(previous.counts,counts))x.warnings.push(linkTitle(previous.edge.r)+' と '+linkTitle(e.r)+' で「'+n.v.name+'」の目標合計が異なります。両方の表を同時に完全一致させることはできません。');
 else if(!previous)margins.set(n,{counts,edge:e})
 }
 }
 }
 for(const n of w.nodes)if(n.move&&n.edges.length)n.eligible=n.orig.filter(v=>v!==null).length;
 for(const e of w.edges){
 if(e.problem||e.warning)x.warnings.push(linkTitle(e.r)+'　'+(e.problem||e.warning));
 if(e.w&&!e.a.move&&!e.b.move&&stateOf(e.r,e.p)!=='目標達成')x.warnings.push(linkTitle(e.r)+' は両端が変更禁止です。')
 }
 x.error=!x.active.length?'有効な関係を選択してください。':!w.nodes.some(n=>n.eligible)?'変更できる列を指定してください。':'';
 return x
}
