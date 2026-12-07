const express = require('express');
const { pool } = require('../db');
const auth = require('../middleware/auth');
const { requirePermission } = require('../middleware/permissions');
const { parsePagination, buildSearchFilter } = require('../utils/pagination');
const { AppError } = require('../utils/errors');
const { validate } = require('../middleware/validate');
const { referrerCreateSchema, referrerUpdateSchema } = require('../validation/schemas');
const { audit } = require('../middleware/audit');
const { changePrices, inTransaction, effectivePrices } = require('../services/referrerPrices');
const { sanitizeBody } = require('../middleware/sanitize');

const router = express.Router();
const TABLE = 'referring_entities';
function activePool(req){ return req.tenantPool || pool; }

// LIST
router.get('/', auth, requirePermission('referrers','read'), async (req,res,next)=>{
  try {
    const { limit, offset } = parsePagination(req.query);
    let { clause, params } = buildSearchFilter(req.query.search,['name','entity_type','specialty','email','contact_name','phone_number','contact_phone']);
    const digits = String(req.query.search || '').replace(/\D/g,'');
    if (digits && /^[+\d\s()-]+$/.test(req.query.search)) {
      params.push(`%${digits}%`);
      const phoneClause = `regexp_replace(COALESCE(phone_number,''),'[^0-9]','','g') LIKE $${params.length} OR regexp_replace(COALESCE(contact_phone,''),'[^0-9]','','g') LIKE $${params.length}`;
      clause = clause ? `(${clause} OR ${phoneClause})` : `(${phoneClause})`;
    }
    let base='FROM '+TABLE;
    const conditions = clause ? [clause] : [];
    if (req.query.entity_type) {
      if (!['Médico','Institución','Particular'].includes(req.query.entity_type)) return next(new AppError(400,'Tipo inválido','INVALID_TYPE'));
      if (req.query.entity_type === 'Particular') conditions.push("LOWER(TRIM(name))='particular'");
      else { params.push(req.query.entity_type); conditions.push(`entity_type=$${params.length} AND LOWER(TRIM(name))<>'particular'`); }
    }
    if (conditions.length) base += ' WHERE '+conditions.join(' AND ');
    const rowsQ = `SELECT * ${base} ORDER BY (LOWER(name)='particular') DESC, created_at DESC, id ASC LIMIT $${params.length+1} OFFSET $${params.length+2}`;
    const cntQ  = `SELECT COUNT(*)::int AS total ${base}`;
    const [r,c] = await Promise.all([
      activePool(req).query(rowsQ,[...params,limit,offset]),
      activePool(req).query(cntQ,params)
    ]);
    res.json({ data: r.rows, page:{ limit, offset, total: c.rows[0].total }});
  } catch(e){ console.error('[REFERRER_LIST_FAIL]', e); next(new AppError(500,'Error listando referentes','REFERRER_LIST_FAIL')); }
});

// COUNTS (colocar antes de rutas paramétricas para evitar captura por /:id)
router.get('/count', auth, requirePermission('referrers','read'), async (req,res,next)=>{
  try {
    const { rows } = await activePool(req).query(`SELECT COUNT(*)::int AS total FROM ${TABLE}`);
    res.json({ total: rows[0].total });
  } catch(e){ console.error('[REFERRER_COUNT_FAIL]', e); next(new AppError(500,'Error contando referentes','REFERRER_COUNT_FAIL')); }
});
router.get('/count/all', auth, requirePermission('referrers','read'), async (req,res,next)=>{
  try {
    const { rows } = await activePool(req).query(`SELECT COUNT(*)::int AS total FROM ${TABLE}`);
    res.json({ total: rows[0].total });
  } catch(e){ console.error('[REFERRER_COUNT_FAIL]', e); next(new AppError(500,'Error contando referentes','REFERRER_COUNT_FAIL')); }
});

// Capabilities use the same authorization source as mutations.
router.get('/access', auth, async (req,res,next) => {
  try {
    const permitted = (module,action) => new Promise((resolve,reject) => requirePermission(module,action)(req,res,err => !err ? resolve(true) : err.status===403 ? resolve(false) : reject(err)));
    const permissions = {};
    for (const action of ['read','create','update','delete','manage_portal']) permissions[action] = await permitted('referrers',action);
    permissions.newQuote = await permitted('quotes','create');
    res.json(permissions);
  } catch (error) { next(error); }
});
router.get('/:id/prices', auth, requirePermission('referrers','read'), async (req,res,next) => {
  try { res.json(await effectivePrices(activePool(req),req.params.id)); } catch(error) { next(error); }
});
router.put('/:id/prices/:type/:itemId', auth, requirePermission('referrers','update'), async (req,res,next) => {
  try {
    const change = { type:req.params.type, itemId:req.params.itemId, price:req.body.price };
    if (Object.hasOwn(req.body,'expectedPrice')) change.expectedPrice=req.body.expectedPrice;
    const result = await inTransaction(activePool(req),client=>changePrices(client,req.params.id,[change],{checkExpected:true,actorId:req.user?.id}));
    res.json(result);
  } catch(error) { next(error); }
});
// A null price removes only the requested override; the inherited price remains intact.
router.delete('/:id/prices/:type/:itemId', auth, requirePermission('referrers','update'), async (req,res,next) => {
  try {
    const change={type:req.params.type,itemId:req.params.itemId,price:null};
    if (Object.hasOwn(req.body||{},'expectedPrice')) change.expectedPrice=req.body.expectedPrice;
    res.json(await inTransaction(activePool(req),client=>changePrices(client,req.params.id,[change],{checkExpected:true,actorId:req.user?.id})));
  } catch(error) { next(error); }
});

