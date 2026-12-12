(function(){
'use strict';
var SUBJ=[['phy','Physics'],['mat','Maths'],['pch','Physical Chemistry'],['ich','Inorganic Chemistry']];
var KEY='backlogcat.v3';
function $(i){return document.getElementById(i)}
function key(d){d=d||new Date();return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2)}
function fresh(){return{total:{phy:64,mat:31,pch:42,ich:40},done:{phy:0,mat:0,pch:0,ich:0},log:{},daily:4,sunday:2}}
function load(){try{var s=JSON.parse(localStorage.getItem(KEY));if(s&&s.total&&s.done&&s.log)return s}catch(e){}return fresh()}
var S=load();
function save(){try{localStorage.setItem(KEY,JSON.stringify(S))}catch(e){}}
function sum(o){return SUBJ.reduce(function(a,s){return a+(+o[s[0]]||0)},0)}
function target(d){return d.getDay()===0?S.sunday:S.daily}
function todayDone(){return S.log[key()]||0}

function change(id,delta){
  var next=Math.min(S.total[id],Math.max(0,S.done[id]+delta));
  var real=next-S.done[id];if(!real)return;
  S.done[id]=next;
  var k=key();S.log[k]=Math.max(0,(S.log[k]||0)+real);
  save();render();
}
function streak(){
  var d=new Date(),n=0;
  if(!S.log[key(d)])d.setDate(d.getDate()-1);
  while(S.log[key(d)]>0){n++;d.setDate(d.getDate()-1)}
  return n;
}
function finishInfo(){
  var rem=sum(S.total)-sum(S.done);
  if(rem<=0)return{rem:0};
  var d=new Date();
  rem-=Math.max(0,target(d)-todayDone());
  var days=0;
  while(rem>0&&days<2000){d.setDate(d.getDate()+1);rem-=target(d);days++}
  return{rem:sum(S.total)-sum(S.done),date:d,days:days};
}
function catSVG(stage,sleepy){
  var sc=[.55,.7,.85,1,1][stage];
  var cream='#f7e8c9',gin='#d98a3d',lid=sleepy?'<rect x="72" y="84" width="56" height="13" fill="'+cream+'"/>':'';
  var extra=stage>=2?'<circle cx="100" cy="143" r="5" fill="#ffd34d" stroke="#b8860b"/>':'';
  var crown=stage===4?'<path d="M78 66l8-16 14 12 14-12 8 16z" fill="#ffd34d" stroke="#b8860b"/>':'';
  return '<svg viewBox="0 0 200 200" role="img" aria-label="Your cat">'+
  '<g transform="translate(100 190) scale('+sc+') translate(-100 -190)">'+
  '<path d="M140 165c35 0 45-30 25-50" fill="none" stroke="'+gin+'" stroke-width="12" stroke-linecap="round"/>'+
  '<ellipse cx="100" cy="150" rx="46" ry="38" fill="'+cream+'"/>'+
  '<path d="M70 135q10 6 0 16M130 135q-10 6 0 16M84 170q4-14 0-24" stroke="'+gin+'" stroke-width="5" fill="none" stroke-linecap="round"/>'+
  '<polygon points="64,78 66,44 92,64" fill="'+cream+'"/><polygon points="136,78 134,44 108,64" fill="'+gin+'"/>'+
  '<circle cx="100" cy="100" r="42" fill="'+cream+'"/>'+
  '<path d="M60 92q-4-20 10-26 6 10 8 20z" fill="'+gin+'" opacity=".9"/>'+
  '<path d="M100 60v16M90 62l3 13M110 62l-3 13" stroke="'+gin+'" stroke-width="4" stroke-linecap="round"/>'+
  '<ellipse cx="82" cy="100" rx="9" ry="10" fill="#8fd0ff"/><ellipse cx="118" cy="100" rx="9" ry="10" fill="#2f6fd6"/>'+
  '<ellipse cx="82" cy="100" rx="3" ry="7" fill="#111"/><ellipse cx="118" cy="100" rx="3" ry="7" fill="#111"/>'+
  lid+
  '<path d="M94 112h12l-6 7z" fill="#f2a1a8"/><path d="M100 119q-6 8-13 4M100 119q6 8 13 4" fill="none" stroke="#6b4a3a" stroke-width="2" stroke-linecap="round"/>'+
  '<path d="M62 112l-20-4M62 118l-20 4M138 112l20-4M138 118l20 4" stroke="#bdb09a" stroke-width="1.5"/>'+
  extra+crown+'</g></svg>';
}
var STAGES=['Tiny kitten','Playful kitten','Young cat','Grown cat','Royal cat 👑'];
function render(){
  var tot=sum(S.total),done=sum(S.done),pct=tot?done/tot*100:0;
  var stage=pct>=100?4:pct>=70?3:pct>=35?2:pct>=10?1:0;
  var td=todayDone(),tg=target(new Date()),sleepy=td===0&&done<tot;
  $('cat').innerHTML=catSVG(stage,sleepy);
  $('stage').textContent=STAGES[stage];
  $('msg').textContent=done>=tot&&tot>0?'Backlog cleared! Your cat is proud of you.':td>=tg?'Purring! Today\'s target is done.':td>0?'Getting there, keep going.':'Sleepy… watch one lecture to wake me up.';
  $('fill').style.width=pct+'%';
  $('pct').textContent=done+' / '+tot+' lectures done ('+pct.toFixed(1)+'%)';
  $('streak').textContent='🔥 '+streak()+' day streak';
  $('today').textContent='Target '+tg+' · done '+td+(td>=tg?' ✓':'');
  $('subjects').innerHTML=SUBJ.map(function(s){var id=s[0];
    return '<div class="sub"><div><b>'+s[1]+'</b><span>'+S.done[id]+' / '+S.total[id]+' · '+(S.total[id]-S.done[id])+' left</span></div>'+
    '<div class="ctl"><button data-id="'+id+'" data-d="-1" aria-label="Undo one '+s[1]+'">−</button>'+
    '<button class="plus" data-id="'+id+'" data-d="1" aria-label="Add one '+s[1]+'">+1</button></div></div>'}).join('');
  var f=finishInfo(),p=$('plan');
  if(!f.rem){p.innerHTML='<div><strong>All done!</strong> Nothing left in the backlog.</div>'}
  else{p.innerHTML='<div>Left: <strong>'+f.rem+'</strong> lectures</div><div>Finish by: <strong>'+f.date.toDateString()+'</strong></div><div>'+(f.days?f.days+' more day(s) after today':'You can finish today')+'</div>'}
  if(document.activeElement!==$('daily'))$('daily').value=S.daily;
  if(document.activeElement!==$('sunday'))$('sunday').value=S.sunday;
}
function buildTotals(){
  $('totals').innerHTML=SUBJ.map(function(s){return '<label>'+s[1]+'<input type="number" min="0" max="999" data-t="'+s[0]+'" value="'+S.total[s[0]]+'"></label>'}).join('');
}
document.addEventListener('click',function(e){
  var b=e.target.closest('button[data-id]');
  if(b)change(b.dataset.id,+b.dataset.d);
});
document.addEventListener('input',function(e){
  var t=e.target,v=parseFloat(t.value);
  if(t.id==='daily'||t.id==='sunday'){if(v>0){S[t.id]=v;save();render()}}
  else if(t.dataset&&t.dataset.t){
    var n=Math.max(0,Math.floor(v)||0);S.total[t.dataset.t]=n;
    S.done[t.dataset.t]=Math.min(S.done[t.dataset.t],n);save();render();
  }
});
$('reset').addEventListener('click',function(){
  if(confirm('Reset all progress and counts?')){S=fresh();save();buildTotals();render()}
});
buildTotals();render();
if('serviceWorker' in navigator){window.addEventListener('load',function(){navigator.serviceWorker.register('sw.js').catch(function(){})})}
})();
