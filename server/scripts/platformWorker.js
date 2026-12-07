#!/usr/bin/env node
require('dotenv').config({
  path: require('path').resolve(__dirname, '../../.env'),
  quiet: true
});
(async () => {
  if (process.env.PLATFORM_ENABLED !== '1') throw new Error('PLATFORM_ENABLED debe ser 1');
  await require('../platform/worker').run();
})().catch(e => {
  console.error('[platform-worker]', e.code || 'WORKER_FAILED');
  process.exitCode = 1;
}).finally(async () => {
  await require('../platform/db').db().end();
  await require('../services/tenantResolver').closeAllTenantPools();
});
