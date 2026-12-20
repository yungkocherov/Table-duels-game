/* Дуэль за столиком: игровая логика.
 *
 * Партия идёт по линейной цепочке шагов (ST). Каждый телефон хранит своё состояние партии G,
 * публикует его целиком через DuelLink и читает состояние соперника. Переход на следующий шаг
 * происходит, когда условие шага выполнено у обоих (или соперник уже ушёл дальше).
 * Чужое состояние считается непроверенными данными: оно проходит через san() и вставляется
 * на страницу только как текст.
 */
(function(){
'use strict';
var APP_V='1.3';
var $app=document.getElementById('app');
var NUMS=window.DUEL_NUMS.concat(window.DUEL_NUMS_DATA||[]), Link=window.DuelLink;
var DATA=null;
var GEO='Страны', SI='Своя игра';
/* Тема «Страны»: пять вопросов разного вида. Вид вопроса: что показываем (поле страны),
   ключ памяти сыгранного и известность страны (1 самые известные, 3 редкие). */
var GEO_KINDS=[{attr:'d',key:'c'},{attr:'f',key:'f'},{attr:'c',key:'k'}];
var GEO_PLAN=[[0,1],[1,1],[2,1],[0,2],[1,2]];
var TYPED_SEC=30, TYPED_REVEAL_MS=5000;
var QUIZ_N=5, QUIZ_SEC=15, WORD_SEC=90, NUM_N=5, NUM_SEC=25;
var WORD_PTS={3:20,4:40,5:70,6:110,7:160};
var UNIQUE_BONUS=0.5;
var REVEAL_MS=2800, NUM_REVEAL_MS=3800, GRACE_MS=4000;
var ST={LOBBY:0,PICK0:1,Q0:2,SUM0:7,WORDS:8,SUMW:9,PICK1:10,Q1:11,SUM1:16,N:17,FINAL:22};
var G=null, cur=null, epoch=0, myName='', wasOn=false;

/* ---------- мелкие помощники ---------- */
function h(tag,props){
  var e=document.createElement(tag),k;
  if(props) for(k in props){
    if(k==='class') e.className=props[k];
    else if(k==='text') e.textContent=props[k];
    else if(k.slice(0,2)==='on') e.addEventListener(k.slice(2),props[k]);
    else e.setAttribute(k,props[k]);
  }
  for(var i=2;i<arguments.length;i++) add(e,arguments[i]);
  return e;
}
function add(e,c){
  if(c==null||c===false) return;
  if(Array.isArray(c)){ c.forEach(function(x){add(e,x);}); return; }
  e.appendChild(c.nodeType?c:document.createTextNode(String(c)));
}
/* replaceChildren превращает null в текст «null», поэтому пустые места отбрасываем */
function setKids(el){ el.replaceChildren.apply(el,Array.prototype.slice.call(arguments,1).filter(Boolean)); }
function show(){ $app.replaceChildren.apply($app,Array.prototype.filter.call(arguments,Boolean)); window.scrollTo(0,0); }
function hashSeed(str){
  var x=1779033703^str.length;
  for(var i=0;i<str.length;i++){ x=Math.imul(x^str.charCodeAt(i),3432918353); x=x<<13|x>>>19; }
  x=Math.imul(x^(x>>>16),2246822507); x=Math.imul(x^(x>>>13),3266489909); return (x^(x>>>16))>>>0;
}
function rng(str){
  var a=hashSeed(str);
  return function(){ a|=0; a=a+0x6D2B79F5|0; var t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };
}
function pick(arr,n,r){
  var a=arr.slice();
  for(var i=a.length-1;i>0;i--){ var j=Math.floor(r()*(i+1)); var t=a[i]; a[i]=a[j]; a[j]=t; }
  return a.slice(0,n);
}
function idxWhere(arr,fn){ var o=[]; for(var i=0;i<arr.length;i++) if(fn(arr[i])) o.push(i); return o; }
function isIdx(i,n){ return typeof i==='number'&&i>=0&&i<n&&Math.floor(i)===i; }
function fmt(n){ return String(n).replace(/\B(?=(\d{3})+(?!\d))/g,' '); }
function randomCode(){ return String(1000+Math.floor(Math.random()*9000)); }
function nextCode(c){ var n=parseInt(c,10); if(!isFinite(n)) return randomCode(); n=n+1; if(n>9999) n=1000; return String(n); }
function sum(a){ var s=0; for(var i=0;i<a.length;i++) s+=(a[i]||0); return s; }
function lsGet(key,def){ try{ var v=JSON.parse(localStorage.getItem(key)||'null'); return v==null?def:v; }catch(e){ return def; } }
function lsSet(key,val){ try{ localStorage.setItem(key,JSON.stringify(val)); }catch(e){} }
myName=String(lsGet('duel-name','')||'').slice(0,12);

/* Короткая вибрация: в приложении работает, в браузере на компьютере просто ничего не делает */
function buzz(pattern){ try{ if(navigator.vibrate) navigator.vibrate(pattern); }catch(e){} }
var toastEl=null;
function toast(text){
  if(toastEl) toastEl.remove();
  toastEl=h('div',{class:'toast',role:'status',text:text});
  document.body.appendChild(toastEl);
  var el=toastEl;
  setTimeout(function(){ if(el===toastEl){ el.remove(); toastEl=null; } else el.remove(); },3500);
}

/* ---------- таймеры ---------- */
var timer=null;
function stopTimer(){ if(timer){ clearInterval(timer); timer=null; } }
function startTimer(sec,remain,onTick,onEnd){
  stopTimer();
  var end=Date.now()+remain*1000;
  function left(){ return Math.max(0,(end-Date.now())/1000); }
  timer=setInterval(function(){ var l=left(); onTick(l,l/sec); if(l<=0){ stopTimer(); onEnd(); } },100);
  onTick(remain,remain/sec);
  return left;
}
function later(ms,fn){ var e=epoch; setTimeout(function(){ if(e===epoch) fn(); },ms); }
/* Срок шага хранится в партии: перезагрузка страницы не даёт лишнего времени */
function stageLeft(sec){
  if(!G.dl||G.dl.st!==G.st){ G.dl={st:G.st,end:Date.now()+sec*1000}; save(); }
  return Math.max(0,(G.dl.end-Date.now())/1000);
}
function timeRow(){
  var fill=h('i'), bar=h('div',{class:'bar'},fill), num=h('span',{text:''});
  var row=h('div',{class:'timerow'},bar,num);
  row.update=function(l,f){ fill.style.width=(f*100).toFixed(1)+'%'; num.textContent=Math.ceil(l); bar.className='bar'+(f<0.25?' low':''); };
  return row;
}

/* ---------- память сыгранного: вопросы не повторяются, пока тема не пройдена ---------- */
var seen=lsGet('duel-seen-1',{});
function markSeen(key,idxs){
  var a=seen[key]||(seen[key]=[]);
  idxs.forEach(function(i){ if(a.indexOf(i)<0) a.push(i); });
  lsSet('duel-seen-1',seen);
}
function choose(key,pool,n,r,seeded){
  if(seeded) return pick(pool,n,r);
  var a=seen[key]||[];
  var fresh=pool.filter(function(i){ return a.indexOf(i)<0; });
  if(fresh.length<n){ seen[key]=a.filter(function(i){ return pool.indexOf(i)<0; }); fresh=pool.slice(); }
  return pick(fresh,n,r);
}

/* ---------- содержимое партии ---------- */
function topicByName(name){ for(var i=0;i<DATA.topics.length;i++) if(DATA.topics[i].name===name) return DATA.topics[i]; return null; }
function topicNames(){
  var names=[];
  DATA.topics.forEach(function(t){ names.push(t.name); if(t.name==='География') names.push(GEO); });
  if(names.indexOf(GEO)<0) names.push(GEO);
  if(DATA.si&&DATA.si.length) names.push(SI);
  return names;
}
/* План партии (слово и числовые вопросы) составляет ведущий и отправляет второму телефону.
   В режиме «по коду» оба телефона получают его из кода партии. */
function makePlan(seeded){
  var r=seeded?rng(G.code+':plan'):Math.random;
  var ys=idxWhere(NUMS,function(q){return q[2]==='y';}), rs=idxWhere(NUMS,function(q){return q[2]==='r';});
  var ws=DATA.words.map(function(_,i){return i;});
  var n=pick(choose('n',ys,2,r,seeded).concat(choose('n',rs,NUM_N-2,r,seeded)),NUM_N,r);
  return {w:choose('w',ws,1,r,seeded)[0],n:n};
}
function validPlan(p){
  return !!p&&typeof p==='object'&&isIdx(p.w,DATA.words.length)&&Array.isArray(p.n)&&p.n.length===NUM_N&&p.n.every(function(i){ return isIdx(i,NUMS.length); });
}
function markPlan(p){ markSeen('w',[p.w]); markSeen('n',p.n); }
/* Вопросы раунда викторины выбирает тот, кто выбирает тему */
function chooseQuiz(name,k,seeded){
  var r=seeded?rng(G.code+':quiz:'+k+':'+name):Math.random;
  if(name===SI) return choose('si',DATA.si.map(function(_,i){ return i; }),1,r,seeded);
  if(name===GEO){
    var C=DATA.countries;
    return GEO_PLAN.map(function(step){
      var kind=GEO_KINDS[step[0]], withAttr=idxWhere(C,function(c){ return !!c[kind.attr]; });
      var ci=choose(kind.key,withAttr.filter(function(i){ return C[i].t===step[1]; }),1,r,seeded)[0];
      var pool=withAttr.filter(function(i){ return i!==ci&&C[i].r===C[ci].r; });
      if(pool.length<3) pool=withAttr.filter(function(i){ return i!==ci; });
      return [step[0],ci].concat(pick([ci].concat(pick(pool,3,r)),4,r));
    });
  }
  var t=topicByName(name), key='q:'+name;
  var easy=choose(key,idxWhere(t.q,function(q){return q[6]===1;}),1,r,seeded);
  return easy.concat(choose(key,idxWhere(t.q,function(q){return q[6]>1;}),QUIZ_N-easy.length,r,seeded));
}
function validRq(name,rq){
  if(name===SI) return Array.isArray(rq)&&rq.length===1&&isIdx(rq[0],DATA.si.length);
  if(!Array.isArray(rq)||rq.length!==QUIZ_N) return false;
  if(name===GEO){
    return rq.every(function(it){
      if(!Array.isArray(it)||it.length!==6||!isIdx(it[0],GEO_KINDS.length)) return false;
      var attr=GEO_KINDS[it[0]].attr, opts=it.slice(2);
      return opts.concat([it[1]]).every(function(i){ return isIdx(i,DATA.countries.length)&&!!DATA.countries[i][attr]; })&&opts.indexOf(it[1])>=0;
    });
  }
  var t=topicByName(name);
  return !!t&&rq.every(function(i){ return isIdx(i,t.q.length); });
}
function markRq(name,rq){
  if(name===SI) markSeen('si',rq);
  else if(name===GEO) rq.forEach(function(it){ markSeen(GEO_KINDS[it[0]].key,[it[1]]); });
  else markSeen('q:'+name,rq);
}
function quizSet(k){
  var name=G.tp[k], rq=G.rq[k];
  /* «Своя игра»: вариантов нет, ответ печатают. Девятый элемент вопроса - правильный ответ. */
  if(name===SI) return DATA.si[rq[0]].q.map(function(it,i){ return [it[0],null,null,null,null,-1,i+1,null,it[1]]; });
  if(name===GEO){
    var C=DATA.countries;
    return rq.map(function(it){
      var o=it.slice(2), c=C[it[1]], right=o.indexOf(it[1]);
      if(it[0]===2) return [c.n+': какая столица?',C[o[0]].c,C[o[1]].c,C[o[2]].c,C[o[3]].c,right,c.t,null];
      var media=it[0]===0?{k:'shape',v:c.d,label:'Контур страны'}:{k:'flag',v:c.f,label:'Флаг'};
      return [it[0]===0?'Какая это страна?':'Чей это флаг?',C[o[0]].n,C[o[1]].n,C[o[2]].n,C[o[3]].n,right,c.t,media];
    });
  }
  var t=topicByName(name);
  return rq.map(function(i){ return t.q[i]; });
}
function wordItem(){ return DATA.words[G.pl.w]; }
function numSet(){ return G.pl.n.map(function(i){ return NUMS[i]; }); }

/* ---------- состояние партии ---------- */
/* Раунд слов необязательный. Свой выбор хранится на телефоне; в партии действует выбор того, кто создал игру. */
var wantWords=lsGet('duel-words',false)===true;
function rounds(){ return G&&G.words?4:3; }
function wordsToggle(){
  var b=h('button',{class:'btn ghost',id:'wordstoggle'});
  function paint(){ b.textContent='Раунд слов: '+(wantWords?'включён':'выключен'); }
  b.addEventListener('click',function(){ wantWords=!wantWords; lsSet('duel-words',wantWords); paint(); });
  paint(); return b;
}
function newGame(code,solo){
  return {v:4,fw:wantWords,host:false,words:wantWords,code:code,gid:0,rn:1+Math.floor(Math.random()*1e9),st:0,solo:!!solo,pl:null,tp:[null,null],rq:[null,null],
    qa:[[],[]],qp:[[],[]],ta:[[],[]],gr:[[],[]],w:{n:0,s:0,b:0,done:false,l:[]},na:[],np:[],rd:-1,dl:null,counted:false,t:Date.now()};
}
function scoresOf(x){ return [sum(x.qp[0]),x.w.s+(x.w.b||0),sum(x.qp[1]),sum(x.np)]; }
function totalOf(x){ return sum(scoresOf(x)); }
function numOr(x,d){ return (typeof x==='number'&&isFinite(x))?x:d; }
function numArr(a,n,d){ var o=[]; if(Array.isArray(a)) for(var i=0;i<a.length&&i<n;i++) o.push(numOr(a[i],d)); return o; }
function san(pr){
  var o={fw:pr.fw===true,ho:pr.ho===true,v:String(pr.v||''),g:String(pr.g),gid:numOr(pr.gid,0),nm:String(pr.nm||'').slice(0,12),rn:numOr(pr.rn,0),st:numOr(pr.st,0),rd:numOr(pr.rd,-1),
    pl:null,tp:[null,null],rq:[null,null],qa:[[],[]],qp:[[],[]],ta:[[],[]],gr:[[],[]],na:[],np:[],w:{n:0,s:0,b:0,done:false,l:[]}};
  var i;
  if(Array.isArray(pr.ta)) for(i=0;i<2;i++) if(Array.isArray(pr.ta[i])) o.ta[i]=pr.ta[i].slice(0,QUIZ_N).map(function(x){ return String(x==null?'':x).slice(0,40); });
  if(Array.isArray(pr.gr)) for(i=0;i<2;i++) if(Array.isArray(pr.gr[i])) o.gr[i]=pr.gr[i].slice(0,QUIZ_N).map(function(x){ return x===true; });
  if(pr.pl&&typeof pr.pl==='object') o.pl=pr.pl;
  if(Array.isArray(pr.tp)) for(i=0;i<2;i++) if(typeof pr.tp[i]==='string') o.tp[i]=pr.tp[i];
  if(Array.isArray(pr.rq)) for(i=0;i<2;i++) if(Array.isArray(pr.rq[i])) o.rq[i]=pr.rq[i];
  if(Array.isArray(pr.qa)) for(i=0;i<2;i++) o.qa[i]=numArr(pr.qa[i],QUIZ_N,-1);
  if(Array.isArray(pr.qp)) for(i=0;i<2;i++) o.qp[i]=numArr(pr.qp[i],QUIZ_N,0);
  if(Array.isArray(pr.na)) for(i=0;i<pr.na.length&&i<NUM_N;i++) o.na.push(pr.na[i]===null?null:numOr(pr.na[i],null));
  o.np=numArr(pr.np,NUM_N,0);
  if(pr.w&&typeof pr.w==='object'){
    o.w.n=numOr(pr.w.n,0); o.w.s=numOr(pr.w.s,0); o.w.b=numOr(pr.w.b,0); o.w.done=pr.w.done===true;
    if(Array.isArray(pr.w.l)) o.w.l=pr.w.l.filter(function(x){ return typeof x==='string'&&/^[а-я]{3,14}$/.test(x); }).slice(0,80);
  }
  return o;
}
function wire(){
  return {fw:G.fw,ho:G.host,v:APP_V,g:G.code,gid:G.gid,nm:myName,rn:G.rn,st:G.st,rd:G.rd,pl:G.pl,tp:G.tp,rq:G.rq,qa:G.qa,qp:G.qp,ta:G.ta,gr:G.gr,na:G.na,np:G.np,
    w:{n:G.w.n,s:G.w.s,b:G.w.b,done:G.w.done,l:G.w.done?G.w.l.slice(0,80):[]}};
}
function valid(d){
  return d&&d.v===4&&typeof d.code==='string'&&d.code&&Array.isArray(d.qa)&&d.qa.length===2&&Array.isArray(d.qp)&&d.w&&Array.isArray(d.w.l)&&
    Array.isArray(d.na)&&Array.isArray(d.np)&&Array.isArray(d.tp)&&Array.isArray(d.rq)&&Array.isArray(d.ta)&&Array.isArray(d.gr)&&typeof d.st==='number';
}
function save(){ if(G){ G.t=Date.now(); lsSet('duel-state-5',G); } }
function loadSaved(){ var d=lsGet('duel-state-5',null); return (valid(d)&&Date.now()-d.t<3*3600*1000)?d:null; }
function publish(){ save(); if(G&&!G.solo) Link.publish(wire()); }

/* Соперник: тот, кто в той же партии. Номер партии gid отсекает остатки прошлых партий с тем же кодом. */
function partner(){
  if(!G||G.solo) return null;
  var ps=Link.peers(), best=null;
  for(var i=0;i<ps.length;i++){
    var raw=ps[i];
    if(!raw||typeof raw!=='object'||String(raw.g)!==G.code) continue;
    var s=san(raw);
    if(G.gid){ if(s.gid!==G.gid&&!(s.gid===0&&s.st===ST.LOBBY)) continue; }
    else if(s.st>ST.PICK0) continue;
    best=s;
  }
  return best;
}
function peerInGame(code){
  var ps=Link.peers();
  for(var i=0;i<ps.length;i++) if(ps[i]&&String(ps[i].g)===code) return true;
  return false;
}
/* Некого ждать: игра по коду, связи нет или она оборвалась */
function alone(){
  if(!G||G.solo) return true;
  if(Link.kind==='native') return Link.state()!=='on';
  if(Link.kind==='room') return Link.state()==='off';
  return true;
}
function pname(P){ return (P&&P.nm)||(Link.kind==='native'&&Link.peerName())||'Соперник'; }
var misses=0;
function lost(P){
  if(alone()) return;
  if(P){ misses=0; return; }
  if(++misses>=2){ misses=0; G.solo=true; Link.clear(); toast('Соперник не отвечает. Доигрываете без него.'); }
}
/* Соперник может засчитать мой напечатанный ответ, который игра сочла неверным */
function applyGrants(){
  if(!G||G.solo) return false;
  var P=partner(), changed=false;
  if(!P) return false;
  for(var k=0;k<2;k++) for(var i=0;i<G.ta[k].length;i++){
    if(P.gr[k][i]&&G.ta[k][i]&&!G.qp[k][i]){ G.qp[k][i]=100; changed=true; }
  }
  if(changed){ publish(); toast('Соперник засчитал ваш ответ: +100'); }
  return changed;
}
function tick(){
  var on=Link.kind==='native'&&Link.state()==='on';
  if(wasOn&&!on&&G&&!G.solo&&G.st>ST.LOBBY&&G.st<ST.FINAL) toast('Связь потеряна. Доигрываете без соперника.');
  wasOn=on;
  var granted=applyGrants();
  if(cur&&cur.check) cur.check();
  if(granted&&cur&&cur.redraw) cur.redraw();
}
Link.onChange=tick;
var wake=null;
function keepAwake(){ try{ if(navigator.wakeLock&&!wake) navigator.wakeLock.request('screen').then(function(w){ wake=w; w.addEventListener('release',function(){ wake=null; }); }).catch(function(){}); }catch(e){} }

/* ---------- каркас шагов ---------- */
function enter(st){
  stopTimer(); epoch++; cur=null; atHome=false;
  G.st=st; publish();
  if(st===ST.LOBBY) return lobby();
  if(st===ST.PICK0) return pickTopic(0);
  if(st<ST.SUM0) return quizQ(0,st-ST.Q0);
  if(st===ST.SUM0) return sumQuiz(0);
  if(st===ST.WORDS) return playWords();
  if(st===ST.SUMW) return sumWords();
  if(st===ST.PICK1) return pickTopic(1);
  if(st<ST.SUM1) return quizQ(1,st-ST.Q1);
  if(st===ST.SUM1) return sumQuiz(1);
  if(st<ST.FINAL) return numQ(st-ST.N);
  return finalScreen();
}
function stepOf(st){ var w=G&&G.words?1:0; return st<ST.WORDS?1:st<ST.PICK1?2:st<ST.N?2+w:3+w; }
function strip(){
  var dots=h('span',{class:'steps'}), step=stepOf(G.st), P=partner();
  for(var i=1;i<=rounds();i++) dots.appendChild(h('i',{class:i<=step?'on':''}));
  var sc=P?fmt(totalOf(G))+' : '+fmt(totalOf(P)):fmt(totalOf(G));
  return h('div',{class:'strip'}, h('span',null,'Партия ',h('b',{text:G.code})), dots, h('span',null,'Счёт ',h('b',{text:sc})));
}
function countdown(eb,title,text,sec,then){
  cur=null;
  var n=h('div',{class:'count',text:String(sec)}), left=sec;
  show(strip(), h('div',{class:'stack'}, h('span',{class:'eyebrow',text:eb}), h('h2',{text:title}), text?h('p',{class:'muted',text:text}):null),
    h('div',{class:'grow'}), n, h('div',{class:'grow'}));
  (function step(){ later(1000,function(){ left--; if(left<=0) then(); else { n.textContent=String(left); step(); } }); })();
}
/* Общий шаг «оба готовы»: дальше идём, когда кнопку нажали на обоих телефонах */
function gate(st,btn,holder,proceed,extra){
  var done=false;
  function goOn(){ if(done) return; done=true; proceed(); }
  function check(){ var P=partner(); if(alone()||(P&&(P.rd>=st||P.st>st))||(extra&&extra())) goOn(); }
  G.rd=st; publish();
  btn.textContent='Ждём соперника...'; btn.setAttribute('disabled','');
  cur={check:check}; check();
  later(6000,function(){ if(!done) holder.appendChild(h('button',{class:'btn ghost',id:'nowait',onclick:goOn},'Не ждать')); });
}

/* ---------- счёт серии между игроками ---------- */
function series(){ var s=lsGet('duel-series',null); return (s&&typeof s==='object')?{w:numOr(s.w,0),l:numOr(s.l,0),d:numOr(s.d,0)}:{w:0,l:0,d:0}; }
function seriesLine(){
  var s=series();
  if(s.w+s.l+s.d===0) return null;
  return h('div',{class:'series',id:'series'},
    h('span',null,'Серия: победы ',h('b',{text:s.w}),', поражения ',h('b',{text:s.l}),', ничьи ',h('b',{text:s.d})),
    h('button',{class:'linkbtn',id:'series-reset',onclick:function(e){ lsSet('duel-series',{w:0,l:0,d:0}); e.target.parentNode.remove(); }},'Сбросить'));
}

/* ---------- обновления (только в приложении) ----------
   Оболочка сама проверяет GitHub при запуске. Сюда приходит одно из двух:
   {kind:'web',state:'ready'}  новая версия игры уже скачана, осталось на неё перейти;
   {kind:'apk',state:...}      вышла новая версия самого приложения, нужна установка. */
var upd=null, atHome=false;
function updateSlot(){
  var slot=document.getElementById('updslot'), A=window.AndroidLink;
  if(!slot) return;
  if(!upd||upd.kind!=='apk'||!A||!A.installUpdate){ slot.replaceChildren(); return; }
  var text=upd.state==='downloading'?'Скачиваю обновление '+upd.version+'...'
    :upd.state==='ready'?'Обновление скачано. В окне установщика нажмите «Обновить».'
    :upd.state==='error'?'Не получилось скачать обновление. Проверьте интернет и попробуйте ещё раз.'
    :'Вышла новая версия приложения: '+upd.version+'.';
  var btn=upd.state==='downloading'?null:h('button',{class:'btn primary',id:'doupdate',onclick:function(){ A.installUpdate(); }},upd.state==='ready'?'Открыть установщик ещё раз':'Обновить');
  slot.replaceChildren(h('div',{class:'banner',id:'updbanner'}, h('span',{class:'eyebrow',text:'Обновление'}), h('span',{text:text}), btn));
}
function handleUpdate(){
  var A=window.AndroidLink;
  if(!upd||!atHome||G) return;
  if(upd.kind==='web'&&upd.state==='ready'&&A&&A.applyUpdate){ upd=null; toast('Игра обновилась'); A.applyUpdate(); return; }
  updateSlot();
}
window.__nativeUpdate=function(json){ try{ var o=JSON.parse(json); if(o&&typeof o==='object'){ upd={kind:String(o.kind),state:String(o.state),version:String(o.version||'').slice(0,20)}; handleUpdate(); } }catch(e){} };

/* ---------- главный экран ---------- */
function nameInput(){
  var el=h('input',{id:'name',type:'text',maxlength:'12',autocomplete:'off','aria-label':'Ваше имя',placeholder:'Ваше имя (увидит соперник)',value:myName});
  el.addEventListener('input',function(){ myName=el.value.trim().slice(0,12); lsSet('duel-name',myName); });
  return h('div',{class:'namebox'},el);
}
function headBlock(){
  return h('div',{class:'stack'}, h('span',{class:'eyebrow',text:'Игра на двоих, два телефона'}), h('h1',{text:'Дуэль за столиком'}));
}
function resumeButton(){
  var saved=loadSaved();
  if(!saved||saved.st>=ST.FINAL||saved.st<=ST.LOBBY||!saved.pl) return null;
  if(Link.kind==='native') saved.solo=true;
  return h('button',{class:'btn ghost',id:'resume',onclick:function(){ G=saved; keepAwake(); enter(G.st); }},
    'Продолжить партию '+saved.code+' с раунда '+stepOf(saved.st)+(Link.kind==='native'?' без связи':''));
}
function appVersion(){ try{ var A=window.AndroidLink; if(A&&typeof A.version==='function'){ var v=A.version(); if(v) return String(v); } }catch(e){} return APP_V; }
var CREDIT='Вопросы викторины: архив вопросов телеигры «Кто хочет стать миллионером?». Темы «Своей игры»: База вопросов «Что? Где? Когда?» (db.chgk.info), права принадлежат авторам вопросов. Слова проверяются по открытому словарю русских существительных. Контуры стран: Natural Earth.';
function home(){
  stopTimer(); epoch++; cur=null; G=null;
  if(Link.kind==='native') Link.stop(); else Link.clear();
  if(Link.kind==='native') return nativeHome();
  return codeHome(false);
}
/* Приложение: один создаёт игру, второй находит её поблизости */
function nativeHome(){
  show(headBlock(), h('div',{id:'updslot'}),
    h('ol',{class:'how'},
      h('li',null,h('b',{text:'Один создаёт игру, второй находит.'}),' Телефоны должны лежать рядом, интернет не нужен.'),
      h('li',null,h('b',{text:'Играете одновременно.'}),' Викторина, ещё викторина, числа. После каждого вопроса видно, кто что ответил.'),
      h('li',null,h('b',{text:'Тему выбираете по очереди.'}),' Партия занимает минут пять. Раунд слов включает тот, кто создаёт игру.')),
    h('div',{class:'grow'}),
    h('div',{class:'stack'},
      nameInput(),
      h('button',{class:'btn primary',id:'host',onclick:function(){ keepAwake(); nearby('host'); }},'Создать игру'),
      h('button',{class:'btn ghost',id:'join',onclick:function(){ keepAwake(); nearby('join'); }},'Найти игру'),
      wordsToggle(),
      resumeButton(), seriesLine(),
      h('button',{class:'linkbtn',id:'bycode',onclick:function(){ codeHome(true); }},'Играть без связи, по общему коду')),
    h('p',{class:'credit',text:CREDIT+' Версия '+appVersion()+'.'}));
  atHome=true; handleUpdate();
}
function nearby(mode){
  stopTimer(); epoch++; G=null; atHome=false;
  var msg=h('p',{class:'wait',id:'linkmsg'}), list=h('div',{class:'stack',id:'found'}), started=false;
  function begin(){ if(mode==='host') Link.host(myName||'Игрок'); else Link.join(myName||'Игрок'); }
  function check(){
    var s=Link.state();
    list.replaceChildren();
    if(s==='on'){
      if(started) return;
      if(mode==='host'){ started=true; G=newGame(randomCode(),false); G.host=true; enter(ST.LOBBY); return; }
      var ps=Link.peers(), raw=ps.length?ps[ps.length-1]:null;
      if(raw&&raw.g!=null&&numOr(raw.st,-1)===ST.LOBBY){
        started=true; G=newGame(String(raw.g).replace(/\D/g,'').slice(0,4)||randomCode(),false); enter(ST.LOBBY); return;
      }
      msg.textContent='Соединение есть. Ждём начала партии...'; return;
    }
    if(Link.error){
      msg.textContent=Link.error;
      list.appendChild(h('button',{class:'btn primary',id:'retry',onclick:function(){ begin(); }},'Попробовать ещё раз'));
      return;
    }
    if(s==='hosting') msg.textContent='Игра создана. Пусть второй игрок нажмёт «Найти игру». Держите телефоны рядом.';
    else if(s==='searching'){
      msg.textContent='Ищу игру поблизости...';
      var f=Link.found();
      if(f.length>1) f.forEach(function(e,i){ list.appendChild(h('button',{class:'btn ghost',id:'ep'+i,onclick:function(){ Link.connect(e.id); }},'Подключиться: '+e.name)); });
    }
    else if(s==='connecting') msg.textContent='Подключаюсь'+(Link.peerName()?' к игроку '+Link.peerName():'')+'...';
    else msg.textContent='Запускаю связь...';
  }
  show(h('div',{class:'stack'}, h('span',{class:'eyebrow',text:mode==='host'?'Вы создаёте игру':'Вы ищете игру'}), h('h2',{text:'Связь между телефонами'}), msg),
    list, h('div',{class:'grow'}),
    h('button',{class:'btn ghost',id:'tohome',onclick:home},'Назад'));
  cur={check:check}; begin(); check();
}
/* Страница в браузере или игра без связи: оба вводят один код */
function codeHome(forceSolo){
  stopTimer(); epoch++; G=null; atHome=false;
  var input=h('input',{id:'code',type:'text',inputmode:'numeric',maxlength:'4',autocomplete:'off','aria-label':'Код партии',value:randomCode()});
  var msg=h('p',{class:'flash bad'}), net=h('p',{class:'small muted',id:'net'});
  function linked(){ return !forceSolo&&Link.kind==='room'&&Link.state()!=='off'; }
  function paint(){
    net.textContent=forceSolo||Link.kind!=='room'?'Игра без связи: каждый играет на своём телефоне, вопросы совпадают по коду, счёт сравниваете сами.'
      :Link.state()==='on'?'Связь между телефонами есть: вопросы идут одновременно, ответы соперника видны.'
      :Link.state()==='pending'?'Проверяю связь между телефонами...'
      :'Связи между телефонами нет: каждый играет сам, вопросы совпадают по коду.';
  }
  function play(){
    var c=input.value.replace(/\D/g,'');
    if(c.length<1){ msg.textContent='Введите код цифрами'; return; }
    G=newGame(c,!linked());
    keepAwake();
    if(G.solo){ G.pl=makePlan(true); enter(ST.PICK0); } else enter(ST.LOBBY);
  }
  input.addEventListener('keydown',function(e){ if(e.key==='Enter') play(); });
  show(headBlock(),
    h('ol',{class:'how'},
      h('li',null,h('b',{text:'Один код на двоих.'}),' Наберите его на обоих телефонах.'),
      h('li',null,h('b',{text:'Играете одновременно.'}),' Викторина, ещё викторина, числа. Раунд слов можно включить ниже.'),
      h('li',null,h('b',{text:'Темы выбираете одинаковые.'}),' И раунд слов включаете одинаково.')),
    h('div',{class:'grow'}),
    h('div',{class:'stack'},
      nameInput(),
      h('span',{class:'eyebrow',text:'Код партии'}),
      h('div',{class:'codebox'}, input, h('button',{class:'btn ghost',id:'reroll',onclick:function(){ input.value=randomCode(); msg.textContent=''; }},'Другой')),
      msg,
      h('button',{class:'btn primary',id:'play',onclick:play},'Играть'),
      wordsToggle(),
      Link.kind==='native'?h('button',{class:'btn ghost',id:'tohome',onclick:home},'Назад'):resumeButton(),
      Link.kind==='native'?null:seriesLine(), net),
    h('p',{class:'credit',text:CREDIT}));
  cur={check:paint}; paint();
}

/* ---------- ожидание второго игрока и раздача плана партии ---------- */
function lobby(){
  var msg=h('p',{class:'wait',id:'lobbymsg'}), moved=false;
  function check(){
    if(moved) return;
    var s=Link.state();
    if(Link.kind==='room'&&s==='pending'){ msg.textContent='Подключаюсь к связи между телефонами...'; return; }
    if(alone()){ msg.textContent='Связи между телефонами нет. Можно играть без связи: вопросы совпадут по коду, счёт сравните сами.'; return; }
    var P=partner();
    if(!P){ msg.textContent=Link.kind==='native'?'Соединение есть. Начинаем партию...':'Ждём второго игрока. Пусть введёт код '+G.code+' и нажмёт «Играть».'; return; }
    if(P.v!==APP_V){ msg.textContent='У соперника другая версия игры. Откройте игру на обоих телефонах с интернетом: она обновится сама.'; return; }
    if(P.rn===G.rn){ G.rn=1+Math.floor(Math.random()*1e9); publish(); return; }
    var gid=Math.max(G.rn,P.rn), fresh=G.gid!==gid;
    G.gid=gid;
    G.words=G.host?G.fw:P.ho?P.fw:(G.fw&&P.fw);
    if(G.rn>P.rn){
      if(!G.pl){ G.pl=makePlan(false); markPlan(G.pl); }
      moved=true; enter(ST.PICK0);
    }
    else if(validPlan(P.pl)){
      G.pl={w:P.pl.w,n:P.pl.n.slice()}; markPlan(G.pl);
      moved=true; enter(ST.PICK0);
    }
    else { msg.textContent='Соперник на месте. Начинаем...'; if(fresh) publish(); }
  }
  show(strip(),
    h('div',{class:'stack'}, h('span',{class:'eyebrow',text:'Партия'}), h('div',{class:'total',text:G.code}), msg),
    h('div',{class:'grow'}),
    h('div',{class:'stack'},
      h('button',{class:'btn ghost',id:'solo',onclick:function(){ G.solo=true; Link.clear(); G.pl=makePlan(true); enter(ST.PICK0); }},'Играть без связи'),
      h('button',{class:'btn ghost',id:'tohome',onclick:home},'В меню')));
  cur={check:check}; check();
}

/* ---------- раунды 1 и 3: викторина ---------- */
function shape(d){
  var NS='http://www.w3.org/2000/svg', el=document.createElementNS(NS,'svg'), p=document.createElementNS(NS,'path');
  el.setAttribute('viewBox','0 0 320 320'); el.setAttribute('class','shape'); el.setAttribute('role','img'); el.setAttribute('aria-label','Контур страны');
  p.setAttribute('d',d); el.appendChild(p); return el;
}
function mediaEl(m){
  if(m.k==='shape') return shape(m.v);
  /* флаг показываем картинкой: так разметка из набора флагов не может ничего выполнить на странице */
  return h('img',{class:'flag',alt:'Флаг страны',src:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(m.v)});
}
function pickTopic(k){
  var started=false, asPicker=false, roundNo=k?stepOf(ST.PICK1):1;
  function adopt(){
    if(G.tp[k]&&G.rq[k]) return true;
    var P=partner();
    if(P&&P.tp[k]&&topicNames().indexOf(P.tp[k])>=0&&!(k&&P.tp[k]===G.tp[0])&&validRq(P.tp[k],P.rq[k])){
      G.tp[k]=P.tp[k]; G.rq[k]=JSON.parse(JSON.stringify(P.rq[k])); markRq(G.tp[k],G.rq[k]);
      return true;
    }
    return false;
  }
  function iPick(){
    if(alone()) return true;
    var P=partner(); if(!P) return false;
    return k===0?(G.rn>P.rn):(G.rn<P.rn);
  }
  function start(){
    if(started) return; started=true;
    publish();
    if(G.tp[k]===SI) countdown('Раунд '+roundNo+' из '+rounds(),'Своя игра: '+DATA.si[G.rq[k][0]].n,QUIZ_N+' вопросов от простого к сложному, по '+TYPED_SEC+' секунд. Ответ печатаете сами: регистр и мелкие опечатки не важны. Верный по сути ответ соперника можно засчитать.',5,function(){ enter(k?ST.Q1:ST.Q0); });
    else countdown('Раунд '+roundNo+' из '+rounds(),'Тема: '+G.tp[k],QUIZ_N+' вопросов, по '+QUIZ_SEC+' секунд на каждый. Верный ответ даёт 100 очков, за скорость до 50 сверху.',3,function(){ enter(k?ST.Q1:ST.Q0); });
  }
  function head(){ return h('div',{class:'stack'}, h('span',{class:'eyebrow',text:'Раунд '+roundNo+' из '+rounds()}), h('h2',{text:k?'Викторина, вторая тема':'Викторина'})); }
  function drawPicker(){
    asPicker=true;
    show(strip(), head(),
      h('p',null,h('b',{text:G.solo?'Договоритесь о теме и нажмите её оба.':'Тему выбираете вы.'})),
      h('div',{class:'tgrid'}, topicNames().map(function(name,i){
        var b=h('button',{class:'opt',id:'topic'+i,onclick:function(){
          if(started) return;
          G.tp[k]=name; G.rq[k]=chooseQuiz(name,k,G.solo); markRq(name,G.rq[k]);
          keepAwake(); start();
        }},name);
        if(k&&name===G.tp[0]) b.setAttribute('disabled','');
        return b;
      })),
      h('div',{class:'grow'}));
  }
  function drawWait(){
    var P=partner();
    show(strip(), head(),
      h('p',{class:'wait',id:'pickwait',text:'Тему выбирает '+(P&&P.nm?P.nm:'соперник')+'...'}),
      h('div',{class:'grow'}));
    later(7000,function(){ if(!started&&!asPicker&&!partner()) drawPicker(); });
  }
  if(adopt()) return start();
  if(iPick()) drawPicker(); else drawWait();
  cur={check:function(){ if(started) return; if(!asPicker&&adopt()) start(); else if(!asPicker&&iPick()) drawPicker(); }};
}
function normAns(x){ return String(x).toLowerCase().replace(/ё/g,'е').replace(/[^a-zа-я0-9 ]/g,' ').replace(/\s+/g,' ').trim(); }
function lev(a,b){
  var m=a.length,n=b.length,i,j,prev=[],curRow;
  for(j=0;j<=n;j++) prev[j]=j;
  for(i=1;i<=m;i++){ curRow=[i]; for(j=1;j<=n;j++) curRow[j]=Math.min(prev[j]+1,curRow[j-1]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1)); prev=curRow; }
  return prev[n];
}
/* Мягкая проверка: регистр и знаки не важны, прощается одна-две опечатки и другой падеж, фамилии хватает без имени */
function answerOk(given,right){
  var g=normAns(given), r=normAns(right);
  if(!g) return false;
  if(g===r) return true;
  function tol(w){ return w.length<=3?0:w.length<=8?1:2; }
  if(lev(g,r)<=tol(r)) return true;
  var rw=r.split(' '), last=rw[rw.length-1];
  return rw.length>1&&last.length>=4&&lev(g,last)<=tol(last);
}
function grantButton(k,i,id){
  var b=h('button',{class:'linkbtn',id:id,onclick:function(){ G.gr[k][i]=true; publish(); b.textContent='Засчитано'; b.setAttribute('disabled',''); }},'Засчитать ответ соперника');
  return b;
}
function selfGrantButton(k,i,id,after){
  return h('button',{class:'linkbtn',id:id,onclick:function(){ G.qp[k][i]=100; publish(); after(); }},'Мой ответ верный, засчитать');
}
function typedQ(k,i){
  var st=(k?ST.Q1:ST.Q0)+i, theme=DATA.si[G.rq[k][0]], qs=quizSet(k), q=qs[i];
  var row=timeRow(), flash=h('p',{class:'flash'}), area=h('div',{class:'stack'}), revealed=false, left=null;
  var input=h('input',{id:'typed',type:'text',maxlength:'40',autocomplete:'off',autocapitalize:'off',autocorrect:'off',spellcheck:'false',enterkeyhint:'done','aria-label':'Ваш ответ',placeholder:'Ваш ответ'});
  function answer(timeout){
    if(G.qa[k].length>i) return;
    var l=left?left():0, text=input.value.trim().slice(0,40), ok=answerOk(text,q[8]); stopTimer();
    G.ta[k][i]=text; G.qa[k][i]=ok?1:(text?0:-1); G.qp[k][i]=ok?100+Math.round(50*l/TYPED_SEC):0;
    try{ input.blur(); }catch(e){}
    publish(); afterAnswer(l);
  }
  function afterAnswer(l){
    cur={check:check}; check();
    if(!revealed){
      setKids(area,h('p',{class:'wait',text:(G.ta[k][i]?'Ответ принят. ':'Время вышло. ')+'Ждём соперника...'}));
      later((partner()?l*1000:0)+GRACE_MS,reveal);
    }
  }
  function check(){ var P=partner(); if(alone()||(P&&(P.qa[k].length>i||P.st>st))) reveal(); }
  function reveal(){
    if(revealed) return; revealed=true;
    var P=partner(); lost(P);
    buzz(G.qp[k][i]?40:[60,70,60]);
    function draw(){
      var P=partner(), mine=G.ta[k][i], has=!!(P&&P.qa[k].length>i), theirs=has?P.ta[k][i]:'', pp=has?(P.qp[k][i]||0):0, p=G.qp[k][i];
      setKids(area,
        h('div',{class:'reveal'},
          h('div',{class:'wide'},h('div',{class:'k',text:'Правильно'}),h('div',{class:'n',text:q[8]})),
          h('div',null,h('div',{class:'k',text:'Я'}),h('div',{class:'n small-n',text:mine||'нет ответа'}),h('div',{class:'small '+(p>0?'goodt':'badt'),text:p>0?'+'+p:'мимо'})),
          P?h('div',null,h('div',{class:'k',text:pname(P)}),h('div',{class:'n small-n',text:has?(theirs||'нет ответа'):'нет ответа'}),h('div',{class:'small '+(pp>0?'goodt':'badt'),text:pp>0?'+'+pp:'мимо'})):null),
        (P&&has&&theirs&&!pp&&!G.gr[k][i])?grantButton(k,i,'grant'):null,
        (!P&&mine&&!p)?selfGrantButton(k,i,'selfgrant',draw):null);
    }
    draw();
    cur={redraw:draw,check:draw};
    later(TYPED_REVEAL_MS,function(){ enter(i+1<qs.length?st+1:(k?ST.SUM1:ST.SUM0)); });
  }
  input.addEventListener('keydown',function(e){ if(e.key==='Enter'){ e.preventDefault(); answer(); } });
  area.appendChild(h('div',{class:'namebox'},input));
  area.appendChild(h('button',{class:'btn primary',id:'typedok',onclick:function(){ answer(); }},'Ответить'));
  show(strip(),
    h('div',{class:'stack'}, h('span',{class:'eyebrow',text:theme.n+', вопрос '+(i+1)+' из '+qs.length}), row),
    h('p',{class:'qtext short',text:q[0]}), area, flash, h('div',{class:'grow'}));
  if(G.qa[k].length>i){ row.update(0,0); afterAnswer(0); }
  else left=startTimer(TYPED_SEC,stageLeft(TYPED_SEC),row.update,function(){ answer(true); });
}
function quizQ(k,i){
  if(G.tp[k]===SI) return typedQ(k,i);
  var st=(k?ST.Q1:ST.Q0)+i, name=G.tp[k], qs=quizSet(k), q=qs[i];
  var row=timeRow(), flash=h('p',{class:'flash'}), flash2=h('p',{class:'flash muted'}), box=h('div',{class:'opts'});
  var revealed=false, left=null;
  function answer(c){
    if(G.qa[k].length>i) return;
    var l=left?left():0; stopTimer();
    G.qa[k][i]=c; G.qp[k][i]=(c===q[5])?100+Math.round(50*l/QUIZ_SEC):0;
    publish(); afterAnswer(l);
  }
  function afterAnswer(l){
    var c=G.qa[k][i];
    box.classList.add('done');
    if(c>=0) box.children[c].classList.add('picked');
    cur={check:check}; check();
    if(!revealed){
      flash.className='flash muted'; flash.textContent=(c<0?'Время вышло. ':'Ответ принят. ')+'Ждём соперника...';
      later((partner()?l*1000:0)+GRACE_MS,reveal);
    }
  }
  function check(){ var P=partner(); if(alone()||(P&&(P.qa[k].length>i||P.st>st))) reveal(); }
  function reveal(){
    if(revealed) return; revealed=true; cur=null;
    var c=G.qa[k][i], p=G.qp[k][i], P=partner(), pc=(P&&P.qa[k].length>i)?P.qa[k][i]:null;
    lost(P);
    for(var j=0;j<4;j++) box.children[j].classList.remove('picked');
    box.children[q[5]].classList.add('right');
    if(c>=0&&c!==q[5]) box.children[c].classList.add('wrong');
    if(P){
      if(c>=0) box.children[c].lastChild.appendChild(h('span',{class:'tag',text:'Я'}));
      if(pc!==null&&pc>=0&&pc<4) box.children[pc].lastChild.appendChild(h('span',{class:'tag',text:pname(P)}));
    }
    flash.className='flash '+(c===q[5]?'good':'bad');
    flash.textContent=c===q[5]?'Верно, +'+p:(c<0?'Время вышло':'Мимо');
    buzz(c===q[5]?40:[60,70,60]);
    if(P) flash2.textContent=pname(P)+': '+(pc===null?'нет ответа':pc===q[5]?'верно, +'+(P.qp[k][i]||0):pc<0?'не успел ответить':'мимо');
    later(REVEAL_MS,function(){ enter(i+1<qs.length?st+1:(k?ST.SUM1:ST.SUM0)); });
  }
  for(var j=0;j<4;j++) (function(j){
    box.appendChild(h('button',{class:'opt',id:'opt'+j,onclick:function(){answer(j);}}, h('span',{text:q[1+j]}), h('span',{class:'tags'})));
  })(j);
  show(strip(),
    h('div',{class:'stack'}, h('span',{class:'eyebrow',text:name+', вопрос '+(i+1)+' из '+qs.length}), row),
    h('p',{class:'qtext'+(q[7]?' short':''),text:q[0]}), q[7]?mediaEl(q[7]):null, box, flash, flash2, h('div',{class:'grow'}));
  if(G.qa[k].length>i){ row.update(0,0); afterAnswer(0); }
  else left=startTimer(QUIZ_SEC,stageLeft(QUIZ_SEC),row.update,function(){answer(-1);});
}
function vsBox(P,mine,theirs,subMine,subTheirs){
  if(!P) return h('div',{class:'banner'}, h('span',{class:'eyebrow',text:'Ваш результат'}), h('span',{class:'pts',text:fmt(mine)}), subMine?h('span',{class:'small muted',text:subMine}):null);
  return h('div',{class:'vs'},
    h('div',{class:mine>=theirs?'lead':''}, h('div',{class:'who',text:'Я'}), h('div',{class:'n',text:fmt(mine)}), subMine?h('div',{class:'small muted',text:subMine}):null),
    h('div',{class:theirs>=mine?'lead':''}, h('div',{class:'who',text:pname(P)}), h('div',{class:'n',text:fmt(theirs)}), subTheirs?h('div',{class:'small muted',text:subTheirs}):null));
}
function sumQuiz(k){
  var st=k?ST.SUM1:ST.SUM0, name=G.tp[k], qs=quizSet(k), P=partner(), typed=name===SI, theme=typed?DATA.si[G.rq[k][0]]:null;
  function rightCount(a,pts){ var n=0; for(var i=0;i<qs.length;i++) if(typed?(pts[i]>0):(a[i]===qs[i][5])) n++; return n; }
  var sheet=h('div',{id:'sheet'});
  function typedRows(){
    var P=partner();
    return qs.map(function(q,i){
      var mine=G.ta[k][i], has=!!(P&&P.qa[k].length>i), theirs=has?P.ta[k][i]:'', pp=has?(P.qp[k][i]||0):0;
      return h('div',{class:'srow'},
        h('div',{class:'q',text:(i+1)+'. '+q[0]}),
        h('div',{class:'a',text:'Ответ: '+q[8]}),
        h('div',{class:'pills'},
          h('span',{class:'pill '+(G.qp[k][i]>0?'good':'bad'),text:'Я: '+(mine||'нет ответа')}),
          P?h('span',{class:'pill '+(pp>0?'good':'bad'),text:pname(P)+': '+(theirs||'нет ответа')}):null),
        (P&&has&&theirs&&!pp&&!G.gr[k][i])?grantButton(k,i,'grant'+i):null,
        (!P&&mine&&!G.qp[k][i])?selfGrantButton(k,i,'selfgrant'+i,redraw):null);
    });
  }
  var rows=typed?typedRows():qs.map(function(q,i){
    var c=G.qa[k][i], pc=(P&&P.qa[k].length>i)?P.qa[k][i]:null;
    function pill(who,ch){ return h('span',{class:'pill '+(ch===q[5]?'good':'bad'),text:who+': '+(ch===null||ch===undefined||ch<0?'нет ответа':q[1+ch])}); }
    return h('div',{class:'srow'},
      h('div',{class:'q',text:(i+1)+'. '+(q[7]?q[7].label:q[0])}),
      h('div',{class:'a',text:'Ответ: '+q[1+q[5]]}),
      h('div',{class:'pills'}, pill('Я',c), P?pill(pname(P),pc):null));
  });
  var holder=h('div',{class:'stack dock'});
  var btn=h('button',{class:'btn primary',id:'next',onclick:function(){
    gate(st,btn,holder,function(){
      if(k) countdown('Раунд '+rounds()+' из '+rounds(),'Кто ближе',NUM_N+' вопросов с ответом-числом, по '+NUM_SEC+' секунд. Чем ближе к правильному, тем больше очков: до 100, за точное попадание 150.',4,function(){ enter(ST.N); });
      else if(!G.words) enter(ST.PICK1);
      else countdown('Раунд 2 из '+rounds(),'Слова из слова','Собирайте существительные из букв длинного слова, '+WORD_SEC+' секунд. Чем длиннее слово, тем больше очков. Слово, которое нашли только вы, стоит в полтора раза дороже.',5,function(){ enter(ST.WORDS); });
    });
  }},k?'Дальше: кто ближе':(G.words?'Дальше: слова':'Дальше: вторая тема'));
  holder.appendChild(btn);
  var top=h('div',{id:'sumtop'});
  function redraw(){
    var P=partner();
    top.replaceChildren(vsBox(P,sum(G.qp[k]),P?sum(P.qp[k]):0,'верно '+rightCount(G.qa[k],G.qp[k])+' из '+qs.length,P?'верно '+rightCount(P.qa[k],P.qp[k])+' из '+qs.length:''));
    if(typed) sheet.replaceChildren.apply(sheet,typedRows());
  }
  add(sheet,rows);
  show(strip(),
    h('div',{class:'stack'}, h('span',{class:'eyebrow',text:'Итог раунда '+(k?stepOf(ST.PICK1):1)}), h('h2',{text:typed?'Своя игра: '+theme.n:name}),
      typed?h('p',{class:'small muted',text:'Тема из турнира «'+theme.s+'»'+(theme.a?', автор: '+theme.a:'')+'. База вопросов «Что? Где? Когда?».'}):null),
    top, sheet, h('div',{class:'grow'}), holder);
  redraw();
  /* счёт на листе обновляется, когда соперник досчитал или засчитал ответ */
  if(typed&&!cur) cur={check:redraw,redraw:redraw};
}

/* ---------- раунд 2: слова ---------- */
function wordPts(w){ return WORD_PTS[w.length]||220; }
function bonusOf(list,other){ var b=0; list.forEach(function(w){ if(other.indexOf(w)<0) b+=Math.round(wordPts(w)*UNIQUE_BONUS); }); return b; }
function playWords(){
  var item=wordItem(), base=item.base, valid=new Set(item.subs.split(' '));
  var resumed=!!(G.dl&&G.dl.st===ST.WORDS);
  var chosen=[], found=resumed?G.w.l.slice():[], score=resumed?G.w.s:0, ended=false, moved=false;
  var row=timeRow(), flash=h('p',{class:'flash'}), entry=h('div',{class:'entry empty',text:'Нажимайте на буквы'});
  var tiles=h('div',{class:'tiles'}), chips=h('div',{class:'chips'}), rival=h('p',{class:'small muted',id:'rival'});
  var tileEls=base.split('').map(function(ch,idx){
    var b=h('button',{class:'tile',id:'tile'+idx,'aria-label':ch,onclick:function(){ if(ended) return; chosen.push(idx); paint(); }},ch);
    tiles.appendChild(b); return b;
  });
  function chip(w){ chips.prepend(h('span',{class:'chip'},w,h('b',{text:'+'+wordPts(w)}))); }
  function word(){ return chosen.map(function(i){return base[i];}).join(''); }
  function paint(){
    tileEls.forEach(function(b,i){ b.classList.toggle('used',chosen.indexOf(i)>=0); });
    var w=word();
    entry.textContent=w||'Нажимайте на буквы'; entry.className='entry'+(w?'':' empty');
  }
  function say(t,ok){ flash.textContent=t; flash.className='flash '+(ok?'good':'bad'); }
  function submit(){
    if(ended) return;
    var w=word();
    if(w.length<3){ say('Нужно хотя бы 3 буквы'); return; }
    if(found.indexOf(w)>=0) say('Уже было');
    else if(!valid.has(w)) say(w===base?'Само слово не считается':'Такого слова нет в словаре');
    else {
      var p=wordPts(w); found.push(w); score+=p; say('Есть, +'+p,true); chip(w); buzz(30);
      G.w.n=found.length; G.w.s=score; G.w.l=found.slice(); publish();
    }
    chosen=[]; paint();
  }
  function goSum(){ if(moved) return; moved=true; enter(ST.SUMW); }
  function check(){
    var P=partner();
    if(P) rival.textContent=pname(P)+': слов '+P.w.n+', очков '+fmt(P.w.s);
    if(ended&&(alone()||(P&&(P.w.done||P.st>ST.WORDS)))) goSum();
  }
  function end(){
    if(ended) return; ended=true;
    G.w.n=found.length; G.w.s=score; G.w.l=found.slice(); G.w.done=true; publish();
    flash.textContent='Время вышло. Ждём соперника...'; flash.className='flash muted';
    check(); later(GRACE_MS,goSum);
  }
  show(strip(), row, tiles, entry,
    h('div',{class:'row3'},
      h('button',{class:'btn ghost',id:'back',onclick:function(){ chosen.pop(); paint(); }},'Стереть'),
      h('button',{class:'btn ghost',id:'clear',onclick:function(){ chosen=[]; paint(); }},'Сброс'),
      h('button',{class:'btn primary',id:'ok',onclick:submit},'Готово')),
    flash, rival, chips, h('div',{class:'grow'}));
  found.forEach(chip);
  cur={check:check};
  if(G.w.done){ ended=true; row.update(0,0); check(); later(GRACE_MS,goSum); }
  else { startTimer(WORD_SEC,stageLeft(WORD_SEC),row.update,end); check(); }
}
function sumWords(){
  var item=wordItem(), valid=item.subs.split(' ');
  var holder=h('div',{class:'stack dock'});
  var body=h('div',{class:'stack',id:'wsum'}), settled=false;
  var btn=h('button',{class:'btn primary',id:'next',onclick:function(){
    gate(ST.SUMW,btn,holder,function(){ enter(ST.PICK1); });
    /* пока ждём соперника, его список слов ещё может прийти: бонус досчитываем */
    var waitCheck=cur&&cur.check;
    if(waitCheck) cur={check:function(){ if(!settled) draw(); waitCheck(); }};
  }},'Дальше: вторая тема');
  holder.appendChild(btn);
  function block(title,list,bonus){
    if(!list.length) return null;
    return h('div',{class:'stack'}, h('span',{class:'eyebrow',text:title+' ('+list.length+')'}),
      h('div',{class:'chips'},list.map(function(w){ return h('span',{class:'chip'},w,bonus?h('b',{text:'+'+Math.round(wordPts(w)*UNIQUE_BONUS)}):null); })));
  }
  function draw(){
    var P=partner(), has=!!(P&&P.w.done);
    var mine=G.w.l, theirs=has?P.w.l.filter(function(w){ return valid.indexOf(w)>=0; }):[];
    /* Бонус за слова, которых нет у соперника, считаем только когда его список точно пришёл */
    if(has&&!settled){ settled=true; G.w.b=bonusOf(mine,theirs); publish(); }
    var pb=has?bonusOf(theirs,mine):0;
    var both=mine.filter(function(w){ return theirs.indexOf(w)>=0; });
    var onlyMe=mine.filter(function(w){ return theirs.indexOf(w)<0; });
    var onlyP=theirs.filter(function(w){ return mine.indexOf(w)<0; });
    var missed=valid.filter(function(w){ return mine.indexOf(w)<0&&theirs.indexOf(w)<0; }).sort(function(a,b){ return b.length-a.length||a.localeCompare(b,'ru'); }).slice(0,6);
    body.replaceChildren.apply(body,[
      vsBox(has?P:null,G.w.s+G.w.b,has?P.w.s+pb:0,'слов: '+mine.length+(G.w.b?', бонус +'+G.w.b:''),has?'слов: '+theirs.length+(pb?', бонус +'+pb:''):''),
      has?block('Нашли оба',both,false):null,
      block(has?'Только я, с бонусом':'Мои слова',onlyMe,has),
      has?block('Только '+pname(P)+', с бонусом',onlyP,true):null,
      block('Самые длинные из ненайденных',missed,false)].filter(Boolean));
  }
  show(strip(),
    h('div',{class:'stack'}, h('span',{class:'eyebrow',text:'Итог раунда 2'}), h('h2',{text:'Слова из «'+item.base+'»'})),
    body, h('div',{class:'grow'}), holder);
  draw();
  cur={check:function(){ if(!settled) draw(); }};
}

/* ---------- раунд 4: числа ---------- */
function numPts(q,g){
  if(g==null||!isFinite(g)) return 0;
  var a=q[1];
  if(g===a) return 150;
  if(q[2]==='y') return Math.round(100*Math.max(0,1-Math.abs(g-a)/q[3]));
  if(g<=0) return 0;
  if(Math.abs(g-a)/a<0.0002) return 150;
  return Math.round(100*Math.max(0,1-Math.abs(Math.log(g/a))/Math.LN2));
}
function numQ(i){
  var st=ST.N+i, qs=numSet(), q=qs[i], val='', revealed=false, left=null;
  var isYear=q[2]==='y', unit=isYear?'год':q[3];
  function f(x){ return x===null||x===undefined?'нет':(isYear?String(x):fmt(x)); }
  var row=timeRow(), v=h('span',{class:'v',text:'?'}), disp=h('div',{class:'numshow'},v,h('span',{class:'u',text:unit}));
  var pad=h('div',{class:'pad'}), area=h('div',{class:'stack'},pad);
  function paint(){ v.textContent=val===''?'?':(isYear?val:fmt(val)); }
  function press(d){ if(val.length<7){ val=(val==='0'?'':val)+d; paint(); } }
  '123456789'.split('').forEach(function(d){ pad.appendChild(h('button',{id:'k'+d,onclick:function(){press(d);}},d)); });
  pad.appendChild(h('button',{id:'kdel','aria-label':'Стереть',onclick:function(){ val=val.slice(0,-1); paint(); }},'\u2190'));
  pad.appendChild(h('button',{id:'k0',onclick:function(){press('0');}},'0'));
  pad.appendChild(h('button',{class:'ok',id:'kok',onclick:function(){ if(val!=='') submit(); }},'Ответить'));
  function submit(){
    if(G.na.length>i) return;
    var l=left?left():0; stopTimer();
    var g=val===''?null:parseInt(val,10);
    G.na[i]=g; G.np[i]=numPts(q,g); publish(); afterAnswer(l);
  }
  function afterAnswer(l){
    cur={check:check}; check();
    if(!revealed){
      setKids(area,h('p',{class:'wait',text:(G.na[i]===null?'Время вышло. ':'Ответ принят. ')+'Ждём соперника...'}));
      v.textContent=G.na[i]===null?'?':f(G.na[i]);
      later((partner()?l*1000:0)+GRACE_MS,reveal);
    }
  }
  function check(){ var P=partner(); if(alone()||(P&&(P.na.length>i||P.st>st))) reveal(); }
  function reveal(){
    if(revealed) return; revealed=true; cur=null;
    var g=G.na[i], p=G.np[i], P=partner(), has=!!(P&&P.na.length>i), pg=has?P.na[i]:null, pp=has?(P.np[i]||0):0;
    lost(P);
    buzz(p>=100?40:p>0?25:[60,70,60]);
    var closer=null;
    if(has){
      var dm=g===null?Infinity:Math.abs(g-q[1]), dp=pg===null?Infinity:Math.abs(pg-q[1]);
      closer=dm===dp?'Одинаково близко':(dm<dp?'Ближе вы':'Ближе '+pname(P));
    }
    v.textContent=f(g)==='нет'?'?':f(g);
    setKids(area,
      h('div',{class:'reveal'},
        h('div',{class:'wide'},h('div',{class:'k',text:'Правильно'}),h('div',{class:'n',text:f(q[1])})),
        h('div',null,h('div',{class:'k',text:'Я'}),h('div',{class:'n',text:f(g)}),h('div',{class:'small '+(p>0?'goodt':'badt'),text:p===150?'точно, +150':'+'+p})),
        P?h('div',null,h('div',{class:'k',text:pname(P)}),h('div',{class:'n',text:has?f(pg):'нет'}),h('div',{class:'small '+(pp>0?'goodt':'badt'),text:pp===150?'точно, +150':'+'+pp})):null),
      closer?h('p',{class:'flash',text:closer}):null);
    later(NUM_REVEAL_MS,function(){ enter(i+1<qs.length?st+1:ST.FINAL); });
  }
  show(strip(),
    h('div',{class:'stack'}, h('span',{class:'eyebrow',text:'Кто ближе, вопрос '+(i+1)+' из '+qs.length}), row),
    h('p',{class:'qtext',text:q[0]}), disp, area, h('div',{class:'grow'}));
  if(G.na.length>i){ row.update(0,0); afterAnswer(0); }
  else left=startTimer(NUM_SEC,stageLeft(NUM_SEC),row.update,submit);
}

/* ---------- итог ---------- */
function finalScreen(){
  var P=partner(), nc=nextCode(G.code), mine=totalOf(G), theirs=P?totalOf(P):0, ms=scoresOf(G), ps=P?scoresOf(P):null;
  var head=!P?'Итог партии':mine===theirs?'Ничья':mine>theirs?'Вы выиграли':'Победа: '+pname(P);
  if(P&&!G.counted){
    var s=series();
    if(mine>theirs) s.w++; else if(mine<theirs) s.l++; else s.d++;
    lsSet('duel-series',s); G.counted=true; save();
  }
  var names=[(G.tp[0]===SI?'Своя игра':'Викторина: '+(G.tp[0]||'')),'Слова',(G.tp[1]===SI?'Своя игра':'Викторина: '+(G.tp[1]||'')),'Кто ближе'];
  var table=h('table',{class:'sum'});
  if(P) table.appendChild(h('tr',null,h('th',null,''),h('th',{text:'Я'}),h('th',{text:pname(P)})));
  names.forEach(function(n,i){ if(i===1&&!G.words) return; table.appendChild(h('tr',null,h('td',{text:n}),h('td',{text:fmt(ms[i])}),P?h('td',{text:fmt(ps[i])}):null)); });
  var sr=series(), holder=h('div',{class:'stack'});
  var btn=h('button',{class:'btn primary',id:'rematch',onclick:function(){
    gate(ST.FINAL,btn,holder,function(){
      var solo=G.solo||alone(), prev=G; G=newGame(nc,solo);
      /* реванш идёт в том же формате и с тем же хозяином партии */
      G.host=prev.host; G.fw=prev.fw; G.words=prev.words;
      if(solo){ G.pl=makePlan(true); enter(ST.PICK0); } else enter(ST.LOBBY);
    },function(){ return peerInGame(nc); });
  }},'Реванш'+(G.solo||!P?', код '+nc:''));
  holder.appendChild(btn);
  holder.appendChild(h('button',{class:'btn ghost',id:'tohome',onclick:function(){ try{ localStorage.removeItem('duel-state-5'); }catch(e){} home(); }},'В меню'));
  show(
    h('div',{class:'stack'}, h('span',{class:'eyebrow',text:'Партия '+G.code}), h('h1',{id:'verdict',text:head})),
    P?vsBox(P,mine,theirs):h('div',{class:'total',id:'total',text:fmt(mine)}),
    P?h('p',{class:'muted',id:'seriesnow',text:'Счёт серии: '+sr.w+' : '+sr.l+(sr.d?', ничьих '+sr.d:'')}):h('p',{class:'muted',text:'Сравните счёт. У кого больше, тот и выиграл.'}),
    table, h('div',{class:'grow'}), holder);
}

/* ---------- кнопка «назад» в приложении ---------- */
var backAt=0;
window.__back=function(){
  if(!G&&!cur) return false;
  var onHome=!G&&document.getElementById('host');
  if(onHome) return false;
  if(Date.now()-backAt<2500){ backAt=0; home(); return true; }
  backAt=Date.now(); toast('Нажмите «назад» ещё раз, чтобы выйти в меню');
  return true;
};

/* ---------- запуск ---------- */
function boot(hot){
  fetch('data.json').then(function(r){ if(!r.ok) throw new Error(r.status); return r.json(); }).then(function(d){
    DATA=d;
    if(valid(hot)&&hot.pl&&hot.st>ST.LOBBY&&hot.st<ST.FINAL){ G=hot; enter(G.st); }
    else home();
    /* сообщаем оболочке, что эта версия игры запустилась: иначе она откатит скачанное обновление */
    try{ if(window.AndroidLink&&window.AndroidLink.bootOk) window.AndroidLink.bootOk(); }catch(e){}
  }).catch(function(){
    show(h('h2',{text:'Вопросы не загрузились'}), h('p',{class:'muted',text:'Попробуйте ещё раз.'}),
      h('button',{class:'btn primary',id:'retry',onclick:function(){ show(h('p',{class:'muted',text:'Загружаю вопросы...'})); boot(hot); }},'Повторить'));
  });
}
var hotApi=window.claude&&window.claude.hot;
if(hotApi&&hotApi.snapshot){ try{ hotApi.snapshot(function(){ return G; }); }catch(e){} }
if(hotApi&&hotApi.ready) hotApi.ready(boot); else boot((hotApi&&hotApi.data)||null);
})();
