'use strict';
importScripts('metrics.js?v=dash1');
importScripts('../dashboard/quality.js?v=2');
importScripts('csv.js?v=issues1');
importScripts('../cleaning.js?v=issues1');
function prepare(data){
  // クリーニングは絞り込み前の全行が対象。NAと空欄を区別できる元表記で診断する。
  const raw=data.indices?null:new Map();
  const columns=DataWorksCSV.workingColumns(data,raw);
  if(data.indices){
    for(const v of data.variables.filter(v=>v.use&&!v.isIdentifier)){
      const full=columns.get(v.name);
      columns.set(v.name,data.indices.map(i=>full[i]));
    }
  }
  return data.variables.filter(v=>v.use&&!v.isIdentifier).map(v=>{
    const info=DataWorksCSV.describe(columns,v);
    if(raw){
      const values=raw.get(v.name)??columns.get(v.name).map(x=>String(x??''));
      info.cleaningCount=Cleaning.columnIssues(values,v).length;
    }
    return info;
  });
}
self.onmessage=({data})=>{
  try{
    const model=StructureMetrics.network(prepare(data));
    model.quality=dashboardQuality(model.vars,data.indices);
    self.postMessage(model);
  }
  catch(e){self.postMessage({error:e.message});}
};
