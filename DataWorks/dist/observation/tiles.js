'use strict';
window.ObservationTiles=(()=>{
  const colors=['#2474c4','#e88220','#a8b1bf'];
  function mount(root,plan,{cls,cv,label,showPart,previous}){
    const {parts,membership,values}=plan;
    const k=parts.length/membership.length;
    let index=0,timer,expanded=false,groups=[],cells=[],size=0,cols=1;
    const names=['学習',label,'対象外'];
    root.innerHTML=`<div class="plan-nav"><strong>分割計画（未学習）</strong>
      ${cv?`<button data-nav="prev" aria-label="前の回">前</button><b class="fold-index"></b>
      <button data-nav="next" aria-label="次の回">次</button>
      <button data-nav="play">自動再生</button><button data-nav="reset">リセット</button>`:''}
      ${cls?'<select aria-label="事例の並び"><option value="row">事例別</option><option value="class">クラス別</option></select>':''}
      <button data-nav="expand">拡大</button></div>
      <div class="plan-legend" aria-live="polite"></div>
      <div class="tile-scroll"><canvas tabindex="0" role="img" aria-label="事例の所属。左右キーで詳細を確認"></canvas></div>
      <div class="tile-info"></div>`;
    const q=s=>root.querySelector(s),nav=name=>q('[data-nav="'+name+'"]');
    const canvas=q('canvas'),scroll=q('.tile-scroll'),info=q('.tile-info');
    const ctx=canvas.getContext('2d');
    const rows=values.map((_,i)=>i);
    const current=()=>parts[index];
    function bucket(i){
      const p=current(),value=membership[p.repeat-1][i];
      return value<0?2:value===p.fold?1:0;
    }
    function group(){
      if(q('select')?.value!=='class'){groups=[rows];return;}
      const classes=new Map();
      for(const i of rows){
        const key=values[i];
        if(!classes.has(key))classes.set(key,[]);
        classes.get(key).push(i);
      }
      groups=[...classes.values()];
    }
    let cursor=0;
    function inspect(i){
      const cell=cells[i];
      if(!cell)return;
      cursor=i;
      const id=cell.ids[0];
      if(cell.ids.length===1){
        const reason=bucket(id)===2?(values[id]==null?'（目的変数の欠損・非有限値）':'（特徴量の欠損・非有限値）'):'';
        info.textContent='事例 '+(id+1)+'（CSV '+(id+2)+' 行）　目的値 '+(values[id]??'欠損')+'　'+names[bucket(id)]+reason;
      }else{
        const range=groups.length===1?'事例 '+(id+1)+'〜'+(cell.ids.at(-1)+1):'クラス '+(values[id]??'欠損');
        info.textContent=range+'　'+cell.ids.length+' 件の集約　'+names.map((v,j)=>v+' '+cell.counts[j]).join(' ／ ');
      }
    }
    function draw(){
      const width=Math.max(100,scroll.clientWidth||500);
      size=expanded?14:Math.max(5,Math.min(16,Math.floor(Math.sqrt(width*74/rows.length))));
      cols=Math.max(1,Math.floor(width/size));
      const chunk=expanded?1:Math.max(1,Math.ceil(rows.length/(cols*Math.floor(84/size))));
      cells=[];
      let line=0;
      for(const group of groups){
        let column=0;
        for(let i=0;i<group.length;i+=chunk){
          const ids=group.slice(i,i+chunk),counts=[0,0,0];
          for(const id of ids)counts[bucket(id)]++;
          cells.push({x:column*size,y:line*size,ids,counts});
          if(++column===cols){column=0;line++;}
        }
        if(column)line++;
      }
      canvas.width=width;canvas.height=line*size;
      for(const cell of cells){
        let start=cell.x;
        cell.counts.forEach((count,j)=>{
          if(!count)return;
          ctx.fillStyle=colors[j];
          const span=(size-1)*count/cell.ids.length;
          ctx.fillRect(start,cell.y,span,size-1);start+=span;
        });
      }
      const p=current();
      const legend=q('.plan-legend');
      legend.innerHTML=names.map((name,i)=>`<span><i style="background:${colors[i]}"></i>${name} ${[p.train,p.valid,rows.length-plan.n][i]}件</span>`).join('');
      const cumulative=membership[p.repeat-1].filter(m=>m>0&&m<=p.fold).length;
      if(cv)legend.append('累積検証割当 '+cumulative+'/'+plan.n+'（'+(100*cumulative/plan.n).toFixed(1)+'%）');
      if(chunk>1)legend.append('集約表示（最大'+chunk+'件／マス）');
      if(groups.length>1)legend.append('クラスごとに改行');
      if(previous&&index===0)legend.append('前の設定から所属変更 '+rows.filter(i=>(previous[i]<0?2:previous[i]===1?1:0)!==bucket(i)).length+'件');
      inspect(Math.min(cursor,cells.length-1));
    }
    function stop(){
      clearInterval(timer);timer=null;
      if(cv)nav('play').textContent='自動再生';
    }
    function go(i){
      index=Math.min(parts.length-1,Math.max(0,i));
      if(cv){
        const p=current();
        q('.fold-index').textContent=(membership.length>1?'反復 '+p.repeat+'/'+membership.length+'　':'')+p.fold+' / '+k+' 回';
        nav('prev').disabled=index===0;
        nav('next').disabled=index===parts.length-1;
        if(nav('next').disabled)stop();
      }
      draw();showPart(index);
    }
    function expand(on){
      expanded=on;
      root.classList.toggle('plan-expanded',expanded);
      nav('expand').textContent=expanded?'縮小':'拡大';
      scroll.scrollTop=0;draw();
    }
    nav('expand').onclick=()=>expand(!expanded);
    if(cls)q('select').onchange=()=>{cursor=0;group();draw();};
    if(cv){
      nav('prev').onclick=()=>{stop();go(index-1);};
      nav('next').onclick=()=>{stop();go(index+1);};
      nav('reset').onclick=()=>{stop();go(0);};
      nav('play').onclick=()=>{
        if(timer){stop();return;}
        if(index===parts.length-1)go(0);
        nav('play').textContent='停止';
        timer=setInterval(()=>go(index+1),1400);
      };
    }
    canvas.onpointermove=canvas.onclick=e=>{
      const x=Math.floor(e.offsetX/size)*size,y=Math.floor(e.offsetY/size)*size;
      const i=cells.findIndex(c=>c.x===x&&c.y===y);
      if(i>=0)inspect(i);
    };
    canvas.onkeydown=e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault();inspect(cursor+(e.key==='ArrowLeft'?-1:1));
        const y=cells[cursor].y;
        if(y<scroll.scrollTop||y+size>scroll.scrollTop+scroll.clientHeight)scroll.scrollTop=y;
      }
    };
    group();go(0);
    const observer=window.ResizeObserver?new ResizeObserver(()=>{if(scroll.clientWidth)draw();}):null;
    observer?.observe(scroll);
    return {stop,close(){stop();observer?.disconnect();root.classList.remove('plan-expanded');}};
  }
  return {mount};
})();
