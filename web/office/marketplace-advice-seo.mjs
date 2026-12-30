// Read-only WB/Ozon SEO/card analysis; derived from local wb-seo and ozon-seo.
// Official limits verified 2026-12-30 (general rules, category-specific rules may differ):
// WB: https://seller.wildberries.ru/instructions/ru/ru/material/how-to-create-card
// Ozon: https://docs.ozon.ru/global/products/upload/moderation/errors-with-pdps/
// No keyword/position inference, remote requests, or modification of seller cards.
const LIMIT = Object.freeze({wb:60,ozon:200});
const MARKET = Object.freeze({wb:'Wildberries',ozon:'Ozon'});
const STOP = new Set('и в во на для с со из от до по к ко о об у а но или не без под над при за the of for'.split(' '));
const LIMIT_SOURCE = Object.freeze({
  wb:'Справка WB: «Как создать карточку товара» (30.12.2026)',
  ozon:'Справка Ozon: «Ошибки при работе с карточкой товара» (30.12.2026)'
});
const present = (x) => typeof x==='string' && x.trim().length>0;
const bounded = (x,n) => typeof x==='string' ? x.trim().slice(0,n) : '';
const label=(x,n)=>bounded(x,n);
const len = x=>[...x].length;
const validId=x=>typeof x==='string'?present(x)&&len(x)<=200:typeof x==='number'&&Number.isSafeInteger(x)&&x>=0;
const int = x=>Number.isSafeInteger(x)&&x>=0;
const token = str=>String(str).normalize('NFKC').toLocaleLowerCase('ru-RU').replaceAll('ё','е').match(/[\p{L}\p{N}]+/gu)||[];
const words = str=>token(str).filter(w=>!STOP.has(w));
const uniq = list=>[...new Set(list)];
const cmp = (a,b)=>a.localeCompare(b,'ru');
const metric=(label,value,detail)=>({label,value:String(value),detail});
const nfmt = value=>value.toLocaleString('ru-RU');
// Deliberately report lexical matches rather than search-rank or semantic relevance.
const commercial = /(?:^|[^\p{L}\p{N}])(?:хит\s+продаж|топ\s+продаж|бестселлер|номер\s+один|№\s*1|лучш(?:ий|ая|ее|ие)|скидк\p{L}*|распродаж\p{L}*|бесплатн\p{L}*|whatsapp|telegram|https?:\/\/|www\.)/iu;
const idkey = i=>String(i);
const titleOkay=t=>present(t)&&len(t)<=2000;
const scalarValue=v=>present(v)||typeof v==='boolean'||(typeof v==='number'&&Number.isFinite(v));
const usefulValue=v=>scalarValue(v)||(Array.isArray(v)&&v.some(scalarValue));
const attrsOkay=a=>a&&typeof a==='object'&&!Array.isArray(a)&&Object.keys(a).length<=300;
function flattenAttrs(attrs){
  return Object.entries(attrs).filter(([,v])=>usefulValue(v)).flatMap(([k,v])=>[k,Array.isArray(v)?v.filter(scalarValue).join(' '):String(v)]).join(' ');
}
function queriesOf(item) {
  if(item.searchQueriesVerified!==true||!Array.isArray(item.searchQueries)||item.searchQueries.length>500) return null;
  const seen=new Set(), output=[];
  for(const q of item.searchQueries) {
    if(!q||!present(q.query)||len(q.query)>300||!['target','additional','irrelevant'].includes(q.role))return null;
    const normalized=token(q.query).join(' ');
    if(!normalized||seen.has(normalized))return null;
    seen.add(normalized);
    if(q.frequency!==undefined&&q.frequency!==null&&!int(q.frequency))return null;
    if(q.position!==undefined&&q.position!==null&&(!int(q.position)||q.position===0))return null;
    output.push({query:q.query,role:q.role,frequency:q.frequency,position:q.position,words:uniq(words(q.query))});
  }
  return output;
}
/**
 * Normalized inputs:
 * {market:'wb'|'ozon',items:[{id:string|safe integer,title:string,titleVerified:true,
 *   fieldsVerified?:true,characteristics?:Record<string,string|number|boolean|array>,
 *   description?:string,hashtags?:string[],
 *   searchQueriesVerified?:true,searchQueries?:[{query:string,role:'target'|'additional'|'irrelevant',
 *      frequency?:nonnegative integer,position?:positive integer}]}],source?,observedAt?}.
 * Caller must set evidence flags only for matching marketplace/account and time scope.
 * searchQueriesVerified denotes supplied data/roles, not full market semantics.
 * An empty field from a verified export differs from an absent/unverified field.
 * Per-card weighted lexical coverage only for complete verified frequencies.
 */
