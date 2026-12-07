-- Additive; all data and identities stay inside the laboratory database.
CREATE TABLE IF NOT EXISTS referrer_portal_settings (
 id boolean PRIMARY KEY DEFAULT true CHECK(id), enabled boolean NOT NULL DEFAULT false
);
INSERT INTO referrer_portal_settings(id) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS referrer_portal_accounts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
 email text NOT NULL UNIQUE CHECK(email=lower(btrim(email))), password_hash text,
 active boolean NOT NULL DEFAULT true, failed_attempts integer NOT NULL DEFAULT 0,
 locked_until timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS referrer_portal_grants (
 account_id uuid REFERENCES referrer_portal_accounts(id) ON DELETE CASCADE,
 referrer_id uuid REFERENCES referring_entities(id) ON DELETE RESTRICT,
 PRIMARY KEY(account_id,referrer_id)
);
CREATE TABLE IF NOT EXISTS referrer_portal_tokens (
 token_hash text PRIMARY KEY, account_id uuid NOT NULL REFERENCES referrer_portal_accounts(id) ON DELETE CASCADE,
 expires_at timestamptz NOT NULL, used_at timestamptz
);
CREATE TABLE IF NOT EXISTS referrer_portal_sessions (
 token_hash text PRIMARY KEY, account_id uuid NOT NULL REFERENCES referrer_portal_accounts(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '8 hours'
);
CREATE INDEX IF NOT EXISTS referrer_portal_sessions_account ON referrer_portal_sessions(account_id);
CREATE INDEX IF NOT EXISTS referrer_portal_grants_referrer ON referrer_portal_grants(referrer_id);
CREATE TABLE IF NOT EXISTS referrer_portal_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, action text NOT NULL,
 account_id uuid, staff_id uuid, order_id uuid, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS referrer_portal_reports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES work_orders(id) ON DELETE RESTRICT,
 revision integer NOT NULL, payload jsonb NOT NULL, published_at timestamptz NOT NULL DEFAULT now(),
 withdrawn_at timestamptz, review_reason text, UNIQUE(order_id,revision)
);
CREATE UNIQUE INDEX IF NOT EXISTS referrer_portal_report_current ON referrer_portal_reports(order_id) WHERE withdrawn_at IS NULL;
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS results_finalized boolean DEFAULT false;
CREATE INDEX IF NOT EXISTS referrer_portal_order_entity ON work_orders(referring_entity_id,order_date DESC);
CREATE INDEX IF NOT EXISTS referrer_portal_order_doctor ON work_orders(referring_doctor_id,order_date DESC);

