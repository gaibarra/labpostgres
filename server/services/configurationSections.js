const {
  z
} = require('zod');
const {
  AppError
} = require('../utils/errors');
const {
  inTransaction
} = require('./referrerPrices');
const {
  conflict,
  record
} = require('./administration');
const sections = {
  labInfo: 'lab_info',
  taxSettings: 'tax_settings',
  reportSettings: 'report_settings',
  uiSettings: 'ui_settings',
  regionalSettings: 'regional_settings',
  integrations: 'integrations_settings'
};
function safeIntegrations(value = {}) {
  const result = {
    ...value
  };
  for (const key of Object.keys(result)) if (!key.endsWith('Configured') && /key|token|password|secret/i.test(key)) {
    if (result[key]) result[`${key}Configured`] = true;
    delete result[key];
  }
  if (result.smtp) {
    result.smtp = {
      ...result.smtp
    };
    result.smtp.passwordConfigured = Object.hasOwn(result.smtp, 'pass') ? !!result.smtp.pass : !!result.smtp.passwordConfigured;
    delete result.smtp.pass;
  }
  return result;
}
function publicConfig(row) {
  const out = {
    id: row.id,
    revision: row.revision
  };
  for (const [key, column] of Object.entries(sections)) out[key] = key === 'integrations' ? safeIntegrations(row[column]) : row[column] || {};
  return out;
}
async function saveSection(db, req) {
  const section = z.enum(Object.keys(sections)).parse(req.params.section);
  const input = z.object({
    expected_version: z.number().int().positive(),
    value: z.record(z.unknown())
  }).parse(req.body);
  if (JSON.stringify(input.value).length > 60000) throw new AppError(400, 'La sección supera el tamaño permitido.', 'CONFIG_TOO_LARGE');
  if(section==='taxSettings') z.object({ivaRate:z.number().min(0).max(100),pricesIncludeIva:z.boolean(),regimenFiscal:z.string().max(50).optional()}).passthrough().parse(input.value);
  if (section === 'regionalSettings') {
    const r = z.object({
      timeZone: z.string().min(1),
      currencyCode: z.string().regex(/^[A-Z]{3}$/),
      currencySymbol: z.string().min(1).max(5)
    }).passthrough().parse(input.value);
    try {
      new Intl.DateTimeFormat('es-MX', {
        timeZone: r.timeZone
      }).format();
    } catch {
      throw new AppError(400, 'Selecciona una zona horaria válida.', 'INVALID_TIMEZONE');
    }
  }
  return inTransaction(db, async client => {
    const current = (await client.query('SELECT * FROM lab_configuration ORDER BY created_at LIMIT 1 FOR UPDATE')).rows[0];
    conflict(current, input.expected_version);
    let value = {
      ...(current[sections[section]] || {}),
      ...input.value
    };
    if (section === 'integrations') {
      value = {
        ...current.integrations_settings
      };
      for (const [key, v] of Object.entries(input.value)) {
        if (key.endsWith('Configured') || key.endsWith('Preview') || key.startsWith('_')) continue;
        if (key === 'smtp') {
          if (v === null) {
            value.smtp = null;
            continue;
          }
          value.smtp = {
            ...(value.smtp || {}),
            ...v
          };
          delete value.smtp.passwordConfigured;
          if (v?.pass === '' || v?.pass === undefined) value.smtp.pass = current.integrations_settings?.smtp?.pass;
        } else if (/key|token|password|secret/i.test(key) && v === '') continue;else value[key] = v;
      }
    }
    const logoChanged = section === 'labInfo' && Object.hasOwn(input.value, 'logoUrl');
    const row = (await client.query(`UPDATE lab_configuration SET ${sections[section]}=$1${logoChanged ? ",ui_settings=COALESCE(ui_settings,'{}'::jsonb)||jsonb_build_object('logoUrl',$3::text)" : ''} WHERE id=$2 RETURNING *`, logoChanged ? [value, current.id, String(input.value.logoUrl || '')] : [value, current.id])).rows[0];
    await record(client, req, 'configuration.updated', 'configuration', current.id, {
      section,
      value: current[sections[section]]
    }, {
      section,
      value
    });
    return publicConfig(row);
  });
}
module.exports = {
  safeIntegrations,
  publicConfig,
  saveSection
};
