const router = require('express').Router();
const auth = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const { AppError } = require('../utils/errors');
const { z } = require('zod');
const service = require('../services/marketingCRM');
const db = req => req.tenantPool || require('../db').pool;
const wrap = fn => (req,res,next) => Promise.resolve(fn(req,res)).catch(next);
const read = requirePermission('marketing','access_marketing_tools');
const write = requirePermission('marketing','manage_campaigns');
router.get('/access',auth,wrap(async(req,res)=>{
 if(req.authToken)await require('../services/administration').refreshAccount(req);
 const role=req.user?.role;
 const permissions=role==='Administrador'?null:(await db(req).query('SELECT permissions FROM roles_permissions WHERE role_name=$1',[role])).rows[0]?.permissions?.marketing||[];
 res.json(Object.fromEntries(['access_marketing_tools','manage_campaigns','manage_email_marketing','manage_loyalty_programs','manage_seo_content'].map(p=>[p,permissions===null||permissions.includes(p)])));
}));
router.get('/crm/leads',auth,read,wrap(async(req,res)=>res.json(await service.listLeads(db(req),req.query))));
router.post('/crm/leads',auth,write,wrap(async(req,res)=>res.status(201).json(await service.saveLead(db(req),req))));
router.get('/crm/leads/:id',auth,read,wrap(async(req,res)=>res.json(await service.leadDetail(db(req),req.params.id))));
router.put('/crm/leads/:id',auth,write,wrap(async(req,res)=>res.json(await service.saveLead(db(req),req,req.params.id))));
router.post('/crm/leads/:id/activities',auth,write,wrap(async(req,res)=>res.status(201).json(await service.addActivity(db(req),req,req.params.id))));
router.post('/crm/leads/:id/tasks',auth,write,wrap(async(req,res)=>res.status(201).json(await service.addTask(db(req),req,req.params.id))));
router.post('/crm/tasks/:id/complete',auth,write,wrap(async(req,res)=>res.json(await service.completeTask(db(req),req,req.params.id))));
router.get('/crm/tasks',auth,read,wrap(async(req,res)=>{
 const done=req.query.status==='completed';
 res.json((await db(req).query(`SELECT t.*,l.name AS lead_name,l.audience,l.contact_permission,u.full_name AS owner_name FROM marketing_tasks t JOIN marketing_leads l ON l.id=t.lead_id LEFT JOIN users u ON u.id=t.owner_id WHERE completed_at IS ${done?'NOT ':''}NULL ORDER BY due_at LIMIT 250`)).rows);
}));
router.get('/crm/options',auth,read,wrap(async(req,res)=>{
 const owners=(await db(req).query('SELECT id,full_name AS name FROM users WHERE is_active ORDER BY full_name LIMIT 300')).rows;
 const campaigns=(await db(req).query("SELECT id,name FROM ad_campaigns WHERE status<>'Archivada' ORDER BY created_at DESC LIMIT 500")).rows;
 res.json({owners,campaigns,stages:service.stages,sources:service.sources});
}));
router.get('/crm/lookup',auth,read,(req,res,next)=>requirePermission({referrer:'referrers',patient:'patients',quote:'quotes'}[req.query.kind]||'marketing',req.query.kind==='referrer'||req.query.kind==='patient'||req.query.kind==='quote'?'read':'access_marketing_tools')(req,res,next),wrap(async(req,res)=>{
 const kind=service.parse(z.enum(['referrer','patient','quote']),req.query.kind);
 const query=service.parse(z.string().trim().min(2).max(150),req.query.q);
 const table={referrer:'referring_entities',patient:'patients',quote:'quotes'}[kind];
 const expression=kind==='referrer'?"t.name":kind==='patient'?"concat_ws(' ',to_jsonb(t)->>'first_name',to_jsonb(t)->>'last_name')":"concat_ws(' · ',to_jsonb(t)->>'quote_number',to_jsonb(t)->>'folio',to_jsonb(t)->>'subject')";
 res.json((await db(req).query(`SELECT t.id,${expression} AS name FROM ${table} t WHERE ${expression} ILIKE $1 ORDER BY 2 LIMIT 20`,['%'+query+'%'])).rows);
}));
router.get('/growth-metrics',auth,read,wrap(async(req,res)=>res.json(await service.metrics(db(req),req.query))));
router.get('/calendar',auth,read,wrap(async(req,res)=>{
 const rows=await db(req).query(`SELECT id,'seguimiento' AS channel,title AS title,due_at AS scheduled_at,CASE WHEN completed_at IS NULL THEN 'Pendiente' ELSE 'Completada' END AS status,lead_id FROM marketing_tasks
 UNION ALL SELECT id,'redes',left(content,100),publish_date_time,status,NULL::uuid FROM social_media_posts WHERE publish_date_time IS NOT NULL
 UNION ALL SELECT id,'email',name,send_date_time,status,NULL::uuid FROM email_campaigns WHERE send_date_time IS NOT NULL
 UNION ALL SELECT id,'contenido',title,publish_date::timestamptz,status,NULL::uuid FROM web_content WHERE publish_date IS NOT NULL
 ORDER BY scheduled_at DESC LIMIT 500`);
 res.json(rows.rows);
}));
router.get('/loyalty/participants',auth,requirePermission('marketing','manage_loyalty_programs'),wrap(async(req,res)=>{
 const rows=(await db(req).query(`SELECT lp.*,concat_ws(' ',pt.first_name,pt.last_name) AS participant_name,p.name AS program_name,l.name AS level_name FROM loyalty_participants lp LEFT JOIN patients pt ON pt.id=lp.patient_id LEFT JOIN loyalty_programs p ON p.id=lp.program_id LEFT JOIN loyalty_program_levels l ON l.id=lp.current_level_id ORDER BY lp.created_at DESC LIMIT 1000`)).rows;
 res.json(rows.map(r=>({...r,program:{name:r.program_name},level:{name:r.level_name},join_date:r.created_at})));
}));
router.post('/loyalty/participants',auth,requirePermission('marketing','manage_loyalty_programs'),wrap(async(req,res)=>{
 const input=service.parse(z.object({program_id:z.string().uuid(),patient_id:z.string().uuid(),current_level_id:z.string().uuid().nullable().default(null)}),req.body);
 const row=await require('../services/referrerPrices').inTransaction(db(req),async c=>{
  await c.query("SELECT pg_advisory_xact_lock(hashtext('loyalty_participant_capture'))");
  if(!(await c.query("SELECT id FROM loyalty_programs WHERE id=$1 AND status='Activo'",[input.program_id])).rowCount)throw new AppError(400,'Selecciona un programa activo.','LOYALTY_INVALID_PROGRAM');
  if(!(await c.query('SELECT id FROM patients WHERE id=$1',[input.patient_id])).rowCount)throw new AppError(400,'Selecciona un paciente existente.','LOYALTY_INVALID_PATIENT');
  if(input.current_level_id&&!(await c.query('SELECT id FROM loyalty_program_levels WHERE id=$1 AND program_id=$2',[input.current_level_id,input.program_id])).rowCount)throw new AppError(400,'El nivel no pertenece al programa.','LOYALTY_INVALID_LEVEL');
  if((await c.query('SELECT id FROM loyalty_participants WHERE patient_id=$1 AND program_id=$2',[input.patient_id,input.program_id])).rowCount)throw new AppError(409,'El paciente ya participa en este programa.','LOYALTY_DUPLICATE');
  const result=(await c.query('INSERT INTO loyalty_participants(program_id,patient_id,current_level_id) VALUES($1,$2,$3) RETURNING *',[input.program_id,input.patient_id,input.current_level_id])).rows[0];
  await c.query('INSERT INTO system_audit_logs(action,entity,entity_id,performed_by,details) VALUES($1,$2,$3,$4,$5)',['loyalty.enrolled','loyalty_participant',result.id,req.user.id,{program_id:input.program_id}]);
  return result;
 });res.status(201).json(row);
}));
module.exports=router;
