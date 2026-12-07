// Legacy flags remain accepted; platform mode delegates to the same provisioning service as the portal.
const {
  db,
  transaction
} = require('./db');
const {
  provisionTenant
} = require('./provision');
async function provisionFromCli(args) {
  const master = db();
  try {
    if (!args.slug || !args.email) throw new Error('Se requieren --slug y --email. La contraseña se crea por invitación desde el portal.');
    const city = args.city ? (await master.query('SELECT id FROM platform_cities WHERE id=$1', [args.city])).rows[0] : (await master.query("SELECT id FROM platform_cities WHERE state_code='31' AND municipality_code='050' AND locality_code='0001'")).rows[0];
    if (!city) throw new Error('Ciudad no registrada en el portal.');
    const entry = (await master.query('INSERT INTO platform_provisions(slug,db_name,city_id,admin_email) VALUES($1,$2,$3,$4) RETURNING *', [args.slug, `lab_${args.slug}`, city.id, args.email.toLowerCase()])).rows[0];
    const result = await provisionTenant(master, entry);
    if (args.password) {
      console.warn('Compatibilidad: se recibió --password. Para nuevas altas usa la invitación personal del portal.');
      const target = await require('../services/tenantResolver').getTenantPool(result.tenant_id);
      if (args.password.length < 12) throw new Error('El tenant está preparado; genera una invitación porque la contraseña recibida tiene menos de 12 caracteres.');
      const hash = await require('bcryptjs').hash(args.password, 12);
      await target.query('UPDATE users SET password_hash=$2 WHERE lower(email)=lower($1)', [args.email, hash]);
    }
    console.log('[PROVISION] Tenant preparado:', result.tenant_id, '(sin inicio de prueba ni cobros)');
    return result;
  } finally {
    await master.end();
    await require('../services/tenantResolver').closeAllTenantPools();
  }
}
module.exports = {
  provisionFromCli
};
