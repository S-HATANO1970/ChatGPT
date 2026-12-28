'use strict';
window.DashboardExport=(()=>{
  const blob=(canvas,type)=>new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('画像の作成に失敗しました。')),type,.95));
  async function capture(grid,title,context){
    await document.fonts.ready;
    const width=Math.ceil(grid.getBoundingClientRect().width)+48;
    const wrapper=document.createElement('div'),report=grid.cloneNode(true);
    wrapper.id='structure';wrapper.style.cssText=`width:${width}px;display:block;background:#f3f6fa;padding:24px`;
    wrapper.innerHTML='<div id="dashboard-panel"><h2></h2><p style="margin-bottom:18px"></p></div>';
    wrapper.querySelector('h2').textContent=title;
    wrapper.querySelector('p').textContent=context;
    wrapper.firstChild.append(report);
    report.classList.remove('dl-editing');
    const originals=grid.querySelectorAll('canvas');
    report.querySelectorAll('canvas').forEach((c,i)=>{
      const img=new Image();img.src=originals[i].toDataURL();img.style.width='100%';c.replaceWith(img);
    });
    report.querySelectorAll('.dl-controls,.dl-grip,.di-row button,.di-more,.db-more,details,.di-head select,.df-brush,[hidden]').forEach(el=>el.remove());
    report.querySelectorAll('select').forEach(el=>el.replaceWith(el.selectedOptions[0]?.textContent||''));
    report.querySelectorAll('.dl-body,.db-pair,.scroll,.di-list').forEach(el=>Object.assign(el.style,{height:'auto',maxHeight:'none',overflow:'visible'}));
    // Freeze the actual layout, including responsive container queries and local stylesheets.
    const properties=('display position top right bottom left box-sizing width height min-width min-height max-width max-height '+ 
      'padding margin background-color border border-bottom border-radius color font-family font-size font-weight line-height '+ 
      'text-align text-decoration white-space overflow-wrap overflow vertical-align flex flex-direction flex-wrap align-items '+
      'justify-content align-content gap grid-template-columns grid-column grid-row border-collapse border-spacing zoom').split(' ');
    const holder=document.createElement('div');
    holder.style.cssText='position:absolute;left:-100000px;top:0;visibility:hidden';
    holder.append(wrapper);document.body.append(holder);
    let height;
    try{
      await Promise.all(Array.from(report.querySelectorAll('img'),i=>i.decode()));
      for(const table of report.querySelectorAll('table')){
        const w=table.parentElement.clientWidth;
        if(w&&table.scrollWidth>w)table.style.zoom=String(w/table.scrollWidth);
      }
      height=Math.ceil(wrapper.getBoundingClientRect().height)+8;
      const frozen=[wrapper,...wrapper.querySelectorAll('*')].map(el=>{
        const cs=getComputedStyle(el);
        const keys=el instanceof SVGElement&&el.tagName!=='svg'?['color','font-size','font-family','font-weight']:properties;
        return [el,keys.map(key=>key+':'+cs.getPropertyValue(key)).join(';')];
      });
      for(const [el,css] of frozen)el.style.cssText=css;
    }finally{holder.remove();}

    const markup=new XMLSerializer().serializeToString(wrapper);
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`;
    const img=new Image();
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
    await img.decode();
    const scale=Math.min(2,16000/height,Math.sqrt(48000000/(width*height)));
    if(scale<.5)throw Error('カードが多いため、画面を分けて出力してください。');
    const canvas=document.createElement('canvas');
    canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='#f3f6fa';ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas;
  }
  // A4 pages with JPEG streams. Prefer cuts on blank scanlines between rows.
  async function pdf(canvas){
    const parts=[],offsets=[0],kids=[];
    let size=0;
    const add=s=>{
      const bytes=typeof s==='string'?new TextEncoder().encode(s):s;
      parts.push(bytes);size+=bytes.length;
    };
    const obj=(i,s)=>{offsets[i]=size;add(i+' 0 obj\n'+s+'\n');};
    const W=canvas.width,H=canvas.height,max=Math.floor(802*W/555);
    add('%PDF-1.4\n');
    obj(1,'<< /Type /Catalog /Pages 2 0 R >>\nendobj');
    for(let y=0;y<H;){
      let h=Math.min(max,H-y);
      if(y+h<H){
        const n=Math.floor(h*.22),pixels=canvas.getContext('2d').getImageData(0,y+h-n,W,n).data;
        for(let r=n-1;r>0;r--){
          let ink=false;
          for(let i=r*W*4;i<(r+1)*W*4;i+=4)if(pixels[i]<190||pixels[i+1]<190){ink=true;break;}
          if(!ink){h-=n-r;break;}
        }
      }
      const page=document.createElement('canvas');page.width=W;page.height=h;
      page.getContext('2d').drawImage(canvas,0,-y);
      const encoded=page.toDataURL('image/jpeg',.95);
      if(!encoded.startsWith('data:image/jpeg;'))throw Error('PDF用のページ画像を作成できませんでした。');
      const jpeg=Uint8Array.from(atob(encoded.split(',')[1]),ch=>ch.charCodeAt(0));
      const id=3+kids.length*3,ph=(h*555/W).toFixed(2);
      kids.push(id+' 0 R');
      obj(id,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>\nendobj`);
      obj(id+1,`<< /Type /XObject /Subtype /Image /Width ${W} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream`);
      add(jpeg);add('\nendstream\nendobj\n');
      const op=`q 555 0 0 ${ph} 20 ${822-ph} cm /Im Do Q\n`;
      obj(id+2,`<< /Length ${op.length} >>\nstream\n${op}endstream\nendobj`);
      y+=h;
    }
    obj(2,`<< /Type /Pages /Count ${kids.length} /Kids [${kids.join(' ')}] >>\nendobj`);
    const start=size;
    add(`xref\n0 ${offsets.length}\n0000000000 65535 f \n`);
    for(const offset of offsets.slice(1))add(String(offset).padStart(10,'0')+' 00000 n \n');
    add(`trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
    return new Blob(parts,{type:'application/pdf'});
  }
  async function save(grid,title,context,format){
    if(!grid.querySelector('.dl-slot'))throw Error('カードを追加してください。');
    const canvas=await capture(grid,title,context);
    const file=format==='pdf'?await pdf(canvas):await blob(canvas,'image/png');
    const a=document.createElement('a');a.href=URL.createObjectURL(file);
    a.download=title.replace(/[\\/:*?"<>|]/g,'_')+'.'+format;
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  return {save,capture,pdf};
})();
