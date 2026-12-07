-- Applied explicitly, never by the tenant migration timer.
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE TABLE IF NOT EXISTS platform_settings (
 id boolean PRIMARY KEY DEFAULT true CHECK(id), default_price_cents integer NOT NULL DEFAULT 50000 CHECK(default_price_cents>=0),
 video_url text, updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_settings(id) VALUES(true) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS platform_owners (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL, password_hash text NOT NULL,
 totp_secret text NOT NULL, last_totp_step bigint NOT NULL DEFAULT -1, recovery_hashes jsonb NOT NULL DEFAULT '[]',
 active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_sessions (
 token_hash text PRIMARY KEY, owner_id uuid NOT NULL REFERENCES platform_owners(id), csrf_token text NOT NULL,
 expires_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_audit (
 id bigserial PRIMARY KEY, owner_id uuid REFERENCES platform_owners(id), action text NOT NULL, entity_id text,
 details jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_cities (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL, state text NOT NULL,
 state_code text NOT NULL CHECK(state_code ~ '^[0-9]{2}$'), municipality_code text NOT NULL CHECK(municipality_code ~ '^[0-9]{3}$'),
 locality_code text NOT NULL DEFAULT '0000' CHECK(locality_code ~ '^[0-9]{4}$'),
 timezone text NOT NULL DEFAULT 'America/Merida', UNIQUE(state_code,municipality_code,locality_code)
);
INSERT INTO platform_cities(name,state,state_code,municipality_code,locality_code) VALUES('Mérida','Yucatán','31','050','0001') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS platform_directory (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), city_id uuid NOT NULL REFERENCES platform_cities(id),
 kind text NOT NULL CHECK(kind IN ('laboratory','physician','institution')), name text NOT NULL,
 specialty text, address text, phone text, email text, website text, social_media jsonb NOT NULL DEFAULT '{}',
 source text NOT NULL, source_id text NOT NULL, source_url text NOT NULL, checked_at timestamptz NOT NULL DEFAULT now(),
 review_status text NOT NULL DEFAULT 'pending' CHECK(review_status IN ('pending','verified','rejected')),
 revision integer NOT NULL DEFAULT 1, notes text, UNIQUE(city_id,source,source_id)
);
CREATE TABLE IF NOT EXISTS platform_imports (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), city_id uuid NOT NULL REFERENCES platform_cities(id), source text NOT NULL,
 status text NOT NULL DEFAULT 'pending', cursor integer NOT NULL DEFAULT 1, imported integer NOT NULL DEFAULT 0,
 rejected integer NOT NULL DEFAULT 0, errors jsonb NOT NULL DEFAULT '[]', coverage text,
 created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
CREATE TABLE IF NOT EXISTS platform_prospects (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), directory_id uuid UNIQUE REFERENCES platform_directory(id), city_id uuid NOT NULL REFERENCES platform_cities(id),
 name text NOT NULL, email text, phone text, address text, website text, source_url text NOT NULL,
 stage text NOT NULL DEFAULT 'located' CHECK(stage IN ('located','verified','presented','contacted','interested','demo','onboarding','active','later','lost')),
 notes text NOT NULL DEFAULT '', current_software text, contact_name text, reason text,
 parent_id uuid REFERENCES platform_prospects(id), tenant_id uuid UNIQUE REFERENCES tenants(id),
 presentation_token_hash text UNIQUE, presentation_expires_at timestamptz, presentation_opens integer NOT NULL DEFAULT 0,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_tasks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), prospect_id uuid NOT NULL REFERENCES platform_prospects(id), title text NOT NULL,
 due_at timestamptz NOT NULL, completed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_activities (
 id bigserial PRIMARY KEY, prospect_id uuid NOT NULL REFERENCES platform_prospects(id), kind text NOT NULL,
 note text NOT NULL, owner_id uuid REFERENCES platform_owners(id), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_contracts (
 tenant_id uuid PRIMARY KEY REFERENCES tenants(id), city_id uuid REFERENCES platform_cities(id),
 state text NOT NULL DEFAULT 'unmanaged' CHECK(state IN ('unmanaged','preparation','trial','active','suspended','exempt')),
 access_mode text NOT NULL DEFAULT 'full' CHECK(access_mode IN ('full','preparation','read_only')),
 price_cents integer NOT NULL DEFAULT 50000 CHECK(price_cents>=0), next_price_cents integer CHECK(next_price_cents>=0),
 timezone text NOT NULL DEFAULT 'America/Merida', activated_at timestamptz, anchor_at timestamptz, trial_ends_at timestamptz,
 next_cycle integer NOT NULL DEFAULT 3, suspended_at timestamptz, suspension_reason text,
 provider_id text UNIQUE, provider_status text, provider_updated_at timestamptz, provider_sync text NOT NULL DEFAULT 'none',
 payer_email text, checkout_url text, limits jsonb NOT NULL DEFAULT '{}', adoption jsonb NOT NULL DEFAULT '{}',
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO platform_contracts(tenant_id,state) SELECT id,CASE WHEN lower(slug)='hematos' THEN 'exempt' ELSE 'unmanaged' END FROM tenants ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS platform_invoices (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id),
 period_start timestamptz NOT NULL, period_end timestamptz NOT NULL CHECK(period_end>period_start),
 amount_cents integer NOT NULL CHECK(amount_cents>=0), currency text NOT NULL DEFAULT 'MXN' CHECK(currency='MXN'),
 paid_cents integer NOT NULL DEFAULT 0 CHECK(paid_cents>=0), status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','paid','processing')),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant_id,period_start)
);
CREATE TABLE IF NOT EXISTS platform_payments (
 provider_id text PRIMARY KEY, invoice_id uuid NOT NULL REFERENCES platform_invoices(id), status text NOT NULL,
 amount_cents integer NOT NULL, refunded_cents integer NOT NULL DEFAULT 0, net_cents integer NOT NULL DEFAULT 0,
 provider_updated_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_payment_events (
 id bigserial PRIMARY KEY, provider_id text NOT NULL, status text NOT NULL, amount_cents integer NOT NULL,
 refunded_cents integer NOT NULL, provider_updated_at timestamptz NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(provider_id,provider_updated_at)
);
CREATE TABLE IF NOT EXISTS platform_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL, dedupe_key text UNIQUE NOT NULL, payload jsonb NOT NULL DEFAULT '{}',
 state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','running','done','failed','review')),
 attempts integer NOT NULL DEFAULT 0, run_after timestamptz NOT NULL DEFAULT now(), locked_at timestamptz,
 error_code text, result jsonb, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS platform_jobs_due ON platform_jobs(state,run_after);
CREATE TABLE IF NOT EXISTS platform_webhooks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), topic text NOT NULL, resource_id text NOT NULL, request_id text NOT NULL,
 received_at timestamptz NOT NULL DEFAULT now(), UNIQUE(topic,resource_id,request_id)
);
CREATE TABLE IF NOT EXISTS platform_checkouts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), invoice_id uuid UNIQUE NOT NULL REFERENCES platform_invoices(id),
 provider_id text, url text, state text NOT NULL DEFAULT 'pending', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_provisions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), prospect_id uuid UNIQUE REFERENCES platform_prospects(id),
 slug text UNIQUE NOT NULL CHECK(slug ~ '^[a-z][a-z0-9_]{2,40}$'), db_name text UNIQUE NOT NULL,
 city_id uuid NOT NULL REFERENCES platform_cities(id), admin_email text NOT NULL, state text NOT NULL DEFAULT 'queued',
 tenant_id uuid REFERENCES tenants(id), error_code text, catalog_report jsonb, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id), email text NOT NULL,
 token_hash text UNIQUE NOT NULL, expires_at timestamptz NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_usage (
 tenant_id uuid PRIMARY KEY REFERENCES tenants(id), measured_at timestamptz, metrics jsonb, error_code text
);
CREATE TABLE IF NOT EXISTS platform_alerts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id uuid NOT NULL REFERENCES tenants(id), kind text NOT NULL,
 dedupe_key text UNIQUE NOT NULL, message text NOT NULL, resolved_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS platform_charge_links(payment_id text PRIMARY KEY,invoice_id uuid NOT NULL REFERENCES platform_invoices(id),authorized_payment_id text UNIQUE NOT NULL);

ALTER TABLE platform_contracts ADD COLUMN IF NOT EXISTS limits_sync text NOT NULL DEFAULT 'confirmed';

ALTER TABLE platform_contracts ADD COLUMN IF NOT EXISTS provider_starts_at timestamptz;
