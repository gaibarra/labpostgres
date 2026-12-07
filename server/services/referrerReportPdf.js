const path=require('node:path');
const fs=require('node:fs/promises');
const root=path.resolve(__dirname,'../..');
async function loadLogo(url) {
 if(typeof url!=='string')return null;
 if(/^data:image\/(png|jpeg);base64,/.test(url)&&url.length<3000000)return url;
 // Never fetch arbitrary URLs or read arbitrary files on behalf of an external user.
 const pathname=url.startsWith('/')?url:null;
 if(!pathname||!/^\/(branding|uploads)\/[\w./-]+\.(png|jpe?g)$/i.test(pathname))return null;
 const base=path.resolve(root,pathname.startsWith('/branding/')?'public/branding':'server/uploads');
 const target=path.resolve(base,pathname.replace(/^\/(branding|uploads)\//,''));
 try {
  const real=await fs.realpath(target);if(!real.startsWith(base+path.sep))return null;
  const stat=await fs.stat(real);if(stat.size>2000000)return null;
  return `data:image/${/\.png$/i.test(real)?'png':'jpeg'};base64,${(await fs.readFile(real)).toString('base64')}`;
 }catch{return null;}
}
async function renderReport(payload) {
 const [{createResultReportRenderer},{publishedReportData},{formatInTimeZone:format},{es}]=await Promise.all([
  import('../../shared/resultReportPdf.mjs'),import('../../shared/publishedReport.mjs'),import('date-fns-tz'),import('date-fns/locale/index.js')
 ]);
 const {studies,age}=publishedReportData(payload);
 const {jsPDF}=require('jspdf');const table=require('jspdf-autotable');
 const renderer=createResultReportRenderer({loadJsPdf:async()=>({jsPDF,autoTable:table.default||table}),loadLogo,
  formatInTimeZone:(date,pattern,timeZone)=>date?format(date,timeZone||payload.labSettings?.regionalSettings?.timeZone||'America/Hermosillo',pattern,{locale:es}):''});
 const rows=payload.antibiogramRows||[];
 // The layout supports one isolate per section. Preserve all isolates in a single
 // table, with organism/isolate in the class heading so none is silently dropped.
 const abg=rows.length?{meta:rows[0],rows:rows.map(r=>({...r,antibiotic_class:`Aislamiento ${r.isolate_no||1} · ${r.organism||''} · ${r.antibiotic_class||'Antibióticos'}`}))}:null;
 return Buffer.from(await renderer(payload.order,payload.patient,payload.referrer,studies,payload.packages||[],age,payload.labSettings||{},
  p=>({valueText:p.recordedReference,demographics:''}),(_v,p)=>p.recordedStatus||'indeterminado',v=>v,()=>studies,false,abg,{mode:'arraybuffer'}));
}
module.exports={renderReport,loadLogo};
