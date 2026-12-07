const {Pool}=require('pg');
const {randomUUID}=require('node:crypto');
const {userInfo}=require('node:os');
const {readFileSync}=require('node:fs');
const path=require('node:path');
// Even incidental module-level connectivity probes must stay in the disposable cluster.
if(process.env.REFERRER_PORTAL_TEST_PGHOST){
 process.env.PGHOST=process.env.REFERRER_PORTAL_TEST_PGHOST;process.env.PGPORT='55483';
 process.env.PGUSER=userInfo().username;process.env.PGDATABASE='postgres';process.env.PGPASSWORD='';process.env.DATABASE_URL='';process.env.MULTI_TENANT='0';
}
const express=require('express');
const request=require('supertest');
const service=require('../services/referrerPortal');
const {createReferrerPortalRouter}=require('../routes/referrerPortal');
const host=process.env.REFERRER_PORTAL_TEST_PGHOST;
const migration=readFileSync(path.resolve(__dirname,'../../sql/tenant_migrations/027_referrer_portal.sql'),'utf8');
describe.skipIf(!host)('authenticated referrer portal on isolated PostgreSQL',()=>{
 let admin,db,other,app,staffApp,ordersApp,account,doctorAccount,orderA,orderB,orderDoctor;
 const name=`referrer_portal_${process.pid}`,otherName=`referrer_portal_other_${process.pid}`;
 const institution=randomUUID(),institutionB=randomUUID(),doctor=randomUUID(),particular=randomUUID(),patient=randomUUID(),staff=randomUUID(),study=randomUUID(),param=randomUUID(),antibiotic=randomUUID();
 const password='Clave personal de prueba 123!';
 const result=(value='5.25')=>({[study]:[{parametroId:param,valor:value,parameter_name:'Glucosa',study_name:'Química sanguínea',unit:'mg/dL',reference_range_text:'4–6',snapshot_version:1}]});
 async function setup(pool){
  await pool.query(`CREATE TABLE roles_permissions(role_name text PRIMARY KEY,permissions jsonb);
  INSERT INTO roles_permissions VALUES('Consulta','{"referrers":["read"]}'),('Delegado','{"referrers":["manage_portal"]}');
  CREATE TABLE referring_entities(id uuid PRIMARY KEY,name text,entity_type text);
  CREATE TABLE patients(id uuid PRIMARY KEY,full_name text,date_of_birth date,sex text,archived_at timestamptz);
  CREATE TABLE work_orders(id uuid PRIMARY KEY,patient_id uuid,referring_entity_id uuid,referring_doctor_id uuid,folio text,order_date timestamptz,status text,results_finalized boolean DEFAULT false,results jsonb,selected_items jsonb,report_extra_description text,report_extra_diagnosis text,report_extra_notes text);
  CREATE TABLE lab_configuration(lab_info jsonb,report_settings jsonb,ui_settings jsonb,regional_settings jsonb,created_at timestamptz DEFAULT now());
  CREATE TABLE antibiotics(id uuid PRIMARY KEY,name text,code text,class text);
  CREATE TABLE antibiogram_results(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),work_order_id uuid,analysis_id uuid,antibiotic_id uuid,isolate_no integer,organism text,measure_type text,value_numeric numeric,unit text,interpretation text,comments text);
  CREATE TABLE analysis_packages(id uuid PRIMARY KEY,name text);
  CREATE TABLE analysis_package_items(package_id uuid,item_id uuid,item_type text,position integer);
  INSERT INTO lab_configuration VALUES('{"name":"Laboratorio prueba","responsableSanitarioNombre":"Responsable Prueba","responsableSanitarioCedula":"123456"}','{}','{}','{"timeZone":"America/Hermosillo"}',now());`);
  await pool.query(migration);
  await pool.query('INSERT INTO referring_entities VALUES($1,$2,$3),($4,$5,$3),($6,$7,$8),($9,$10,$10)',[institution,'Institución A','Institución',institutionB,'Institución B',doctor,'Médico A','Médico',particular,'Particular']);
  await pool.query("INSERT INTO patients VALUES($1,'Paciente compartido','1990-01-01','F',NULL)",[patient]);
  await pool.query("INSERT INTO antibiotics VALUES($1,'Amikacina','AMK','Aminoglucósidos')",[antibiotic]);
 }
 async function createOrder(entity,physician=null,finalized=true,results=result()){
  const id=randomUUID();await db.query("INSERT INTO work_orders VALUES($1,$2,$3,$4,$5,'2026-12-01T12:00:00Z',$6,$7,$8,'[]',NULL,NULL,'Observación de reporte')",[id,patient,entity,physician,`F-${id.slice(0,8)}`,finalized?'Reportada':'Procesando',finalized,results]);return id;
 }
 async function activated(referrerIds,email){const a=await service.saveAccount(db,{name:'Usuario de prueba',email,referrerIds},staff);const token=await service.issueToken(db,a.id,staff);await service.activate(db,token.token,password);return a;}
 async function agent(email='institucion@example.test') {const a=request.agent(app);await a.post('/api/referrer-portal/a/session').set('X-Referrer-Portal','1').send({email,password}).expect(200);return a;}
 beforeAll(async()=>{
  if(!host.startsWith('/tmp/labg40-referrer-portal-pg.'))throw new Error('Disposable database required');
  const opts={host,port:55483,user:userInfo().username};admin=new Pool({...opts,database:'postgres'});
  await admin.query(`CREATE DATABASE ${name}`);await admin.query(`CREATE DATABASE ${otherName}`);
  db=new Pool({...opts,database:name});other=new Pool({...opts,database:otherName});await setup(db);await setup(other);
  app=express();app.use(express.json());app.use('/api/referrer-portal',createReferrerPortalRouter(async tenant=>tenant==='a'?db:other));
  const cache=[];
  for(const [name,exports] of Object.entries({'../db':{pool:db},'../middleware/auth':(req,res,next)=>next(),'../middleware/audit':{audit:()=> (_req,_res,next)=>next()}})){
   const file=require.resolve(name);cache.push([file,require.cache[file]]);require.cache[file]={id:file,filename:file,loaded:true,exports};
  }
  for(const name of ['../middleware/permissions','../routes/referrerPortalAdmin','../routes/workOrders']){const file=require.resolve(name);cache.push([file,require.cache[file]]);delete require.cache[file];}
  staffApp=express();staffApp.use(express.json());staffApp.use((req,res,next)=>{req.user={id:staff,role:req.headers['x-role']||'Administrador'};req.auth={tenant_id:name};req.tenantPool=db;next();});staffApp.use('/admin',require('../routes/referrerPortalAdmin'));staffApp.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message}));
  ordersApp=express();ordersApp.use(express.json());ordersApp.use((req,res,next)=>{req.user={id:staff,role:req.headers['x-role']||'Administrador'};req.tenantPool=db;next();});ordersApp.use('/orders',require('../routes/workOrders'));ordersApp.use((err,req,res,next)=>res.status(err.status||500).json({error:err.message,code:err.code}));
  for(const [file,value] of cache){if(value)require.cache[file]=value;else delete require.cache[file];}

 });
 beforeEach(async()=>{
  await db.query('TRUNCATE referrer_portal_events,referrer_portal_accounts,referrer_portal_reports,antibiogram_results,work_orders CASCADE');
  await db.query('UPDATE patients SET archived_at=NULL');await db.query('UPDATE referrer_portal_settings SET enabled=true');await other.query('UPDATE referrer_portal_settings SET enabled=true');
  account=await activated([institution],'institucion@example.test');doctorAccount=await activated([doctor],'medico@example.test');
  orderA=await createOrder(institution,doctor);orderB=await createOrder(institutionB);orderDoctor=await createOrder(doctor);
 });
 afterAll(async()=>{await db?.end();await other?.end();if(admin){await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);await admin.query(`DROP DATABASE IF EXISTS ${otherName} WITH (FORCE)`);await admin.end();}});
 test('repeatable migration preserves data and explicit grants exclude Particular',async()=>{
  await db.query(migration);expect((await db.query('SELECT count(*)::int AS n FROM referrer_portal_reports')).rows[0].n).toBe(3);
  await expect(service.saveAccount(db,{name:'No válido',email:'no@example.test',referrerIds:[particular]},staff)).rejects.toMatchObject({status:400});
  await expect(service.saveAccount(db,{name:'No válido',email:'INSTITUCION@example.test',referrerIds:[doctor]},staff)).rejects.toMatchObject({code:'23505'});
 });
 test('institution and physician scopes never open the complete patient history',async()=>{
  expect((await service.listOrders(db,account.id)).data.map(r=>r.id)).toEqual([orderA]);
  expect((await service.listOrders(db,doctorAccount.id)).data.map(r=>r.id).sort()).toEqual([orderA,orderDoctor].sort());
  await expect(service.report(db,account.id,orderB)).rejects.toMatchObject({status:404});
  await expect(service.report(db,account.id,orderDoctor)).rejects.toMatchObject({status:404});
  await expect(service.report(other,account.id,orderA)).rejects.toMatchObject({status:404});
  const a=await agent();await a.get(`/api/referrer-portal/a/orders/${orderB}/pdf`).expect(404);await a.get('/api/referrer-portal/b/orders').expect(401);
  const list=await a.get('/api/referrer-portal/a/orders').query({patientId:patient,referrerId:institutionB}).expect(200);expect(list.body.data.map(x=>x.id)).toEqual([orderA]);
 });
 test('password activation is single-use, hash-only, expires and rejects short passwords',async()=>{
  const issued=await service.issueToken(db,account.id,staff);
  const stored=(await db.query('SELECT * FROM referrer_portal_tokens')).rows.find(r=>r.account_id===account.id);expect(stored.token_hash).not.toBe(issued.token);
  await expect(service.activate(db,issued.token,'short')).rejects.toThrow();
  await service.activate(db,issued.token,password);await expect(service.activate(db,issued.token,password)).rejects.toMatchObject({status:401});
  const expired=await service.issueToken(db,account.id,staff);await db.query("UPDATE referrer_portal_tokens SET expires_at=now()-interval '1 second'");await expect(service.activate(db,expired.token,password)).rejects.toMatchObject({status:401});
 });
 test('lockout, idle expiry, absolute expiry and password reset revoke sessions',async()=>{
  for(let i=0;i<5;i++)await expect(service.login(db,account.email,'wrong')).rejects.toMatchObject({status:401});
  await expect(service.login(db,account.email,password)).rejects.toMatchObject({status:401});
  await db.query("UPDATE referrer_portal_accounts SET locked_until=now()-interval '1 second' WHERE id=$1",[account.id]);
  await expect(service.login(db,account.email,'wrong after cooldown')).rejects.toMatchObject({status:401});
  let s=await service.login(db,account.email,password);await db.query("UPDATE referrer_portal_sessions SET last_seen_at=now()-interval '31 minutes'");await expect(service.session(db,s.token)).rejects.toMatchObject({status:401});
  s=await service.login(db,account.email,password);await db.query("UPDATE referrer_portal_sessions SET expires_at=now()-interval '1 second'");await expect(service.session(db,s.token)).rejects.toMatchObject({status:401});
  s=await service.login(db,account.email,password);await service.issueToken(db,account.id,staff);await expect(service.session(db,s.token)).rejects.toMatchObject({status:401});
  s=await service.login(db,account.email,password);await service.changePassword(db,account.id,password,'Mi nueva contraseña 123');await expect(service.session(db,s.token)).rejects.toMatchObject({status:401});
 });
 test('editing or revoking grants invalidates active sessions and old order links',async()=>{
  const s=await service.login(db,account.email,password);
  await service.saveAccount(db,{name:account.name,email:account.email,referrerIds:[institutionB]},staff,account.id);
  await expect(service.session(db,s.token)).rejects.toMatchObject({status:401});await expect(service.report(db,account.id,orderA)).rejects.toMatchObject({status:404});
  await service.saveAccount(db,{name:account.name,email:account.email,referrerIds:[institutionB],active:false},staff,account.id);
  await expect(service.login(db,account.email,password)).rejects.toMatchObject({status:401});
 });
 test('assignment changes, archival, reopening and revalidation immediately affect publication',async()=>{
  await db.query('UPDATE work_orders SET referring_entity_id=$2 WHERE id=$1',[orderA,institutionB]);await expect(service.report(db,account.id,orderA)).rejects.toMatchObject({status:404});
  expect((await service.report(db,doctorAccount.id,orderA)).revision).toBe(1);
  await db.query('UPDATE patients SET archived_at=now() WHERE id=$1',[patient]);await expect(service.report(db,doctorAccount.id,orderA)).rejects.toMatchObject({status:404});await db.query('UPDATE patients SET archived_at=NULL');
  await expect(db.query('UPDATE work_orders SET results=$2 WHERE id=$1',[orderA,result('6')])).rejects.toMatchObject({code:'P0027'});
  await db.query("UPDATE work_orders SET status='Procesando',results_finalized=false WHERE id=$1",[orderA]);await expect(service.report(db,doctorAccount.id,orderA)).rejects.toMatchObject({status:404});
  await db.query('UPDATE work_orders SET results=$2 WHERE id=$1',[orderA,result('6')]);await db.query("UPDATE work_orders SET status='Reportada',results_finalized=true WHERE id=$1",[orderA]);
  const revised=await service.report(db,doctorAccount.id,orderA);expect(revised.revision).toBe(2);expect(revised.payload.order.results[study][0].valor).toBe('6');
  expect((await db.query('SELECT payload FROM referrer_portal_reports WHERE order_id=$1 AND revision=1',[orderA])).rows[0].payload.order.results[study][0].valor).toBe('5.25');
 });
 test('drafts and insufficient historical metadata never become public',async()=>{
  const draft=await createOrder(institution,null,false);const missing=await createOrder(institution,null,true,{[study]:[{parametroId:param,valor:'3'}]});
  for(const id of [draft,missing])await expect(service.report(db,account.id,id)).rejects.toMatchObject({status:404});
  expect((await db.query('SELECT review_reason FROM referrer_portal_reports WHERE order_id=$1',[missing])).rows[0].review_reason).toBeTruthy();
 });
 test('antibiograms are frozen, include all isolates and cannot bypass reopening',async()=>{
  const id=await createOrder(institution,null,false);
  for(const isolate of [1,2])await db.query("INSERT INTO antibiogram_results(work_order_id,antibiotic_id,isolate_no,organism,interpretation) VALUES($1,$2,$3,'Organismo de prueba','S')",[id,antibiotic,isolate]);
  await db.query("UPDATE work_orders SET status='Reportada',results_finalized=true WHERE id=$1",[id]);
  const r=await service.report(db,account.id,id);expect(r.payload.antibiogramRows).toHaveLength(2);
  await expect(db.query("UPDATE antibiogram_results SET interpretation='R' WHERE work_order_id=$1",[id])).rejects.toMatchObject({code:'P0027'});
  const a=await agent();const pdf=await a.get(`/api/referrer-portal/a/orders/${id}/pdf`).expect(200);expect(pdf.headers['content-type']).toContain('application/pdf');
 });
 test('HTTP uses private cookies, origin checks, no-store and sanitized details; PDF includes results and branding',async()=>{
  await request(app).post('/api/referrer-portal/a/session').send({email:account.email,password}).expect(403);
  await request(app).post('/api/referrer-portal/a/session').set('X-Referrer-Portal','1').set('Origin','https://attacker.test').send({email:account.email,password}).expect(403);
  const a=request.agent(app);const login=await a.post('/api/referrer-portal/a/session').set('X-Referrer-Portal','1').send({email:account.email,password}).expect(200);
  expect(login.headers['set-cookie'][0]).toContain('HttpOnly');expect(login.headers['set-cookie'][0]).toContain('SameSite=Strict');
  const detail=await a.get(`/api/referrer-portal/a/orders/${orderA}`).expect(200);expect(detail.headers['cache-control']).toBe('no-store');expect(detail.body.patient).not.toHaveProperty('clinical_history');expect(detail.body).not.toHaveProperty('labSettings');expect(detail.body.studies[0].results[0].value).toBe('5.25');
  const pdf=await a.get(`/api/referrer-portal/a/orders/${orderA}/pdf`).expect(200);const text=Buffer.from(pdf.body).toString('latin1');expect(text).toContain('%PDF');expect(text).toContain('5.25');expect(text).toContain('Responsable Prueba');expect(text).toContain('Laboratorio prueba');expect(text).toContain('01/01/1990');
  await a.delete('/api/referrer-portal/a/session').set('X-Referrer-Portal','1').expect(204);await a.get('/api/referrer-portal/a/orders').expect(401);
  expect((await db.query("SELECT count(*)::int AS n FROM referrer_portal_events WHERE action='report_download'")).rows[0].n).toBe(1);
 });
 test('partial selected studies and packages stay private, including historical import',async()=>{
  const id=await createOrder(institution,null,false);const absent=randomUUID();
  await db.query('UPDATE work_orders SET selected_items=$2 WHERE id=$1',[id,JSON.stringify([{type:'study',id:study},{type:'study',id:absent}])]);
  await db.query("UPDATE work_orders SET status='Reportada',results_finalized=true WHERE id=$1",[id]);
  await expect(service.report(db,account.id,id)).rejects.toMatchObject({status:404});
  const pack=randomUUID();await db.query("INSERT INTO analysis_packages VALUES($1,'Paquete de prueba')",[pack]);await db.query("INSERT INTO analysis_package_items VALUES($1,$2,'analysis',1)",[pack,absent]);
  const p=await createOrder(institution,null,false);await db.query('UPDATE work_orders SET selected_items=$2 WHERE id=$1',[p,JSON.stringify([{type:'package',id:pack}])]);await db.query("UPDATE work_orders SET status='Entregada',results_finalized=true WHERE id=$1",[p]);await expect(service.report(db,account.id,p)).rejects.toMatchObject({status:404});
 });
 test('multi-page PDFs preserve every result and historical reference',async()=>{
  const results={[study]:Array.from({length:100},(_,i)=>({parametroId:randomUUID(),valor:'VALUE'+i,parameter_name:'Parametro de prueba '+i,study_name:'Panel extenso',unit:'mg/dL',reference_range_text:'REFERENCIA ORIGINAL',snapshot_version:1}))};
  const id=await createOrder(institution,null,true,results);const r=await service.report(db,account.id,id);
  const bytes=await require('../services/referrerReportPdf').renderReport(r.payload);const text=bytes.toString('latin1');
  for(let i=0;i<100;i++)expect(text).toContain('VALUE'+i);
  expect(text).toContain('REFERENCIA ORIGINAL');expect(text.match(/\/Type \/Page\b/g).length).toBeGreaterThan(1);
  require('node:fs').writeFileSync('/tmp/labg40-referrer-report.pdf',bytes);
 });
 test('staff management requires the explicit permission and never returns hashes',async()=>{
  for(const [verb,url,body] of [['get','/admin/accounts'],['put','/admin/settings',{enabled:true}],['post','/admin/accounts',{name:'No',email:'no@example.test',referrerIds:[institution]}],['post',`/admin/accounts/${account.id}/activation`,{}]])await request(staffApp)[verb](url).set('x-role','Consulta').send(body).expect(403);
  const list=await request(staffApp).get('/admin/accounts').set('x-role','Delegado').expect(200);expect(list.body.total).toBe(2);expect(JSON.stringify(list.body)).not.toContain('password_hash');
  const create=await request(staffApp).post('/admin/accounts').send({name:'Otra persona',email:'otra@example.test',referrerIds:[institution]}).expect(201);
  const invite=await request(staffApp).post(`/admin/accounts/${create.body.id}/activation`).send({}).expect(200);expect(invite.body.path).toMatch(/^\/portal-referentes\/local#activar=/);
  const token=invite.body.path.split('=')[1];await request(app).post('/api/referrer-portal/a/activate').set('X-Referrer-Portal','1').send({token,password}).expect(204);
  const a=await agent('otra@example.test');await a.get('/api/referrer-portal/a/orders').expect(200);
  await request(staffApp).put('/admin/settings').send({enabled:false}).expect(200);await a.get('/api/referrer-portal/a/orders').expect(403);
  await request(staffApp).put('/admin/settings').send({enabled:true}).expect(200);await a.get('/api/referrer-portal/a/orders').expect(401);
 });
 test('staff order endpoints enforce reopening and atomically republish corrections',async()=>{
  await request(ordersApp).put(`/orders/${orderA}`).send({results:result('7')}).expect(409);
  await request(ordersApp).post(`/orders/${orderA}/reopen`).expect(200);
  await expect(service.report(db,account.id,orderA)).rejects.toMatchObject({status:404});
  await request(ordersApp).put(`/orders/${orderA}`).send({results:result('7')}).expect(200);
  await request(ordersApp).post(`/orders/${orderA}/validate`).expect(200);
  expect((await service.report(db,account.id,orderA)).revision).toBe(2);
  await request(ordersApp).post(`/orders/${orderA}/send-report`).expect(200);
  expect((await service.report(db,account.id,orderA)).revision).toBe(2);
 });
 test('date filters follow the report laboratory timezone and keep empty pages honest',async()=>{
  const id=await createOrder(institution,null,false);
  await db.query("UPDATE work_orders SET order_date='2026-12-01T04:00:00Z',status='Reportada',results_finalized=true WHERE id=$1",[id]);
  const previous=await service.listOrders(db,account.id,{from:'2026-11-30',to:'2026-11-30'});expect(previous.data.map(o=>o.id)).toEqual([id]);
  const day=await service.listOrders(db,account.id,{from:'2026-12-01',to:'2026-12-01'});expect(day.data.map(o=>o.id)).toEqual([orderA]);
  const empty=await service.listOrders(db,account.id,{page:100});expect(empty.data).toEqual([]);expect(empty.total).toBe(2);
 });
 test('legacy null selected items do not prevent migration or historical access',async()=>{
  const id=await createOrder(institution,null,false);
  await db.query("UPDATE work_orders SET selected_items=NULL,status='Reportada',results_finalized=true WHERE id=$1",[id]);
  expect((await service.report(db,account.id,id)).payload.order.selected_items).toEqual([]);
  await db.query("UPDATE referrer_portal_reports SET payload=jsonb_set(payload,'{order,selected_items}','null'::jsonb) WHERE order_id=$1",[id]);
  await db.query(migration);expect((await service.report(db,account.id,id)).revision).toBe(1);
 });
 test('laboratory enablement is enforced for existing sessions',async()=>{
  const a=await agent();await db.query('UPDATE referrer_portal_settings SET enabled=false');await a.get('/api/referrer-portal/a/orders').expect(403);
 });
});