-- Capture only report fields, never integrations, clinical history, financial data or internal notes.
CREATE OR REPLACE FUNCTION referrer_portal_capture(oid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE w work_orders; p jsonb; cfg jsonb; report_payload jsonb; reason text; bucket record; entry jsonb; n integer:=0;
 abg jsonb:='[]'; packs jsonb:='[]';
BEGIN
 SELECT * INTO w FROM work_orders WHERE id=oid FOR UPDATE;
 IF NOT FOUND OR w.results_finalized IS NOT TRUE OR w.status NOT IN ('Reportada','Entregada') THEN RETURN; END IF;
 IF EXISTS(SELECT 1 FROM referrer_portal_reports WHERE order_id=oid AND withdrawn_at IS NULL) THEN RETURN; END IF;
 IF w.selected_items IS NULL OR w.selected_items='null'::jsonb THEN w.selected_items:='[]'::jsonb; END IF;
 IF jsonb_typeof(w.selected_items) IS DISTINCT FROM 'array' THEN reason:='Revisar la estructura de los estudios solicitados';w.selected_items:='[]'::jsonb;END IF;
 SELECT jsonb_build_object('full_name',full_name,'date_of_birth',date_of_birth,'sex',sex) INTO p FROM patients WHERE id=w.patient_id;
 SELECT to_jsonb(c) INTO cfg FROM lab_configuration c ORDER BY created_at ASC LIMIT 1;
 IF jsonb_typeof(w.results) IS DISTINCT FROM 'object' THEN reason:='Resultados sin estructura publicable';
 ELSE
  FOR bucket IN SELECT * FROM jsonb_each(w.results) LOOP
   IF jsonb_typeof(bucket.value) IS DISTINCT FROM 'array' THEN reason:='Resultados históricos requieren revisión'; CONTINUE; END IF;
   FOR entry IN SELECT * FROM jsonb_array_elements(bucket.value) LOOP
    n:=n+1;
    IF coalesce(entry->>'valor','')='' OR coalesce(entry->>'parametroId','')='' OR
       coalesce(entry->>'parameter_name','')='' OR coalesce(entry->>'study_name','')='' OR
       NOT (entry ? 'unit' AND entry ? 'reference_range_text') THEN
     reason:='Faltan valores o metadatos históricos; revisar y volver a validar';
    END IF;
   END LOOP;
  END LOOP;
 END IF;
 IF n=0 THEN reason:='No hay resultados publicables'; END IF;
 IF to_regclass('antibiogram_results') IS NOT NULL AND to_regclass('antibiotics') IS NOT NULL THEN
  EXECUTE 'SELECT coalesce(jsonb_agg(to_jsonb(ar)||jsonb_build_object(''antibiotic_name'',ab.name,''antibiotic_code'',ab.code,''antibiotic_class'',ab.class) ORDER BY ar.isolate_no,ab.name),''[]''::jsonb) FROM antibiogram_results ar JOIN antibiotics ab ON ab.id=ar.antibiotic_id WHERE ar.work_order_id=$1' INTO abg USING oid;
 END IF;
 IF to_regclass('analysis_packages') IS NOT NULL AND to_regclass('analysis_package_items') IS NOT NULL THEN
  EXECUTE 'SELECT coalesce(jsonb_agg(jsonb_build_object(''id'',ap.id,''name'',ap.name,''items'',(SELECT coalesce(jsonb_agg(jsonb_build_object(''item_type'',i.item_type,''item_id'',i.item_id) ORDER BY i.position),''[]''::jsonb) FROM analysis_package_items i WHERE i.package_id=ap.id))),''[]''::jsonb) FROM analysis_packages ap WHERE ap.id::text IN (SELECT coalesce(x->>''id'',x->>''item_id'') FROM jsonb_array_elements(coalesce($1,''[]''::jsonb)) x WHERE coalesce(x->>''type'',x->>''item_type'')=''package'')' INTO packs USING w.selected_items;
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(w.selected_items,'[]'::jsonb)) x
  WHERE coalesce(x->>'type',x->>'item_type') IN ('study','analysis') AND NOT (w.results ? coalesce(x->>'id',x->>'item_id'))) THEN
  reason:='Faltan resultados de estudios solicitados';
 END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(w.selected_items,'[]'::jsonb)) x
  WHERE coalesce(x->>'type',x->>'item_type')='package' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(packs) ap WHERE ap->>'id'=coalesce(x->>'id',x->>'item_id'))) OR
  EXISTS(SELECT 1 FROM jsonb_array_elements(packs) ap CROSS JOIN LATERAL jsonb_array_elements(ap->'items') i WHERE NOT (w.results ? (i->>'item_id'))) THEN
  reason:='Revisar los resultados y la composición del paquete';
 END IF;
 report_payload:=jsonb_build_object('order',jsonb_build_object('id',w.id,'folio',w.folio,'order_date',w.order_date,'results',w.results,'selected_items',w.selected_items,
   'report_extra_description',to_jsonb(w)->'report_extra_description','report_extra_diagnosis',to_jsonb(w)->'report_extra_diagnosis','report_extra_notes',to_jsonb(w)->'report_extra_notes'),
   'patient',p,'referrer',(SELECT jsonb_build_object('name',name) FROM referring_entities WHERE id=w.referring_entity_id),
   'labSettings',jsonb_build_object('labInfo',cfg->'lab_info','reportSettings',cfg->'report_settings','uiSettings',jsonb_build_object('logoUrl',cfg->'ui_settings'->'logoUrl'),'regionalSettings',cfg->'regional_settings'),
   'antibiogramRows',abg,'packages',packs);
 INSERT INTO referrer_portal_reports(order_id,revision,payload,review_reason)
 SELECT oid,coalesce(max(revision),0)+1,report_payload,reason FROM referrer_portal_reports WHERE order_id=oid;
END $$;

