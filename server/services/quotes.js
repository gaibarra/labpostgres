const { AppError } = require('../utils/errors');
const pricing = import('../../shared/quotePricing.mjs');
const invalid = message => new AppError(400,message,'QUOTE_INVALID');
const columns = ['referring_entity_id','customer_id','mode','recipient','subject','responsible_name','request_reference','quote_date','expires_at','service_start','service_end','conditions','notes','discount_mode','discount_value','subtotal','descuento','descuento_percent','total_price','has_estimate'];
async function getQuote(db,id,lock=false) {
 const {rows}=await db.query(`SELECT *,service_start::text,service_end::text FROM quotes WHERE id=$1${lock?' FOR UPDATE':''}`,[id]);
 if(!rows[0])throw new AppError(404,'Cotización no encontrada','QUOTE_NOT_FOUND');
 const items=await db.query('SELECT * FROM quote_items WHERE quote_id=$1 ORDER BY position,created_at',[id]);
 const quote={...rows[0],items:items.rows};
 quote.effective_status=(await pricing).effectiveQuoteStatus(quote);
 return quote;
}
function checkVersion(quote,expected) {
 if(!Number.isInteger(expected))throw new AppError(428,'Recarga la cotización antes de guardar. Se requiere su versión.','QUOTE_VERSION_REQUIRED');
 if(quote.lock_version!==expected)throw new AppError(409,'Otra persona modificó esta cotización. Recarga para revisar los cambios; tu edición no se ha sobrescrito.','QUOTE_CONFLICT');
}
async function record(db,quote,action,actor,details={}) {
 const snapshot={quote:{...quote,items:undefined,effective_status:undefined},items:quote.items};
 const version=await db.query('SELECT COALESCE(MAX(version_number),0)+1 AS n FROM quote_versions WHERE quote_id=$1',[quote.id]);
 await db.query('INSERT INTO quote_versions(quote_id,version_number,status,snapshot,created_by) VALUES($1,$2,$3,$4,$5)',[quote.id,version.rows[0].n,quote.status,snapshot,actor||null]);
 await db.query('INSERT INTO quote_events(quote_id,action,details,performed_by) VALUES($1,$2,$3,$4)',[quote.id,action,{...details,revision:quote.revision,lock_version:quote.lock_version},actor||null]);
}
async function folio(db) {
 await db.query("SELECT pg_advisory_xact_lock(hashtext('quotes.quote_number'))");
 const {rows}=await db.query("SELECT COALESCE(MAX((regexp_match(quote_number,'^COT-([0-9]+)$'))[1]::bigint),0)+1 AS n FROM quotes WHERE quote_number ~ '^COT-([0-9]+)$'");
 return `COT-${String(rows[0].n).padStart(4,'0')}`;
}
async function normalize(db,input) {
 let totals;try{totals=(await pricing).calculateQuote(input);}catch(e){throw invalid(e.message);}
 const data={...input,...totals,referring_entity_id:input.referring_entity_id||null,customer_id:input.customer_id||null,quote_date:input.quote_date||new Date().toISOString(),expires_at:input.expires_at||null,service_start:input.service_start?.slice(0,10)||null,service_end:input.service_end?.slice(0,10)||null,notes:input.notes||''};
 if(data.service_start&&data.service_end&&data.service_start>data.service_end)throw invalid('El fin del servicio debe ser posterior a su inicio.');
 if(data.expires_at&&new Date(data.expires_at)<new Date(data.quote_date))throw invalid('La vigencia de la oferta debe ser posterior a la fecha de cotización.');
 if(data.referring_entity_id){const r=await db.query('SELECT id FROM referring_entities WHERE id=$1',[data.referring_entity_id]);if(!r.rowCount)throw invalid('El referente ya no existe.');}
 // Customer entries are immutable reusable snapshots. Updating a contact never rewrites old proposals.
 if(data.recipient?.name){
  const same=await db.query('SELECT id FROM quote_customers WHERE recipient=$1::jsonb AND referring_entity_id IS NOT DISTINCT FROM $2 LIMIT 1',[data.recipient,data.referring_entity_id]);
  data.customer_id=same.rows[0]?.id||(await db.query('INSERT INTO quote_customers(recipient,referring_entity_id) VALUES($1,$2) RETURNING id',[data.recipient,data.referring_entity_id])).rows[0].id;
 }else data.customer_id=null;
 for(const item of data.items){
  const table=item.item_type==='package'?'analysis_packages':'analysis';
  const catalog=await db.query(`SELECT to_jsonb(c) AS item FROM ${table} c WHERE id=$1`,[item.item_id]);
  if(!catalog.rows[0])throw invalid(`El concepto ${item.item_name} ya no está disponible en el catálogo.`);
  const c=catalog.rows[0].item;
  item.item_name=c.name||item.item_name;
  item.item_snapshot={name:item.item_name,code:c.clave||c.code||'',sample_type:c.sample_type||'',turnaround_time:c.turnaround_time||'',patient_instructions:c.patient_instructions||'',items:c.items||[]};
 }
 return data;
}
async function saveItems(db,id,items) {
 await db.query('DELETE FROM quote_items WHERE quote_id=$1',[id]);
 for(const i of items)await db.query('INSERT INTO quote_items(quote_id,item_type,item_id,item_name,base_price,discount_amount,discount_percent,final_price,position,quantity,discount_mode,discount_value,line_total,item_snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',[id,i.item_type,i.item_id,i.item_name,i.base_price,i.discount_amount,i.discount_percent,i.final_price,i.position,i.quantity,i.discount_mode,i.discount_value,i.line_total,i.item_snapshot]);
}
async function create(db,input,actor,parent=null) {
 const data=await normalize(db,input);
 const values=columns.map(c=>data[c]??null);
 const number=await folio(db);
 const {rows}=await db.query(`INSERT INTO quotes(${columns.join(',')},quote_number,parent_quote_id,revision) VALUES(${values.map((_,i)=>`$${i+1}`).join(',')},$${values.length+1},$${values.length+2},$${values.length+3}) RETURNING id`,[...values,number,parent?.id||null,parent?parent.revision+1:1]);
 await saveItems(db,rows[0].id,data.items);
 const quote=await getQuote(db,rows[0].id);
 await record(db,quote,parent?'revision':'create',actor,parent?{previous_folio:parent.quote_number}:{});
 return quote;
}
async function update(db,id,input,actor) {
 const current=await getQuote(db,id,true);checkVersion(current,input.expected_version);
 if(current.status!=='Borrador')throw invalid('Esta versión está cerrada. Crea una revisión para modificar la propuesta.');
 const data=await normalize(db,input);
 await db.query(`UPDATE quotes SET ${columns.map((c,i)=>`${c}=$${i+1}`).join(',')},lock_version=lock_version+1 WHERE id=$${columns.length+1}`,[...columns.map(c=>data[c]??null),id]);
 await saveItems(db,id,data.items);const quote=await getQuote(db,id);await record(db,quote,'update',actor);return quote;
}
function validateIssue(q) {
 if(!q.recipient?.name?.trim())throw invalid('Indica el nombre o razón social del destinatario.');
 if(!q.subject?.trim()||!q.responsible_name?.trim())throw invalid('Indica el asunto y el responsable de la propuesta.');
 if(!q.items.length)throw invalid('Agrega al menos un estudio o paquete.');
 if(!q.expires_at||new Date(q.expires_at)<=new Date())throw invalid('Define una vigencia futura para la oferta.');
 if(q.mode==='tariff'&&(!q.service_start||!q.service_end))throw invalid('Define el periodo del convenio.');
 if(!q.conditions?.payment?.trim()||!q.conditions?.scope?.trim())throw invalid('Completa las condiciones de pago y el alcance del servicio.');
}
function evidence(body) {
 const result={};for(const key of ['person','channel','reference']){if(typeof body[key]!=='string'||!body[key].trim()||body[key].length>500)throw invalid('Indica persona, medio y referencia del comprobante.');result[key]=body[key].trim();}
 const at=body.at?new Date(body.at):new Date();if(!Number.isFinite(at.getTime())||at>new Date(Date.now()+60000))throw invalid('La fecha del registro no puede ser futura.');result.at=at.toISOString();return result;
}
async function action(db,id,name,body,actor) {
 const q=await getQuote(db,id,true);checkVersion(q,body.expected_version);
 if(name==='revise'){
  if(q.status==='Borrador')throw invalid('Edita el borrador actual.');
  return create(db,{...q,quote_date:new Date().toISOString(),expires_at:null},actor,q);
 }
 const allowed={emit:['Borrador'],send:['Emitida','Enviada'],accept:['Emitida','Enviada'],reject:['Emitida','Enviada'],cancel:['Borrador','Emitida','Enviada','Aceptada','Expirada'],expire:['Emitida','Enviada'],activate:['Aceptada'],deactivate:['Aceptada']};
 if(!allowed[name]?.includes(q.effective_status))throw invalid(`La acción no está disponible en estado ${q.effective_status}.`);
 const fields={lock_version:q.lock_version+1};let details={};
 if(name==='emit'){
  validateIssue(q);
  const config=await db.query('SELECT lab_info,ui_settings FROM lab_configuration ORDER BY created_at ASC LIMIT 1');
  const info=config.rows[0]||{};
  fields.status='Emitida';fields.lab_snapshot={labInfo:info.lab_info||{},uiSettings:{logoUrl:info.ui_settings?.logoUrl,logoIncludesLabName:info.ui_settings?.logoIncludesLabName}};
  fields.issued_snapshot={quote:{...q,items:undefined,status:'Emitida',lab_snapshot:fields.lab_snapshot,issued_snapshot:undefined,effective_status:undefined,lock_version:q.lock_version+1},items:q.items};
 }else if(name==='send'||name==='accept'){
  const e=evidence(body);fields[name==='send'?'delivery':'acceptance']={...e,recorded_by:actor,recorded_at:new Date().toISOString()};fields.status=name==='send'?'Enviada':'Aceptada';details=e;
 }else if(name==='activate'){
  if(q.mode!=='tariff'||!q.referring_entity_id||!q.service_start||!q.service_end)throw invalid('El convenio requiere un referente vinculado y un periodo de servicio.');
  const r=(await db.query('SELECT name FROM referring_entities WHERE id=$1',[q.referring_entity_id])).rows[0];
  if(!r||r.name.trim().toLowerCase()==='particular')throw invalid('Vincula el convenio a un referente específico.');
  if(new Date(`${q.service_end}T23:59:59Z`)<new Date())throw invalid('El periodo del convenio ya terminó.');
  if(q.tariff_activation?.active)throw invalid('El convenio ya está activo.');
  fields.tariff_activation={active:true,at:new Date().toISOString(),actor,scope:'quoted_items',reference:evidence(body).reference};
 }else if(name==='deactivate'){
  if(!q.tariff_activation?.active)throw invalid('El convenio no está activo.');
  if(!body.reason?.trim())throw invalid('Indica el motivo de la desactivación.');
  fields.tariff_activation={...q.tariff_activation,active:false,deactivated_at:new Date().toISOString(),reason:body.reason.slice(0,1000)};details={reason:body.reason};
 }else{
  if(name==='expire'&&new Date(q.expires_at)>new Date())throw invalid('La propuesta todavía está vigente.');
  if(typeof body.reason!=='string'||!body.reason.trim())throw invalid('Indica el motivo del cambio.');
  fields.status={reject:'Rechazada',cancel:'Cancelada',expire:'Expirada'}[name];details={reason:body.reason.slice(0,1000)};
  if(name==='cancel'&&q.tariff_activation)fields.tariff_activation={...q.tariff_activation,active:false};
 }
 const keys=Object.keys(fields);
 await db.query(`UPDATE quotes SET ${keys.map((k,i)=>`${k}=$${i+1}`).join(',')} WHERE id=$${keys.length+1}`,[...Object.values(fields),id]);
 const quote=await getQuote(db,id);await record(db,quote,name,actor,details);return quote;
}
module.exports={getQuote,checkVersion,record,create,update,action};
