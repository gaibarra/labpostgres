#!/usr/bin/env node
// Credentials are read from a private file, never CLI password arguments or logs.
const fs = require('node:fs'),
  path = require('node:path'),
  crypto = require('node:crypto');
require('dotenv').config({
  path: path.resolve(__dirname, '../../.env'),
  quiet: true
});
require('dotenv').config({
  path: '/etc/labg40/platform-api.env',
  quiet: true
});
const {
  db,
  transaction,
  audit
} = require('../platform/db');
const {
  seal,
  base32,
  hash
} = require('../platform/security');
async function run() {
  const input = process.argv[2];
  if (!input) throw new Error('Uso: node server/scripts/bootstrapPlatformOwner.js /ruta/privada/owner.json (modo 0600)');
  const stat = fs.statSync(input);
  if ((stat.mode & 0o077) !== 0) throw new Error('El archivo debe tener permisos 0600');
  const configuredOwner = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../deploy/platform-owner.json'), 'utf8'));
  const {
    email = configuredOwner.email,
    password
  } = JSON.parse(fs.readFileSync(input, 'utf8'));
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || typeof password !== 'string' || password.length < 14) throw new Error('Correo válido y contraseña de al menos 14 caracteres requeridos');
  const secret = base32(crypto.randomBytes(20)),
    recovery = Array.from({
      length: 10
    }, () => crypto.randomBytes(12).toString('hex'));
  const passwordHash = await require('bcryptjs').hash(password, 12);
  const out = path.join(path.dirname(input), 'labg40-owner-recovery.json');
  const sealed = seal(secret);
  const recoveryFile = JSON.stringify({
    email,
    totp_uri: `otpauth://totp/LabG40:${encodeURIComponent(email)}?secret=${secret}&issuer=LabG40`,
    recovery_codes: recovery
  }, null, 2);
  fs.writeFileSync(out, recoveryFile, {
    mode: 0o600,
    flag: 'wx'
  });
  try {
    await transaction(db(), async c => {
      if ((await c.query('SELECT 1 FROM platform_owners')).rowCount) throw new Error('Ya existe un propietario. No se reemplaza su cuenta.');
      const row = (await c.query('INSERT INTO platform_owners(email,password_hash,totp_secret,recovery_hashes) VALUES($1,$2,$3,$4) RETURNING id', [email.toLowerCase(), passwordHash, sealed, JSON.stringify(recovery.map(hash))])).rows[0];
      await audit(c, row.id, 'owner.bootstrap', row.id);
    });
  } catch (error) {
    fs.unlinkSync(out);
    throw error;
  }
  console.log('Cuenta creada. Configura tu autenticador con el archivo privado:', out);
  console.log('Guarda los códigos de recuperación fuera del servidor y elimina los archivos de alta.');
}
run().catch(e => {
  console.error(e.code || e.message);
  process.exitCode = 1;
}).finally(() => db().end());