CREATE OR REPLACE FUNCTION referrer_portal_order_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.results_finalized IS TRUE AND (
   NEW.results IS DISTINCT FROM OLD.results OR NEW.patient_id IS DISTINCT FROM OLD.patient_id OR
   NEW.selected_items IS DISTINCT FROM OLD.selected_items OR NEW.order_date IS DISTINCT FROM OLD.order_date OR
   NEW.folio IS DISTINCT FROM OLD.folio OR
   to_jsonb(NEW)->'report_extra_description' IS DISTINCT FROM to_jsonb(OLD)->'report_extra_description' OR
   to_jsonb(NEW)->'report_extra_diagnosis' IS DISTINCT FROM to_jsonb(OLD)->'report_extra_diagnosis' OR
   to_jsonb(NEW)->'report_extra_notes' IS DISTINCT FROM to_jsonb(OLD)->'report_extra_notes') THEN
   RAISE EXCEPTION 'Reabre la orden antes de modificar el reporte validado' USING ERRCODE='P0027';
  END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION referrer_portal_order_publish() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.results_finalized IS NOT TRUE OR NEW.status NOT IN ('Reportada','Entregada') THEN
  UPDATE referrer_portal_reports SET withdrawn_at=now() WHERE order_id=NEW.id AND withdrawn_at IS NULL;
 ELSE PERFORM referrer_portal_capture(NEW.id);
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS referrer_portal_order_guard ON work_orders;
CREATE TRIGGER referrer_portal_order_guard BEFORE UPDATE ON work_orders FOR EACH ROW EXECUTE FUNCTION referrer_portal_order_guard();
DROP TRIGGER IF EXISTS referrer_portal_order_publish ON work_orders;
CREATE TRIGGER referrer_portal_order_publish AFTER INSERT OR UPDATE ON work_orders FOR EACH ROW EXECUTE FUNCTION referrer_portal_order_publish();

CREATE OR REPLACE FUNCTION referrer_portal_antibiogram_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE oid uuid;
BEGIN
 FOR oid IN SELECT id FROM work_orders WHERE id IN (
  CASE WHEN TG_OP<>'INSERT' THEN OLD.work_order_id END, CASE WHEN TG_OP<>'DELETE' THEN NEW.work_order_id END) ORDER BY id FOR UPDATE LOOP
  IF EXISTS(SELECT 1 FROM work_orders WHERE id=oid AND results_finalized IS TRUE) THEN
   RAISE EXCEPTION 'Reabre la orden antes de modificar el antibiograma validado' USING ERRCODE='P0027';
  END IF;
 END LOOP;
 IF TG_OP='DELETE' THEN RETURN OLD; ELSE RETURN NEW; END IF;
END $$;
DO $$ BEGIN
 IF to_regclass('antibiogram_results') IS NOT NULL THEN
  DROP TRIGGER IF EXISTS referrer_portal_antibiogram_guard ON antibiogram_results;
  CREATE TRIGGER referrer_portal_antibiogram_guard BEFORE INSERT OR UPDATE OR DELETE ON antibiogram_results FOR EACH ROW EXECUTE FUNCTION referrer_portal_antibiogram_guard();
 END IF;
END $$;
-- Historical capture preserves recorded metadata; insufficient records remain private for staff review.
SELECT referrer_portal_capture(id) FROM work_orders WHERE results_finalized IS TRUE AND status IN ('Reportada','Entregada');

-- Revalidate structural completeness of earlier snapshots without rewriting their
-- clinical content. Necessary when an automatic migration runner installed an
-- earlier revision of this idempotent migration before activation.
UPDATE referrer_portal_reports r SET review_reason='Revisar estudios o paquetes incompletos antes de publicar'
WHERE r.withdrawn_at IS NULL AND r.review_reason IS NULL AND (
 EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(nullif(r.payload#>'{order,selected_items}','null'::jsonb),'[]'::jsonb)) x
  WHERE coalesce(x->>'type',x->>'item_type') IN ('study','analysis') AND NOT ((r.payload#>'{order,results}') ? coalesce(x->>'id',x->>'item_id')))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(nullif(r.payload#>'{order,selected_items}','null'::jsonb),'[]'::jsonb)) x
  WHERE coalesce(x->>'type',x->>'item_type')='package' AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(r.payload->'packages','[]'::jsonb)) ap WHERE ap->>'id'=coalesce(x->>'id',x->>'item_id')))
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(r.payload->'packages','[]'::jsonb)) ap CROSS JOIN LATERAL jsonb_array_elements(ap->'items') i WHERE NOT ((r.payload#>'{order,results}') ? (i->>'item_id')))
);
