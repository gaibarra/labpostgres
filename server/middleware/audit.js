const {pool}=require('../db');
const {redact}=require('../services/administration');
function audit(action,entity,entityIdGetter,detailsBuilder){return(req,res,next)=>{
 const start=Date.now();
 res.on('finish',()=>{
  if(res.statusCode<200||res.statusCode>=400)return;
  const id=typeof entityIdGetter==='function'?entityIdGetter(req,res):null;
  const details=typeof detailsBuilder==='function'?detailsBuilder(req,res):{method:req.method,path:req.originalUrl,ms:Date.now()-start};
  (req.tenantPool||pool).query('INSERT INTO system_audit_logs(action,entity,entity_id,details,performed_by) VALUES($1,$2,$3,$4,$5)',[action,entity,id?String(id):null,redact({...details,source:'server'}),req.user?.id||null]).catch(e=>console.error('[AUDIT_WRITE_FAILED]',e.code||'unknown'));
 });next();
};}
module.exports={audit};
