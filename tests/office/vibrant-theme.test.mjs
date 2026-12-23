import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const get=path=>readFileSync(new URL('../../'+path,import.meta.url),'utf8');
const html=get('web/office/index.html');
const css=get('web/office/office-2.css');
test('active Office 2 theme loads after existing section styles and retains routes',()=>{
 const link='office-2.css?v=20261126-stage7';
 assert.ok(html.indexOf(link)>html.indexOf('/wb-unit-economics.css'));
 for(const name of ['dashboard','production','ozonProfit','wbFinance','orchestrator','connections'])
   assert.ok(html.includes('data-section="'+name+'"'),name);
 assert.match(html,/<meta name="theme-color" content="#f7f8fa">/);
 assert.match(css,/--bg:#f7f8fa/);
});
test('active theme is CSS-only and respects reduced-motion/mobile',()=>{
 for(const feature of ['.ceo-card','.ceo-source','.sidebar','.office-kpi','.office-production-flow','#officeHome','box-shadow',
  '@media(prefers-reduced-motion:reduce)','@media(max-width:760px)'])
  assert.ok(css.includes(feature),feature);
 // The legacy orchestrator navigation link is intentionally hidden; its route remains.
 const withoutLegacyLink=css.replace('a[href^="#orchestrator"]{display:none!important}','');
 assert.doesNotMatch(withoutLegacyLink,/@import|url\(|!important.*display:none|visibility:hidden|content:\s*['"](?:0|verified)['"]/i);
 assert.match(css,/--office-warning:/);
 assert.match(css,/--office-success:/);
 assert.match(css,/transition:none!important/);
});
test('new theme does not change backend, finance computation, or permission contracts',()=>{
 assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g,''),/fetch\(|api\/|token|password/i);
 assert.ok(!html.includes('src="office-2.css"'));
});
