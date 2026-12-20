/* Автотесты игры: два виртуальных телефона в одном браузере.
 * Связь имитируется: вместо Android-моста и комнаты Claude подставляются заглушки,
 * которые передают сообщения между страницами через BroadcastChannel.
 * Запуск: node tests/run.js  (нужен playwright с установленным chromium)
 */
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const WWW = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www');
const OUT = path.join(__dirname, 'out'); fs.mkdirSync(OUT, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer((req, res) => {
  const f = path.join(WWW, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
  if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
const SKEW = `window.__skew=0;(function(){const o=Date.now.bind(Date);Date.now=function(){return o()+window.__skew;};})();`;
const NATIVE = `(function(){
  const bc=new BroadcastChannel('nearby'); const me=Math.random().toString(36).slice(2);
  let mode=null,name='',peer=null;
  function emit(evt,obj){ setTimeout(()=>window.__nativeLink&&window.__nativeLink(evt,JSON.stringify(obj||{})),0); }
  bc.onmessage=e=>{ const d=e.data;
    if(d.t==='scan'&&mode==='host'&&!peer) bc.postMessage({t:'adv',id:me,name});
    else if(d.t==='adv'&&mode==='join'&&!peer) emit('found',{list:[{id:d.id,name:d.name}]});
    else if(d.t==='req'&&d.to===me&&mode==='host'&&!peer){ peer=d.from; emit('connecting',{name:d.name}); bc.postMessage({t:'ok',to:d.from,from:me,name}); emit('connected',{name:d.name}); }
    else if(d.t==='ok'&&d.to===me){ peer=d.from; emit('connected',{name:d.name}); }
    else if(d.t==='data'&&d.to===me&&peer===d.from) emit('msg',{data:d.data});
    else if(d.t==='bye'&&peer===d.from){ peer=null; emit('disconnected'); }
  };
  window.AndroidLink={
    start(m,n){ mode=m; name=n; peer=null; if(m==='host'){ emit('hosting'); bc.postMessage({t:'adv',id:me,name}); } else { emit('discovering'); bc.postMessage({t:'scan'}); } },
    connect(id){ bc.postMessage({t:'req',to:id,from:me,name}); },
    send(s){ window.__maxMsg=Math.max(window.__maxMsg||0,new Blob([s]).size); if(peer){ const to=peer; setTimeout(()=>bc.postMessage({t:'data',to,from:me,data:s}),80); } },
    stop(){ if(peer) bc.postMessage({t:'bye',from:me}); peer=null; mode=null; }
  };
  window.__drop=()=>{ if(peer){ bc.postMessage({t:'bye',from:me}); peer=null; emit('disconnected'); } };
})();`;
const ROOM = `(function(){
  const bc=new BroadcastChannel('room'); const me=Math.random().toString(36).slice(2); let my={}; const peers={}; const hs=[];
  function snap(){ return Object.freeze([{peer:me,sameTab:true,presence:my,updatedAt:Date.now()}].concat(Object.keys(peers).map(k=>peers[k]))); }
  function fire(){ hs.forEach(f=>f({peers:snap()})); }
  bc.onmessage=e=>{ const d=e.data; if(d.t==='p'){ peers[d.id]={peer:d.id,sameTab:false,presence:d.p,updatedAt:Date.now()}; fire(); } else if(d.t==='hello') bc.postMessage({t:'p',id:me,p:my}); };
  const room={ presence(patch){ my=Object.assign({},my); for(const k in patch){ if(patch[k]===null) delete my[k]; else my[k]=JSON.parse(JSON.stringify(patch[k])); } setTimeout(()=>bc.postMessage({t:'p',id:me,p:my}),80); return Promise.resolve(); },
    peers:snap, onPeers(f){ hs.push(f); setTimeout(fire,0); return ()=>{}; }, connected(){ return true; }, onConnection(f){ setTimeout(()=>f(true),0); return ()=>{}; } };
  window.claude={use:n=>new Promise(r=>setTimeout(()=>r(n==='room'?room:null),200))};
  setTimeout(()=>bc.postMessage({t:'hello'}),300);
})();`;
// ONLY=1,5 node run.js запускает только выбранные блоки
const ONLY = process.env.ONLY;
const want = n => !ONLY || ONLY.split(',').includes(String(n));
let failed = 0;
function ok(cond, what) { console.log((cond ? 'ok   ' : 'FAIL ') + what); if (!cond) failed++; }
const eyebrow = (p, text) => p.waitForFunction(t => { const e = document.querySelector('.eyebrow'); return e && e.textContent.includes(t); }, text, { timeout: 25000 });

async function nativePair(b, errs, words) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1, colorScheme: 'dark' });
  await ctx.addInitScript(SKEW + NATIVE);
  const mk = async name => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push(name + ': ' + e)); await p.goto(URL); await p.waitForSelector('#host'); await p.fill('#name', name); return p; };
  const A = await mk('Ваня'), B = await mk('Уля');
  if (words) await A.click('#wordstoggle');
  await A.click('#host'); await A.waitForFunction(() => document.querySelector('#linkmsg') && document.querySelector('#linkmsg').textContent.includes('Игра создана'));
  await B.click('#join');
  return { ctx, A, B, both: [A, B] };
}
async function pickRound(A, B, topic) {
  await Promise.race([A.waitForSelector('.tgrid', { timeout: 20000 }), B.waitForSelector('.tgrid', { timeout: 20000 })]);
  const picker = (await A.$('.tgrid')) ? A : B, other = picker === A ? B : A;
  const waitText = await other.textContent('#pickwait').catch(() => '');
  await picker.click('.tgrid .opt:text-is("' + topic + '")');
  return { picker, waitText };
}
async function quizRound(A, B, shot) {
  const texts = [];
  for (let i = 0; i < 5; i++) {
    for (const p of [A, B]) await p.waitForFunction(n => { const e = document.querySelector('.eyebrow'); return e && e.textContent.includes('вопрос ' + n) && document.querySelector('#opt0') && !document.querySelector('.opts.done'); }, i + 1, { timeout: 25000 });
    const qa = await A.textContent('.qtext'), qb = await B.textContent('.qtext');
    const oa = (await A.$$eval('.opts .opt', e => e.map(x => x.firstChild.textContent))).join('|'), ob = (await B.$$eval('.opts .opt', e => e.map(x => x.firstChild.textContent))).join('|');
    if (qa !== qb || oa !== ob) ok(false, 'вопрос ' + (i + 1) + ' совпадает на двух телефонах');
    texts.push(qa + '#' + oa);
    await A.click('#opt' + (i % 4)); await A.waitForTimeout(500);
    if (i === 0) { ok(!(await A.$('.opt.right')), 'ответ не раскрывается, пока второй не ответил'); if (shot) await A.screenshot({ path: path.join(OUT, shot + '_wait.png') }); }
    await B.click('#opt' + ((i + 1) % 4));
    await A.waitForSelector('.opt.right'); await B.waitForSelector('.opt.right');
    if (i === 0) { const tags = await A.$$eval('.tag', e => e.map(x => x.textContent)); ok(tags.includes('Я') && tags.includes('Уля'), 'после обоих ответов видны метки, кто что выбрал: ' + tags.join(',')); if (shot) await A.screenshot({ path: path.join(OUT, shot + '_reveal.png') }); }
  }
  for (const p of [A, B]) await p.waitForSelector('#sheet', { timeout: 10000 });
  return texts;
}

