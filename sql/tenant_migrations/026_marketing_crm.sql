BEGIN;
CREATE TABLE IF NOT EXISTS marketing_leads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(length(trim(name))>0),
 audience text NOT NULL CHECK(audience IN ('particular','referente','institucion')),
 organization text NOT NULL DEFAULT '', contact_name text NOT NULL DEFAULT '',
 email text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '', city text NOT NULL DEFAULT '',
 source text NOT NULL DEFAULT 'manual', source_url text NOT NULL DEFAULT '',
 campaign_id uuid REFERENCES ad_campaigns(id) ON DELETE SET NULL,
 owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
 stage text NOT NULL DEFAULT 'nuevo' CHECK(stage IN ('nuevo','contactado','calificado','propuesta','ganado','perdido')),
 interest text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '',
 contact_permission text NOT NULL DEFAULT 'pendiente' CHECK(contact_permission IN ('pendiente','autorizado','no_contactar')),
 permission_note text NOT NULL DEFAULT '',
 estimated_value numeric(14,2) NOT NULL DEFAULT 0 CHECK(estimated_value>=0),
 referring_entity_id uuid REFERENCES referring_entities(id) ON DELETE SET NULL,
 patient_id uuid REFERENCES patients(id) ON DELETE SET NULL,
 quote_id uuid REFERENCES quotes(id) ON DELETE SET NULL,
 agreement_terms text NOT NULL DEFAULT '', agreement_start date, agreement_end date,
 close_reason text NOT NULL DEFAULT '', closed_at timestamptz,
 revision integer NOT NULL DEFAULT 1,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(agreement_end IS NULL OR agreement_start IS NULL OR agreement_end>=agreement_start)
);
CREATE INDEX IF NOT EXISTS marketing_leads_stage_idx ON marketing_leads(stage,updated_at DESC);
CREATE INDEX IF NOT EXISTS marketing_leads_campaign_idx ON marketing_leads(campaign_id,created_at);
CREATE INDEX IF NOT EXISTS marketing_leads_email_idx ON marketing_leads(lower(email)) WHERE email<>'';
CREATE INDEX IF NOT EXISTS marketing_leads_phone_idx ON marketing_leads(phone) WHERE phone<>'';
CREATE TABLE IF NOT EXISTS marketing_activities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid NOT NULL REFERENCES marketing_leads(id) ON DELETE CASCADE,
 kind text NOT NULL, description text NOT NULL,
 actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_activities_lead_idx ON marketing_activities(lead_id,created_at DESC);
CREATE TABLE IF NOT EXISTS marketing_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), lead_id uuid NOT NULL REFERENCES marketing_leads(id) ON DELETE CASCADE,
 title text NOT NULL, due_at timestamptz NOT NULL,
 owner_id uuid REFERENCES users(id) ON DELETE SET NULL,
 completed_at timestamptz, completed_by uuid REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS marketing_tasks_due_idx ON marketing_tasks(due_at) WHERE completed_at IS NULL;
ALTER TABLE ad_campaigns ADD COLUMN IF NOT EXISTS landing_url text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS utm_source text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS utm_medium text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS utm_campaign text NOT NULL DEFAULT '';
ALTER TABLE web_content ADD COLUMN IF NOT EXISTS seo_brief jsonb NOT NULL DEFAULT '{}';
COMMIT;
