const {Pool}=require('pg');
const {randomUUID}=require('crypto');
const {userInfo}=require('os');
const {readFileSync}=require('fs');
const path=require('path');
const express=require('express');
const request=require('supertest');
const host=process.env.REFERRER_TEST_PGHOST;
describe.skipIf(!host)('marketing and CRM on isolated laboratory databases',()=>{
 let admin,db,other,app;const name=`marketing_test_${process.pid}`,otherName=`marketing_other_${process.pid}`,actor=randomUUID(),campaign=randomUUID(),referrer=randomUUID(),patient=randomUUID(),quote=randomUUID(),cache=[];
 const payload=(changes={})=>({name:'Clínica de prueba',audience:'institucion',...changes});
 const api=()=>request(app);
 beforeAll(async()=>{
  if(!host.startsWith('/tmp/labg40-referrers-pg.'))throw new Error('Disposable cluster required');
  const opts={host,port:55479,user:userInfo().username};admin=new Pool({...opts,database:'postgres'});
  await admin.query(`CREATE DATABASE ${name}`);await admin.query(`CREATE DATABASE ${otherName}`);
  db=new Pool({...opts,database:name});other=new Pool({...opts,database:otherName});
  for(const pool of [db,other]) {
   await pool.query(`CREATE TABLE users(id uuid PRIMARY KEY,full_name text,email text,is_active boolean DEFAULT true);
    CREATE TABLE roles_permissions(role_name text,permissions jsonb);
    INSERT INTO roles_permissions VALUES('Consulta','{"marketing":["access_marketing_tools"]}');
    CREATE TABLE referring_entities(id uuid PRIMARY KEY,name text);
    CREATE TABLE patients(id uuid PRIMARY KEY,first_name text,last_name text,created_at timestamptz DEFAULT now());
    CREATE TABLE quotes(id uuid PRIMARY KEY,quote_number text,subject text);
    CREATE TABLE ad_campaigns(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,platform text,status text,budget numeric,start_date date,end_date date,objectives text,notes text,kpis jsonb,created_at timestamptz DEFAULT now());
    CREATE TABLE social_media_posts(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),content text,platform text,publish_date_time timestamptz,status text,engagement jsonb,created_at timestamptz DEFAULT now());
    CREATE TABLE email_campaigns(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,send_date_time timestamptz,status text);
    CREATE TABLE web_content(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),title text,author text,publish_date date,content text,status text,category text,tags text,created_at timestamptz DEFAULT now());
    CREATE TABLE seo_keywords(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),keyword text,target_url text,volume text,difficulty text,position text,notes text,created_at timestamptz DEFAULT now());
    CREATE TABLE loyalty_programs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text,status text);
    CREATE TABLE loyalty_program_levels(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),program_id uuid,name text);
    CREATE TABLE loyalty_participants(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),program_id uuid,patient_id uuid,current_level_id uuid,created_at timestamptz DEFAULT now());
    CREATE TABLE system_audit_logs(id uuid DEFAULT gen_random_uuid(),action text,entity text,entity_id text,performed_by uuid,details jsonb);`);
   await pool.query(readFileSync(path.resolve(__dirname,'../../sql/tenant_migrations/026_marketing_crm.sql'),'utf8'));
   await pool.query('INSERT INTO users(id,full_name) VALUES($1,$2)',[actor,'Equipo de prueba']);
  }
  const auth=(req,res,next)=>{req.user={id:actor,role:req.headers['x-readonly']?'Consulta':'Administrador'};req.auth={tenant_id:req.headers['x-other']?'other':'main'};next();};auth.requireAuth=auth;
  for(const [name,exports]of Object.entries({'../db':{pool:db},'../middleware/auth':auth,'../services/tenantResolver':{}})) {const id=require.resolve(name);cache.push([id,require.cache[id]]);require.cache[id]={id,filename:id,loaded:true,exports};}
  app=express();app.use(express.json());app.use((req,res,next)=>{req.tenantPool=req.headers['x-other']?other:db;next();});app.use('/marketing',require('../routes/marketing'));
  app.use((e,req,res,next)=>res.status(e.status||500).json({error:e.message,code:e.code,details:e.details}));
 });
 beforeEach(async()=>{
  await db.query('TRUNCATE marketing_tasks,marketing_activities,marketing_leads,ad_campaigns,referring_entities,patients,quotes,web_content,social_media_posts,seo_keywords,system_audit_logs CASCADE');
  await db.query("INSERT INTO ad_campaigns(id,name,platform,status,budget) VALUES($1,'Campaña local','Google Ads','Activa',1500)",[campaign]);
  await db.query("INSERT INTO referring_entities VALUES($1,'Referente de prueba')",[referrer]);await db.query("INSERT INTO patients(id,first_name,last_name) VALUES($1,'Paciente','Prueba')",[patient]);await db.query("INSERT INTO quotes VALUES($1,'C-001','Convenio de prueba')",[quote]);
 });
 afterAll(async()=>{await db?.end();await other?.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);await admin.query(`DROP DATABASE IF EXISTS ${otherName} WITH (FORCE)`);await admin.end();}for(const [id,value]of cache){if(value)require.cache[id]=value;else delete require.cache[id];}});
 test('create, search, edit, link quotation and close a commercial opportunity',async()=>{
  const created=await api().post('/marketing/crm/leads').send(payload({email:'Contact@example.test',owner_id:actor,campaign_id:campaign,referring_entity_id:referrer,quote_id:quote})).expect(201);
  expect(created.body.email).toBe('contact@example.test');
  const found=await api().get('/marketing/crm/leads?search=contact&audience=institucion').expect(200);expect(found.body.meta.total).toBe(1);
  const updated=await api().put(`/marketing/crm/leads/${created.body.id}`).send({...created.body,expected_version:1,stage:'ganado',close_reason:'Convenio firmado',agreement_terms:'Tarifas en cotización C-001',agreement_start:'2026-12-01',agreement_end:'2027-12-01'}).expect(200);
  expect(updated.body.revision).toBe(2);expect(updated.body.closed_at).toBeTruthy();
  const detail=await api().get(`/marketing/crm/leads/${created.body.id}`).expect(200);expect(detail.body.activities).toHaveLength(2);
 });
 test('concurrent duplicate captures produce one lead',async()=>{
  const responses=await Promise.all([api().post('/marketing/crm/leads').send(payload({email:'same@example.test'})),api().post('/marketing/crm/leads').send(payload({email:'SAME@example.test'}))]);
  expect(responses.map(r=>r.status).sort()).toEqual([201,409]);
 });
 test('duplicate phones are normalized and identified',async()=>{
  await api().post('/marketing/crm/leads').send(payload({phone:'55 1234 5678'})).expect(201);
  const res=await api().post('/marketing/crm/leads').send(payload({phone:'5512345678'})).expect(409);expect(res.body.code).toBe('CRM_DUPLICATE');expect(res.body.details.id).toBeTruthy();
 });
 test('stale updates never overwrite the latest version',async()=>{
  const {body:lead}=await api().post('/marketing/crm/leads').send(payload()).expect(201);
  await api().put(`/marketing/crm/leads/${lead.id}`).send({...lead,expected_version:1,stage:'contactado'}).expect(200);
  await api().put(`/marketing/crm/leads/${lead.id}`).send({...lead,expected_version:1,name:'Stale'}).expect(409);
  expect((await api().get(`/marketing/crm/leads/${lead.id}`)).body.lead.name).toBe(lead.name);
 });
 test('tasks retain owners, become overdue and complete exactly once',async()=>{
  const {body:lead}=await api().post('/marketing/crm/leads').send(payload()).expect(201);
  const {body:task}=await api().post(`/marketing/crm/leads/${lead.id}/tasks`).send({title:'Llamar al contacto',due_at:new Date(Date.now()-86400000).toISOString(),owner_id:actor}).expect(201);
  expect((await api().get('/marketing/growth-metrics')).body.tasks.overdue).toBe(1);
  await api().post(`/marketing/crm/tasks/${task.id}/complete`).send({}).expect(200);await api().post(`/marketing/crm/tasks/${task.id}/complete`).send({}).expect(200);
  const detail=(await api().get(`/marketing/crm/leads/${lead.id}`)).body;expect(detail.activities.filter(a=>a.kind==='tarea_completada')).toHaveLength(1);
  expect((await api().get('/marketing/crm/tasks')).body).toHaveLength(0);
 });
 test('activity errors do not mutate a missing lead',async()=>{
  await api().post(`/marketing/crm/leads/${randomUUID()}/activities`).send({kind:'nota',description:'Nota de prueba'}).expect(404);
  await api().post('/marketing/crm/leads/not-an-id/tasks').send({}).expect(400);
 });
 test('commercial closure, permission evidence and agreement dates are validated',async()=>{
  for(const change of [{stage:'ganado'},{stage:'perdido'},{contact_permission:'autorizado'},{agreement_start:'2026-12-10',agreement_end:'2026-01-01'},{estimated_value:-1},{source_url:'javascript:alert(1)'},{referring_entity_id:randomUUID()},{patient_id:patient}])await api().post('/marketing/crm/leads').send(payload(change)).expect(400);
 });
 test('read-only roles may inspect the CRM but cannot mutate it',async()=>{
  await api().get('/marketing/crm/leads').set('x-readonly','1').expect(200);
  await api().post('/marketing/crm/leads').set('x-readonly','1').send(payload()).expect(403);
  const access=(await api().get('/marketing/access').set('x-readonly','1')).body;expect(access.manage_campaigns).toBe(false);
 });
 test('laboratories cannot read or write each other’s leads or links',async()=>{
  const {body:lead}=await api().post('/marketing/crm/leads').send(payload()).expect(201);
  await api().get(`/marketing/crm/leads/${lead.id}`).set('x-other','1').expect(404);
  await api().put(`/marketing/crm/leads/${lead.id}`).set('x-other','1').send({...lead,expected_version:1}).expect(404);
  await api().post('/marketing/crm/leads').set('x-other','1').send(payload({campaign_id:campaign})).expect(400);
 });
 test('KPIs use a lead cohort, exclude patients and never fabricate acquisition costs',async()=>{
  await api().post('/marketing/crm/leads').send(payload({campaign_id:campaign,source:'google_ads',stage:'ganado',close_reason:'Acuerdo confirmado'})).expect(201);
  await api().post('/marketing/crm/leads').send(payload({name:'Otra oportunidad',audience:'particular'})).expect(201);
  const {body}=await api().get('/marketing/growth-metrics').expect(200);expect(body.cohort).toMatchObject({leads:2,won:1,conversion_rate:50});expect(body.external.cpl).toBeNull();expect(body.campaigns[0].leads).toBe(1);
  await api().get('/marketing/growth-metrics?from=wrong').expect(400);
 });
 test('empty cohorts have no conversion percentage',async()=>{expect((await api().get('/marketing/growth-metrics').expect(200)).body.cohort).toMatchObject({leads:0,conversion_rate:null});});
 test('legacy marketing reads now use the active laboratory database',async()=>{
  await db.query("INSERT INTO social_media_posts(content,status) VALUES('Private tenant content','Borrador')");
  expect((await api().get('/marketing/social-posts').expect(200)).body).toHaveLength(1);expect((await api().get('/marketing/social-posts').set('x-other','1').expect(200)).body).toHaveLength(0);
 });
 test('campaign attribution metadata is persisted atomically and invalid budgets rejected',async()=>{
  const input={name:'Nueva campaña',platform:'Google Ads',start_date:'2026-12-01',budget:500,landing_url:'https://example.test/servicios',utm_source:'google',utm_medium:'cpc',utm_campaign:'local'};
  const {body}=await api().post('/marketing/ad-campaigns').send(input).expect(201);expect(body.utm_campaign).toBe('local');
  const updated=await api().put(`/marketing/ad-campaigns/${body.id}`).send({...input,budget:600,utm_campaign:'local-2'}).expect(200);expect(updated.body.utm_campaign).toBe('local-2');
  await api().post('/marketing/ad-campaigns').send({...input,budget:-1}).expect(400);await api().post('/marketing/ad-campaigns').send({...input,end_date:'2026-01-01'}).expect(400);
 });
 test('editorial brief persists on create/update and URLs are constrained',async()=>{
  const {body}=await api().post('/marketing/seo/content').send({title:'Servicios locales',content:'Borrador',seo_brief:{city:'Toluca',reviewer:'Equipo'}}).expect(201);expect(body.seo_brief.city).toBe('Toluca');
  const updated=await api().put(`/marketing/seo/content/${body.id}`).send({title:'Servicios locales',content:'Revisado',seo_brief:{city:'Metepec'}}).expect(200);expect(updated.body.seo_brief.city).toBe('Metepec');
  await api().post('/marketing/seo/keywords').send({keyword:'laboratorio',target_url:'javascript:alert(1)'}).expect(400);
 });
 test('loyalty enrollment validates the program and prevents duplicate participants',async()=>{
  const program=randomUUID(),level=randomUUID();await db.query("INSERT INTO loyalty_programs VALUES($1,'Programa de prueba','Activo')",[program]);await db.query("INSERT INTO loyalty_program_levels VALUES($1,$2,'Inicial')",[level,program]);
  await api().post('/marketing/loyalty/participants').send({program_id:program,patient_id:patient,current_level_id:level}).expect(201);
  await api().post('/marketing/loyalty/participants').send({program_id:program,patient_id:patient}).expect(409);
  const {body}=await api().get('/marketing/loyalty/participants').expect(200);expect(body[0].participant_name).toBe('Paciente Prueba');
  await api().post('/marketing/loyalty/participants').send({program_id:randomUUID(),patient_id:patient}).expect(400);
 });
 test('linked patient lookups enforce patient read permission',async()=>{
  await api().get('/marketing/crm/lookup?kind=patient&q=Paciente').set('x-readonly','1').expect(403);
  const {body}=await api().get('/marketing/crm/lookup?kind=patient&q=Paciente').expect(200);expect(body).toEqual([{id:patient,name:'Paciente Prueba'}]);
 });
 test('migration is idempotent and preserves previously captured data',async()=>{
  const {body}=await api().post('/marketing/crm/leads').send(payload()).expect(201);await db.query(readFileSync(path.resolve(__dirname,'../../sql/tenant_migrations/026_marketing_crm.sql'),'utf8'));
  expect((await api().get(`/marketing/crm/leads/${body.id}`).expect(200)).body.lead.name).toBe(body.name);
 });
});
