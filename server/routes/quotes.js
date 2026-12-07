const express=require('express');
const {z}=require('zod');
const {pool}=require('../db');
const auth=require('../middleware/auth');
const {requirePermission}=require('../middleware/permissions');
const {validate}=require('../middleware/validate');
const {AppError}=require('../utils/errors');
const {createQuoteSchema,updateQuoteSchema}=require('../validation/schemas');
const {inTransaction,effectivePrices}=require('../services/referrerPrices');
const service=require('../services/quotes');
const router=express.Router();
const ap=req=>req.tenantPool||pool;
const wrap=fn=>async(req,res,next)=>{try{await fn(req,res);}catch(e){if(e instanceof z.ZodError)return next(new AppError(400,'Revisa los datos de la solicitud','QUOTE_INVALID',e.issues));next(e);}};
const statusSQL="CASE WHEN q.status IN ('Emitida','Enviada') AND q.expires_at < now() THEN 'Expirada' ELSE q.status END";
router.use(auth);
router.get('/access',wrap(async(req,res)=>{
 const permitted=(module,action)=>new Promise((resolve,reject)=>requirePermission(module,action)(req,res,err=>!err?resolve(true):err.status===403?resolve(false):reject(err)));
 const result={};for(const action of ['read','create','update','delete','send','accept','view_history'])result[action]=await permitted('quotes',action);
 result.activate=result.accept&&await permitted('referrers','update');res.json(result);
}));
router.get('/editor-data',requirePermission('quotes','read'),wrap(async(req,res)=>{
 const db=ap(req);const [studies,packages,referrers]=await Promise.all([
 db.query('SELECT id,name,to_jsonb(a)->>\'clave\' AS clave FROM analysis a ORDER BY name'),
 db.query('SELECT id,name FROM analysis_packages ORDER BY name'),
 db.query('SELECT id,name,entity_type,contact_name,contact_phone,phone_number,email,listaprecios FROM referring_entities ORDER BY name')]);
 res.json({studies:studies.rows,packages:packages.rows,referrers:referrers.rows});
}));
router.get('/customers',requirePermission('quotes','read'),wrap(async(req,res)=>{
 const {rows}=await ap(req).query("SELECT * FROM quote_customers WHERE recipient->>'name' ILIKE $1 OR recipient->>'rfc' ILIKE $1 OR recipient->>'unit' ILIKE $1 ORDER BY created_at DESC LIMIT 30",[`%${String(req.query.search||'').slice(0,200)}%`]);res.json(rows);
}));
// Contract prices are applied only to explicitly linked patient orders, during the agreed period.
router.get('/available',requirePermission('work_orders','create'),wrap(async(req,res)=>{
 const referrer=z.string().uuid().parse(req.query.referrerId);
 const {rows}=await ap(req).query("SELECT id,quote_number,subject,mode,recipient,service_start::text,service_end::text,revision,subtotal,descuento FROM quotes WHERE (referring_entity_id=$1 OR (referring_entity_id IS NULL AND mode='services')) AND status='Aceptada' AND (mode='services' OR tariff_activation->>'active'='true') AND (service_start IS NULL OR CURRENT_DATE>=service_start) AND (service_end IS NULL OR CURRENT_DATE<=service_end) ORDER BY created_at DESC",[referrer]);
 for(const q of rows){q.items=(await ap(req).query('SELECT item_id,item_type,item_name,final_price,quantity FROM quote_items WHERE quote_id=$1 ORDER BY position',[q.id])).rows;q.consumed=await require('../services/quoteOrders').consumedUnits(ap(req),q.id);}

 res.json(rows);
}));
router.get('/',requirePermission('quotes','read'),wrap(async(req,res)=>{
 const page=Math.max(1,parseInt(req.query.page,10)||1),pageSize=Math.min(100,Math.max(1,parseInt(req.query.pageSize,10)||25));
 const values=[],where=[];const add=(sql,value)=>{values.push(value);where.push(sql.replaceAll('?',`$${values.length}`));};
 if(req.query.search)add("(q.quote_number ILIKE ? OR q.recipient->>'name' ILIKE ? OR q.recipient->>'unit' ILIKE ? OR q.subject ILIKE ? OR q.request_reference ILIKE ?)",`%${String(req.query.search).slice(0,200)}%`);
 if(req.query.status)add(`(${statusSQL})=?`,req.query.status);
 if(req.query.mode)add('q.mode=?',req.query.mode);
 const filter=where.length?' WHERE '+where.join(' AND '):'';
 const db=ap(req);
 const count=await db.query(`SELECT COUNT(*)::int AS total,COUNT(*) FILTER(WHERE (${statusSQL})='Borrador')::int AS drafts,COUNT(*) FILTER(WHERE (${statusSQL}) IN ('Emitida','Enviada'))::int AS pending,COUNT(*) FILTER(WHERE (${statusSQL})='Aceptada')::int AS accepted FROM quotes q${filter}`,values);
 const result=await db.query(`SELECT q.*,(${statusSQL}) AS effective_status FROM quotes q${filter} ORDER BY q.created_at DESC,q.id LIMIT $${values.length+1} OFFSET $${values.length+2}`,[...values,pageSize,(page-1)*pageSize]);
 // Large frozen documents belong in the detail endpoint, not the paginated list.
 const data=result.rows.map(({issued_snapshot,lab_snapshot,notes,...q})=>q);
 res.json({data,meta:{page,pageSize,total:count.rows[0].total,totalPages:Math.max(1,Math.ceil(count.rows[0].total/pageSize))},summary:count.rows[0]});
}));
router.param('id',(req,res,next,id)=>z.string().uuid().safeParse(id).success?next():next(new AppError(400,'Identificador inválido','QUOTE_INVALID_ID')));
router.get('/:id',requirePermission('quotes','read'),wrap(async(req,res)=>res.json(await service.getQuote(ap(req),req.params.id))));
router.post('/',requirePermission('quotes','create'),validate(createQuoteSchema),wrap(async(req,res)=>res.status(201).json(await inTransaction(ap(req),db=>service.create(db,req.body,req.user.id)))));
router.put('/:id',requirePermission('quotes','update'),validate(updateQuoteSchema),wrap(async(req,res)=>res.json(await inTransaction(ap(req),db=>service.update(db,req.params.id,req.body,req.user.id)))));
router.delete('/:id',requirePermission('quotes','delete'),wrap(async(req,res)=>{
 await inTransaction(ap(req),async db=>{const q=await service.getQuote(db,req.params.id,true);service.checkVersion(q,req.body.expected_version);if(q.status!=='Borrador')throw new AppError(400,'Solo se pueden eliminar borradores. Cancela las propuestas emitidas para conservar su historial.','QUOTE_DELETE_LOCKED');await db.query('DELETE FROM quotes WHERE id=$1',[q.id]);});res.json({ok:true});
}));
const actionBody=z.object({expected_version:z.number().int().positive().optional(),person:z.string().max(500).optional(),channel:z.string().max(500).optional(),reference:z.string().max(500).optional(),reason:z.string().max(1000).optional(),at:z.string().datetime().optional()});
const actions={emit:'update',send:'send',accept:'accept',reject:'update',cancel:'update',expire:'update',revise:'create',activate:'accept',deactivate:'accept'};
for(const [action,permission]of Object.entries(actions))router.post(`/:id/${action}`,requirePermission('quotes',permission),...(action==='activate'||action==='deactivate'?[requirePermission('referrers','update')]:[]),wrap(async(req,res)=>{
 res.json(await inTransaction(ap(req),db=>service.action(db,req.params.id,action,actionBody.parse(req.body||{}),req.user.id)));
}));
router.get('/:id/activation-preview',requirePermission('quotes','accept'),requirePermission('referrers','update'),wrap(async(req,res)=>{
 const q=await service.getQuote(ap(req),req.params.id);if(!q.referring_entity_id)throw new AppError(400,'Vincula un referente al convenio','QUOTE_REFERRER_REQUIRED');
 const current=await effectivePrices(ap(req),q.referring_entity_id);
 res.json({quote:q,items:q.items.map(i=>({...i,current_price:current.items.find(p=>p.id===i.item_id&&p.type===i.item_type)?.price??null}))});
}));
router.get('/:id/versions',requirePermission('quotes','view_history'),wrap(async(req,res)=>{
 const rows=await ap(req).query('SELECT * FROM quote_versions WHERE quote_id=$1 ORDER BY version_number DESC',[req.params.id]);res.json(rows.rows);
}));
router.get('/:id/events',requirePermission('quotes','view_history'),wrap(async(req,res)=>{
 const rows=await ap(req).query("SELECT action,details,performed_by,created_at FROM quote_events WHERE quote_id=$1 UNION ALL SELECT action,details,performed_by,created_at FROM system_audit_logs WHERE entity='quote' AND entity_id=$1 ORDER BY created_at DESC",[req.params.id]);res.json(rows.rows);
}));
module.exports=router;
