'use strict';
// step は上下ボタンの操作幅。直接入力や実測値の精度は制限しない。
function validDecimal(input){
 const v=input.validity;
 return finite(input.valueAsNumber)&&!v.badInput&&!v.rangeUnderflow&&!v.rangeOverflow&&!v.customError
}
const $=id=>document.getElementById(id), esc=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const decimalDisplay=new Intl.NumberFormat('en-US',{useGrouping:false,maximumFractionDigits:2});
const fmt=x=>finite(x)?decimalDisplay.format(x).replace(/^-0$/,'0'):'—';
const pct=x=>finite(x)?fmt(x*100)+'%':'—';
const numberField=x=>finite(x)?fmt(x):'';
const types={continuous:'連続値',integer:'整数値',binary:'二値',nominal:'名義尺度',ordinal:'順序尺度'};
const symbols={continuous:'1.2',integer:'123',binary:'0/1',nominal:'ABC',ordinal:'ⅠⅡ'};
const distributions={normal:'正規分布',uniform:'一様分布',decreasing:'右下がり（小さい値が多い）',increasing:'右上がり（大きい値が多い）',valley:'谷型（両端が高い）'};
const quantitative=v=>['continuous','integer'].includes(v.type);
const seed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
const blank=()=>({version:2,name:'Untitled',size:300,seed:seed(),includeId:true,variables:[]});
function level(type,i){
 let label='';
 for(let n=i+1;n;n=Math.floor((n-1)/26))label=String.fromCharCode(65+(n-1)%26)+label;
 return {label:type==='ordinal'?i+1:label,weight:1}
}
function variable(name,type='continuous',options={}){
 const params=quantitative({type})?{distribution:'normal',mean:50,sd:10,min:null,max:null,...(type==='continuous'?{digits:1}:{})}:type==='binary'?{probability:50}:{levels:Array.from({length:3},(_,i)=>level(type,i))};
 return {id:crypto.randomUUID(),name,type,origin:"new",method:"independent",missing:0,...params,...options}
}
function sample(){
 return {...blank(),name:'学生の生活・健康',variables:[
 variable('性別','binary',{probability:45}),variable('学年','nominal',{levels:[1,2,3,4].map(n=>({label:n+'年',weight:1}))}),
 variable('身長','continuous',{mean:165,sd:7}),variable('体重','continuous',{mean:58,missing:4}),
 variable('睡眠時間','continuous',{mean:7,sd:1,missing:3}),variable('運動習慣','binary',{probability:30}),
 variable('健康意識','ordinal',{levels:[1,2,4,2,1].map((weight,i)=>({label:i+1,weight}))})]}
}
const finite=Number.isFinite, integer=Number.isSafeInteger, named=s=>typeof s==='string'&&s.trim()&&!/[\r\n]/.test(s);
function validate(d){
 const errors=[],check=(ok,msg)=>{if(!ok)errors.push(msg)};
 if(!d||d.version!==2||!Array.isArray(d.variables))throw Error('設計形式またはバージョンが不正です。');
 check(named(d.name),'データセット名を入力してください。');
 check(integer(d.size)&&d.size>0,'サンプルサイズは正の整数にしてください。');
 check(integer(d.seed)&&d.seed>=0&&d.seed<=4294967295,'乱数シードは 0～4294967295 の整数にしてください。');
 check(typeof d.includeId==='boolean','ID列の設定が不正です。');
 const ids=new Set(),names=new Set(d.includeId?['ID']:[]);
 d.variables.forEach((v,i)=>{
 const fail=(ok,msg)=>check(ok,'変数 '+(i+1)+'「'+(v?.name||'未入力')+'」 '+msg);
 if(!v||typeof v!=='object'||Array.isArray(v)){fail(false,'変数形式が不正です。');return}
 fail(named(v.id)&&!ids.has(v.id),'内部IDが不正または重複しています。');ids.add(v.id);
 const name=String(v.name).trim();
 fail(named(v.name)&&!names.has(name),'変数名が空または重複しています。');names.add(name);
 fail(['new','csv'].includes(v.origin)&&['fixed','independent'].includes(v.method),'由来または生成方法が不正です。');
 fail(v.origin==='new'?v.sourceId===undefined:named(v.sourceId),'CSV読み込み時の列IDが不正です。');
 if(v.order!==undefined)fail(Array.isArray(v.order)&&v.order.every(ordered)&&new Set(v.order).size===v.order.length,'順序が不正です。');
 if(locked(v)){
 fail(v.limits===undefined||Array.isArray(v.limits)&&v.limits.length===2&&v.limits.every(x=>x===null||finite(x)),'上下限が不正です。');
 fail(v.displayDigits===undefined||integer(v.displayDigits)&&v.displayDigits>=0&&v.displayDigits<=12,'固定値の小数桁数が不正です。');
 fail(!v.order||Array.isArray(v.order)&&v.order.every(ordered)&&new Set(v.order).size===v.order.length,'水準順が不正です。');
 fail(v.identifier===undefined||typeof v.identifier==='boolean','識別用設定が不正です。');
 if(typeof v.type!=='string'||!Object.hasOwn(types,v.type))fail(false,'型が不正です。');
 return
 }
 fail(!v.identifier,'識別用変数は固定してください。');
 fail(integer(v.missing)&&v.missing>=0&&v.missing<=d.size,'欠損値数は0～サンプルサイズの整数です。');
 if(typeof v.type!=='string'||!Object.hasOwn(types,v.type)){fail(false,'型が不正です。');return}
 if(quantitative(v)){
 const normal=v.distribution==='normal';
 fail(typeof v.distribution==='string'&&Object.hasOwn(distributions,v.distribution),'分布を選択してください。');
 const constant=normal&&(v.origin==='csv'||!!v.observedBounds)&&v.sd===0&&v.min===v.max&&v.mean===v.min;
 if(normal){fail(finite(v.mean),'平均値を入力してください。');fail(constant||finite(v.sd)&&v.sd>0,'標準偏差は正の値にしてください。')}
 for(const k of ['min','max'])fail(normal&&v[k]===null||finite(v[k])&&(v.type!=='integer'||integer(v[k])),(k==='min'?'下限値':'上限値')+'が不正です。'+(v.type==='integer'?'整数を指定してください。':''));
 if(v.type==='continuous')fail(integer(v.digits)&&v.digits>=0&&v.digits<=12,'小数桁数は0～12の整数です。');
 if(finite(v.min)&&finite(v.max)){
 fail(constant||v.min<v.max,'下限値を上限値より小さくしてください。');
 if(v.type==='continuous'&&integer(v.digits)&&v.digits>=0&&v.digits<=12)fail(round(v.min,v)>=v.min&&round(v.min,v)<=v.max||round(v.max,v)<=v.max&&round(v.max,v)>=v.min||v.max-v.min>=10**(-v.digits),'範囲内に指定桁数で表せる値がありません。')
 }
 }else if(v.type==='binary')fail(finite(v.probability)&&v.probability>=0&&v.probability<=100,'1の出現確率は0～100%です。');
 else{
 if(!Array.isArray(v.levels)||!v.levels.length||v.levels.length>Math.max(1000,d.size)){fail(false,'水準数は1～'+Math.max(1000,d.size)+'です。');return}
 const labels=new Set();let sum=0;
 v.levels.forEach((l,j)=>{
 if(!l||typeof l!=='object'){fail(false,'水準形式が不正です。');return}
 const key=String(l.label);
 fail((v.type==='ordinal'?ordered(l.label):typeof l.label==='string'&&key)&&!labels.has(key),'水準 '+(j+1)+' の名称が不正または重複しています。');labels.add(key);
 fail(finite(l.weight)&&l.weight>=0,'水準 '+(j+1)+' の重みは非負の数です。');sum+=l.weight
 });fail(finite(sum)&&sum>0,'重みの合計は正の有限値にしてください。')
 }
 });
 if(errors.length)throw Error(errors.join('\n'))
}