let URL = '';
(async () => {
  await new Promise(r => server.listen(0, r)); URL = 'http://localhost:' + server.address().port + '/index.html';
  const b = await chromium.launch(); const errs = [];

  if (want(1)) {
    console.log('--- 1. Приложение: хост рядом, полная партия');
    const { A, B, both } = await nativePair(b, errs, true);
    const r1 = await pickRound(A, B, 'Природа');
    ok(r1.picker === A || r1.picker === B, 'тему выбирает один игрок, второй ждёт: «' + r1.waitText + '»');
    const g1 = await quizRound(A, B, 'quiz');
    ok((await A.$$('.srow')).length === 5 && (await A.$$('.pill')).length === 10, 'лист сравнения: 5 вопросов, по два ответа');
    await A.screenshot({ path: path.join(OUT, 'sheet.png'), fullPage: true });
    await A.click('#next'); await A.waitForTimeout(300); ok((await A.textContent('#next')).includes('Ждём'), 'после «Дальше» ждём второго'); await B.click('#next');
    for (const p of both) await p.waitForSelector('.tile', { timeout: 15000 });
    const base = await A.$$eval('.tile', e => e.map(x => x.textContent).join(''));
    ok(base === await B.$$eval('.tile', e => e.map(x => x.textContent).join('')), 'слово одинаковое: ' + base);
    const subs = await A.evaluate(async base => { const d = await (await fetch('data.json')).json(); return d.words.find(w => w.base === base).subs.split(' '); }, base);
    const type = async (p, w) => { const used = []; for (const ch of w) { let idx = -1; for (let i = 0; i < base.length; i++) if (base[i] === ch && !used.includes(i)) { idx = i; break; } used.push(idx); await p.click('#tile' + idx); } await p.click('#ok'); };
    await type(A, subs[0]); await type(A, subs[5]); await type(B, subs[5]); await type(B, subs[9]);
    await A.waitForTimeout(400); ok((await A.textContent('#rival')).includes('слов 2'), 'во время раунда видно счёт соперника: ' + await A.textContent('#rival'));
    // перезагрузка посреди раунда слов не должна обнулять слова и таймер
    for (const p of both) await p.evaluate(() => { window.__skew += 100000; });
    for (const p of both) await p.waitForFunction(() => document.querySelector('h2') && document.querySelector('h2').textContent.includes('Слова из «'), null, { timeout: 15000 });
    await A.waitForFunction(() => document.querySelectorAll('.vs .n').length === 2);
    const pts = { 3: 20, 4: 40, 5: 70, 6: 110, 7: 160 }, wp = w => pts[w.length] || 220;
    const expA = wp(subs[0]) + wp(subs[5]) + Math.round(wp(subs[0]) * 0.5), expB = wp(subs[5]) + wp(subs[9]) + Math.round(wp(subs[9]) * 0.5);
    await A.waitForTimeout(600);
    const vsA = (await A.$$eval('.vs .n', e => e.map(x => x.textContent.replace(/\s/g, '')))).join(':');
    const vsB = (await B.$$eval('.vs .n', e => e.map(x => x.textContent.replace(/\s/g, '')))).join(':');
    ok(vsA === expA + ':' + expB && vsB === expB + ':' + expA, 'бонус за уникальные слова посчитан одинаково на обоих: ' + vsA + ' / ' + vsB);
    await A.screenshot({ path: path.join(OUT, 'words_sum.png'), fullPage: true });
    await B.click('#next'); await A.click('#next');
    ok((await A.$$('.steps i')).length === 4, 'с раундом слов в партии четыре раунда');
    const r2 = await pickRound(A, B, 'Страны');
    ok(r2.picker !== r1.picker, 'вторую тему выбирает другой игрок');
    await quizRound(A, B, null);
    await A.click('#next'); await B.click('#next');
    for (let i = 0; i < 5; i++) {
      for (const p of both) { await eyebrow(p, 'вопрос ' + (i + 1)); await p.waitForSelector('#k1'); }
      for (const d of '1950') await A.click('#k' + d); await A.click('#kok');
      for (const d of '200') await B.click('#k' + d); await B.click('#kok');
      await A.waitForSelector('.reveal'); await B.waitForSelector('.reveal');
      if (i === 0) { ok((await A.$$('.reveal > div')).length === 3, 'в числах видно правильный ответ и оба числа'); await A.screenshot({ path: path.join(OUT, 'nums.png') }); }
    }
    for (const p of both) await p.waitForSelector('#verdict', { timeout: 15000 });
    const va = await A.textContent('#verdict'), vb = await B.textContent('#verdict');
    const ta = (await A.$$eval('.vs .n', e => e.map(x => x.textContent))).join(':'), tb = (await B.$$eval('.vs .n', e => e.map(x => x.textContent))).reverse().join(':');
    ok(ta === tb, 'итоговый счёт одинаковый на двух телефонах: ' + ta + ' | ' + va + ' / ' + vb);
    ok((await A.textContent('#seriesnow')).includes('Счёт серии'), 'счёт серии обновился: ' + await A.textContent('#seriesnow'));
    await A.screenshot({ path: path.join(OUT, 'final.png') });
    ok((await A.evaluate(() => window.__maxMsg)) < 4096, 'сообщение о состоянии маленькое: ' + await A.evaluate(() => window.__maxMsg) + ' байт');
    await A.click('#rematch'); await A.waitForTimeout(300); await B.click('#rematch');
    const r3 = await pickRound(A, B, 'Природа');
    const g2 = await quizRound(A, B, null);
    ok(g1.filter(x => g2.includes(x)).length === 0, 'в реванше вопросы той же темы не повторились');
    // обрыв связи посреди партии
    await A.click('#next'); await B.click('#next');
    for (const p of both) await p.waitForSelector('.tile', { timeout: 15000 });
    await B.evaluate(() => window.__drop());
    await A.waitForSelector('.toast', { timeout: 5000 }); ok((await A.textContent('.toast')).includes('Связь потеряна'), 'при обрыве связи показывается сообщение');
    await A.evaluate(() => { window.__skew += 100000; });
    await A.waitForFunction(() => document.querySelector('h2') && document.querySelector('h2').textContent.includes('Слова из «'), null, { timeout: 8000 });
    await A.click('#next'); await A.waitForSelector('.tgrid', { timeout: 8000 }); ok(true, 'после обрыва партия продолжается без ожиданий');
    await A.context().close();
  }

  if (want(2)) {
    console.log('--- 2. Игра по коду без связи, перезагрузка посреди вопроса');
    const ctx = await b.newContext({ viewport: { width: 390, height: 700 }, deviceScaleFactor: 1 }); await ctx.addInitScript(SKEW);
    const mk = async () => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push('code: ' + e)); await p.goto(URL); await p.waitForSelector('#play'); await p.fill('#code', '4242'); await p.click('#play'); await p.waitForSelector('.tgrid'); return p; };
    const A = await mk(), B = await mk();
    for (const p of [A, B]) await p.click('.tgrid .opt:text-is("Кино и сериалы")');
    for (const p of [A, B]) await p.waitForSelector('#opt0', { timeout: 10000 });
    ok(await A.textContent('.qtext') === await B.textContent('.qtext'), 'по одному коду вопросы совпадают без связи');
    await A.waitForTimeout(2500); const before = +(await A.textContent('.timerow span'));
    await A.reload(); await A.waitForSelector('#resume'); await A.click('#resume'); await A.waitForSelector('#opt0');
    const after = +(await A.textContent('.timerow span'));
    ok(after <= before && after > 0, 'перезагрузка не добавляет времени: было ' + before + ', стало ' + after);
    await A.click('#opt0'); await A.waitForSelector('.opt.right', { timeout: 3000 }); ok((await A.$$('.tag')).length === 0, 'без соперника ответ раскрывается сразу');
    ok(!(await A.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'нет горизонтальной прокрутки');
    await ctx.close();
  }

  if (want(3)) {
    console.log('--- 3. Страница в Claude: связь через комнату');
    const ctx = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1 }); await ctx.addInitScript(SKEW + ROOM);
    const mk = async name => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push('room: ' + e)); await p.goto(URL); await p.waitForSelector('#play'); await p.fill('#name', name); await p.waitForFunction(() => document.querySelector('#net').textContent.includes('есть')); return p; };
    const A = await mk('А'), B = await mk('Б');
    await A.fill('#code', '7001'); await A.click('#play'); await A.waitForSelector('#lobbymsg'); ok((await A.textContent('#lobbymsg')).includes('Ждём второго'), 'первый игрок ждёт второго');
    await B.fill('#code', '7001'); await B.click('#play');
    const r = await pickRound(A, B, 'Природа');
    const other = r.picker === A ? B : A;
    await other.waitForFunction(() => document.querySelector('h2') && document.querySelector('h2').textContent.includes('Тема: Природа'), null, { timeout: 8000 });
    ok(true, 'тема, выбранная одним, пришла второму');
    await ctx.close();
  }

  if (want(4)) {
    console.log('--- 4. Темы про страны: флаги и столицы');
    const ctx = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1 }); await ctx.addInitScript(SKEW);
    const play = async (code, topic) => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push('geo: ' + e)); await p.goto(URL); await p.waitForSelector('#play'); await p.fill('#code', code); await p.click('#play'); await p.waitForSelector('.tgrid'); await p.click('.tgrid .opt:text-is("' + topic + '")'); await p.waitForSelector('#opt0', { timeout: 10000 }); return p; };
    const C = await play('5151', 'Страны');
    const kinds = [];
    for (let i = 0; i < 5; i++) {
      await C.waitForFunction(n => { const e = document.querySelector('.eyebrow'); return e && e.textContent.includes('вопрос ' + n) && document.querySelector('#opt0') && !document.querySelector('.opts.done'); }, i + 1, { timeout: 12000 });
      const opts = await C.$$eval('.opts .opt', e => e.map(x => x.firstChild.textContent));
      if (new Set(opts).size !== 4) ok(false, 'четыре разных варианта в вопросе ' + (i + 1) + ': ' + opts.join(', '));
      if (await C.$('svg.shape')) kinds.push('контур');
      else if (await C.$('img.flag')) { kinds.push('флаг'); await C.waitForFunction(() => { const im = document.querySelector('img.flag'); return im && im.complete && im.naturalWidth > 0; }, null, { timeout: 5000 }); if (kinds.filter(k => k === 'флаг').length === 1) await C.screenshot({ path: path.join(OUT, 'flag.png') }); }
      else kinds.push((await C.textContent('.qtext')).includes('какая столица') ? 'столица' : '?');
      await C.click('#opt0'); await C.waitForSelector('.opt.right');
    }
    ok(kinds.join(',') === 'контур,флаг,столица,контур,флаг', 'в теме «Страны» вопросы разного вида: ' + kinds.join(', '));
    await C.waitForSelector('#sheet', { timeout: 10000 });
    ok((await C.$$('.steps i')).length === 3 && (await C.textContent('#next')).includes('вторая тема'), 'без раунда слов в партии три раунда, после викторины сразу вторая тема');
    await C.click('#next'); await C.waitForSelector('.tgrid', { timeout: 6000 });
    ok((await C.$$('.tgrid .opt')).length === 12, 'тем на выбор: ' + (await C.$$('.tgrid .opt')).length);
    const nums = await C.evaluate(() => (window.DUEL_NUMS || []).length + (window.DUEL_NUMS_DATA || []).length);
    ok(nums >= 170, 'числовых вопросов: ' + nums);
    const stats = await C.evaluate(async () => { const d = await (await fetch('data.json')).json(); return { q: d.topics.reduce((s, t) => s + t.q.length, 0), w: d.words.length, c: d.countries.length }; });
    ok(stats.q > 8000 && stats.w >= 150 && stats.c >= 190, 'наполнение: вопросов ' + stats.q + ', слов ' + stats.w + ', стран ' + stats.c);
    await ctx.close();
  }

  if (want(5)) {
    console.log('--- 5. Своя игра: ввод ответа, мягкая проверка, зачёт ответа');
    const answersOf = p => p.evaluate(async () => { const name = document.querySelector('.eyebrow').textContent.split(', вопрос')[0]; const d = await (await fetch('data.json')).json(); return d.si.find(t => t.n === name).q.map(x => x[1]); });
    // одиночная игра по коду
    const ctx = await b.newContext({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 1 }); await ctx.addInitScript(SKEW);
    const S = await ctx.newPage(); S.on('pageerror', e => errs.push('si: ' + e)); await S.goto(URL); await S.waitForSelector('#play'); await S.fill('#code', '6161'); await S.click('#play'); await S.waitForSelector('.tgrid');
    await S.click('.tgrid .opt:text-is("Своя игра")'); await S.waitForSelector('#typed', { timeout: 12000 });
    const ans = await answersOf(S);
    await S.fill('#typed', '  ' + ans[0].toLowerCase() + '. '); await S.click('#typedok'); await S.waitForSelector('.reveal');
    ok((await S.textContent('.reveal')).includes('+1'), 'верный ответ в другом регистре засчитан: ' + ans[0]);
    await S.waitForFunction(() => { const e = document.querySelector('.eyebrow'); return e && e.textContent.includes('вопрос 2') && document.querySelector('#typed'); }, null, { timeout: 12000 });
    await S.fill('#typed', 'абракадабра'); await S.keyboard.press('Enter'); await S.waitForSelector('#selfgrant');
    ok((await S.textContent('.reveal')).includes('мимо'), 'неверный ответ не засчитан');
    await S.click('#selfgrant'); await S.waitForFunction(() => document.querySelector('.reveal').textContent.includes('+100'));
    ok(true, 'в игре без соперника ответ можно засчитать самому');
    await S.screenshot({ path: path.join(OUT, 'si.png') });
    await ctx.close();
    // вдвоём: соперник засчитывает ответ
    const { A, B, both } = await nativePair(b, errs);
    const r = await pickRound(A, B, 'Своя игра');
    for (const p of both) await p.waitForSelector('#typed', { timeout: 15000 });
    const a2 = await answersOf(A);
    await A.fill('#typed', a2[0]); await A.click('#typedok'); await A.waitForTimeout(400);
    ok(!(await A.$('.reveal')), 'ответ не раскрывается, пока второй печатает');
    await B.fill('#typed', 'почти то'); await B.click('#typedok');
    await A.waitForSelector('#grant', { timeout: 8000 }); await A.click('#grant');
    await B.waitForSelector('.toast', { timeout: 5000 });
    ok((await B.textContent('.toast')).includes('засчитал'), 'соперник засчитал ответ, второй игрок получил очки');
    // остальные вопросы пропускаем по времени: у каждого свой таймер, после него пять секунд показа ответа
    for (let n = 0; n < 6 && !(await B.$('#sheet')); n++) { for (const p of both) await p.evaluate(() => { window.__skew += 31000; }); await B.waitForTimeout(6500); }
    for (const p of both) await p.waitForSelector('#sheet', { timeout: 20000 });
    const vs = (await B.$$eval('.vs .n', e => e.map(x => x.textContent))).join(':');
    ok(vs.startsWith('100'), 'очки за засчитанный ответ попали в итог раунда: ' + vs);
    await B.screenshot({ path: path.join(OUT, 'si_sheet.png'), fullPage: true });
    await A.context().close();
  }

  ok(errs.length === 0, 'ошибок в консоли нет' + (errs.length ? ': ' + errs.join(' ; ') : ''));
  await b.close(); server.close();
  console.log(failed ? '\nПРОВАЛЕНО: ' + failed : '\nВСЕ ТЕСТЫ ПРОШЛИ');
  process.exit(failed ? 1 : 0);
})().catch(e => { console.error('FAIL', e); process.exit(1); });
