const d3=require('d3-geo'), topo=require('topojson-client'), fs=require('fs');
const w=require('world-atlas/countries-50m.json');
const feats=topo.feature(w,w.objects.countries).features;
const L=`France|Франция|EU|1
Germany|Германия|EU|1
Italy|Италия|EU|1
Spain|Испания|EU|1
Portugal|Португалия|EU|2
United Kingdom|Великобритания|EU|1
Ireland|Ирландия|EU|2
Iceland|Исландия|EU|2
Norway|Норвегия|EU|1
Sweden|Швеция|EU|2
Finland|Финляндия|EU|2
Denmark|Дания|EU|2
Netherlands|Нидерланды|EU|2
Belgium|Бельгия|EU|2
Switzerland|Швейцария|EU|2
Austria|Австрия|EU|2
Poland|Польша|EU|2
Czechia|Чехия|EU|2
Slovakia|Словакия|EU|2
Hungary|Венгрия|EU|2
Romania|Румыния|EU|2
Bulgaria|Болгария|EU|2
Greece|Греция|EU|1
Croatia|Хорватия|EU|2
Bosnia and Herz.|Босния и Герцеговина|EU|2
Montenegro|Черногория|EU|2
Albania|Албания|EU|2
Macedonia|Северная Македония|EU|2
Slovenia|Словения|EU|2
Belarus|Беларусь|EU|2
Lithuania|Литва|EU|2
Latvia|Латвия|EU|2
Estonia|Эстония|EU|2
Moldova|Молдавия|EU|2
Russia|Россия|AS|1
China|Китай|AS|1
India|Индия|AS|1
Japan|Япония|AS|1
South Korea|Южная Корея|AS|2
North Korea|Северная Корея|AS|2
Mongolia|Монголия|AS|2
Kazakhstan|Казахстан|AS|1
Uzbekistan|Узбекистан|AS|2
Turkmenistan|Туркмения|AS|2
Kyrgyzstan|Киргизия|AS|2
Tajikistan|Таджикистан|AS|2
Turkey|Турция|AS|1
Iran|Иран|AS|2
Iraq|Ирак|AS|2
Saudi Arabia|Саудовская Аравия|AS|2
United Arab Emirates|ОАЭ|AS|2
Oman|Оман|AS|2
Yemen|Йемен|AS|2
Syria|Сирия|AS|2
Jordan|Иордания|AS|2
Afghanistan|Афганистан|AS|2
Pakistan|Пакистан|AS|2
Nepal|Непал|AS|2
Bangladesh|Бангладеш|AS|2
Sri Lanka|Шри-Ланка|AS|2
Myanmar|Мьянма|AS|2
Thailand|Таиланд|AS|1
Vietnam|Вьетнам|AS|1
Laos|Лаос|AS|2
Cambodia|Камбоджа|AS|2
Malaysia|Малайзия|AS|2
Indonesia|Индонезия|AS|2
Philippines|Филиппины|AS|2
Georgia|Грузия|AS|2
Armenia|Армения|AS|2
Azerbaijan|Азербайджан|AS|2
Australia|Австралия|AS|1
New Zealand|Новая Зеландия|AS|1
Papua New Guinea|Папуа - Новая Гвинея|AS|2
Egypt|Египет|AF|1
Libya|Ливия|AF|2
Algeria|Алжир|AF|2
Tunisia|Тунис|AF|2
Morocco|Марокко|AF|2
Sudan|Судан|AF|2
Ethiopia|Эфиопия|AF|2
Kenya|Кения|AF|2
Tanzania|Танзания|AF|2
Nigeria|Нигерия|AF|2
Dem. Rep. Congo|ДР Конго|AF|2
Angola|Ангола|AF|2
Namibia|Намибия|AF|2
South Africa|ЮАР|AF|1
Madagascar|Мадагаскар|AF|1
Mozambique|Мозамбик|AF|2
Zambia|Замбия|AF|2
Chad|Чад|AF|2
Mali|Мали|AF|2
Niger|Нигер|AF|2
Ghana|Гана|AF|2
Senegal|Сенегал|AF|2
Cameroon|Камерун|AF|2
Zimbabwe|Зимбабве|AF|2
Botswana|Ботсвана|AF|2
Mauritania|Мавритания|AF|2
United States of America|США|AM|1
Canada|Канада|AM|1
Mexico|Мексика|AM|1
Cuba|Куба|AM|1
Brazil|Бразилия|AM|1
Argentina|Аргентина|AM|1
Chile|Чили|AM|1
Peru|Перу|AM|2
Colombia|Колумбия|AM|2
Venezuela|Венесуэла|AM|2
Bolivia|Боливия|AM|2
Ecuador|Эквадор|AM|2
Paraguay|Парагвай|AM|2
Uruguay|Уругвай|AM|2
Panama|Панама|AM|2
Guatemala|Гватемала|AM|2
Honduras|Гондурас|AM|2
Nicaragua|Никарагуа|AM|2
Costa Rica|Коста-Рика|AM|2
Dominican Rep.|Доминикана|AM|2`.split('\n').map(l=>l.split('|'));
const KEEPALL=new Set(['Indonesia','Malaysia','Philippines']);
const CUSTOM={'United States of America':c=>c[0]>-130&&c[0]<-60&&c[1]>24&&c[1]<50};
const B=320, PAD=12, deg=180/Math.PI, out=[];
for(const [en,ru,reg,tier] of L){
  const f=feats.find(x=>x.properties.name===en);
  if(!f){ console.log('MISSING',en); continue; }
  const ps=(f.geometry.type==='Polygon'?[f.geometry.coordinates]:f.geometry.coordinates).map(c=>({type:'Polygon',coordinates:c}));
  const areas=ps.map(p=>d3.geoArea(p)); const mi=areas.indexOf(Math.max(...areas));
  const c0=d3.geoCentroid(ps[mi]);
  let rad=0; for(const pt of ps[mi].coordinates[0]) rad=Math.max(rad,d3.geoDistance(c0,pt)*deg);
  const thr=Math.max(9,1.2*rad);
  const keep=KEEPALL.has(en)?ps:CUSTOM[en]?ps.filter((p,i)=>i===mi||CUSTOM[en](d3.geoCentroid(p))):ps.filter((p,i)=>i===mi||d3.geoDistance(c0,d3.geoCentroid(p))*deg<thr);
  const geom={type:'MultiPolygon',coordinates:keep.map(p=>p.coordinates)};
  const cc=d3.geoCentroid(geom);
  const proj=d3.geoMercator().rotate([-cc[0],0]).fitExtent([[PAD,PAD],[B-PAD,B-PAD]],geom);
  const rings=[]; let cur=null;
  const ctx={moveTo(x,y){cur=[[Math.round(x),Math.round(y)]];rings.push(cur);},lineTo(x,y){const a=Math.round(x),b=Math.round(y),l=cur[cur.length-1];if(l[0]!==a||l[1]!==b)cur.push([a,b]);},closePath(){},beginPath(){},arc(){}};
  d3.geoPath(proj,ctx)(geom);
  const good=rings.filter(r=>{ if(r.length<3) return false; const xs=r.map(p=>p[0]),ys=r.map(p=>p[1]); return (Math.max(...xs)-Math.min(...xs))>=3||(Math.max(...ys)-Math.min(...ys))>=3; });
  const d=good.map(r=>'M'+r.map(p=>p[0]+','+p[1]).join(' ')+'Z').join('');
  out.push({en:en,n:ru,r:reg,t:+tier,d});
  if(false) console.log(en,'polys',ps.length,'kept',keep.length,'rings',good.length,'bytes',d.length);
}
// ---- все страны ООН: название, регион, флаг, столица; контур есть только у стран из списка выше ----
const wc=require('world-countries');
const ruNames=require('i18n-iso-countries/langs/ru.json').countries;
const flagSvg=require('country-flag-icons/string/3x2');
const capitals=JSON.parse(fs.readFileSync(require('path').join(__dirname,'capitals_ru.json'),'utf8'));
const NAME_FIX={CN:'Китай',KR:'Южная Корея',KP:'Северная Корея',RU:'Россия',CD:'ДР Конго',CG:'Республика Конго',DO:'Доминикана',PG:'Папуа - Новая Гвинея',MD:'Молдавия',SC:'Сейшелы',BS:'Багамы'};
const REG={Europe:'EU',Asia:'AS',Africa:'AF',Americas:'AM',Oceania:'OC'};
const byNum={}; for(const c of wc) byNum[String(+c.ccn3)]=c;
const outlineByIso={};
for(const o of out){
  const f=feats.find(x=>x.properties.name===o.en);
  const c=byNum[String(+f.id)];
  if(!c) throw new Error('нет кода страны для '+o.en);
  outlineByIso[c.cca2]=o;
}
const all=[];
for(const c of wc.filter(x=>x.unMember).sort((a,b)=>a.cca2<b.cca2?-1:1)){
  const o=outlineByIso[c.cca2];
  let name=o?o.n:(NAME_FIX[c.cca2]||ruNames[c.cca2]); if(Array.isArray(name)) name=name[0];
  if(!name||/[—–]/.test(name)) throw new Error('плохое название: '+c.cca2+' '+name);
  const rec={n:name,r:REG[c.region],t:o?o.t:3,f:flagSvg[c.cca2]};
  if(!rec.r||!rec.f) throw new Error('нет региона или флага: '+c.cca2);
  if(capitals[c.cca2]&&capitals[c.cca2]!==name) rec.c=capitals[c.cca2];
  if(o) rec.d=o.d;
  all.push(rec);
}
fs.writeFileSync(process.argv[2],JSON.stringify(all));
console.log('all',all.length,'outlines',all.filter(x=>x.d).length,'capitals',all.filter(x=>x.c).length,'flags bytes',all.reduce((s,x)=>s+x.f.length,0));

console.log('outlines',out.length,'bytes',fs.statSync(process.argv[2]).size,'tier1',out.filter(x=>x.t===1).length);
// preview sheet
const cells=out.map(c=>`<figure><svg viewBox="0 0 ${B} ${B}"><path d="${c.d}"/></svg><figcaption>${c.n}</figcaption></figure>`).join('');
fs.writeFileSync(process.argv[3],`<!doctype html><meta charset="utf-8"><style>body{margin:8px;font:11px sans-serif;display:grid;grid-template-columns:repeat(15,1fr);gap:4px}figure{margin:0;text-align:center}svg{width:100%;display:block}path{fill:#333}</style>${cells}`);
