'use strict';
globalThis.Cleaning=(()=>{
const missing=x=>['','NA','N/A','NULL','-'].includes(x)||(typeof x==='string'&&!x.trim());
const numeric=x=>!missing(x)&&String(x).trim()!==''&&Number.isFinite(+x);
const norm=x=>x.normalize('NFKC').trim().replace(/\s+/g,' ');
const fmt=x=>Number.isFinite(x)?x.toFixed(2):'—';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const csv=rows=>rows.map(r=>r.map(x=>'"'+String(x).replaceAll('"','""')+'"').join(',')).join('\r\n');
function parse(s){
 const rows=[];DataWorksCSV.parse(s,',',r=>rows.push(r));
 const names=rows.shift();
 if(!names||!rows.length||names.length>100||rows.length>20000||rows.length*names.length>500000||rows.some(r=>r.length!==names.length))throw Error('履歴の行数・列数を確認してください。');
 return {names,rows};
}
function replay(log,data){
 const d=data?{names:data.names.slice(),rows:data.rows.map(r=>r.slice())}:parse(log.base);
 for(const s of log.steps.slice(0,log.at)){
   if(s.add){
     if(d.names.length>=100||!Array.isArray(s.add)||s.add.length!==d.rows.length||s.add.some(x=>typeof x!=='string')||typeof s.name!=='string'||!Number.isInteger(s.pos)||s.pos<0||s.pos>d.names.length)throw Error('追加列の履歴が不正です。');
     d.names.splice(s.pos,0,s.name);
     d.rows.forEach((r,i)=>r.splice(s.pos,0,s.add[i]));
   }
   for(const [i,j,x] of s.edits||[]){
     if(!Number.isInteger(j)||j<0||j>=d.names.length||!Number.isInteger(i)||typeof x!=='string')throw Error('変更履歴が不正です。');
     d.rows[i][j]=x;
   }
   if(s.drop){const drop=new Set(s.drop);d.rows=d.rows.filter((_,i)=>!drop.has(i));}
 }
 return d;
}
function push(log,s){log.steps.splice(log.at);log.steps.push(s);log.at++;}
function stat(a){
 const x=a.filter(numeric).map(Number).sort((a,b)=>a-b),n=x.length;
 const q=p=>{const k=p*(n-1),i=Math.floor(k);return x[i]+(k-i)*((x[i+1]??x[i])-x[i]);};
 const mean=x.reduce((t,v)=>t+v,0)/n;
 return {x,n,q,mean,sd:n>1?Math.sqrt(x.reduce((t,v)=>t+(v-mean)**2,0)/(n-1)):NaN};
}
function fill(a,op){
 const v=a.filter(x=>!missing(x));
 if(!v.length)throw Error('補完に使える値がないグループがあります。');
 if(op==='mode'){
   const counts=new Map();for(const x of v)counts.set(x,(counts.get(x)||0)+1);
   return [...counts].sort((a,b)=>b[1]-a[1])[0][0];
 }
 if(!v.every(numeric))throw Error('平均・中央値には数値が必要です。');
 const s=stat(v);return String(op==='mean'?s.mean:s.q(.5));
}
function convert(x,p){
 const t=norm(x);
 switch(p.op){
 case 'trim':return x.trim().replace(/\s+/g,' ');
 case 'norm':return t;
 case 'lower':return t.toLowerCase();
 case 'upper':return t.toUpperCase();
 case 'replace':if(!p.find)throw Error('検索文字を入力してください。');return x.replaceAll(p.find,()=>p.value);
 case 'date':{
   const m=t.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/);
   if(!m)return null;
   const iso=[m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-');
   return Number.isFinite(Date.parse(iso))&&new Date(iso).toISOString().startsWith(iso)?iso:null;
 }
 case 'number':case 'extract':case 'scale':{
   const z=t.replace(/^[¥￥$]/,'').replace(/(?<=\d),(?=\d{3}(?:,|\D|$))/g,'');
   const v=p.op==='extract'?z.match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/)?.[0]:z.replace(/(?:%|[a-zA-Z一-龠]+)$/,'').trim();
   if(v==null||!numeric(v))return null;
   const y=p.op==='scale'?+v*+p.factor:p.op==='number'&&t.endsWith('%')?+v/100:+v;
   return Number.isFinite(y)?String(y):null;
 }
 default:return p.value;
 }
}
function bounds(a,p){
 const s=stat(a),k=+p.factor;
 if(p.detect==='range'||p.kind==='invalid'){
   const lo=p.min===''?-Infinity:+p.min,hi=p.max===''?Infinity:+p.max;
   if(!(lo<=hi)||(!p.min&&!p.max&&!p.allowed&&!p.integer))throw Error('範囲または条件を指定してください。');
   return [lo,hi];
 }
 if(!(k>0)||p.detect==='pct'&&k>=50)throw Error('倍率は正、両端の割合は0～50%の間で指定してください。');
 if(p.detect==='pct')return [s.q(k/100),s.q(1-k/100)];
 if(p.detect==='sd')return [s.mean-k*s.sd,s.mean+k*s.sd];
 const w=k*(s.q(.75)-s.q(.25));return [s.q(.25)-w,s.q(.75)+w];
}
function test(x,op,y){
 switch(op){
 case '=':return x===y;case '≠':return x!==y;case '含む':return x.includes(y);case '欠損':return missing(x);
 default:return numeric(x)&&numeric(y)&&({'>':+x>+y,'<':+x<+y,'≥':+x>=+y,'≤':+x<=+y})[op];
 }
}
function plan({rows,names},p){
 const {kind,j,op}=p,a=rows.map(r=>r[j]),hits=[],fails=[],notes=new Map(),values=new Map();
 let range;
 if(kind==='dup'){
   if(!p.duplicateScope&&!p.keys.length)throw Error('照合する列を選んでください。');
   const groups=new Map();
   const indices=p.duplicateScope?.indices??rows.keys();
   for(const i of indices){
     const key=JSON.stringify(p.duplicateScope?p.duplicateScope.columns.map(v=>v.values[i]):p.keys.map(k=>rows[i][k]));
     if(!groups.has(key))groups.set(key,[]);
     groups.get(key).push(i);
   }
   for(const g of groups.values())if(g.length>1)for(const i of g){
     hits.push(i);notes.set(i,'組 '+(g[0]+1)+(i===g[0]?'（先頭）':i===g.at(-1)?'（末尾）':''));
     values.set(i,op==='last'?i!==g.at(-1):i!==g[0]);
   }
 }else{
   if(['out','invalid'].includes(kind)&&p.detect!=='manual')range=bounds(a,p);
   const allowed=p.allowed?.split(',').map(x=>x.trim()),codes=p.codes?.split(',').map(x=>x.trim());
   const groups=new Map(),cache=new Map();
   const key=i=>p.group===''?'':rows[i][+p.group];
   if(kind==='missing')a.forEach((x,i)=>{if(!groups.has(key(i)))groups.set(key(i),[]);groups.get(key(i)).push(x);});
   let left=-1,right=0;
   a.forEach((x,i)=>{
     let y=p.value;
     if(kind==='filter'){
       const match=p.rules.map(([j,o,v])=>test(rows[i][j],o,v));
       if(!(p.join==='AND'?match.every(Boolean):match.some(Boolean)))return;
     }else if(kind==='missing'){
       if(op==='blank'){if(!p.codes||!codes.includes(x))return;}
       else if(!missing(x)||(op==='na'&&x==='NA'))return;
       if(['mean','median','mode'].includes(op)){
         if(!cache.has(key(i)))cache.set(key(i),fill(groups.get(key(i)),op));y=cache.get(key(i));
       }
       if(op==='linear'){
         if(i>0&&!missing(a[i-1]))left=i-1;
         const l=left;
         right=Math.max(i+1,right);while(right<a.length&&missing(a[right]))right++;
         if(l<0||right===a.length||!numeric(a[l])||!numeric(a[right])){fails.push(i);return;}
         y=String(+a[l]+(a[right]-a[l])*(i-l)/(right-l));
       }
     }else if(kind==='out'&&p.detect==='manual'){
       y=op==='value'&&p.value===''?x:p.value;
     }else if(missing(x))return;
     else if(range){
       const bad=p.allowed&&!allowed.includes(x)||p.integer&&(!numeric(x)||!Number.isInteger(+x));
       if(!bad&&(!numeric(x)?kind==='out'||(!p.min&&!p.max):+x>=range[0]&&+x<=range[1]))return;
       if(op==='cap')y=String(Math.max(range[0],Math.min(range[1],+x)));
     }else{
       if(op==='merge'&&!p.levels.includes(x))return;
       y=convert(x,p);if(y===null){fails.push(i);return;}if(y===x)return;
     }
     hits.push(i);values.set(i,op==='blank'||op==='na'||y===''?'NA':y);
   });
 }
 const selected=new Set(p.detect==='manual'?[]:hits.filter(i=>kind!=='dup'||op==='flag'||values.get(i)));
 return {hits,selected,fails,values,notes,range};
}
function change(d,p,c){
 const {selected,values}=c,s={};
 if(p.op==='flag'){
   s.name=d.names[p.j]+'_確認';while(d.names.includes(s.name))s.name+='_';
   s.pos=d.names.length;s.add=d.rows.map((_,i)=>selected.has(i)?'1':'0');
 }else if(['drop','keep','first','last'].includes(p.op)){
   s.drop=d.rows.flatMap((_,i)=>selected.has(i)!==(p.op==='keep')?[i]:[]);
 }else s.edits=[...selected].filter(i=>values.get(i)!==d.rows[i][p.j]).map(i=>[i,p.j,values.get(i)]);
 s.count=s.drop?.length??s.edits?.length??selected.size;
 return s;
}

const kinds={missing:'欠損値',out:'外れ値',text:'表記ゆれ',dup:'重複行',invalid:'不正値',format:'形式の修正',filter:'行の抽出'};
const ops={na:'NAに統一（欠損値として明示）',blank:'指定した値をNAに変更',mean:'平均値',median:'中央値',mode:'最頻値（同率は先頭）',linear:'線形補間（行順）',value:'指定値に変更',drop:'行を除外',keep:'該当行を残す',flag:'フラグ列を追加',cap:'上下限に置換',norm:'全半角・空白統一（NFKC）',trim:'空白整理',lower:'英小文字',upper:'英大文字',merge:'選択カテゴリを統合',replace:'検索・置換',first:'先頭を残す',last:'末尾を残す',number:'数値化（単位除去・%は÷100）',extract:'最初の数値を抽出',scale:'単位換算（倍率）',date:'日付を YYYY-MM-DD に統一'};
const menu={missing:'na blank drop mean median mode value linear flag',out:'cap blank value drop flag',invalid:'value blank drop flag',dup:'first last flag',text:'norm trim lower upper merge replace',format:'number extract scale date',filter:'keep drop flag'};
kinds.rare='低頻度カテゴリ';
ops.review='カテゴリ別に確認';
menu.rare='review';
function frequencies(a){
 const groups=new Map();
 a.forEach((x,i)=>{
   if(missing(x))return;
   if(!groups.has(x))groups.set(x,{x,rows:[],key:norm(x).toLowerCase()});
   groups.get(x).rows.push(i);
 });
 return [...groups.values()];
}
function distance(a,b){
 if(a===b)return 0;
 if(a.length>80||b.length>80||Math.abs(a.length-b.length)>2)return Infinity;
 const x=Array.from(a),y=Array.from(b);
 if(Math.min(x.length,y.length)<2||/^\d+$/.test(a+b))return Infinity;
 let prev=Array.from({length:y.length+1},(_,i)=>i);
 for(let i=1;i<=x.length;i++){
   const row=[i];
   for(let k=1;k<=y.length;k++)row.push(Math.min(prev[k]+1,row[k-1]+1,prev[k-1]+Number(x[i-1]!==y[k-1])));
   prev=row;
 }
 const n=prev[y.length];
 return n<= (Math.max(x.length,y.length)>=7?2:1)?n:Infinity;
}
function rarePlan(a,limit,percent){
 if(!(limit>0)||!Number.isFinite(limit)||(percent?limit>100:!Number.isInteger(limit)))throw Error('件数は正の整数、割合は0より大きく100以下で指定してください。');
 const levels=frequencies(a),total=levels.reduce((n,g)=>n+g.rows.length,0);
 const hits=levels.filter(g=>percent?100*g.rows.length<=limit*total:g.rows.length<=limit);
 const targets=levels.filter(g=>g.rows.length>1);
 function suggest(g){
   if(!g.matches)g.matches=targets.filter(t=>t.rows.length>g.rows.length)
     .map(t=>({t,score:distance(g.key,t.key)})).filter(m=>Number.isFinite(m.score))
     .sort((a,b)=>a.score-b.score||b.t.rows.length-a.t.rows.length).slice(0,3).map(m=>m.t);
   return g.matches;
 }
 return {hits,total,levels,suggest,selected:new Set(),values:new Map(),fails:[]};
}
function columnIssues(a,variable,j){
 const result=[];
   const {name,type,isIdentifier:id}=variable;
   const v=a.filter(x=>!missing(x)),u=new Set(v);
   const add=(kind,t)=>result.push({kind,j,t:name+' ｜ '+t});
   if(!id&&type==='category'&&u.size>1&&u.size<v.length*.95){
     const singles=frequencies(a).filter(g=>g.rows.length===1);
     if(singles.length)add('rare','低頻度カテゴリ（1件のみ）'+singles.length+'個　'+singles.slice(0,3).map(g=>g.x.slice(0,24)).join('・')+(singles.length>3?'…':''));
   }
   const pending=a.filter(x=>x!=='NA'&&missing(x)).length;
   if(pending)add('missing','NA未統一の欠損 '+pending+'件（'+fmt(100*pending/a.length)+'%）');
   if(id&&u.size<v.length)add('dup','ID重複 '+(v.length-u.size)+'件');
   if(u.size===1)add('text','有効値がすべて同じ');
   if(!id&&u.size>10&&u.size>=v.length*.95)add('dup','ほぼ全て異なる値');
   if(new Set(v.map(x=>norm(x).toLowerCase())).size<u.size||v.some(x=>x!==norm(x)))add('text','表記ゆれ候補');
   if(!id&&v.length&&v.every(numeric)){
     const [l,h]=bounds(v,{factor:1.5}),n=v.filter(x=>+x<l||+x>h).length;
     if(n)add('out','IQR外 '+n+'件');
   }else if(v.some(numeric)&&!v.every(numeric))add('format','数値と文字の混在');
   if(u.size>1&&u.size<=20&&Math.max(...[...u].map(x=>v.filter(y=>x===y).length))>=.9*v.length)add('text','最多カテゴリが90%以上');
 return result;
}
function diagnosis(d,vars){
 const result=d.names.flatMap((name,j)=>columnIssues(d.rows.map(r=>r[j]),vars.find(v=>v.name===name)??{name},j));
 const n=d.rows.length-new Set(d.rows.map(r=>JSON.stringify(r))).size;
 if(n)result.unshift({kind:'dup',j:0,t:'全列一致 '+n+'件',all:true});
 return result;
}
function comparison(before,after,j,k,category){
 const series=[before,after].map(d=>{
   const a=d.rows.map(r=>r[j]),v=a.filter(x=>!missing(x)),s=stat(v);
   const points=d.rows.filter(r=>numeric(r[j])&&numeric(r[k])).map(r=>[+r[j],+r[k]]);
   return {a,v,s,points};
 });
 const all=series.flatMap(t=>t.s.x),ys=series.flatMap(t=>t.points.map(p=>p[1]));
 const lo=Math.min(...all),hi=Math.max(...all),bottom=Math.min(...ys),top=Math.max(...ys);
 const X=x=>10+260*((x-lo)/(hi-lo||1)),Y=y=>108-98*(y-bottom)/(top-bottom||1);
 const levels=new Map();
 for(const {v} of series)for(const x of v)levels.set(x,(levels.get(x)||0)+1);
 const topLevels=[...levels].sort((a,b)=>b[1]-a[1]).slice(0,8);
 return series.map(({a,v,s,points},i)=>{
   const color=i?'#087b69':'#4568a4';
   let html='<article><b>'+(i?'処理後':'処理前')+'</b>　有効 '+v.length+' ／ 欠損 '+(a.length-v.length);
   if(!category&&s.n&&s.n===v.length){
     const bins=Array(12).fill(0);
     for(const x of s.x)bins[Math.min(11,Math.floor(12*(x-lo)/(hi-lo||1)))]++;
     const max=Math.max(...series.map(t=>{const b=Array(12).fill(0);for(const x of t.s.x)b[Math.min(11,Math.floor(12*(x-lo)/(hi-lo||1)))]++;return Math.max(...b);}));
     html+='<p>平均 '+fmt(s.mean)+'　中央値 '+fmt(s.q(.5))+'　標本SD '+fmt(s.sd)+'</p><svg viewBox="0 0 280 136">'+bins.map((n,b)=>{
       const h=94*n/max;return '<rect fill="'+color+'" x="'+(10+b*21.7)+'" y="'+(100-h)+'" width="20" height="'+h+'"><title>'+n+'件</title></rect>';
     }).join('')+'<path stroke="'+color+'" d="M'+X(s.x[0])+' 120H'+X(s.x.at(-1))+'"/><rect fill="white" stroke="'+color+'" x="'+X(s.q(.25))+'" y="111" width="'+(X(s.q(.75))-X(s.q(.25)))+'" height="18"/><path stroke="'+color+'" stroke-width="3" d="M'+X(s.q(.5))+' 111v18"/></svg><small>'+fmt(lo)+' ～ '+fmt(hi)+' ／ 12区間・箱と最小～最大</small>';
   }else{
     html+='<p>カテゴリ別度数（前後合計の上位8件）</p>'+topLevels.map(([x])=>'<div>'+esc(x)+'　'+v.filter(y=>x===y).length+'件</div>').join('');
   }
   if(points.length&&k!==j){
     const xs=stat(points.map(p=>p[0])),ys=stat(points.map(p=>p[1]));
     const cov=points.reduce((t,[x,y])=>t+(x-xs.mean)*(y-ys.mean),0)/(points.length-1),b=cov/xs.sd**2;
     const line=x=>Y(ys.mean+b*(x-xs.mean));
     html+='<p>Pearson r = '+fmt(cov/(xs.sd*ys.sd))+' （有効ペア '+points.length+'）</p><svg viewBox="0 0 280 120">'+points.filter((_,i)=>i%Math.ceil(points.length/1500)===0).map(([x,y])=>'<circle fill="'+color+'" opacity=".5" cx="'+X(x)+'" cy="'+Y(y)+'" r="2"/>').join('')+(Number.isFinite(b)?'<path stroke="#bb5127" stroke-width="2" d="M10 '+line(lo)+' L270 '+line(hi)+'"/>':'')+'</svg><small>縦軸 '+fmt(bottom)+' ～ '+fmt(top)+' ／ 点は最大1500件、回帰は全ペア</small>';
   }
   return html+'</article>';
 }).join('');
}
function open({source,history,vars,index,prioritize=false,pending=false,dashboard=false,quality=false,hint,duplicateScope,hold,commit,download}){
 const log=history?structuredClone(history):{base:source,steps:[],at:0};
 let d,j=Math.max(0,index),kind='missing',op='na',c,p,page=0,next,step,issues;
 const dialog=document.createElement('dialog');dialog.id='cleaning';
 const el=id=>dialog.querySelector('#cl-'+id);
 const button=(id,t)=>'<button type="button" id="cl-'+id+'">'+esc(t)+'</button>';
 const input=(id,t,v='',type='text')=>'<label>'+t+' <input id="cl-'+id+'" type="'+type+'" value="'+esc(v)+'"></label>';
 const options=(obj,value)=>Object.entries(obj).map(([k,t])=>'<option value="'+esc(k)+'" '+(k==value?'selected':'')+'>'+esc(t)+'</option>').join('');
 const select=(id,t,obj,v)=>'<label>'+t+' <select id="cl-'+id+'">'+options(obj,v)+'</select></label>';
 const val=id=>el(id)?.value??'';
 const multi=id=>[...el(id).selectedOptions].map(o=>o.value);
 const error=e=>{el('error').textContent=e.message;};
 dialog.innerHTML='<header><h2>データクリーニング</h2><span id="cl-size"></span>'+button('undo','元に戻す')+button('redo','やり直す')+button('reset','元データに戻す')+button('close',hold?(quality?'データの品質に戻る':dashboard?'ダッシュボードに戻る':'下書きを保持して戻る'):'閉じる')+'</header><div class="cl-grid"><aside><h3>自動診断</h3><small>全行が対象です。候補を選んで確認してください。</small><div id="cl-issues"></div></aside><main><div id="cl-form"></div><div id="cl-error" role="alert"></div><section id="cl-preview"></section></main></div><footer><details><summary id="cl-title"></summary><ol id="cl-log"></ol></details>'+button('report','履歴レポート')+button('csv','処理済みCSV')+button('save','変更を確定')+'<small>「適用」した処理は戻っても下書きに残ります。プレビューだけの変更は残りません。確定すると変換列は値として固定され、現在の分析結果・条件がリセットされます。変数設定で型を再確認してください。</small></footer>';
 document.body.append(dialog);
 dialog.addEventListener('click',e=>e.stopPropagation());
 dialog.addEventListener('change',e=>e.stopPropagation());
 dialog.onclose=()=>dialog.remove();
 const dirty=()=>JSON.stringify(log)!==initial;
 const initial=JSON.stringify(log);
 function back(){
   if(dirty()&&hold)hold(log);
   else if(dirty()&&!confirm('未確定の処理を破棄しますか？'))return;
   dialog.close();
 }
 dialog.oncancel=e=>{e.preventDefault();back();};
 el('close').onclick=back;
 function refresh(){
   if(d)duplicateScope=null;
   d=replay(log);j=Math.min(j,d.names.length-1);
   el('size').textContent=d.rows.length+'行 × '+d.names.length+'列';
   el('undo').disabled=el('reset').disabled=!log.at;
   el('redo').disabled=log.at===log.steps.length;
   el('save').disabled=!pending&&!dirty();
   el('title').textContent='処理履歴（適用中 '+log.at+'件）';
   el('log').innerHTML=log.steps.map((s,i)=>'<li>'+(i>=log.at?'未適用 ｜ ':'')+esc(s.title)+'　'+esc(s.count)+'件　'+esc(s.reason)+'</li>').join('');
   issues=diagnosis(d,vars);
   // 全列一致の重複は変数固有の診断に含めない。
   const relevant=r=>!r.all&&r.j===j;
   if(prioritize)issues.sort((a,b)=>Number(relevant(b))-Number(relevant(a)));
   el('issues').innerHTML=issues.map((r,i)=>button('issue'+i,r.t)).join('')||'候補はありません';
   issues.forEach(({kind:t,j:k,all},i)=>el('issue'+i).onclick=()=>{
     duplicateScope=null;
     j=k;kind=t;op=menu[t].split(' ')[0];
     el('issues').querySelector('[aria-current]')?.removeAttribute('aria-current');
     el('issue'+i).setAttribute('aria-current','true');
     form();if(t==='dup'&&!all)el('keys').value=String(j);
     el('run').click();
   });
   if(duplicateScope){
     kind='dup';op='first';form();el('run').click();
   }else if(prioritize&&issues.length&&relevant(issues[0]))el('issue0').click();
   else if(prioritize&&quality&&['rare','out'].includes(hint)){
     kind=hint;op=menu[kind].split(' ')[0];form();
     if(kind==='rare')el('limit').value='4';
     el('run').click();
   }else form();
   prioritize=false;
 }
 function move(at){log.at=at;refresh();}
 el('undo').onclick=()=>move(log.at-1);el('redo').onclick=()=>move(log.at+1);el('reset').onclick=()=>move(0);
 const serialize=()=>csv([d.names,...d.rows]);
 el('csv').onclick=()=>download('\ufeff'+csv([d.names,...d.rows.map(r=>r.map(x=>missing(x)?'NA':x))]),'text/csv;charset=utf-8','クリーニング済み.csv');
 el('report').onclick=()=>download('データクリーニング履歴\n'+log.steps.slice(0,log.at).map((s,i)=>(i+1)+'. '+s.title+'　'+s.count+'件\n理由　'+(s.reason||'未記入')).join('\n'),'text/plain;charset=utf-8','処理履歴.txt');
 el('save').onclick=async()=>{
   dialog.inert=true;const cancel=dialog.oncancel;dialog.oncancel=e=>e.preventDefault();
   try{await commit(serialize(),log,d.names);dialog.close();}
   catch(e){error(e);}finally{dialog.inert=false;dialog.oncancel=cancel;}
 };

 function clear(){el('preview').innerHTML='';el('error').textContent='';}
 function form(){
   clear();
   const methods=Object.fromEntries(menu[kind].split(' ').map(k=>[k,k==='blank'&&kind!=='missing'?'NAに変更':ops[k]]));
   if(!methods[op])op=Object.keys(methods)[0];
   let html=select('kind','処理',kinds,kind)+select('j','対象変数',d.names,j)+select('op','方法',methods,op);
   if(kind==='rare')html+=select('unit','基準',{count:'件数以下',percent:'有効回答に占める割合（%）以下'},'count')+input('limit','しきい値',1,'number')+'<small>欠損を除いて集計します。出現頻度が低くても正しい値があります。修正先を選んだカテゴリだけを変更します。</small>';
   if(kind==='missing'){
     html+='<small>NAは値が得られていないことを表し、0とは異なります。空欄・空白文字のみ・N/A・NULL・「-」をNAに統一しても欠損数は変わりません。平均値などで補完すると、分散や相関が変わることがあります。</small>';
     if(op==='blank')html+=input('codes','欠損扱いにする値（例　未回答,不明,999）');
     if(['mean','median','mode'].includes(op))html+=select('group','グループ',{'':'全体',...d.names},'')+'<small>補完で分散や相関はどう変わりますか？</small>';
     if(op==='linear')html+='<small>現在の行順で両側に数値がある箇所だけ補間します。</small>';
   }
   if(kind==='out')html+=select('detect','判定',{iqr:'IQR倍率',sd:'標準偏差の倍率',pct:'両端各 %',range:'範囲指定',...(op==='cap'?{}:{manual:'全行から手動選択'})},'iqr')+'<span id="cl-limits"></span><small>範囲外でも正しい観測値かもしれません。</small>';
   const limits=input('min','下限','','number')+input('max','上限','','number');
   if(kind==='invalid')html+=limits+input('integer','整数のみ','','checkbox')+input('allowed','許容値（カンマ区切り）');
   if(duplicateScope)html+='<small>「データの品質」と同じ条件で'+(duplicateScope.indices?'抽出中の行だけ':'全行')+'を照合します。先頭行も比較用に表示します。照合列：'+esc(duplicateScope.columns.map(v=>v.name).join('、'))+'</small>';
   else if(kind==='dup')html+='<label>照合列（複数選択可）<select multiple id="cl-keys">'+options(d.names,-1)+'</select></label>'+button('allkeys','全列')+button('noid','IDを除く')+'<small>空欄を含め文字列が完全一致する行を比較します。</small>';
   if(kind==='filter')html+=select('join','条件',{AND:'すべて（AND）',OR:'いずれか（OR）'},'AND')+'<div id="cl-rules"></div>'+button('plus','＋ 条件')+button('minus','－ 条件');
   if(op==='scale')html+=input('factor','倍率',1,'number');
   if(op==='replace')html+=input('find','検索');
   const counts=new Map();
   if(op==='merge'){
     for(const r of d.rows)if(!missing(r[j]))counts.set(r[j],(counts.get(r[j])||0)+1);
     html+='<label>統合元（複数選択可）<select multiple id="cl-levels">'+options([...counts].map(([x,n])=>JSON.stringify(x)+'　'+n+'件'),-1)+'</select></label>';
   }
   if(['value','merge','replace'].includes(op))html+=input('value','変更後の値（空欄は欠損）');
   el('form').innerHTML=html+button('run','プレビュー');
   el('kind').onchange=()=>{duplicateScope=null;kind=val('kind');op=menu[kind].split(' ')[0];form();};
   el('j').onchange=()=>{j=+val('j');form();};
   el('op').onchange=()=>{op=val('op');form();if(duplicateScope)el('run').click();};
   el('form').oninput=clear;
   if(kind==='dup'&&!duplicateScope){
     const keys=all=>{for(const o of el('keys').options)o.selected=all||!vars.find(v=>v.name===o.text)?.isIdentifier;clear();};
     el('allkeys').onclick=()=>keys(true);el('noid').onclick=()=>keys(false);keys(true);
   }
   if(kind==='out'){
     el('detect').onchange=()=>{el('limits').innerHTML=val('detect')==='manual'?'':val('detect')==='range'?limits:input('factor',val('detect')==='pct'?'各端 %':'倍率',{iqr:1.5,sd:2,pct:1}[val('detect')],'number');};
     el('detect').onchange();
   }
   if(kind==='filter'){
     el('plus').onclick=()=>{
       const row=document.createElement('div');
       row.innerHTML='<select aria-label="条件列">'+options(d.names,j)+'</select><select aria-label="演算子">'+['=','≠','>','≥','<','≤','含む','欠損'].map(t=>'<option>'+esc(t)+'</option>').join('')+'</select><input aria-label="比較値">';
       el('rules').append(row);clear();
     };
     el('minus').onclick=()=>{if(el('rules').children.length>1)el('rules').lastChild.remove();clear();};el('plus').onclick();
   }
   el('run').onclick=preview;
   function preview(){
     clear();
     try{
       p={kind,j,op,duplicateScope,integer:el('integer')?.checked,keys:el('keys')?multi('keys').map(Number):[],levels:el('levels')?multi('levels').map(i=>[...counts.keys()][i]):[],rules:[...dialog.querySelectorAll('#cl-rules div')].map(row=>[...row.children].map(e=>e.value))};
       for(const id of ['group','codes','min','max','allowed','factor','value','join','detect','find'])p[id]=val(id);
       if(op==='scale'&&!p.factor)throw Error('倍率を指定してください。');
       if(kind==='missing'&&op==='blank'&&!p.codes)throw Error('欠損扱いにする値を入力してください。');
       if(op==='merge'&&!p.levels.length)throw Error('統合するカテゴリを選択してください。');
       c=kind==='rare'?rarePlan(d.rows.map(r=>r[j]),+val('limit'),val('unit')==='percent'):plan(d,p);page=0;
       show();
     }catch(e){error(e);}
   }
 }
 function show(){
   if(op==='na'&&!c.hits.length){el('preview').textContent='NAに統一する値はありません。すでにNAのセルはそのままです。';return;}
   const range=c.range?'　境界 '+c.range.map(fmt).join(' ～ '):'';
   const title=duplicateScope?'重複 '+[...c.values.values()].filter(Boolean).length+'件（比較対象 '+c.hits.length+'行）':'候補 '+c.hits.length+(kind==='rare'?'カテゴリ':'件')+range;
   el('preview').innerHTML='<h3>'+title+'</h3>'+
    (c.fails.length?'<details><summary>変換不可・変更なし '+c.fails.length+'件</summary>'+c.fails.map(i=>(i+1)+'行 '+esc(d.rows[i][j])).join(' ／ ')+'</details>':'')+
    (kind==='rare'?'<small>表記を正規化し、文字の違いが少なく、より多く出現する値を最大3件提示します。選択した修正は同じ値の全行に適用されます。</small>':'<small>先頭データを1行目とします。チェックした行が処理対象です。'+(kind==='dup'&&op!=='flag'?'チェックした行を除外します。':'')+'</small>')+
    button('all','全選択')+button('none','選択解除')+button('prev','前へ')+button('next','次へ')+'<div id="cl-table"></div>'+
    select('compare','散布図の縦軸',{'':'表示しない',...d.names},'')+'<div id="cl-charts"></div>'+input('why','処理理由（任意）')+button('apply','この処理を適用');
   el('all').onclick=()=>{c.selected=new Set(c.hits);table();};
   el('none').onclick=()=>{c.selected.clear();table();};
   el('prev').onclick=()=>{page--;table();};el('next').onclick=()=>{page++;table();};
   el('compare').onchange=compare;
   if(kind==='rare'){
     el('all').remove();el('none').remove();
     const list=document.createElement('datalist');list.id='cl-existing';
     list.innerHTML=c.levels.map(g=>'<option value="'+esc(g.x)+'">'+g.rows.length+'件</option>').join('');
     el('preview').append(list);
   }
   el('apply').onclick=()=>{
     step.reason=val('why');
     step.title=[kinds[kind],d.names[j],ops[op],...[...el('form').querySelectorAll('label')].slice(3).map(l=>{
       const f=l.querySelector('input,select');return l.firstChild.textContent+(f.type==='checkbox'?(f.checked?'はい':'いいえ'):f.options?[...f.selectedOptions].map(o=>o.text).join(','):f.value);
     }),...p.rules.map(([k,o,v])=>d.names[k]+o+v)].join(' ｜ ');
     if(kind==='rare')step.title+=' ｜ '+c.hits.filter(g=>c.selected.has(g.rows[0])).map(g=>JSON.stringify(g.x)+' → '+(g.to==='NA'?'欠損（NA）':JSON.stringify(g.to))+'（'+g.rows.length+'件）').join('、');
     if(duplicateScope)step.title='重複行 ｜ '+ops[op]+' ｜ '+(duplicateScope.indices?'抽出行':'全行')+' ｜ 照合列 '+duplicateScope.columns.map(v=>v.name).join('、');
     push(log,step);refresh();
   };
   table();
 }
 function rareTable(){
   const groups=c.hits.slice(page*40,page*40+40);
   el('table').innerHTML='<table><thead><tr><th>元の値</th><th>件数・割合</th><th>類似候補</th><th>処理・修正先</th></tr></thead><tbody>'+groups.map(g=>{
     const matches=c.suggest(g);
     const choices={stay:'そのまま残す',...Object.fromEntries(matches.map((m,i)=>['m'+i,m.x+'（'+m.rows.length+'件）に統合'])),custom:'既存の値を選択・手入力',blank:'NAに変更',other:'その他にまとめる'};
     return '<tr><td>'+esc(JSON.stringify(g.x))+'</td><td>'+g.rows.length+'件 ・ '+fmt(100*g.rows.length/c.total)+'%</td><td>'+esc(matches.map(m=>m.x+'（'+m.rows.length+'件）').join('、')||'なし')+'</td><td><select aria-label="修正先 '+esc(g.x)+'">'+options(choices,g.choice||'stay')+'</select><input aria-label="修正値" list="cl-existing" value="'+esc(g.custom)+'" '+(g.choice==='custom'?'':'hidden')+'></td></tr>';
   }).join('')+'</tbody></table>';
   el('table').querySelectorAll('tbody tr').forEach((tr,i)=>{
     const g=groups[i],sel=tr.querySelector('select'),field=tr.querySelector('input');
     sel.onchange=field.oninput=()=>{
       g.choice=sel.value;g.custom=field.value;field.hidden=g.choice!=='custom';
       g.to=g.choice==='custom'?g.custom:g.choice==='blank'?'NA':g.choice==='other'?'その他':g.choice==='stay'?g.x:g.matches[+g.choice.slice(1)].x;
       const active=g.to!==g.x&&!(g.choice==='custom'&&missing(g.to));
       for(const i of g.rows){c.selected[active?'add':'delete'](i);c.values.set(i,g.to);}
       compare();
     };
   });
   compare();
 }
 function table(){
   el('prev').disabled=!page;el('next').disabled=(page+1)*40>=c.hits.length;
   if(kind==='rare')return rareTable();
   const edit=!['drop','keep','first','last','flag'].includes(op);
   el('table').innerHTML='<table><thead><tr><th>対象</th><th>行</th><th>現在値</th><th>変更案</th><th>行の内容</th></tr></thead><tbody>'+c.hits.slice(page*40,page*40+40).map(i=>'<tr><td><input aria-label="対象 '+(i+1)+'" type="checkbox" data-row="'+i+'" '+(c.selected.has(i)?'checked':'')+'></td><td>'+(i+1)+' '+(c.notes.get(i)||'')+'</td><td>'+esc(JSON.stringify(d.rows[i][j]))+'</td><td>'+(edit?'<input aria-label="変更値 '+(i+1)+'" data-edit="'+i+'" value="'+esc(c.values.get(i))+'">':op==='flag'?'1':op==='keep'?'残す':'除外')+'</td><td>'+esc(d.rows[i].map((x,k)=>d.names[k]+'='+x).join(' ／ '))+'</td></tr>').join('')+'</tbody></table>';
   el('table').oninput=({target:t})=>{
     if(t.dataset.row!=null)c.selected[t.checked?'add':'delete'](+t.dataset.row);
     else {
       const i=+t.dataset.edit;
       c.values.set(i,t.value);c.selected.add(i);
       t.closest('tr').querySelector('[data-row]').checked=true;
     }
     compare();
   };
   compare();
 }
 function compare(){
   step=change(d,p,c);
   next=replay({steps:[step],at:1},d);
   el('apply').disabled=!step.count||!next.rows.length||next.names.length>100||next.rows.length*next.names.length>500000;
   el('apply').textContent=step.count+'件に適用';
   const category=kind!=='format'&&vars.find(v=>v.name===d.names[j])?.type==='category';
   el('charts').innerHTML=next.rows.length?comparison(d,next,j,val('compare')===''?j:+val('compare'),category):'全行の除外はできません。';
 }
 refresh();dialog.showModal();
}
return {open,plan,change,stat,convert,diagnosis,columnIssues,parse,replay,csv,push,rarePlan};
})();
