const { z } = require('zod');
const { AppError } = require('../utils/errors');
const { inTransaction } = require('./referrerPrices');
const stages = ['nuevo','contactado','calificado','propuesta','ganado','perdido'];
const sources = ['manual','google_organico','google_maps','google_ads','facebook','instagram','whatsapp','visita','evento','recomendacion','otro'];
const text = (max = 500) => z.string().trim().max(max).default('');
const optionalId = z.string().uuid().nullable().default(null);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(v => !Number.isNaN(Date.parse(v)), 'Fecha inválida').nullable().default(null);
const leadSchema = z.object({
 name: z.string().trim().min(2).max(180), audience: z.enum(['particular','referente','institucion']),
 organization: text(200), contact_name: text(180), email: z.union([z.literal(''),z.string().trim().email().max(254)]).default(''),
 phone: text(40).refine(v => !v || v.replace(/\D/g,'').length>=7, 'Teléfono inválido'), city: text(120),
 source: z.enum(sources).default('manual'), source_url: text(2000).refine(v => !v || /^https?:\/\//i.test(v), 'Utiliza una URL http o https'),
 campaign_id: optionalId, owner_id: optionalId, stage: z.enum(stages).default('nuevo'), interest: text(2000), notes: text(5000),
 contact_permission: z.enum(['pendiente','autorizado','no_contactar']).default('pendiente'), permission_note: text(1000),
 estimated_value: z.coerce.number().finite().min(0).max(999999999999).default(0),
 referring_entity_id: optionalId, patient_id: optionalId, quote_id: optionalId,
 agreement_terms: text(5000), agreement_start: date, agreement_end: date, close_reason: text(1000),
 expected_version: z.number().int().positive().optional()
}).superRefine((v,c) => {
 const issue = message => c.addIssue({ code: z.ZodIssueCode.custom, message });
 if (v.agreement_end && v.agreement_start && v.agreement_end<v.agreement_start) issue('El término del convenio debe ser posterior al inicio.');
 if (['ganado','perdido'].includes(v.stage) && !v.close_reason) issue('Describe el resultado antes de cerrar la oportunidad.');
 if (v.contact_permission==='autorizado' && !v.permission_note) issue('Registra la fuente y fecha de autorización de contacto.');
 if (v.audience==='particular' && v.referring_entity_id || v.audience!=='particular' && v.patient_id) issue('El vínculo debe corresponder al tipo de oportunidad.');
});
function parse(schema, data) {
 const result = schema.safeParse(data);
 if (!result.success) throw new AppError(400,result.error.issues.map(i=>i.message).join(' '),'MARKETING_VALIDATION');
 return result.data;
}
function id(value) { return parse(z.string().uuid(), value); }
function version(row, revision) {
 if (!row) throw new AppError(404,'Oportunidad no encontrada.','CRM_NOT_FOUND');
 if (row.revision!==revision) throw new AppError(409,'La oportunidad cambió. Recarga antes de guardar; se conservaron tus cambios en pantalla.','CRM_CONFLICT');
}
async function validateLinks(db, value) {
 for(const [field,table] of [['owner_id','users'],['referring_entity_id','referring_entities'],['patient_id','patients'],['quote_id','quotes'],['campaign_id','ad_campaigns']]) {
  if(value[field] && !(await db.query(`SELECT id FROM ${table} WHERE id=$1`,[value[field]])).rowCount) throw new AppError(400,'Selecciona un vínculo existente en este laboratorio.','CRM_INVALID_LINK');
 }
}
async function activity(db, leadId, actor, kind, description) {
 return (await db.query('INSERT INTO marketing_activities(lead_id,actor_id,kind,description) VALUES($1,$2,$3,$4) RETURNING *',[leadId,actor||null,kind,description])).rows[0];
}
async function saveLead(db, req, leadId) {
 const input = parse(leadSchema,req.body);
 if (leadId) id(leadId);
 return inTransaction(db, async c => {
  // Serialize duplicate checks, including concurrent imports/captures.
  await c.query("SELECT pg_advisory_xact_lock(hashtext('marketing_lead_contacts'))");
  let before;
  if(leadId) { before=(await c.query('SELECT * FROM marketing_leads WHERE id=$1 FOR UPDATE',[leadId])).rows[0]; version(before,input.expected_version); }
  await validateLinks(c,input);
  const email=input.email.toLowerCase(), phone=input.phone.replace(/\D/g,'');
  const duplicate=(await c.query("SELECT id,name FROM marketing_leads WHERE ($1::uuid IS NULL OR id<>$1) AND (($2<>'' AND lower(email)=$2) OR ($3<>'' AND regexp_replace(phone,'[^0-9]','','g')=$3)) LIMIT 1",[leadId||null,email,phone])).rows[0];
  if(duplicate) throw new AppError(409,'Este contacto ya tiene una oportunidad. Revísala antes de duplicarlo.','CRM_DUPLICATE',{id:duplicate.id,name:duplicate.name});
  const {expected_version,...values}=input; values.email=email;
  const closed=['ganado','perdido'].includes(values.stage);
  const fields=Object.keys(values), args=Object.values(values);
  let row;
  if(leadId) {
   row=(await c.query(`UPDATE marketing_leads SET ${fields.map((f,i)=>`${f}=$${i+1}`).join(',')},revision=revision+1,updated_at=now(),closed_at=${closed ? before.stage===values.stage ? 'closed_at' : 'now()' : 'NULL'} WHERE id=$${args.length+1} RETURNING *`,[...args,leadId])).rows[0];
  } else {
   row=(await c.query(`INSERT INTO marketing_leads(${fields.join(',')},closed_at) VALUES(${args.map((_,i)=>'$'+(i+1)).join(',')},${closed?'now()':'NULL'}) RETURNING *`,args)).rows[0];
  }
  await activity(c,row.id,req.user?.id,before?'actualizacion':'alta',before ? before.stage!==row.stage ? `Etapa: ${before.stage} → ${row.stage}. ${row.close_reason}` : 'Datos de la oportunidad actualizados.' : 'Oportunidad registrada.');
  await c.query('INSERT INTO system_audit_logs(action,entity,entity_id,performed_by,details) VALUES($1,$2,$3,$4,$5)',[before?'crm.updated':'crm.created','marketing_lead',row.id,req.user?.id||null,{stage:row.stage,previous_stage:before?.stage,revision:row.revision}]);
  return row;
 });
}
async function listLeads(db, query) {
 const page=parse(z.coerce.number().int().min(1).max(100000).default(1),query.page);
 const values=[],where=[]; const add=(sql,v)=>{values.push(v);where.push(sql.replace('?',`$${values.length}`));};
 if(query.search) add("concat_ws(' ',l.name,l.organization,l.email,l.phone,l.city) ILIKE ?",'%'+String(query.search).slice(0,200)+'%');
 if(query.stage) add('l.stage=?',parse(z.enum(stages),query.stage));
 if(query.audience) add('l.audience=?',parse(z.enum(['particular','referente','institucion']),query.audience));
 if(query.owner) add('l.owner_id=?',id(query.owner));
 if(query.campaign) add('l.campaign_id=?',id(query.campaign));
 const clause=where.length?'WHERE '+where.join(' AND '):'';
 const total=(await db.query(`SELECT count(*)::int total FROM marketing_leads l ${clause}`,values)).rows[0].total;
 const rows=(await db.query(`SELECT l.*,u.full_name AS owner_name,(SELECT min(due_at) FROM marketing_tasks WHERE lead_id=l.id AND completed_at IS NULL) AS next_action_at FROM marketing_leads l LEFT JOIN users u ON u.id=l.owner_id ${clause} ORDER BY l.updated_at DESC,l.id LIMIT 25 OFFSET $${values.length+1}`,[...values,(page-1)*25])).rows;
 return {data:rows,meta:{page,total,totalPages:Math.max(1,Math.ceil(total/25))}};
}
async function leadDetail(db,leadId) {
 id(leadId); const lead=(await db.query('SELECT * FROM marketing_leads WHERE id=$1',[leadId])).rows[0];
 if(!lead) throw new AppError(404,'Oportunidad no encontrada.','CRM_NOT_FOUND');
 const activities=(await db.query('SELECT a.*,u.full_name AS actor_name FROM marketing_activities a LEFT JOIN users u ON u.id=a.actor_id WHERE lead_id=$1 ORDER BY a.created_at DESC LIMIT 100',[leadId])).rows;
 const tasks=(await db.query('SELECT t.*,u.full_name AS owner_name FROM marketing_tasks t LEFT JOIN users u ON u.id=t.owner_id WHERE lead_id=$1 ORDER BY completed_at NULLS FIRST,due_at',[leadId])).rows;
 return {lead,activities,tasks};
}
async function addActivity(db,req,leadId) {
 id(leadId); const input=parse(z.object({kind:z.enum(['llamada','reunion','mensaje','nota']),description:z.string().trim().min(2).max(4000)}),req.body);
 return inTransaction(db,async c=>{await leadDetail(c,leadId);return activity(c,leadId,req.user?.id,input.kind,input.description);});
}
async function addTask(db,req,leadId) {
 id(leadId); const input=parse(z.object({title:z.string().trim().min(2).max(250),due_at:z.string().datetime({offset:true}),owner_id:optionalId}),req.body);
 return inTransaction(db,async c=>{
  await leadDetail(c,leadId);await validateLinks(c,input);
  const task=(await c.query('INSERT INTO marketing_tasks(lead_id,title,due_at,owner_id) VALUES($1,$2,$3,$4) RETURNING *',[leadId,input.title,input.due_at,input.owner_id])).rows[0];
  await activity(c,leadId,req.user?.id,'tarea',`Próxima acción: ${input.title}`);return task;
 });
}
async function completeTask(db,req,taskId) {
 id(taskId); return inTransaction(db,async c=>{
 const row=(await c.query('UPDATE marketing_tasks SET completed_at=now(),completed_by=$2 WHERE id=$1 AND completed_at IS NULL RETURNING *',[taskId,req.user?.id||null])).rows[0];
 if(row) {await activity(c,row.lead_id,req.user?.id,'tarea_completada',row.title);return row;}
 const existing=(await c.query('SELECT * FROM marketing_tasks WHERE id=$1',[taskId])).rows[0];
 if(!existing)throw new AppError(404,'Tarea no encontrada.','CRM_NOT_FOUND');return existing;
 });
}
function period(query={}) {
 const to=query.to?new Date(query.to):new Date(),from=query.from?new Date(query.from):new Date(to.getTime()-30*86400000);
 if(!Number.isFinite(+to)||!Number.isFinite(+from)||from>to||to-from>366*86400000)throw new AppError(400,'Selecciona un periodo válido de hasta un año.','MARKETING_PERIOD');
 return {from:from.toISOString(),to:to.toISOString()};
}
async function metrics(db,query) {
 const dates=period(query),args=[dates.from,dates.to];
 const cohort=(await db.query(`SELECT count(*)::int leads,count(*) FILTER(WHERE stage='ganado')::int won,count(*) FILTER(WHERE stage='perdido')::int lost FROM marketing_leads WHERE created_at BETWEEN $1 AND $2`,args)).rows[0];
 const pipeline=(await db.query("SELECT stage,count(*)::int total,COALESCE(sum(estimated_value),0) AS estimated_value FROM marketing_leads GROUP BY stage")).rows;
 const tasks=(await db.query("SELECT count(*) FILTER(WHERE due_at<now())::int overdue,count(*)::int pending FROM marketing_tasks WHERE completed_at IS NULL")).rows[0];
 const channels=(await db.query("SELECT source,count(*)::int leads,count(*) FILTER(WHERE stage='ganado')::int won FROM marketing_leads WHERE created_at BETWEEN $1 AND $2 GROUP BY source ORDER BY leads DESC",args)).rows;
 const campaigns=(await db.query(`SELECT c.id,c.name,c.platform,c.budget,c.status,count(l.id)::int leads,count(l.id) FILTER(WHERE l.stage='ganado')::int won FROM ad_campaigns c LEFT JOIN marketing_leads l ON l.campaign_id=c.id AND l.created_at BETWEEN $1 AND $2 GROUP BY c.id ORDER BY leads DESC,c.name LIMIT 100`,args)).rows;
 const content=(await db.query(`SELECT (SELECT count(*)::int FROM social_media_posts WHERE status IN ('Publicada','Publicado') AND publish_date_time BETWEEN $1 AND $2) social_published,(SELECT count(*)::int FROM seo_keywords) keywords,(SELECT count(*)::int FROM web_content WHERE status='Publicado' AND publish_date BETWEEN $1::timestamptz::date AND $2::timestamptz::date) articles_published`,args)).rows[0];
 return {period:dates,cohort:{...cohort,conversion_rate:cohort.leads?Math.round(cohort.won/cohort.leads*10000)/100:null},pipeline,tasks,channels,campaigns,content,external:{traffic:null,spend:null,impressions:null,cpl:null},external_note:'Tráfico, gasto publicitario y alcance requieren datos verificados de las plataformas. El presupuesto planeado no es gasto real.'};
}
module.exports={stages,sources,parse,id,saveLead,listLeads,leadDetail,addActivity,addTask,completeTask,metrics};
