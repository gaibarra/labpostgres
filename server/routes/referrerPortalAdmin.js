const express=require('express');
const {z}=require('zod');
const auth=require('../middleware/auth');
const {requirePermission}=require('../middleware/permissions');
const {pool}=require('../db');
const service=require('../services/referrerPortal');
const {handle,portalErrors}=require('./referrerPortal');
const {inTransaction}=require('../services/referrerPrices');
const router=express.Router();
router.use(auth,requirePermission('referrers','manage_portal'),(req,res,next)=>{req.portalDb=req.tenantPool||pool;res.set('Cache-Control','no-store');next();});
router.get('/settings',handle(async(req,res)=>res.json((await req.portalDb.query('SELECT enabled FROM referrer_portal_settings WHERE id=true')).rows[0])));
router.put('/settings',handle(async(req,res)=>{
 const {enabled}=z.object({enabled:z.boolean()}).strict().parse(req.body);
 await inTransaction(req.portalDb,async db=>{await db.query('UPDATE referrer_portal_settings SET enabled=$1 WHERE id=true',[enabled]);if(!enabled)await db.query('DELETE FROM referrer_portal_sessions');await service.event(db,enabled?'portal_enabled':'portal_disabled',{staffId:req.user.id});});res.json({enabled});
}));
router.get('/referrers',handle(async(req,res)=>{
 const search=z.string().max(120).parse(req.query.search||'');
 const {rows}=await req.portalDb.query("SELECT id,name,entity_type FROM referring_entities WHERE entity_type IN ('Médico','Institución') AND name ILIKE $1 ORDER BY name,id LIMIT 50",['%'+search.replace(/[\\%_]/g,'\\$&')+'%']);res.json(rows);
}));
router.get('/accounts',handle(async(req,res)=>{
 const page=z.coerce.number().int().min(1).max(100000).parse(req.query.page||1);
 const search=z.string().max(120).parse(req.query.search||'');const pattern='%'+search.replace(/[\\%_]/g,'\\$&')+'%';
 const where='WHERE a.name ILIKE $1 OR a.email ILIKE $1';
 const {rows}=await req.portalDb.query(`SELECT a.id,a.name,a.email,a.active,a.password_hash IS NOT NULL AS activated,
 coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'name',e.name,'entity_type',e.entity_type) ORDER BY e.name) FROM referrer_portal_grants g JOIN referring_entities e ON e.id=g.referrer_id WHERE g.account_id=a.id),'[]') AS referrers,
 (SELECT max(created_at) FROM referrer_portal_events WHERE account_id=a.id AND action='login') AS last_login
 FROM referrer_portal_accounts a ${where} ORDER BY a.created_at DESC,a.id LIMIT 25 OFFSET $2`,[pattern,(page-1)*25]);
 const total=(await req.portalDb.query(`SELECT count(*)::int AS total FROM referrer_portal_accounts a ${where}`,[pattern])).rows[0].total;
 res.json({data:rows,total,page,pageSize:25});
}));
router.post('/accounts',handle(async(req,res)=>res.status(201).json(await service.saveAccount(req.portalDb,req.body,req.user.id))));
router.put('/accounts/:id',handle(async(req,res)=>res.json(await service.saveAccount(req.portalDb,req.body,req.user.id,req.params.id))));
router.post('/accounts/:id/activation',handle(async(req,res)=>{
 const issued=await service.issueToken(req.portalDb,req.params.id,req.user.id);
 const tenant=process.env.MULTI_TENANT==='1'?req.auth?.tenant_id:'local';
 if(!tenant)throw new Error('Missing tenant');
 res.json({path:`/portal-referentes/${encodeURIComponent(tenant)}#activar=${issued.token}`,expiresInHours:24});
}));
router.get('/review',handle(async(req,res)=>{
 const {rows}=await req.portalDb.query(`SELECT w.id,w.folio,r.review_reason FROM referrer_portal_reports r JOIN work_orders w ON w.id=r.order_id WHERE r.withdrawn_at IS NULL AND r.review_reason IS NOT NULL ORDER BY r.published_at DESC LIMIT 100`);res.json(rows);
}));
router.use(portalErrors);module.exports=router;
