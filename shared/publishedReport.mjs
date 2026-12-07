// A published result uses recorded names, units and ranges, never today's catalogue.
export function publishedReportData(payload) {
 const order=payload.order;
 const studies=Object.entries(order.results||{}).map(([id,entries])=>({id,name:entries[0]?.study_name||'',parameters:entries.map(r=>({id:r.parametroId,name:r.parameter_name,unit:r.unit||'',method:r.method,recordedReference:r.reference_range_text||'N/A',recordedStatus:r.status||'',valorReferencia:[]}))}));
 const birth=new Date(payload.patient.date_of_birth), at=new Date(order.order_date);
 let years=at.getUTCFullYear()-birth.getUTCFullYear();
 if(at.getUTCMonth()<birth.getUTCMonth()||at.getUTCMonth()===birth.getUTCMonth()&&at.getUTCDate()<birth.getUTCDate())years--;
 const months=(at.getUTCFullYear()-birth.getUTCFullYear())*12+at.getUTCMonth()-birth.getUTCMonth()-(at.getUTCDate()<birth.getUTCDate()?1:0);
 return {studies,age:{ageYears:Number.isFinite(years)&&payload.patient.date_of_birth?Math.max(0,years):null,fullMonths:Number.isFinite(months)?Math.max(0,months):0,fullDays:Math.max(0,Math.floor((at-birth)/86400000))||0}};
}
export function publicReport(report) {
 const {order,patient,labSettings,antibiogramRows=[]}=report.payload;
 return {id:order.id,folio:order.folio,order_date:order.order_date,revision:report.revision,published_at:report.published_at,
 patient,lab:{name:labSettings?.labInfo?.name||'Laboratorio Clínico',timeZone:labSettings?.regionalSettings?.timeZone||'America/Hermosillo'},
 studies:Object.entries(order.results||{}).map(([id,rows])=>({id,name:rows[0]?.study_name,results:rows.map(r=>({name:r.parameter_name,value:r.valor,unit:r.unit,reference:r.reference_range_text,method:r.method}))})),
 notes:{description:order.report_extra_description,diagnosis:order.report_extra_diagnosis,notes:order.report_extra_notes},
 antibiogram:antibiogramRows.map(r=>({isolate:r.isolate_no,organism:r.organism,specimen:r.specimen_type,method:r.method,standard:r.standard,standardVersion:r.standard_version,antibiotic:r.antibiotic_name,measure:r.measure_type,value:r.value_numeric,unit:r.unit,interpretation:r.interpretation,comments:r.comments}))};
}
