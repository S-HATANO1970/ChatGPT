'use strict';
// バージョン2。設計ファイルには値配列を含めない。
function save(project=false){
 attempt(()=>{
 validate(design);
 validateLinks(design,relationships);
 const doc={...design,version:4,relationships,adjustmentRules:globalOptions.rules,globalOptions:globalOptions.weights?{...globalOptions,rules:undefined}:undefined,format:project?'project':'design',layout:{nodes:Object.fromEntries(positions),viewport}};
 if(project){
 doc.baseline=baseline;doc.editLog=editLog;
 doc.original=original;doc.current=data;doc.fixed=Object.fromEntries(fixed);
 doc.ui={index,tab,chart,page,analysis:workspace.hidden,showOriginal};
 if(design.variables.some(v=>locked(v)&&!fixed.has(v.id)))throw Error('固定値が不足しています。完全なプロジェクトを読み込むか、独立生成に変更してください。')
 }else if((original||baseline||data?.edited?.length||design.variables.some(locked))&&!confirm('設計のみ保存すると、CSV読み込み時のデータ・現在のデータ・固定値・復元ポイント・編集履歴は含まれません。完全な復元にはプロジェクト保存を使用してください。続けますか？'))return;
 download(design.name+(project?'.project':'.design')+'.json',[JSON.stringify(doc,null,2)],'application/json')
 })
}
function openDocument(doc){
 if(!doc||![1,2,3,4].includes(doc.version)||!Array.isArray(doc.variables))throw Error('未対応の設計形式です。');
 const {version,name,size,seed,includeId,variables,layout}=doc;
 const d={version:2,name,size,seed,includeId,relationships:doc.relationships===undefined?[]:doc.relationships,variables:version===1?variables.map(v=>({...v,origin:'new',method:'independent'})):variables,layout};
 validate(d);validateLinks(d,d.relationships);d.globalOptions={...readGlobal(doc.globalOptions),rules:readRules(doc.adjustmentRules)};
 if(version===1||doc.format==='design')return replaceDesign(d);
 if(doc.format!=='project')throw Error('保存形式が不正です。');
 const {original:o,current:c,ui}=doc,f=new Map();
 if(o!==null){
 if(!o||!integer(o.size)||o.size<1||![o.headers,o.columns,o.ids,o.types].every(Array.isArray)||new Set(o.ids).size!==o.ids.length||[o.columns,o.headers,o.types].some(a=>a.length!==o.ids.length))throw Error('CSV読み込み時のデータが不正です。');
 o.ids.forEach((id,i)=>{
 if(!named(id)||typeof o.headers[i]!=='string'||typeof o.types[i]!=='string'||!Object.hasOwn(types,o.types[i]))throw Error('CSV読み込み時の列が不正です。');
 if(o.missingRows!==undefined&&(!Array.isArray(o.missingRows)||!Array.isArray(o.missingRows[i])||!o.missingRows[i].every(j=>integer(j)&&j>=0&&j<o.size)))throw Error('CSVの欠損指定が不正です。');
 checkValues({name:o.headers[i],type:o.types[i]},o.columns[i],o.size)
 })
 }
 if(c!==null)validateSnapshot(c);
 if(doc.baseline!=null)validateSnapshot(doc.baseline);
 if(doc.editLog!==undefined&&(!Array.isArray(doc.editLog)||!doc.editLog.every(l=>l&&named(l.action)&&typeof l.name==='string'&&integer(l.count)&&l.count>=0)))throw Error('編集履歴が不正です。');
 for(const v of d.variables.filter(locked)){
 const col=doc.fixed?.[v.id];checkValues(v,col,d.size);
 const j=c?.design.variables.findIndex(x=>x.id===v.id)??-1;
 if(j>=0&&locked(c.design.variables[j])&&c.design.size===d.size&&col.some((x,k)=>x!==c.columns[j][k]))throw Error(v.name+' の固定値と現在値が一致しません。');
 f.set(v.id,col)
 }
 if(o)for(const v of [...d.variables,...(c?.design.variables??[])]){
 if(v.origin==='csv'&&!o.ids.includes(v.sourceId))throw Error(v.name+' のCSV読み込み時の列が見つかりません。')
 }
 replaceDesign(d,{original:o,current:c,fixed:f,ui,baseline:doc.baseline,editLog:doc.editLog})
}
$('file').onchange=async e=>{
 const file=e.target.files[0];if(!file)return;e.target.value='';
 const extension=file.name.split('.').pop().toLowerCase();
 try{
 if(extension==='csv')await openCSV(file);
 else if(extension==='json')openDocument(JSON.parse(await file.text()));
 else throw Error('JSON または CSV ファイルを選んでください。')
 }catch(err){error('ファイルを読み込めません。'+err.message)}
};
