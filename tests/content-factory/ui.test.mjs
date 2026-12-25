import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sectionForRoute} from '../../web/office/office-shell.mjs';
import {safeOfficeReturn} from '../../functions/api/auth/google/return.js';
import {samaraIso,samaraInput,monthRange,summary,templateFor} from '../../web/office/content-factory.mjs';
test('explicit content route and safe auth return, legacy studio unchanged',()=>{
 assert.equal(sectionForRoute('contentFactory'),'contentFactory');
 assert.equal(safeOfficeReturn('contentFactory'),'contentFactory');
 assert.equal(sectionForRoute('studio'),'agents');
 const html=readFileSync(new URL('../../web/office/index.html',import.meta.url),'utf8');
 assert.match(html,/href="#contentFactory"/);assert.match(html,/data-section="contentFactory"/);
 assert.match(html,/content-factory\.mjs/);assert.match(html,/data-section="studio"/)
});
test('Samara scheduling keeps exact local time even from another timezone',()=>{
 assert.equal(samaraIso('2027-01-03T19:00'),'2027-01-03T15:00:00.000Z');
 assert.equal(samaraInput('2027-01-03T15:00:00.000Z'),'2027-01-03T19:00');
 assert.deepEqual(monthRange('2027-01'),{from:'2026-12-31T20:00:00.000Z',to:'2027-01-31T20:00:00.000Z'});
 assert.throws(()=>samaraIso('2027-02-30T19:00'));
});
test('unknown metrics remain unknown; actual zeros distinct; templates no fake commercial claims',()=>{
 assert.deepEqual(summary([{state:'draft'},{state:'external_scheduled'},{state:'published',reach:null,clicks:0,leads:null},{state:'published',reach:20,clicks:null,leads:null}]),{draft:1,scheduled:1,published:2,review:0,reach:20,reachCount:1,clicks:0,clickCount:1,leads:null,leadCount:0});
 assert.ok(templateFor('mats').includes('https://t.me/autosklad63_bot'));assert.doesNotMatch(templateFor('mats'),/\d+\s*₽|в наличии/i)
});
