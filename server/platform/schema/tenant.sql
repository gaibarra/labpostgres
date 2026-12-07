-- Explicit installation only. A local row serializes concurrent quota enforcement.
CREATE TABLE IF NOT EXISTS platform_local_policy(id boolean PRIMARY KEY DEFAULT true CHECK(id), limits jsonb NOT NULL DEFAULT '{}', timezone text NOT NULL DEFAULT 'America/Merida');
INSERT INTO platform_local_policy(id) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS platform_order_usage(order_id uuid PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT clock_timestamp());
INSERT INTO platform_order_usage(order_id,created_at) SELECT id,COALESCE(created_at,now()) FROM work_orders ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS platform_files(name text PRIMARY KEY, size_bytes bigint NOT NULL CHECK(size_bytes>=0),created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS platform_directory_links(directory_id uuid PRIMARY KEY, referrer_id uuid UNIQUE NOT NULL REFERENCES referring_entities(id), source_revision integer NOT NULL, snapshot jsonb NOT NULL, imported_at timestamptz NOT NULL DEFAULT now());
CREATE OR REPLACE FUNCTION platform_enforce_quota() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pol platform_local_policy; cap bigint; used bigint; k text; start_at timestamptz; increment_by bigint:=1;
BEGIN
 SELECT * INTO pol FROM platform_local_policy WHERE id FOR UPDATE;
 IF TG_TABLE_NAME='work_orders' THEN
  k:='monthly_orders';
  start_at:=date_trunc('month',clock_timestamp() AT TIME ZONE pol.timezone) AT TIME ZONE pol.timezone;
  SELECT count(*) INTO used FROM platform_order_usage WHERE created_at>=start_at;
 ELSIF TG_TABLE_NAME IN ('users','branches') THEN
  IF NOT NEW.is_active THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.is_active THEN RETURN NEW; END IF;
  k:=CASE WHEN TG_TABLE_NAME='users' THEN 'users' ELSE 'branches' END;
  EXECUTE format('SELECT count(*) FROM %I WHERE is_active',TG_TABLE_NAME) INTO used;
 ELSE
  k:='storage_bytes'; increment_by:=NEW.size_bytes; SELECT COALESCE(sum(size_bytes),0) INTO used FROM platform_files;
 END IF;
 cap:=(pol.limits->>k)::bigint;
 IF cap IS NOT NULL AND used+increment_by>cap THEN
  RAISE EXCEPTION 'Límite contratado alcanzado: %', k USING ERRCODE='P0028';
 END IF;
 IF TG_TABLE_NAME='work_orders' THEN INSERT INTO platform_order_usage(order_id) VALUES(NEW.id); END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS platform_quota_orders ON work_orders;
CREATE TRIGGER platform_quota_orders BEFORE INSERT ON work_orders FOR EACH ROW EXECUTE FUNCTION platform_enforce_quota();
DROP TRIGGER IF EXISTS platform_quota_users ON users;
CREATE TRIGGER platform_quota_users BEFORE INSERT OR UPDATE OF is_active ON users FOR EACH ROW EXECUTE FUNCTION platform_enforce_quota();
DROP TRIGGER IF EXISTS platform_quota_branches ON branches;
CREATE TRIGGER platform_quota_branches BEFORE INSERT OR UPDATE OF is_active ON branches FOR EACH ROW EXECUTE FUNCTION platform_enforce_quota();
DROP TRIGGER IF EXISTS platform_quota_files ON platform_files;
CREATE TRIGGER platform_quota_files BEFORE INSERT ON platform_files FOR EACH ROW EXECUTE FUNCTION platform_enforce_quota();
