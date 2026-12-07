BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true, ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1, ADD COLUMN IF NOT EXISTS last_login_at timestamptz, ADD COLUMN IF NOT EXISTS first_name text, ADD COLUMN IF NOT EXISTS last_name text;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS user_id uuid, ADD COLUMN IF NOT EXISTS first_name text, ADD COLUMN IF NOT EXISTS last_name text, ADD COLUMN IF NOT EXISTS full_name text;
ALTER TABLE roles_permissions ADD COLUMN IF NOT EXISTS label text, ADD COLUMN IF NOT EXISTS color_class text NOT NULL DEFAULT 'teal', ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
ALTER TABLE branches ADD COLUMN IF NOT EXISTS city text, ADD COLUMN IF NOT EXISTS state text, ADD COLUMN IF NOT EXISTS zip_code text, ADD COLUMN IF NOT EXISTS country text, ADD COLUMN IF NOT EXISTS phone text, ADD COLUMN IF NOT EXISTS email text, ADD COLUMN IF NOT EXISTS manager_name text, ADD COLUMN IF NOT EXISTS operating_hours text, ADD COLUMN IF NOT EXISTS folio_prefix text, ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true, ADD COLUMN IF NOT EXISTS is_main boolean NOT NULL DEFAULT false, ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
CREATE TABLE IF NOT EXISTS system_audit_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),action text NOT NULL,entity text,entity_id text,details jsonb DEFAULT '{}',performed_by uuid,created_at timestamptz DEFAULT now());
ALTER TABLE system_audit_logs ADD COLUMN IF NOT EXISTS entity text, ADD COLUMN IF NOT EXISTS entity_id text, ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT now();
CREATE INDEX IF NOT EXISTS idx_audit_created ON system_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON system_audit_logs(entity);
-- A trigger makes revision checks reliable even when another configuration writer is used.
ALTER TABLE lab_configuration ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1;
CREATE OR REPLACE FUNCTION configuration_bump_revision() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.revision=OLD.revision+1;RETURN NEW;END $$;
DROP TRIGGER IF EXISTS trg_configuration_revision ON lab_configuration;
CREATE TRIGGER trg_configuration_revision BEFORE UPDATE ON lab_configuration FOR EACH ROW EXECUTE FUNCTION configuration_bump_revision();
COMMIT;
