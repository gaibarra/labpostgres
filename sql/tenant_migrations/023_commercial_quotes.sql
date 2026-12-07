BEGIN;
CREATE TABLE IF NOT EXISTS quote_customers (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 recipient jsonb NOT NULL,
 referring_entity_id uuid REFERENCES referring_entities(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE quotes
 ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'services',
 ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES quote_customers(id) ON DELETE SET NULL,
 ADD COLUMN IF NOT EXISTS recipient jsonb NOT NULL DEFAULT '{}',
 ADD COLUMN IF NOT EXISTS subject text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS responsible_name text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS request_reference text NOT NULL DEFAULT '',
 ADD COLUMN IF NOT EXISTS service_start date,
 ADD COLUMN IF NOT EXISTS service_end date,
 ADD COLUMN IF NOT EXISTS conditions jsonb NOT NULL DEFAULT '{}',
 ADD COLUMN IF NOT EXISTS lab_snapshot jsonb,
 ADD COLUMN IF NOT EXISTS issued_snapshot jsonb,
 ADD COLUMN IF NOT EXISTS delivery jsonb,
 ADD COLUMN IF NOT EXISTS acceptance jsonb,
 ADD COLUMN IF NOT EXISTS tariff_activation jsonb,
 ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1,
 ADD COLUMN IF NOT EXISTS lock_version integer NOT NULL DEFAULT 1,
 ADD COLUMN IF NOT EXISTS parent_quote_id uuid REFERENCES quotes(id),
 ADD COLUMN IF NOT EXISTS discount_mode text NOT NULL DEFAULT 'amount',
 ADD COLUMN IF NOT EXISTS discount_value numeric(12,2),
 ADD COLUMN IF NOT EXISTS has_estimate boolean NOT NULL DEFAULT true;
ALTER TABLE quote_items
 ADD COLUMN IF NOT EXISTS quantity integer DEFAULT 1,
 ADD COLUMN IF NOT EXISTS discount_mode text NOT NULL DEFAULT 'price',
 ADD COLUMN IF NOT EXISTS discount_value numeric(12,2),
 ADD COLUMN IF NOT EXISTS line_total numeric(12,2),
 ADD COLUMN IF NOT EXISTS item_snapshot jsonb NOT NULL DEFAULT '{}';
UPDATE quotes SET discount_value=COALESCE(descuento,0) WHERE discount_value IS NULL;
UPDATE quote_items SET discount_value=COALESCE(final_price,0),line_total=COALESCE(final_price,0) WHERE discount_value IS NULL;
UPDATE quotes q SET recipient=jsonb_build_object('name',r.name,'type',CASE WHEN r.entity_type='Institución' THEN 'Institución pública' WHEN r.entity_type='Médico' THEN 'Profesional independiente' ELSE 'Particular' END,'contact_name',COALESCE(r.contact_name,''),'phone',COALESCE(r.contact_phone,r.phone_number,''),'email',COALESCE(r.email,'')) FROM referring_entities r WHERE q.referring_entity_id=r.id AND q.recipient='{}'::jsonb;
-- Freeze pre-existing issued documents without recalculating their historical totals.
DO $$ BEGIN
 IF to_regclass('public.lab_configuration') IS NOT NULL THEN
  UPDATE quotes SET lab_snapshot=(SELECT jsonb_build_object('labInfo',COALESCE(lab_info,'{}'::jsonb),'uiSettings',jsonb_build_object('logoUrl',ui_settings->>'logoUrl','logoIncludesLabName',ui_settings->'logoIncludesLabName')) FROM lab_configuration ORDER BY created_at LIMIT 1)
  WHERE status <> 'Borrador' AND lab_snapshot IS NULL;
 END IF;
END $$;
UPDATE quotes q SET issued_snapshot=jsonb_build_object('quote',to_jsonb(q)-'issued_snapshot','items',COALESCE((SELECT jsonb_agg(to_jsonb(i) ORDER BY i.position,i.created_at) FROM quote_items i WHERE i.quote_id=q.id),'[]'::jsonb),'legacy_import',true)
WHERE status <> 'Borrador' AND issued_snapshot IS NULL;
-- Preserve historical amounts and identities; no automatic acceptance or price changes.
CREATE TABLE IF NOT EXISTS quote_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), quote_id uuid NOT NULL REFERENCES quotes(id) ON DELETE CASCADE,
 action text NOT NULL, details jsonb NOT NULL DEFAULT '{}', performed_by uuid, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_quote_events_quote ON quote_events(quote_id,created_at);
CREATE INDEX IF NOT EXISTS idx_quotes_customer ON quotes(customer_id);
ALTER TABLE work_orders ADD COLUMN IF NOT EXISTS quote_id uuid REFERENCES quotes(id), ADD COLUMN IF NOT EXISTS quote_snapshot jsonb;
CREATE INDEX IF NOT EXISTS idx_work_orders_quote ON work_orders(quote_id);
COMMIT;
