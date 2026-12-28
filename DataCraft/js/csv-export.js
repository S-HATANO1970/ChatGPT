'use strict';
// ファイル入出力
function display(v,x){
 if(x===null)return '';
 const digits=locked(v)?v.displayDigits:v.type==='continuous'?v.digits:null;
 if(finite(x)&&integer(digits)&&Number(x.toFixed(digits))===x)return x.toFixed(digits);
 return String(x)
}
function row(data,i){
 const d=data.design;
 return [...(d.includeId?[i+1]:[]),...d.variables.map((v,j)=>data.columns[j][i]===null?null:display(v,data.columns[j][i]))]
}
function headings(d){return [...(d.includeId?['ID']:[]),...d.variables.map(v=>v.name)]}
function csvLine(values){return values.map(x=>{const s=String(x??'');return /[",\r\n]/.test(s)?'"'+s.replaceAll('"','""')+'"':s}).join(',')+'\r\n'}
function download(name,parts,type){
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob(parts,{type}));link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
function exportCSV(){
 if(!data||stale())return;
 const parts=['\uFEFF',csvLine(headings(data.design))];let chunk='';
 for(let i=0;i<data.design.size;i++){chunk+=csvLine(row(data,i));if(i%5000===4999){parts.push(chunk);chunk=''}}
 parts.push(chunk);download(data.design.name+(original?'_編集後':'')+'.csv',parts,'text/csv;charset=utf-8')
}
