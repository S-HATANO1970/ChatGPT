'use strict';
window.DashboardWidgets=(()=>{
  const {esc,fmt}=DataStructure.variableUI;
  const {metrics}=DashboardLayout;
  function metric(values,key){
    const valid=values.filter(x=>x!==null);
    if(key==='missing')return values.length-valid.length;
    if(key==='n')return valid.length;
    if(!valid.length||typeof valid[0]!=='number')return null;
    if(key==='sum')return valid.reduce((a,b)=>a+b,0);
    return StructureMetrics.stats(valid)[key];
  }
  function draw(root,c,v,group,plot){
    if(c.kind==='text'){root.innerHTML=`<article class="dl-text">${esc(c.text)}</article>`;return;}
    const s=v.summary;
    function content(html){root.innerHTML=`<article><h3>${esc(v.name)}</h3>${html}</article>`;}
    if(c.kind==='number'){
      content(`<small>${metrics[c.metric]}</small><strong>${fmt(metric(v.values,c.metric))}</strong>`);return;
    }
    if(c.kind==='box'){
      if(!s.n||v.type!=='numeric')return content('有効な量的変数を選択してください。');
      const x=t=>12+296*(t-s.min)/(s.max-s.min||1);
      content(`<svg width="100%" viewBox="0 0 320 64"><path stroke="#125f76" d="M12 32H${x(s.max)} M12 20v24 M${x(s.max)} 20v24"/>
        <rect x="${x(s.q1)}" width="${x(s.q3)-x(s.q1)}" y="12" height="40" fill="#ccedf1" stroke="#125f76"/>
        <path stroke="#075261" stroke-width="3" d="M${x(s.median)} 12v40"/></svg>
        <p>最小 ${fmt(s.min)}　Q1 ${fmt(s.q1)}　中央値 ${fmt(s.median)}　Q3 ${fmt(s.q3)}　最大 ${fmt(s.max)}</p>`);return;
    }
    let rows=[],label=metrics[c.metric];
    if(group){
      const groups=new Map();
      group.values.forEach((x,i)=>{
        if(x===null)return;
        if(!groups.has(x))groups.set(x,[]);
        groups.get(x).push(v.values[i]);
      });
      rows=Array.from(groups,([x,values])=>[x,metric(values,c.metric)]);
      if(group.type!=='category')rows.sort((a,b)=>a[0]-b[0]);
      label=group.name+' 別の'+label;
    }else if(v.type==='numeric'&&!['n','missing'].includes(c.metric)){
      rows=[[v.name,metric(v.values,c.metric)]];
    }else if(c.metric==='missing')rows=[['欠損',s.missing]];
    else{
      rows=plot?.bins.map(b=>[b.label,b.part])??[];
      label='水準・階級別の度数';
    }
    if(!rows.length)return content('有効値がありません。');
    const truncated=rows.length>100;
    rows=rows.slice(0,100);
    const valid=rows.map(r=>r[1]).filter(Number.isFinite);
    const lo=Math.min(0,...valid),hi=Math.max(0,...valid),pos=y=>100*(y-lo)/(hi-lo||1);
    let html=`<small>${esc(label)}${truncated?'（先頭100件を表示）':''}</small>`;
    if(c.kind==='table')html+='<div class="scroll"><table><tbody>'+rows.map(([x,y])=>`<tr><th>${esc(x)}</th><td>${fmt(y)}</td></tr>`).join('')+'</tbody></table></div>';
    else if(c.kind==='line'){
      const X=i=>48+252*i/Math.max(1,rows.length-1),Y=v=>126-pos(v);
      const path=rows.map(([,y],i)=>Number.isFinite(y)?(i&&Number.isFinite(rows[i-1][1])?'L':'M')+X(i)+' '+Y(y):'').join(' ');
      html+=`<svg viewBox="0 0 320 150" width="100%" font-size="10"><text x="2" y="29">${fmt(hi)}</text><text x="2" y="128">${fmt(lo)}</text>
        <path d="M48 ${Y(0)}H300" stroke="#bacbd9"/><path d="${path}" stroke="#117c86" stroke-width="2" fill="none"/>
        ${rows.map(([x,y],i)=>Number.isFinite(y)?`<circle cx="${X(i)}" cy="${Y(y)}" r="3" fill="#126384"><title>${esc(x)}　${fmt(y)}</title></circle>`:'').join('')}
        <text x="48" y="144">${esc(rows[0][0])}</text><text x="307" y="144" text-anchor="end">${rows.length>1?esc(rows.at(-1)[0]):''}</text></svg>`;
    }else html+=rows.map(([x,y])=>`<div class="dl-bar"><span>${esc(x)}</span><i>${Number.isFinite(y)?`<b style="left:${Math.min(pos(0),pos(y))}%;width:${Math.abs(pos(y)-pos(0))}%"></b>`:''}</i>${fmt(y)}</div>`).join('');
    content(html);
  }
  return {draw};
})();
