const { z } = require('zod');

// Explicit public directory fields; never search owner/session/tenant credentials.
// POSITION treats %, _ and quotes literally. All user input stays in parameters.
const searchable = `concat_ws(' ', d.id, d.city_id, d.kind, d.name, d.specialty,
  d.address, d.phone, d.email, d.website, d.social_media::text, d.source,
  d.source_id, d.source_url, d.checked_at::text, d.review_status, d.revision::text,
  d.notes, c.name, c.state, c.state_code, c.municipality_code, c.locality_code,
  CASE d.kind WHEN 'physician' THEN 'médico' WHEN 'institution' THEN 'institución'
    WHEN 'laboratory' THEN 'laboratorio' END,
  CASE d.review_status WHEN 'pending' THEN 'pendiente por verificar'
    WHEN 'verified' THEN 'verificado' WHEN 'rejected' THEN 'descartado' END)`;
const normalized = `translate(lower(${searchable}), 'áéíóúüñàèìòùâêîôûäëïöçÁÉÍÓÚÜÑÀÈÌÒÙÂÊÎÔÛÄËÏÖÇ', 'aeiouunaeiouaeiouaeiocaeiouunaeiouaeiouaeioc')`;
const predicate = `NOT EXISTS (SELECT 1 FROM unnest($4::text[]) AS search(term)
  WHERE position(term in ${normalized}) = 0
  AND NOT (term ~ '^[+()0-9.-]+$' AND length(regexp_replace(term, '[^0-9]', '', 'g')) >= 3
    AND position(regexp_replace(term, '[^0-9]', '', 'g') in regexp_replace(coalesce(d.phone,''), '[^0-9]', '', 'g')) > 0))`;

function terms(input) {
  return z.string().max(200).parse(input).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().trim().split(/\s+/).filter(Boolean);
}
module.exports = { terms, predicate };