export function analyzeSeo({market,items,source,observedAt}={}) {
  const missing=[], metrics=[], rows=[];
  const supplied=Array.isArray(items)&&items.length<=5000?items:null;
  if(!Object.hasOwn(LIMIT,market)||!supplied) {
    return {status:'unavailable',metrics,rows,missing:['Подтверждённый список карточек площадки'],source:source??null,observedAt:observedAt??null};
  }
  const count=new Map();
  for(const i of supplied) if(i&&validId(i.id))count.set(idkey(i.id),(count.get(idkey(i.id))??0)+1);
  const unique=supplied.filter(i=>i&&validId(i.id)&&count.get(idkey(i.id))===1);
  const verified=unique.filter(i=>i.titleVerified===true&&titleOkay(i.title));
  const limit=LIMIT[market], marketName=MARKET[market];
  let longTitles=0, reviewTitles=0, attrsKnown=0, descKnown=0, attrsEmpty=0, descEmpty=0, queriesKnown=0, queryPositions=0, frequenciesKnown=0, positionsKnown=0, hashtagsKnown=0, fullFields=0;
  let targetCount=0, matchedTargets=0, searchedCards=0;
  const titleIssues=[], contentIssues=[], observations=[];
  for(const item of verified){
    const t=item.title.trim(), titleLength=len(t);
    const titleWords=words(t), duplicates=uniq(titleWords.filter((w,i,a)=>a.indexOf(w)!==i)).sort(cmp);
    const letters=t.match(/\p{L}/gu)||[];
    const alerts=[];
    if(titleLength>limit){longTitles++;alerts.push('Длина '+titleLength+' из '+limit+' символов (общее требование).');}
    if(duplicates.length)alerts.push('Повтор слов: '+duplicates.slice(0,5).join(', ')+'.');
    if(letters.length>=10&&t===t.toLocaleUpperCase('ru-RU')&&t!==t.toLocaleLowerCase('ru-RU'))alerts.push('Проверьте сплошной верхний регистр; аббревиатуры и модели могут быть уместны.');
    if(commercial.test(t))alerts.push('Проверить рекламные обещания или контакты в названии.');
    const title=label(String(item.id)+' · '+t,240);
    if(alerts.length) {
      reviewTitles++;
      titleIssues.push({title,detail:alerts.join(' '),severity:'warning',action:'Сохранить исходный текст и проверить характеристики/категорию. Сократить только лишнее; не удалять подтверждённую модель, комплектацию и запросы с продажами.'});
    }
    const fieldsVerified=item.fieldsVerified===true;
    const attrs=fieldsVerified&&attrsOkay(item.characteristics)?item.characteristics:null;
    const desc=fieldsVerified&&typeof item.description==='string'&&len(item.description)<=50000?item.description:null;
    const hashtags=fieldsVerified&&Array.isArray(item.hashtags)&&item.hashtags.length<=500&&item.hashtags.every(x=>typeof x==='string'&&len(x)<=300)?item.hashtags:null;
    if(attrs!==null){attrsKnown++;if(!Object.values(attrs).some(usefulValue))attrsEmpty++;}
    if(desc!==null){descKnown++;if(!present(desc))descEmpty++;}
    if(attrs!==null&&desc!==null)fullFields++;
    if(hashtags!==null)hashtagsKnown++;
    const contentAlerts=[];
    if(attrs!==null&&!Object.values(attrs).some(usefulValue))contentAlerts.push('В выгрузке пустой набор характеристик.');
    if(desc!==null&&!present(desc))contentAlerts.push('В выгрузке пустое описание.');
    if(desc!==null&&commercial.test(desc))contentAlerts.push('Есть фразы, похожие на рекламные обещания или контакты.');
    if(desc!==null){
      const tokens=words(desc);
      const repeat=new Map();for(const w of tokens)repeat.set(w,(repeat.get(w)||0)+1);
      const dense=[...repeat].filter(([w,c])=>len(w)>2&&c>=5&&tokens.length>=20&&c/tokens.length>0.10).sort((a,b)=>b[1]-a[1]);
      if(dense.length)contentAlerts.push('Частые повторы в описании: '+dense.slice(0,3).map(([w,c])=>w+' ×'+c).join(', ')+'. Это сигнал проверки, не диагноз переспама.');
    }
    if(contentAlerts.length)contentIssues.push({title,detail:contentAlerts.join(' '),severity:'warning',action:'Заполнить только подтверждённые свойства; заменить обещания на проверяемые факты, не копировать тексты конкурентов.'});
    const q=queriesOf(item);
    if(q!==null){
      queriesKnown++;
      queryPositions+=q.filter(x=>int(x.position)&&x.position>0).length;
      const targets=q.filter(x=>x.role==='target'||x.role==='additional').filter(x=>x.words.length);
      if(targets.length&&targets.every(x=>int(x.frequency)))frequenciesKnown++;
      if(targets.length&&targets.every(x=>int(x.position)&&x.position>0))positionsKnown++;
      const titleSet=new Set(titleWords);
      // No complete-card coverage number unless every relevant text field is known.
      const allKnown = attrs!==null&&desc!==null&&(market!=='ozon'||hashtags!==null);
      const bag = allKnown ? new Set(words([t,flattenAttrs(attrs),desc,...(hashtags||[])].join(' '))) : titleSet;
      const uncovered=targets.filter(k=>!k.words.every(w=>bag.has(w)));
      if(allKnown&&targets.length){
        targetCount+=targets.length;matchedTargets+=targets.length-uncovered.length;searchedCards++;
      }
      if(uncovered.length||targets.length){
        const used=targets.filter(x=>x.words.every(w=>bag.has(w)));
        const denominator=targets.every(x=>int(x.frequency))?targets.reduce((s,x)=>s+x.frequency,0):null;
        const numerator=denominator!==null?used.reduce((s,x)=>s+x.frequency,0):null;
        const validWeight=Number.isSafeInteger(denominator)&&denominator>0&&Number.isSafeInteger(numerator);
        const coverage=validWeight?' · покрытие частот предоставленного ядра '+nfmt(Math.round(numerator/denominator*1000)/10)+'%':' · взвешенное покрытие не рассчитано';
        observations.push({title,
          detail:(allKnown?'В предоставленных полях':'Только в названии')+' совпали слова '+used.length+' из '+targets.length+' целевых и дополнительных запросов'+coverage+(uncovered.length?'; проверить: '+uncovered.slice(0,3).map(x=>label(x.query,80)).join(' / '):'')+'. Лексическое сравнение, не позиции и не охват рынка.',
          severity:'info',
          action:'Сверить запросы с паспортом товара: добавлять только подходящие слова. Сохранить исходник; проверить показы, позиции и продажи через 7 и 14 дней.'});
      }
      if(allKnown){
        const suspect=q.filter(x=>x.role==='irrelevant'&&x.words.length&&x.words.every(w=>bag.has(w)));
        if(suspect.length)observations.push({title,detail:'Нерелевантные по разметке запросы совпали с текстом: '+suspect.slice(0,3).map(x=>label(x.query,80)).join(' / ')+'. Совпадение слов не доказывает фактический показ.',severity:'info',action:'Вручную проверить смысл и подтверждённые продажи до любой правки.'});
      }
    }
  }
  if(verified.length<supplied.length||!verified.length)missing.push('Подтверждённые названия и уникальные идентификаторы карточек ('+verified.length+' из '+supplied.length+')');
  if(attrsKnown<verified.length||!verified.length)missing.push('Проверенная выгрузка характеристик');
  if(descKnown<verified.length||!verified.length)missing.push('Проверенная выгрузка описаний');
  if(queriesKnown<verified.length||frequenciesKnown<verified.length||positionsKnown<verified.length||!verified.length)missing.push('Поисковые запросы с частотностью, разметкой и измеренными позициями за один период');
  if(market==='ozon'&&hashtagsKnown<verified.length)missing.push('Хештеги Ozon для полного сопоставления полей');
  metrics.push(metric('Карточки с проверенным названием',nfmt(verified.length),'Из '+nfmt(supplied.length)+' переданных строк, не весь каталог.'));
  metrics.push(metric('Названия длиннее '+limit,verified.length?nfmt(longTitles):'—',LIMIT_SOURCE[market]+'. Уточнить правило категории перед правкой.'));
  metrics.push(metric('Названия на ручную проверку',verified.length?nfmt(reviewTitles):'—','Повторы, регистр, спорные рекламные формулировки и длина; это не отказ модерации.'));
  metrics.push(metric('Поля карточек',nfmt(fullFields)+' из '+nfmt(verified.length),'Подтверждены и характеристики, и описание; пустых наборов характеристик '+nfmt(attrsEmpty)+', пустых описаний '+nfmt(descEmpty)+'.'));
  metrics.push(metric('Измеренные позиции',queriesKnown?nfmt(queryPositions):'—','Количество предоставленных записей с положительной позицией, не число запросов на первой странице.'));
  metrics.push(metric('Сопоставление слов в полных карточках',searchedCards?nfmt(matchedTargets)+' / '+nfmt(targetCount):'—',searchedCards+' карточек; только предоставленное ядро. Не оценка ранжирования.'));
  rows.push(...titleIssues.slice(0,40),...contentIssues.slice(0,20),...observations.slice(0,20));
  if(verified.length&&(!fullFields||!queriesKnown))rows.push({title:marketName+' · следующий шаг',detail:'Доступен аудит названий, а для полного SEO не хватает выгрузок. Не рассчитываем позиции, частотность, совместимость и конверсию без фактов.',severity:'info',action:'Выгрузить карточки, поисковые запросы и их позиции за один период. Сверить паспорт товара; сохранить исходники перед экспериментом.'});
  const status=!verified.length?'unavailable':missing.length?'partial':'ready';
  return {status,metrics,rows,missing,source:source??null,observedAt:observedAt??null};
}
