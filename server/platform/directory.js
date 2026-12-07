const {
  z
} = require('zod');
const {
  transaction,
  enqueue,
  fail,
  audit
} = require('./db');
const entrySchema = z.object({
  kind: z.enum(['laboratory', 'physician', 'institution']),
  name: z.string().trim().min(2).max(250),
  specialty: z.string().max(250).nullable().optional(),
  address: z.string().max(1000).nullable().optional(),
  phone: z.string().max(80).nullable().optional(),
  email: z.string().email().or(z.literal('')).nullable().optional(),
  website: z.string().url().startsWith('https://').or(z.literal('')).nullable().optional(),
  source: z.string().min(2).max(100),
  source_id: z.string().min(1).max(250),
  source_url: z.string().url().refine(v => /^https?:/.test(v)),
  notes: z.string().max(4000).optional()
});
async function importEntries(pool, cityId, entries, owner) {
  if (!Array.isArray(entries) || entries.length > 1000) throw fail(400, 'Importa entre 1 y 1,000 registros por lote.', 'IMPORT_SIZE');
  return transaction(pool, async c => {
    const report = {
      imported: 0,
      rejected: [],
      unchanged: 0
    };
    for (let n = 0; n < entries.length; n++) {
      const parsed = entrySchema.safeParse(entries[n]);
      if (!parsed.success) {
        report.rejected.push({
          row: n + 1,
          message: parsed.error.issues.map(x => `${x.path.join('.')}: ${x.message}`).join('; ')
        });
        continue;
      }
      const e = parsed.data;
      const result = await c.query(`INSERT INTO platform_directory(city_id,kind,name,specialty,address,phone,email,website,source,source_id,source_url,notes) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT(city_id,source,source_id) DO NOTHING RETURNING id`, [cityId, e.kind, e.name, e.specialty || null, e.address || null, e.phone || null, e.email || null, e.website || null, e.source, e.source_id, e.source_url, e.notes || null]);
      if (result.rowCount) report.imported++;else report.unchanged++;
    }
    await audit(c, owner, 'directory.import', cityId, {
      imported: report.imported,
      rejected: report.rejected.length,
      unchanged: report.unchanged
    });
    return report;
  });
}
async function verifyEntry(pool, id, status, owner) {
  return transaction(pool, async c => {
    const e = (await c.query('UPDATE platform_directory SET review_status=$2,checked_at=now(),revision=revision+1 WHERE id=$1 RETURNING *', [id, status])).rows[0];
    if (!e) throw fail(404, 'Registro no encontrado.', 'DIRECTORY_NOT_FOUND');
    if (status === 'verified' && e.kind === 'laboratory') await c.query("INSERT INTO platform_prospects(directory_id,city_id,name,email,phone,address,website,source_url,stage) VALUES($1,$2,$3,$4,$5,$6,$7,$8,'verified') ON CONFLICT(directory_id) DO NOTHING", [id, e.city_id, e.name, e.email, e.phone, e.address, e.website, e.source_url]);
    await audit(c, owner, 'directory.review', id, {
      status
    });
    return e;
  });
}
function denueEntry(row) {
  const activity = String(row.CLASE_ACTIVIDAD_ID || '');
  return {
    kind: activity.startsWith('62151') ? 'laboratory' : 'institution',
    name: row.Nombre,
    phone: row.Telefono || null,
    email: row.Correo_e || null,
    website: row.Sitio_internet ? `https://${row.Sitio_internet.replace(/^https?:\/\//i, '')}` : null,
    address: [row.Tipo_vialidad, row.Calle, row.Num_Exterior, row.Colonia, row.CP, row.Ubicacion].filter(Boolean).join(' '),
    source: 'DENUE',
    source_id: String(row.Id || ''),
    source_url: `https://www.inegi.org.mx/app/mapa/denue/?id=${encodeURIComponent(row.Id || '')}`,
    notes: `Establecimiento; no acredita identidad individual de un médico. Actividad: ${row.Clase_actividad || activity}`
  };
}
async function importDenue(pool, job) {
  const token = process.env.DENUE_API_TOKEN;
  if (!token) throw fail(503, 'Configura DENUE_API_TOKEN para consultar INEGI.', 'DENUE_NOT_CONFIGURED');
  const imp = (await pool.query('SELECT i.*,c.state_code,c.municipality_code,c.locality_code FROM platform_imports i JOIN platform_cities c ON c.id=i.city_id WHERE i.id=$1', [job.payload.import_id])).rows[0];
  if (!imp || imp.status === 'done') return;
  // Sector 62 includes clinics/hospitals; review excludes irrelevant establishments.
  const start = imp.cursor,
    end = start + 199;
  const u = `https://www.inegi.org.mx/app/api/denue/v1/consulta/BuscarAreaActEstr/${imp.state_code}/${imp.municipality_code}/${imp.locality_code}/0/0/62/0/0/0/0/${start}/${end}/0/0/${encodeURIComponent(token)}`;
  let response;
  try {
    response = await fetch(u, {
      signal: AbortSignal.timeout(20000)
    });
  } catch {
    throw fail(503, 'No fue posible consultar DENUE.', 'DENUE_UNAVAILABLE');
  }
  if (!response.ok) throw fail(502, 'DENUE rechazó la consulta.', 'DENUE_HTTP_' + response.status);
  const rows = await response.json();
  if (!Array.isArray(rows)) throw fail(502, 'Respuesta inesperada de DENUE.', 'DENUE_RESPONSE');
  const selected = rows.filter(r => /^6211|^6214|^62151|^622/.test(String(r.CLASE_ACTIVIDAD_ID || '')));
  const report = await importEntries(pool, imp.city_id, selected.map(denueEntry));
  await transaction(pool, async c => {
    await c.query("UPDATE platform_imports SET status=$2,cursor=$3,imported=imported+$4,rejected=rejected+$5,errors=errors||$6::jsonb,coverage=$7,completed_at=CASE WHEN $2='done' THEN now() ELSE NULL END WHERE id=$1", [imp.id, rows.length < 200 ? 'done' : 'running', end + 1, report.imported, report.rejected.length, JSON.stringify(report.rejected), 'Establecimientos de salud por localidad del DENUE. Directorio individual de médicos pendiente de fuentes profesionales.']);
    if (rows.length === 200) await enqueue(c, 'denue', `denue:${imp.id}:${end + 1}`, {
      import_id: imp.id
    });
  });
}
function tenantValues(e) {
  return {
    name: e.name,
    entity_type: e.kind === 'physician' ? 'Médico' : 'Institución',
    specialty: e.specialty || null,
    email: e.email || null,
    phone_number: e.phone || null,
    address: e.address || null,
    social_media: {
      ...(e.social_media || {}),
      ...(e.website ? {
        website: e.website
      } : {})
    }
  };
}
async function seedDirectory(master, tenant, cityId, {
  apply = false
} = {}) {
  const entries = (await master.query("SELECT * FROM platform_directory WHERE city_id=$1 AND review_status='verified' AND kind IN ('physician','institution') ORDER BY name,id", [cityId])).rows;
  const report = {
    available: entries.length,
    inserted: 0,
    updated: 0,
    unchanged: 0,
    conflicts: []
  };
  for (const e of entries) await transaction(tenant, async c => {
    // Serialize concurrent directory imports, then lock the tenant-owned record before comparing.
    if (apply) await c.query('SELECT pg_advisory_xact_lock(917403)');
    const v = tenantValues(e),
      link = (await c.query('SELECT * FROM platform_directory_links WHERE directory_id=$1', [e.id])).rows[0];
    if (link) {
      if (link.source_revision === e.revision) {
        report.unchanged++;
        return;
      }
      const current = (await c.query('SELECT name,entity_type,specialty,email,phone_number,address,social_media FROM referring_entities WHERE id=$1' + (apply ? ' FOR UPDATE' : ''), [link.referrer_id])).rows[0];
      const same = current && Object.keys(v).every(k => JSON.stringify(current[k] ?? null) === JSON.stringify(link.snapshot[k] ?? null));
      if (!same) {
        report.conflicts.push({
          directory_id: e.id,
          name: e.name,
          reason: 'Modificado localmente; conservar y revisar.'
        });
        return;
      }
      const homonym = await c.query('SELECT id FROM referring_entities WHERE lower(name)=lower($1) AND id<>$2', [v.name, link.referrer_id]);
      if (homonym.rowCount) {
        report.conflicts.push({
          directory_id: e.id,
          name: e.name,
          reason: 'Nombre existente; revisar identidad.'
        });
        return;
      }
      if (apply) {
        await c.query('UPDATE referring_entities SET name=$2,entity_type=$3,specialty=$4,email=$5,phone_number=$6,address=$7,social_media=$8 WHERE id=$1', [link.referrer_id, ...Object.values(v)]);
        await c.query('UPDATE platform_directory_links SET source_revision=$2,snapshot=$3,imported_at=now() WHERE directory_id=$1', [e.id, e.revision, v]);
      }
      report.updated++;
      return;
    }
    if ((await c.query('SELECT id FROM referring_entities WHERE lower(name)=lower($1)', [v.name])).rowCount) {
      report.conflicts.push({
        directory_id: e.id,
        name: e.name,
        reason: 'Nombre existente; verificar identidad o sucursal.'
      });
      return;
    }
    if (apply) {
      const r = await c.query('INSERT INTO referring_entities(name,entity_type,specialty,email,phone_number,address,social_media) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING id', Object.values(v));
      await c.query('INSERT INTO platform_directory_links(directory_id,referrer_id,source_revision,snapshot) VALUES($1,$2,$3,$4)', [e.id, r.rows[0].id, e.revision, v]);
    }
    report.inserted++;
  });
  return report;
}
module.exports = {
  entrySchema,
  importEntries,
  verifyEntry,
  denueEntry,
  importDenue,
  seedDirectory,
  tenantValues
};
