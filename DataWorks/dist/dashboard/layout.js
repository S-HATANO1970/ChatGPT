'use strict';
window.DashboardLayout=(()=>{
  const {esc}=DataStructure.variableUI;
  const kinds={summary:'基本情報',insights:'データの特徴',feature:'分布・ヒストグラム',pair:'変数間の比較',ranking:'関連ランキング',list:'分布一覧',number:'数値カード',bar:'横棒グラフ',line:'折れ線グラフ',box:'箱ひげ図',table:'集計表',text:'テキスト'};
  const metrics={n:'有効件数',missing:'欠損件数',mean:'平均値',median:'中央値',sum:'合計',sd:'標準偏差',min:'最小値',max:'最大値'};
  const card=(kind,width=6)=>({kind,width,height:0,title:'',column:'',other:'',metric:'n',text:''});
  const defaults=()=>[card('summary',12),card('insights',12),card('feature',5),card('pair',7),card('ranking',5),card('list',12)];
  const initial=()=>({active:0,boards:[{name:'概要',cards:defaults()}]});
  function restore(data){
    if(!Array.isArray(data?.boards)||!data.boards.length)return initial();
    const boards=[];
    for(const b of data.boards){
      if(!Array.isArray(b?.cards)||typeof b.name!=='string'||!b.name.trim())continue;
      const cards=[];
      for(const x of b.cards){
        if(typeof x?.kind!=='string'||!Object.hasOwn(kinds,x.kind))continue;
        const c=card(x.kind);
        for(const key of ['title','column','other','text'])if(typeof x[key]==='string')c[key]=x[key];
        if(Number.isInteger(x.width)&&x.width>=3&&x.width<=12)c.width=x.width;
        if(Number.isInteger(x.height)&&x.height>=120&&x.height<=1600)c.height=x.height;
        if(typeof x.metric==='string'&&Object.hasOwn(metrics,x.metric))c.metric=x.metric;
        cards.push(c);
      }
      boards.push({name:b.name,cards,focus:typeof b.focus==='string'?b.focus:'',compare:typeof b.compare==='string'?b.compare:''});
    }
    return boards.length?{boards,active:Number.isInteger(data.active)&&boards[data.active]?data.active:0}:initial();
  }
  const opts=(entries,value)=>entries.map(([k,label])=>`<option value="${esc(k)}" ${k===value?'selected':''}>${esc(label)}</option>`).join('');
  function mount(panel,item,vars,context,render){
    const data=item.dashboardLayout??=initial(),boards=data.boards;
    const ui=item.dashboardUI??={editing:false};
    const tools=document.createElement('div'),grid=document.createElement('div');
    tools.className='dl-tools';grid.className='dl-grid';
    panel.prepend(tools);panel.append(grid);
    const columns=vars.map(v=>[v.rawName,v.name]);
    const act=(key,label,disabled=false)=>`<button type="button" data-do="${key}" ${disabled?'disabled':''}>${label}</button>`;
    function draw(){
      const board=boards[data.active],edit=ui.editing;
      tools.innerHTML=`<select class="dl-board" aria-label="ダッシュボードの選択">${opts(boards.map((b,j)=>[j,b.name]),data.active)}</select>
        ${act('edit',edit?'編集を終了':'編集')}${act('new','＋ 新規')}${act('copy','画面を複製')}
        ${act('pdf','PDF出力')}${act('png','画像出力（PNG）')}<span role="status"></span>
        ${edit?`<div class="dl-edit"><label>画面名 <input data-name value="${esc(board.name)}" maxlength="80"></label>
        <select class="dl-kind" aria-label="追加するカード">${opts(Object.entries(kinds),'number')}</select>
        ${act('add','カードを追加')}${act('reset','初期配置に戻す')}${act('delete','画面を削除',boards.length===1)}
        <small>⠿ をドラッグして移動、右下でサイズ変更。DataWorks形式で保存すると次回も復元できます。</small></div>`:''}`;
      tools.querySelector('.dl-board').onchange=e=>{data.active=+e.target.value;draw();};
      if(edit)tools.querySelector('[data-name]').onchange=e=>{
        const value=e.target.value.trim();
        if(!value||boards.some(b=>b!==board&&b.name===value)){
          tools.querySelector('[role=status]').textContent='重複しない画面名を入力してください。';e.target.value=board.name;return;
        }
        board.name=value;tools.querySelector('.dl-board').selectedOptions[0].textContent=value;
      };
      function create(copy){
        const b=copy?structuredClone(board):{cards:[]};
        let n=1;
        do{b.name=(copy?board.name+' のコピー ':'ダッシュボード ')+n++;}while(boards.some(x=>x.name===b.name));
        data.active=boards.push(b)-1;ui.editing=true;draw();
      }
      tools.onclick=async e=>{
        const op=e.target.closest('button')?.dataset.do;
        if(!op)return;
        if(op==='new'||op==='copy')return create(op==='copy');
        if(op==='png'||op==='pdf'){
          const status=tools.querySelector('[role=status]');
          status.textContent='出力中…';
          try{await DashboardExport.save(grid,board.name,context(),op);status.textContent='出力しました。';}
          catch(err){status.textContent='出力できませんでした。'+err.message;}
          return;
        }
        if(op==='edit')ui.editing=!edit;
        if(op==='add'){
          board.cards.push(card(tools.querySelector('.dl-kind').value));draw();
          grid.lastElementChild.scrollIntoView?.({block:'center'});return;
        }
        if(op==='reset'&&confirm('この画面のカードを初期配置に戻しますか？'))board.cards=defaults();
        if(op==='delete'&&boards.length>1&&confirm('「'+board.name+'」を削除しますか？')){
          boards.splice(data.active,1);data.active=Math.max(0,data.active-1);
        }
        draw();
      };
      function move(from,to){
        if(from===to||from<0||to<0||from>=board.cards.length||to>=board.cards.length)return;
        board.cards.splice(to,0,board.cards.splice(from,1)[0]);draw();
      }
      grid.replaceChildren();grid.classList.toggle('dl-editing',edit);
      let dragging=null;
      const slots=board.cards.map((c,j)=>{
        const slot=document.createElement('div');
        slot.className='dl-slot';slot.dataset.kind=c.kind;
        const resize=()=>{
          slot.style.setProperty('--cols',c.width);
          slot.style.setProperty('--height',c.height?c.height+'px':'auto');
        };
        resize();grid.append(slot);
        const setting=(key,title,values)=>`<label>${title} <select data-key="${key}">${opts(values,c[key])}</select></label>`;
        const variable=!['summary','insights','text','list'].includes(c.kind);
        const numeric=vars.find(v=>v.rawName===c.column)?.type==='numeric';
        const other=c.kind==='pair'||['table','bar','line'].includes(c.kind);
        slot.innerHTML=`${edit?`<div class="dl-controls">
          <b draggable="true" title="ドラッグで移動">⠿ ${kinds[c.kind]}</b>
          ${act('up','前へ',!j)}${act('down','次へ',j===board.cards.length-1)}${act('duplicate','複製')}${act('remove','削除')}
          <input data-key="title" value="${esc(c.title)}" placeholder="カードのタイトル" aria-label="カードのタイトル">
          ${setting('kind','種類',Object.entries(kinds))}
          ${setting('width','幅',Array.from({length:10},(_,k)=>[k+3,(k+3)+'/12']))}
          ${act('auto','高さ自動')}
          ${variable?setting('column','変数',[['','注目変数に連動'],...columns]):''}
          ${other?setting('other',c.kind==='pair'?'比較':'グループ',[['',c.kind==='pair'?'比較変数に連動':'水準・階級別の度数'],...columns]):''}
          ${['number','table','bar','line'].includes(c.kind)?setting('metric','集計',Object.entries(metrics).filter(([k])=>!c.column||numeric||['n','missing'].includes(k))):''}
          ${c.kind==='text'?`<textarea data-key="text" placeholder="本文">${esc(c.text)}</textarea>`:''}</div>`:''}
          <div class="dl-body"></div>${edit?'<span class="dl-grip" title="サイズ変更">◢</span>':''}`;
        const body=slot.querySelector('.dl-body');
        if(!edit)return body;
        const controls=slot.querySelector('.dl-controls');
        controls.onclick=e=>{
          const op=e.target.dataset.do;if(!op)return;
          if(op==='up'||op==='down')return move(j,j+(op==='up'?-1:1));
          if(op==='duplicate')board.cards.splice(j+1,0,{...c});
          if(op==='remove')board.cards.splice(j,1);
          if(op==='auto')c.height=0;
          draw();
        };
        controls.oninput=e=>{
          const key=e.target.dataset.key;
          if(key==='text'||key==='title'){
            c[key]=e.target.value;
            const dest=slot.querySelector(key==='text'?'.dl-text':'.dl-title');
            if(dest)dest.textContent=c[key];
          }
        };
        controls.onchange=e=>{
          const key=e.target.dataset.key;
          if(!key||['title','text'].includes(key))return;
          c[key]=key==='width'?+e.target.value:e.target.value;
          if(key==='column'&&vars.find(v=>v.rawName===c.column)?.type!=='numeric')c.metric='n';
          if(key==='kind'){c.other='';c.metric='n';if(!['number','feature','bar','line','table','box','ranking','pair'].includes(c.kind))c.column='';}
          draw();
        };
        controls.querySelector('b').ondragstart=e=>{dragging=j;e.dataTransfer.setData('text/plain',String(j));};
        slot.ondragover=e=>{if(dragging!==null){e.preventDefault();slot.classList.add('dl-over');}};
        slot.ondragleave=()=>slot.classList.remove('dl-over');
        slot.ondrop=e=>{e.preventDefault();slot.classList.remove('dl-over');if(dragging!==null)move(dragging,j);};
        slot.ondragend=()=>{dragging=null;grid.querySelectorAll('.dl-over').forEach(el=>el.classList.remove('dl-over'));};
        const grip=slot.querySelector('.dl-grip');
        grip.onpointerdown=e=>{
          const x=e.clientX,y=e.clientY,w=c.width,h=body.offsetHeight;
          grip.setPointerCapture(e.pointerId);
          grip.onpointermove=ev=>{
            c.width=Math.max(3,Math.min(12,w+Math.round((ev.clientX-x)*12/grid.clientWidth)));
            c.height=Math.min(1600,Math.max(120,Math.round(h+ev.clientY-y)));
            resize();controls.querySelector('[data-key=width]').value=c.width;
          };
          grip.onlostpointercapture=()=>{grip.onpointermove=null;};
        };
        return body;
      });
      if(!slots.length)grid.innerHTML='<p>編集でカードの種類を選び「カードを追加」を押してください。</p>';
      render(board,slots);
    }
    draw();
  }
  return {mount,restore,metrics};
})();
