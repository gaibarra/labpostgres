const express=require('express');
const cookieParser=require('cookie-parser');
const rateLimit=require('express-rate-limit');
const service=require('../services/referrerPortal');
const {AppError}=require('../utils/errors');
const {renderReport}=require('../services/referrerReportPdf');
const cookie='labg40_referrer_session';
function handle(fn){return (req,res,next)=>Promise.resolve(fn(req,res)).catch(next);}
function portalErrors(err,req,res,next){
 if(err.name==='ZodError')return res.status(400).json({error:'Verifica los campos. La contraseña debe tener al menos 12 caracteres y un máximo de 72 bytes.',code:'INVALID_PORTAL_INPUT'});
 if(err.code==='23505')return res.status(409).json({error:'Ya existe una cuenta con ese correo.',code:'PORTAL_ACCOUNT_EXISTS'});
 if(err.code==='22P02'||err.code==='22007'||err.code==='22008')return res.status(400).json({error:'Filtro o identificador no válido.',code:'INVALID_PORTAL_INPUT'});
 if(err.status)return res.status(err.status).json({error:err.message,code:err.code});
 console.error('[REFERRER_PORTAL_ERROR]',err.code||err.name);
 return res.status(500).json({error:'No se pudo completar la operación. Intenta nuevamente.',code:'REFERRER_PORTAL_ERROR'});
}
function createReferrerPortalRouter(resolvePool){
 const router=express.Router();router.use(cookieParser());
 const options={httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/api/referrer-portal',maxAge:8*60*60*1000};
 router.use((req,res,next)=>{
  res.set({'Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'});
  if(!['GET','HEAD'].includes(req.method)){
   let sameOrigin=true;try{if(req.get('origin'))sameOrigin=new URL(req.get('origin')).host===req.get('host');}catch{sameOrigin=false;}
   if(req.get('x-referrer-portal')!=='1'||!sameOrigin||req.get('sec-fetch-site')==='cross-site')return next(new AppError(403,'Solicitud no permitida','PORTAL_ORIGIN_INVALID'));
  }
  next();
 });
 router.use('/:tenant',(req,res,next)=>{resolvePool(req.params.tenant).then(async db=>{req.portalDb=db;await service.ensureEnabled(db);next();}).catch(next);});
 const limit=rateLimit({windowMs:15*60*1000,limit:30,standardHeaders:true,legacyHeaders:false,message:{error:'Demasiados intentos. Espera unos minutos.'}});
 router.post('/:tenant/session',limit,handle(async(req,res)=>{
  const result=await service.login(req.portalDb,req.body?.email,req.body?.password);
  res.cookie(cookie,result.token,options);res.json({account:result.account});
 }));
 router.post('/:tenant/activate',limit,handle(async(req,res)=>{await service.activate(req.portalDb,req.body?.token,req.body?.password);res.clearCookie(cookie,options);res.status(204).end();}));
 const auth=(req,res,next)=>service.session(req.portalDb,req.cookies?.[cookie]).then(account=>{req.portalAccount=account;res.set('X-Portal-Session-Expires-At',new Date(account.expires_at).toISOString());next();}).catch(next);
 router.get('/:tenant/session',auth,handle(async(req,res)=>res.json({account:req.portalAccount})));
 router.delete('/:tenant/session',handle(async(req,res)=>{
  if(typeof req.cookies?.[cookie]==='string'){
   const {rows}=await req.portalDb.query('DELETE FROM referrer_portal_sessions WHERE token_hash=$1 RETURNING account_id',[service.hash(req.cookies[cookie])]);
   if(rows[0])await service.event(req.portalDb,'logout',{accountId:rows[0].account_id});
  }
  res.clearCookie(cookie,options);res.status(204).end();
 }));
 router.post('/:tenant/password',limit,auth,handle(async(req,res)=>{await service.changePassword(req.portalDb,req.portalAccount.id,req.body?.currentPassword,req.body?.password);res.clearCookie(cookie,options);res.status(204).end();}));
 router.get('/:tenant/orders',auth,handle(async(req,res)=>{
  const result=await service.listOrders(req.portalDb,req.portalAccount.id,req.query);
  await service.event(req.portalDb,'orders_read',{accountId:req.portalAccount.id});res.json(result);
 }));
 router.get('/:tenant/orders/:id',auth,handle(async(req,res)=>{
  const result=await service.report(req.portalDb,req.portalAccount.id,req.params.id);
  await service.event(req.portalDb,'report_read',{accountId:req.portalAccount.id,orderId:req.params.id});
  res.json((await import('../../shared/publishedReport.mjs')).publicReport(result));
 }));
 router.get('/:tenant/orders/:id/pdf',auth,handle(async(req,res)=>{
  const result=await service.report(req.portalDb,req.portalAccount.id,req.params.id);
  const pdf=await renderReport(result.payload);
  // Rendering may take time; recheck both session and order before delivering bytes.
  await service.session(req.portalDb,req.cookies[cookie]);
  const current=await service.report(req.portalDb,req.portalAccount.id,req.params.id);
  if(current.id!==result.id)throw new AppError(409,'El reporte cambió. Actualiza la consulta.','REPORT_CHANGED');
  await service.event(req.portalDb,'report_download',{accountId:req.portalAccount.id,orderId:req.params.id});
  res.set('Content-Disposition',`attachment; filename="reporte-${String(result.payload.order.folio||'resultados').replace(/[^a-zA-Z0-9_-]/g,'_')}-v${result.revision}.pdf"`).type('application/pdf').send(pdf);
 }));
 router.use(portalErrors);return router;
}
module.exports={createReferrerPortalRouter,handle,portalErrors};
