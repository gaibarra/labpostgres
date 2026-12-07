// Preserve an old snapshot (or its absence) when the result itself was not edited.
export function snapshotResult({ parameterId, value, existing, parameter, study, referenceText, evaluationStatus }) {
  const base={parametroId:parameterId,valor:value===''?null:value};
  const unchanged=existing && String(existing.valor ?? '')===String(value ?? '');
  if(unchanged)return {...existing,...base};
  return {...base,snapshot_version:1,parameter_name:parameter?.name||null,study_name:study?.name||null,
    status:evaluationStatus||null,unit:parameter?.unit||study?.general_units||null,method:parameter?.method||null,
    reference_range_text:referenceText&&referenceText!=='N/A'?referenceText:null,snapshot_at:new Date().toISOString()};
}
