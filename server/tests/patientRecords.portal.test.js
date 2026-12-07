const { randomUUID } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { userInfo } = require('node:os');
const path = require('node:path');
const express = require('express');
const cookieParser = require('cookie-parser');
const request = require('supertest');
const { Pool } = require('pg');
const { numericValue, projectResults, getPatientHistory } = require('../services/patientHistory');
const { issueAccess, startSession, sessionPatient, revokeAccess } = require('../services/patientPortal');
const { archivePatient, deletePatient, createOrderForActivePatient } = require('../services/patientRecords');
const { createPatientPortalRouter } = require('../routes/patientPortal');
const { createPatientSchema } = require('../validation/schemas');

test('historical values are never parsed partially or replaced with current units', () => {
  expect(numericValue('4,5')).toBe(4.5);
  for(const v of ['12 positivo','<5','5-10','',null]) expect(numericValue(v)).toBe(null);
  const rows=projectResults([{id:'o',order_date:'2026-01-01',results:{s:[{parametroId:'p',valor:'12 positivo'},{parametroId:'q',valor:'2,50',unidad:'mg/dL',valorReferencia:'1–4'}]}}],[{id:'s',name:'Estudio actual'}],[{id:'p',name:'Parámetro',unit:'unidad nueva'}]);
  expect(rows[0].result).toBe('12 positivo');expect(rows[0].unit).toBe(null);expect(rows[0].seriesKey).toBe(null);
  expect(rows[1].result).toBe('2,50');expect(rows[1].numericValue).toBe(2.5);expect(rows[1].refRange).toBe('1–4');
});
test('patient validation rejects future dates and invalid phones while accepting empty contact fields',()=>{
  expect(()=>createPatientSchema.parse({body:{full_name:'Paciente Prueba',date_of_birth:'2999-01-01'}})).toThrow();
  expect(()=>createPatientSchema.parse({body:{full_name:'Paciente Prueba',phone_number:'abc'}})).toThrow();
  expect(createPatientSchema.parse({body:{full_name:'Paciente Prueba',email:null,phone_number:null}}).body.email).toBe(null);
});
const host=process.env.PATIENT_TEST_PGHOST;
describe.skipIf(!host)('patient records and portal with isolated PostgreSQL',()=>{
  let admin,db,other,staffApp;
  const database=`patient_records_${process.pid}`, second=`patient_other_${process.pid}`;
  const patientId=randomUUID(), otherPatient=randomUUID(), actor=randomUUID(), studyId=randomUUID(), paramId=randomUUID();
  const migration=readFileSync(path.resolve(__dirname,'../../sql/tenant_migrations/022_patient_records_and_portal.sql'),'utf8');
  const options={host,port:Number(process.env.PATIENT_TEST_PGPORT||55469),user:userInfo().username};
  async function setup(pool){
    await pool.query(`CREATE TABLE patients(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),full_name text,date_of_birth date,sex text,email text,phone text,phone_number text,address text,contact_name text,contact_phone text,clinical_history text,created_at timestamptz DEFAULT now());
      CREATE TABLE work_orders(id uuid PRIMARY KEY,patient_id uuid REFERENCES patients(id) ON DELETE CASCADE,folio text,status text,order_date timestamptz,results jsonb);
      CREATE TABLE payments(id uuid PRIMARY KEY,patient_id uuid REFERENCES patients(id) ON DELETE SET NULL);
      CREATE TABLE analysis(id uuid PRIMARY KEY,name text,code text);
      CREATE TABLE analysis_parameters(id uuid PRIMARY KEY,name text,analysis_id uuid);
      CREATE TABLE lab_configuration(lab_info jsonb,regional_settings jsonb,created_at timestamptz DEFAULT now());
      INSERT INTO lab_configuration VALUES('{"name":"Laboratorio de prueba"}','{"timeZone":"America/Hermosillo"}',now());
      CREATE TABLE roles_permissions(role_name text PRIMARY KEY,permissions jsonb);
      INSERT INTO roles_permissions VALUES('Lectura','{"patients":["read"]}'),('Sin acceso','{}');`);
    await pool.query('BEGIN');await pool.query(migration);await pool.query('COMMIT');
    await pool.query('INSERT INTO patients(id,full_name,date_of_birth,sex) VALUES($1,$2,$3,$4),($5,$6,$3,$4)',[patientId,'Paciente Principal','1990-01-01','F',otherPatient,'Otro Paciente']);
    await pool.query('INSERT INTO analysis VALUES($1,$2,$3)',[studyId,'Nombre actual','PRUEBA']);
    await pool.query('INSERT INTO analysis_parameters VALUES($1,$2,$3)',[paramId,'Parámetro actual',studyId]);
    for(const [status,id] of [['Reportada',randomUUID()],['Pendiente',randomUUID()],['Concluida',randomUUID()],['Entregada',randomUUID()]]){
      const results={[studyId]:[{parametroId:paramId,valor:'2,50',unit:'mg/dL',reference_range_text:'1–4',parameter_name:'Nombre original',study_name:'Estudio original',snapshot_version:1}]};
      await pool.query('INSERT INTO work_orders VALUES($1,$2,$3,$4,$5,$6)',[id,patientId,status,status,'2026-01-01T12:00:00Z',JSON.stringify(results)]);
    }
  }
  beforeAll(async()=>{
    if(!host.startsWith('/tmp/labg40-patients-pg.'))throw new Error('Disposable cluster required');
    admin=new Pool({...options,database:'postgres'});
    await admin.query(`CREATE DATABASE ${database}`);await admin.query(`CREATE DATABASE ${second}`);
    db=new Pool({...options,database});other=new Pool({...options,database:second});await setup(db);await setup(other);
    const overrides={'../db':{pool:db},'../middleware/auth':(req,res,next)=>next(),'../middleware/audit':{audit:()=> (req,res,next)=>next()}};
    const cached=[];
    for(const [name,exports]of Object.entries(overrides)){const filename=require.resolve(name);cached.push([filename,require.cache[filename]]);require.cache[filename]={id:filename,filename,loaded:true,exports};}
    const permissionsPath=require.resolve('../middleware/permissions'),patientsPath=require.resolve('../routes/patients');
    cached.push([permissionsPath,require.cache[permissionsPath]],[patientsPath,require.cache[patientsPath]]);delete require.cache[permissionsPath];delete require.cache[patientsPath];
    const router=require('../routes/patients');
    staffApp=express();staffApp.use(express.json());staffApp.use((req,res,next)=>{req.user={id:actor,role:req.headers['x-test-role']||'Administrador'};req.auth={tenant_id:database};req.tenantPool=db;next();});staffApp.use('/patients',router);staffApp.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message,code:err.code}));
    for(const [filename,value]of cached){if(value)require.cache[filename]=value;else delete require.cache[filename];}
  });
  afterAll(async()=>{if(db)await db.end();if(other)await other.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${database}`);await admin.query(`DROP DATABASE IF EXISTS ${second}`);await admin.end();}});
  test('migration is repeatable and replaces destructive foreign keys',async()=>{
    await db.query('BEGIN');await db.query(migration);await db.query('COMMIT');
    const {rows}=await db.query("SELECT confdeltype FROM pg_constraint WHERE confrelid='patients'::regclass AND contype='f'");
    expect(rows.every(r=>r.confdeltype==='r')).toBe(true);
    await expect(deletePatient(db,patientId)).rejects.toMatchObject({status:409,code:'PATIENT_HAS_RECORDS'});
    expect((await db.query('SELECT COUNT(*)::int AS n FROM work_orders WHERE patient_id=$1',[patientId])).rows[0].n).toBe(4);
  });
  test('read-only and denied roles cannot mutate or bypass history permissions',async()=>{
    for(const action of ['post','put','delete','patch']){
      const url=action==='post'?'/patients':action==='patch'?`/patients/${patientId}/archive`:`/patients/${patientId}`;
      expect((await request(staffApp)[action](url).set('x-test-role','Lectura').send({full_name:'Prueba',archived:true})).status).toBe(403);
    }
    expect((await request(staffApp).get(`/patients/${patientId}/history`).set('x-test-role','Sin acceso')).status).toBe(403);
    expect((await request(staffApp).post(`/patients/${patientId}/portal-access`).set('x-test-role','Lectura')).status).toBe(403);
  });
  test('updates can erase both phone aliases and optional fields; empty pagination retains total',async()=>{
    await db.query("UPDATE patients SET phone='1234567890',phone_number='1234567890',address='Domicilio' WHERE id=$1",[otherPatient]);
    const response=await request(staffApp).put(`/patients/${otherPatient}`).send({phone_number:null,address:null});
    expect(response.status).toBe(200);expect(response.body.phone_number).toBe(null);expect(response.body.phone).toBe(null);expect(response.body.address).toBe(null);
    const list=await request(staffApp).get('/patients?page=999&pageSize=15');expect(list.status).toBe(200);expect(list.body.meta.total).toBe(2);
    const recordSearch=await request(staffApp).get('/patients?search=P000001');expect(recordSearch.status).toBe(200);expect(recordSearch.body.data.map(p=>p.id)).toEqual([patientId]);
    const duplicates=await request(staffApp).get('/patients/duplicates').query({name:'paciente principal',dob:'1990-01-01'});expect(duplicates.body).toHaveLength(1);
  });
  test('new orders cannot be created for an archived patient',async()=>{
    await archivePatient(db,otherPatient,true,actor);
    const sql='INSERT INTO work_orders(id,patient_id,folio,status,order_date) VALUES($1,$2,$3,$4,now()) RETURNING id';
    const values=[randomUUID(),otherPatient,'TEST','Pendiente'];
    await expect(createOrderForActivePatient(db,otherPatient,sql,values)).rejects.toMatchObject({status:409,code:'PATIENT_ARCHIVED'});
    await archivePatient(db,otherPatient,false,actor);
    const result=await createOrderForActivePatient(db,otherPatient,sql,values);expect(result.rows[0].id).toBe(values[0]);
    await db.query('DELETE FROM work_orders WHERE id=$1',[values[0]]);
  });
  test('published history preserves recorded metadata and excludes drafts and another patient',async()=>{
    const history=await getPatientHistory(db,patientId,{publicView:true});expect(history.orders).toHaveLength(2);expect(history.results).toHaveLength(2);
    expect(history.results[0]).toMatchObject({parameterName:'Nombre original',studyName:'Estudio original',unit:'mg/dL',refRange:'1–4',result:'2,50'});
    expect(history.patient).not.toHaveProperty('clinical_history');
    expect((await getPatientHistory(db,otherPatient,{publicView:true})).results).toEqual([]);
  });
  test('access requires code, stores only hashes, and revocation invalidates existing sessions',async()=>{
    const access=await issueAccess(db,patientId,actor);expect(access.code).toMatch(/^\d{8}$/);
    const stored=(await db.query('SELECT * FROM patient_portal_access WHERE id=$1',[access.id])).rows[0];expect(stored.token_hash).not.toBe(access.token);expect(stored.code_hash).not.toBe(access.code);
    await expect(startSession(db,access.token,'00000000')).rejects.toMatchObject({status:401});
    const session=await startSession(db,access.token,access.code);expect(await sessionPatient(db,session)).toBe(patientId);
    await expect(sessionPatient(other,session)).rejects.toMatchObject({status:401});
    await revokeAccess(db,patientId,actor);await expect(sessionPatient(db,session)).rejects.toMatchObject({status:401});
  });
  test('locks repeated invalid codes and enforces invitation and session expiry',async()=>{
    const access=await issueAccess(db,patientId,actor);
    for(let i=0;i<5;i++)await expect(startSession(db,access.token,'00000000')).rejects.toMatchObject({status:401});
    await expect(startSession(db,access.token,access.code)).rejects.toMatchObject({status:401});
    const fresh=await issueAccess(db,patientId,actor);const session=await startSession(db,fresh.token,fresh.code);
    await db.query("UPDATE patient_portal_sessions SET expires_at=now()-interval '1 second'");await expect(sessionPatient(db,session)).rejects.toMatchObject({status:401});
    await db.query("UPDATE patient_portal_access SET expires_at=now()-interval '1 second' WHERE id=$1",[fresh.id]);await expect(startSession(db,fresh.token,fresh.code)).rejects.toMatchObject({status:401});
  });
  test('archive preserves results, revokes access and restores without reactivating links',async()=>{
    const access=await issueAccess(db,patientId,actor);const session=await startSession(db,access.token,access.code);
    await archivePatient(db,patientId,true,actor);await expect(sessionPatient(db,session)).rejects.toMatchObject({status:401});await expect(issueAccess(db,patientId,actor)).rejects.toMatchObject({status:404});
    expect((await getPatientHistory(db,patientId)).results).toHaveLength(3);
    await archivePatient(db,patientId,false,actor);await expect(startSession(db,access.token,access.code)).rejects.toMatchObject({status:401});
  });
  test('public HTTP routes authenticate with a scoped cookie and ignore supplied patient IDs',async()=>{
    const app=express();app.use(express.json());app.use(cookieParser());app.use('/api/patient-portal',createPatientPortalRouter(tenant=>tenant==='a'?db:other));app.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
    const agent=request.agent(app);const access=await issueAccess(db,patientId,actor);
    expect((await agent.get('/api/patient-portal/a/history')).status).toBe(401);
    const login=await agent.post('/api/patient-portal/a/session').send({token:access.token,code:access.code});expect(login.status).toBe(200);expect(login.headers['set-cookie'][0]).toContain('HttpOnly');expect(login.headers['set-cookie'][0]).toContain('SameSite=Strict');
    const history=await agent.get('/api/patient-portal/a/history').query({patientId:otherPatient});expect(history.status).toBe(200);expect(history.body.patient.id).toBe(patientId);expect(history.headers['cache-control']).toBe('no-store');
    expect((await agent.get('/api/patient-portal/b/history')).status).toBe(401);
    expect((await agent.delete('/api/patient-portal/a/session')).status).toBe(204);expect((await agent.get('/api/patient-portal/a/history')).status).toBe(401);
  });
});
