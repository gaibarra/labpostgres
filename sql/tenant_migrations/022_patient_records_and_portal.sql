-- Patient lifecycle and private, revocable access. No clinical records are removed.
SET LOCAL lock_timeout = '5s';
ALTER TABLE patients ADD COLUMN IF NOT EXISTS record_number bigint GENERATED ALWAYS AS IDENTITY;
CREATE UNIQUE INDEX IF NOT EXISTS patients_record_number_unique ON patients(record_number);
ALTER TABLE patients ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS preferred_contact text;
ALTER TABLE patients ADD COLUMN IF NOT EXISTS contact_relationship text;
CREATE INDEX IF NOT EXISTS patients_active_created_idx ON patients(archived_at, created_at DESC, id);

-- Preserve existing child records even when an obsolete schema used CASCADE/SET NULL.
DO $$ DECLARE c record; definition text; BEGIN
  FOR c IN SELECT oid, conrelid::regclass AS child, conname FROM pg_constraint
    WHERE contype='f' AND confrelid='patients'::regclass AND confdeltype IN ('c','n','d')
  LOOP
    definition := regexp_replace(pg_get_constraintdef(c.oid), 'ON DELETE (CASCADE|SET NULL|SET DEFAULT)', 'ON DELETE RESTRICT');
    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', c.child, c.conname);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s', c.child, c.conname, definition);
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS patient_portal_access (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
  token_hash text UNIQUE NOT NULL,
  code_salt text NOT NULL,
  code_hash text NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  failed_attempts int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS patient_portal_access_patient_idx ON patient_portal_access(patient_id);
CREATE TABLE IF NOT EXISTS patient_portal_sessions (
  token_hash text PRIMARY KEY,
  access_id uuid NOT NULL REFERENCES patient_portal_access(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS patient_portal_session_expiry_idx ON patient_portal_sessions(expires_at);
CREATE TABLE IF NOT EXISTS patient_record_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id) ON DELETE RESTRICT,
  action text NOT NULL,
  actor_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