// CREATE
router.post('/', auth, requirePermission('referrers','create'), sanitizeBody(['name','entity_type','specialty','email','phone_number','address','contact_name','contact_phone','social_media','listaprecios']), validate(referrerCreateSchema), audit('create','referrer', (req,r)=>r.locals?.createdId, (req)=>({ body: req.body })), async (req,res,next)=>{
  const { name, entity_type, specialty, email, phone_number, address, contact_name, contact_phone, social_media, listaprecios } = req.body || {};
  try {
    const { rows } = await activePool(req).query(
      `INSERT INTO ${TABLE}(name, entity_type, specialty, email, phone_number, address, contact_name, contact_phone, social_media, listaprecios) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`,
      [name, entity_type||null, specialty||null, email||null, phone_number||null, address||null, contact_name||null, contact_phone||null, social_media||null, listaprecios||null]
    );
    const created = rows[0];
    res.locals.createdId = created.id;
    res.status(201).json(created);
  } catch(e){
    console.error('[REFERRER_CREATE_FAIL]', e);
    if (e.code === '23505') return next(new AppError(409,'Ya existe un referente con ese nombre','REFERRER_DUPLICATE'));
    next(new AppError(500,'Error creando referente','REFERRER_CREATE_FAIL'));
  }
});
// READ ONE
router.get('/:id', auth, requirePermission('referrers','read'), async (req,res,next)=>{
  try {
    const { rows } = await activePool(req).query(`SELECT * FROM ${TABLE} WHERE id=$1`,[req.params.id]);
    if(!rows[0]) return next(new AppError(404,'Referente no encontrado','REFERRER_NOT_FOUND'));
    res.json(rows[0]);
  } catch(e){ console.error('[REFERRER_GET_FAIL]', e); next(new AppError(500,'Error obteniendo referente','REFERRER_GET_FAIL')); }
});

// UPDATE
router.put('/:id', auth, requirePermission('referrers','update'), sanitizeBody(['name','entity_type','specialty','email','phone_number','address','contact_name','contact_phone','social_media','listaprecios']), validate(referrerUpdateSchema), audit('update','referrer', req=>req.params.id, (req)=>({ body: req.body })), async (req,res,next)=>{
  try {
    const { rows: baseRows } = await activePool(req).query(`SELECT name FROM ${TABLE} WHERE id=$1`,[req.params.id]);
    if(!baseRows[0]) return next(new AppError(404,'Referente no encontrado','REFERRER_NOT_FOUND'));
    const isParticular = (baseRows[0].name||'').trim().toLowerCase()==='particular';
    const allowed = ['name','entity_type','specialty','email','phone_number','address','contact_name','contact_phone','social_media','listaprecios'];
    const sets=[]; const vals=[];
    allowed.forEach(f=>{
      if(Object.prototype.hasOwnProperty.call(req.body,f)){
        if (isParticular && f!=='listaprecios') return; // proteger
        sets.push(`${f}=$${sets.length+1}`); vals.push(req.body[f]);
      }
    });
    if(!sets.length) return next(new AppError(400,'Nada para actualizar o campos protegidos','NO_UPDATE_FIELDS'));
    vals.push(req.params.id);
    const { rows } = await activePool(req).query(`UPDATE ${TABLE} SET ${sets.join(', ')} WHERE id=$${vals.length} RETURNING *`, vals);
    res.json(rows[0]);
  } catch(e){
    console.error('[REFERRER_UPDATE_FAIL]', e);
    if (e.code === '23505') return next(new AppError(409,'Ya existe un referente con ese nombre','REFERRER_DUPLICATE'));
    next(new AppError(500,'Error actualizando referente','REFERRER_UPDATE_FAIL'));
  }
});

// DELETE
router.delete('/:id', auth, requirePermission('referrers','delete'), audit('delete','referrer', req=>req.params.id), async (req,res,next)=>{
  try {
    await inTransaction(activePool(req), async client => {
      const { rows } = await client.query('SELECT name FROM referring_entities WHERE id=$1 FOR UPDATE',[req.params.id]);
      if (!rows[0]) throw new AppError(404,'Referente no encontrado','REFERRER_NOT_FOUND');
      if (rows[0].name.trim().toLowerCase()==='particular') throw new AppError(400,"El referente 'Particular' no puede eliminarse",'REFERRER_PROTECTED');
      const linked = await client.query('SELECT 1 FROM work_orders WHERE referring_entity_id=$1 UNION ALL SELECT 1 FROM quotes WHERE referring_entity_id=$1 LIMIT 1',[req.params.id]);
      if (linked.rows.length) throw new AppError(409,'Este referente tiene órdenes o cotizaciones. Se conserva para proteger su historial.','REFERRER_IN_USE');
      await client.query('DELETE FROM referring_entities WHERE id=$1',[req.params.id]);
    });
    res.status(204).send();
  } catch(e){ if(e instanceof AppError) return next(e); if(e.code==='23503') return next(new AppError(409,'El referente tiene registros asociados','REFERRER_IN_USE')); next(new AppError(500,'Error eliminando referente','REFERRER_DELETE_FAIL')); }
});

module.exports = router;
