// DataCraft 4B の実測と回帰確認。index.html と同じディレクトリから node phase4b-check.cjs で実行。
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require(require.resolve('playwright-core',{paths:[process.cwd(),require('node:path').join(require('node:os').homedir(),'.cache/codex-runtimes/codex-primary-runtime/dependencies/node')]}));
(async()=>{
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
const p=await browser.newPage({viewport:{width:1440,height:900}}),v=f=>p.evaluate(f),c=s=>p.click(s),errors=[];
p.on('pageerror',e=>errors.push(e.message));
p.on('dialog',d=>d.accept());
const reset=()=>p.goto(require('url').pathToFileURL(process.cwd()+'/index.html').href);
let csv=async s=>{await p.setInputFiles('#file',{name:'test.csv',mimeType:'text/csv',buffer:Buffer.from(s)});await c('#accept')};
await reset();
assert.deepEqual(await v(()=>flexSample('C').relationships.map(r=>r.tolerance)),[.1,.03,.003]);
assert.equal(await v(()=>newLink('a','b').tolerance),.1);
assert.deepEqual(await v(()=>{
 const r=minimumSample().relationships[1],values=[r.tolerance];
 r.tolerance=.04;setGroupMode(r,'spearman');values.push(r.tolerance);
 r.tolerance=.12;setGroupMode(r,'eta');values.push(r.tolerance);
 setGroupMode(r,'spearman');return [...values,r.tolerance]
}),[.03,.1,.04,.12]);
// 同じ列で旧条件と初期条件を比較。群の割り当てを禁止して全体平均の差を検証。
await csv('群,得点\n'+Array.from({length:100},(_,i)=>[i<50?'A':'B',i%50+25].join(',')).join('\n'));
await v(()=>{choose(0);changeAdjustment('access',0);choose(1)});
assert.equal(await p.inputValue('.adjustRules input[type=number]'),'25');
await p.check('.adjustRules input[type=checkbox] >> nth=0');
const compareMeans=()=>v(async()=>{
 const [a,b]=design.variables;
 const r=newGroup(a,b);r.means=[['A',52],['B',65]];r.meanTolerance=.01;
 relationships=[r];
 const w=makeWhole(false);w.level=0;w.seed=57;
 await searchWhole(w,{});
 const q=w.edges[0].q;
 return [groupState(r,q),q.groups.map(h=>h.mean),w.nodes[0].access]
});
const previous=await compareMeans();
assert.equal(previous[0],'目標未達');
await p.uncheck('.adjustRules input[type=checkbox] >> nth=0');
const upgraded=await compareMeans();
console.log('群別平均',previous,upgraded);
assert.equal(upgraded[0],'目標達成');assert.equal(upgraded[2],0);
assert.ok(upgraded[1].every((x,i)=>Math.abs(x-[52,65][i])<1e-9));
await p.locator('.adjustRules select').last().selectOption('10');
assert.ok(await v(()=>{
 const n=makeWhole(false).nodes[1],col=n.orig.map(x=>+x*0.8+10);
 if(!projectAdjustment(n,col)||!meetsMoments(n,...ruleMoments(n,col)))throw Error(JSON.stringify([n.rule,n.sdLow,ruleMoments(n,col)]));
 let doc;const old=download;
 try{download=(_,parts)=>doc=JSON.parse(parts[0]);save(true)}finally{download=old}
 globalOptions={};openDocument(doc);
 if(adjustmentRule(design.variables[1].id).sd!==10||stale())throw Error(JSON.stringify([globalOptions,stale(),$('error').textContent]));return true
}));
await reset();
// 負の相関 r = -1/7。一覧と破線は水準に従い、分析結果は変わらない。
await csv('金額,待ち時間\n1,1\n2,6\n3,5\n4,4\n5,3\n6,2');
await p.check('#showObserved');
const level=key=>p.check('#netLevels input[value="'+key+'"]');
const observedView=()=>v(()=>[document.querySelector('#netLevels :checked').value,
 $('observedList').querySelectorAll('button').length,$('wires').querySelectorAll('[data-observed]').length,
 $('wires').querySelectorAll('[data-link]').length]);
assert.deepEqual(await observedView(),['standard',0,0,0]);
const analysisText=()=>v(()=>{mode(true);const text=$('result').innerText;mode(false);return text});
const initialAnalysis=await analysisText();
await level('weak');
assert.deepEqual(await observedView(),['weak',1,1,0]);
assert.equal(await analysisText(),initialAnalysis);
await v(()=>createLink(...design.variables));
assert.deepEqual(await observedView(),['weak',0,0,1]);
await level('strong');
assert.deepEqual(await observedView(),['strong',0,0,1]);
await v(()=>removeLink());
assert.deepEqual(await observedView(),['strong',0,0,0]);
await level('weak');
assert.deepEqual(await observedView(),['weak',1,1,0]);
await v(()=>inspectPair(0));
await level('standard');
assert.ok(await v(()=>!observedSelection&&!$('promotePair')));
assert.ok(await v(()=>Object.values(networkLevels).every(l=>
 [[undefined,-l.correlation],['group_difference',l.eta],['categorical_association',l.v]].every(([type,r])=>
 meetsNetworkLevel({type,r},l)&&!meetsNetworkLevel({type,r:r*.999},l)))));
await reset();
let result=await v(async()=>{
let rows=[];
for(let kind of 'ABCD'){
let d=flexSample(kind);replaceDesign(d);const baseline=JSON.stringify(generate(design).columns);
for(let seed of [33,57,918])for(let policy of ['strict','balanced','relation']){
let w=makeWhole(true);w.seed=seed;w.level=0;w.policy=policy;configureFlex(w);
if(JSON.stringify(w.source.columns)!==baseline)throw Error('初期データが不一致');
let z=await searchWhole(w,{});
if(JSON.stringify(w.source.columns)!==baseline)throw Error('プレビューで変更が発生');
for(const n of w.nodes) verifyFlex(n,n.col);
if(policy==='relation'&&z.hits!==w.edges.length)throw Error(kind+' 未達 '+seed);
if(kind==='D'&&w.edges.every(e=>stateOf(e.r,e.q)==='目標達成'))throw Error('指定値の矛盾の見落とし');
if(z.hits!==w.edges.filter(e=>e.kind==='目標表'?catState(e.r,e.q)==='目標達成':medium(e.r,e.q)).length)throw Error('必須条件の判定不一致');
let all=w.edges.reduce((s,e)=>s+wholeLoss({...e,goal:e.kind==='目標表'?alignedCells(e.r,e.p):null},e.q),0);
rows.push([kind,seed,policy,z.hits,w.edges.length,z.total,+all.toFixed(6),+z.distribution.toFixed(6),Math.round(z.elapsed),z.tries,catSum(z.plans.map(x=>x.count)),z.reason])
}}
return rows});
console.log(result.map(r=>r.join(',')).join('\n'));require('fs').writeFileSync('phase4b-results.csv','\ufeffサンプル,探索シード,方針,中以上かつ各水準5件以上,設計数,有効目標数,関係損失_除外含む,分布損失,ミリ秒,試行,変更セル,終了理由\n'+result.map(r=>r.join(',')).join('\n'));
await reset();
console.log(await v(async()=>{
const out=[];
for(let type of ['constant','group','v','one','strict','stop','legacy']){
let d=blank(),a=variable('a','binary'),b=variable('b','binary'),m=variable('測定','integer',{mean:50,sd:5,min:20,max:80,missing:10}),x=variable('x','continuous',{missing:12});
d.seed=451;d.variables=[a,b,m,x];let cols=generate(d).columns;
if(type==='group')d.relationships=[{...newGroup(a,m,groupStats(a,m,cols[0],cols[2])),means:[['0',38],['1',61]],meanTolerance:.55}];
else if(['v','one'].includes(type)){
let r=newCat(a,b,crossData(a,b,cols[0],cols[1]));d.relationships=[r];if(type==='v'){r.mode='v';r.target=.32;a.probability=b.probability=0}else r.cells=r.cells.map(row=>[20,catSum(row)-20])
}else d.relationships=[newLink(m.id,x.id,.8)];
replaceDesign(d);run(false);mode(false);
if(type==='constant')data.columns[2]=data.columns[2].map(x=>x===null?null:50);
if(type==='legacy')globalOptions=readGlobal({moves:[[m.id,true,false],[x.id,false,false]],level:0,weights:[],seed:42});
let w=makeWhole(false);w.level=0;
if(type==='strict')w.policy='strict';
if(type==='one')w.nodes[0].permission=0;
configureFlex(w);let before=JSON.stringify(data),z=await searchWhole(w,{stop:type==='stop'});
if(before!==JSON.stringify(data))throw Error('mutation');
if(type==='stop'?z.tries!==0:z.hits!==1)throw Error(type+JSON.stringify([z.reason,z.hits,w.edges[0].q.r]));
if(type==='one'&&!catSame(w.nodes[0].col,w.nodes[0].orig))throw Error('fixed');
if(type==='legacy'&&(w.policy!=='strict'||w.nodes[3].move))throw Error('legacy');
out.push([type,z.hits,z.tries])
}
return out}));
await reset();
// 自然さの重みを保存して、初回の候補と追加探索後を比較する。
await v(()=>{replaceDesign(flexSample('C'));openJoint()});
assert.equal(await p.inputValue('#naturalWeight'),'0');
await p.locator('#naturalWeight').fill('70');
assert.match(await p.innerText('#balanceText'),/自然さ 70/);
await c('#saveWhole');
await v(()=>{readGlobal(structuredClone(globalOptions));openJoint();whole.level=0});
assert.equal(await p.inputValue('#naturalWeight'),'70');
await c('#wholeStart');
await p.waitForSelector('#wholeApply');
assert.equal(await p.locator('.diagTile').count(),8);
assert.ok(await v(()=>{
 const {base,best,tries}=whole.result.balance;
 return tries>0&&best.score<=base.score&&best.distance<base.distance&&whole.result.hits===3&&!data&&
 whole.result.plans.every(p=>p.after===whole.nodes.find(n=>n.j===p.j).col&&p.count===p.after.filter((x,i)=>x!==p.before[i]).length)
}));
await c('#diagDuplicates');
assert.ok(await v(()=>$('duplicateDetails').open));
await c('#diagGoals');
assert.ok(await p.isVisible('#natEdge'));
await c('#diagRecords');
assert.ok(await p.isVisible('#recordGrid'));
await c('#diagnostics .natStatus button');
assert.equal(await p.inputValue('#naturalWeight'),'70');
await v(()=>closeWhole());
assert.ok(await v(async()=>{
 const w=makeWhole(true);w.level=0;w.policy='strict';configureFlex(w);
 const z=await searchWhole(w,{});
 return !!z.balance&&z.plans.every(p=>sameBag(p.before,p.after)&&p.after.every((x,i)=>(x===null)===(p.before[i]===null)))
}));
await reset();
await v(()=>{replaceDesign(flexSample('B'));
openWhole(true)});
await c('#wholeBody .pairTargetButton:first-of-type >> nth=0');
await c('#acceptTarget');
assert.ok(await p.isHidden('#pairTarget'));
await p.selectOption('#policy','strict');
await p.selectOption('#policy','balanced');
await p.selectOption('#policy','relation');
await c('#wholeStart');
await p.waitForSelector('#wholeApply',{timeout:6500});
assert.equal(await v(()=>data),null);
console.log(await v(()=>whole.result.hits));
await c('#wholeApply');
assert.ok(await v(()=>data&&design.variables.every(v=>!locked(v))&&fixed.size===0));
await c('#undo');
assert.equal(await v(()=>data),null);
await c('#redo');
assert.ok(await v(()=>data!==null));
await v(()=>openWhole(false));
await c('#wholeStart');
await p.waitForSelector('#wholeApply');

await reset();
await csv('A,B,C,ID\n'+Array.from({length:100},(_,i)=>[i%9?i:'',i%11?Math.cos(i):'',i%12?Math.sin(i):'',i+1000].join(',')).join('\n'));
assert.ok(await v(()=>design.variables.every(v=>!locked(v))&&fixed.size===0));
await v(()=>{choose(3);
toggleIdentifier(true);
let [a,b,c]=design.variables;
setMethods([a,c],'fixed');
relationships=[newLink(a.id,b.id,.6),newLink(b.id,c.id,-.4)];
render();
saveBase()});
let before=await v(()=>data.columns);
await c('#generate');
assert.ok(await p.isEnabled('#wholeStart'));
const number=p.locator('#wholeBody .wholeNumber').first();
await number.fill('1.02');
assert.ok(await p.isDisabled('#wholeStart'));
assert.match(await p.innerText('#wholeBlocker'),/目標/);
await number.fill('0.34567');
assert.equal(await v(()=>whole.edges[0].r.target),.34567);
assert.ok(await p.isEnabled('#wholeStart'));
await number.fill('0.599');
await number.press('ArrowUp');
assert.equal(await v(()=>whole.edges[0].r.target),.6);
await v(()=>wholeAll(0));
assert.ok(await p.locator('.wholeVar').last().isDisabled());
await p.locator('.wholeVar').nth(1).selectOption('2');
await p.locator('#wholeBody table select').first().selectOption('5');
await p.fill('#wholeSeed','77');
await c('#wholeStart');
await p.waitForSelector('#wholeApply');
assert.deepEqual(await v(()=>data.columns),before);
assert.equal(await p.inputValue('#wf1'),'keep');await p.selectOption('#wf1','fix');
await c('#wholeApply');
let after=await v(()=>data.columns);
function summary(col){
 const nums=col.filter(x=>x!==null).map(Number);
 return [Math.min(...nums),Math.max(...nums),nums.reduce((s,x)=>s+x,0)/nums.length]
}
function checkRange(a,b){
 const [lo,hi,mean]=summary(a),[u,v,m]=summary(b);
 assert.equal(u,lo);assert.equal(v,hi);assert.ok(Math.abs(mean-m)<1e-10);
 assert.deepEqual(a.map(x=>x===null),b.map(x=>x===null))
}
function checkDefault(a,b){
 const [lo,hi,mean]=summary(a),[u,v,m]=summary(b);
 assert.ok(u>=lo&&v<=hi&&Math.abs(m-mean)<=(hi-lo)*.25+1e-9);
}
checkDefault(before[1],after[1]);
for(let i of [0,2,3])assert.deepEqual(after[i],before[i]);
assert.notDeepEqual(after[1],before[1]);
assert.deepEqual(await v(()=>fixed.get(design.variables[1].id)),after[1]);
await c('#undo');
assert.deepEqual(await v(()=>data.columns),before);
await c('#redo');
assert.deepEqual(await v(()=>data.columns),after);
let wait=p.waitForEvent('download');
await v(()=>save(true));
let file=await(await wait).path(),o=JSON.parse(require('fs').readFileSync(file));
assert.deepEqual(o.baseline.columns,before);
assert.deepEqual(o.original.columns,before);
assert.equal(o.globalOptions.weights[0][1],5);
await v(()=>replaceDesign(blank()));
await p.setInputFiles('#file',{name:'d.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(o))});
await p.waitForFunction(()=>relationships.length===2);
await v(()=>{run(true);
mode(false)});
assert.deepEqual(await v(()=>data.columns),after);
await c('#generate');
assert.equal(await p.inputValue('#wholeSeed'),'77');
await v(()=>{closeWhole();
restoreBase()});
assert.deepEqual(await v(()=>data.columns),before)
await reset();
for(const [i,selector] of [[1,'#gStart'],[0,'#cStart'],[2,'#adjustButton']]){
 await p.evaluate(i=>{replaceDesign(flexSample('C'));selectLink(i)},i);
 if(selector==='#gStart'){
 const slider=p.locator('#editor .gMean').first();
 assert.equal(await slider.getAttribute('type'),'range');
 await slider.press('ArrowRight');
 assert.equal(await v(()=>activeRelation().means[0][1]),3.01);
 assert.equal(await p.locator('#editor .meanSlider output').first().innerText(),'3.01');
 await slider.press('ArrowLeft');
 await v(()=>{openWhole(false);editWholePair(1)});
 await p.locator('#targetForm .gMean').first().press('ArrowRight');
 await c('#acceptTarget');
 assert.deepEqual(await v(()=>[whole.edges[1].r.means[0][1],activeRelation().means[0][1]]),[3.01,3]);
 await v(()=>closeWhole())
 }
 const source=await v(()=>data?.columns);
 await c('#saveTarget');
 assert.ok(await v(()=>targetSaved(activeRelation())&&!whole&&!data));
 {
 await v(()=>{globalOptions.policy='strict'});
 for(const button of ['#jointAside',selector]){
 assert.equal(await p.innerText(button),'関係を同時調整');
 await c(button);
 assert.equal(await p.inputValue('#policy'),'relation');
 assert.deepEqual(await v(()=>[!!whole.singleId,whole.edges.map(e=>e.previousWeight)]),[false,[1,1,1]]);
 if(button==='#jointAside')await v(()=>closeWhole())
 }
 await c('#wholeStart')
 }
 await p.waitForSelector('#wholeApply');
 assert.equal(await v(()=>whole.result.hits),3);
 assert.ok(await p.isVisible('#natEdge'));
 await p.waitForSelector('#impactList button[data-impact]');
 assert.ok(await v(()=>[...document.querySelectorAll('#impactList button[data-impact]')].every(btn=>!relationships.some(r=>linkTitle(r)===btn.textContent))));
 await p.selectOption('#impactMode','before');
 await p.selectOption('#impactMode','after');
 await p.selectOption('#impactFilter','r');
 await p.locator('#impactList button[data-impact]').first().click();
 assert.equal(await p.locator('#impactCharts canvas').count(),2);
 assert.ok(await v(()=>{
 const changes=recordChanges(whole);
 const expected=whole.result.plans.reduce((s,plan)=>s+plan.count,0);
 return changes.total===expected&&changes.share===Array.from(changes.counts).sort((a,b)=>b-a).slice(0,changes.top).reduce((s,x)=>s+x,0)
 }));
 await p.selectOption('#recordOrder','row');
 await p.selectOption('#recordFilter','0');
 await p.locator('#recordGrid tr[data-record="1"] button').click();
 assert.match(await p.innerText('#recordDetail'),/2行目/);
 await c('#recordGrid button[data-page="1"]');
 assert.match(await p.innerText('#recordDetail'),/26行目/);
 await p.selectOption('#recordOrder','peak');
 assert.ok(await v(()=>{const x=recordChanges(whole);return x.peaks[+document.querySelector('#recordGrid tr[data-record]').dataset.record]===Math.max(...x.peaks)}));
 assert.equal(await p.locator('#natRelation table').count(),2);
 await p.selectOption('#natEdge','1');
 assert.match(await p.innerText('#natRelation'),/OVL/);
 assert.equal(await p.locator('.natGroups svg').count(),4);
 assert.match(await p.innerText('#natVariable'),/外れ値候補/);
 assert.equal(await p.locator('#natVariable svg').count(),1);
 await p.selectOption('#natEdge','2');
 assert.equal(await p.locator('#natRelation canvas').count(),2);
 assert.match(await p.innerText('#natRelation'),/±0\.003/);
 assert.ok(await v(()=>[...document.querySelectorAll('#natRelation canvas')].every(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x))));
 assert.deepEqual(await v(()=>[naturalOverlap([1,1],[1,1]),naturalOverlap([1,0],[0,1]),naturalOverlap([1,1],[1,0]),naturalOverlap([0,0],[1,0])]),[1,0,.5,null]);
 assert.deepEqual(await v(()=>{const s=naturalProfile(variable('x','integer'),[0,0,1,2,3,4,100,null],[0,100]);return [s.low,s.high,s.out,s.missing,s.peak]}),[2,1,1,1,2]);
 await p.selectOption('#natNode','0');
 assert.ok(await p.isVisible('.natLevels'));
 assert.ok(await v(()=>{const box=document.querySelector('.natural');return box.scrollWidth<=box.clientWidth+1}));
 assert.deepEqual(await v(()=>data?.columns),source);
 await c('#wholeApply');
 assert.ok(await v(()=>relationships.every(r=>medium(r,measurement(r)))))
}
await reset();
await csv('A,B\nA,X\nA,Y\nB,X\nB,Y\nC,X\nC,Y');
await v(()=>{
 const r=newCat(...design.variables);
 r.cells=[[2,2],[1,1],[0,0]];relationships=[r];render();selectLink(0)
});
await c('#cStart');await c('#wholeStart');
await p.waitForSelector('#wholeApply');
assert.ok(await v(()=>whole.nodes.every(n=>n.access===2)));
assert.deepEqual(await v(()=>whole.edges[0].q.t),[[2,2],[1,1],[0,0]]);
await c('#wholeApply');
assert.deepEqual(await v(()=>catMeasure(relationships[0]).t),[[2,2],[1,1],[0,0]]);
assert.ok(await v(()=>design.variables.every(v=>v.method==='independent')));
await reset();
// 少数の整数値は順序尺度と推定される。金額は数量として範囲と平均の維持を検証する。
await p.setInputFiles('#file',{name:'test.csv',mimeType:'text/csv',buffer:Buffer.from('性別,学年,リピート,金額\n女性,1年,はい,10\n女性,2年,いいえ,20\n男性,1年,いいえ,30\n男性,2年,はい,40')});
assert.equal(await p.inputValue('[aria-label="型 4"]'),'ordinal');
await p.selectOption('[aria-label="型 4"]','integer');
await c('#accept');
assert.equal(await v(()=>data.design.variables[3].type),'integer');
await v(()=>{
 mode(false);
 const [sex,grade,repeat]=design.variables;
 createLink(sex,repeat);createLink(grade,repeat);
 for(const r of relationships)r.cells=r.A.map((_,i)=>r.B.map(b=>b==='はい'?(i?1:2):(i?1:0)));
});
await c('#resizeOpen');
assert.equal(await p.inputValue('#resizeMethod'),'relation');
await p.fill('#resizeSize','500');
await c('#resizeDialog button[type=submit]');
assert.equal(await v(()=>data.design.size),4);
await p.waitForSelector('#wholeApply');
assert.ok(await v(()=>whole.edges.every(e=>catSame(e.q.t,e.goal))));
await c('#wholeApply');
assert.deepEqual(await v(()=>{
 const s=stats(data.design.variables[3],data.columns[3]);
 const sum=data.columns[3].reduce((total,x)=>total+Number(x),0);
 return [data.design.size,original.size,s.min,sum,s.max,...relationships.map(r=>catMeasure(r).n)]
}),[500,4,10,12500,40,500,500]);
await c('#undo');
assert.equal(await v(()=>data.design.size),4);
await reset();
await csv('A,B\nA,X\nA,X\nA,Y\nA,Y\nB,X\nB,X\nB,X\nB,X\nB,Y\nB,Y\nB,Y\nB,Y');
await v(()=>{mode(false);createLink(...design.variables);relationships[0].cells=[[6,0],[0,6]];render()});
assert.equal(await p.inputValue('#cTableTol'),'20');
assert.deepEqual(await v(()=>{
 const r=activeRelation(),p=catMeasure(r);
 const goal=[[50,50],[50,50]],t=[[60,40],[40,60]];
 const e={r:{...r,cells:goal},goal},q={...p,t,n:200};
 return [catState(e.r,q),wholeLoss(e,q),wholeLoss(e,{...q,t:[[61,39],[40,60]]}),wholeLoss({...e,r:{...e.r,tableTolerance:0}},q)]
}),['目標達成',0,2,40]);
await p.fill('#cTableTol','0');
const beforeSmallTable=await v(()=>catMeasure(relationships[0]).t);
const tableWire=p.locator('#wires [data-link="0"] text');
assert.equal(await tableWire.textContent(),'V = 0');
await c('#cStart');
assert.equal(await p.inputValue('#wholeBody input[aria-label*="目標件数の許容誤差"]'),'0');
await p.selectOption('#policy','strict');
await c('#wholeStart');
await p.waitForSelector('#wholeApply');
assert.ok(await v(()=>whole.result.hits===0&&whole.result.plans.length));
const candidateSmallTable=await v(()=>whole.edges[0].q.t);
assert.notDeepEqual(candidateSmallTable,beforeSmallTable);
assert.deepEqual(candidateSmallTable,[[4,0],[2,6]]);
await c('#wholeApply');
assert.deepEqual(await v(()=>catMeasure(relationships[0]).t),candidateSmallTable);
assert.equal(await tableWire.textContent(),'V = 0.71');
assert.deepEqual(await v(()=>relationships[0].cells),[[6,0],[0,6]]);
await reset();
await csv('A,B\nA,X\nA,Y\nB,X\nB,Y');
await v(()=>{mode(false);createLink(...design.variables);relationships[0].cells=[[2,0],[0,2]];render()});
const cells=p.locator('#editor .cNum');
assert.equal(await cells.first().inputValue(),'100');
assert.deepEqual(await v(()=>relationships[0].cells),[[2,0],[0,2]]);
await p.selectOption('#cInputMode','column');
await cells.nth(2).fill('37.5');
assert.equal(await cells.first().inputValue(),'62.5');
await c('#saveTarget');
assert.ok(await v(()=>!whole&&targetSaved(activeRelation())&&catSame(activeRelation().cells,[[1,1],[1,1]])&&catSame(catMeasure(activeRelation()).t,[[1,1],[1,1]])));
await cells.first().fill('0');
assert.equal(await cells.nth(2).inputValue(),'100');
await c('#saveTarget');
assert.deepEqual(await v(()=>activeRelation().cells),[[0,1],[2,1]]);
await c('#jointAside');
assert.deepEqual(await v(()=>[whole.edges[0].r.cells,!!whole.job,!!whole.result]),[[[0,1],[2,1]],false,false]);
await v(()=>closeWhole());
await reset();
await csv('A,B\n'+Array.from({length:100},(_,i)=>[i<98?'A':i===98?'B':'C',i%2?'X':'Y'].join(',')).join('\n'));
await v(()=>{mode(false);createLink(...design.variables)});
assert.equal(await p.inputValue('#cMode'),'0');
assert.ok(await p.isVisible('#cInputMode'));
const catInputs=p.locator('#editor .cNum');
const catInputValues=()=>catInputs.evaluateAll(inputs=>inputs.map(input=>input.valueAsNumber));
assert.equal(await p.inputValue('#cInputMode'),'row');
await catInputs.first().fill('12.5');
assert.deepEqual(await catInputValues(),[12.5,87.5,100,0,0,100]);
await catInputs.nth(1).fill('100');
assert.deepEqual(await catInputValues(),[0,100,100,0,0,100]);
await p.selectOption('#cInputMode','column');
await catInputs.first().fill('75');
assert.deepEqual(await catInputValues(),[75,98,2,0,23,2]);
await p.selectOption('#cInputMode','count');
await catInputs.first().fill('12');
for(const [inputMode,expected] of [
 ['row',[50,50,100,0,0,100]],
 ['column',[98,98,2,0,0,2]],
 ['total',[49,49,1,0,0,1]]
]){
 await p.selectOption('#cInputMode',inputMode);
 assert.deepEqual(await catInputValues(),expected)
}
await p.selectOption('#cInputMode','count');
assert.deepEqual(await catInputValues(),[12,49,1,0,0,1]);
await p.selectOption('#cInputMode','total');
await catInputs.first().fill('60.5');
const ratioValues=await catInputValues();
await c('#cAllocate');
assert.equal(await p.inputValue('#cInputMode'),'total');
assert.deepEqual(await catInputValues(),ratioValues);
assert.ok(await p.locator('#cGoalDetails').evaluate(details=>details.open));
assert.match(await p.innerText('#cGoalDetails > summary'),/100 件/);
assert.deepEqual(await v(()=>relationships[0].cells),[[54,44],[1,0],[0,1]]);
await c('#cReset');
await p.selectOption('#cMode','1');
assert.equal(await p.locator('#editor .cNum,#editor .cPct').count(),0);
await p.selectOption('#cMode','0');
assert.ok(await p.isVisible('#cInputMode'));
await p.selectOption('#cMode','1');
await p.fill('#cV','0.345');
assert.equal(await v(()=>relationships[0].target),.345);
await c('#cStart');await c('#wholeStart');
await p.waitForSelector('#wholeApply');
assert.ok(await v(()=>whole.nodes.every(n=>n.access===2)));
assert.match(await p.innerText('#wholeBody'),/0\.35/);
await c('#wholeApply');
assert.ok(await v(()=>{const p=measurement(relationships[0]);return p.r>=.3&&Math.min(...p.R,...p.C)>=5}));
assert.ok(await p.isChecked('#showDesigned'));
assert.equal(await v(()=>activeLink),await v(()=>relationships[0].id));
assert.equal(await p.inputValue('#editor #catDisplay'),'row');
assert.deepEqual(await p.locator('#editor #catHeat td').allTextContents(),await v(()=>{
 const p=measurement(activeRelation());
 return p.t.flatMap((row,i)=>row.map(n=>p.R[i]?pct(n/p.R[i]):'算出不可'))
}));
await c('#undo');
assert.equal(await v(()=>data.columns[0][99]),'C');
await c('#redo');
assert.ok(await v(()=>medium(relationships[0],measurement(relationships[0]))));
await reset();
await v(async()=>{
 const d=blank();d.seed=371;
 d.variables=Array.from({length:5},(_,i)=>variable('x'+i));d.relationships=[];
 for(const [i,a] of d.variables.entries())for(const b of d.variables.slice(i+1))d.relationships.push(newLink(a.id,b.id,.95));
 replaceDesign(d);
 for(const seed of [3,4,5]){
 const w=makeWhole(true);w.seed=seed;w.level=0;
 if((await searchWhole(w,{})).hits!==10)throw Error('高相関の同時調整に失敗')
 }
});
await reset();
await csv('整数,小数,群\n'+Array.from({length:120},(_,i)=>[i,i/10,i<95?'A':'B'].join(',')).join('\n'));
const checks=await v(async()=>{
 const [x,y,g]=design.variables,results=[];
 globalOptions.rules=[x,y].map(v=>[v.id,{...ruleDefaults,access:2,legacy:true}]);
 for(const policy of ['relation','balanced'])for(const kind of ['r','means','eta']){
 const r=kind==='r'?newLink(x.id,y.id,-.7):newGroup(g,x);
 if(kind==='eta'){r.mode='eta';r.target=.4}
 if(kind==='means'){r.means=[['A',29.5],['B',89.5]];r.meanTolerance=.01}
 relationships=[r];
 const w=makeWhole(false);w.seed=57;w.level=0;w.policy=policy;configureFlex(w);
 const z=await searchWhole(w,{}),q=w.edges[0].q;
 results.push({kind,hits:z.hits,cost:z.distribution,cols:w.nodes.slice(0,2).map(n=>[n.orig,n.col]),
 groups:q.groups?.map(h=>h.n),effect:q.r})
 }
 return results
});
for(const result of checks){
 assert.equal(result.hits,1);assert.equal(result.cost,0);
 for(const pair of result.cols)checkRange(...pair);
 assert.ok(result.cols[0][1].every(x=>Number.isInteger(+x)));
 if(result.groups)assert.ok(Math.min(...result.groups)>=5);
 if(result.kind==='eta')assert.ok(result.effect>=.4); // 初期状態で超えていれば分散を変える必要はない
}
await reset();
await v(async()=>{
 for(let seed=1;seed<=20;seed++){
 const d=minimumSample();d.seed=seed;replaceDesign(d);
 const w=makeWhole(true);w.level=0;await searchWhole(w,{});
 const [x,y]=w.nodes.map(n=>stats(n.v,n.col));
 if(Math.abs(x.mean-w.nodes[0].center)>25||x.min<0||x.max>100||Math.abs(y.mean-w.nodes[1].center)>10||y.min<20||y.max>60||!(w.edges[0].q.r>=.5&&w.edges[1].q.r>=.06&&w.edges[1].q.groups.every(h=>h.n>=5)))throw Error('3変数の下限未達 '+seed)
 }
});
await reset();
await v(()=>{
 const d=blank();d.variables=['continuous','integer','nominal','ordinal','binary'].map((t,i)=>variable('列名'+i,t));
 replaceDesign(d);run(false);mode(false);
 const before=JSON.stringify(data.columns);
 const oldStats=stats,oldObserved=observed;
 const guard=f=>(v,...args)=>{if(v.identifier)throw Error('識別用の集計 '+v.name);return f(v,...args)};
 stats=guard(stats);observed=guard(observed);
 $('showObserved').checked=true;
 function check(i,on){
 mode(false);choose(i);toggleIdentifier(on);
 const d=data.design;
 if(!!d.variables[i].identifier!==on||JSON.stringify(data.columns)!==before)throw Error('列の同期');
 const n=d.variables.filter(canPair).length,m=d.variables.filter(groupVar).length;
 if(networkPairs().total!==n*(n-1)/2||mixedNetwork().total!==n*m||catNetwork().total!==m*(m-1)/2||netPairs.some(p=>p.variableIds.some(id=>variableById(id).identifier)))throw Error('ネットワーク');
 mode(true);
 for(const t of [0,1,2,3,4,5,6]){
 tab=t;results();
 const root=$('result');
 if(t===2&&[...root.querySelectorAll('select option')].map(o=>+o.value).join()!==d.variables.flatMap((v,j)=>v.identifier?[]:[j]).join())throw Error('グラフ列番号');
 for(const x of d.variables)if(x.identifier&&root.textContent.includes(x.name)!==[0,3].includes(t))throw Error('表示 '+t+' '+x.name)
 }
 if(!on&&!statistics(d).includes(d.variables[i].name))throw Error('復帰')
 }
 try{for(let i=0;i<5;i++)check(i,true);for(let i=4;i>=0;i--)check(i,false)}
 finally{stats=oldStats;observed=oldObserved}
});
await reset();
await p.setInputFiles('#file',{name:'numeric.csv',mimeType:'text/csv',buffer:Buffer.from('金額,時間,分類\n100,1.5,A\nNA,不明,B\n-999,2.5,B\n300,3.5,A')});
await p.waitForSelector('#importBody select');
await p.fill('#missingTokens','NA\n-999');
await p.check('#invalidNumbers');
await p.locator('#importBody select').nth(0).selectOption('integer');
await p.locator('#importBody select').nth(1).selectOption('continuous');
await c('#accept');
const verifyImport=async()=>assert.deepEqual(await v(()=>{
 mode(true);tab=1;results();
 const cols=design.variables.slice(0,2).map(x=>observed(x,comparisonSource(x)));
 return [cols.map(s=>[s.n,s.missing,s.mean]),$('result').textContent.includes('CSV読み込み時（名義尺度）'),$('result').textContent.includes('水準'),original.columns[0][2]]
}),[[[2,2,200],[3,1,2.5]],false,true,'-999']);
await verifyImport();
const downloadImport=p.waitForEvent('download');await v(()=>save(true));
const savedImport=fs.readFileSync(await (await downloadImport).path());
await reset();await p.setInputFiles('#file',{name:'numeric.json',mimeType:'application/json',buffer:savedImport});await p.waitForFunction(()=>!!data);await verifyImport();
await v(()=>{delete original.missingRows});assert.ok(await v(()=>!statistics(data.design).includes('CSV読み込み時（名義尺度）')));
await reset();
await p.setInputFiles('#file',{name:'types.csv',mimeType:'text/csv',buffer:Buffer.from('金額,時間,分類\n100,1.5,A\nNA,2.5,B\n200,3.5,A\n300,4.5,B')});
const changeType=t=>p.selectOption('#common select[data-key=type]',t);
await p.locator('#importBody select').first().selectOption('nominal');
await c('#accept');
const sourceColumns=await v(()=>data.columns);
await v(()=>{choose(0);$('showObserved').checked=true;render()});
await changeType('integer');
assert.deepEqual(await v(()=>[selected().method,selected().mean,selected().sd,selected().missing,data.design.variables[0].type,networkPairs().total,mixedNetwork().total,catNetwork().total,!!stale()]),['independent',200,100,1,'integer',1,2,0,false]);
assert.deepEqual(await v(()=>data.columns),sourceColumns);
await v(()=>{validateSnapshot(data);generate(design);relationships=[newLink(design.variables[0].id,design.variables[1].id,.5)];render()});
await changeType('ordinal');
assert.deepEqual(await v(()=>[selected().levels.map(x=>x.label),relationships.length,networkPairs().total,catNetwork().total]),[[100,200,300],0,0,1]);
await c('#undo');
assert.deepEqual(await v(()=>[selected().type,relationships.length]),['integer',1]);
await c('#redo');
assert.equal(await v(()=>selected().type),'ordinal');
await changeType('binary');
assert.equal(await v(()=>selected().type),'ordinal');assert.match(await p.innerText('#error'),/二値/);
await v(()=>choose(1));await changeType('integer');
assert.match(await p.innerText('#error'),/小数/);
await p.selectOption('#method','fixed');await changeType('nominal');
assert.equal(await v(()=>data.design.variables[1].type),'nominal');
await changeType('integer');assert.match(await p.innerText('#error'),/小数/);
assert.ok(await v(()=>locked(selected())&&selected().type==='nominal'&&fixed.get(selected().id)===data.columns[1]));
assert.deepEqual(await v(()=>data.columns),sourceColumns);
await reset();
await v(()=>{const d=blank();d.variables=[variable('元の整数','integer',{missing:2})];replaceDesign(d);run(false);mode(false);choose(0)});
const generatedBefore=await v(()=>data.columns);
await changeType('nominal');
assert.ok(await v(()=>!stale()&&selected().levels.reduce((a,b)=>a+b.weight,0)===design.size-2));
await changeType('continuous');
assert.deepEqual(await v(()=>data.columns),generatedBefore);
assert.ok(await v(()=>selected().method==='independent'&&selected().missing===2&&selected().mean===stats(selected(),data.columns[0]).mean&&!!generate(design)));
assert.deepEqual(errors,[]);
for(const kind of ['more','less','spearman']){
 await reset();
 await p.evaluate(kind=>{
 const vars=kind==='spearman'?[variable('順位','ordinal'),variable('得点')]:[variable('行','nominal'),variable('列','nominal')];
 replaceDesign({...blank(),seed:42,variables:vars});createLink(...vars)
 },kind);
 if(kind==='spearman'){
 assert.equal(await p.inputValue('#gMode'),'spearman');await p.fill('#gEta','0.65');await p.selectOption('#gTrend','-1');assert.equal(await p.inputValue('#gEta'),'-0.65');await c('#gStart');await c('#wholeStart')
 }else{
 await p.selectOption('#cMode','1');
 await p.selectOption('.cDirection[data-i="1"][data-j="2"]',kind==='more'?'1':'-1');
 await p.selectOption('.cDirection[data-i="1"][data-j="1"]',kind==='more'?'-1':'1');
 await c('#cStart');await c('#wholeStart')
 }
 await c('#wholeApply');
 assert.ok(await v(()=>{validateLinks(design,relationships);return stateOf(relationships[0])==='目標達成'}))
 if(kind==='spearman'){
 assert.ok(await p.isChecked('#showDesigned'));
 await p.uncheck('#showDesigned');
 assert.match(await p.innerText('#observedList'),/ρ = -/);
 await v(()=>inspectPair(0));
 await p.selectOption('#editor .mixedMetric','eta');
 assert.match(await p.innerText('#observedList'),/η² =/);
 await p.selectOption('#ordinalMetric','spearman');
 assert.match(await p.innerText('#editor'),/Spearman ρ = -/);
 await v(()=>{tab=5;mode(true)});
 assert.match(await p.innerText('#result'),/Spearman ρ = -/);
 await p.selectOption('#result .mixedMetric','eta');
 assert.match(await p.innerText('#result'),/η² =/);
 assert.equal(await v(()=>relationships[0].mode),'spearman')
 }
}
assert.ok(await v(()=>{
 const g=variable('段階','ordinal',{order:['低','中','高']}),m=variable('点');
 const z=rankMeasure(g,m,['高','低','中','低',null],[1,3,2,3,10]);
 return z.n===4&&Math.abs(z.r+1)<1e-10
}));
assert.deepEqual(errors,[]);
for(const type of ['binary','nominal','ordinal']){
 await reset();
 await p.evaluate(type=>{
 const vars=[variable('段階','ordinal'),variable('反応',type)];
 replaceDesign({...blank(),seed:42,variables:vars});createLink(...vars)
 },type);
 assert.equal(await p.inputValue('#cMode'),'0');
 await p.selectOption('#cMode','1');
 await p.locator('.cTrend').first().selectOption('-1');
 if(type==='binary')assert.equal(await p.locator('.cTrend').nth(1).inputValue(),'1');
 if(type==='nominal'){
 await p.locator('.cTrend').nth(1).selectOption('-1');
 assert.ok(await p.locator('.cTrend').nth(2).evaluate(el=>el.querySelector('option[value="-1"]').disabled));
 await p.locator('.cTrend').nth(1).selectOption('1')
 }
 await c('#cStart');await c('#wholeStart');await c('#wholeApply');
 assert.ok(await v(()=>{const r=relationships[0];return r.trend&&stateOf(r)==='目標達成'}))
}
assert.deepEqual(errors,[]);
await reset();
await v(()=>{
 const vars=[variable('順位A','ordinal'),variable('順位B','ordinal')];
 replaceDesign({...blank(),seed:42,variables:vars});createLink(...vars)
});
await p.selectOption('#cMode','2');
await p.fill('#cV','0.65');await p.selectOption('#cTrendSign','-1');
await c('#cStart');await c('#wholeStart');await c('#wholeApply');
assert.ok(await p.isChecked('#showDesigned'));
await p.uncheck('#showDesigned');
assert.match(await p.innerText('#observedList'),/ρ = -/);
await v(()=>inspectPair(0));
await p.selectOption('#editor .ordinalPairView','v');
assert.match(await p.innerText('#observedList'),/V =/);
await p.selectOption('#ordinalPairMetric','spearman');
assert.match(await p.innerText('#editor'),/Spearman ρ = -/);
await v(()=>{tab=6;mode(true)});
assert.match(await p.innerText('#result'),/Spearman ρ = -/);
await p.selectOption('#result .ordinalPairView','v');
assert.match(await p.innerText('#result'),/Cramérの V =/);
assert.ok(await v(()=>relationships[0].mode==='spearman'&&relationships[0].target===-.65));
assert.deepEqual(errors,[]);
console.log('PASS');
}finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
