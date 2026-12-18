/* Числовые вопросы, которые собираются из открытых наборов данных, а не пишутся вручную:
 * порядковые номера химических элементов, число сухопутных соседей у стран и площади стран.
 * Каждое значение сверяется с ожидаемым (вторая колонка): при расхождении вопрос не попадает в игру.
 * Запуск: node build_nums.js ../../app/src/main/assets/www/js/nums_data.js
 */
const fs=require('fs');
const wc=require('world-countries');
const pt=require('periodic-table');
const out=[]; let dropped=0;
function check(what,expected,actual,tol){
  const ok=tol?Math.abs(actual-expected)/expected<=tol:actual===expected;
  if(!ok){ dropped++; console.log('НЕ СОШЛОСЬ, вопрос пропущен:',what,'ожидалось',expected,'в данных',actual); }
  return ok;
}
// символ, родительный падеж, ожидаемый номер
const ELEMENTS=`H водорода 1;He гелия 2;Li лития 3;C углерода 6;N азота 7;O кислорода 8;Na натрия 11;Mg магния 12;Al алюминия 13;Si кремния 14;P фосфора 15;S серы 16;Cl хлора 17;K калия 19;Ca кальция 20;Ti титана 22;Fe железа 26;Ni никеля 28;Cu меди 29;Zn цинка 30;Ag серебра 47;Sn олова 50;I йода 53;W вольфрама 74;Pt платины 78;Au золота 79;Hg ртути 80;Pb свинца 82;U урана 92;Pu плутония 94`;
for(const row of ELEMENTS.split(';')){
  const [sym,gen,num]=row.split(' ');
  if(check('элемент '+sym,+num,pt.symbols[sym].atomicNumber)) out.push(['Какой порядковый номер у '+gen+' в таблице Менделеева?',+num,'r','номер']);
}
const byCode={}; for(const c of wc) byCode[c.cca2]=c;
// код, именительный падеж, ожидаемое число сухопутных соседей
const BORDERS=`DE Германия 9;PL Польша 7;AT Австрия 8;CH Швейцария 5;HU Венгрия 7;CZ Чехия 4;SK Словакия 5;BR Бразилия 10;AR Аргентина 5;PE Перу 5;CO Колумбия 5;PY Парагвай 3;MX Мексика 3;MN Монголия 2;KZ Казахстан 5;TR Турция 8;IR Иран 7;AF Афганистан 6;TH Таиланд 4;LA Лаос 5;VN Вьетнам 3;TZ Танзания 8;ZM Замбия 8;CD ДР_Конго 9;RO Румыния 5;BG Болгария 5;BY Беларусь 5;TD Чад 6;ML Мали 7;NE Нигер 7`;
for(const row of BORDERS.split(';')){
  const [code,name,num]=row.split(' ');
  if(check('соседи '+code,+num,byCode[code].borders.length)) out.push(['Со сколькими странами граничит по суше '+name.replace('_',' ')+'?',+num,'r','стран']);
}
// код, родительный падеж, ожидаемая площадь в тыс. кв. км (допуск 3%)
const AREAS=`DE Германии 357;IT Италии 301;PL Польши 313;JP Японии 378;TR Турции 784;EG Египта 1002;KZ Казахстана 2725;IN Индии 3287;CA Канады 9985;BR Бразилии 8516;AU Австралии 7692;AR Аргентины 2780;MX Мексики 1964;MN Монголии 1564;SE Швеции 450;FI Финляндии 338;ES Испании 506;IR Ирана 1648;SA Саудовской_Аравии 2150;DZ Алжира 2382;ID Индонезии 1905;PE Перу 1285;ZA ЮАР 1221;TH Таиланда 513;VN Вьетнама 331;GB Великобритании 243;GR Греции 132;IS Исландии 103;CU Кубы 110;MG Мадагаскара 587`;
for(const row of AREAS.split(';')){
  const [code,gen,num]=row.split(' ');
  const actual=Math.round(byCode[code].area/1000);
  if(check('площадь '+code,+num,actual,0.03)) out.push(['Какова площадь '+gen.replace('_',' ')+'?',actual,'r','тыс. км²']);
}
const js='/* Собрано скриптом tools/geo/build_nums.js из открытых наборов данных. Руками не править. */\nwindow.DUEL_NUMS_DATA='+JSON.stringify(out).replace(/\],\[/g,'],\n[')+';\n';
fs.writeFileSync(process.argv[2],js);
console.log('вопросов:',out.length,'пропущено:',dropped);
