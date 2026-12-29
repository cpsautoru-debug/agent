import test from 'node:test';
import assert from 'node:assert/strict';
import {financialAnalysis,salesChartData,renderFinancialEvidence,renderSalesCharts} from '../../web/office/ceh-finance-analysis.mjs';

const month='2026-11';
const pnl={month,channels:[{id:'ozon',profitKopecks:null},{id:'wb',profitKopecks:null},{id:'yandex',profitKopecks:null}],sharedExpenseTotalKopecks:null,sharedExpensesComplete:false,taxesComplete:false,verified:false};
const snapshot={pnl,interim:{ozonApi:{month,contributionBeforeReturnRecoveryKopecks:20000,salesKopecks:30000,returnsKopecks:-5000,estimatedTaxKopecks:2000},wbApi:{month,contributionKopecks:8000},wbFullPeriod:false,yandex:{month,incomeKopecks:70000,partial:true}},management:{visibleContributionKopecks:28000,profitKopecks:null,taxKopecks:null}};

test('partial finance never treats post-service income as profit or guesses missing costs',()=>{
 const x=financialAnalysis(snapshot);
 assert.equal(x.knownContributionKopecks,28000);
 assert.equal(x.knownCount,2);
 assert.equal(x.profitKopecks,null);
 assert.equal(x.taxKopecks,null);
 assert.equal(x.knownTaxScenarioKopecks,2000);
 assert.equal(x.knownTaxCount,1);
 assert.equal(x.channels[2].settlementKopecks,70000);
 assert.equal(x.channels[2].contributionKopecks,null);
 assert.equal(x.channels[1].provisional,true);
 assert.ok(x.channels[1].note.includes('Неполный'));
 assert.ok(x.blockers.some(s=>s.includes('САД')));
});
test('tax source must have matching month, expected provenance and exact 8% of eligible basis',()=>{
 const t={code:'marketplace_tax_management_estimate',month,officialTaxVerified:false,ozon:{status:'estimate_sales_less_returns_only',incomeKopecks:10000,taxEstimateKopecks:800},wb:{retailReportAudit:{status:'report_retail_amounts_matched',grossRetailKopecks:20000,grossRetailTaxScenarioKopecks:1600}},yandex:{status:'delivered_orders_gross_scenario_before_cash_recognition',grossOrderValueKopecks:30000,taxEstimateKopecks:2400}};
 let x=financialAnalysis({...snapshot,interim:{...snapshot.interim,tax:t}});
 assert.equal(x.knownTaxCount,3);assert.equal(x.knownTaxScenarioKopecks,4800);assert.equal(x.taxKopecks,null);
 x=financialAnalysis({...snapshot,interim:{...snapshot.interim,tax:{...t,yandex:{...t.yandex,taxEstimateKopecks:2399}}}});
 assert.equal(x.knownTaxCount,2);assert.equal(x.knownTaxScenarioKopecks,2400);
 x=financialAnalysis({...snapshot,interim:{...snapshot.interim,tax:{...t,month:'2026-10'}}});
 assert.equal(x.knownTaxScenarioKopecks,2000);
});
test('canonical consolidated profit and tax are displayed once, never recalculated',()=>{
 const complete={...pnl,channels:[{id:'ozon',profitKopecks:30000},{id:'wb',profitKopecks:10000},{id:'yandex',profitKopecks:-1000}],sharedExpenseTotalKopecks:5000,taxTotalKopecks:4000,verified:true,finalProfitKopecks:30000,taxesComplete:true,sharedExpensesComplete:true};
 const x=financialAnalysis({pnl:complete,management:{taxKopecks:4000,profitKopecks:99999}});
 assert.equal(x.knownContributionKopecks,39000);assert.equal(x.taxKopecks,4000);assert.equal(x.profitKopecks,30000);assert.equal(x.profitVerified,true);
 const incomplete=financialAnalysis({...snapshot,management:{profitKopecks:123400}});
 assert.equal(incomplete.profitKopecks,null);
});
test('unknown observations stay null, actual measured zero is distinct',()=>{
 const x=financialAnalysis({pnl:{...pnl,channels:[{id:'ozon',profitKopecks:0}]}});
 assert.equal(x.knownContributionKopecks,0);assert.equal(x.knownCount,1);
 assert.equal(financialAnalysis({pnl:null}).month,null);
 assert.equal(salesChartData([{channel:'Ozon',sold:20,returned:0,status:'api_period'},{channel:'WB',sold:null,returned:null,status:'unavailable'}]).total,20);
 const chart=salesChartData([{channel:'Ozon',sold:20,returned:0,status:'api_period'},{channel:'WB',sold:null,returned:null,status:'unavailable'}]);
 assert.equal(chart.partial,true);assert.equal(chart.rows[1].sold,null);assert.equal(chart.rows[0].returned,0);
 assert.equal(salesChartData([]).total,null);
});
class Element{
 constructor(tag,doc){this.tag=tag;this.ownerDocument=doc;this.children=[];this.style={setProperty(){}};}
 append(...n){this.children.push(...n);}
 replaceChildren(...n){this.children=n;}
 setAttribute(k,v){this[k]=v;}
}
const fake=()=>{const doc={head:null,createElement(tag){return new Element(tag,this);},createElementNS(ns,tag){return this.createElement(tag);},getElementById(){return null;}};doc.head=doc.createElement('head');return doc.createElement('div');};
const nodes=x=>[x,...x.children.flatMap(nodes)];
test('real renderer builds accessible signed bars, SVG circular diagram and daily chart without synthetic data',()=>{
 const r=fake();renderFinancialEvidence(r,snapshot);
 assert.ok(nodes(r).some(n=>n.className==='ceh-evidence-track ceh-evidence-signed'));
 assert.ok(nodes(r).some(n=>typeof n.textContent==='string'&&n.textContent.includes('НЕ прибыль')));
 renderSalesCharts(r,[{channel:'Ozon',sold:20,returned:1,status:'api_period',daily:[{date:'2026-11-01',sold:20,returned:1}]},{channel:'WB',sold:10,returned:0,status:'api_partial'}],month);
 assert.ok(nodes(r).some(n=>n.tag==='svg'));assert.ok(nodes(r).filter(n=>n.tag==='circle').length===3);
 assert.ok(nodes(r).some(n=>n['aria-label']?.includes('2026-11-01')));
 assert.ok(nodes(r).some(n=>n.textContent?.includes('Неполный охват')));
});
