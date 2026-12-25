import {iso,validId,assertApproval,receiptLink,validateDraft,validateMetrics} from './core.mjs';
const fail=code=>{throw Error(code)};
const rowId=id=>validId(id)?id:fail('invalid_id');
const revision=r=>Number.isSafeInteger(r)&&r>0?r:fail('invalid_revision');
const changed=r=>Number(r?.meta?.changes||0);
const fields='id,revision,channel,category,title,text,asset_type,asset,facts_source,scheduled_at,created_at,updated_at,state,approved_revision,approved_at,claimed_at,published_at,external_id,external_url,delivery_evidence,last_error,reach,clicks,leads,metrics_source,metrics_at';
export function makeStore(db){
 if(!db?.prepare)fail('storage_unavailable');
 const q=(sql,...a)=>db.prepare(sql).bind(...a);
 const get=async id=>await q('SELECT '+fields+' FROM content_posts WHERE id=?',rowId(id)).first();
 const expect=async(id,r)=>{const old=await get(id);if(!old)fail('not_found');if(old.revision!==revision(r))fail('conflict');return old};
 const write=async(id,sql,...a)=>{let out;try{out=await q(sql,...a).run()}catch(e){if(/UNIQUE constraint failed/i.test(String(e?.message||'')))fail('conflict');throw e}if(changed(out)!==1)fail('conflict');return get(id)};
 return {
  get,
  async list({from=null,to=null,limit=100}={}){
   const n=Math.min(100,Math.max(1,Number.isInteger(limit)?limit:100));
   const res=from&&to?await q('SELECT '+fields+' FROM content_posts WHERE scheduled_at>=? AND scheduled_at<? ORDER BY scheduled_at,id LIMIT ?',from,to,n).all():await q('SELECT '+fields+' FROM content_posts ORDER BY scheduled_at DESC,id DESC LIMIT ?',n).all();
   return res.results||[];
  },
  async events(id){const res=await q('SELECT event,revision,happened_at FROM content_events WHERE post_id=? ORDER BY id DESC LIMIT 30',rowId(id)).all();return res.results||[]},
  async create(raw,now){
   const d=validateDraft(raw),t=iso(now);
   const result=await q('INSERT OR IGNORE INTO content_posts (id,channel,category,title,text,asset_type,asset,facts_source,scheduled_at,created_at,updated_at,state) VALUES(?,?,?,?,?,?,?,?,?,?,?,\'draft\')',d.id,d.channel,d.category,d.title,d.text,d.assetType,d.asset,d.factsSource,d.date,t,t).run();
   if(changed(result)!==1)fail('conflict');return get(d.id)
  },
  async edit(id,r,raw,now){
   const d=validateDraft(raw);await expect(id,r);if(id!==d.id)fail('invalid_id');
   return write(id,"UPDATE content_posts SET channel=?,category=?,title=?,text=?,asset_type=?,asset=?,facts_source=?,scheduled_at=?,updated_at=?,revision=revision+1,state='draft',approved_revision=NULL,approved_at=NULL,last_error=NULL WHERE id=? AND revision=? AND state IN ('draft','scheduled')",d.channel,d.category,d.title,d.text,d.assetType,d.asset,d.factsSource,d.date,iso(now),id,r)
  },
  async schedule(id,r,a,now){
   assertApproval(a);const p=await expect(id,r);if(/\[[^\]\n]+\]/u.test(p.text))fail('template_incomplete');if(Date.parse(p.scheduled_at)<=now||Date.parse(p.scheduled_at)>now+366*86400000)fail('invalid_schedule');
   return write(id,"UPDATE content_posts SET state='scheduled',approved_revision=revision,approved_at=?,updated_at=? WHERE id=? AND revision=? AND state='draft'",iso(now),iso(now),id,r)
  },
  async markExternal(id,r,a,now){
   assertApproval(a);const p=await expect(id,r);if(/\[[^\]\n]+\]/u.test(p.text))fail('template_incomplete');
   return write(id,"UPDATE content_posts SET state='external_scheduled',approved_revision=revision,approved_at=?,updated_at=? WHERE id=? AND revision=? AND state='draft'",iso(now),iso(now),id,r)
  },
  async cancel(id,r,now){
   await expect(id,r);
   return write(id,"UPDATE content_posts SET state='cancelled',revision=revision+1,updated_at=? WHERE id=? AND revision=? AND state IN ('draft','scheduled')",iso(now),id,r)
  },
  async due(channel,now,limit=3){
   const out=await q("SELECT "+fields+" FROM content_posts WHERE state='scheduled' AND channel=? AND scheduled_at<=? AND scheduled_at>=? AND revision=approved_revision ORDER BY scheduled_at,id LIMIT ?",channel,iso(now),iso(now-2*3600000),Math.min(limit,3)).all();return out.results||[]
  },
  async expire(now){
   // Indexed, tiny batches; expired jobs never send a stale offer.
   for(const [state,field,cutoff,reason] of [['publishing','claimed_at',now-10*60000,'interrupted_claim'],['scheduled','scheduled_at',now-2*3600000,'schedule_expired']]){
    const ids=(await q("SELECT id FROM content_posts WHERE state='"+state+"' AND "+field+"<? ORDER BY "+field+" LIMIT 5",iso(cutoff)).all()).results||[];
    for(const item of ids)await q("UPDATE content_posts SET state='review_required',last_error=?,updated_at=? WHERE id=? AND state=?",reason,iso(now),item.id,state).run()
   }
  },
  async claim(id,r,now){
   return changed(await q("UPDATE content_posts SET state='publishing',claimed_at=?,updated_at=? WHERE id=? AND revision=? AND approved_revision=revision AND state='scheduled' AND scheduled_at<=? AND scheduled_at>=?",iso(now),iso(now),rowId(id),revision(r),iso(now),iso(now-2*3600000)).run())===1
  },
  async fail(id,r,now,code='provider_result_uncertain'){
   return write(id,"UPDATE content_posts SET state='review_required',last_error=?,updated_at=? WHERE id=? AND revision=? AND state='publishing'",code,iso(now),rowId(id),revision(r))
  },
  async receipt(id,r,receipt,now,group=null){
   const p=await expect(id,r),v=receiptLink(p.channel,receipt.url,group);
   if(receipt.id!==v.id)fail('invalid_receipt');
   return write(id,"UPDATE content_posts SET state='published',external_id=?,external_url=?,delivery_evidence='provider_response',published_at=?,updated_at=?,last_error=NULL WHERE id=? AND revision=? AND state='publishing'",v.id,v.url,iso(now),iso(now),id,r)
  },
  async confirmExternal(id,r,url,now,group=null){
   const p=await expect(id,r),v=receiptLink(p.channel,url,group);
   return write(id,"UPDATE content_posts SET state='published',external_id=?,external_url=?,delivery_evidence='owner_attested',published_at=?,updated_at=?,last_error=NULL WHERE id=? AND revision=? AND state IN ('external_scheduled','review_required')",v.id,v.url,iso(now),iso(now),id,r)
  },
  async metrics(id,raw,now){
   const m=validateMetrics(raw,now);
   return write(id,"UPDATE content_posts SET reach=?,clicks=?,leads=?,metrics_source=?,metrics_at=?,updated_at=? WHERE id=? AND state='published' AND (metrics_at IS NULL OR metrics_at<?)",m.reach,m.clicks,m.leads,m.source,m.observedAt,iso(now),rowId(id),m.observedAt)
  }
 }
}
