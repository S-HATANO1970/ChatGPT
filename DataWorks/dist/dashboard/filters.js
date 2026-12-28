'use strict';
window.DashboardFilters=(()=>{
  const {esc,fmt}=DataStructure.variableUI;
  const test=(v,c)=>c.allowed?c.allowed.has(v):v!==null&&v>=c.min&&v<=c.max;
  function describe(c){
    if(c.values)return c.values.slice(0,8).map(x=>x===null?'欠損':JSON.stringify(x)).join('・')+
      (c.values.length>8?' ほか '+(c.values.length-8)+' 水準':'');
    return (c.min===-Infinity?'下限なし':c.min)+' ～ '+(c.max===Infinity?'上限なし':c.max);
  }
  function apply(model,next,undo=false){
    const s=model.scope??={rules:[],history:[]};
    if(!undo){
      s.history.push(s.rules);
      if(s.history.length>30)s.history.shift();
    }
    s.rules=next;
    s.subset=null;
    if(!next.length)return;
    const indices=matching(model,next);
    const label=next.map(c=>model.vars[c.i].name+'：'+describe(c)).join(' ／ ');
    s.subset={indices,label,total:model.quality.n};
  }
  function matching(model,next){
    const checks=next.map(c=>c.values?{i:c.i,allowed:new Set(c.values)}:c);
    const indices=[];
    for(let r=0;r<model.quality.n;r++){
      if(checks.every(c=>test(model.vars[c.i].values[r],c)))indices.push(r);
    }
    return indices;
  }
  function mount(root,model,labels,refresh,activate){
    const s=model.scope??={rules:[],history:[]},vars=model.vars;
    if(!vars.length)return;
    const total=model.quality.n,n=s.subset?.indices.length??total;
    const name=i=>esc(labels?.name(vars[i].name)??vars[i].name);
    function change(rules,undo){
      apply(model,rules,undo);
      refresh();
    }
    function put(...added){
      change([...s.rules.filter(c=>!added.some(a=>a.i===c.i)),...added]);
    }
    function choose(i,values,multi){
      const old=s.rules.find(c=>c.i===i)?.values||[];
      if(multi){
        const set=new Set(old);
        for(const x of values)set.has(x)?set.delete(x):set.add(x);
        values=[...set];
      }
      if(values.length)put({i,values});
      else change(s.rules.filter(c=>c.i!==i));
    }
    root.innerHTML=`<div class="df-actions"><b>対象 ${n.toLocaleString()} / ${total.toLocaleString()} 件（${total?(100*n/total).toFixed(1):0}%）</b>
      ${s.rules.map((c,j)=>`<button class="df-chip" data-remove="${j}" title="この条件を解除">${name(c.i)}：${esc(describe(c))} ×</button>`).join('')}
      <button class="df-undo" ${s.history.length?'':'disabled'}>元に戻す</button>
      <button class="df-clear" ${s.rules.length?'':'disabled'}>すべて解除</button>
      <button class="df-graph" ${n?'':'disabled'}>この条件で関係を観察</button>
      <button class="primary" data-step="3" ${n?'':'disabled'}>この条件で分析</button></div>
      <form class="df-editor"><label>絞り込み <select aria-label="絞り込む変数">${vars.map((v,i)=>`<option value="${i}">${name(i)}</option>`).join('')}</select></label>
      <span></span><button type="submit">条件を適用</button><button type="button" class="df-null">欠損のみ</button></form>
      <small>分布の棒をクリックして選択。Ctrl / ⌘ ＋クリックで水準を追加・解除。数値の分布と散布図はドラッグで範囲指定。異なる変数はすべての条件に一致する行を抽出します。</small>
      ${!n?'<p role="status">一致する行がありません。条件を変更してください。</p>':''}`;
    root.querySelectorAll('[data-remove]').forEach(b=>b.onclick=()=>change(s.rules.filter((_,i)=>i!==+b.dataset.remove)));
    root.querySelector('.df-undo').onclick=()=>change(s.history.pop(),true);
    root.querySelector('.df-clear').onclick=()=>change([]);
    root.querySelector('.df-graph').onclick=()=>activate('relations');
    const form=root.querySelector('form'),select=form.querySelector('select'),fields=form.querySelector('span');
    select.value=String(s.field??model.dashboard?.focus??0);
    function edit(){
      const i=s.field=+select.value,c=s.rules.find(c=>c.i===i);
      const levels=vars[i].summary.levels,selected=new Set(c?.values);
      fields.innerHTML=levels?`<select multiple size="3" aria-label="水準（複数選択可）" required>${levels.map(([x],j)=>`<option value="${j}" ${selected.has(x)?'selected':''}>${esc(x)}</option>`).join('')}</select>`:
        ['min','max'].map((k,j)=>`<input type="number" step="any" aria-label="${j?'上限':'下限'}" placeholder="${j?'上限':'下限'}" value="${Number.isFinite(c?.[k])?c[k]:''}">`).join(' ～ ');
    }
    select.onchange=edit;edit();
    form.querySelector('.df-null').onclick=()=>choose(+select.value,[null]);
    form.onsubmit=e=>{
      e.preventDefault();
      const i=+select.value,levels=vars[i].summary.levels;
      if(levels)return choose(i,[...fields.querySelector('select').selectedOptions].map(o=>levels[+o.value][0]));
      const [a,b]=fields.querySelectorAll('input'),min=a.value===''?-Infinity:+a.value,max=b.value===''?Infinity:+b.value;
      a.setCustomValidity(min>max?'下限を上限以下にしてください。':!a.value&&!b.value?'下限か上限を指定してください。':'');
      if(!a.reportValidity()){fields.oninput=()=>a.setCustomValidity('');return;}
      put({i,min,max});
    };
    return {put,choose};
  }

  // Fixed whole-dataset bins keep the comparison scale stable after each selection.
  function distribution(full,current,i,filtered){
    const s=full.summary;
    if(!s.n)return '';
    const levels=s.levels,discrete=s.integer&&s.max-s.min<16;
    const k=levels?Math.min(16,levels.length):discrete?s.max-s.min+1:s.max===s.min?1:Math.min(16,1+Math.ceil(Math.log2(s.n)));
    const edge=j=>discrete?s.min+j:j===0?s.min:j===k?s.max:s.min*(1-j/k)+s.max*(j/k);
    const bins=Array.from({length:k},(_,j)=>({values:[],all:0,part:0,min:Infinity,max:-Infinity,
      label:levels?(j===15&&levels.length>16?'その他':levels[j][0]):discrete||k===1?edge(j):fmt(edge(j))+' ～ '+fmt(edge(j+1))}));
    if(levels){
      const counts=new Map(current.summary.levels);
      levels.forEach(([x,n],j)=>{
        const b=bins[Math.min(j,15)];
        b.values.push(x);b.all+=n;b.part+=counts.get(x)||0;
      });
    }else{
      function count(v,key){
        for(const x of v.values){
          if(x===null)continue;
          let j=discrete?x-s.min:0;
          while(j<k-1&&x>=edge(j+1))j++;
          const b=bins[j];b[key]++;
          b.min=Math.min(b.min,x);b.max=Math.max(b.max,x);
        }
      }
      count(full,'all');count(current,'part');
    }
    const N=current.summary.n||1,peak=Math.max(...bins.flatMap(b=>[b.all/s.n,b.part/N])),w=280/k;
    const html=`<h4>${levels?'水準別の度数':'ヒストグラム'}${filtered?'　全体（灰）／ 抽出（青）・有効値の割合':'（件）'}</h4>
    <svg class="ds-distribution" data-column="${i}" viewBox="0 0 328 134" font-size="10" width="100%">
    <text x="36" y="18" text-anchor="end">${filtered?(peak*100).toFixed(1)+'%':Math.round(peak*s.n)}</text>
    <path d="M40 14H320 M40 108H320" stroke="#c7d4e1"/>
    ${bins.map((b,j)=>{
      const x=40+j*w,h=94*b.part/N/peak,H=94*b.all/s.n/peak;
      const label=String(b.label),limit=Math.floor(w/11);
      const title=label+'　'+b.part+' 件'+(filtered?'（全体 '+b.all+' 件）':'');
      return `<g data-bin="${j}" role="button" tabindex="0" aria-label="${esc(title)}"><title>${esc(title)}</title>
      <rect x="${x}" y="10" width="${w}" height="120" fill="transparent"/>
      ${filtered?`<rect x="${x+1}" y="${108-H}" width="${w-2}" height="${H}" fill="#ccd6df"/>`:''}
      <rect x="${x+w*(filtered?.23:.06)}" y="${108-h}" width="${w*(filtered?.54:.88)}" height="${h}" fill="#2678bc"/>
      ${levels||discrete?`<text x="${x+w/2}" y="123" text-anchor="middle">${esc(label.length>limit?label.slice(0,Math.max(1,limit-1))+'…':label)}</text>`:''}</g>`;
    }).join('')}
    ${levels||discrete?'':`<text x="40" y="124">${fmt(s.min)}</text><text x="320" y="124" text-anchor="end">${fmt(s.max)}</text>`}</svg>`;
    return {html,bins};
  }
  function bind(svg,bins,api){
    const i=+svg.dataset.column;
    function pick(a,b,e){
      const slice=bins.slice(Math.min(a,b),Math.max(a,b)+1).filter(x=>x.all);
      if(!slice.length)return;
      if(slice[0].values.length)api.choose(i,slice.flatMap(x=>x.values),e.ctrlKey||e.metaKey);
      else api.put({i,min:slice[0].min,max:slice.at(-1).max});
    }
    let start;
    const index=e=>Math.max(0,Math.min(bins.length-1,Math.floor(((e.clientX-svg.getBoundingClientRect().left)/svg.getBoundingClientRect().width*328-40)*bins.length/280)));
    svg.onpointerdown=e=>{
      if(e.button!==0)return;
      start=index(e);svg.setPointerCapture(e.pointerId);
    };
    svg.onpointermove=e=>{
      if(start===undefined)return;
      const end=index(e);
      svg.querySelectorAll('g').forEach((g,j)=>g.classList.toggle('brushed',j>=Math.min(start,end)&&j<=Math.max(start,end)));
    };
    svg.onpointercancel=()=>{
      start=undefined;
      svg.querySelectorAll('.brushed').forEach(g=>g.classList.remove('brushed'));
    };
    svg.onpointerup=e=>{
      const first=start;
      svg.onpointercancel();
      if(first!==undefined)pick(first,index(e),e);
    };
    svg.onclick=e=>{
      const g=e.target.closest('g');
      if(e.detail===0&&g)pick(+g.dataset.bin,+g.dataset.bin,e);
    };
    svg.onkeydown=e=>{
      if(['Enter',' '].includes(e.key)){e.preventDefault();pick(+e.target.dataset.bin,+e.target.dataset.bin,e);}
    };
  }
  function scatter(canvas,p,a,b,api){
    const bounds=xs=>xs.reduce(([lo,hi],x)=>[Math.min(lo,x),Math.max(hi,x)],[Infinity,-Infinity]);
    const [xmin,xmax]=bounds(p.x),[ymin,ymax]=bounds(p.y);
    const pos=e=>{
      const rect=canvas.getBoundingClientRect();
      return [(e.clientX-rect.left)/rect.width,(e.clientY-rect.top)/rect.height];
    };
    const box=document.createElement('div');
    box.className='df-brush';
    const host=document.createElement('div');
    host.style.position='relative';
    canvas.replaceWith(host);host.append(canvas,box);
    let start;
    canvas.onpointerdown=e=>{
      if(e.button!==0)return;
      start=pos(e);canvas.setPointerCapture(e.pointerId);
    };
    canvas.onpointermove=e=>{
      if(!start)return;
      const [x,y]=pos(e);
      Object.assign(box.style,{display:'block',left:100*Math.min(x,start[0])+'%',top:100*Math.min(y,start[1])+'%',
        width:100*Math.abs(x-start[0])+'%',height:100*Math.abs(y-start[1])+'%'});
    };
    canvas.onpointercancel=()=>{start=null;box.style.display='none';};
    canvas.onpointerup=e=>{
      if(!start)return;
      const [x,y]=pos(e),[u,v]=start;
      canvas.onpointercancel();
      if(Math.abs(x-u)<.01||Math.abs(y-v)<.01)return;
      const ranges=[p.a,p.b].map(i=>({i,min:Infinity,max:-Infinity}));
      let j=0;
      for(let r=0;r<a.values.length;r++){
        const ax=a.values[r],by=b.values[r];
        if(ax===null||by===null)continue;
        const px=(67+350*(p.x[j]-xmin)/(xmax-xmin))/448;
        const py=(235-207*(p.y[j]-ymin)/(ymax-ymin))/280;
        j++;
        if(px<Math.min(x,u)||px>Math.max(x,u)||py<Math.min(y,v)||py>Math.max(y,v))continue;
        [ax,by].forEach((value,k)=>{
          ranges[k].min=Math.min(ranges[k].min,value);
          ranges[k].max=Math.max(ranges[k].max,value);
        });
      }
      if(ranges[0].min!==Infinity)api.put(...ranges);
    };
  }
  return {apply,mount,distribution,bind,scatter,matching,describe};
})();
