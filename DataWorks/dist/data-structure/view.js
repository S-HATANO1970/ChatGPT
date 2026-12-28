'use strict';
window.DataStructure=(()=>{
  const esc=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const levels=[{r:.1,'η²':.03,V:.1},{r:.3,'η²':.1,V:.3},{r:.5,'η²':.2,V:.5}];
  function limitsAt(position){
    if(Number.isInteger(position))return levels[position];
    const i=Math.floor(position);
    return Object.fromEntries(Object.keys(levels[i]).map(key=>{
      const start=levels[i][key],end=levels[i+1][key];
      return [key,Number((start+(end-start)*(position-i)).toFixed(3))];
    }));
  }
  const color=p=>p.kind==='V'?'#7738c9':p.kind==='η²'?'#ae5100':p.value<0?'#bf3848':'#1764bd';
  const metric=p=>p.kind+' = '+p.value.toFixed(4);
  const fmt=x=>Number.isFinite(x)?String(+x.toPrecision(6)):'—';
  const percent=(count,n)=>+(100*count/n).toFixed(2)+'%';
  function appearance({type,summary:s}){
    if(type==='numeric')return s.integer?['integer','量的・整数']:['continuous','量的変数'];
    if(type==='ordinal')return ['ordinal','順序尺度'];
    return s.levels.length===2?['binary','質的・2値']:['nominal','質的変数'];
  }
  function cardBody(v,preview){
    const s=v.summary,label=preview?preview.type:appearance(v)[1]+(s.levels?'・'+s.levels.length+'水準':'');
    const row=(key,value)=>`<span class="ds-metric"><span>${key}</span><b title="${value}">${value}</b></span>`;
    let body='';
    if(!s.n)body='有効値なし';
    else if(!s.levels)body=row('平均値',fmt(s.mean))+row('標準偏差',fmt(s.sd))+row('範囲',fmt(s.min)+' ～ '+fmt(s.max));
    else{
      body=s.levels.slice(0,4).map(([key,count])=>`<span class="ds-prob"><b title="${esc(key)}">${esc(key)}</b><i><em style="width:${100*count/s.n}%"></em></i><span>${percent(count,s.n)}</span></span>`).join('');
      if(s.levels.length>4)body+='<small>ほか '+(s.levels.length-4)+' 水準</small>';
    }
    return `<span class="ds-top"><b>${esc(v.name)}</b>${label}</span>
      ${preview?.histogram||`<span class="ds-body">${body}</span>`}<span class="ds-foot"><b>有効 ${s.n} 件</b>欠損 ${s.missing} 件</span>`;
  }
  function distribution({summary:s,values}){
    let bins,caption='ヒストグラム';
    if(s.levels){
      bins=s.levels;
      caption='水準別の度数';
      if(bins.length>16){
        const shown=bins.slice(0,15);
        bins=[...shown,['残りの水準（合計）',s.n-shown.reduce((sum,[,n])=>sum+n,0)]];
        caption+='（末尾は残りの合計）';
      }
    }else if(s.bins){
      const discrete=s.integer&&s.max-s.min<16;
      bins=s.bins.map((count,i)=>[discrete?String(s.edges[i]):
        `[${fmt(s.edges[i])}, ${fmt(s.edges[i+1])}${i===s.bins.length-1?']':')'}`,count]);
    }else{
      const span=s.max-s.min;
      const discrete=s.integer&&span<16;
      const k=span===0?1:discrete?span+1:Math.min(16,Math.ceil(Math.log2(s.n))+1);
      const edge=i=>i===0?s.min:i===k?s.max:s.min*(1-i/k)+s.max*(i/k);
      bins=Array.from({length:k},(_,i)=>[
        discrete||k===1?String(s.min+i):`[${fmt(edge(i))}, ${fmt(edge(i+1))}${i===k-1?']':')'}`,0
      ]);
      for(const x of values){
        if(x===null)continue;
        let i=discrete?x-s.min:0;
        while(i<k-1&&x>=edge(i+1))i++;
        bins[i][1]++;
      }
    }
    const peak=Math.max(...bins.map(([,n])=>n)),step=280/bins.length;
    const bars=bins.map(([label,n],i)=>{
      const h=94*n/peak,x=40+i*step,gap=s.levels?step*.1:0;
      const tick=String(label);
      const show=s.levels||s.integer&&s.max-s.min<16||bins.length===1;
      const limit=Math.floor(step/12);
      const chars=Array.from(tick);
      const short=chars.length<=limit?tick:chars.slice(0,Math.max(1,limit-1)).join('')+(limit>1?'…':'');
      return `<g><title>${esc(label)}　${n} 件</title>
        <rect x="${x+gap}" y="${108-h}" width="${step-gap*2}" height="${h}" fill="#2875ba" stroke="white" stroke-width=".7"/>
        ${show?`<text x="${x+step/2}" y="124" text-anchor="middle" font-size="11">${esc(short)}</text>`:''}</g>`;
    }).join('');
    const ends=!s.levels&&bins.length>1&&!(s.integer&&s.max-s.min<16)
      ?`<text x="40" y="124">${fmt(s.min)}</text><text x="320" y="124" text-anchor="end">${fmt(s.max)}</text>`:'';
    return `<h4>${caption}（件）</h4>
      <svg class="ds-distribution" viewBox="0 0 328 134" width="100%" style="display:block;max-height:180px" role="img" aria-label="${caption}、有効 ${s.n} 件" font-size="12" fill="currentColor">
      <path d="M40 14H320 M40 108H320" stroke="#bacbd9"/>
      <text x="35" y="18" text-anchor="end">${peak}</text><text x="35" y="111" text-anchor="end">0</text>
      ${bars}${ends}</svg>`;
  }
  function variableDetails(root,v){
    const s=v.summary;
    root.dataset.kind=appearance(v)[0];
    root.innerHTML=`<h3 class="ds-title" title="${esc(v.name===v.rawName?v.name:v.rawName+' ／ '+v.name)}">${esc(v.name)}</h3><h4>基本統計量 ・ ${appearance(v)[1]}</h4>
      <p>全 ${s.n+s.missing} 件　有効 ${s.n} 件　欠損 ${s.missing} 件</p>`;
    root.scrollTop=0;
    if(!s.n){root.insertAdjacentHTML('beforeend','<p>有効値がありません。</p>');return;}
    root.insertAdjacentHTML('beforeend',distribution(v));
    if(!s.levels){
      const rows=[['平均値',s.mean],['中央値',s.median],['標準偏差',s.sd],['分散',s.variance],['最小値',s.min],['第1四分位数',s.q1],['第3四分位数',s.q3],['最大値',s.max],['範囲（最大値 − 最小値）',s.max-s.min]];
      root.insertAdjacentHTML('beforeend','<table><thead><tr><th>項目</th><th>観測値</th></tr></thead><tbody>'+rows.map(([key,x])=>'<tr><td>'+key+'</td><td class="number">'+fmt(x)+'</td></tr>').join('')+'</tbody></table><p class="note">標準偏差と分散は標本の自由度（n − 1）を使用します。有効値が1件のときは「—」と表示します。</p>');
      return;
    }
    root.insertAdjacentHTML('beforeend',`<p>${s.levels.length} 水準 ・ 構成比は有効件数に対する割合です。</p><div class="scroll"><table><thead><tr><th>水準</th><th>度数</th><th>構成比</th></tr></thead><tbody></tbody></table></div><button>続きを表示</button>`);
    let start=0;
    const more=root.querySelector('button');
    function append(){
      const part=s.levels.slice(start,start+100);
      root.querySelector('tbody').insertAdjacentHTML('beforeend',part.map(([key,count])=>`<tr><td>${esc(key)}</td><td class="number">${count}</td><td class="number">${percent(count,s.n)}</td></tr>`).join(''));
      start+=part.length;
      more.hidden=start===s.levels.length;
    }
    more.onclick=append;
    append();
  }
  let worker,container,paneObserver,currentDisplay;
  const paneWidths={left:250,right:360};
  function enableSplitters(grid,paneWidths){
    const handles=grid.querySelectorAll('[data-pane]');
    const limits={left:[180,440],right:[260,680]};
    function resize(){
      const width=grid.clientWidth;
      if(grid.closest('[hidden]')||width&&width<=1000)return;
      for(const handle of handles){
        const side=handle.dataset.pane;
        const [min,limit]=limits[side];
        const max=width?Math.min(limit,Math.floor(width*(side==='left'?.28:.36))):limit;
        const value=Math.min(max,Math.max(min,Math.round(paneWidths[side])));
        grid.style.setProperty('--ds-'+side,value+'px');
        handle.setAttribute('aria-valuemin',min);
        handle.setAttribute('aria-valuemax',max);
        handle.setAttribute('aria-valuenow',value);
        handle.setAttribute('aria-valuetext',value+'px');
      }
    }
    for(const handle of handles){
      const side=handle.dataset.pane,direction=side==='left'?1:-1;
      const current=()=>Number(handle.getAttribute('aria-valuenow'));
      function set(value){
        paneWidths[side]=Math.max(+handle.getAttribute('aria-valuemin'),Math.min(+handle.getAttribute('aria-valuemax'),value));
        resize();
      }
      handle.onpointerdown=e=>{
        if(e.button!==0)return;
        const start=current();
        handle.setPointerCapture(e.pointerId);
        handle.onpointermove=m=>set(start+direction*(m.clientX-e.clientX));
      };
      handle.onlostpointercapture=()=>{handle.onpointermove=null;};
      handle.onkeydown=e=>{
        if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
        e.preventDefault();
        set(current()+direction*(e.key==='ArrowLeft'?-16:16));
      };
      handle.ondblclick=()=>set(side==='left'?250:360);
    }
    resize();
    if(window.ResizeObserver){
      const observer=new ResizeObserver(resize);
      observer.observe(grid);
      return observer;
    }
  }
  function close(){
    paneObserver?.disconnect();
    paneObserver=null;
    worker?.terminate();
    worker=null;
    container?.replaceChildren();
    container=null;
  }
  function show(root,item,data,revision,display,regressionMethod,paint=render){
    container=root;
    currentDisplay=display;
    const panel=root;
    panel.textContent='全行から関係を計算しています…';
    const fail=message=>{panel.textContent='観察データを表示できません。'+message+' 上の「分析へ」から分析できます。';};
    if(item.structure?.revision===revision){paint(panel,item.structure,currentDisplay,regressionMethod);return;}
    try{
      const task=worker=new Worker('./data-structure/worker.js?v=issues1');
      task.onerror=e=>{if(worker===task){worker=null;fail(e.message||'計算用Workerを読み込めません。');}};
      task.onmessage=({data:result})=>{
        if(worker!==task)return;
        task.terminate();worker=null;
        if(result.error){fail(result.error);return;}
        item.structure={revision,...result};
        paint(panel,item.structure,currentDisplay,regressionMethod);
      };
      const {source,names,transforms}=item;
      task.postMessage({source,names,transforms,indices:item.indices,rows:data.rows,variables:data.variables});
    }catch(e){fail(e.message);}
  }
  function render(panel,model,display,regressionMethod){
    const {pairs}=model;
    const vars=model.vars.map(v=>({...v,rawName:v.name,name:display?.name(v.name)??v.name}));
    const excluded=model.hiddenCards??=new Set();
    const linked=new Set();
    const eligible=i=>options.showAll||!excluded.has(i);
    const shown=i=>eligible(i)&&(options.showAll||!options.connected||linked.has(i));
    if(!vars.length){panel.textContent='識別用（ID）以外の使用する変数を設定してください。';return;}
    const options=model.options??={level:1,r:true,'ρ':true,'η²':true,V:true,labels:true,perfect:true,focus:false,sign:'all',center:0,zoom:1};
    const check=(key,title)=>`<label><input type="checkbox" data-filter="${key}" ${options[key]?'checked':''}> ${title}</label>`;
    panel.innerHTML=`<div class="ds-tools">
      <label>表示水準 <select data-filter="level"><option value="0">弱い関連も表示</option><option value="1">標準</option><option value="2">強い関連のみ</option><option value="" disabled hidden>手動調整</option></select></label>
      <label>弱<input class="ds-level" type="range" min="0" max="20" step="1" aria-label="表示水準の微調整">強</label>
      <small class="ds-limits"></small>
      ${check('connected','関係線のないカードを非表示')}
      ${check('r','Pearson相関')}${check('ρ','Spearman順位相関')}<select data-filter="sign" aria-label="相関の方向"><option value="all">正負両方</option><option value="pos">正の相関のみ</option><option value="neg">負の相関のみ</option></select>
      ${check('η²','群間差 η²')}${check('V','CramérのV')}
      ${check('labels','実測ラベル')}${check('perfect','完全一致を非表示')}${check('focus','選択中の変数のみ')}
      <select data-filter="center" aria-label="選択中の変数">${vars.map((v,i)=>`<option value="${i}" title="${esc(v.rawName)}">${esc(v.name)}</option>`).join('')}</select>
      <button class="ds-hide">選択カードを非表示</button>
      ${check('showAll','すべてのカードを表示')}
      <select class="ds-restore" aria-label="非表示のカードを戻す"></select>
      <button class="ds-clear">非表示指定をすべて解除</button>
    </div>
    <div class="ds-grid">
      <aside id="ds-relations"><h3>観測された関係</h3><small role="status"></small>
        <div class="ds-regression"><button type="button" class="primary">回帰分析の設定へ</button><small></small></div>
        <div class="ds-list"></div></aside>
      <div class="ds-divider" data-pane="left" tabindex="0" role="separator" aria-orientation="vertical" aria-controls="ds-relations" aria-label="関係一覧の幅" title="ドラッグまたは左右キーで幅を変更、ダブルクリックで初期幅に戻す"></div>
      <div class="ds-center">
        <div class="ds-tools"><b style="color:#1764bd">正</b><b style="color:#bf3848">負</b><b style="color:#ae5100">群間差</b><b style="color:#7738c9">カテゴリー間</b>
          <button data-zoom="-1" aria-label="縮小">−</button><output></output><button data-zoom="1" aria-label="拡大">＋</button>
          <button class="ds-reset" title="表示中の関係が強いカード同士を近くに配置します">関連により配置</button>
          <button class="ds-order" title="変数設定の順に左から右へ、上から下へ配置します">順番に配置</button>
        </div>
        <div class="ds-scroll"><div class="ds-size"><div class="ds-board"><svg></svg></div></div></div>
        <small>カードはドラッグで移動できます。線が太いほど関連が強く、線または一覧から詳細を開けます。</small>
      </div>
      <div class="ds-divider" data-pane="right" tabindex="0" role="separator" aria-orientation="vertical" aria-controls="ds-details" aria-label="詳細の幅" title="ドラッグまたは左右キーで幅を変更、ダブルクリックで初期幅に戻す"></div>
      <aside class="ds-detail" id="ds-details"></aside>
    </div>
    <p class="note">使用する変数からIDを除き、両方の値が有効な行で計算します。順序尺度同士と順序尺度・量的変数にはSpearmanの順位相関係数（ρ）を使います。順序尺度・質的変数にはCramérのVを使います。定数列や有効な値の不足、10万セルを超えるクロス集計などは計算不可になります。</p>`;
    const q=s=>panel.querySelector(s);
    paneObserver=enableSplitters(q('.ds-grid'),paneWidths);
    const board=q('.ds-board'),svg=q('svg'),list=q('.ds-list'),detail=q('.ds-detail');
    const center=q('[data-filter=center]'),restore=q('.ds-restore');
    q('.ds-hide').onclick=()=>{
      excluded.add(options.center);
      options.showAll=false;
      refresh();
    };
    restore.onchange=()=>{
      if(!restore.value)return;
      options.center=Number(restore.value);
      excluded.delete(options.center);
      model.selected=null;
      refresh();
      cards[options.center].scrollIntoView?.({block:'nearest',inline:'nearest'});
    };
    q('.ds-clear').onclick=()=>{excluded.clear();refresh();};
    const cols=Math.max(2,Math.ceil(Math.sqrt(vars.length)));
    const width=cols*300,height=Math.max(400,Math.ceil(vars.length/cols)*260);
    function fitCards(){
      const viewport=q('.ds-scroll');
      if(viewport.clientWidth)options.zoom=Math.max(.65,Math.min(1,viewport.clientWidth/width,viewport.clientHeight/height));
    }
    const firstLayout=!model.points;
    if(firstLayout)fitCards();
    function arrange(visible){
      // Reserve distinct grid slots even for cards that may be restored later.
      const ids=vars.map((_,i)=>i).sort((a,b)=>Number(!shown(a))-Number(!shown(b)));
      const n=ids.filter(shown).length;
      const points=[];
      ids.forEach((id,i)=>{
        points[id]={x:150+(i%cols)*300,y:vars.length<=2?height/2:130+Math.floor(i/cols)*260};
      });
      if(!visible.length)return points;
      // Minimize weighted link length. Cubing emphasizes the strongest links
      // and treats positive and negative correlations of equal size alike.
      const weights=vars.map(()=>new Float64Array(vars.length));
      for(const index of visible){
        const {a,b,value}=pairs[index];
        weights[a][b]=weights[b][a]=Math.abs(value)**3;
      }
      const distances=points.map(a=>points.map(b=>Math.hypot(a.x-b.x,a.y-b.y)));
      const slot=vars.map((_,i)=>i);
      for(let pass=0;pass<12;pass++){
        let changed=false;
        for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
          const a=ids[i],b=ids[j],da=distances[slot[a]],db=distances[slot[b]];
          let gain=0;
          for(let k=0;k<n;k++){
            const c=ids[k];
            if(c===a||c===b)continue;
            gain+=(weights[a][c]-weights[b][c])*(da[slot[c]]-db[slot[c]]);
          }
          if(gain>1e-8){
            [slot[a],slot[b]]=[slot[b],slot[a]];
            changed=true;
          }
        }
        if(!changed)break;
      }
      return slot.map(i=>points[i]);
    }
    const cards=vars.map((v,i)=>{
      const card=document.createElement('button');
      card.className='ds-card';
      card.dataset.kind=appearance(v)[0];
      card.title=display?.tooltip?.(v.rawName)??v.rawName;
      card.innerHTML=cardBody(v);
      board.append(card);
      card.addEventListener('pointerenter',e=>{
        if(e.pointerType!=='touch')highlightCard(i);
      });
      card.addEventListener('pointerleave',()=>{
        if(activeCard===i)clearHover();
      });
      let focusedAtFirstClick;
      card.onclick=e=>{
        // The first click changes center before the browser sends dblclick.
        if(e.detail===1)focusedAtFirstClick=options.focus&&options.center===i;
        model.selected=null;
        pinnedPair=null;
        pinnedCard=options.center=i;
        refresh();
      };
      card.ondblclick=e=>{
        const wasFocused=e.detail===2&&focusedAtFirstClick!==undefined
          ?focusedAtFirstClick:options.focus&&options.center===i;
        focusedAtFirstClick=undefined;
        options.focus=!wasFocused;
        model.selected=null;
        pinnedPair=null;
        pinnedCard=options.center=i;
        refresh();
      };
      card.onpointerdown=e=>{
        if(e.button!==0)return;
        card.setPointerCapture(e.pointerId);
        const {x,y}=model.points[i];
        card.onpointermove=m=>{
          const pos=model.points[i];
          pos.x=Math.max(110,Math.min(width-110,x+(m.clientX-e.clientX)/options.zoom));
          pos.y=Math.max(104,Math.min(height-104,y+(m.clientY-e.clientY)/options.zoom));
          place(i);
          for(const edge of adjacent[i])position(edge);
          if(!pending && options.labels)pending=requestAnimationFrame(()=>{
            pending=0;
            if(board.isConnected)placeLabels();
          });
        };
        card.onlostpointercapture=()=>{card.onpointermove=null;};
      };
      return card;
    });
    function place(i){
      const {x,y}=model.points[i];
      Object.assign(cards[i].style,{left:x+'px',top:y+'px'});
    }
    function zoom(){
      const z=options.zoom;
      q('output').textContent=Math.round(z*100)+'%';
      Object.assign(q('.ds-size').style,{width:width*z+'px',height:height*z+'px'});
      Object.assign(board.style,{width:width+'px',height:height+'px',transform:'scale('+z+')'});
    }
    panel.querySelectorAll('[data-zoom]').forEach(el=>el.onclick=()=>{
      options.zoom=Math.min(2,Math.max(.2,options.zoom+.1*Number(el.dataset.zoom)));zoom();
    });
    function resetLayout(mode){
      fitCards();zoom();refresh(mode);
      q('.ds-scroll').scrollTop=q('.ds-scroll').scrollLeft=0;
    }
    q('.ds-reset').onclick=()=>resetLayout('relations');
    q('.ds-order').onclick=()=>resetLayout('order');
    const adjacent=vars.map(()=>[]);
    const cardBounds=[];
    let pending=0;
    function position(edge){
      const p=pairs[edge.dataset.pair],a=model.points[p.a],b=model.points[p.b];
      // Bend long links away from intervening cards and stagger crossing labels.
      const dx=b.x-a.x,dy=b.y-a.y,midX=(a.x+b.x)/2,midY=(a.y+b.y)/2;
      const bend=Math.hypot(dx,dy)>270?(midY<height/2?1:-1)*.17:0;
      const cx=midX-dy*bend,cy=midY+dx*bend;
      edge.firstElementChild.setAttribute('d',`M${a.x} ${a.y} Q${cx} ${cy} ${b.x} ${b.y}`);
      edge.pointAt=t=>({
        x:a.x+t*dx-2*t*(1-t)*dy*bend,
        y:a.y+t*dy+2*t*(1-t)*dx*bend
      });
      // Locate the two exits on the curve, just outside the card outlines.
      function mark(dot,id,reverse){
        const center=model.points[id],{w,h}=cardBounds[id];
        let lo=0,hi=1;
        for(let i=0;i<16;i++){
          const t=(lo+hi)/2;
          const pt=edge.pointAt(reverse?1-t:t);
          if(Math.abs(pt.x-center.x)<w+7&&Math.abs(pt.y-center.y)<h+7)lo=t;
          else hi=t;
        }
        const pt=edge.pointAt(reverse?1-hi:hi);
        dot.setAttribute('cx',pt.x);
        dot.setAttribute('cy',pt.y);
      }
      mark(edge.children[1],p.a,false);
      mark(edge.children[2],p.b,true);
    }
    function placeLabels(){
      if(!options.labels)return;
      // Index occupied rectangles by cell to keep dense diagrams responsive.
      const cells=new Map();
      function reserve(x,y,w,h,force=false){
        const left=x-w,right=x+w,top=y-h,bottom=y+h;
        if(!force&&(left<0||right>width||top<0||bottom>height))return false;
        const keys=[];
        for(let i=Math.floor(left/100);i<=right/100;i++)
          for(let j=Math.floor(top/100);j<=bottom/100;j++){
            const key=i+','+j;
            if(!force&&cells.get(key)?.some(b=>left<b.right&&right>b.left&&top<b.bottom&&bottom>b.top))return false;
            keys.push(key);
          }
        if(!w&&!h)return true;
        const box={left,right,top,bottom};
        for(const key of keys){
          if(!cells.has(key))cells.set(key,[]);
          cells.get(key).push(box);
        }
        return true;
      }
      cards.forEach((card,i)=>{
        const {x,y}=model.points[i];
        if(!card.hidden)reserve(x,y,cardBounds[i].w+5,cardBounds[i].h+5,true);
      });
      const edges=Array.from(svg.children);
      for(const edge of edges){
        for(const dot of [edge.children[1],edge.children[2]]){
          reserve(+dot.getAttribute('cx'),+dot.getAttribute('cy'),7,7,true);
        }
        edge.labelWidth??=Math.ceil((edge.querySelector('text').getComputedTextLength?.()||76)/2)+5;
      }
      for(const edge of edges){
        const label=edge.querySelector('text'),leader=edge.querySelector('line');
        let target,anchor;
        // Alternate on either side of the midpoint along the actual Bézier curve.
        for(let i=0;i<49;i++){
          const pt=edge.pointAt(.5+(i%2?1:-1)*Math.ceil(i/2)/50);
          if(reserve(pt.x,pt.y,edge.labelWidth,12)){target=pt;break;}
          if(!anchor&&reserve(pt.x,pt.y,0,0))anchor=pt;
        }
        leader.style.display='none';
        if(!target){
          anchor??=edge.pointAt(.5);
          search:for(let radius=24;radius<=240;radius+=24){
            for(let i=0;i<16;i++){
              const angle=i*Math.PI/8;
              const x=anchor.x+radius*Math.sin(angle),y=anchor.y-radius*Math.cos(angle);
              if(reserve(x,y,edge.labelWidth,12)){
                target={x,y};
                leader.style.display='';
                for(const [key,value] of Object.entries({x1:anchor.x,y1:anchor.y,x2:x,y2:y}))leader.setAttribute(key,value);
                break search;
              }
            }
          }
        }
        label.style.display=target?'':'none';
        if(target)label.setAttribute('transform',`translate(${target.x} ${target.y})`);
      }
    }
    const tip=document.createElement('div');
    tip.className='ds-edge-tip';
    tip.hidden=true;
    panel.append(tip);
    let activeEdge=null,activeItem=null,activeCard=null,pinnedCard=null,pinnedPair=null;
    function clearHover(){
      tip.hidden=true;
      if(pinnedCard!==null){
        if(activeCard!==pinnedCard)highlightCard(pinnedCard);
      }else if(pinnedPair!==null){
        if(activeEdge?.dataset.pair!==pinnedPair)highlight(svg.querySelector(`g[data-pair="${pinnedPair}"]`));
      }else highlight(null);
    }
    function highlightCard(i){
      highlight(null);
      activeCard=i;
      cards[i].classList.add('ds-endpoint');
      svg.classList.toggle('ds-hover',adjacent[i].length>0);
      for(const edge of adjacent[i]){
        edge.classList.add('ds-active');
        edge.listItem.classList.add('ds-linked');
      }
    }
    function highlight(edge,showTip=false){
      tip.hidden=!edge||!showTip;
      if(activeCard!==null){
        cards[activeCard].classList.remove('ds-endpoint');
        for(const link of adjacent[activeCard]){
          link.classList.remove('ds-active');
          link.listItem.classList.remove('ds-linked');
        }
        activeCard=null;
        svg.classList.remove('ds-hover');
      }
      if(activeEdge===edge){
        if(edge&&(showTip||pinnedPair===edge.dataset.pair))edge.listItem.classList.add('ds-linked');
        return;
      }
      activeItem?.classList.remove('ds-linked');
      activeItem=null;
      if(activeEdge){
        const p=pairs[activeEdge.dataset.pair];
        cards[p.a].classList.remove('ds-endpoint');
        cards[p.b].classList.remove('ds-endpoint');
        activeEdge.classList.remove('ds-active');
      }
      activeEdge=edge;
      svg.classList.toggle('ds-hover',!!edge);
      if(edge){
        const p=pairs[edge.dataset.pair];
        cards[p.a].classList.add('ds-endpoint');
        cards[p.b].classList.add('ds-endpoint');
        edge.classList.add('ds-active');
        activeItem=edge.listItem;
        if(showTip||pinnedPair===edge.dataset.pair)activeItem.classList.add('ds-linked');
        if(showTip){
          // Reveal the card without scrolling the board or the page.
          const pane=list.parentElement,box=pane.getBoundingClientRect();
          const item=activeItem.getBoundingClientRect();
          if(item.top<box.top)pane.scrollTop+=item.top-box.top-4;
          else if(item.bottom>box.bottom)pane.scrollTop+=item.bottom-box.bottom+4;
        }
        tip.textContent=vars[p.a].name+' × '+vars[p.b].name+'　'+metric(p);
      }
    }
    svg.addEventListener('pointermove',e=>{
      const edge=e.target.closest('g[data-pair]');
      if(!edge)return clearHover();
      highlight(edge,true);
      tip.style.left=Math.max(4,Math.min(e.clientX+14,innerWidth-tip.offsetWidth-8))+'px';
      tip.style.top=(e.clientY+16+tip.offsetHeight<innerHeight?e.clientY+16:Math.max(4,e.clientY-tip.offsetHeight-12))+'px';
    });
    svg.addEventListener('pointerleave',clearHover);
    list.addEventListener('pointerover',e=>{
      const item=e.target.closest('button[data-pair]');
      if(!item)return clearHover();
      highlight(svg.querySelector(`g[data-pair="${item.dataset.pair}"]`));
    });
    list.addEventListener('pointerleave',clearHover);
    function select(index){
      model.selected=index;
      panel.querySelectorAll('[data-pair].chosen').forEach(el=>el.classList.remove('chosen'));
      detail.onchange=null;
      if(index==null){
        if(options.center<0){
          detail.textContent='表示できるカードがありません。表示条件を変更するか、「すべてのカードを表示」を選択してください。';
          return;
        }
        const v=vars[options.center];
        variableDetails(detail,v);
        analysisButton('記述統計',{kind:'single',a:v.rawName});
        return;
      }
      const p=pairs[index];
      panel.querySelectorAll('[data-pair="'+index+'"]').forEach(el=>el.classList.add('chosen'));
      if(model.detail?.index!==index){
        model.detail={index,measurement:window.StructureMetrics.measure(model.vars[p.a],model.vars[p.b])};
      }
      window.StructureDetails(detail,vars[p.a],vars[p.b],esc,model.detail.measurement);
      detail.querySelector('h3').title=vars[p.a].rawName+' × '+vars[p.b].rawName;
      analysisButton(({r:'Pearson相関','ρ':'Spearman順位相関','η²':'群別分析',V:'クロス集計'})[p.kind],
        {kind:p.kind,a:vars[p.a].rawName,b:vars[p.b].rawName});
      if(p.kind==='r'&&vars[p.a].type==='numeric'&&vars[p.b].type==='numeric'){
        analysisButton('Spearman順位相関',{kind:'ρ',a:vars[p.a].rawName,b:vars[p.b].rawName});
      }
      else if(p.kind==='ρ'&&vars[p.a].type==='ordinal'&&vars[p.b].type==='ordinal'){
        analysisButton('クロス集計',{kind:'V',a:vars[p.a].rawName,b:vars[p.b].rawName});
      }
      else if(p.kind==='V'&&vars[p.a].type==='category'&&vars[p.b].type==='category'){
        analysisButton('コレスポンデンス分析',{kind:'ca',a:vars[p.a].rawName,b:vars[p.b].rawName});
      }
      else if(p.kind==='V'||p.kind==='ρ'){
        const pair=[vars[p.a],vars[p.b]];
        const group=pair.find(v=>v.type===(p.kind==='ρ'?'ordinal':'category'));
        const target=pair.find(v=>v.type===(p.kind==='ρ'?'numeric':'ordinal'));
        if(group&&target)analysisButton('群別分析',{kind:'η²',a:group.rawName,b:target.rawName});
      }
    }
    function analysisButton(label,selection){
      const button=document.createElement('button');
      button.type='button';
      button.className='primary ds-analyze';
      if(selection.kind==='ca')button.classList.add('ds-ca');
      button.textContent=label+(selection.kind==='single'?'を実行':'の設定へ');
      button.onclick=()=>detail.dispatchEvent(new CustomEvent('analyze-selection',{bubbles:true,detail:selection}));
      let actions=detail.querySelector('.ds-analysis-actions');
      if(!actions){
        actions=document.createElement('div');
        actions.className='ds-analysis-actions';
        detail.querySelector('h3').after(actions);
      }
      actions.append(button);
    }
    q('.ds-scroll').addEventListener('click',e=>{
      if(e.target.closest('.ds-card,[data-pair]'))return;
      pinnedCard=pinnedPair=null;
      highlight(null);
      if(options.focus){
        options.focus=false;
        refresh();
      }
    });
    list.onclick=svg.onclick=e=>{
      const el=e.target.closest('[data-pair]');
      if(!el)return;
      pinnedCard=null;
      pinnedPair=el.dataset.pair;
      highlight(svg.querySelector(`g[data-pair="${pinnedPair}"]`));
      select(+pinnedPair);
      if(e.currentTarget===svg){
        list.querySelector('.chosen')?.scrollIntoView?.({block:'nearest'});
      }else{
        const p=pairs[model.selected],a=model.points[p.a],b=model.points[p.b],viewport=q('.ds-scroll');
        const fit=Math.min(viewport.clientWidth/(Math.abs(a.x-b.x)+224),viewport.clientHeight/(Math.abs(a.y-b.y)+208));
        if(fit>0&&fit<options.zoom){options.zoom=fit;zoom();}
        viewport.scrollLeft=(a.x+b.x)*options.zoom/2-viewport.clientWidth/2;
        viewport.scrollTop=(a.y+b.y)*options.zoom/2-viewport.clientHeight/2;
      }
    };
    function refresh(layout=null){
      const hovered=pinnedCard??activeCard;
      highlight(null);
      const level=limitsAt(options.level),visible=[];
      q('[data-filter=focus]').checked=options.focus;
      if(!excluded.size&&!options.connected)options.showAll=false;
      const all=q('[data-filter=showAll]');
      all.checked=!!options.showAll;
      all.disabled=!excluded.size&&!options.connected;
      restore.hidden=q('.ds-clear').hidden=!excluded.size;
      restore.innerHTML=`<option value="">非表示指定から戻す（${excluded.size}件）</option>`+
        Array.from(excluded,i=>`<option value="${i}" title="${esc(vars[i].rawName)}">${esc(vars[i].name)}</option>`).join('');
      if(options.center<0)options.center=options.lastCenter??0;
      if(!eligible(options.center))options.center=vars.findIndex((_,i)=>eligible(i));
      if(options.center>=0)options.lastCenter=options.center;
      linked.clear();
      q('[data-filter=level]').value=Number.isInteger(options.level)?options.level:'';
      slider.value=Math.round(options.level*10);
      const eta=level['η²'].toFixed(3).replace(/0$/,'');
      const limits=`|r|・|ρ| ≥ ${level.r.toFixed(2)}　η² ≥ ${eta}　V ≥ ${level.V.toFixed(2)}`;
      q('.ds-limits').textContent=limits;
      slider.setAttribute('aria-valuetext',limits);
      const perfect=[];
      pairs.forEach((p,i)=>{
        if(!eligible(p.a)||!eligible(p.b))return;
        if(!options[p.kind]||Math.abs(p.value)+1e-14<level[p.kind==='ρ'?'r':p.kind])return;
        if(options.focus&&p.a!==options.center&&p.b!==options.center)return;
        if((p.kind==='r'||p.kind==='ρ')&&options.sign!=='all'&&(p.value>0)!==(options.sign==='pos'))return;
        if(options.perfect&&1-Math.abs(p.value)<=1e-12){perfect.push(p);return;}
        visible.push(i);
        linked.add(p.a).add(p.b);
      });
      if(!shown(options.center))options.center=vars.findIndex((_,i)=>shown(i));
      center.disabled=q('.ds-hide').disabled=options.center<0;
      center.selectedIndex=options.center;
      const target=vars[options.center],others=new Set();
      for(const i of visible){
        const {a,b}=pairs[i];
        if(a===options.center||b===options.center)others.add(a===options.center?b:a);
      }
      const button=q('.ds-regression button'),note=q('.ds-regression small');
      const {method,reason}=target&&regressionMethod?.(target.rawName)||{};
      button.disabled=!target;
      note.textContent=!target?'変数を選択してください。':
        !method?reason:
        !others.size?target.name+' と直接関係する変数が表示されていません。':
        '目的変数：'+target.name+' ／ 説明変数：'+others.size+' 個';
      button.title=Array.from(others,i=>vars[i].name).join('、');
      button.onclick=()=>button.dispatchEvent(new CustomEvent('analyze-selection',{bubbles:true,
        detail:{kind:'regression',a:target.rawName,predictors:Array.from(others,i=>vars[i].rawName)}}));
      cards.forEach((el,i)=>{
        el.hidden=center.options[i].hidden=!shown(i);
        adjacent[i].length=0;el.setAttribute('aria-pressed',i===options.center);
      });
      const count=cards.filter(el=>!el.hidden).length;
      const total=count*(count-1)/2;
      const both=p=>shown(p.a)&&shown(p.b);
      const unavailable=total-pairs.filter(both).length,hidden=perfect.filter(both).length;
      if(layout)model.points=arrange(layout==='order'?[]:visible);
      cards.forEach((_,i)=>place(i));
      q('[role=status]').textContent=`カード ${count} / ${vars.length} 枚　${visible.length} 関係 ／ 全 ${total} ペア（計算不可 ${unavailable}・完全一致で非表示 ${hidden}）`;
      list.innerHTML=visible.map(i=>{
        const p=pairs[i];
        return `<button data-pair="${i}" title="${esc(vars[p.a].rawName)} × ${esc(vars[p.b].rawName)}">${esc(vars[p.a].name)} × ${esc(vars[p.b].name)}<br><b style="color:${color(p)}">${metric(p)}</b>　<small>n = ${p.n}</small></button>`;
      }).join('')||'<p class="note">'+(count<2?'関係を見るには2枚以上のカードを表示してください。':'表示条件に合う関係がありません。')+'</p>';
      svg.innerHTML=visible.map(i=>{
        const p=pairs[i];
        return `<g data-pair="${i}" style="color:${color(p)}" aria-label="${esc(vars[p.a].name)} × ${esc(vars[p.b].name)}　${metric(p)}"><path stroke-width="${1+4*Math.abs(p.value)}"/><circle r="6"/><circle r="6"/>${options.labels?'<line/><text>'+metric(p)+'</text>':''}</g>`;
      }).join('');
      cards.forEach((card,i)=>{
        if(!card.hidden)cardBounds[i]={w:(card.offsetWidth||204)/2,h:(card.offsetHeight||180)/2};
      });
      // Both panes are rendered in the same visible-pair order.
      let row=0;
      for(const edge of svg.children){
        edge.listItem=list.children[row++];
        const p=pairs[edge.dataset.pair];
        adjacent[p.a].push(edge);adjacent[p.b].push(edge);position(edge);
      }
      placeLabels();
      if(hovered!==null&&!cards[hovered].hidden)highlightCard(hovered);
      else pinnedCard=null;
      if(pinnedPair!==null){
        const edge=svg.querySelector(`g[data-pair="${pinnedPair}"]`);
        if(edge)highlight(edge);
        else pinnedPair=null;
      }
      select(visible.includes(model.selected)?model.selected:null);
    }
    const slider=q('.ds-level');
    slider.oninput=()=>{
      options.level=Number(slider.value)/10;
      refresh();
    };
    panel.querySelectorAll('[data-filter]').forEach(el=>{
      const key=el.dataset.filter;
      if(el.tagName==='SELECT')el.value=options[key];
      el.onchange=()=>{
        if(key==='center')model.selected=null;
        options[key]=el.type==='checkbox'?el.checked:key==='sign'?el.value:+el.value;
        if(key==='connected'&&options.connected)options.showAll=false;
        refresh();
      };
    });
    zoom();refresh(firstLayout?'relations':null);
  }
  function updatePending(display){
    if(!worker)return false;
    currentDisplay=display;
    return true;
  }
  return {show,render,close,updatePending,isPending:()=>!!worker,enableSplitters,
    variableUI:{distribution,appearance,cardBody,variableDetails,esc,fmt,percent}};
})();
