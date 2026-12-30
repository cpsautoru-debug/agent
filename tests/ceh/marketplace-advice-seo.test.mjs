import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeSeo} from '../../web/office/marketplace-advice-seo.mjs';
const m=(r,l)=>r.metrics.find(x=>x.label===l);
const verified=(id,title,extra={})=>({id,title,titleVerified:true,...extra});
test('no evidence fails closed, unsupported market rejected',()=>{
  const r=analyzeSeo({market:'wb',items:[{id:1,title:'Шарф'}]});
  assert.equal(r.status,'unavailable');
  assert.equal(m(r,'Карточки с проверенным названием').value,'0');
  assert.equal(m(r,'Измеренные позиции').value,'—');
  assert.equal(analyzeSeo({market:'direct',items:[]}).status,'unavailable');
});
test('title-only evidence is partial, exact title limit and no invented compatibility',()=>{
  const r=analyzeSeo({market:'wb',items:[verified(1,'Коврики автомобильные для тестовой модели'),verified(2,'а'.repeat(61))],source:'official title export',observedAt:123});
  assert.equal(r.status,'partial'); assert.equal(r.source,'official title export'); assert.equal(r.observedAt,123);
  assert.equal(m(r,'Названия длиннее 60').value,'1'); assert.equal(m(r,'Измеренные позиции').value,'—');
  assert.ok(r.rows.some(x=>x.detail.includes('61 из 60')));
  assert.ok(r.missing.some(x=>x.includes('характеристик')));
  assert.ok(!r.rows.some(x=>x.detail.includes('Vesta')));
});
test('Ozon length limit counts codepoints, 200 allowed; unrelated title remains clean',()=>{
  const r=analyzeSeo({market:'ozon',items:[verified('a','а'.repeat(200)),verified('b','😀'.repeat(201))]});
  assert.equal(m(r,'Названия длиннее 200').value,'1');
  assert.ok(r.rows.some(x=>x.detail.includes('201 из 200')));
});
test('ambiguous duplicate ids excluded rather than merged',()=>{
  const r=analyzeSeo({market:'wb',items:[verified('1','Коврики'),verified(1,'Чехлы'),verified('2','Коврики')]});
  assert.equal(m(r,'Карточки с проверенным названием').value,'1');
  assert.match(r.missing[0],/1 из 3/);
});
test('optional unverified fields ignored; zero frequency preserved rather than coerced',()=>{
  const item=verified('x','Коврики',{description:'ХИТ ПРОДАЖ',characteristics:{model:'тест'},searchQueries:[{query:'коврики',role:'target',frequency:999,position:1}]});
  const r=analyzeSeo({market:'wb',items:[item]});
  assert.equal(m(r,'Измеренные позиции').value,'—'); assert.equal(m(r,'Поля карточек').value,'0 из 1');
  assert.ok(!r.rows.some(x=>x.detail.includes('999')||x.detail.includes('ХИТ')));
  const z=analyzeSeo({market:'wb',items:[{...item,searchQueriesVerified:true,searchQueries:[{query:'коврики',role:'target',frequency:0}]}]});
  assert.ok(z.rows.some(x=>x.detail.includes('взвешенное покрытие не рассчитано')));
  assert.equal(m(z,'Измеренные позиции').value,'0');
});
test('only complete verified fields give card lexical coverage; measured positions not fabricated',()=>{
  const i=verified('x','Коврики',{fieldsVerified:true,characteristics:{material:'резина'},description:'Коврики для автомобиля',searchQueriesVerified:true,searchQueries:[{query:'коврики резина',role:'target',frequency:10,position:5},{query:'коврики кожа',role:'additional',frequency:5,position:12}]});
  const r=analyzeSeo({market:'wb',items:[i]});
  assert.equal(r.status,'ready'); assert.equal(m(r,'Сопоставление слов в полных карточках').value,'1 / 2');
  assert.equal(m(r,'Измеренные позиции').value,'2');
  assert.ok(r.rows.some(x=>x.detail.includes('66,7%')));
  assert.ok(r.rows.some(x=>x.action.includes('только подходящие слова')));
});
test('verified empty fields warning; no title rewrite or invalid product attributes',()=>{
  const r=analyzeSeo({market:'ozon',items:[verified('a','Хит продаж коврики коврики',{fieldsVerified:true,characteristics:{},description:'',hashtags:[]})]});
  assert.equal(m(r,'Названия на ручную проверку').value,'1');
  assert.ok(r.rows.some(x=>x.detail.includes('пустой набор характеристик')));
  assert.ok(r.rows.every(x=>['info','warning'].includes(x.severity)));
});
test('duplicate/invalid queries rejected, no weighted or position metric invented',()=>{
  const r=analyzeSeo({market:'wb',items:[verified('a','Коврики',{searchQueriesVerified:true,searchQueries:[{query:'коврики',role:'target',frequency:0,position:1},{query:'КОВРИКИ',role:'target',frequency:15,position:3}]})]});
  assert.equal(r.status,'partial'); assert.equal(m(r,'Измеренные позиции').value,'—');
});
test('Ozon missing hashtags prevents whole-card claim',()=>{
 const i=verified('a','Коврики',{fieldsVerified:true,characteristics:{material:'тест'},description:'Коврики',searchQueriesVerified:true,searchQueries:[{query:'коврики',role:'target',frequency:2,position:5}]});
 const r=analyzeSeo({market:'ozon',items:[i]});
 assert.equal(r.status,'partial');assert.equal(m(r,'Сопоставление слов в полных карточках').value,'—');
 assert.ok(r.missing.some(x=>x.includes('Хештеги')));
});
