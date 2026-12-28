'use strict';
function openLabSamples(){
 const list=$('labList');
 list.replaceChildren();
 for(const shared of [false,true]){
  const heading=document.createElement('h3');
  heading.textContent=shared?'PatternLab共通教材':'基本教材';
  list.append(heading);
  for(const item of dataLabSamples.filter(s=>s.shared===shared)){
   const button=document.createElement('button');
   button.innerHTML=esc((shared?item.id+'　':'')+item.label)+'　<small>'+item.rowCount+' 行 × '+item.columnCount+' 列</small><small class="note">'+esc(item.description.replace(/^\d+件。/,''))+'</small>';
   button.onclick=()=>{
    $('labDialog').close();
    openCSV(new File([item.csv],item.label+'.csv',{type:'text/csv'}))
   };
   list.append(button)
  }
 }
 $('labDialog').showModal()
}
function minimumSample(){
 const a=variable('変数1','continuous',{mean:50,min:0,max:100,sd:18});
 const b=variable('変数2','continuous',{mean:40,min:20,max:60,sd:7});
 const g=variable('変数3','nominal');
 return {...blank(),name:'3変数の関係設計',includeId:false,seed:2026,size:300,variables:[a,b,g],
 relationships:[newLink(a.id,b.id,.5),{...newGroup(g,b),mode:'eta',target:.06}]}
}
function flexSample(kind){
 const d=kind==='A'?correlationSample():wholeSample(kind==='D');
 d.seed=3628;
 if(kind==='A'){
 const ids=d.variables.map(v=>v.id);d.relationships.push(newLink(ids[1],ids[2],-.28),newLink(ids[0],ids[3],.32))
 }else if(kind!=='D'){
 const [g,h,s,x,y,test,health]=d.variables;
 if(kind==='C'){x.distribution='uniform';x.min=0;x.max=100;delete x.mean;delete x.sd}
 const cols=generate(d).columns;
 const t=newCat(g,h,crossData(g,h,cols[0],cols[1]));
 t.cells=[[80,10],[55,45],[25,85]];
 const m=newGroup(h,y,groupStats(h,y,cols[1],cols[4]));
 m.means=[['0',kind==='C'?3:6.6],['1',kind==='C'?4:7.4]];
 d.relationships=kind==='C'?[t,m,{...newLink(x.id,test.id,1),tolerance:.003}]:[...d.relationships,t,m]
 }
 d.name='4B '+kind+' ・ '+({A:'相関構造',B:'学習・生活と成績',C:'分布を変える目標',D:'相関目標の競合'})[kind];
 return d
}
function wholeSample(conflict=false){
 const d=associationSample(),[g,sport,,habit,,study,score,sleep]=d.variables,health=variable('健康スコア');
 d.variables=[g,habit,sport,study,sleep,score,health];d.name=conflict?'相関目標の競合':'学生の学習・生活状況';
 const cols=generate(d).columns,col=v=>cols[d.variables.indexOf(v)];
 const eta=(a,b,target)=>({...newGroup(a,b,groupStats(a,b,col(a),col(b))),mode:'eta',target});
 d.relationships=conflict?[newLink(study.id,score.id,.9),newLink(sleep.id,score.id,.9),newLink(study.id,sleep.id,-.9)]:
 [newLink(study.id,score.id,.65),newLink(sleep.id,score.id,.25),eta(habit,study,.2),eta(sport,health,.15),{...newCat(g,sport,crossData(g,sport,col(g),col(sport))),target:.25,mode:'v'},newLink(sleep.id,health.id,.35)];
 return d
}

