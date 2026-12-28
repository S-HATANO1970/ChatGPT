'use strict';
// Row numbers here refer to records after CSV parsing, starting at one.
function dashboardQuality(vars,indices){
  const rowNumber=i=>(indices?.[i]??i)+1;
  const n=vars[0]?.values.length||0;
  const seen=new Map(),patterns=new Map(),examples=[];
  let complete=0,duplicates=0,missing=0;
  const columns=vars.map(({type,summary:s})=>{
    const fence=1.5*(s.q3-s.q1);
    const constant=s.n>0&&(s.levels?s.levels.length===1:s.min===s.max);
    return {constant,low:s.q1-fence,high:s.q3+fence,numeric:type==='numeric',count:0,rows:[]};
  });
  const row=new Array(vars.length);
  for(let i=0;i<n;i++){
    const absent=[];
    for(let j=0;j<vars.length;j++){
      const x=row[j]=vars[j].values[i],c=columns[j];
      if(x===null)absent.push(j);
      else if(c.numeric&&(x<c.low||x>c.high)){
        c.count++;
        if(c.rows.length<20)c.rows.push([rowNumber(i),x]);
      }
    }
    if(!absent.length)complete++;
    else{
      missing+=absent.length;
      const key=absent.join(',');
      patterns.set(key,(patterns.get(key)||0)+1);
    }
    const key=JSON.stringify(row);
    if(seen.has(key)){
      duplicates++;
      if(examples.length<20)examples.push([rowNumber(i),seen.get(key)]);
    }else seen.set(key,rowNumber(i));
  }
  return {n,complete,duplicates,examples,missing,columns,patternCount:patterns.size,
    patterns:[...patterns].sort((a,b)=>b[1]-a[1]).slice(0,20)};
}
