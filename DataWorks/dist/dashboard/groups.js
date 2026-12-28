'use strict';
window.DashboardGroups=(()=>{
  const {esc,fmt}=DataStructure.variableUI;
  const {matching,describe}=DashboardFilters;
  const types=['numeric','ordinal','category'];
  function valid(c){
    if(!c||typeof c.name!=='string'||!types.includes(c.type))return false;
    if(Array.isArray(c.values))return c.values.length>0&&c.values.every(x=>x===null||
      (c.type==='category'?typeof x==='string':Number.isFinite(x)));
    return c.type==='numeric'&&[c.min,c.max].every(x=>x===null||Number.isFinite(x))
      &&(c.min??-Infinity)<=(c.max??Infinity);
  }
  function restore(list){
    if(!Array.isArray(list))return [];
    return list.filter(g=>g&&typeof g.name==='string'&&g.name.trim()&&Array.isArray(g.rules)&&g.rules.length&&g.rules.every(valid));
  }
  // Store column names and scales, never transient positions or extracted rows.
  function encode(model){
    return model.scope.rules.map(c=>{
      const {name,type}=model.vars[c.i];
      return c.values?{name,type,values:c.values}:{name,type,
        min:Number.isFinite(c.min)?c.min:null,max:Number.isFinite(c.max)?c.max:null};
    });
  }
  function decode(model,group){
    const rules=group.rules.map(c=>{
      const i=model.vars.findIndex(v=>v.name===c.name&&v.type===c.type);
      return c.values?{i,values:c.values}:{i,min:c.min??-Infinity,max:c.max??Infinity};
    });
    return rules.some(c=>c.i<0)?null:rules;
  }
  function compare(v,A,B){
    const group=rows=>DataWorksCSV.describe(new Map([[v.name,rows.map(i=>v.values[i])]]),v);
    const a=group(A),b=group(B),x=a.summary,y=b.summary,seen=new Set(A);
    const overlap=B.reduce((n,i)=>n+Number(seen.has(i)),0);
    const diff=(u,w)=>Number.isFinite(u)&&Number.isFinite(w)?fmt(u-w):'—';
    const row=(key,u,w)=>`<tr><th>${key}</th><td>${fmt(u)}</td><td>${fmt(w)}</td><td>${diff(u,w)}</td></tr>`;
    const stats=v.type==='numeric'?[['平均値','mean'],['中央値','median'],['標準偏差','sd']]:[];
    const median=s=>{
      let n=0;
      return s.levels.find(([,k])=>(n+=k)>=s.n/2)?.[0];
    };
    let html=`<p>両方に含まれる行は <b>${overlap.toLocaleString()} 件</b>です。${overlap?'独立した2群としては扱えません。':''}</p>
      <div class="scroll"><table><thead><tr><th>項目</th><th>A</th><th>B</th><th>A − B</th></tr></thead><tbody>
      ${row('対象件数',A.length,B.length)}${row('有効',x.n,y.n)}${row('欠損',x.missing,y.missing)}
      ${stats.map(([label,k])=>row(label,x[k],y[k])).join('')}
      ${v.type==='ordinal'?row('中央値（下側）',median(x),median(y)):''}</tbody></table></div>`;
    if(!x.n||!y.n)return html+'<p>有効値がないグループがあるため、分布は比較できません。</p>';
    const bins=g=>DashboardFilters.distribution(v,g,0,true).bins;
    const left=bins(a),right=bins(b);
    let peak=0,driver='';
    const bars=left.map((bin,j)=>{
      const u=100*bin.part/x.n,w=100*right[j].part/y.n;
      if(!u&&!w)return '';
      if(Math.abs(u-w)>Math.abs(peak)){peak=u-w;driver=bin.label;}
      const bar=(value,n)=>`<div><i style="width:${value}%"></i><span>${value.toFixed(1)}%（${n}件）</span></div>`;
      return `<div class="dg-bin"><span>${esc(bin.label)}</span><div>${bar(u,bin.part)}${bar(w,right[j].part)}</div><b>${(u-w).toFixed(1)} pt</b></div>`;
    }).join('');
    return html+`<h4>有効値に占める割合　<span class="dg-a">■ A</span>　<span class="dg-b">■ B</span>　差は A − B</h4>
      <p>${Math.abs(peak)<.05?'表示した分布に小数第1位で目立つ差はありません。':`割合の差が最も大きいのは「${esc(driver)}」で、${peak>0?'A':'B'}が ${Math.abs(peak).toFixed(1)} ポイント高くなっています。`}</p>
      <div class="dg-bars">${bars}</div>`;
  }
  function mount(root,item,display,refresh,model=item.structure){
    const groups=item.savedGroups??=[],s=model.scope;
    const ui=item.groupUI??={open:false,a:'current',b:'all'};
    const host=document.createElement('details');
    host.className='dg-panel';host.open=ui.open;
    root.append(host);
    const name=i=>esc(display?.name(model.vars[i].name)??model.vars[i].name);
    function draw(){
      const decoded=groups.map(g=>decode(model,g));
      const options=groups.map((g,j)=>`<option value="${j}" ${decoded[j]?'':'disabled'}>${esc(g.name)}${decoded[j]?'':'（変数設定を確認）'}</option>`).join('');
      const choices='<option value="current">現在の抽出</option><option value="all">全件</option>'+options;
      host.innerHTML=`<summary>抽出条件の保存（${groups.length}）・ グループ A / B 比較</summary>
        <form class="dg-save"><input placeholder="条件名" aria-label="条件名" maxlength="80" required>
        <button type="submit" ${s.rules.length?'':'disabled'}>現在の条件を保存</button>
        <small>保存した条件は DataWorks 形式で保存すると次回も使えます。</small></form>
        <div role="status"></div>
        <div class="dg-saved">${groups.map((g,j)=>`<div><b>${esc(g.name)}</b>
          <span>${decoded[j]?.map(c=>name(c.i)+'：'+esc(describe(c))).join(' ／ ')??'変数の使用設定または尺度が変更されています。'}</span>
          <button data-use="${j}" ${decoded[j]?'':'disabled'}>適用</button>
          <button data-delete="${j}">削除</button></div>`).join('')}</div>
        <div class="dg-select"><label>グループ A <select>${choices}</select></label>
        <label>グループ B <select>${choices}</select></label>
        <label>比較する変数 <select>${model.vars.map((v,i)=>`<option value="${i}">${name(i)}</option>`).join('')}</select></label></div>
        <div class="dg-results"></div>`;
      const form=host.querySelector('form'),field=form.querySelector('input');
      form.onsubmit=e=>{
        e.preventDefault();ui.open=host.open;
        const text=field.value.trim();
        if(!text||groups.some(g=>g.name===text)){
          host.querySelector('[role=status]').textContent='重複しない条件名を入力してください。';return;
        }
        if(!s.rules.length)return;
        groups.push({name:text,rules:encode(model)});
        if(groups.length===1)ui.a='0';
        else ui.b=String(groups.length-1);
        draw();
      };
      for(const button of host.querySelectorAll('[data-use]'))button.onclick=()=>{
        DashboardFilters.apply(model,decoded[+button.dataset.use]);refresh();
      };
      for(const button of host.querySelectorAll('[data-delete]'))button.onclick=()=>{
        groups.splice(+button.dataset.delete,1);ui.a='current';ui.b='all';draw();
      };
      const [a,b,v]=host.querySelectorAll('select');
      const choice=(key,fallback)=>['current','all'].includes(key)||decoded[key]?key:fallback;
      a.value=choice(ui.a,'current');b.value=choice(ui.b,'all');
      const idx=model.vars.findIndex(x=>x.name===ui.column);
      v.value=String(idx<0?model.dashboard?.focus??0:idx);
      function update(){
        if(!host.open)return;
        ui.a=a.value;ui.b=b.value;ui.column=model.vars[+v.value].name;
        const rows=key=>matching(model,key==='current'?s.rules:key==='all'?[]:decoded[key]);
        host.querySelector('.dg-results').innerHTML=compare(model.vars[+v.value],rows(ui.a),rows(ui.b));
      }
      host.onchange=e=>{if(e.target.tagName==='SELECT')update();};
      host.ontoggle=()=>{
        if(!host.isConnected)return;
        if(ui.open!==host.open){ui.open=host.open;update();}
      };
      update();
    }
    draw();
  }
  return {mount,restore};
})();
