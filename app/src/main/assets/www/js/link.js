/* Связь между двумя телефонами.
 *
 * Игра не знает, как именно телефоны общаются. Она видит только window.DuelLink:
 *   kind                 'native' (приложение, хост рядом) | 'room' (страница в Claude) | 'none'
 *   state()              'off' | 'pending' | 'idle' | 'hosting' | 'searching' | 'connecting' | 'on'
 *   publish(obj)         отправить своё состояние целиком (всегда абсолютное, не дельта)
 *   peers()              сырые состояния других игроков (непроверенные данные)
 *   clear()              убрать своё состояние
 *   onChange             функция, которую связь вызывает при любом изменении
 * Только для 'native':
 *   host(name), join(name), connect(id), stop(), found(), peerName(), error
 *
 * Протокол один для всех видов связи: каждый игрок публикует своё состояние целиком,
 * а игра на обоих телефонах сверяет два состояния. Сервера и «главного» нет.
 */
(function(){
'use strict';
var L={kind:'none',error:'',onChange:null};
function fire(){ if(typeof L.onChange==='function'){ try{ L.onChange(); }catch(e){ if(window.console) console.error(e); } } }

var A=window.AndroidLink;
if(A&&typeof A.start==='function'){
  /* Приложение: телефоны находят друг друга поблизости, один создаёт игру, второй подключается */
  var state='idle', mine=null, last=null, found=[], peerName='';
  L.kind='native';
  L.state=function(){ return state; };
  L.peers=function(){ return last?[last]:[]; };
  L.found=function(){ return found.slice(); };
  L.peerName=function(){ return peerName; };
  L.publish=function(obj){ mine=obj; if(state==='on'){ try{ A.send(JSON.stringify(obj)); }catch(e){} } };
  L.clear=function(){ mine=null; };
  L.host=function(name){ L.error=''; found=[]; last=null; state='pending'; A.start('host',String(name||'Игрок')); fire(); };
  L.join=function(name){ L.error=''; found=[]; last=null; state='pending'; A.start('join',String(name||'Игрок')); fire(); };
  L.connect=function(id){ state='connecting'; A.connect(String(id)); fire(); };
  L.stop=function(){ mine=null; last=null; found=[]; peerName=''; L.error=''; state='idle'; try{ A.stop(); }catch(e){} };
  window.__nativeLink=function(evt,json){
    var d={};
    try{ d=json?JSON.parse(json):{}; }catch(e){}
    if(evt==='hosting') state='hosting';
    else if(evt==='discovering') state='searching';
    else if(evt==='found'){
      found=Array.isArray(d.list)?d.list.filter(function(x){ return x&&typeof x.id==='string'; }).map(function(x){ return {id:x.id,name:String(x.name||'Игра').slice(0,24)}; }):[];
      if(state==='searching'&&found.length===1){ state='connecting'; peerName=found[0].name; A.connect(found[0].id); }
    }
    else if(evt==='connecting'){ state='connecting'; peerName=String(d.name||'').slice(0,24); }
    else if(evt==='connected'){ state='on'; last=null; if(d.name) peerName=String(d.name).slice(0,24); if(mine){ try{ A.send(JSON.stringify(mine)); }catch(e){} } }
    else if(evt==='disconnected'){ state='idle'; last=null; }
    else if(evt==='msg'){ try{ var o=JSON.parse(d.data); if(o&&typeof o==='object') last=o; }catch(e){} }
    else if(evt==='error'||evt==='denied'){
      L.error=evt==='denied'?'Нет разрешения на поиск устройств поблизости. Разрешите его для игры в настройках телефона.':String(d.message||'Не получилось установить связь.');
      if(state!=='on') state='idle';
    }
    fire();
  };
}
else if(window.claude&&typeof window.claude.use==='function'){
  /* Страница в Claude: общая «комната» всех, у кого страница открыта под аккаунтом с доступом */
  var room=null, rstate='pending';
  L.kind='room';
  L.state=function(){ return rstate; };
  L.peers=function(){
    var out=[];
    if(!room) return out;
    try{ room.peers().forEach(function(p){ if(!p.sameTab&&p.presence&&p.presence.g!=null) out.push(p.presence); }); }catch(e){}
    return out;
  };
  L.publish=function(obj){ if(room){ try{ room.presence(obj).catch(function(){}); }catch(e){} } };
  L.clear=function(){ if(room){ try{ room.presence({g:null,gid:null,st:null,rd:null,pl:null}).catch(function(){}); }catch(e){} } };
  var failed=function(){ room=null; rstate='off'; fire(); };
  window.claude.use('room').then(function(r){
    if(!r) return failed();
    room=r; rstate='on';
    try{ r.onPeers(fire,failed); r.onConnection(fire,failed); }catch(e){ return failed(); }
    fire();
  }).catch(failed);
}
else {
  L.state=function(){ return 'off'; };
  L.peers=function(){ return []; };
  L.publish=function(){};
  L.clear=function(){};
}
window.DuelLink=L;
})();
