const {AppError}=require('../utils/errors');
const {inTransaction}=require('./referrerPrices');
const {getQuote}=require('./quotes');
const pricing=import('../../shared/quoteOrderPricing.mjs');
async function consumedUnits(db,id){
 const {rows}=await db.query("SELECT item->>'type' AS type,item->>'id' AS id,count(*)::int AS n FROM work_orders w CROSS JOIN LATERAL jsonb_array_elements(COALESCE(w.selected_items,'[]'::jsonb)) item WHERE w.quote_id=$1 AND COALESCE(w.status,'')<>'Cancelada' GROUP BY 1,2",[id]);
 return Object.fromEntries(rows.map(r=>[`${r.type}:${r.id}`,r.n]));
}
function validContract(q,referrer,date){
 if(q.status!=='Aceptada'||(q.referring_entity_id&&q.referring_entity_id!==referrer))throw new AppError(409,'La propuesta no está aceptada para este referente.','QUOTE_ORDER_INVALID');
 const today=new Date().toISOString().slice(0,10),day=new Date(date||Date.now()).toISOString().slice(0,10);
 if((q.service_start&&(day<q.service_start||today<q.service_start))||(q.service_end&&(day>q.service_end||today>q.service_end)))throw new AppError(409,'La orden está fuera del periodo del servicio o convenio.','QUOTE_ORDER_EXPIRED');
 if(q.mode==='tariff'&&!q.tariff_activation?.active)throw new AppError(409,'El convenio no está activado.','QUOTE_ORDER_INACTIVE');
}
async function createQuotedOrder(db,body,sql,values,names){
 return inTransaction(db,async client=>{
  const q=await getQuote(client,body.quote_id,true);validContract(q,body.referring_entity_id,body.order_date);
  const patient=await client.query('SELECT archived_at FROM patients WHERE id=$1 FOR UPDATE',[body.patient_id]);
  if(!patient.rows[0]||patient.rows[0].archived_at)throw new AppError(409,'Selecciona un paciente activo.','PATIENT_ARCHIVED');
  if(!Array.isArray(body.selected_items)||!body.selected_items.length)throw new AppError(400,'Agrega al menos un concepto a la orden.','QUOTE_ORDER_EMPTY');
  let totals;try{totals=(await pricing).priceQuotedOrder(q,body.selected_items,await consumedUnits(client,q.id));}catch(e){throw new AppError(409,e.message,'QUOTE_ORDER_QUANTITY');}
  // A competing order may have consumed units. Re-confirm any changed monetary result.
  if(['subtotal','descuento','total_price'].some(key=>Math.round(Number(body[key])*100)!==Math.round(totals[key]*100)))throw new AppError(409,'Cambió la disponibilidad o el importe de la propuesta. Recarga el convenio antes de guardar.','QUOTE_ORDER_PRICE_CONFLICT');
  const snapshot={quote_number:q.quote_number,revision:q.revision,recipient:q.recipient,mode:q.mode,service_start:q.service_start,service_end:q.service_end,items:q.items,conditions:q.conditions,applied_at:new Date().toISOString()};
  const patch={...totals,quote_snapshot:snapshot};
  const actual=values.map((value,index)=>Object.hasOwn(patch,names[index])?(['selected_items','quote_snapshot'].includes(names[index])?JSON.stringify(patch[names[index]]):patch[names[index]]):value);
  return client.query(sql,actual);
 });
}
async function updateOrder(db,id,body,sql,values){
 return inTransaction(db,async client=>{
  const current=(await client.query('SELECT * FROM work_orders WHERE id=$1 FOR UPDATE',[id])).rows[0];
  if(!current)throw new AppError(404,'Orden no encontrada','ORDER_NOT_FOUND');
  if(current.quote_id){
   const fields=['quote_id','referring_entity_id','subtotal','descuento','total_price','selected_items'];
   const changed=fields.some(key=>Object.hasOwn(body,key)&&(key==='selected_items'?JSON.stringify(body[key]?.map(i=>[i.type,i.id,i.nombre,Number(i.precio)]))!==JSON.stringify(current[key]?.map(i=>[i.type,i.id,i.nombre,Number(i.precio)])):['subtotal','descuento','total_price'].includes(key)?Number(body[key])!==Number(current[key]):body[key]!==current[key]));
   if(changed)throw new AppError(409,'Los conceptos e importes de una orden vinculada están cerrados. Crea otra orden para servicios adicionales.','QUOTE_ORDER_LOCKED');
   if(current.status==='Cancelada'&&body.status&&body.status!=='Cancelada')throw new AppError(409,'Crea una nueva orden para volver a solicitar los servicios cancelados.','QUOTE_ORDER_CANCELLED');
  }else if(body.quote_id)throw new AppError(400,'Selecciona la propuesta al crear una nueva orden.','QUOTE_ORDER_NEW_ONLY');
  if(Object.hasOwn(body,'anticipo')&&Number(body.anticipo)!==Number(current.anticipo||0))throw new AppError(409,'El anticipo original se conserva. Registra los nuevos ingresos como abonos en Finanzas.','ADVANCE_IMMUTABLE');
  if(Object.hasOwn(body,'total_price')){
   const valid=(await client.query('SELECT $1::numeric>=COALESCE($2::numeric,0)+COALESCE(sum(amount),0) AS valid FROM payments WHERE work_order_id=$3',[body.total_price,current.anticipo,id])).rows[0].valid;
   if(!valid)throw new AppError(409,'El total no puede ser menor al importe ya cobrado.','ORDER_BELOW_PAID');
  }

  return client.query(sql,values);
 });
}
module.exports={createQuotedOrder,updateOrder,consumedUnits,validContract};
