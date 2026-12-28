'use strict';
globalThis.DataWorksCSV=(()=>{
const missing=new Set(['','NA','N/A','NULL','-']);
function read(source,names,rows,raw){
  let csv;
  try{csv=new TextDecoder('utf-8',{fatal:true}).decode(source);}
  catch{csv=new TextDecoder('shift_jis',{fatal:true}).decode(source);}
  const columns=names.map(()=>[]);
  if(raw)for(const name of names)raw.set(name,[]);
  let line=0;
  parse(csv,',',row=>{
    if(row.length!==names.length)throw Error('CSVの列数を確認できません。');
    if(line++)row.forEach((v,j)=>{
      raw?.get(names[j]).push(v);
      columns[j].push(missing.has(v)||!v.trim()?null:v);
    });
  });
  if(line!==rows+1)throw Error('CSVの行数が一致しません。');
  return new Map(names.map((name,i)=>[name,columns[i]]));
}
function parse(csv,separator,emit,strict=false){
  let row=[],field='',quoted=false,start=true,closed=false,error='';
  for(let i=0;i<=csv.length;i++){
    const c=csv[i]??'\n';
    if(quoted){
      if(c!=='"')field+=c;
      else if(csv[i+1]==='"'){field+='"';i++;}
      else {quoted=false;closed=true;}
    }else if(c===separator||c==='\n'||c==='\r'){
      if(c===separator||row.length||!start)row.push(field);
      field='';start=true;closed=false;
      if(c!==separator&&row.length){
        emit(row,error);
        row=[];error='';
      }
    }else if(start&&c==='"'){quoted=true;start=false;}
    else if(strict||!start||c!==' '){
      if(strict&&(closed||c==='"'))error='引用符が不正です';
      field+=c;start=false;
    }
  }
  if(quoted){
    if(!strict)throw Error('CSVの行数が一致しません。');
    emit([...row,field.trimEnd()],'引用符が閉じていません');
  }
}
function applyDefaults(source,variables,rows){
  const candidates=variables.filter(v=>v.can_ordinal && v.type==='numeric');
  if(!candidates.length)return;
  const columns=read(source,variables.map(v=>v.name),rows);
  for(const variable of candidates){
    const values=columns.get(variable.name);
    if(values.some(x=>x!==null)&&values.every(x=>x===null||(Number.isInteger(+x)&&+x<=7))){
      variable.type='ordinal';
      variable.autoOrdinal=true;
    }
  }
}
const numeric=v=>v===null||!Number.isFinite(+v)?null:+v;
function workingColumns({source,names,rows,transforms},raw){
  const columns=read(source,names,rows,raw);
  for(const {name,method,target,values} of transforms){
    if(values){columns.set(target,values);continue;}
    const x=columns.get(name).map(numeric);
    const {mean,sd}=StructureMetrics.moments(x.filter(Number.isFinite));
    const convert=method==='z'?v=>(v-mean)/sd:method==='ln'?Math.log:Math.log10;
    columns.set(target,x.map(v=>v===null?null:String(convert(v))));
  }
  return columns;
}
function describe(columns,{name,type}){
    const raw=columns.get(name);
    const values=type==='category'?raw:raw.map(numeric);
    const valid=values.filter(x=>x!==null);
    const summary={n:valid.length,missing:values.length-valid.length};
    if(type==='numeric'){
      if(valid.length)Object.assign(summary,StructureMetrics.stats(valid));
      summary.integer=valid.length>0&&valid.every(Number.isInteger);
    }else{
      const counts=new Map();
      for(const value of valid)counts.set(value,(counts.get(value)||0)+1);
      summary.levels=Array.from(counts);
      if(type==='ordinal')summary.levels.sort(([a],[b])=>a-b);
    }
    return {name,type,values,summary};
}
return {read,parse,applyDefaults,workingColumns,describe};
})();
